// Tiện ích cho kiểm thử GIAO DIỆN app desktop thật (Electron + Playwright) mảng bản quyền / sao lưu đám mây /
// cổng khách hàng / lệnh từ quản trị (suite 92-ui-license-cloud). Dùng cùng lib/electron-app.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { sleep, waitFor } from './http.mjs';

const E2E_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

/** Chuyển trang trong app (HashRouter) */
export async function gotoHash(page, hash) {
  await page.evaluate((h) => { window.location.hash = h; }, hash.startsWith('#') ? hash : '#' + hash);
  await page.waitForFunction((h) => window.location.hash === h, hash.startsWith('#') ? hash : '#' + hash, { timeout: 10000 }).catch(() => {});
  await sleep(400);
}
export const currentHash = (page) => page.evaluate(() => window.location.hash || '#/');
export const bodyText = (page) => page.locator('body').innerText();

/** Đợi chữ (chuỗi hoặc RegExp) xuất hiện trong trang */
export async function waitText(page, re, { timeout = 20000, label } = {}) {
  const rx = re instanceof RegExp ? re : new RegExp(re.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return waitFor(async () => rx.test(await bodyText(page)), { timeout, interval: 250, label: label || `chữ ${rx}` });
}
/** Đợi chữ biến mất */
export async function waitNoText(page, re, { timeout = 20000, label } = {}) {
  const rx = re instanceof RegExp ? re : new RegExp(re.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return waitFor(async () => !rx.test(await bodyText(page)), { timeout, interval: 250, label: label || `hết chữ ${rx}` });
}

/** Nút theo tên hiển thị (chỉ nút đang thấy) */
export const button = (page, name) => page.locator('button:visible', { hasText: name });

/**
 * Chặn shell.openExternal ở main process: ghi lại URL thay vì mở trình duyệt hệ thống.
 * Trả hàm đọc danh sách URL đã "mở".
 */
export async function captureOpenExternal(app) {
  await app.evaluate(({ shell }) => {
    globalThis.__e2eOpened = globalThis.__e2eOpened || [];
    if (!shell.__e2ePatched) {
      shell.openExternal = async (u) => { globalThis.__e2eOpened.push(String(u)); };
      shell.__e2ePatched = true;
    }
  });
  return () => app.evaluate(() => [...(globalThis.__e2eOpened || [])]);
}

/**
 * Tự lưu file tải xuống (thay cho hộp "Lưu file" của hệ điều hành) vào `dir`.
 * Trả hàm đọc danh sách { name, path, state }.
 */
export async function captureDownloads(app, dir) {
  fs.mkdirSync(dir, { recursive: true });
  await app.evaluate(({ session }, d) => {
    globalThis.__e2eDownloads = [];
    if (globalThis.__e2eDlHooked) return;
    globalThis.__e2eDlHooked = true;
    session.defaultSession.on('will-download', (_e, item) => {
      const name = item.getFilename();
      const rec = { name, path: d.replace(/\/$/, '') + '/' + name, state: 'progressing' };
      item.setSavePath(rec.path);
      item.once('done', (_ev, state) => { rec.state = state; });
      globalThis.__e2eDownloads.push(rec);
    });
  }, dir);
  return () => app.evaluate(() => (globalThis.__e2eDownloads || []).map((x) => ({ ...x })));
}

/**
 * Đổi đồng hồ của main process (server desktop chạy trong main process của Electron):
 * offsetMs > 0 → tiến, < 0 → lùi; 0 → trả lại đồng hồ thật. Giống chỉnh giờ hệ thống đối với logic bản quyền.
 */
export async function shiftClock(app, offsetMs) {
  await app.evaluate((_e, off) => {
    const Real = globalThis.__e2eRealDate || Date;
    globalThis.__e2eRealDate = Real;
    if (!off) { globalThis.Date = Real; return; }
    class FakeDate extends Real {
      constructor(...a) { if (a.length === 0) super(Real.now() + off); else super(...a); }
      static now() { return Real.now() + off; }
    }
    FakeDate.parse = Real.parse; FakeDate.UTC = Real.UTC;
    globalThis.Date = FakeDate;
  }, offsetMs);
}

// ── Khoá lượt dùng cổng 6789 (cùng giao thức/tệp khoá với lib/electron-app.mjs) ──
const LOCK = path.join(E2E_DIR, '.run', 'electron-app.lock');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function acquirePortLock(label, timeoutMs = Number(process.env.E2E_APP_LOCK_TIMEOUT_MS) || 45 * 60 * 1000) {
  const start = Date.now();
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  for (;;) {
    try {
      fs.writeFileSync(LOCK, JSON.stringify({ pid: process.pid, label, at: new Date().toISOString() }), { flag: 'wx' });
      return true;
    } catch {
      let holder = null;
      try { holder = JSON.parse(fs.readFileSync(LOCK, 'utf8')); } catch { /* đang ghi */ }
      if (holder && holder.pid !== process.pid && !alive(holder.pid)) { try { fs.unlinkSync(LOCK); } catch {} continue; }
      if (holder && holder.pid === process.pid) return false; // đã giữ sẵn (lồng nhau) → không tự nhả
      if (Date.now() - start > timeoutMs) throw new Error(`Chờ quá lâu lượt dùng cổng 6789 (đang dùng bởi: ${holder?.label} pid ${holder?.pid})`);
      await sleep(2000);
    }
  }
}
function releasePortLock() {
  try { const h = JSON.parse(fs.readFileSync(LOCK, 'utf8')); if (h.pid === process.pid) fs.unlinkSync(LOCK); } catch { /* không giữ khoá */ }
}
process.on('exit', releasePortLock);

/** Giữ lượt dùng cổng 6789 trong lúc chạy fn (cho app KHÔNG mở bằng Playwright: ./stack.sh desktop, server bản cũ…) */
export async function withAppPortLock(label, fn, { timeoutMs } = {}) {
  const mine = await acquirePortLock(label, timeoutMs);
  try {
    return await fn();
  } finally {
    if (mine) releasePortLock();
  }
}

export async function portFree(port) {
  try { await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(800) }); return false; } catch { return true; }
}

