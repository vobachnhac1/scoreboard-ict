// Môi trường local (stack.sh) + DIỄN TẬP TRIỂN KHAI trên máy: các case thủ công ENV-M-*, DEP-* đã tự động hoá.
// Mọi thứ diễn tập chạy trên tài nguyên RIÊNG (DB sao từ pg_dump, backend/nginx ở cổng khác, bucket MinIO riêng)
// và được dọn sau mỗi case – không làm gián đoạn stack đang chạy (agent/suite khác vẫn dùng được).
// Phần chỉ làm được trên production thật (HTTPS, tên miền, máy khách thật) để ở case thủ công cùng mã gốc (DEP-01…).
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { defineSuite } from '../lib/harness.mjs';
import { env, E2E_DIR } from '../lib/env.mjs';
import { be, createAdminWithPool, createKey, activateDevice, loginSA, runTag } from '../lib/be.mjs';
import { api, sleep, waitFor } from '../lib/http.mjs';
import { launchBrowser } from '../lib/browser.mjs';
import { setupCustomer } from '../lib/registration-helpers.mjs';
import { run, psql, cloneDb, dropDb, freePort, startBackend, stackBeEnv, startSpaServer, startNginx } from '../lib/deploy-helpers.mjs';

const STACK = path.join(E2E_DIR, 'stack.sh');
const WEB_REPO = process.env.WEB_REPO || [path.resolve(env.BE_REPO, '../2026-quanly-khachhang'), path.resolve(env.BE_REPO, '../2026-digisports-web')].find((d) => fs.existsSync(d));
const NGINX_EXAMPLE = WEB_REPO && path.join(WEB_REPO, 'deploy/nginx.conf.example');
const MIGRATIONS = [
  { script: 'migration:client-portal', file: 'src/database/scripts/migrate-client-portal-backup.ts', ok: '✅ Migration client-portal-backup hoàn tất' },
  { script: 'migration:online-registration', file: 'src/database/scripts/migrate-online-registration.ts', ok: '✅ Migration online-registration hoàn tất' },
];
const PII_KEY = Buffer.alloc(32, 7).toString('base64');
const CUSTOMER_PASS = 'TrienKhai@123';
const UNIT_PASS = 'DonViTK@123';
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');

/** Chạy lệnh bất đồng bộ (build song song) → { status, out } */
function runAsync(cmd, args, { cwd, env: e, timeout = 300000 } = {}) {
  return new Promise((resolve) => {
    const ch = spawn(cmd, args, { cwd, env: e || process.env });
    let out = '';
    const timer = setTimeout(() => { out += `\n[hết ${timeout / 1000}s – dừng tiến trình]`; ch.kill('SIGKILL'); }, timeout);
    ch.stdout.on('data', (d) => { out += d; });
    ch.stderr.on('data', (d) => { out += d; });
    ch.on('close', (status) => { clearTimeout(timer); resolve({ status, out }); });
    ch.on('error', (err) => { clearTimeout(timer); resolve({ status: -1, out: String(err) }); });
  });
}

/** Môi trường sạch cho tiến trình con (bỏ preload/biến electron của tiến trình kiểm thử) */
function childEnv(extra = {}) {
  const e = { ...process.env };
  for (const k of ['NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE', 'E2E_DEVICE_UUID']) delete e[k];
  for (const [k, v] of Object.entries(extra)) { if (v === null) delete e[k]; else e[k] = String(v); }
  return e;
}

/** Cổng có tiến trình LISTEN nhưng đóng ngay mọi kết nối (curl lỗi ngay, lsof thấy bận) */
async function busyPort() {
  const srv = net.createServer((sock) => sock.destroy());
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { port: srv.address().port, close: () => new Promise((r) => srv.close(() => r())) };
}

/** Dấu vân tay dữ liệu từng bảng (số dòng + md5 toàn bộ dòng), bỏ các cột chỉ định theo bảng */
function fingerprint(db, tables, dropCols = {}) {
  if (!tables.length) return {};
  const sql = tables.map((t) => {
    const ex = (dropCols[t] || []).map((c) => `'${c}'`).join(',');
    const row = ex ? `(to_jsonb(x) - ARRAY[${ex}]::text[])::text` : 'to_jsonb(x)::text';
    return `SELECT '${t}' AS t, count(*) || ':' || coalesce(md5(string_agg(r, '|' ORDER BY r)), '-') FROM (SELECT ${row} AS r FROM "${t}" x) s`;
  }).join('\nUNION ALL\n') + ';';
  return Object.fromEntries(psql(db, sql).split('\n').filter(Boolean).map((l) => l.split('\t')));
}
const publicTables = (db) => psql(db, "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1;").split('\n').filter(Boolean);
const columnsOf = (db, tables) => (tables.length ? psql(db, `SELECT table_name || '.' || column_name || ':' || data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN (${tables.map((t) => `'${t}'`).join(',')}) ORDER BY 1;`).split('\n').filter(Boolean) : []);

/** Đối tượng mà 2 script migration tạo ra (đọc thẳng từ mã nguồn script) */
function migrationObjects() {
  const created = new Set();
  const added = [];
  for (const m of MIGRATIONS) {
    const src = fs.readFileSync(path.join(env.BE_REPO, m.file), 'utf8');
    for (const x of src.matchAll(/CREATE TABLE IF NOT EXISTS "(\w+)"/g)) created.add(x[1]);
    for (const x of src.matchAll(/ALTER TABLE "(\w+)" ADD COLUMN IF NOT EXISTS "(\w+)"/g)) added.push([x[1], x[2]]);
  }
  return { created: [...created], addedToLegacy: added.filter(([t]) => !created.has(t)) };
}

function runMigration(db, m) {
  return run('npm', ['run', '-s', m.script], { cwd: env.BE_REPO, env: childEnv({ ...stackBeEnv(), DB_DATABASE: db }), timeout: 180000 });
}

