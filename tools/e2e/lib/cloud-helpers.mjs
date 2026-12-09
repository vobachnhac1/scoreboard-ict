// Tiện ích dùng chung cho các suite bản quyền / sao lưu / đồng bộ (40, 45, 50, 60).
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env, DESKTOP_REPO } from './env.mjs';
import { startDesktop } from './desktop.mjs';
import { be } from './be.mjs';
import { waitFor, sleep } from './http.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
const PRELOAD = path.join(LIB_DIR, 'device-id-preload.cjs');

/**
 * Khởi chạy server desktop với mã phần cứng giả (mỗi "máy" một deviceId riêng).
 * Mọi server desktop trên cùng máy thật có chung si.uuid().hardware → backend coi là MỘT thiết bị
 * (device_activations.device_id là duy nhất toàn hệ thống) → các suite chạy song song sẽ giẫm lên nhau.
 */
export async function startMachine({ name, port, deviceId, licenseApiBase, dataDir, extraEnv = {} }) {
  const id = deviceId || `E2E-${name}-${crypto.randomBytes(4).toString('hex')}`;
  const nodeOpts = [process.env.NODE_OPTIONS, `--require ${PRELOAD}`].filter(Boolean).join(' ');
  const d = await startDesktop({
    name, port, licenseApiBase, dataDir,
    extraEnv: { NODE_OPTIONS: nodeOpts, E2E_DEVICE_UUID: id, E2E_DESKTOP_REPO: DESKTOP_REPO, ...extraEnv },
  });
  d.deviceId = id;
  return d;
}

/** Khởi động lại "cùng một máy" (giữ DB + deviceId), có thể đổi licenseApiBase */
export async function restartMachine(d, { licenseApiBase, port } = {}) {
  await d.stop();
  const n = await startMachine({ name: d.name, port: port || d.port, deviceId: d.deviceId, dataDir: d.dataDir, licenseApiBase });
  return n;
}

/** Cổng TCP chắc chắn không có ai nghe (backend "tắt") */
export async function deadPort() {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}
export const deadApiBase = async () => `http://127.0.0.1:${await deadPort()}/api/v1`;

/** Chạy SQL trên CSDL SQLite của desktop (better-sqlite3 build cho Electron → spawn electron ở chế độ node) */
export function sqlite(dbPath, sql, params = [], { all = false } = {}) {
  const script = `
    const Database = require('better-sqlite3');
    const db = new Database(process.env.E2E_DB, { fileMustExist: true });
    db.pragma('busy_timeout = 5000');
    const sql = process.env.E2E_SQL; const params = JSON.parse(process.env.E2E_PARAMS || '[]');
    let out;
    if (process.env.E2E_ALL === '1') out = db.prepare(sql).all(...params);
    else if (/^\\s*select|^\\s*pragma/i.test(sql)) out = db.prepare(sql).get(...params);
    else out = db.prepare(sql).run(...params);
    db.close();
    process.stdout.write(JSON.stringify(out === undefined ? null : out));
  `;
  const r = spawnSync(env.ELECTRON_BIN, ['-e', script], {
    cwd: DESKTOP_REPO,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', E2E_DB: dbPath, E2E_SQL: sql, E2E_PARAMS: JSON.stringify(params), E2E_ALL: all ? '1' : '0' },
    encoding: 'utf8',
    timeout: 30000,
  });
  if (r.status !== 0) throw new Error('sqlite lỗi: ' + (r.stderr || r.stdout).slice(0, 300));
  return r.stdout ? JSON.parse(r.stdout) : null;
}