/**
 * Như launchDesktopApp (lib/electron-app.mjs) nhưng mã phần cứng giả THỰC SỰ có hiệu lực:
 * Playwright xoá NODE_OPTIONS khi mở Electron → `--require device-id-preload.cjs` qua NODE_OPTIONS bị bỏ,
 * mọi app mở bằng launchDesktopApp đều mang mã phần cứng THẬT của máy (backend coi là 1 thiết bị).
 * Ở đây nạp preload bằng tham số dòng lệnh `-r` của Electron.
 */
export async function launchUiApp(o = {}) {
  const { _electron } = await import('playwright-core');
  const { ensureUiBundle, APP_BASE, APP_PORT } = await import('./electron-app.mjs');
  const { env, DESKTOP_REPO } = await import('./env.mjs');
  const { api } = await import('./http.mjs');
  const crypto = await import('node:crypto');
  ensureUiBundle();
  const mine = await acquirePortLock(o.name || 'app');
  try {
    // app vừa đóng (hoặc app mở ngoài khoá) có thể còn giữ cổng một lúc
    await waitFor(() => portFree(APP_PORT), { timeout: 120000, label: 'cổng 6789 trống' }).catch(() => {});
    if (!(await portFree(APP_PORT))) throw new Error(`Cổng ${APP_PORT} đang bận – tắt app desktop đang mở trước khi chạy kiểm thử giao diện`);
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
    const exe = process.platform === 'darwin'
      ? path.join(DESKTOP_REPO, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron')
      : path.join(DESKTOP_REPO, 'node_modules/.bin/electron');
    const app = await _electron.launch({
      executablePath: exe, args: ['-r', path.join(E2E_DIR, 'lib/device-id-preload.cjs'), `--user-data-dir=${path.join(dataDir, 'userData')}`, DESKTOP_REPO], cwd: dataDir, env: childEnv, timeout: 90000,
    });
    const log = fs.createWriteStream(path.join(dataDir, 'app.log'), { flags: 'a' });
    app.process().stdout?.on('data', (d) => log.write(d));
    app.process().stderr?.on('data', (d) => log.write(d));
    await waitFor(async () => !(await portFree(APP_PORT)), { timeout: 60000, label: 'server desktop :6789' });
    const page = await app.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    return {
      app, page, dataDir, deviceUuid, errors,
      dbPath: path.join(dataDir, 'database.sqlite'),
      api: api(`${APP_BASE}/api`),
      base: APP_BASE,
      async close() {
        try { await app.close(); } catch { /* đã tắt */ }
        try { app.process().kill('SIGKILL'); } catch { /* đã tắt */ }
        await waitFor(() => portFree(APP_PORT), { timeout: 20000, label: 'giải phóng cổng 6789' }).catch(() => {});
        await sleep(300);
        log.end();
        if (mine) releasePortLock();
      },
    };
  } catch (e) {
    if (mine) releasePortLock();
    throw e;
  }
}
