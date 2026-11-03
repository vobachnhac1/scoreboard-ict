// Tiện ích cho kiểm thử "thủ công đã tự động hoá" (88-web-manual) và diễn tập triển khai (96-deploy-rehearsal):
// bản sao DB Postgres, backend thứ hai (cổng/DB/biến môi trường riêng), máy chủ tĩnh kiểu `serve -s dist`, nginx tạm (docker).
// Mọi thứ tạo ra ở đây đều RIÊNG (tên DB/container/cổng ngẫu nhiên) và phải được dọn bằng hàm stop()/drop tương ứng –
// không đụng Postgres/MinIO/backend/Vite của stack đang chạy.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { env } from './env.mjs';
import { waitFor } from './http.mjs';

/** Cổng TCP đang trống trên 127.0.0.1 */
export async function freePort() {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

/** Chạy lệnh, trả { status, stdout, stderr, out } (không ném lỗi) */
export function run(cmd, args, { cwd, env: e, input, timeout = 300000 } = {}) {
  const r = spawnSync(cmd, args, { cwd, env: e || process.env, input, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024 });
  const stdout = r.stdout || '';
  const stderr = r.stderr || (r.error ? String(r.error.message) : '');
  return { status: r.status, stdout, stderr, out: stdout + stderr };
}

// ───────────── Postgres (chạy psql/pg_dump BÊN TRONG container của stack, không cần psql trên máy) ─────────────

/** psql -At trên DB chỉ định; ném lỗi nếu psql lỗi */
export function psql(db, sql) {
  const r = run('docker', ['exec', '-i', env.PG_NAME, 'psql', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-At', '-F', '\t'], { input: sql });
  if (r.status !== 0) throw new Error(`psql(${db}) lỗi: ${r.stderr.slice(0, 400)}`);
  return r.stdout.trim();
}

/** Tạo DB mới từ pg_dump của DB nguồn (mặc định DB của stack) – giống "sao lưu production rồi khôi phục sang DB diễn tập" */
export function cloneDb(target, source = env.PG_DB) {
  if (!/^[a-z0-9_]+$/.test(target)) throw new Error('Tên DB không hợp lệ: ' + target);
  psql('postgres', `CREATE DATABASE ${target};`);
  const r = run('docker', ['exec', env.PG_NAME, 'sh', '-c', `pg_dump -U postgres --no-owner ${source} | psql -U postgres -q -v ON_ERROR_STOP=1 -d ${target} >/dev/null`]);
  if (r.status !== 0) throw new Error(`pg_dump ${source} → ${target} lỗi: ${r.stderr.slice(0, 400)}`);
}

export function dropDb(name) {
  if (!name || name === env.PG_DB || !/^[a-z0-9_]+$/.test(name)) throw new Error('Không xoá DB này: ' + name);
  try { psql('postgres', `DROP DATABASE IF EXISTS ${name} WITH (FORCE);`); } catch {}
}

// ───────────── Backend thứ hai ─────────────

/** Biến môi trường backend của stack (.run/be.env) dạng object */
export function stackBeEnv() {
  const f = path.join(env.RUN_DIR, 'be.env');
  const out = {};
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

/**
 * Chạy thêm 1 backend (dist/main.js đã build của repo backend) ở cổng riêng.
 * envOverride: ghi đè; giá trị null = xoá biến. Biến lấy từ .run/be.env của stack (+ PORT, LOG_DIR riêng).
 * allowExit: true → không ném lỗi khi tiến trình thoát (dùng cho case "thiếu cấu hình → từ chối khởi động").
 */
export async function startBackend({ name = 'be2', port, envOverride = {}, allowExit = false, timeout = 60000 } = {}) {
  port = port || (await freePort());
  const dir = path.join(env.RUN_DIR, `${name}-${port}-${Date.now().toString(36)}`);
  fs.mkdirSync(dir, { recursive: true });
  const logFile = path.join(dir, 'be.log');
  const childEnv = { ...process.env };
  // Không mang biến của tiến trình kiểm thử sang (vd. NODE_OPTIONS preload, ELECTRON_RUN_AS_NODE)
  for (const k of ['NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE', 'E2E_DEVICE_UUID']) delete childEnv[k];
  Object.assign(childEnv, stackBeEnv(), { PORT: String(port), LOG_DIR: path.join(dir, 'logs') });
  for (const [k, v] of Object.entries(envOverride)) {
    if (v === null || v === undefined) delete childEnv[k];
    else childEnv[k] = String(v);
  }
  const out = fs.openSync(logFile, 'a');
  const child = spawn(process.execPath, ['dist/main.js'], { cwd: env.BE_REPO, env: childEnv, stdio: ['ignore', out, out] });
  const exited = new Promise((r) => child.once('exit', (code) => r(code)));
  const base = `http://127.0.0.1:${port}`;
  const inst = {
    name, port, base, url: `${base}/api/v1`, dir, logFile, child, exited,
    log: () => { try { return fs.readFileSync(logFile, 'utf8'); } catch { return ''; } },
    async stop() {
      if (child.exitCode !== null || child.signalCode) return;
      child.kill('SIGTERM');
      await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
      if (child.exitCode === null) child.kill('SIGKILL');
    },
  };
  process.once('exit', () => { try { child.kill('SIGKILL'); } catch {} });
  const ok = await waitFor(async () => {
    if (child.exitCode !== null) return 'exit';
    const r = await fetch(base + '/api/docs').catch(() => null);
    return r && r.ok ? 'up' : false;
  }, { timeout, interval: 400, label: `backend ${name} :${port}` }).catch((e) => e);
  if (ok !== 'up') {
    if (allowExit && ok === 'exit') return inst;
    await inst.stop();
    throw new Error(`Backend ${name} không lên (${ok instanceof Error ? ok.message : 'đã thoát'}): ${inst.log().split('\n').slice(-12).join(' | ').slice(0, 600)}`);
  }
  return inst;
}

// ───────────── Máy chủ tĩnh kiểu `serve -s dist` ─────────────

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.webp': 'image/webp', '.gif': 'image/gif', '.txt': 'text/plain',
};

/** Phục vụ thư mục dist như `serve -s`: có file thì trả file, không có thì trả index.html (SPA fallback) */
export async function startSpaServer(dir, { host = '127.0.0.1' } = {}) {
  const root = path.resolve(dir);
  const hits = [];
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    hits.push(u);
    let f = path.join(root, u);
    if (!f.startsWith(root)) { res.writeHead(403); res.end(); return; }
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(root, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => srv.listen(0, host, r));
  const port = srv.address().port;
  return {
    port, hits, url: `http://127.0.0.1:${port}`,
    close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(() => r()); }),
  };
}

// ───────────── nginx tạm trong docker ─────────────

/** Chạy nginx (docker) với file cấu hình cho trước, map ra 127.0.0.1:<port>. Trả { url, name, stop(), logs() } */
export async function startNginx({ conf, name, port, containerPort = 80, image = process.env.NGINX_IMAGE || 'nginx:1.27-alpine' }) {
  port = port || (await freePort());
  const dir = path.join(env.RUN_DIR, `${name}-${Date.now().toString(36)}`);
  fs.mkdirSync(dir, { recursive: true });
  const confFile = path.join(dir, 'default.conf');
  fs.writeFileSync(confFile, conf);
  run('docker', ['rm', '-f', name]);
  const r = run('docker', ['run', '-d', '--name', name, '--add-host', 'host.docker.internal:host-gateway',
    '-p', `127.0.0.1:${port}:${containerPort}`, '-v', `${confFile}:/etc/nginx/conf.d/default.conf:ro`, image]);
  if (r.status !== 0) throw new Error('Không chạy được nginx: ' + r.stderr.slice(0, 300));
  const inst = {
    name, port, url: `http://127.0.0.1:${port}`, confFile,
    logs: () => run('docker', ['logs', '--tail', '40', name]).out,
    stop: async () => { run('docker', ['rm', '-f', name]); },
  };
  try {
    await waitFor(async () => {
      const st = run('docker', ['inspect', '-f', '{{.State.Running}}', name]).stdout.trim();
      if (st === 'false') throw new Error('nginx đã dừng: ' + inst.logs().slice(-400));
      const x = await fetch(inst.url + '/', { redirect: 'manual' }).catch(() => null);
      return !!x;
    }, { timeout: 30000, label: 'nginx' });
  } catch (e) {
    await inst.stop();
    throw e;
  }
  return inst;
}
