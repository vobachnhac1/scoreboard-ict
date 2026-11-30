// Tiện ích kiểm thử giao diện APP DESKTOP THẬT (Electron) – dùng cho suite 93-ui-setup-data.
// Bọc launchDesktopApp (lib/electron-app.mjs): giữ 1 "máy" (cùng thư mục dữ liệu + mã phần cứng) qua các lần mở lại,
// bắt file tải về (will-download), chặn hộp thoại in, chờ thông báo (toast antd) / hộp xác nhận.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { launchDesktopApp } from './electron-app.mjs';
import { waitFor, sleep } from './http.mjs';

const E2E_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

/**
 * Một "máy" desktop có giao diện: mở lười (lần đầu cần), mở lại giữ nguyên dữ liệu, đóng để nhả lượt dùng cổng 6789.
 * o: { name, licenseApiBase? }
 */
export function uiMachine(o = {}) {
  const name = o.name || 'ui';
  const dataDir = path.join(E2E_DIR, '.run', `ui-${name}-${Date.now().toString(36)}`);
  const deviceUuid = `UI-${name}-${crypto.randomUUID()}`;
  let cur = null;
  let killHook = null;
  const m = {
    name, dataDir, deviceUuid,
    dbPath: path.join(dataDir, 'database.sqlite'),
    downloadDir: path.join(dataDir, 'downloads'),
    get app() { return cur; },
    get page() { return cur?.page; },
    get api() { return cur?.api; },
    get running() { return !!cur; },
    async open() {
      if (cur) return cur;
      fs.mkdirSync(m.downloadDir, { recursive: true });
      cur = await launchDesktopApp({ name, dataDir, deviceUuid, licenseApiBase: o.licenseApiBase });
      // Tiến trình kiểm thử thoát bất thường → không để app chiếm cổng 6789
      const proc = cur.app.process();
      killHook = () => { try { proc.kill('SIGKILL'); } catch { /* đã tắt */ } };
      process.once('exit', killHook);
      await installDownloadHook(cur.app, m.downloadDir);
      await waitAppReady(cur.page);
      return cur;
    },
    async close() {
      if (!cur) return;
      const c = cur;
      cur = null;
      const proc = c.app.process();
      await c.close();
      // Cửa sổ đã đóng/treo → app.close() không tắt được tiến trình → giết hẳn để nhả cổng 6789
      if (proc.exitCode === null && proc.signalCode === null) {
        try { proc.kill('SIGKILL'); } catch { /* đã tắt */ }
        await waitFor(async () => { try { await fetch('http://127.0.0.1:6789/', { signal: AbortSignal.timeout(800) }); return false; } catch { return true; } },
          { timeout: 15000, label: 'cổng 6789 trống' }).catch(() => {});
      }
      if (killHook) process.removeListener('exit', killHook);
    },
    async restart() { await m.close(); return m.open(); },
    /** Ảnh chụp màn hình (debug) */
    async shot(label) {
      if (!cur) return null;
      const f = path.join(dataDir, `shot-${label.replace(/[^\w-]+/g, '_')}-${Date.now().toString(36)}.png`);
      try { await cur.page.screenshot({ path: f }); return f; } catch { return null; }
    },
  };
  return m;
}

/** Chờ giao diện vẽ xong khung chính (thanh bên) */
export async function waitAppReady(page) {
  await page.waitForSelector('text=DigiSports', { timeout: 60000 });
}

/** Chuyển màn bằng hash router */
export async function go(page, hash) {
  await page.evaluate((h) => { window.location.hash = h; }, hash.startsWith('#') ? hash : '#' + hash);
  await sleep(400);
}

