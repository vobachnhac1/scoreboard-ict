// Mở APP DESKTOP THẬT (Electron + giao diện React) để kiểm thử giao diện bằng Playwright.
// Giao diện gọi cứng http://localhost:6789 → mỗi lúc chỉ chạy được 1 app (cổng 6789 phải trống).
// Mỗi lần mở dùng thư mục dữ liệu riêng trong .run/ (NODE_ENV=development → DB = <cwd>/database.sqlite).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { _electron } from 'playwright-core';
import { env, DESKTOP_REPO } from './env.mjs';
import { api, waitFor, sleep } from './http.mjs';

const E2E_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const ELECTRON_EXE = process.platform === 'darwin'
  ? path.join(DESKTOP_REPO, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron')
  : path.join(DESKTOP_REPO, 'node_modules/.bin/electron');
export const APP_PORT = 6789;
export const APP_BASE = `http://127.0.0.1:${APP_PORT}`;

let bundleChecked = false;
/** Giao diện cần public/app.bundle.js (webpack). Build nếu chưa có hoặc E2E_REBUILD_UI=1. */
export function ensureUiBundle() {
  if (bundleChecked) return;
  const bundle = path.join(DESKTOP_REPO, 'public/app.bundle.js');
  if (!fs.existsSync(bundle) || process.env.E2E_REBUILD_UI === '1') {
    execFileSync('npx', ['webpack', '--mode', 'development'], { cwd: DESKTOP_REPO, stdio: 'ignore' });
  }
  bundleChecked = true;
}

// ── Khoá lượt dùng app (nhiều người/agent chạy kiểm thử giao diện song song → xếp hàng dùng cổng 6789) ──
const LOCK = path.join(E2E_DIR, '.run', 'electron-app.lock');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function acquireLock(label, timeoutMs = Number(process.env.E2E_APP_LOCK_TIMEOUT_MS) || 45 * 60 * 1000) {
  const start = Date.now();
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  for (;;) {
    try {
      fs.writeFileSync(LOCK, JSON.stringify({ pid: process.pid, label, at: new Date().toISOString() }), { flag: 'wx' });
      return;
    } catch {
      let holder = null;
      try { holder = JSON.parse(fs.readFileSync(LOCK, 'utf8')); } catch { /* đang ghi */ }
      if (holder && holder.pid !== process.pid && !alive(holder.pid)) { try { fs.unlinkSync(LOCK); } catch {} continue; }
      if (holder && holder.pid === process.pid) return;
      if (Date.now() - start > timeoutMs) throw new Error(`Chờ quá lâu lượt dùng app desktop (đang dùng bởi: ${holder?.label} pid ${holder?.pid})`);
      await sleep(2000);
    }
  }
}
function releaseLock() {
  try { const h = JSON.parse(fs.readFileSync(LOCK, 'utf8')); if (h.pid === process.pid) fs.unlinkSync(LOCK); } catch { /* không giữ khoá */ }
}
process.on('exit', releaseLock);

async function portFree(port) {
  try { await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(800) }); return false; } catch { return true; }
}

/**
 * @param {object} o
 * @param {string} o.name           tên ngắn (thư mục dữ liệu)
 * @param {string} [o.deviceUuid]   mã phần cứng giả (mặc định ngẫu nhiên – mỗi lần mở là "máy khác")
 * @param {string} [o.dataDir]      dùng lại thư mục dữ liệu cũ (mở lại app trên cùng máy)
 * @param {string} [o.licenseApiBase] mặc định backend local
 * @param {object} [o.extraEnv]
 */
export async function launchDesktopApp(o = {}) {
  ensureUiBundle();
  await acquireLock(o.name || 'app');
  // Đợi app của lần trước (cùng tiến trình hoặc vừa tắt) nhả cổng
  await waitFor(() => portFree(APP_PORT), { timeout: 20000, label: 'cổng 6789 trống' }).catch(() => {});
  if (!(await portFree(APP_PORT))) { releaseLock(); throw new Error(`Cổng ${APP_PORT} đang bận – tắt app desktop đang mở trước khi chạy kiểm thử giao diện`); }
  const dataDir = o.dataDir || path.join(E2E_DIR, '.run', `ui-${o.name || 'app'}-${Date.now().toString(36)}`);
  fs.mkdirSync(dataDir, { recursive: true });
  const deviceUuid = o.deviceUuid || `UI-${crypto.randomUUID()}`;
  const childEnv = { ...process.env };
  delete childEnv.ELECTRON_RUN_AS_NODE;
  Object.assign(childEnv, {
    NODE_ENV: 'development',
    LICENSE_API_BASE: o.licenseApiBase || env.BE_URL,
    E2E_DEVICE_UUID: deviceUuid,
    E2E_DESKTOP_REPO: DESKTOP_REPO,
    ...(o.extraEnv || {}),
  });
  const logFile = path.join(dataDir, 'app.log');
  // Playwright bỏ NODE_OPTIONS khi mở Electron → nạp preload giả mã phần cứng bằng `-r` (nếu không, mọi app mang mã phần cứng THẬT).
  // userData Electron (localStorage, backups/pre-restore…) tách theo dataDir – không dùng chung giữa các lần chạy/với app thật.
  const app = await _electron.launch({
    executablePath: ELECTRON_EXE,
    args: ['-r', path.join(E2E_DIR, 'lib/device-id-preload.cjs'), `--user-data-dir=${path.join(dataDir, 'userData')}`, DESKTOP_REPO],
    cwd: dataDir, env: childEnv, timeout: 90000,
  });
  const log = fs.createWriteStream(logFile, { flags: 'a' });
  app.process().stdout?.on('data', (d) => log.write(d));
  app.process().stderr?.on('data', (d) => log.write(d));
  await waitFor(async () => !(await portFree(APP_PORT)), { timeout: 60000, label: 'server desktop :6789' });
  const page = await app.firstWindow();
  // Cửa sổ hiện màn khởi động (data:) trước rồi mới chuyển sang app – chờ tới app thật (Figma M17)
  await page.waitForURL(/^http:\/\/localhost:6789\//, { timeout: 30000 }).catch(() => {});
  await page.waitForLoadState('domcontentloaded');
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Chẩn đoán "Target page closed": ghi lại renderer sập / cửa sổ đóng / tiến trình thoát vào app.log
  const stamp = (m) => log.write(`\n[e2e ${new Date().toISOString()}] ${m}\n`);
  page.on('crash', () => stamp('RENDERER CRASH (page crash)'));
  page.on('close', () => stamp('MAIN WINDOW CLOSED'));
  app.on('window', (w) => stamp(`WINDOW OPENED ${w.url()}`));
  app.process().on('exit', (code, sig) => stamp(`ELECTRON EXIT code=${code} signal=${sig}`));
  return {
    app, page, dataDir, deviceUuid, errors, logFile,
    dbPath: path.join(dataDir, 'database.sqlite'),
    api: api(`${APP_BASE}/api`),
    base: APP_BASE,
    /** Các cửa sổ khác (màn hình phụ…) */
    windows: () => app.windows(),
    async close() {
      try { await app.close(); } catch { /* đã tắt */ }
      await waitFor(() => portFree(APP_PORT), { timeout: 20000, label: 'giải phóng cổng 6789' }).catch(() => {});
      await sleep(300);
      log.end();
      releaseLock();
    },
  };
}