/** Đọc/ghi 1 key trong client_session của desktop (giá trị lưu dạng JSON) */
export const sessionGet = (d, key) => {
  const row = sqlite(d.dbPath, 'SELECT value FROM client_session WHERE key = ?', [key]);
  return row?.value ? JSON.parse(row.value) : null;
};
export const sessionSet = (d, key, value) =>
  sqlite(d.dbPath, `INSERT INTO client_session (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [key, JSON.stringify(value)]);

/** SQL trên Postgres của backend local (chỉ dùng cho dữ liệu thử do suite tạo ra) */
export function beSql(sql) {
  // Ưu tiên psql trên máy; không có thì chạy psql bên trong container Postgres của stack
  const args = ['-U', process.env.PG_USER || 'postgres', '-d', env.PG_DB, '-At', '-F', '\t', '-c', sql];
  let out;
  try {
    out = execFileSync('psql', ['-h', '127.0.0.1', '-p', String(env.PG_PORT), ...args], {
      env: { ...process.env, PGPASSWORD: process.env.PG_PASSWORD || 'postgres' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    out = execFileSync('docker', ['exec', env.PG_NAME, 'psql', ...args], { encoding: 'utf8' });
  }
  return out.trim();
}

/** Tìm khách hàng theo email (admin token) */
export async function findCustomer(token, email) {
  const r = await be.get(`/customers?search=${encodeURIComponent(email)}&limit=50`, { token });
  return (r.body?.items || []).find((c) => (c.email || '').toLowerCase() === email.toLowerCase()) || null;
}

export async function customerDetail(token, customerId) {
  const r = await be.get(`/customers/${customerId}`, { token });
  if (r.status !== 200) throw new Error(`GET /customers/${customerId} → ${r.status} ${JSON.stringify(r.body).slice(0, 150)}`);
  return r.body;
}

/** Bản ghi kích hoạt (máy tính) theo deviceId trong chi tiết khách hàng */
export function findActivation(detail, deviceId) {
  for (const l of detail.licenses || []) for (const d of l.devices || []) if (d.deviceId === deviceId) return { ...d, license: l };
  return null;
}

/** Kích hoạt desktop qua API desktop */
export const activate = (d, key) => d.api.post('/license/activate', { license_key: key });

/** Gửi heartbeat ngay qua API desktop */
export async function heartbeat(d) {
  const r = await d.api.post('/cloud/heartbeat', {});
  return r;
}

/** Đợi lệnh từ xa (backend) đạt trạng thái DONE/FAILED */
export async function waitCommands(token, customerId, pred, { timeout = 60000, label = 'lệnh từ xa' } = {}) {
  return waitFor(async () => {
    const r = await be.get(`/customers/${customerId}/commands`, { token });
    const list = Array.isArray(r.body) ? r.body : r.body?.items || [];
    return pred(list) ? list : null;
  }, { timeout, interval: 1000, label });
}

/**
 * Proxy HTTP đứng trước backend thật để giả lập sự cố mạng / máy chủ.
 * proxy.mode = 'pass' | 'down' (đóng kết nối) ; proxy.intercept = (req, bodyText) => null | {status, body}
 */
export async function startProxy(target = env.BE_URL) {
  const t = new URL(target);
  const origin = `${t.protocol}//${t.host}`;
  const proxy = { mode: 'pass', intercept: null, hits: [] };
  const srv = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    proxy.hits.push({ method: req.method, url: req.url });
    if (proxy.mode === 'down') { req.socket.destroy(); return; }
    try {
      const fake = proxy.intercept ? await proxy.intercept(req, body.toString('utf8')) : null;
      if (fake) {
        res.writeHead(fake.status || 200, { 'Content-Type': 'application/json' });
        res.end(typeof fake.body === 'string' ? fake.body : JSON.stringify(fake.body ?? {}));
        return;
      }
      const headers = { ...req.headers };
      delete headers.host; delete headers['content-length']; delete headers.connection;
      const r = await fetch(origin + req.url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
      const buf = Buffer.from(await r.arrayBuffer());
      const outHeaders = {};
      r.headers.forEach((v, k) => { if (!['content-encoding', 'transfer-encoding', 'content-length', 'connection'].includes(k)) outHeaders[k] = v; });
      res.writeHead(r.status, outHeaders);
      res.end(buf);
    } catch (e) {
      res.writeHead(502); res.end(JSON.stringify({ message: 'proxy: ' + e.message }));
    }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  srv.unref(); // không giữ tiến trình kiểm thử sống khi suite kết thúc
  proxy.url = `http://127.0.0.1:${srv.address().port}${t.pathname}`;
  proxy.close = () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(() => r()); });
  return proxy;
}

/** Tải URL về Buffer */
export async function download(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Tải ${url.slice(0, 80)} → HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** Dữ liệu giải đấu mẫu (đối kháng – định dạng mảng 2 chiều, hàng đầu là tiêu đề, ô [0][0] = 'DK') */
export function sampleDK(n = 3, prefix = 'VĐV') {
  const rows = [['DK', 'Hạng cân', 'Loại', 'Tên đỏ', 'Đơn vị đỏ', '', 'Tên xanh', 'Đơn vị xanh']];
  for (let i = 1; i <= n; i++) rows.push([i, `Nam ${40 + i}kg`, 'Vòng loại', `${prefix} Đỏ ${i}`, `CLB BTA A${i}`, '', `${prefix} Xanh ${i}`, `CLB BTA B${i}`]);
  return rows;
}

/** Tạo 1 giải (bảng competition_dk) qua API desktop */
export async function createTournament(d, { sheet, file = 'e2e.xlsx', rows = 3, prefix } = {}) {
  const r = await d.api.post('/competition-dk', { sheet_name: sheet, file_name: file, data: sampleDK(rows, prefix || sheet) });
  if (!r.body?.success) throw new Error(`Tạo giải ${sheet} lỗi: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 150)}`);
  return r.body.data;
}
export async function listTournaments(d) {
  const r = await d.api.get('/competition-dk');
  return r.body?.data || [];
}

export { sleep, waitFor };