/** Kích hoạt bản quyền qua API server desktop rồi tải lại giao diện để Redux đọc trạng thái mới */
export async function activateUi(app, licenseKey) {
  const r = await app.api.post('/license/activate', { license_key: licenseKey });
  if (r.status !== 200 || !r.body?.data?.valid) throw new Error('Kích hoạt app lỗi: HTTP ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 200));
  await app.page.reload();
  await waitAppReady(app.page);
  await app.page.waitForSelector('text=/Gói [A-Z]+/', { timeout: 20000 });
  return r.body.data;
}

// ───────────── Tải file ─────────────
async function installDownloadHook(app, dir) {
  await app.evaluate(({ session }, d) => {
    globalThis.__e2eDownloads = [];
    session.defaultSession.on('will-download', (_e, item) => {
      const file = d + '/' + Date.now() + '-' + item.getFilename();
      item.setSavePath(file);
      const rec = { file, name: item.getFilename(), url: item.getURL(), state: 'progressing' };
      globalThis.__e2eDownloads.push(rec);
      item.once('done', (_ev, state) => { rec.state = state; });
    });
  }, dir);
}

/** Danh sách file đã tải về (đã xong) */
export const downloads = async (app) => app.app.evaluate(() => globalThis.__e2eDownloads || []);

/** Bấm `trigger()` rồi chờ 1 file tải xong → { file, name, url, state } */
export async function expectDownload(app, trigger, { timeout = 20000 } = {}) {
  const before = (await downloads(app)).length;
  await trigger();
  return waitFor(async () => {
    const list = await downloads(app);
    const d = list.slice(before).find((x) => x.state !== 'progressing');
    if (d && d.state !== 'completed') throw new Error('Tải file lỗi: ' + d.state);
    return d && fs.existsSync(d.file) ? d : null;
  }, { timeout, label: 'file tải về' });
}

// ───────────── In ─────────────
/** Thay window.print bằng bộ đếm (hộp thoại in hệ điều hành chặn renderer) */
export async function stubPrint(page) {
  await page.evaluate(() => { window.__e2ePrints = 0; window.print = () => { window.__e2ePrints += 1; }; });
}
export const printCount = (page) => page.evaluate(() => window.__e2ePrints || 0);

// ───────────── Thông báo / hộp thoại ─────────────
/** Chờ thông báo antd (message.success/error) chứa text (chuỗi hoặc RegExp) → nội dung */
export async function toast(page, text, { timeout = 15000 } = {}) {
  const loc = page.locator('.ant-message-notice').filter({ hasText: text });
  await loc.first().waitFor({ state: 'visible', timeout });
  return (await loc.first().innerText()).trim();
}
/** Thông báo antd hiện tại (mọi loại) */
export async function toasts(page) {
  return page.locator('.ant-message-notice').allInnerTexts();
}
/** Đóng hết toast (tránh nhận nhầm toast cũ) */
export async function clearToasts(page) {
  await page.evaluate(() => document.querySelectorAll('.ant-message-notice').forEach((n) => n.remove()));
}

/** Hộp thoại (role=dialog) đang mở có chứa text */
export function dialog(page, text) {
  // Gốc role="dialog" của Headless UI có kích thước 0 (con là fixed) → Playwright coi là "ẩn":
  // đừng chờ dialog "visible", hãy chờ nút/chữ bên trong (dùng openDialog).
  const d = page.locator('[role="dialog"]');
  return text ? d.filter({ hasText: text }) : d;
}

/** Chờ hộp thoại có chữ `text` hiện ra → locator của hộp thoại */
export async function openDialog(page, text, { timeout = 10000 } = {}) {
  await page.locator('[role="dialog"]').getByText(text).first().waitFor({ state: 'visible', timeout });
  return dialog(page, text);
}

/** Đếm lỗi JS chưa bắt của trang (pageerror) */
export const pageErrors = (app) => app.errors.slice();

/** Ghi buffer ra file trong thư mục dữ liệu của máy (để setInputFiles) */
export function writeTmp(m, name, buf) {
  const f = path.join(m.dataDir, 'files', name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, buf);
  return f;
}

export { sleep, waitFor };
