// Giao diện APP DESKTOP THẬT (Electron + Playwright) cho mảng: bản quyền · sao lưu đám mây · cổng khách hàng ·
// quản trị gửi lệnh · triển khai. Thay các case thủ công cùng mã (LIC-M-*, BK-M-*, ADM-M-*, POR-M-*, DEP-*, ENV-M-02, SEC-M-01).
// Trang quản trị (:5173) và web khách hàng (:5174) chạy bằng trình duyệt headless. Mất mạng: proxy đứng trước backend.
// Giao diện desktop gọi cứng :6789 → mỗi lúc chỉ 1 app (lib/electron-app.mjs có khoá xếp hàng; app được đóng ngay khi xong).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { defineSuite } from '../lib/harness.mjs';
import { env, DESKTOP_REPO, E2E_DIR } from '../lib/env.mjs';
import { be, createAdminWithPool, createKey, activateDevice, runTag, login } from '../lib/be.mjs';
import { APP_BASE } from '../lib/electron-app.mjs';
import { launchBrowser } from '../lib/browser.mjs';
import {
  startProxy, sqlite, findCustomer, customerDetail, findActivation, createTournament, listTournaments, beSql, waitFor, sleep,
} from '../lib/cloud-helpers.mjs';
import { JudgeSim } from '../lib/judge-sim.mjs';
import * as U from '../lib/ui-cloud.mjs';

const DAY = 86400000;
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(DESKTOP_REPO, 'package.json'), 'utf8')).version;
const BE_ORIGIN = new URL(env.BE_URL).origin;
const ADMIN = env.PORTAL_URL; // trang quản trị (Vite) – /admin
const WEB = env.WEB_URL; // web khách hàng
const QUOTA_300MB = 314572800;