export default defineSuite({ id: 'deploy-rehearsal', area: '95-deploy', title: 'Môi trường local & diễn tập triển khai (DB sao, backend production, nginx)' }, async (t) => {
  const S = t.state;
  S.tag = runTag().toLowerCase();
  const beUp = await fetch(env.BE_URL.replace(/\/api\/v1$/, '') + '/api/docs').then((r) => r.ok).catch(() => false);
  const dockerOk = run('docker', ['exec', env.PG_NAME, 'pg_isready', '-U', 'postgres']).status === 0;
  const why = !beUp ? `Backend local chưa chạy (${env.BE_URL}) – chạy tools/e2e/stack.sh up` : !dockerOk ? `Không truy cập được container Postgres ${env.PG_NAME}` : null;
  if (!why) {
    S.A = await createAdminWithPool(`dep${S.tag}`, { computers: 10, phones: 20 });
    // Khách hàng (USER, có mật khẩu) + giải đang mở + đơn vị đã kích hoạt mã mời → dữ liệu thật cho backend production trên DB sao
    S.C = await setupCustomer(S.A.admin, `dep${S.tag}`, { org: `CLB BTA Triển Khai ${S.tag}` });
    S.C.org = `CLB BTA Triển Khai ${S.tag}`;
    const pw = await be.post('/portal/account/password', { newPassword: CUSTOMER_PASS }, { token: S.C.pt });
    if (pw.status >= 300) throw new Error('Đặt mật khẩu khách lỗi: ' + JSON.stringify(pw.body).slice(0, 150));
    S.C.username = (await be.get('/portal/overview', { token: S.C.pt })).body?.account?.username;
    const ev = await be.post('/portal/events', { name: `Giải Diễn Tập ${S.tag}` }, { token: S.C.pt });
    if (!ev.body?.id) throw new Error('Tạo giải lỗi: ' + JSON.stringify(ev.body).slice(0, 150));
    await be.post(`/portal/events/${ev.body.id}/divisions`, { kind: 'DK', name: 'Nam 45kg', gender: 'M', weightFrom: 40, weightTo: 45 }, { token: S.C.pt });
    const op = await be.post(`/portal/events/${ev.body.id}/open`, undefined, { token: S.C.pt });
    if (op.status >= 300) throw new Error('Mở giải lỗi: ' + JSON.stringify(op.body).slice(0, 150));
    const un = await be.post(`/portal/events/${ev.body.id}/units`, { name: `CLB BTA Đơn Vị TK ${S.tag}` }, { token: S.C.pt });
    if (!un.body?.account?.inviteCode) throw new Error('Mời đơn vị lỗi: ' + JSON.stringify(un.body).slice(0, 150));
    const rd = await be.post('/auth/unit/redeem', { code: un.body.account.inviteCode, username: `dvtk-${S.tag}`.slice(0, 40), password: UNIT_PASS });
    if (!rd.body?.access_token) throw new Error('Kích hoạt mã mời lỗi: ' + JSON.stringify(rd.body).slice(0, 150));
    S.unitUser = rd.body.user?.username || `dvtk-${S.tag}`;
    // Key chưa kích hoạt để thử kích hoạt kiểu app ĐÃ CÀI (body mã hoá, CLIENT_PAYLOAD_KEY trống) trên backend production
    S.freeKey = await createKey(S.A.admin, { maxComputers: 2, maxPhones: 2, durationDays: 30 });
  }
  const T = (meta, fn) => (why ? t.skip(meta, why) : t.test(meta, fn));

  // ═════════════ 00 · Môi trường local ═════════════

  T({ id: 'ENV-M-01', area: '00-env', title: 'Dựng toàn bộ hệ thống local bằng 1 lệnh (chạy lại khi đang chạy không hỏng gì)', priority: 'P0',
    steps: ['./stack.sh status', './stack.sh up (lúc stack đang chạy)', './stack.sh status'],
    expected: 'Postgres, MinIO, Backend, Trang quản trị, Web khách đều ✔; "up" lần nữa nhận ra thành phần đang chạy (không build/khởi động lại backend), in tài khoản demo + key desktop đúng như .run/credentials.txt' }, async (c) => {
    const checkStatus = (label) => {
      const r = run('/bin/bash', [STACK, 'status'], { env: childEnv() });
      const out = strip(r.out);
      for (const k of ['Postgres', 'MinIO', 'Backend', 'Quản trị', 'Web khách']) {
        c.check(new RegExp(`✔ ${k}`).test(out), `${label}: ${k} không ✔ – ${out.replace(/\n/g, ' | ').slice(0, 300)}`);
      }
    };
    checkStatus('status trước');
    const pid = fs.readFileSync(path.join(env.RUN_DIR, 'be.pid'), 'utf8').trim();
    const t0 = Date.now();
    const up = run('/bin/bash', [STACK, 'up'], { env: childEnv(), timeout: 240000 });
    const out = strip(up.out);
    c.eq(up.status, 0, 'stack.sh up thoát lỗi: ' + out.slice(-300));
    c.check(/Postgres đang chạy/.test(out) && /MinIO đang chạy/.test(out), 'không nhận ra Postgres/MinIO đang chạy');
    c.check(/Backend đang chạy/.test(out), 'không nhận ra backend đang chạy: ' + out.slice(0, 300));
    c.check(!/Build backend/.test(out), 'backend bị build/khởi động lại');
    c.check(/Trang quản trị đang chạy|Cổng \d+ đã có tiến trình khác – dùng luôn/.test(out), 'không nhận ra trang quản trị đang chạy');
    c.check(/Web khách hàng đang chạy|Cổng \d+ đã có tiến trình khác – dùng luôn/.test(out), 'không nhận ra web khách hàng đang chạy');
    c.eq(fs.readFileSync(path.join(env.RUN_DIR, 'be.pid'), 'utf8').trim(), pid, 'tiến trình backend đổi (bị khởi động lại)');
    const cred = fs.readFileSync(path.join(env.RUN_DIR, 'credentials.txt'), 'utf8');
    c.check(/SUPERADMIN/.test(cred) && /Key desktop\s+LIC-/.test(cred), 'credentials.txt thiếu tài khoản / key desktop');
    c.check(out.includes(cred.trim().split('\n').find((l) => l.includes('Key desktop')).trim()), 'up không in tài khoản/key demo');
    c.note(`up khi đang chạy: ${((Date.now() - t0) / 1000).toFixed(1)} giây`);
    checkStatus('status sau');
    c.check((await fetch(env.BE_URL + '/public/events')).ok, 'backend không còn phục vụ');
  });

  T({ id: 'ENV-M-04', area: '00-env', kind: 'error', title: 'Thiếu Docker / cổng bị chiếm → báo lỗi rõ ràng, không hỏng dữ liệu', priority: 'P2',
    steps: ['PATH không có docker → ./stack.sh up', 'Chiếm cổng backend (BE_PORT) bằng tiến trình khác → ./stack.sh up', 'Chiếm cổng Postgres cho container mới (PG_NAME mới, PG_PORT bận) → ./stack.sh up'],
    expected: '"Cần Docker" / "Cổng <n> đang bận bởi tiến trình khác – … BE_PORT khác" / "Cổng <n> đang bận – đặt PG_PORT khác", thoát mã ≠ 0; không tạo container; stack thật vẫn chạy, be.pid / be.env / credentials.txt không đổi' }, async (c) => {
    const files = ['be.pid', 'be.env', 'credentials.txt'].map((f) => path.join(env.RUN_DIR, f));
    const before = files.map((f) => fs.readFileSync(f, 'utf8'));
    // 1) Không có docker trong PATH
    const noDockerPath = (process.env.PATH || '').split(':').filter((d) => d && !fs.existsSync(path.join(d, 'docker'))).join(':');
    const dead = await freePort();
    const r1 = run('/bin/bash', [STACK, 'up'], { env: childEnv({ PATH: noDockerPath, PG_NAME: `sb-e2e-nodocker-${S.tag}`, MINIO_NAME: `sb-e2e-nodocker-m-${S.tag}`, BE_PORT: dead }) });
    c.check(r1.status !== 0, 'thiếu docker mà stack.sh up vẫn thoát 0');
    c.check(/Cần Docker/.test(strip(r1.out)), 'không báo "Cần Docker": ' + strip(r1.out).slice(0, 200));
    // 2) Cổng backend bị chiếm
    const busy = await busyPort();
    try {
      // Bất đồng bộ: tiến trình giữ cổng chạy trong chính process này, spawnSync sẽ chặn nó (curl của stack.sh treo)
      const r2 = await runAsync('/bin/bash', [STACK, 'up'], { env: childEnv({ BE_PORT: busy.port }), timeout: 120000 });
      const o2 = strip(r2.out);
      c.check(r2.status !== 0, 'cổng backend bận mà stack.sh up vẫn thoát 0: ' + o2.slice(-200));
      c.check(new RegExp(`Cổng ${busy.port} đang bận bởi tiến trình khác`).test(o2) && /BE_PORT/.test(o2), 'không báo cổng backend bận: ' + o2.slice(-300));
      c.check(!/Build backend/.test(o2), 'vẫn build backend khi cổng bận');
      // 3) Cổng Postgres bận (tạo container mới)
      const pgName = `sb-e2e-pgbusy-${S.tag}`;
      const r3 = await runAsync('/bin/bash', [STACK, 'up'], { env: childEnv({ PG_NAME: pgName, PG_PORT: busy.port }), timeout: 120000 });
      const o3 = strip(r3.out);
      c.check(r3.status !== 0, 'cổng Postgres bận mà vẫn thoát 0');
      c.check(new RegExp(`Cổng ${busy.port} đang bận – đặt PG_PORT khác`).test(o3), 'không báo cổng Postgres bận: ' + o3.slice(-300));
      c.check(!run('docker', ['ps', '-a', '--format', '{{.Names}}']).stdout.split('\n').includes(pgName), 'vẫn tạo container Postgres mới');
    } finally {
      await busy.close();
      run('docker', ['rm', '-f', `sb-e2e-pgbusy-${S.tag}`]);
    }
    files.forEach((f, i) => c.eq(fs.readFileSync(f, 'utf8'), before[i], `${path.basename(f)} bị thay đổi`));
    c.check((await fetch(env.BE_URL + '/public/events')).ok, 'backend của stack không còn chạy');
  });

  T({ id: 'ENV-M-03', area: '00-env', title: 'Chạy lại kiểm thử tự động và mở checklist mới', priority: 'P1',
    steps: ['./stack.sh test (2 lần, thư mục báo cáo riêng E2E_REPORT_DIR)', 'Mở reports/checklist.html bằng trình duyệt'],
    expected: 'Mỗi lần chạy tạo checklist.html mới + 1 bản checklist-<thời gian>.html giữ lại; latest.json có thời gian chạy mới; trang checklist mở không lỗi, hiện "Chạy lúc …" và đủ case thủ công' }, async (c) => {
    const dir = path.join(env.RUN_DIR, `report-env-m-03-${S.tag}`);
    fs.mkdirSync(dir, { recursive: true });
    // Suite không tồn tại → không chạy suite nào (không đụng cổng/desktop), vẫn sinh checklist đủ case thủ công
    const once = () => run('/bin/bash', [STACK, 'test', '--suite', '__khong-co-suite__'], { env: childEnv({ E2E_REPORT_DIR: dir }), timeout: 120000 });
    const r1 = once();
    c.eq(r1.status, 0, 'lần 1: ' + strip(r1.out).slice(-200));
    const j1 = JSON.parse(fs.readFileSync(path.join(dir, 'latest.json'), 'utf8'));
    await sleep(1200);
    const r2 = once();
    c.eq(r2.status, 0, 'lần 2: ' + strip(r2.out).slice(-200));
    const j2 = JSON.parse(fs.readFileSync(path.join(dir, 'latest.json'), 'utf8'));
    c.check(new Date(j2.startedAt) > new Date(j1.startedAt), 'latest.json không có thời gian chạy mới');
    const stamped = fs.readdirSync(dir).filter((f) => /^checklist-\d{4}-\d\d-\d\dT[\d-]+\.html$/.test(f));
    c.eq(stamped.length, 2, 'số bản checklist-<thời gian>.html');
    c.check(/Checklist: .*checklist\.html/.test(strip(r2.out)), 'không in đường dẫn checklist');
    c.check(j2.manual.length > 0, 'checklist không có case thủ công');
    const browser = await launchBrowser();
    if (!browser) { c.note('Không có Chrome – chỉ kiểm file'); return; }
    try {
      const p = await browser.newPage();
      const errs = [];
      p.on('pageerror', (e) => errs.push(e.message));
      await p.goto('file://' + path.join(dir, 'checklist.html'));
      const meta = await p.locator('#meta').innerText();
      c.check(/Chạy lúc/.test(meta), 'checklist không hiện thời gian chạy: ' + meta);
      const rows = await p.locator('tr[data-id]').count();
      c.check(rows >= j2.manual.length, `checklist hiện ${rows} dòng, cần ≥ ${j2.manual.length} case thủ công`);
      c.eq(errs.length, 0, 'lỗi JS trong checklist: ' + errs.join(' | '));
    } finally {
      await browser.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // ═════════════ 95 · Diễn tập triển khai ═════════════

  T({ id: 'DEP-01-A', title: 'Diễn tập: sao DB (pg_dump) rồi chạy 2 migration hai lần – idempotent, dữ liệu cũ còn nguyên', priority: 'P0',
    steps: ['pg_dump DB local → DB diễn tập', 'migration:client-portal + migration:online-registration, mỗi script 2 lần', 'DB "như production cũ": xoá mọi bảng/cột do 2 migration tạo → chạy lại 2 lần',
      'So schema sau migration với schema entity; backend NODE_ENV=production (không synchronize) chạy trên DB đó'],
    expected: 'Mỗi lần chạy in ✅ … hoàn tất; dữ liệu mọi bảng (số dòng + md5) không đổi; DB cũ sau migration có đủ cột entity cần; backend production khởi động, đăng nhập + API chính 200. Phần còn làm tay: chạy trên DB production thật (DEP-01)' }, async (c) => {
    const db1 = `dep_${S.tag}_cur`;
    const db2 = `dep_${S.tag}_old`;
    let beProd = null;
    try {
      cloneDb(db1);
      const tables = publicTables(db1);
      c.check(tables.includes('users') && tables.includes('license_keys'), 'DB sao thiếu bảng: ' + tables.join(','));
      const fp0 = fingerprint(db1, tables);
      for (const round of [1, 2]) {
        for (const m of MIGRATIONS) {
          const r = runMigration(db1, m);
          c.check(r.status === 0 && r.out.includes(m.ok), `${m.script} lần ${round} (DB đã migrate): ${r.out.slice(-300)}`);
        }
        const fp = fingerprint(db1, tables);
        const diff = tables.filter((tb) => fp[tb] !== fp0[tb]);
        c.eq(diff.length, 0, `lần ${round}: dữ liệu bảng thay đổi ${diff.join(', ')}`);
      }
      c.eq(publicTables(db1).join(','), tables.join(','), 'danh sách bảng đổi sau migration');

      // DB "trước bản phát hành": bỏ mọi thứ do migration tạo
      cloneDb(db2);
      const { created, addedToLegacy } = migrationObjects();
      c.check(created.length >= 10, 'không đọc được danh sách bảng từ script migration');
      const drop = {};
      for (const [tb, col] of addedToLegacy) (drop[tb] ||= []).push(col);
      const legacy = publicTables(db2).filter((tb) => !created.includes(tb));
      const fpOld = fingerprint(db2, legacy, drop);
      psql(db2, [
        ...created.map((tb) => `DROP TABLE IF EXISTS "${tb}" CASCADE;`),
        ...addedToLegacy.map(([tb, col]) => `ALTER TABLE "${tb}" DROP COLUMN IF EXISTS "${col}" CASCADE;`),
      ].join('\n'));
      c.check(!publicTables(db2).some((tb) => created.includes(tb)), 'chưa xoá được bảng mới');
      for (const round of [1, 2]) {
        for (const m of MIGRATIONS) {
          const r = runMigration(db2, m);
          c.check(r.status === 0 && r.out.includes(m.ok), `${m.script} lần ${round} (DB cũ): ${r.out.slice(-300)}`);
        }
        const fp = fingerprint(db2, legacy, drop);
        const diff = legacy.filter((tb) => fp[tb] !== fpOld[tb]);
        c.eq(diff.length, 0, `DB cũ lần ${round}: dữ liệu bảng cũ thay đổi ${diff.join(', ')}`);
      }
      // Schema sau migration phải có đủ cột mà entity (schema của stack, tạo bằng synchronize) cần
      const touched = [...new Set([...created, ...addedToLegacy.map(([tb]) => tb)])];
      const ref = new Set(columnsOf(env.PG_DB, touched).map((x) => x.split(':')[0]));
      const got = new Set(columnsOf(db2, touched).map((x) => x.split(':')[0]));
      const missing = [...ref].filter((x) => !got.has(x));
      c.eq(missing.length, 0, 'cột entity cần mà migration KHÔNG tạo (production sẽ lỗi): ' + missing.join(', '));
      const legacyAdded = addedToLegacy.map(([tb, col]) => `${tb}.${col}`).filter((x) => !got.has(x));
      c.eq(legacyAdded.length, 0, 'cột thêm vào bảng cũ chưa có: ' + legacyAdded.join(', '));
      // Backend production (synchronize tắt) chạy trên DB cũ đã migrate
      beProd = await startBackend({ name: 'dep-prod-old', envOverride: {
        NODE_ENV: 'production', DB_DATABASE: db2, PII_ENCRYPTION_KEY: PII_KEY, MINIO_ENDPOINT: null, MINIO_ACCESS_KEY: null, MINIO_SECRET_KEY: null,
      } });
      const pb = api(beProd.url);
      const sa = await pb.post('/auth/login', { emailOrUsername: env.SA_USER, password: env.SA_PASSWORD });
      c.check(sa.body?.access_token, 'SUPERADMIN không đăng nhập được trên DB cũ đã migrate: ' + JSON.stringify(sa.body).slice(0, 150));
      for (const u of ['/users?limit=5', '/license-keys?limit=5', '/customers?limit=5', '/device-activations?limit=5', '/registrations', '/public/events']) {
        const r = await pb.get(u, { token: sa.body.access_token });
        c.eq(r.status, 200, `GET ${u} trên backend production (DB cũ đã migrate): ${JSON.stringify(r.body).slice(0, 120)}`);
      }
      const adm = await pb.post('/auth/login', { emailOrUsername: S.A.email, password: 'Admin@12345' });
      c.check(adm.body?.access_token, 'ADMIN cũ không đăng nhập được');
      const keys = await pb.get('/license-keys?limit=50', { token: adm.body.access_token });
      c.check(JSON.stringify(keys.body).includes(S.freeKey.licenseKey), 'license key cũ không còn trên DB đã migrate');
      const errs = beProd.log().split('\n').filter((l) => /QueryFailedError|does not exist|column .* of relation/i.test(l));
      c.eq(errs.length, 0, 'log backend production có lỗi schema: ' + errs.slice(0, 2).join(' | ').slice(0, 300));
    } finally {
      await beProd?.stop();
      dropDb(db1);
      dropDb(db2);
    }
  });

  T({ id: 'DEP-02-A', title: 'Diễn tập: biến môi trường production (.env.example đủ biến; thiếu/sai PII_ENCRYPTION_KEY bị từ chối)', priority: 'P0',
    steps: ['Quét mã backend: process.env.X / config.get(\'X\') → so với .env.example', 'Backend NODE_ENV=production trên DB sao: MinIO theo mẫu (bucket mới), CLIENT_PAYLOAD_KEY trống, PII_ENCRYPTION_KEY hợp lệ',
      'Kích hoạt kiểu app đã cài (body mã hoá); đơn vị thêm VĐV có số định danh', 'Production THIẾU PII_ENCRYPTION_KEY → thêm VĐV có / không có số định danh', 'PII_ENCRYPTION_KEY sai độ dài → khởi động'],
    expected: 'Mọi biến backend đọc đều có trong .env.example; backend khởi động không cảnh báo "MinIO chưa cấu hình", tạo bucket; kích hoạt mã hoá 201; thiếu khoá: log báo lỗi, số định danh bị từ chối 503 tiếng Việt (VĐV không có số định danh vẫn lưu được); khoá sai: backend từ chối khởi động. Phần còn làm tay: điền giá trị thật trên máy chủ (DEP-02)' }, async (c) => {
    // 1) .env.example đủ biến
    const names = new Map();
    const walk = (d) => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, f.name);
        if (f.isDirectory()) walk(p);
        else if (/\.ts$/.test(f.name) && !/\.spec\.ts$/.test(f.name)) {
          const s = fs.readFileSync(p, 'utf8');
          for (const re of [/process\.env\.([A-Z][A-Z0-9_]*)/g, /process\.env\[['"]([A-Z][A-Z0-9_]*)['"]\]/g, /\.get(?:OrThrow)?(?:<[^>]*>)?\(\s*['"]([A-Z][A-Z0-9_]*)['"]/g]) {
            for (const m of s.matchAll(re)) (names.get(m[1]) || names.set(m[1], new Set()).get(m[1])).add(path.relative(env.BE_REPO, p));
          }
        }
      }
    };
    walk(path.join(env.BE_REPO, 'src'));
    const example = new Set(fs.readFileSync(path.join(env.BE_REPO, '.env.example'), 'utf8').split('\n').map((l) => l.match(/^\s*#?\s*([A-Z][A-Z0-9_]*)=/)?.[1]).filter(Boolean));
    c.check(names.size >= 20, 'quét được quá ít biến môi trường: ' + names.size);
    const missing = [...names.keys()].filter((k) => !example.has(k));
    c.eq(missing.length, 0, 'biến backend đọc nhưng thiếu trong .env.example: ' + missing.map((k) => `${k} (${[...names.get(k)][0]})`).join(', '));
    for (const k of ['PII_ENCRYPTION_KEY', 'MINIO_PUBLIC_URL', 'PORTAL_URL', 'BACKUP_QUOTA_BYTES', 'CLIENT_PAYLOAD_KEY']) c.check(example.has(k), `.env.example thiếu ${k}`);

    // 2) Backend production trên DB sao
    const db = `dep_${S.tag}_env`;
    const bucket = `dep-${S.tag}`.replace(/[^a-z0-9-]/g, '');
    const sb = stackBeEnv();
    const backends = [];
    const require = createRequire(path.join(env.BE_REPO, 'package.json'));
    const Minio = require('minio');
    const mc = new Minio.Client({ endPoint: sb.MINIO_ENDPOINT, port: Number(sb.MINIO_PORT), useSSL: false, accessKey: sb.MINIO_ACCESS_KEY, secretKey: sb.MINIO_SECRET_KEY });
    try {
      cloneDb(db);
      const prodEnv = {
        NODE_ENV: 'production', DB_DATABASE: db, CLIENT_PAYLOAD_KEY: '', MINIO_BUCKET: bucket, MINIO_USE_SSL: 'false', MINIO_REGION: 'us-east-1',
        MINIO_PUBLIC_URL: `http://127.0.0.1:${sb.MINIO_PORT}`, PORTAL_URL: 'https://digisports.example', BACKUP_QUOTA_BYTES: 314572800,
      };
      const ok = await startBackend({ name: 'dep-prod-env', envOverride: { ...prodEnv, PII_ENCRYPTION_KEY: PII_KEY } });
      backends.push(ok);
      await waitFor(async () => /Application is running/.test(ok.log()), { timeout: 10000, label: 'log khởi động' }).catch(() => {});
      const log = ok.log();
      c.check(!/MinIO chưa cấu hình/.test(log), 'backend production cảnh báo "MinIO chưa cấu hình"');
      c.check(!/Không kiểm tra\/tạo được bucket/.test(log), 'không tạo được bucket: ' + log.split('\n').find((l) => /bucket/.test(l)));
      c.check(!/PII_ENCRYPTION_KEY chưa cấu hình/.test(log), 'cảnh báo PII dù đã đặt khoá');
      c.check(await waitFor(() => mc.bucketExists(bucket), { timeout: 10000, label: 'bucket mới' }), 'bucket chưa được tạo');
      const pb = api(ok.url);
      // App desktop/mobile ĐÃ CÀI: body mã hoá bằng khoá mặc định của app (CLIENT_PAYLOAD_KEY trống)
      const { encryptLikeApp } = await import('../lib/be.mjs');
      const act = await pb.post('/device-activations/activate', encryptLikeApp({ licenseKey: S.freeKey.licenseKey, deviceId: `DEP-PC-${S.tag}`, deviceType: 'COMPUTER', deviceInfo: { app_version: '1.0.0', platform: 'win32' } }), { headers: { 'x-encrypted': 'true' } });
      c.check(act.status < 300 && act.body?.deviceToken, 'kích hoạt body mã hoá trên production: ' + act.status + ' ' + JSON.stringify(act.body).slice(0, 150));
      // Sao lưu: URL ký theo MINIO_PUBLIC_URL, đúng bucket mới
      const bk = await pb.post('/client/v1/backups', { sizeBytes: 100, sha256: 'a'.repeat(64), kind: 'MANUAL' }, { token: act.body.deviceToken });
      c.eq(bk.status, 201, 'xin URL sao lưu: ' + JSON.stringify(bk.body).slice(0, 150));
      c.check(bk.body.uploadUrl.startsWith(`${prodEnv.MINIO_PUBLIC_URL}/${bucket}/`), 'uploadUrl không theo MINIO_PUBLIC_URL/bucket: ' + bk.body.uploadUrl.slice(0, 80));
      const link = await pb.post('/client/v1/portal-link', undefined, { token: act.body.deviceToken });
      c.check(link.body?.url?.startsWith('https://digisports.example/auto-login?token='), 'link cổng không theo PORTAL_URL: ' + link.body?.url?.slice(0, 60));
      const unitTok = (await pb.post('/auth/login', { emailOrUsername: S.unitUser, password: UNIT_PASS })).body?.access_token;
      c.check(unitTok, 'đơn vị không đăng nhập được trên backend production');
      const a1 = await pb.post('/unit/athletes', { fullName: 'Nguyễn Có Khoá', gender: 'M', birthDate: '2012-02-02', weightKg: 42, idNumber: '079212000555' }, { token: unitTok });
      c.eq(a1.status, 201, 'có khoá PII: thêm VĐV có số định danh ' + JSON.stringify(a1.body).slice(0, 150));

      // 3) Thiếu PII_ENCRYPTION_KEY ở production
      const noKey = await startBackend({ name: 'dep-prod-nopii', envOverride: { ...prodEnv, PII_ENCRYPTION_KEY: null } });
      backends.push(noKey);
      await waitFor(async () => /PII_ENCRYPTION_KEY/.test(noKey.log()), { timeout: 10000, label: 'log PII' }).catch(() => {});
      c.check(/PII_ENCRYPTION_KEY chưa cấu hình – không thể lưu số định danh/.test(noKey.log()), 'log không báo thiếu PII_ENCRYPTION_KEY');
      c.check(!/dùng khoá suy ra từ JWT_SECRET/.test(noKey.log()), 'production lại dùng khoá suy ra từ JWT_SECRET');
      const nb = api(noKey.url);
      const ut2 = (await nb.post('/auth/login', { emailOrUsername: S.unitUser, password: UNIT_PASS })).body?.access_token;
      const a2 = await nb.post('/unit/athletes', { fullName: 'Trần Thiếu Khoá', gender: 'M', birthDate: '2012-03-03', weightKg: 43, idNumber: '079212000666' }, { token: ut2 });
      c.eq(a2.status, 503, 'thiếu khoá PII: thêm VĐV có số định danh phải bị từ chối ' + JSON.stringify(a2.body).slice(0, 150));
      c.check(/khoá mã hoá số định danh/.test(a2.body?.message || ''), 'thông báo 503 không rõ: ' + JSON.stringify(a2.body).slice(0, 150));
      const a3 = await nb.post('/unit/athletes', { fullName: 'Lê Không Định Danh', gender: 'M', birthDate: '2012-04-04', weightKg: 44 }, { token: ut2 });
      c.eq(a3.status, 201, 'thiếu khoá PII: VĐV không có số định danh vẫn phải lưu được ' + JSON.stringify(a3.body).slice(0, 150));
      const leaked = psql(db, "SELECT count(*) FROM athletes WHERE full_name = 'Trần Thiếu Khoá';");
      c.eq(leaked, '0', 'VĐV bị từ chối vẫn được ghi vào DB');
      const nPlain = psql(db, "SELECT count(*) FROM athletes WHERE id_number_enc LIKE '%079212000555%';");
      c.eq(nPlain, '0', 'số định danh lưu dạng rõ');

      // 4) Khoá sai độ dài → từ chối khởi động
      const bad = await startBackend({ name: 'dep-prod-badpii', envOverride: { ...prodEnv, PII_ENCRYPTION_KEY: 'khong-du-32-byte' }, allowExit: true, timeout: 40000 });
      backends.push(bad);
      const code = await Promise.race([bad.exited, sleep(15000).then(() => 'chạy')]);
      c.check(code !== 'chạy' && code !== 0, 'khoá PII sai mà backend vẫn chạy');
      c.check(/PII_ENCRYPTION_KEY phải là 32 byte/.test(bad.log()), 'không báo rõ khoá PII sai: ' + bad.log().split('\n').slice(-5).join(' | ').slice(0, 200));
    } finally {
      for (const b of backends) await b.stop();
      dropDb(db);
      try {
        const objs = [];
        await new Promise((res) => { const st = mc.listObjectsV2(bucket, '', true); st.on('data', (o) => objs.push(o.name)); st.on('end', res); st.on('error', res); });
        if (objs.length) await mc.removeObjects(bucket, objs);
        if (await mc.bucketExists(bucket)) await mc.removeBucket(bucket);
      } catch {}
    }
  });

  T({ id: 'DEP-04-A', title: 'Diễn tập: build trang quản trị (/admin/) + web khách hàng, chạy sau nginx theo deploy/nginx.conf.example', priority: 'P0',
    steps: ['vite build trang quản trị (VITE_BASE_PATH=/admin/ – chung tên miền; mặc định build cho tên miền riêng là /) và web khách hàng (API /api/v1 cùng tên miền)', 'Mỗi bản build phục vụ như `serve -s dist`; nginx (docker, cổng riêng) dùng nguyên nginx.conf.example, chỉ đổi cổng upstream',
      'Gọi /, /admin, /admin/dashboard, /khach-hang/dang-nhap, /auto-login?token=x, /portal, /api/v1/public/events, assets', 'Trình duyệt: đăng nhập trang quản trị + cổng khách hàng cùng tên miền, F5 ở trang con'],
    expected: 'Route SPA đều trả index.html đúng ứng dụng (không 404); /admin → 301 /admin/; /api qua backend; assets quản trị nằm ở /admin/assets, web ở /assets, đúng nội dung, không đè nhau; đăng nhập + F5 chạy, hai phiên cùng tồn tại, không lỗi JS. Phần còn làm tay: HTTPS + tên miền thật (DEP-04)' }, async (c) => {
    c.check(WEB_REPO && fs.existsSync(NGINX_EXAMPLE), 'không thấy deploy/nginx.conf.example của web khách hàng');
    const work = path.join(env.RUN_DIR, `dep04-${S.tag}`);
    const adminOut = path.join(work, 'admin-dist');
    const webOut = path.join(work, 'web-dist');
    fs.mkdirSync(work, { recursive: true });
    const nginxPort = await freePort();
    const origin = `http://127.0.0.1:${nginxPort}`;
    const viteBin = (repo) => path.join(repo, 'node_modules/.bin/vite');
    const [ba, bw] = await Promise.all([
      runAsync(viteBin(env.ADMIN_REPO), ['build', '--outDir', adminOut, '--emptyOutDir', '--logLevel', 'warn'],
        { cwd: env.ADMIN_REPO, env: childEnv({ VITE_API_URL: '/api/v1', VITE_SOCKET_URL: origin, VITE_BASE_PATH: '/admin/' }) }),
      runAsync(viteBin(WEB_REPO), ['build', '--outDir', webOut, '--emptyOutDir', '--logLevel', 'warn'],
        { cwd: WEB_REPO, env: childEnv({ VITE_API_URL: '/api/v1', VITE_ADMIN_URL: '/admin' }) }),
    ]);
    c.eq(ba.status, 0, 'build trang quản trị: ' + ba.out.slice(-300));
    c.eq(bw.status, 0, 'build web khách hàng: ' + bw.out.slice(-300));
    const adminIndex = fs.readFileSync(path.join(adminOut, 'index.html'), 'utf8');
    const webIndex = fs.readFileSync(path.join(webOut, 'index.html'), 'utf8');
    const refs = (html) => [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((u) => u.startsWith('/'));
    const adminRefs = refs(adminIndex);
    const webRefs = refs(webIndex);
    c.check(adminRefs.length >= 2 && adminRefs.every((u) => u.startsWith('/admin/')), 'trang quản trị build không theo base /admin/: ' + adminRefs.join(', '));
    c.check(webRefs.some((u) => u.startsWith('/assets/')), 'web khách hàng không có /assets/*: ' + webRefs.join(', '));
    const adminSrv = await startSpaServer(adminOut);
    const webSrv = await startSpaServer(webOut);
    let ng = null;
    let browser = null;
    try {
      let conf = fs.readFileSync(NGINX_EXAMPLE, 'utf8');
      // Chỉ đổi cổng: upstream → máy chạy kiểm thử; nginx nghe đúng cổng được map ra ngoài (redirect tuyệt đối của nginx mang cổng này)
      const swaps = [['listen 80;', `listen ${nginxPort};`], ['127.0.0.1:6666', `host.docker.internal:${env.BE_PORT}`], ['127.0.0.1:3000', `host.docker.internal:${adminSrv.port}`], ['127.0.0.1:3002', `host.docker.internal:${webSrv.port}`]];
      for (const [from, to] of swaps) {
        c.check(conf.includes(from), `nginx.conf.example không còn upstream ${from} (cập nhật case)`);
        conf = conf.split(from).join(to);
      }
      ng = await startNginx({ conf, name: `sb-e2e-nginx-${S.tag}`, port: nginxPort, containerPort: nginxPort });
      const get = (u, o = {}) => fetch(origin + u, { redirect: 'manual', ...o });
      const text = async (u) => { const r = await get(u); return { status: r.status, body: await r.text(), type: r.headers.get('content-type') || '' }; };
      // Route SPA
      for (const u of ['/', '/khach-hang/dang-nhap', '/khach-hang/sao-luu', '/auto-login?token=x', '/portal', '/portal/backups', '/giai/khong-co', '/don-vi/dang-nhap']) {
        const r = await text(u);
        c.eq(r.status, 200, `GET ${u}`);
        c.eq(r.body, webIndex, `GET ${u} không trả index.html của web khách hàng`);
      }
      const r301 = await get('/admin');
      c.eq(r301.status, 301, 'GET /admin');
      const loc = r301.headers.get('location') || '';
      c.check(loc === '/admin/' || loc === `${origin}/admin/`, '/admin không chuyển về /admin/ cùng tên miền: ' + loc);
      for (const u of ['/admin/', '/admin/dashboard', '/admin/customers/00000000-0000-0000-0000-000000000000', '/admin/license-keys']) {
        const r = await text(u);
        c.eq(r.status, 200, `GET ${u}`);
        c.eq(r.body, adminIndex, `GET ${u} không trả index.html của trang quản trị`);
      }
      const apiR = await text('/api/v1/public/events');
      c.eq(apiR.status, 200, 'GET /api/v1/public/events qua nginx');
      c.check(/json/.test(apiR.type) && Array.isArray(JSON.parse(apiR.body).items), '/api không trả JSON của backend');
      // Assets: đúng nội dung từng ứng dụng, không đè nhau
      for (const [refsOf, out, prefix] of [[adminRefs, adminOut, '/admin/'], [webRefs, webOut, '/']]) {
        for (const u of refsOf) {
          const r = await get(u);
          c.eq(r.status, 200, `GET ${u}`);
          const buf = Buffer.from(await r.arrayBuffer());
          const local = fs.readFileSync(path.join(out, u.slice(prefix.length)));
          c.check(buf.equals(local), `${u} khác file build`);
          if (u.endsWith('.js')) c.check(/javascript/.test(r.headers.get('content-type') || ''), `${u} content-type ${r.headers.get('content-type')}`);
        }
      }
      for (const u of adminRefs.filter((x) => x.endsWith('.js'))) {
        const r = await text(u.replace(/^\/admin/, ''));
        c.check(!/javascript/.test(r.type), `${u.replace(/^\/admin/, '')} (ngoài /admin) lại trả file JS của trang quản trị`);
      }
      // Trình duyệt: hai ứng dụng cùng tên miền
      browser = await launchBrowser();
      if (!browser) { c.note('Không có Chrome – bỏ phần trình duyệt'); return; }
      const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
      const errs = [];
      const direct = [];
      ctx.on('request', (rq) => { if (rq.url().includes(`:${env.BE_PORT}/`)) direct.push(rq.url()); });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errs.push(e.message));
      await p.goto(origin + '/admin');
      await p.waitForURL(`${origin}/admin/`, { timeout: 10000 });
      await p.fill('#login_email', S.A.email);
      await p.fill('#login_password', 'Admin@12345');
      await p.click('button[type=submit]');
      await p.waitForURL(/\/admin\/dashboard/, { timeout: 15000 });
      // Danh sách khách 10 dòng/trang, mới nhất trước – dữ liệu kiểm thử tích luỹ nên tìm theo tên thay vì trông vào trang 1
      const findCustomer = async () => {
        const q = p.locator('input[placeholder^="Tìm theo tên"]');
        await q.waitFor({ timeout: 15000 });
        await q.fill(S.C.org);
        await q.press('Enter');
        await p.waitForSelector(`text=${S.C.org}`, { timeout: 15000 });
      };
      await p.goto(origin + '/admin/customers');
      await findCustomer();
      await p.reload();
      await findCustomer();
      c.check(new URL(p.url()).pathname === '/admin/customers', 'F5 /admin/customers bị chuyển trang: ' + p.url());
      // Cổng khách hàng trên cùng tên miền
      const w = await ctx.newPage();
      w.on('pageerror', (e) => errs.push(e.message));
      await w.goto(origin + '/auto-login?token=x');
      await w.waitForURL((u) => u.pathname === '/khach-hang/dang-nhap', { timeout: 15000 });
      await w.waitForSelector('text=/Link đã hết hạn/', { timeout: 10000 });
      await w.fill('#username', S.C.username);
      await w.fill('#password', CUSTOMER_PASS);
      await w.click('button[type=submit]');
      await w.waitForURL((u) => u.pathname === '/khach-hang', { timeout: 15000 });
      await w.waitForSelector(`text=${S.C.org}`, { timeout: 15000 });
      await w.goto(origin + '/portal/backups');
      await w.waitForURL((u) => u.pathname === '/khach-hang/sao-luu', { timeout: 10000 });
      await w.reload();
      await w.waitForSelector('text=/Dung lượng/', { timeout: 15000 });
      // Hai phiên cùng tồn tại (khoá localStorage riêng)
      await p.goto(origin + '/admin/dashboard');
      await p.waitForSelector('aside.pt-sider, .ant-layout-sider', { timeout: 15000 });
      c.check(new URL(p.url()).pathname === '/admin/dashboard', 'phiên quản trị mất sau khi khách đăng nhập: ' + p.url());
      await w.goto(origin + '/khach-hang');
      await w.waitForSelector(`text=${S.C.org}`, { timeout: 15000 });
      c.eq(direct.length, 0, 'trình duyệt gọi thẳng backend thay vì qua /api của nginx: ' + direct.slice(0, 2).join(', '));
      c.eq(errs.length, 0, 'lỗi JS: ' + errs.slice(0, 3).join(' | '));
    } finally {
      await browser?.close().catch(() => {});
      await ng?.stop();
      await adminSrv.close();
      await webSrv.close();
      fs.rmSync(work, { recursive: true, force: true });
    }
  });
});