const fmtBytes = (n) => {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1048576) return `${(v / 1024).toFixed(1)} KB`;
  if (v < 1073741824) return `${(v / 1048576).toFixed(1)} MB`;
  return `${(v / 1073741824).toFixed(2)} GB`;
};
/** "11:18:52 3/11/2026" (toLocaleString vi-VN) → Date */
const parseVi = (s) => {
  const m = String(s).match(/(\d{1,2}):(\d{2}):(\d{2})\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? new Date(+m[6], +m[5] - 1, +m[4], +m[1], +m[2], +m[3]) : null;
};
const sortNames = (l) => l.map((x) => x.sheet_name).sort();
const custBackups = async (token, customerId) =>
  ((await be.get(`/customers/${customerId}/backups`, { token })).body?.items || []).filter((b) => !b.status || b.status === 'READY');
/** Chuyển tiếp 1 request tới backend thật (dùng trong proxy.intercept) */
async function forward(req, body) {
  const r = await fetch(BE_ORIGIN + req.url, {
    method: req.method,
    headers: { 'Content-Type': 'application/json', ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}) },
    body: ['GET', 'HEAD'].includes(req.method) ? undefined : body || undefined,
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

export default defineSuite({ id: 'ui-license-cloud', area: '10-license', title: 'Giao diện app desktop: bản quyền · sao lưu đám mây · cổng khách hàng · lệnh quản trị' }, async (t) => {
  const S = t.state;
  const tag = runTag();
  S.tag = tag;
  S.A = await createAdminWithPool('uic' + tag, { packageName: 'ENTERPRISE', computers: 20, phones: 50 });
  S.email = `e2e-uic-${tag}@test.local`;
  S.custName = `KH giao diện ${tag}`;
  // Key chính: tối đa 2 máy (để kiểm "hết chỗ" khi chuyển máy)
  // 365 ngày: LIC-M-09 tiến đồng hồ 35 ngày phải chạm hạn offline 30 ngày mà license CHƯA hết hạn
  S.key = await createKey(S.A.admin, { maxComputers: 2, maxPhones: 3, durationDays: 365, userEmail: S.email, userFullName: S.custName });
  S.proxy = await startProxy(env.BE_URL);
  S.browser = await launchBrowser();
  if (!S.browser) throw new Error('Không tìm thấy Chrome/Chromium cho trình duyệt headless (đặt CHROME_PATH)');
  S.jsErrors = [];

  // ── "Máy" desktop: cùng thư mục dữ liệu + mã phần cứng qua các lần mở lại ──
  const MACHINES = [];
  const machine = (name) => {
    const m = { name, uuid: `UI-${name}-${crypto.randomUUID()}`, dataDir: null, d: null, apiBase: S.proxy.url };
    MACHINES.push(m);
    return m;
  };
  const shut = async (m) => {
    if (!m?.d) return;
    const d = m.d;
    m.d = null;
    S.jsErrors.push(...d.errors.map((e) => `${m.name}: ${e}`));
    await d.close();
  };
  const shutAll = async () => { for (const m of MACHINES) await shut(m); };
  /** Đợi app tải xong và thanh trên cùng phản ánh đúng trạng thái bản quyền của server */
  const waitReady = async (m) => {
    const { page } = m.d;
    await page.waitForSelector('text=DigiSports', { timeout: 30000 });
    const st = (await m.d.api.get('/license/status')).body?.data || {};
    const re = st.valid ? /Gói (ENTERPRISE|Doanh nghiệp)/ : st.requireOnline ? /Cần internet để xác thực/ : /Chưa kích hoạt/;
    await U.waitText(page, re, { timeout: 30000, label: `thanh trên cùng ${re}` });
    return st;
  };
  const open = async (m) => {
    for (const x of MACHINES) if (x !== m) await shut(x);
    if (m.d) return m.d;
    // launchUiApp = launchDesktopApp + mã phần cứng giả có hiệu lực (xem lib/ui-cloud.mjs)
    m.d = await U.launchUiApp({ name: m.name, deviceUuid: m.uuid, dataDir: m.dataDir || undefined, licenseApiBase: m.apiBase });
    m.dataDir = m.d.dataDir;
    m.opened = await U.captureOpenExternal(m.d.app);
    await waitReady(m);
    return m.d;
  };
  const reopen = async (m) => { await shut(m); return open(m); };
  // Lỗi → chụp màn hình app + trang quản trị/cổng để đối chiếu (.run/ui-license-cloud-fail/); UIC_ONLY=<regex> chạy một phần (gỡ lỗi)
  const failDir = path.join(env.RUN_DIR, 'ui-license-cloud-fail');
  const only = process.env.UIC_ONLY ? new RegExp(process.env.UIC_ONLY) : null;
  const test = t.test.bind(t);
  t.test = (meta, fn) => {
    if (only && !only.test(meta.id)) return t.skip(meta, `UIC_ONLY=${process.env.UIC_ONLY}`);
    return test(meta, async (c) => {
      try {
        return await fn(c);
      } catch (e) {
        fs.mkdirSync(failDir, { recursive: true });
        const shots = [];
        for (const m of MACHINES) if (m.d) shots.push(m.d.page.screenshot({ path: path.join(failDir, `${meta.id}-${m.name}.png`) }).catch(() => {}));
        if (S.adminPage) shots.push(S.adminPage.screenshot({ path: path.join(failDir, `${meta.id}-admin.png`) }).catch(() => {}));
        if (S.portal) shots.push(S.portal.screenshot({ path: path.join(failDir, `${meta.id}-portal.png`) }).catch(() => {}));
        await Promise.all(shots);
        throw e;
      }
    });
  };
  S.M1 = machine('lic1');
  S.M2 = machine('lic2');
  S.M3 = machine('lic3');

  // ── Trình duyệt: trang quản trị + cổng khách hàng ──
  const newPage = async () => {
    const ctx = await S.browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await ctx.newPage();
    return p;
  };
  const adminPage = async () => {
    if (S.adminPage) return S.adminPage;
    const p = await newPage();
    await p.goto(`${ADMIN}/admin`);
    await p.fill('#login_email', S.A.email);
    await p.fill('#login_password', 'Admin@12345');
    await p.click('button[type=submit]');
    await p.waitForURL(/\/admin\/(dashboard|license|customers)/, { timeout: 20000 });
    S.adminPage = p;
    return p;
  };
  const adminCustomer = async (tab) => {
    const p = await adminPage();
    await p.goto(`${ADMIN}/admin/customers/${S.customerId}`);
    await p.waitForSelector(`text=${S.custName}`, { timeout: 20000 });
    if (tab) {
      await p.locator('[role=tab]', { hasText: tab }).first().click();
      await sleep(800);
    }
    return p;
  };
  const licensePage = async (m) => {
    await U.gotoHash(m.d.page, '/license-activation');
    await m.d.page.waitForSelector('text=Tính năng theo gói', { timeout: 15000 });
    return m.d.page;
  };
  /** Bấm "Làm mới" ở thẻ gói đang dùng (heartbeat + kiểm tra lại bản quyền) */
  const refreshLicense = async (m) => {
    const page = await licensePage(m);
    // Đang hợp lệ: nút "Làm mới" ở thẻ gói; đang bị khoá vì cần internet: nút "Kiểm tra lại" ở thông báo
    let btn = page.locator('button:visible', { hasText: /^\s*Làm mới\s*$/ }).first();
    if (!(await btn.count())) btn = page.locator('button:visible', { hasText: /^\s*Kiểm tra lại\s*$/ }).first();
    const label = /Kiểm tra lại/.test(await btn.innerText()) ? /Kiểm tra lại/ : /Làm mới/;
    await btn.click();
    await sleep(300);
    await waitFor(async () => label.test(await btn.innerText().catch(() => 'Làm mới Kiểm tra lại')), { timeout: 30000, label: 'Làm mới xong' });
    await sleep(500);
  };
  /** Rời bảng điểm: tải lại cửa sổ về Tổng quan (bảng điểm mở không có trận có thể làm hỏng cây React – lỗi ngoài phạm vi suite) */
  const leaveScoreboard = async (m) => {
    await m.d.page.evaluate(() => { window.location.hash = '#/'; });
    await m.d.page.reload();
    await m.d.page.waitForSelector('text=DigiSports', { timeout: 30000 });
    await sleep(1000);
  };
  const syncPage = async (m) => {
    await U.gotoHash(m.d.page, '/management/data-sync');
    const sec = m.d.page.locator('section[aria-labelledby="cloud-backups-title"]');
    await sec.waitFor({ timeout: 20000 });
    return sec;
  };
  const dialog = (page) => page.locator('[role=dialog]').last();
  const dialogText = async (page, re, timeout = 60000) => {
    const dl = dialog(page);
    await waitFor(async () => (await dl.count()) && re.test(await dl.innerText()), { timeout, interval: 300, label: `hộp thoại ${re}` })
      .catch(async () => { throw new Error(`Không thấy hộp thoại ${re} – đang hiện: "${(await dl.innerText().catch(() => '(không có hộp thoại)')).replace(/\s+/g, ' ').slice(0, 200)}"`); });
    return dl.innerText();
  };
  const dialogClick = async (page, name) => {
    await dialog(page).locator('button', { hasText: name }).last().click();
    await waitFor(async () => (await page.locator('[role=dialog]').count()) === 0, { timeout: 10000, label: 'đóng hộp thoại' }).catch(() => {});
    await sleep(300);
  };
  /** Thông báo dạng toast (antd message) của màn Đồng bộ & sao lưu – trả nội dung */
  const toastText = async (page, re, timeout = 60000) => {
    const loc = page.locator('.ant-message-notice');
    let seen = '';
    await waitFor(async () => {
      const all = await loc.allInnerTexts().catch(() => []);
      seen = all.join(' | ');
      return all.find((x) => re.test(x));
    }, { timeout, interval: 150, label: `thông báo ${re}` })
      .catch(async () => { throw new Error(`Không thấy thông báo ${re} – đang hiện: "${seen || '(không có)'}"; hộp thoại: "${(await dialog(page).innerText().catch(() => '')).slice(0, 120)}"`); });
    return (await loc.allInnerTexts()).find((x) => re.test(x));
  };
  const cloudBtn = (sec) => sec.locator('button', { hasText: /Sao lưu ngay|Đang sao lưu/ }).first();
  const rowsCount = (sec) => sec.locator('tbody tr').count();
  const names = async (m) => sortNames(await listTournaments(m.d));
  /** deviceToken hiện tại của máy (đọc trực tiếp CSDL) */
  const deviceToken = (m) => {
    const r = sqlite(m.d.dbPath, "SELECT value FROM client_session WHERE key = 'deviceToken'");
    return r?.value ? JSON.parse(r.value) : null;
  };
  /** File SQLite không được chứa token ở BẤT KỲ đâu (kể cả license_activation.api_response) */
  const assertNoToken = (c, file, tok, label) => {
    c.check(tok && tok.length > 20, `${label}: không đọc được deviceToken để đối chiếu`);
    const buf = fs.readFileSync(file);
    c.check(!buf.includes(tok), `${label}: file sao lưu chứa deviceToken`);
    const parts = tok.split('.');
    if (parts.length === 3) c.check(!buf.includes(parts[2]), `${label}: file sao lưu chứa chữ ký của deviceToken`);
    const api = sqlite(file, 'SELECT COUNT(*) AS n FROM license_activation WHERE api_response IS NOT NULL').n;
    c.eq(api, 0, `${label}: license_activation.api_response còn dữ liệu`);
  };
  const delayBackupCreate = (ms) => {
    S.proxy.intercept = async (req) => {
      if (req.method === 'POST' && /\/client\/v1\/backups$/.test(req.url)) await sleep(ms);
      return null;
    };
  };

  /** Cổng khách hàng › Thiết bị › Thao tác › Gỡ máy › xác nhận (Figma P4, Q4) */
  const portalRemoveDevice = async (p, uuid) => {
    await p.goto(`${WEB}/khach-hang/thiet-bi`);
    const row = p.locator('tr', { hasText: uuid }).first();
    await row.waitFor({ timeout: 15000 });
    const direct = row.locator('button', { hasText: 'Gỡ máy' });
    if (await direct.count()) await direct.first().click();
    else {
      await row.locator('button', { hasText: 'Thao tác' }).click();
      await p.locator('.ant-dropdown:visible .ant-dropdown-menu-item', { hasText: 'Gỡ máy' }).click();
    }
    await p.locator('.ant-modal-confirm:visible .ant-modal-confirm-btns button, .ant-popconfirm:visible button', { hasText: 'Gỡ máy' }).first().click();
    await p.waitForSelector('text=/Đã gỡ máy/', { timeout: 15000 });
  };

  // ════════════════════ Môi trường & bảo mật bản cài ════════════════════
  t.test({
    id: 'ENV-M-02', area: '00-env', title: 'Mở app desktop thật trỏ vào backend local bằng ./stack.sh desktop',
    kind: 'happy', priority: 'P0',
    steps: ['Đợi cổng 6789 trống (xếp hàng với các kiểm thử giao diện khác)', './stack.sh desktop', 'Kiểm tra server desktop, đường dẫn CSDL, backend đang trỏ tới', 'Tắt app'],
    expected: `App mở (server :6789 phục vụ giao diện); CSDL ghi vào tools/e2e/.run/desktop-ui/database.sqlite; apiBase = ${env.BE_URL}; database.sqlite trong repo không bị đụng`,
  }, async (c) => {
    const uiDir = path.join(env.RUN_DIR, 'desktop-ui');
    const repoDb = path.join(DESKTOP_REPO, 'database.sqlite');
    const stat = (f) => { try { const s = fs.statSync(f); return `${s.size}:${s.mtimeMs}`; } catch { return null; } };
    const repoBefore = stat(repoDb);
    await U.withAppPortLock('ui-license-cloud ENV-M-02', async () => {
      await waitFor(() => U.portFree(6789), { timeout: 60000, label: 'cổng 6789 trống' });
      const t0 = Date.now();
      const r = spawnSync(path.join(E2E_DIR, 'stack.sh'), ['desktop'], { cwd: E2E_DIR, encoding: 'utf8', timeout: 150000 });
      const pidFile = path.join(env.RUN_DIR, 'desktop.pid');
      const pid = Number(fs.existsSync(pidFile) ? fs.readFileSync(pidFile, 'utf8') : 0);
      try {
        c.eq(r.status, 0, 'stack.sh desktop: ' + (r.stdout + r.stderr).slice(-300));
        c.check(/App desktop đang chạy/.test(r.stdout), 'stack.sh không báo app đang chạy: ' + r.stdout.slice(-200));
        const html = await (await fetch(`${APP_BASE}/`)).text();
        c.check(/app\.bundle\.js/.test(html), 'server desktop không phục vụ giao diện');
        const st = (await (await fetch(`${APP_BASE}/api/cloud/status`)).json()).data;
        c.eq(st.apiBase, env.BE_URL.replace(/\/+$/, ''), 'App phải trỏ backend local');
        const dbFile = path.join(uiDir, 'database.sqlite');
        c.check(fs.existsSync(dbFile), 'Không có ' + dbFile);
        c.check(fs.statSync(dbFile).mtimeMs >= t0 - 1000 || fs.existsSync(dbFile + '-wal'), 'CSDL trong .run/desktop-ui chưa được mở/ghi');
        const log = fs.readFileSync(path.join(env.RUN_DIR, 'desktop.log'), 'utf8');
        const m = log.match(/Database path \((?:development|production)\):\s*(\S+)/);
        c.check(m && path.resolve(m[1]) === path.resolve(dbFile), 'App dùng CSDL: ' + (m?.[1] || '(không thấy trong log)'));
        c.check(alive(pid), 'Tiến trình app không còn chạy');
      } finally {
        // desktop.pid của stack.sh là pid tiến trình bọc (nohup) – tắt cả tiến trình Electron đang nghe :6789 (đang giữ khoá nên là app của case này)
        const listeners = () => { try { return execFileSync('lsof', ['-t', '-nP', '-iTCP:6789', '-sTCP:LISTEN'], { encoding: 'utf8' }).split('\n').filter(Boolean).map(Number); } catch { return []; } };
        S.envListeners = listeners();
        for (const x of [pid, ...S.envListeners]) { try { if (x) process.kill(x, 'SIGTERM'); } catch {} }
        await waitFor(() => U.portFree(6789), { timeout: 30000, label: 'tắt app stack.sh' })
          .catch(() => { for (const x of [pid, ...listeners()]) { try { process.kill(x, 'SIGKILL'); } catch {} } });
        await waitFor(() => U.portFree(6789), { timeout: 15000, label: 'tắt app stack.sh' });
      }
    });
    c.eq(stat(repoDb), repoBefore, 'database.sqlite trong repo bị thay đổi');
    function alive(p) { try { process.kill(p, 0); return true; } catch { return false; } }
  });

  // ════════════════════ Kích hoạt ════════════════════
  t.test({
    id: 'LIC-M-02', title: 'Nhập key sai / đã thu hồi / hết hạn / hết chỗ máy → thông báo tiếng Việt có mã lỗi, không treo',
    kind: 'error', priority: 'P0',
    steps: ['Mở app với DB trống → màn License & gói', 'Lần lượt nhập: key không tồn tại, key đã thu hồi, key hết hạn, key maxComputers=1 đã có máy khác → Kích hoạt', 'Đọc thông báo sau mỗi lần'],
    expected: 'Mỗi lần có thông báo tiếng Việt dễ hiểu (không còn câu tiếng Anh của máy chủ) kèm "Mã lỗi", nút trở lại "Kích hoạt" (không kẹt "Đang kích hoạt…"); vẫn ở màn kích hoạt, chưa kích hoạt',
  }, async (c) => {
    const revoked = await createKey(S.A.admin, { userEmail: S.email });
    c.check((await be.del(`/license-keys/${revoked.id}/revoke`, { token: S.A.admin })).status < 300, 'Thu hồi key thử');
    S.revokedKey = revoked.licenseKey;
    const expired = await createKey(S.A.admin, { userEmail: S.email });
    beSql(`UPDATE license_keys SET status='ACTIVE', activated_at = now() - interval '40 days', expires_at = now() - interval '2 days' WHERE id='${expired.id}'`);
    const full = await createKey(S.A.admin, { userEmail: S.email, maxComputers: 1 });
    c.check((await activateDevice(full.licenseKey, `E2E-OTHER-${tag}`)).status < 300, 'Máy khác kích hoạt trước');
    const d = await open(S.M1);
    const page = await licensePage(S.M1);
    const submit = page.locator('form button[type=submit]');
    const cases = [
      ['key không tồn tại', `LIC-KHONG-TON-TAI-${tag}`.toUpperCase(), /không tồn tại/i],
      ['key đã thu hồi', revoked.licenseKey, /thu hồi/i],
      ['key hết hạn', expired.licenseKey, /hết hạn/i],
      ['key hết chỗ máy', full.licenseKey, /hết số máy|tối đa 1 máy/i],
    ];
    const seen = [];
    for (const [label, key, re] of cases) {
      await page.fill('#license-page-key', key);
      await submit.click();
      const alert = page.locator('form [role=alert]');
      await waitFor(async () => (await alert.count()) && re.test(await alert.innerText()), { timeout: 30000, label: `thông báo "${label}"` })
        .catch(async () => { throw new Error(`${label}: thông báo "${(await alert.innerText().catch(() => '(không có)'))}" không khớp ${re}`); });
      await waitFor(async () => /^Kích hoạt(\s+Enter)?$/.test((await submit.innerText()).trim()) && (await submit.isEnabled()), { timeout: 15000, label: `nút Kích hoạt (${label})` });
      const txt = (await alert.innerText()).trim();
      seen.push(`${label}: ${txt}`);
      c.check(/Mã lỗi/.test(txt), `${label}: thiếu mã lỗi – "${txt}"`);
      c.check(!/\b(license|maximum|limit|not found|revoked|expired|has been)\b/i.test(txt), `${label}: thông báo còn tiếng Anh – "${txt}"`);
      c.check(await page.locator('#license-page-key').isVisible(), `${label}: không còn ở màn kích hoạt`);
      c.check(/Chưa kích hoạt/.test(await U.bodyText(page)), `${label}: thanh trên cùng không còn "Chưa kích hoạt"`);
    }
    c.eq((await d.api.get('/license/status')).body?.data?.valid, false, 'Máy vẫn chưa kích hoạt');
    c.note(seen.join(' | '));
  });

  t.test({
    id: 'LIC-M-01', title: 'Máy mới: màn đầu tiên yêu cầu kích hoạt, chấm điểm bị khoá; kích hoạt key hợp lệ → thành công, gói, hạn, số ngày, key che bớt',
    kind: 'happy', priority: 'P0',
    steps: ['Mở app với DB trống, quan sát màn đầu tiên (Tổng quan)', 'Thử vào bảng điểm Đối kháng / Đồng bộ & sao lưu', 'Màn License & gói → nhập key hợp lệ → Kích hoạt'],
    expected: 'Màn đầu (Figma M1b) "Kích hoạt để bắt đầu" có ô nhập mã, 4 bước sau và các mục thanh bên có ổ khoá, vào bảng điểm bị đưa về Tổng quan; sau kích hoạt: hộp "Đã kích hoạt gói …" (Figma S3b), gói ENTERPRISE, "Hết hạn dd/mm/yyyy · còn 365 ngày", mã key che bớt; bảng điểm mở khoá',
  }, async (c) => {
    const d = await open(S.M1);
    const { page } = d;
    await U.gotoHash(page, '/');
    await U.waitText(page, 'Kích hoạt để bắt đầu');
    c.check(await page.locator('#dashboard-license-key').isVisible(), 'Màn đầu không có ô nhập mã bản quyền');
    c.check((await page.locator('[aria-label="Đã khoá"]').count()) >= 4, 'Các bước sau bước 1 không có ổ khoá');
    c.check((await page.locator('nav [aria-label="Cần kích hoạt license"]').count()) >= 3, 'Mục thanh bên không có ổ khoá "Cần kích hoạt license"');
    for (const h of ['/bang-diem/doi-khang', '/bang-diem/quyen', '/management/data-sync']) {
      await U.gotoHash(page, h);
      // Figma M1b: chưa kích hoạt → chuyển sang License & gói (bản cũ: về Tổng quan)
      await waitFor(async () => /^#\/(license-activation)?$/.test(await U.currentHash(page)), { timeout: 8000, label: `bị chặn khi vào ${h}` })
        .catch(() => { throw new Error(`Chưa kích hoạt mà vào được ${h}`); });
    }
    // Ghi nhận cho LIC-M-05: khi chưa kích hoạt không có nút "Cổng khách hàng"
    // (Figma S3a có nút "Mở cổng khách hàng" = trang đăng nhập công khai, không phải link đăng nhập sẵn → không tính)
    const portalRe = /^\s*Cổng khách hàng\s*$/;
    S.portalBtnBeforeActivation = await page.locator('button[aria-label="Cổng khách hàng"]').count()
      + await page.locator('button', { hasText: portalRe }).count();
    const lp = await licensePage(S.M1);
    await lp.fill('#license-page-key', S.key.licenseKey);
    await lp.locator('form button[type=submit]').click();
    await U.waitText(lp, /Đã kích hoạt gói/, { timeout: 30000 });
    S.activatedAt = Date.now();
    const txt = await U.bodyText(lp);
    c.check(/ENTERPRISE|Doanh nghiệp/.test(txt), 'Không thấy tên gói');
    c.check(/Đã kích hoạt/.test(txt), 'Không thấy "Đã kích hoạt"');
    const exp = txt.match(/Hết hạn\s+(\d{1,2}\/\d{1,2}\/\d{4})\s*·\s*còn\s+(\d+)\s+ngày/);
    c.check(exp, 'Không thấy "Hết hạn … · còn … ngày"');
    c.check(+exp[2] >= 364 && +exp[2] <= 366, 'Số ngày còn lại: ' + exp[2]);
    const masked = (await lp.locator('dd.font-mono').first().innerText()).trim();
    c.check(masked !== S.key.licenseKey && masked.includes('•') && masked.endsWith(S.key.licenseKey.slice(-4)), 'Key không được che bớt: ' + masked);
    c.check(!txt.includes(S.key.licenseKey), 'Key đầy đủ hiện trên màn hình');
    // Figma S3b: không tự chuyển trang – bấm "Về Tổng quan"
    await lp.locator('[data-testid=license-go-home]').click();
    await waitFor(async () => (await U.currentHash(lp)) === '#/', { timeout: 8000, label: 'về Tổng quan' });
    await U.waitText(lp, /Gói (ENTERPRISE|Doanh nghiệp)/);
    await waitFor(async () => (await lp.locator('[aria-label="Đã khoá"], nav [aria-label="Cần kích hoạt license"]').count()) === 0, { timeout: 8000, label: 'bảng điểm mở khoá' });
    S.customerId = (await findCustomer(S.A.admin, S.email))?.id;
    c.check(S.customerId, 'Không thấy khách hàng trên backend');
    c.note(`Màn đầu tiên là Tổng quan có khung kích hoạt (thay cho chuyển hẳn sang màn "Kích hoạt bản quyền"); key hiển thị ${masked}`);
  });

  // ════════════════════ Cổng khách hàng ════════════════════
  t.test({
    id: 'LIC-M-04', area: '85-portal', title: 'Nút "Cổng khách hàng" mở trình duyệt hệ thống và đăng nhập sẵn; bấm lần 2 tạo link mới; link cũ không dùng lại được',
    kind: 'happy', priority: 'P0',
    steps: ['Màn License → bấm "Cổng khách hàng" (chặn shell.openExternal ở main process để lấy URL)', 'Mở URL bằng trình duyệt headless', 'Bấm nút ở thanh trên cùng lần 2 → mở link mới', 'Dán lại link cũ ở trình duyệt khác'],
    expected: `App gọi trình duyệt hệ thống (shell.openExternal, không mở cửa sổ Electron) với ${WEB}/auto-login?token=…; vào thẳng /khach-hang thấy khách hàng và máy này Online; link lần 2 khác link 1 và vẫn vào được; link cũ → trang đăng nhập báo "đã được sử dụng hoặc hết hạn"`,
  }, async (c) => {
    const d = await open(S.M1);
    const page = await licensePage(S.M1);
    await U.waitText(page, 'Tài khoản khách hàng');
    const winBefore = d.app.windows().length;
    const n0 = (await S.M1.opened()).length;
    await page.locator('button:visible', { hasText: 'Cổng khách hàng' }).click();
    await waitFor(async () => (await S.M1.opened()).length > n0, { timeout: 20000, label: 'mở trình duyệt' });
    const url1 = (await S.M1.opened()).at(-1);
    c.check(url1.startsWith(`${WEB}/auto-login?token=`), 'URL: ' + url1.replace(/token=.*/, 'token=…'));
    await sleep(500);
    c.eq(d.app.windows().length, winBefore, 'Không được mở cửa sổ Electron mới');
    const p1 = await newPage();
    await p1.goto(url1);
    await p1.waitForURL((u) => u.pathname === '/khach-hang', { timeout: 20000 });
    await p1.waitForSelector(`text=${S.custName}`, { timeout: 20000 });
    const row = p1.locator('tr', { hasText: S.M1.uuid });
    await row.first().waitFor({ timeout: 15000 });
    c.check(/Online/.test(await row.first().innerText()), 'Máy này không "Online" trên cổng: ' + (await row.first().innerText()));
    c.check(!p1.url().includes('token='), 'token còn trên thanh địa chỉ');
    S.portal = p1;
    // Lần 2: nút ở thanh trên cùng
    await page.locator('button[aria-label="Cổng khách hàng"]').click();
    await waitFor(async () => (await S.M1.opened()).length > n0 + 1, { timeout: 20000, label: 'mở trình duyệt lần 2' });
    const url2 = (await S.M1.opened()).at(-1);
    c.check(url2 !== url1, 'Lần 2 phải tạo link mới');
    const p2 = await newPage();
    await p2.goto(url2);
    await p2.waitForURL((u) => u.pathname === '/khach-hang', { timeout: 20000 });
    await p2.context().close();
    const p3 = await newPage();
    await p3.goto(url1);
    await p3.waitForURL((u) => u.pathname === '/khach-hang/dang-nhap', { timeout: 20000 });
    await p3.waitForSelector('text=/đã được sử dụng|hết hạn/i', { timeout: 10000 });
    await p3.context().close();
  });

  t.test({
    id: 'POR-M-01', area: '85-portal', title: 'Từ app mở cổng – tự đăng nhập, banner mật khẩu tạm, đặt mật khẩu mới không cần mật khẩu cũ',
    kind: 'happy', priority: 'P0',
    steps: ['(Tiếp LIC-M-04) cổng đã đăng nhập từ app', 'Quan sát banner', 'Tài khoản → đặt mật khẩu mới, bỏ trống mật khẩu hiện tại → Đổi mật khẩu', 'Đăng nhập bằng mật khẩu mới'],
    expected: 'Đã đăng nhập sẵn; banner "Bạn đang dùng mật khẩu tạm"; ô mật khẩu hiện tại ghi "không bắt buộc"; đổi thành công, banner biến mất; đăng nhập được bằng mật khẩu mới',
  }, async (c) => {
    const p = S.portal;
    c.check(p, 'Thiếu phiên cổng từ LIC-M-04');
    await p.goto(`${WEB}/khach-hang`);
    await p.waitForSelector(`text=${S.custName}`, { timeout: 20000 });
    c.check(await p.locator('text=Bạn đang dùng mật khẩu tạm').count(), 'Không có banner "đang dùng mật khẩu tạm"');
    await p.goto(`${WEB}/khach-hang/tai-khoan`);
    await p.waitForSelector('text=Đổi mật khẩu', { timeout: 15000 });
    await p.waitForSelector('text=/không bắt buộc/', { timeout: 10000 });
    S.portalPass = 'KhachUi@' + tag.slice(0, 6);
    await p.getByLabel('Mật khẩu mới', { exact: true }).fill(S.portalPass);
    await p.getByLabel('Nhập lại mật khẩu mới', { exact: true }).fill(S.portalPass);
    await p.locator('button[type=submit]', { hasText: 'Đổi mật khẩu' }).click();
    await p.waitForSelector('.ant-message-success, .ant-message-notice-success', { timeout: 15000 });
    await p.goto(`${WEB}/khach-hang`);
    await p.waitForSelector(`text=${S.custName}`, { timeout: 20000 });
    await sleep(800);
    c.eq(await p.locator('text=Bạn đang dùng mật khẩu tạm').count(), 0, 'Banner mật khẩu tạm vẫn còn');
    const user = (await be.get('/portal/overview', { token: await login(S.email, S.portalPass).catch(() => null) })).status;
    c.eq(user, 200, 'Đăng nhập bằng mật khẩu mới');
  });

  t.test({
    id: 'LIC-M-05', title: 'Bấm "Cổng khách hàng" khi mất mạng / khi chưa kích hoạt → thông báo rõ, không mở tab trống, không treo nút',
    kind: 'error', priority: 'P1',
    steps: ['(LIC-M-01) khi chưa kích hoạt: không có nút Cổng khách hàng', 'Ngắt mạng (proxy chặn kết nối tới máy chủ)', 'Màn License → bấm "Cổng khách hàng"; thanh trên cùng → bấm biểu tượng Cổng khách hàng'],
    expected: 'Chưa kích hoạt: nút không hiện; mất mạng: hiện "Không kết nối được máy chủ…", không gọi mở trình duyệt, nút trở lại bình thường',
  }, async (c) => {
    c.eq(S.portalBtnBeforeActivation, 0, 'Khi chưa kích hoạt vẫn có nút "Cổng khách hàng"');
    await open(S.M1);
    const page = await licensePage(S.M1);
    await U.waitText(page, 'Tài khoản khách hàng');
    const n0 = (await S.M1.opened()).length;
    S.proxy.mode = 'down';
    try {
      const btn = page.locator('button:visible', { hasText: 'Cổng khách hàng' });
      await btn.click();
      await U.waitText(page, /Không kết nối được máy chủ/, { timeout: 30000 });
      await waitFor(async () => btn.isEnabled(), { timeout: 10000, label: 'nút hết bận' });
      c.check(/Cổng khách hàng/.test(await btn.innerText()), 'Nút đổi chữ');
      await page.locator('button[aria-label="Cổng khách hàng"]').click();
      await page.waitForSelector('.ant-message-error >> text=/kết nối/i', { timeout: 30000 });
      await waitFor(async () => page.locator('button[aria-label="Cổng khách hàng"]').isEnabled(), { timeout: 10000, label: 'nút thanh trên hết bận' });
      await sleep(1000);
      c.eq((await S.M1.opened()).length, n0, 'Không được mở trình duyệt khi lỗi');
    } finally { S.proxy.mode = 'pass'; }
  });

  // ════════════════════ Lệnh từ quản trị ════════════════════
  t.test({
    id: 'ADM-M-03', area: '80-admin', title: 'Trang quản trị gửi thông báo → app desktop hiện thông báo; lịch sử lệnh chuyển Hoàn tất',
    kind: 'happy', priority: 'P0',
    steps: ['Trang quản trị → Khách hàng → chi tiết → Lệnh từ xa → Gửi thông báo (tiêu đề + nội dung) → Gửi lệnh', 'App desktop: màn License bấm "Làm mới" (kiểm tra ngay thay vì chờ heartbeat)', 'Trang quản trị: Lịch sử lệnh → Làm mới'],
    expected: 'App hiện thông báo nổi đúng tiêu đề; lịch sử lệnh: "Chờ máy nhận" → "Hoàn tất"',
  }, async (c) => {
    S.msgTitle = `Thông báo giải Vovinam BTA – ${tag}`;
    S.msgBody = 'Dòng 1: Lịch thi đấu đổi sang 7 giờ sáng\nDòng 2: Đề nghị các đơn vị có mặt đúng giờ';
    const p = await adminCustomer('Lệnh từ xa');
    await p.locator('label.ant-radio-button-wrapper', { hasText: 'Gửi thông báo' }).click();
    await p.getByLabel('Tiêu đề').fill(S.msgTitle);
    await p.getByLabel('Nội dung').fill(S.msgBody);
    await p.locator('button', { hasText: 'Gửi lệnh' }).click();
    await p.waitForSelector('text=/Đã tạo \\d+ lệnh/', { timeout: 15000 });
    // nút "Làm mới" có cả trong tab License (A18) → chỉ tìm trong tab Lệnh từ xa đang mở
    const hist = p.locator('.ant-tabs-tabpane-active .ant-card', { hasText: 'Lịch sử lệnh' }).last();
    await hist.locator('tr', { hasText: S.msgTitle }).first().waitFor({ timeout: 15000 });
    c.check(/Chờ máy nhận/.test(await hist.locator('tr', { hasText: S.msgTitle }).first().innerText()), 'Lệnh mới không ở trạng thái "Chờ máy nhận"');
    await open(S.M1);
    await refreshLicense(S.M1);
    const page = S.M1.d.page;
    const notice = page.locator('.ant-notification-notice', { hasText: S.msgTitle });
    await notice.first().waitFor({ timeout: 30000 }).catch(() => { throw new Error('App không hiện thông báo từ quản trị'); });
    await waitFor(async () => {
      await hist.locator('button', { hasText: 'Làm mới' }).click();
      await sleep(800);
      // "Tất cả máy": mỗi máy đang kích hoạt của khách 1 lệnh – lệnh của máy này phải Hoàn tất
      return (await hist.locator('tr', { hasText: S.msgTitle }).allInnerTexts()).some((x) => /Hoàn tất/.test(x));
    }, { timeout: 30000, interval: 1000, label: 'lịch sử lệnh "Hoàn tất"' });
  });

  t.test({
    id: 'LIC-M-06', title: 'Thông báo MESSAGE: đúng dấu tiếng Việt và xuống dòng; đã đọc thì không hiện lại sau khi khởi động lại',
    kind: 'happy', priority: 'P0',
    steps: ['(Tiếp ADM-M-03) đọc thông báo nổi trên app', 'Bấm đóng thông báo (= đã đọc)', 'Khởi động lại app, bấm Làm mới ở màn License'],
    expected: 'Tiêu đề/nội dung đúng dấu, nội dung giữ xuống dòng; sau khi đóng: không còn trong danh sách chưa đọc và không hiện lại sau khởi động lại; lệnh trên quản trị = Hoàn tất',
  }, async (c) => {
    const d = await open(S.M1);
    const page = d.page;
    const notice = page.locator('.ant-notification-notice', { hasText: S.msgTitle }).first();
    await notice.waitFor({ timeout: 10000 });
    c.eq((await notice.locator('.ant-notification-notice-message').innerText()).trim(), S.msgTitle, 'Tiêu đề');
    const desc = (await notice.locator('.ant-notification-notice-description').innerText()).trim();
    c.eq(desc, S.msgBody, 'Nội dung (phải giữ xuống dòng)');
    await notice.locator('.ant-notification-notice-close').click();
    await waitFor(async () => !((await d.api.get('/cloud/messages?unread=1')).body?.data || []).some((m) => m.title === S.msgTitle),
      { timeout: 10000, label: 'đánh dấu đã đọc' });
    await reopen(S.M1);
    await refreshLicense(S.M1);
    await sleep(4000);
    c.eq(await S.M1.d.page.locator('.ant-notification-notice', { hasText: S.msgTitle }).count(), 0, 'Thông báo đã đọc hiện lại sau khởi động lại');
    const cmds = (await be.get(`/customers/${S.customerId}/commands`, { token: S.A.admin })).body;
    const mine = (Array.isArray(cmds) ? cmds : cmds?.items || []).filter((x) => x.type === 'MESSAGE' && x.payload?.title === S.msgTitle);
    c.check(mine.some((x) => x.status === 'DONE'), 'Lệnh trên backend chưa DONE: ' + JSON.stringify(mine.map((x) => x.status)));
  });

  // ════════════════════ Sao lưu đám mây ════════════════════
  t.test({
    id: 'BK-M-01', area: '60-backup', title: 'Tab "Sao lưu đám mây": đã kết nối, khách hàng, thanh dung lượng, lần sao lưu cuối, tự động 24 giờ, bảng bản sao lưu',
    kind: 'happy', priority: 'P0',
    steps: ['Có sẵn bản Tự động (sau kích hoạt) + 1 bản Thủ công', 'Quản lý dữ liệu (Đồng bộ & sao lưu) → tab Sao lưu đám mây'],
    expected: '"Đã kết nối", tên khách hàng, "X / 300.0 MB" đúng tổng dung lượng và thanh tiến độ đúng tỉ lệ, lần sao lưu cuối = bản mới nhất, "Tự động sao lưu mỗi 24 giờ"; bảng có cột Thời gian/Máy/Loại/Kích thước, loại hiện Tự động / Thủ công',
  }, async (c) => {
    const d = await open(S.M1);
    await createTournament(d, { sheet: `Giải A ${tag}` });
    await createTournament(d, { sheet: `Giải B ${tag}` });
    await waitFor(async () => (await custBackups(S.A.admin, S.customerId)).some((b) => b.kind === 'SCHEDULED'), { timeout: 60000, label: 'bản tự động sau kích hoạt' });
    await waitFor(async () => !(await d.api.get('/cloud/status')).body?.data?.backupBusy, { timeout: 60000, label: 'sao lưu nền xong' });
    const mk = await d.api.post('/cloud/backups', { label: `Thủ công ${tag}` });
    c.eq(mk.status, 200, 'Tạo bản thủ công');
    const sec = await syncPage(S.M1);
    await sec.locator('button', { hasText: 'Làm mới danh sách' }).click();
    await sleep(1500);
    const list = (await d.api.get('/cloud/backups')).body.data;
    const used = list.quota.usedBytes;
    await U.waitText(d.page, `${fmtBytes(used)} / ${fmtBytes(QUOTA_300MB)}`, { timeout: 15000 });
    const txt = await sec.innerText();
    c.check(/Đã kết nối/.test(txt), 'Không thấy "Đã kết nối"');
    c.check(txt.includes(S.custName), 'Không thấy tên khách hàng');
    c.check(txt.includes(`${fmtBytes(used)} / 300.0 MB`), `Dung lượng không phải "${fmtBytes(used)} / 300.0 MB"`);
    const pb = sec.locator('[role=progressbar][aria-label="Dung lượng đã dùng"]');
    c.eq(Number(await pb.getAttribute('aria-valuenow')), Math.round((used / QUOTA_300MB) * 100), 'Thanh dung lượng');
    c.check(/Tự động sao lưu mỗi 24 giờ/.test(txt), 'Không thấy chế độ tự động 24 giờ');
    const newest = list.items.reduce((a, b) => (Date.parse(b.createdAt) > Date.parse(a.createdAt) ? b : a));
    const shown = parseVi((txt.split('Lần sao lưu cuối')[1] || '').slice(0, 40));
    c.check(shown && Math.abs(shown - Date.parse(newest.createdAt)) < 2000, `Lần sao lưu cuối hiện ${shown} – bản mới nhất ${newest.createdAt}`);
    const heads = (await sec.locator('thead th').allInnerTexts()).map((s) => s.trim().toLowerCase());
    for (const h of ['thời gian', 'máy', 'loại', 'kích thước']) c.check(heads.includes(h), `Thiếu cột ${h}: ${heads.join(',')}`);
    c.eq(await rowsCount(sec), list.items.length, 'Số dòng');
    c.check(await sec.locator('tbody tr', { hasText: 'Tự động' }).count(), 'Không thấy loại "Tự động"');
    c.check(await sec.locator('tbody tr', { hasText: 'Thủ công' }).count(), 'Không thấy loại "Thủ công"');
    c.check(await sec.locator('tbody tr', { hasText: os.hostname() }).count(), 'Cột Máy không có tên máy');
  });

  t.test({
    id: 'BK-M-02', area: '60-backup', title: 'Bấm "Sao lưu ngay": nút khoá "Đang sao lưu…", bấm liên tục không tạo thêm bản, xong báo thành công, bản mới lên đầu, giờ đúng',
    kind: 'happy', priority: 'P0',
    steps: ['(Mạng chậm 2,5 giây) bấm "Sao lưu ngay"', 'Bấm tiếp 2 lần khi đang chạy (cả nút ở thẻ trạng thái)', 'Đọc thông báo, xem bảng'],
    expected: 'Nút "Đang sao lưu…" bị khoá; chỉ tạo đúng 1 bản; báo "Đã sao lưu dữ liệu lên đám mây."; bản mới ở dòng đầu, giờ hiển thị đúng giờ hiện tại (±2 phút); dung lượng tăng; file sao lưu tải về không chứa deviceToken ở bất kỳ bảng nào (kể cả license_activation.api_response)',
  }, async (c) => {
    const d = await open(S.M1);
    const sec = await syncPage(S.M1);
    const before = (await custBackups(S.A.admin, S.customerId)).length;
    const usedBefore = (await d.api.get('/cloud/backups')).body.data.quota.usedBytes;
    delayBackupCreate(2500);
    try {
      const btn = cloudBtn(sec);
      await btn.click();
      await waitFor(async () => /Đang sao lưu…/.test(await btn.innerText()) && !(await btn.isEnabled()), { timeout: 10000, label: 'nút "Đang sao lưu…"' });
      await btn.click({ force: true, timeout: 2000 }).catch(() => {});
      await btn.click({ force: true, timeout: 2000 }).catch(() => {});
      await d.page.locator('section[aria-labelledby="sync-card-cloud"] button', { hasText: 'Sao lưu ngay' }).click({ force: true, timeout: 2000 }).catch(() => {});
      await toastText(d.page, /Đã sao lưu dữ liệu lên đám mây\./);
    } finally { S.proxy.intercept = null; }
    await sleep(1500);
    c.eq((await custBackups(S.A.admin, S.customerId)).length, before + 1, 'Số bản trên máy chủ (bấm liên tục tạo thêm bản?)');
    c.check(/Sao lưu ngay/.test(await cloudBtn(sec).innerText()) && (await cloudBtn(sec).isEnabled()), 'Nút chưa trở lại "Sao lưu ngay"');
    const first = await sec.locator('tbody tr').first().innerText();
    const at = parseVi(first);
    c.check(at && Math.abs(at - Date.now()) < 120000, `Giờ của bản mới hiển thị "${first.split('\t')[0]}" lệch giờ hiện tại`);
    c.check(/Thủ công/.test(first), 'Dòng đầu không phải bản thủ công vừa tạo');
    const usedAfter = (await d.api.get('/cloud/backups')).body.data.quota.usedBytes;
    c.check(usedAfter > usedBefore, 'Dung lượng không tăng');
    c.check((await sec.innerText()).includes(`${fmtBytes(usedAfter)} / 300.0 MB`), 'Thanh dung lượng chưa cập nhật');
    // Bảo mật: bản sao lưu đám mây vừa tạo không chứa token thiết bị ở bất kỳ bảng nào
    const newest = (await custBackups(S.A.admin, S.customerId)).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    const u = await be.get(`/backups/${newest.id}/download-url`, { token: S.A.admin });
    c.eq(u.status, 200, 'download-url');
    const raw = zlib.gunzipSync(Buffer.from(await (await fetch(u.body.url)).arrayBuffer()));
    const f = path.join(S.M1.dataDir, `cloud-${newest.id}.sqlite`);
    fs.writeFileSync(f, raw);
    assertNoToken(c, f, deviceToken(S.M1), 'Sao lưu đám mây');
  });

  t.test({
    id: 'BK-M-03', area: '60-backup', title: 'Khôi phục: hộp xác nhận đầy đủ, Huỷ không đổi gì, Đồng ý → thành công, tải lại màn hình, giải quay về, license giữ nguyên',
    kind: 'happy', priority: 'P0',
    steps: ['Sao lưu mốc (Giải A + B)', 'Xoá Giải B, thêm Giải C', 'Chọn bản mốc → Khôi phục → đọc hộp xác nhận → Hủy', 'Làm lại → Khôi phục'],
    expected: 'Hộp xác nhận nêu thời điểm bản sao lưu, cảnh báo thay thế dữ liệu, có sao lưu trước khôi phục, bản quyền giữ nguyên; Hủy: không đổi gì; Đồng ý: báo thành công, màn hình tự tải lại, giải = A + B, license vẫn hợp lệ, bảng có bản "Trước khôi phục"',
  }, async (c) => {
    const d = await open(S.M1);
    const mk = await d.api.post('/cloud/backups', { label: `Mốc khôi phục ${tag}` });
    c.eq(mk.status, 200, 'Tạo bản mốc');
    S.markBackup = mk.body.data;
    S.markNames = await names(S.M1);
    const list = await listTournaments(d);
    await d.api.del(`/competition-dk/${list.find((x) => x.sheet_name === `Giải B ${tag}`).id}`);
    await createTournament(d, { sheet: `Giải C ${tag}` });
    const changed = await names(S.M1);
    const sec = await syncPage(S.M1);
    await sec.locator('button', { hasText: 'Làm mới danh sách' }).click();
    const row = sec.locator('tbody tr', { hasText: `Mốc khôi phục ${tag}` }).first();
    await row.waitFor({ timeout: 15000 });
    const rowTime = (await row.innerText()).split('\t')[0].trim();
    const preCount = (await custBackups(S.A.admin, S.customerId)).filter((b) => b.kind === 'PRE_RESTORE').length;
    await row.locator('button', { hasText: 'Khôi phục' }).click();
    // Figma S2c: "Khôi phục bản {thời điểm}?"
    const q = await dialogText(d.page, /Khôi phục bản/);
    c.check(q.includes(rowTime), `Hộp xác nhận không nêu thời điểm ${rowTime}: ${q}`);
    c.check(/thay bằng/.test(q), 'Thiếu cảnh báo thay thế dữ liệu');
    c.check(/sao lưu dữ liệu hiện tại/.test(q), 'Thiếu thông tin sao lưu trước khôi phục');
    c.check(/bản quyền được giữ nguyên/i.test(q), 'Thiếu thông tin bản quyền giữ nguyên');
    await dialogClick(d.page, /Huỷ|Hủy/);
    await sleep(1500);
    c.eq(JSON.stringify(await names(S.M1)), JSON.stringify(changed), 'Hủy mà dữ liệu vẫn đổi');
    c.eq((await custBackups(S.A.admin, S.customerId)).filter((b) => b.kind === 'PRE_RESTORE').length, preCount, 'Hủy mà vẫn tạo bản Trước khôi phục');
    await row.locator('button', { hasText: 'Khôi phục' }).click();
    await dialogText(d.page, /Khôi phục bản/);
    // Figma S2d: tiến trình từng bước rồi tự tải lại màn hình (không còn hộp "Khôi phục thành công" + OK)
    await d.page.evaluate(() => { window.__e2eMark = 1; });
    await dialogClick(d.page, 'Khôi phục');
    await waitFor(async () => (await d.page.evaluate(() => window.__e2eMark).catch(() => 1)) === undefined, { timeout: 90000, label: 'màn hình tải lại' });
    await waitReady(S.M1);
    c.eq(JSON.stringify(await names(S.M1)), JSON.stringify(S.markNames), 'Giải sau khôi phục');
    c.eq((await d.api.get('/license/status')).body?.data?.valid, true, 'License sau khôi phục');
    const sec2 = await syncPage(S.M1);
    await sec2.locator('tbody tr', { hasText: 'Trước khôi phục' }).first().waitFor({ timeout: 15000 });
  });

  t.test({
    id: 'BK-M-05', area: '60-backup', title: 'Mất mạng giữa lúc sao lưu → báo "Sao lưu thất bại" + lý do, nút không kẹt, dữ liệu không đổi; có mạng lại sao lưu được',
    kind: 'error', priority: 'P0',
    steps: ['Bấm Sao lưu ngay; đường truyền đứt khi đang tải file lên (proxy trả địa chỉ tải lên chết sau 2 giây)', 'Bấm Sao lưu ngay khi mất mạng hẳn (proxy chặn kết nối)', 'Có mạng lại → Sao lưu ngay'],
    expected: 'Hai lần đầu: hộp lỗi "Sao lưu thất bại: …" nêu lý do (tải lên thất bại / không kết nối được máy chủ), nút trở lại "Sao lưu ngay", giải không đổi, bản dở dang không có trong danh sách; lần sau thành công',
  }, async (c) => {
    const d = await open(S.M1);
    const sec = await syncPage(S.M1);
    const before = await names(S.M1);
    const readyBefore = (await custBackups(S.A.admin, S.customerId)).length;
    const rowsBefore = await rowsCount(sec);
    let createdId = null;
    S.proxy.intercept = async (req, body) => {
      if (req.method === 'POST' && /\/client\/v1\/backups$/.test(req.url)) {
        await sleep(2000);
        const r = await forward(req, body);
        createdId = r.body?.id;
        return { status: r.status, body: { ...r.body, uploadUrl: 'http://127.0.0.1:1/dead-upload' } };
      }
      return null;
    };
    try {
      await cloudBtn(sec).click();
      await waitFor(async () => /Đang sao lưu…/.test(await cloudBtn(sec).innerText()), { timeout: 10000, label: '"Đang sao lưu…"' });
      const e1 = await toastText(d.page, /Sao lưu thất bại/);
      c.check(/Tải bản sao lưu lên thất bại/.test(e1), 'Lý do lỗi: ' + e1);
      await waitFor(async () => /Sao lưu ngay/.test(await cloudBtn(sec).innerText()), { timeout: 10000, label: 'nút trở lại' }).catch(() => {});
      c.check(/Sao lưu ngay/.test(await cloudBtn(sec).innerText()) && (await cloudBtn(sec).isEnabled()), 'Nút kẹt sau lỗi tải lên');
      S.proxy.intercept = null;
      S.proxy.mode = 'down';
      await cloudBtn(sec).click();
      const e2 = await toastText(d.page, /Sao lưu thất bại.*(kết nối|internet)/i);
      c.check(/kết nối|internet/i.test(e2), 'Lý do lỗi khi mất mạng: ' + e2);
      await waitFor(async () => /Sao lưu ngay/.test(await cloudBtn(sec).innerText()), { timeout: 10000, label: 'nút trở lại' }).catch(() => {});
      c.check(/Sao lưu ngay/.test(await cloudBtn(sec).innerText()) && (await cloudBtn(sec).isEnabled()), 'Nút kẹt sau lỗi mất mạng');
    } finally { S.proxy.intercept = null; S.proxy.mode = 'pass'; }
    c.eq(JSON.stringify(await names(S.M1)), JSON.stringify(before), 'Dữ liệu giải');
    c.eq((await custBackups(S.A.admin, S.customerId)).length, readyBefore, 'Bản dở dang thành bản hợp lệ');
    await sec.locator('button', { hasText: 'Làm mới danh sách' }).click();
    await sleep(1500);
    c.eq(await rowsCount(sec), rowsBefore, 'Bảng có thêm dòng dở dang');
    if (createdId) c.eq(await sec.locator(`tbody tr[data-id="${createdId}"]`).count(), 0, 'bản dở dang');
    await sleep(5500); // đợi toast lỗi trước biến mất
    await cloudBtn(sec).click();
    await toastText(d.page, /Đã sao lưu dữ liệu lên đám mây\./);
    c.eq((await custBackups(S.A.admin, S.customerId)).length, readyBefore + 1, 'Sao lưu lại sau khi có mạng');
  });

  t.test({
    id: 'BK-M-06', area: '60-backup', title: 'Tắt ngang app giữa lúc khôi phục → mở lại được, dữ liệu nguyên vẹn (cũ hoặc mới, không nửa vời), có bản an toàn',
    kind: 'error', priority: 'P0',
    steps: ['Thêm Giải D (khác bản mốc)', 'Khôi phục bản mốc → Đồng ý', 'Khi app đang khôi phục (đã có bản an toàn tại máy, đang chờ máy chủ xác nhận bản "Trước khôi phục") → giết tiến trình app (như Task Manager)', 'Mở lại app'],
    expected: 'App mở được, PRAGMA integrity_check = ok; giải là bộ cũ (A,B,D) hoặc bộ mốc (A,B) – không lẫn; có bản an toàn trong <userData>/backups/pre-restore chứa dữ liệu cũ; máy chủ có bản "Trước khôi phục"; không kẹt trạng thái bận',
  }, async (c) => {
    const d = await open(S.M1);
    await createTournament(d, { sheet: `Giải D ${tag}` });
    const oldNames = await names(S.M1);
    const userData = await d.app.evaluate(({ app }) => app.getPath('userData'));
    const safeDir = path.join(userData, 'backups', 'pre-restore');
    const safeBefore = new Set(fs.existsSync(safeDir) ? fs.readdirSync(safeDir) : []);
    const preBefore = (await custBackups(S.A.admin, S.customerId)).filter((b) => b.kind === 'PRE_RESTORE').map((b) => b.id);
    let held = false;
    S.proxy.intercept = async (req, body) => {
      if (req.method === 'POST' && /\/client\/v1\/backups\/[^/]+\/complete$/.test(req.url)) {
        const r = await forward(req, body);
        held = true;
        await sleep(20000);
        return r;
      }
      return null;
    };
    try {
      const sec = await syncPage(S.M1);
      const row = sec.locator('tbody tr', { hasText: `Mốc khôi phục ${tag}` }).first();
      await row.locator('button', { hasText: 'Khôi phục' }).click();
      await dialogText(d.page, /Khôi phục bản/);
      await dialogClick(d.page, 'Khôi phục');
      await waitFor(() => held, { timeout: 60000, label: 'app đang khôi phục' });
      const newSafe = () => (fs.existsSync(safeDir) ? fs.readdirSync(safeDir).filter((f) => !safeBefore.has(f) && f.endsWith('.sqlite')) : []);
      await waitFor(() => newSafe().length > 0, { timeout: 10000, label: 'bản an toàn tại máy' });
      S.M1.d.app.process().kill('SIGKILL');
      await shut(S.M1);
      S.safeCopy = path.join(safeDir, newSafe().sort().at(-1));
    } finally { S.proxy.intercept = null; }
    await open(S.M1);
    const integ = sqlite(S.M1.d.dbPath, 'PRAGMA integrity_check');
    c.eq(Object.values(integ || {})[0], 'ok', 'integrity_check');
    const now = await names(S.M1);
    c.check(JSON.stringify(now) === JSON.stringify(oldNames) || JSON.stringify(now) === JSON.stringify(S.markNames), `Dữ liệu nửa vời: ${JSON.stringify(now)}`);
    c.note(`Sau khi mở lại: ${JSON.stringify(now) === JSON.stringify(oldNames) ? 'bản cũ (trước khôi phục)' : 'bản đã khôi phục'}`);
    const safeNames = sqlite(S.safeCopy, 'SELECT sheet_name FROM competition_dk ORDER BY sheet_name', [], { all: true }).map((x) => x.sheet_name);
    c.eq(JSON.stringify(safeNames.sort()), JSON.stringify(oldNames), 'Bản an toàn tại máy');
    const pre = (await custBackups(S.A.admin, S.customerId)).filter((b) => b.kind === 'PRE_RESTORE' && !preBefore.includes(b.id));
    c.check(pre.length >= 1, 'Máy chủ không có bản "Trước khôi phục" mới');
    c.eq((await S.M1.d.api.get('/cloud/status')).body?.data?.backupBusy ?? null, null, 'Trạng thái bận');
    c.eq((await S.M1.d.api.get('/license/status')).body?.data?.valid, true, 'License');
  });

  t.test({
    id: 'BK-M-09', area: '60-backup', title: 'Sao lưu tại máy: tải file DigiSports_Backup_<thời gian>.sqlite có đủ giải',
    kind: 'happy', priority: 'P1',
    steps: ['Đồng bộ & sao lưu → thẻ "Sao lưu trên máy" → Sao lưu ngay', 'Lưu file (bắt sự kiện tải xuống của Electron thay cho hộp Lưu file)', 'Mở file bằng SQLite'],
    expected: 'Tên file DigiSports_Backup_<thời gian>.sqlite, tải xong, là CSDL SQLite hợp lệ có đủ các giải hiện có; không chứa deviceToken ở bất kỳ bảng nào',
  }, async (c) => {
    const d = await open(S.M1);
    const dir = path.join(S.M1.dataDir, 'downloads');
    const dl = await U.captureDownloads(d.app, dir);
    await syncPage(S.M1);
    await d.page.locator('section[aria-labelledby="sync-card-local"] button', { hasText: 'Sao lưu ngay' }).click();
    const rec = await waitFor(async () => (await dl()).find((x) => x.state === 'completed'), { timeout: 30000, label: 'tải file xong' });
    c.check(/^DigiSports_Backup_.+\.sqlite$/.test(rec.name), 'Tên file: ' + rec.name);
    c.eq(fs.readFileSync(rec.path).subarray(0, 15).toString('latin1'), 'SQLite format 3', 'header');
    const inFile = sqlite(rec.path, 'SELECT sheet_name FROM competition_dk', [], { all: true }).map((x) => x.sheet_name).sort();
    c.eq(JSON.stringify(inFile), JSON.stringify(await names(S.M1)), 'Giải trong file');
    assertNoToken(c, rec.path, deviceToken(S.M1), 'Sao lưu tại máy');
  });

  t.test({
    id: 'BK-M-10', area: '60-backup', title: 'Khôi phục tại máy bằng file sai (.txt đổi đuôi .sqlite) → từ chối, KHÔNG khởi động lại, dữ liệu nguyên vẹn',
    kind: 'error', priority: 'P0',
    steps: ['Thẻ "Sao lưu trên máy" → Khôi phục từ file… → chọn file văn bản đổi đuôi .sqlite', 'Xác nhận cảnh báo ghi đè'],
    expected: 'Báo lỗi file không hợp lệ; app không khởi động lại (cửa sổ không tải lại, tiến trình vẫn chạy); giải giữ nguyên',
  }, async (c) => {
    const d = await open(S.M1);
    const before = await names(S.M1);
    const f = path.join(S.M1.dataDir, 'khong-phai-csdl.sqlite');
    fs.writeFileSync(f, 'Đây là file văn bản, không phải CSDL ' + tag);
    await syncPage(S.M1);
    await d.page.evaluate(() => { window.__e2eMark = 2; });
    await d.page.locator('section[aria-labelledby="sync-card-local"] input[type=file]').setInputFiles(f);
    // Figma S2a: hộp "Khôi phục từ tệp này?" – máy chủ đọc thử tệp trước, tệp sai thì báo ngay trong hộp và khoá nút khôi phục
    const msg = await dialogText(d.page, /không hợp lệ|không phải|không đọc được/i, 30000);
    c.check(/Khôi phục từ tệp này/.test(msg), 'Hộp thoại: ' + msg.replace(/\s+/g, ' ').slice(0, 200));
    c.check(await d.page.locator('[data-testid=restore-file-confirm]').isDisabled(), 'Nút khôi phục vẫn bấm được với tệp sai');
    await dialogClick(d.page, /Huỷ|Hủy/);
    await sleep(5000);
    c.eq(d.app.process().exitCode, null, 'Tiến trình app đã thoát');
    c.eq(await d.page.evaluate(() => window.__e2eMark), 2, 'Cửa sổ app đã tải lại/khởi động lại');
    c.eq(JSON.stringify(await names(S.M1)), JSON.stringify(before), 'Dữ liệu giải');
  });

  t.test({
    id: 'BK-M-08', area: '60-backup', title: 'Không còn SFTP / Google Drive cũ trong Quản lý dữ liệu',
    kind: 'happy', priority: 'P1',
    steps: ['Mở lần lượt các tab: Sao lưu đám mây, Dữ liệu trên máy này, Dữ liệu nhận và hộp "Kết nối…"', 'Tìm chữ FTP, SFTP, Google Drive, "Hạ tầng DigiSports"'],
    expected: 'Không có nút/khối nào của SFTP hay Google Drive; chỉ có Sao lưu đám mây và sao lưu/khôi phục tại máy',
  }, async (c) => {
    const d = await open(S.M1);
    await syncPage(S.M1);
    const bad = /\bS?FTP\b|Google\s*Drive|Hạ tầng DigiSports/i;
    const found = [];
    for (const tab of ['Sao lưu đám mây', 'Dữ liệu trên máy này', 'Dữ liệu nhận']) {
      await d.page.locator('[role=tab]', { hasText: tab }).first().click().catch(async () => d.page.locator('button', { hasText: tab }).first().click());
      await sleep(800);
      const all = await d.page.evaluate(() => document.body.textContent || '');
      const m = all.match(bad);
      if (m) found.push(`${tab}: "${m[0]}"`);
    }
    await d.page.locator('section[aria-labelledby="sync-card-lan"] button', { hasText: 'Kết nối…' }).click().catch(() => {});
    await sleep(800);
    const m = (await d.page.evaluate(() => document.body.textContent || '')).match(bad);
    if (m) found.push(`hộp Kết nối: "${m[0]}"`);
    await d.page.keyboard.press('Escape').catch(() => {});
    c.eq(found.length, 0, 'Còn dấu vết SFTP/Google Drive: ' + found.join('; '));
    const txt = await U.bodyText(d.page);
    c.check(/Sao lưu đám mây/.test(txt) && /Sao lưu trên máy/.test(txt), 'Thiếu Sao lưu đám mây / Sao lưu trên máy');
  });

  // ════════════════════ Lệnh sao lưu từ quản trị / cổng ════════════════════
  t.test({
    id: 'ADM-M-04', area: '80-admin', title: 'Trang quản trị "Yêu cầu mọi máy sao lưu" → máy nhận lệnh, bản sao lưu nguồn REMOTE xuất hiện, dung lượng tăng',
    kind: 'happy', priority: 'P1',
    steps: ['Trang quản trị → khách → tab Sao lưu → "Yêu cầu mọi máy sao lưu"', 'App desktop nhận lệnh (màn License bấm Làm mới thay cho chờ heartbeat)', 'Trang quản trị → Làm mới'],
    expected: 'Bản sao lưu mới (meta.source = REMOTE, ghi chú "Sao lưu theo yêu cầu từ xa") xuất hiện trong tab Sao lưu, dung lượng tăng; app cũng thấy bản này',
  }, async (c) => {
    const before = await custBackups(S.A.admin, S.customerId);
    S.usedBeforeAdm04 = (await be.get(`/customers/${S.customerId}/backups`, { token: S.A.admin })).body?.quota?.usedBytes ?? 0;
    const p = await adminCustomer('Sao lưu');
    const usedText0 = await p.locator('.ant-card', { hasText: 'Dung lượng sao lưu' }).first().innerText();
    await p.locator('button', { hasText: 'Yêu cầu mọi máy sao lưu' }).click();
    await p.waitForSelector('text=/Đã tạo \\d+ lệnh/', { timeout: 15000 });
    await open(S.M1);
    await refreshLicense(S.M1);
    const nb = await waitFor(async () => (await custBackups(S.A.admin, S.customerId)).find((b) => !before.some((x) => x.id === b.id) && b.meta?.source === 'REMOTE'),
      { timeout: 90000, interval: 1500, label: 'bản sao lưu REMOTE' });
    await p.locator('button', { hasText: 'Làm mới' }).last().click();
    await p.locator('tr', { hasText: 'Sao lưu theo yêu cầu từ xa' }).first().waitFor({ timeout: 15000 });
    const q1 = (await be.get(`/customers/${S.customerId}/backups`, { token: S.A.admin })).body?.quota;
    c.check(q1?.usedBytes > S.usedBeforeAdm04, `Dung lượng không tăng: ${S.usedBeforeAdm04} → ${q1?.usedBytes}`);
    c.note(`Dung lượng trên trang quản trị: "${usedText0.replace(/\s+/g, ' ').slice(0, 60)}" → "${(await p.locator('.ant-card', { hasText: 'Dung lượng sao lưu' }).first().innerText()).replace(/\s+/g, ' ').slice(0, 60)}"`);
    const sec = await syncPage(S.M1);
    await sec.locator('button', { hasText: 'Làm mới danh sách' }).click();
    await sec.locator('tbody tr', { hasText: 'Sao lưu theo yêu cầu từ xa' }).first().waitFor({ timeout: 15000 });
    c.note('Bản REMOTE: ' + nb.id);
  });

  t.test({
    id: 'POR-M-04', area: '85-portal', title: 'Khách bấm "Yêu cầu sao lưu ngay" trên cổng → máy sao lưu, cổng thấy bản mới và dung lượng tăng',
    kind: 'happy', priority: 'P1',
    steps: ['Cổng khách hàng → Tổng quan → Yêu cầu sao lưu ngay', 'App desktop nhận lệnh (màn License → Làm mới)', 'Cổng → Sao lưu → Làm mới'],
    expected: 'Báo đã gửi yêu cầu; bản sao lưu mới xuất hiện trên cổng, dung lượng tăng',
  }, async (c) => {
    const p = S.portal;
    c.check(p, 'Thiếu phiên cổng');
    // Ô thống kê "Dung lượng đã dùng" trên trang Sao lưu (Figma P5)
    const storage = () => p.locator('.pt-stat, .ant-card', { hasText: 'Dung lượng đã dùng' }).first().innerText();
    await p.goto(`${WEB}/khach-hang/sao-luu`);
    await p.waitForSelector('text=/MB|KB/', { timeout: 15000 });
    await sleep(800);
    const total = async () => {
      const m = (await p.locator('body').innerText()).match(/Tổng (\d+) bản/);
      return m ? +m[1] : p.locator('.ant-table-tbody tr.ant-table-row').count();
    };
    const rows0 = await total();
    const used0 = await storage();
    const before = await custBackups(S.A.admin, S.customerId);
    await p.goto(`${WEB}/khach-hang`);
    await p.locator('button', { hasText: 'Yêu cầu sao lưu ngay' }).click();
    await p.waitForSelector('text=/Đã gửi yêu cầu/', { timeout: 15000 });
    await open(S.M1);
    await refreshLicense(S.M1);
    await waitFor(async () => (await custBackups(S.A.admin, S.customerId)).some((b) => !before.some((x) => x.id === b.id)), { timeout: 90000, interval: 1500, label: 'bản sao lưu mới' });
    await p.goto(`${WEB}/khach-hang/sao-luu`);
    await p.waitForSelector('text=/MB|KB/', { timeout: 15000 });
    await p.locator('button', { hasText: 'Làm mới' }).click();
    await sleep(1500);
    const rows1 = await total();
    c.eq(rows1, rows0 + 1, 'Số bản trên cổng sau khi sao lưu');
    const used1 = await storage();
    c.check(used1 !== used0, `Dung lượng trên cổng không đổi: "${used0}"`);
  });

  t.test({
    id: 'DEP-05', area: '95-deploy', title: 'Desktop gửi phiên bản → trang quản trị thấy phiên bản app + Online; có bản sao lưu tự động ngay sau khi mở',
    kind: 'happy', priority: 'P0',
    steps: ['Mở app (đã kích hoạt)', 'Trang quản trị → khách → License & thiết bị', 'Tab Sao lưu'],
    expected: `Dòng máy này có phiên bản v${APP_VERSION}, trạng thái Online; bản sao lưu "Tự động" được tạo trong vòng ~10–60 giây sau kích hoạt`,
  }, async (c) => {
    await open(S.M1);
    await S.M1.d.api.post('/cloud/heartbeat', {});
    const p = await adminCustomer('License & thiết bị');
    const row = p.locator('tr', { hasText: S.M1.uuid }).first();
    await row.waitFor({ timeout: 15000 });
    const txt = await row.innerText();
    c.check(txt.includes(`v${APP_VERSION}`), `Không thấy phiên bản v${APP_VERSION}: ${txt}`);
    c.check(/Online/.test(txt), 'Máy không Online: ' + txt);
    const sched = (await custBackups(S.A.admin, S.customerId)).filter((b) => b.kind === 'SCHEDULED' && b.device?.deviceId === S.M1.uuid)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0];
    c.check(sched, 'Không có bản sao lưu tự động của máy này');
    const lag = (Date.parse(sched.createdAt) - S.activatedAt) / 1000;
    c.check(lag > -5 && lag < 60, `Bản tự động tạo sau ${lag.toFixed(0)} giây`);
    await p.locator('[role=tab]', { hasText: 'Sao lưu' }).first().click();
    await p.locator('tr', { hasText: 'Tự động' }).first().waitFor({ timeout: 15000 });
    c.note(`Bản tự động sau ${lag.toFixed(0)} giây`);
  });

  // ════════════════════ Máy thứ 2 ════════════════════
  t.test({
    id: 'BK-M-04', area: '60-backup', title: 'Máy mới cùng khách hàng: thấy bản của máy 1 và khôi phục được; vẫn là license/thiết bị riêng của máy 2',
    kind: 'happy', priority: 'P0',
    steps: ['Máy 2 (DB trống) kích hoạt cùng key trên màn Tổng quan', 'Đồng bộ & sao lưu → tab Sao lưu đám mây → chọn bản mốc của máy 1 → Khôi phục'],
    expected: 'Máy 2 thấy bản của máy 1; khôi phục xong có Giải A + B; license_activation của máy 2 vẫn mang mã máy 2; trên cổng/quản trị là 2 máy riêng',
  }, async (c) => {
    const d = await open(S.M2);
    await U.gotoHash(d.page, '/');
    await d.page.fill('#dashboard-license-key', S.key.licenseKey);
    await d.page.locator('form button[type=submit]').click();
    await U.waitText(d.page, /Gói (ENTERPRISE|Doanh nghiệp)/, { timeout: 30000 });
    const sec = await syncPage(S.M2);
    await sec.locator('button', { hasText: 'Làm mới danh sách' }).click();
    const row = sec.locator('tbody tr', { hasText: `Mốc khôi phục ${tag}` }).first();
    await row.waitFor({ timeout: 20000 });
    const bkList = (await d.api.get('/cloud/backups')).body.data.items;
    c.eq(bkList.find((b) => b.id === S.markBackup.id)?.device?.deviceId, S.M1.uuid, 'Bản mốc là của máy 1');
    await row.locator('button', { hasText: 'Khôi phục' }).click();
    await dialogText(d.page, /Khôi phục bản/);
    await d.page.evaluate(() => { window.__e2eMark = 1; });
    await dialogClick(d.page, 'Khôi phục');
    await waitFor(async () => (await d.page.evaluate(() => window.__e2eMark).catch(() => 1)) === undefined, { timeout: 90000, label: 'màn hình tải lại' });
    await sleep(1000);
    await waitReady(S.M2);
    c.eq(JSON.stringify(await names(S.M2)), JSON.stringify(S.markNames), 'Giải trên máy 2');
    c.eq(sqlite(S.M2.d.dbPath, 'SELECT device_uuid FROM license_activation').device_uuid, S.M2.uuid, 'license máy 2');
    const det = await customerDetail(S.A.admin, S.customerId);
    const a1 = findActivation(det, S.M1.uuid), a2 = findActivation(det, S.M2.uuid);
    c.check(a1 && a2 && a1.id !== a2.id && a1.isActive !== false && a2.isActive !== false, 'Trên máy chủ phải là 2 máy riêng đang hoạt động');
  });

  t.test({
    id: 'LIC-M-03', title: 'Đang có license hợp lệ, "Nhập key khác" bằng key đã thu hồi → báo lỗi, license cũ vẫn dùng được (kể cả sau khởi động lại)',
    kind: 'error', priority: 'P1',
    steps: ['Máy 2 đang hợp lệ → màn License → "Nhập key khác"', 'Nhập key đã thu hồi → Kích hoạt', 'Khởi động lại app'],
    expected: 'Báo "đã bị thu hồi"; thẻ gói đang dùng vẫn "Đã kích hoạt"; sau khởi động lại vẫn gói ENTERPRISE, license là key cũ',
  }, async (c) => {
    await open(S.M2);
    const page = await licensePage(S.M2);
    await page.locator('button', { hasText: 'Nhập key khác' }).click();
    await page.waitForSelector('text=Đổi mã bản quyền', { timeout: 10000 });
    await page.fill('#license-page-key', S.revokedKey);
    await page.locator('form button[type=submit]').click();
    const alert = page.locator('form [role=alert]');
    await waitFor(async () => (await alert.count()) && /thu hồi/i.test(await alert.innerText()), { timeout: 30000, label: 'báo key đã thu hồi' });
    const txt = await U.bodyText(page);
    c.check(/Đã kích hoạt/.test(txt) && /Gói (ENTERPRISE|Doanh nghiệp)/.test(txt), 'License đang dùng bị mất sau khi nhập nhầm key');
    await reopen(S.M2);
    const st = (await S.M2.d.api.get('/license/status')).body?.data || {};
    c.eq(st.valid, true, 'Sau khởi động lại license phải còn hợp lệ');
    c.eq(sqlite(S.M2.d.dbPath, 'SELECT license_key FROM license_activation').license_key, S.key.licenseKey, 'Key đang dùng');
    await U.waitText(S.M2.d.page, /Gói (ENTERPRISE|Doanh nghiệp)/);
  });

  t.test({
    id: 'LIC-M-10', title: 'SA đổi tính năng của key (ẩn trường cấu hình, tắt module Quyền) → app cập nhật sau "Làm mới", không cần kích hoạt lại',
    kind: 'happy', priority: 'P1',
    steps: ['SA cập nhật features của key: hidden_configs=[bo_mon], module_overrides /bang-diem/quyen=false (API quản trị)', 'App: màn License → Làm mới', 'Mở Cấu hình thi đấu, dòng Quyền trong "Mở bảng điểm" ở Tổng quan, vào bảng điểm Quyền', 'SA trả lại tính năng → Làm mới'],
    expected: 'Trường "Bộ môn" biến mất khỏi Cấu hình; thẻ Bảng điểm Quyền bị khoá, vào bảng điểm Quyền bị đưa về Tổng quan; trả lại thì hiện lại – không cần kích hoạt lại',
  }, async (c) => {
    const d = await open(S.M2);
    const setFeatures = async (f) => {
      const r = await be.patch(`/license-keys/${S.key.id}/features`, f, { token: S.A.sa });
      c.check(r.status < 300, 'PATCH features ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 120));
    };
    const configHas = async () => {
      await U.gotoHash(d.page, '/management/general-setting/config-system');
      await d.page.waitForSelector('text=Thông tin giải', { timeout: 15000 });
      await sleep(800);
      return (await d.page.locator('label:visible', { hasText: /^\s*Bộ môn\s*$/ }).count()) > 0;
    };
    const quyenLocked = async () => {
      await U.gotoHash(d.page, '/');
      // Figma M1 "Mở bảng điểm": dòng Quyền – bị khoá thì ghi "Cần gói …" và nút "Xem gói"
      const card = d.page.locator('[data-testid=launch-quyen]').first();
      await card.waitFor({ timeout: 10000 });
      return /Xem gói|Cần gói/.test(await card.innerText()) && !/Danh sách lượt/.test(await card.innerText());
    };
    c.check(await configHas(), 'Ban đầu phải có trường "Bộ môn"');
    c.check(!(await quyenLocked()), 'Ban đầu Bảng điểm Quyền không bị khoá');
    await setFeatures({ hidden_configs: ['bo_mon'], module_overrides: { '/bang-diem/quyen': false } });
    try {
      await refreshLicense(S.M2);
      c.check(!(await configHas()), 'Trường "Bộ môn" vẫn hiện sau khi SA ẩn');
      c.check(await quyenLocked(), 'Thẻ Bảng điểm Quyền không bị khoá');
      await U.gotoHash(d.page, '/bang-diem/quyen');
      // Figma C2: màn chặn tại chỗ (bản cũ: về Tổng quan)
      await waitFor(async () => (await U.currentHash(d.page)) === '#/' || (await d.page.locator('[data-testid=feature-locked]').count()) > 0, { timeout: 8000, label: 'chặn bảng điểm Quyền' })
        .catch(() => { throw new Error('Vẫn vào được bảng điểm Quyền'); });
    } finally {
      await setFeatures({ hidden_configs: [], module_overrides: {} });
    }
    await refreshLicense(S.M2);
    c.check(await configHas(), 'Trường "Bộ môn" không hiện lại sau khi SA trả lại');
    c.check(!(await quyenLocked()), 'Bảng điểm Quyền chưa mở lại');
    c.eq(sqlite(d.dbPath, 'SELECT license_key FROM license_activation').license_key, S.key.licenseKey, 'Không phải kích hoạt lại');
  });

  // ════════════════════ Gỡ máy ════════════════════
  t.test({
    id: 'LIC-M-08', title: 'Khách gỡ máy trên cổng khi app đang mở → app yêu cầu kích hoạt lại; nhập lại key → bình thường, giải còn nguyên',
    kind: 'error', priority: 'P0',
    steps: ['Cổng khách hàng → Tổng quan → Gỡ máy (máy 1) → xác nhận', 'App máy 1: màn License → Làm mới', 'Mở mục Đồng bộ & sao lưu', 'Nhập lại key → Kích hoạt'],
    expected: 'App hiện "Máy này đã bị gỡ khỏi bản quyền" (dữ liệu vẫn giữ, nhập lại mã); mục Đồng bộ & sao lưu dẫn về màn bản quyền; kích hoạt lại xong: gói ENTERPRISE, sao lưu đám mây "Đã kết nối", giải còn nguyên',
  }, async (c) => {
    const d = await open(S.M1);
    const before = await names(S.M1);
    const p = S.portal;
    await portalRemoveDevice(p, S.M1.uuid);
    S.proxy.hits.length = 0;
    await refreshLicense(S.M1);
    await U.waitText(d.page, 'Máy này đã bị gỡ khỏi bản quyền', { timeout: 20000 })
      .catch(async (e) => { const cs = (await d.api.get('/cloud/status')).body?.data || {}; throw new Error(`${e.message} · heartbeat: lần thử ${cs.lastHeartbeatAttemptAt}, lỗi ${cs.lastHeartbeatError}, needReactivation=${cs.needReactivation} · proxy: ${JSON.stringify(S.proxy.hits.slice(-6))}`); });
    await U.waitText(d.page, /Chưa kích hoạt/);
    await d.page.locator('nav a, aside a', { hasText: 'Đồng bộ & sao lưu' }).first().click();
    await sleep(1000);
    c.eq(await U.currentHash(d.page), '#/license-activation', 'Mục Đồng bộ & sao lưu phải dẫn về màn bản quyền');
    c.check(/Máy này đã bị gỡ khỏi bản quyền/.test(await U.bodyText(d.page)), 'Màn bản quyền không nêu máy bị gỡ');
    await d.page.fill('#license-page-key', S.key.licenseKey);
    await d.page.locator('form button[type=submit]').click();
    await U.waitText(d.page, /Đã kích hoạt gói/, { timeout: 30000 });
    await d.page.locator('button', { hasText: 'Xem License & gói' }).click(); // Figma S3b: đóng hộp thành công
    await U.waitText(d.page, /Gói (ENTERPRISE|Doanh nghiệp)/);
    const sec = await syncPage(S.M1);
    await waitFor(async () => /Đã kết nối/.test(await sec.innerText()), { timeout: 15000, label: 'sao lưu đám mây kết nối lại' });
    c.eq(JSON.stringify(await names(S.M1)), JSON.stringify(before), 'Giải sau khi kích hoạt lại');
    c.note('Mục Đồng bộ & sao lưu bị khoá khi máy bị gỡ nên banner "Tới màn bản quyền" trong tab không hiện – người dùng được dẫn thẳng về màn bản quyền');
  });

  // ════════════════════ Offline ════════════════════
  t.test({
    id: 'LIC-M-09', title: 'Offline trong hạn: dùng bình thường; đồng hồ lùi 3 ngày hoặc tiến 35 ngày: khoá, cần internet; có mạng lại: tự mở khoá',
    kind: 'error', priority: 'P0',
    steps: ['Ngắt mạng (proxy chặn) → khởi động lại app → màn License; mở bảng điểm Đối kháng; điện thoại check-active', 'Lùi đồng hồ 3 ngày (đồng hồ của tiến trình app) → Làm mới', 'Trả đồng hồ, tiến 35 ngày (vẫn offline) → Làm mới', 'Trả đồng hồ, bật mạng → Kiểm tra lại'],
    expected: 'Offline trong hạn: "Đã kiểm tra ngoại tuyến" + "còn dùng ngoại tuyến N ngày", vào được bảng điểm, điện thoại hợp lệ; lùi/tiến đồng hồ: "Cần kết nối internet để xác thực bản quyền", thanh trên "Cần internet để xác thực", bảng điểm bị chặn, điện thoại bị từ chối; có mạng: mở khoá, "Đã kiểm tra trực tuyến"',
  }, async (c) => {
    await shut(S.M1);
    S.proxy.mode = 'down';
    let judge;
    try {
      const d = await open(S.M1);
      let page = await licensePage(S.M1);
      await U.waitText(page, 'Đã kiểm tra ngoại tuyến', { timeout: 30000 });
      const m = (await U.bodyText(page)).match(/(?:còn dùng ngoại tuyến|Dùng ngoại tuyến được thêm)\s*(\d+) ngày/i);
      c.check(m && +m[1] >= 28, 'Không thấy số ngày còn được dùng ngoại tuyến');
      await U.gotoHash(page, '/bang-diem/doi-khang');
      await sleep(2500);
      c.eq(await U.currentHash(page), '#/bang-diem/doi-khang', 'Offline trong hạn phải vào được bảng điểm');
      await leaveScoreboard(S.M1);
      judge = new JudgeSim(APP_BASE, { deviceId: `UI-JUDGE-${tag}` });
      c.eq((await judge.checkActive()).body?.data?.active, true, 'Điện thoại khi offline trong hạn');
      const locked = async (label) => {
        await refreshLicense(S.M1);
        page = d.page;
        await U.waitText(page, 'Cần kết nối internet để xác thực bản quyền', { timeout: 20000, label: `${label}: thông báo cần internet` });
        await U.waitText(page, 'Cần internet để xác thực', { label: `${label}: thanh trên cùng` });
        await U.gotoHash(page, '/bang-diem/doi-khang');
        await waitFor(async () => /^#\/(license-activation)?$/.test(await U.currentHash(page)), { timeout: 8000, label: `${label}: chặn bảng điểm` })
          .catch(() => { throw new Error(`${label}: vẫn vào được bảng điểm`); });
        c.eq((await judge.checkActive()).body?.data?.active, false, `${label}: điện thoại vẫn hợp lệ`);
      };
      await U.shiftClock(d.app, -3 * DAY);
      await locked('Đồng hồ lùi 3 ngày');
      await U.shiftClock(d.app, 0);
      await refreshLicense(S.M1);
      await U.shiftClock(d.app, 35 * DAY);
      await locked('Đồng hồ tiến 35 ngày');
      await U.shiftClock(d.app, 0);
      S.proxy.mode = 'pass';
      page = await licensePage(S.M1);
      await page.locator('button', { hasText: 'Kiểm tra lại' }).click();
      await U.waitText(page, /Gói (ENTERPRISE|Doanh nghiệp)/, { timeout: 30000 });
      await U.waitText(page, 'Đã kiểm tra trực tuyến', { timeout: 15000 });
      c.eq(await page.locator('text=Cần kết nối internet để xác thực bản quyền').count(), 0, 'Vẫn còn thông báo cần internet');
      c.eq((await judge.checkActive()).body?.data?.active, true, 'Điện thoại sau khi có mạng');
      c.note('Đồng hồ được chỉnh trên tiến trình app (server desktop chạy trong main process Electron), không đổi đồng hồ hệ điều hành');
    } finally {
      S.proxy.mode = 'pass';
      try { await U.shiftClock(S.M1.d?.app, 0); } catch {}
      judge?.close();
    }
  });

  t.test({
    id: 'BK-M-07', area: '60-backup', title: 'Hết hạn mức: sao lưu mới tự xoá bản cũ nhất không ghim (bản ghim còn); bản lớn hơn hạn mức báo lỗi, không xoá bản nào',
    kind: 'error', priority: 'P1',
    steps: ['Ghim bản mốc; SA hạ hạn mức của khách xuống ~ bản ghim + 2,4 × bản lớn nhất (API – ô hạn mức trên trang quản trị tối thiểu 1 MB)', 'App: Sao lưu ngay vài lần', 'SA hạ hạn mức xuống 1000 byte → Sao lưu ngay', 'Trả hạn mức 300 MB'],
    expected: 'Sau mỗi lần sao lưu: bản cũ nhất không ghim biến mất khỏi bảng, bản ghim (nhãn "Đã ghim") còn, tổng ≤ hạn mức, thanh dung lượng theo hạn mức mới; hạn mức tí xíu: thông báo "Bản sao lưu … MB vượt hạn mức … MB của tài khoản", không xoá bản nào',
  }, async (c) => {
    const d = await open(S.M1);
    const pin = await be.patch(`/backups/${S.markBackup.id}`, { pinned: true }, { token: S.A.admin });
    c.eq(pin.body?.pinned, true, 'Ghim bản mốc');
    let items = await custBackups(S.A.admin, S.customerId);
    const maxSize = Math.max(...items.map((b) => b.sizeBytes));
    const quota = S.markBackup.sizeBytes + Math.ceil(maxSize * 2.4);
    try {
      c.check((await be.patch(`/customers/${S.customerId}`, { storageQuotaBytes: quota }, { token: S.A.sa })).status < 300, 'Hạ hạn mức');
      const sec = await syncPage(S.M1);
      for (let i = 0; i < 2; i++) {
        items = await custBackups(S.A.admin, S.customerId);
        const oldest = items.filter((b) => !b.pinned).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0];
        await waitFor(async () => !(await d.api.get('/cloud/status')).body?.data?.backupBusy, { timeout: 60000, label: 'rảnh' });
        await waitFor(async () => (await d.page.locator('.ant-message-notice').count()) === 0, { timeout: 15000, label: 'hết thông báo cũ' });
        await cloudBtn(sec).click();
        await toastText(d.page, /Đã sao lưu dữ liệu lên đám mây\./);
        await waitFor(async () => /Sao lưu ngay/.test(await cloudBtn(sec).innerText()), { timeout: 15000, label: 'sao lưu xong' });
        await sleep(1000);
        const after = await custBackups(S.A.admin, S.customerId);
        c.check(!after.some((b) => b.id === oldest.id), `Lần ${i + 1}: bản cũ nhất không ghim chưa bị xoá`);
        c.check(after.some((b) => b.id === S.markBackup.id), `Lần ${i + 1}: bản ghim bị xoá`);
        c.check(after.reduce((s, b) => s + b.sizeBytes, 0) <= quota, `Lần ${i + 1}: tổng vượt hạn mức`);
        c.eq(await rowsCount(sec), after.length, `Lần ${i + 1}: số dòng trên app`);
      }
      const pinnedRow = sec.locator('tbody tr', { hasText: `Mốc khôi phục ${tag}` }).first();
      c.check(/Đã ghim/.test(await pinnedRow.innerText()), 'Bản ghim không có nhãn "Đã ghim"');
      c.check((await sec.innerText()).includes(`/ ${fmtBytes(quota)}`), `Thanh dung lượng không theo hạn mức mới ${fmtBytes(quota)}`);
      const keep = (await custBackups(S.A.admin, S.customerId)).map((b) => b.id).sort();
      await waitFor(async () => (await d.page.locator('.ant-message-notice').count()) === 0, { timeout: 15000, label: 'hết thông báo cũ' });
      c.check((await be.patch(`/customers/${S.customerId}`, { storageQuotaBytes: 1000 }, { token: S.A.sa })).status < 300, 'Hạ hạn mức 1000 byte');
      await cloudBtn(sec).click();
      const err = await toastText(d.page, /Sao lưu thất bại/);
      c.check(/Bản sao lưu .* MB vượt hạn mức .* MB của tài khoản/.test(err), 'Thông báo: ' + err);
      c.eq(JSON.stringify((await custBackups(S.A.admin, S.customerId)).map((b) => b.id).sort()), JSON.stringify(keep), 'Không được xoá bản nào');
    } finally {
      await be.patch(`/customers/${S.customerId}`, { storageQuotaBytes: QUOTA_300MB }, { token: S.A.sa });
    }
  });

  t.test({
    id: 'POR-M-03', area: '85-portal', title: 'Khách tự gỡ máy cũ để chuyển sang máy mới: máy cũ yêu cầu kích hoạt lại (giải còn), máy mới kích hoạt được, cổng cập nhật',
    kind: 'happy', priority: 'P0',
    steps: ['Key đã đủ 2 máy: máy mới (máy 3) kích hoạt → bị từ chối', 'Cổng → Gỡ máy 2 (máy 2 đang tắt) → xác nhận', 'Mở lại app máy 2', 'Máy 3 nhập key → Kích hoạt', 'Cổng → Làm mới'],
    expected: 'Máy 3 lúc đầu báo hết số máy; sau khi gỡ: máy 2 mở lên báo "Máy này đã bị gỡ khỏi bản quyền" (không tự chiếm lại chỗ), giải còn nguyên; máy 3 kích hoạt thành công; cổng: máy 2 "Đã gỡ", máy 3 Online',
  }, async (c) => {
    await shut(S.M2);
    const m2Names = S.markNames;
    let d3 = await open(S.M3);
    let lp = await licensePage(S.M3);
    await lp.fill('#license-page-key', S.key.licenseKey);
    await lp.locator('form button[type=submit]').click();
    const alert = lp.locator('form [role=alert]');
    await waitFor(async () => (await alert.count()) && /hết số máy|tối đa 2 máy/i.test(await alert.innerText()), { timeout: 30000, label: 'máy 3 bị từ chối vì hết chỗ' });
    await shut(S.M3);
    const p = S.portal;
    await portalRemoveDevice(p, S.M2.uuid);
    const d2 = await open(S.M2);
    const lp2 = await licensePage(S.M2);
    await U.waitText(lp2, 'Máy này đã bị gỡ khỏi bản quyền', { timeout: 30000 })
      .catch(async () => { throw new Error(`Máy cũ mở lại không báo bị gỡ (license status: ${JSON.stringify((await d2.api.get('/license/status')).body?.data).slice(0, 200)})`); });
    c.check(/Chưa kích hoạt/.test(await U.bodyText(lp2)), 'Máy cũ vẫn ở trạng thái đã kích hoạt');
    c.eq(JSON.stringify(await names(S.M2)), JSON.stringify(m2Names), 'Giải trên máy cũ');
    const actM2 = findActivation(await customerDetail(S.A.admin, S.customerId), S.M2.uuid);
    c.check(actM2 && actM2.isActive === false, 'Máy cũ tự chiếm lại chỗ trên máy chủ');
    await shut(S.M2);
    d3 = await open(S.M3);
    lp = await licensePage(S.M3);
    await lp.fill('#license-page-key', S.key.licenseKey);
    await lp.locator('form button[type=submit]').click();
    await U.waitText(lp, /Đã kích hoạt gói/, { timeout: 30000 });
    await lp.locator('button', { hasText: 'Xem License & gói' }).click(); // Figma S3b: đóng hộp thành công
    await p.locator('button', { hasText: 'Làm mới' }).first().click();
    await sleep(1500);
    const r3 = p.locator('tr', { hasText: S.M3.uuid }).first();
    await r3.waitFor({ timeout: 15000 });
    await waitFor(async () => /Online/.test(await r3.innerText()), { timeout: 15000, label: 'máy 3 Online trên cổng' });
    c.check(/Đã gỡ/.test(await p.locator('tr', { hasText: S.M2.uuid }).first().innerText()), 'Máy 2 không hiện "Đã gỡ" trên cổng');
    void d3;
  });

  t.test({
    id: 'LIC-M-07', title: 'Admin thu hồi license khi app đang mở giữa giải (điện thoại đang kết nối) → app báo thu hồi, khoá chấm điểm, giữ dữ liệu',
    kind: 'error', priority: 'P0',
    steps: ['Máy 3 đang ở bảng điểm Đối kháng, 1 điện thoại giám định đã kết nối và hợp lệ', 'Admin thu hồi key (API quản trị)', 'App: màn License → Làm mới (thay cho chờ heartbeat)', 'Điện thoại check-active lần kế tiếp'],
    expected: 'App báo "Bản quyền đã bị thu hồi" kèm hướng dẫn liên hệ hỗ trợ; bảng điểm bị chặn; dữ liệu giải không bị xoá; điện thoại nhận trạng thái không hợp lệ',
  }, async (c) => {
    const d = await open(S.M3);
    await createTournament(d, { sheet: `Giải máy 3 ${tag}` });
    const before = await names(S.M3);
    const judge = new JudgeSim(APP_BASE, { deviceId: `UI-JUDGE3-${tag}` });
    try {
      await judge.connect({ checkActive: true });
      c.eq(judge.license?.active, true, 'Điện thoại ban đầu phải hợp lệ');
      await U.gotoHash(d.page, '/bang-diem/doi-khang');
      await sleep(1500);
      c.eq(await U.currentHash(d.page), '#/bang-diem/doi-khang', 'Mở bảng điểm');
      const rv = await be.del(`/license-keys/${S.key.id}/revoke`, { token: S.A.admin });
      c.check(rv.status < 300, 'Thu hồi key ' + rv.status);
      await leaveScoreboard(S.M3);
      const page = await licensePage(S.M3);
      // App có thể đã tự phát hiện khi mở lại màn hình (kiểm tra bản quyền lúc tải) → khi đó không còn nút Làm mới
      const rf = page.locator('button:visible', { hasText: /^\s*(Làm mới|Kiểm tra lại)\s*$/ });
      if (await rf.count()) await rf.first().click();
      await U.waitText(page, /Bản quyền đã bị thu hồi/, { timeout: 30000 });
      await U.waitText(page, /liên hệ/i);
      await U.waitText(page, /Chưa kích hoạt/);
      await U.gotoHash(page, '/bang-diem/doi-khang');
      await waitFor(async () => /^#\/(license-activation)?$/.test(await U.currentHash(page)), { timeout: 8000, label: 'chặn bảng điểm' })
        .catch(() => { throw new Error('Vẫn vào được bảng điểm sau khi thu hồi'); });
      c.eq(JSON.stringify(await names(S.M3)), JSON.stringify(before), 'Dữ liệu giải');
      c.eq((await judge.checkActive()).body?.data?.active, false, 'Điện thoại vẫn hợp lệ sau thu hồi');
    } finally { judge.close(); }
  });

  // ════════════════════ Triển khai ════════════════════
  t.test({
    id: 'DEP-03', area: '95-deploy', title: 'Backend mới + app desktop bản ĐANG CÀI (nhánh master) kích hoạt được',
    kind: 'happy', priority: 'P0',
    steps: ['git worktree nhánh master (dùng chung node_modules)', 'Chạy server desktop của master (Electron ở chế độ Node) – địa chỉ máy chủ thật được chuyển sang backend local, mọi kết nối ra ngoài bị chặn', 'POST /api/license/activate key mới', 'Khởi động lại server, GET /api/license/status'],
    expected: 'Kích hoạt thành công (không lỗi 400 do body mã hoá); máy chủ ghi nhận thiết bị với phiên bản của master; khởi động lại vẫn hợp lệ',
  }, async (c) => {
    await shutAll();
    const wt = path.join(os.tmpdir(), `sb-master-${tag}`);
    const data = path.join(env.RUN_DIR, `ui-dep03-${tag}`);
    fs.mkdirSync(data, { recursive: true });
    const git = (...a) => execFileSync('git', a, { cwd: DESKTOP_REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    git('worktree', 'add', '--detach', wt, 'master');
    try {
      fs.symlinkSync(path.join(DESKTOP_REPO, 'node_modules'), path.join(wt, 'node_modules'));
      const masterVer = JSON.parse(fs.readFileSync(path.join(wt, 'package.json'), 'utf8')).version;
      const k = await createKey(S.A.admin, { maxComputers: 1, userEmail: `e2e-uic-dep-${tag}@test.local`, userFullName: `KH bản cũ ${tag}` });
      const uuid = `UI-MASTER-${crypto.randomUUID()}`;
      const nodeOpts = [`--require ${path.join(E2E_DIR, 'lib/device-id-preload.cjs')}`, `--require ${path.join(E2E_DIR, 'lib/redirect-prod-preload.cjs')}`].join(' ');
      const run = async (fn) => U.withAppPortLock('ui-license-cloud DEP-03', async () => {
        await waitFor(() => U.portFree(6789), { timeout: 60000, label: 'cổng 6789 trống' });
        const out = fs.openSync(path.join(data, 'server.log'), 'a');
        const child = spawn(env.ELECTRON_BIN, [path.join(wt, 'app.js')], {
          cwd: data,
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_ENV: 'development', NODE_OPTIONS: nodeOpts, E2E_DEVICE_UUID: uuid, E2E_DESKTOP_REPO: wt, E2E_REDIRECT_TO: BE_ORIGIN },
          stdio: ['ignore', out, out],
        });
        try {
          await waitFor(async () => {
            if (child.exitCode !== null) throw new Error('server master thoát: ' + fs.readFileSync(path.join(data, 'server.log'), 'utf8').slice(-400));
            return !(await U.portFree(6789));
          }, { timeout: 60000, label: 'server desktop master :6789' });
          await sleep(1500);
          return await fn();
        } finally {
          child.kill('SIGTERM');
          await new Promise((r) => { if (child.exitCode !== null) r(); else { child.once('exit', r); setTimeout(r, 5000); } });
          await waitFor(() => U.portFree(6789), { timeout: 20000, label: 'tắt server master' }).catch(() => child.kill('SIGKILL'));
        }
      });
      const act = await run(async () => (await fetch(`${APP_BASE}/api/license/activate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ license_key: k.licenseKey }),
      }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))));
      c.eq(act.status, 200, 'Kích hoạt bằng bản master: ' + JSON.stringify(act.body).slice(0, 200));
      c.eq(act.body?.success, true, 'success');
      const row = beSql(`SELECT is_active, device_info->>'app_version' FROM device_activations WHERE device_id='${uuid}'`).split('\t');
      c.eq(row[0], 't', 'Máy chủ ghi nhận thiết bị');
      c.eq(row[1], masterVer, 'Phiên bản app gửi lên');
      const st = await run(async () => (await fetch(`${APP_BASE}/api/license/status`).then((r) => r.json())).data);
      c.eq(st?.valid, true, 'Sau khởi động lại: ' + JSON.stringify(st).slice(0, 160));
      const log = fs.readFileSync(path.join(data, 'server.log'), 'utf8');
      c.note(`master ${git('rev-parse', '--short', 'master').trim()} (v${masterVer})` + (/chặn kết nối ra ngoài/.test(log) ? ' · đã chặn kết nối ra ngoài: ' + (log.match(/chặn kết nối ra ngoài:?\s*([^\n]+)/) || [])[1] : ''));
    } finally {
      try { fs.unlinkSync(path.join(wt, 'node_modules')); } catch {}
      try { git('worktree', 'remove', '--force', wt); } catch {}
    }
  });

  t.test({
    id: 'SEC-M-01', area: '90-security', title: 'Bộ cài desktop (electron-builder, thư mục, không ký) không mang mật khẩu FTP / khoá Google dùng chung hay dữ liệu dev',
    kind: 'error', priority: 'P0',
    steps: ['electron-builder --mac dir (không ký, không rebuild native) ra thư mục tạm', 'asar list + asar extract app.asar', 'Tìm server/google-api/*.json, "vmadmin", private_key/mật khẩu thật (lấy từ server/google-api trên máy dev), database.sqlite, tools/'],
    expected: 'app.asar (và app.asar.unpacked) không có server/google-api, không chứa giá trị mật khẩu/khoá bí mật nào, không có CSDL dev hay thư mục kiểm thử tools/',
  }, async (c) => {
    await shutAll();
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-pack-'));
    try {
      const arch = process.arch === 'arm64' ? '--arm64' : '--x64';
      const plat = process.platform === 'darwin' ? '--mac' : process.platform === 'win32' ? '--win' : '--linux';
      const r = spawnSync(path.join(DESKTOP_REPO, 'node_modules/.bin/electron-builder'),
        [plat, 'dir', arch, '-c.mac.identity=null', '-c.mac.hardenedRuntime=false', '-c.npmRebuild=false', `-c.directories.output=${out}`, '--publish', 'never'],
        { cwd: DESKTOP_REPO, encoding: 'utf8', timeout: 600000, env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });
      c.eq(r.status, 0, 'electron-builder: ' + (r.stdout + r.stderr).slice(-400));
      const find = (dir, name) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.name === name) return p; if (e.isDirectory() && !e.name.endsWith('.asar.unpacked') && e.name !== 'node_modules') { const f = find(p, name); if (f) return f; } } return null; };
      const asarFile = find(out, 'app.asar');
      c.check(asarFile, 'Không thấy app.asar');
      const asarBin = path.join(DESKTOP_REPO, 'node_modules/.bin/asar');
      const list = execFileSync(asarBin, ['list', asarFile], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).split('\n');
      const ext = path.join(out, 'x');
      execFileSync(asarBin, ['extract', asarFile, ext], { maxBuffer: 64 * 1024 * 1024 });
      const unpacked = asarFile + '.unpacked';
      const listU = [];
      const walk = (dir, cb) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, cb); else if (e.isFile()) cb(p); } };
      if (fs.existsSync(unpacked)) walk(unpacked, (p) => listU.push('/' + path.relative(unpacked, p)));
      const all = [...list, ...listU];
      const bad = all.filter((f) => /^\/server\/google-api\//.test(f) || /^\/tools\//.test(f) || /^\/database\.sqlite/.test(f) || /^\/\.webpack-cache\//.test(f));
      // Giá trị bí mật thật (lấy từ file cấu hình FTP/Google trên máy dev, KHÔNG in ra)
      const needles = new Set(['vmadmin']);
      const gdir = path.join(DESKTOP_REPO, 'server/google-api');
      const SECRET_KEY = /^(password|pass|passwd|private_key|private_key_id|client_secret|refresh_token|access_token)$/i;
      const collect = (o) => { if (!o || typeof o !== 'object') return; for (const [k, v] of Object.entries(o)) { if (typeof v === 'string' && SECRET_KEY.test(k) && v.length >= 8 && !/^https?:/.test(v)) needles.add(v.includes('BEGIN') ? v.split('\n').find((l) => l.length > 40) || v : v); else collect(v); } };
      if (fs.existsSync(gdir)) for (const f of fs.readdirSync(gdir).filter((x) => x.endsWith('.json'))) { try { collect(JSON.parse(fs.readFileSync(path.join(gdir, f), 'utf8'))); } catch {} }
      const hits = [];
      const scan = (root) => walk(root, (p) => {
        const st = fs.statSync(p);
        if (st.size > 50 * 1024 * 1024) return;
        const buf = fs.readFileSync(p);
        for (const n of needles) if (buf.includes(n)) hits.push(path.relative(root, p) + (n === 'vmadmin' ? ' (vmadmin)' : ' (giá trị bí mật)'));
        if (!/node_modules/.test(p) && /"private_key"\s*:\s*"-----BEGIN/.test(buf.toString('latin1'))) hits.push(path.relative(root, p) + ' (private_key)');
      });
      scan(ext);
      if (fs.existsSync(unpacked)) scan(unpacked);
      c.eq(bad.length, 0, `Bản cài chứa file không được có: ${bad.slice(0, 6).join(', ')}${bad.length > 6 ? ` … (+${bad.length - 6})` : ''}`);
      c.eq(hits.length, 0, `Bản cài chứa thông tin đăng nhập: ${[...new Set(hits)].slice(0, 6).join(', ')}`);
      c.note(`app.asar ${(fs.statSync(asarFile).size / 1048576).toFixed(0)} MB, ${all.length} file, kiểm ${needles.size} chuỗi bí mật`);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  t.test({
    id: 'UIC-99', area: '10-license', title: 'Dọn dẹp: đóng app desktop, proxy, trình duyệt (ghi chú lỗi JS của giao diện nếu có)',
    kind: 'happy', priority: 'P2',
    steps: ['Đóng mọi app (nhả cổng 6789), proxy, trình duyệt headless'], expected: 'Đóng xong; lỗi JS (nếu có) được ghi chú để đối chiếu',
  }, async (c) => {
    await shutAll();
    try { await S.proxy.close(); } catch {}
    try { await S.browser.close(); } catch {}
    if (S.jsErrors.length) c.note('Lỗi JS ghi nhận: ' + [...new Set(S.jsErrors)].slice(0, 4).join(' | '));
  });
});
