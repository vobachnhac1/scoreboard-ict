// Tiện ích kiểm thử GIAO DIỆN bảng điểm trên app desktop thật (Electron) + điện thoại giám định giả lập.
// Dùng cho suites/94-ui-scoreboard.mjs.
//  - openScoreboardApp(): tạo key ở backend local, mở app, kích hoạt license, cấu hình giải, nhập dữ liệu giải
//  - setupRoomViaUi(): thiết lập phòng ở màn Kết nối như người dùng (QR thật của phòng)
//  - decodeQrImage()/decodeQrText(): đọc ảnh QR (BarcodeDetector của Chromium) và giải mã như app mobile
//  - MobileJudge: JudgeSim + hành vi màn hình app mobile (thông tin trận/vị trí, chặn chấm điểm theo license)
//  - dkState()/perfState(): đọc trạng thái bảng điểm từ DOM
import crypto from 'node:crypto';
import path from 'node:path';
import { env } from './env.mjs';
import { launchDesktopApp } from './electron-app.mjs';
import { createAdminWithPool, createKey, runTag } from './be.mjs';
import { sleep, waitFor } from './http.mjs';
import { JudgeSim } from './judge-sim.mjs';
import { SAMPLE_CONFIG, SAMPLE_SHEETS, importSheet } from './tournament.mjs';

// ───────────────────────── App + dữ liệu giải ─────────────────────────

/**
 * Mở app desktop thật đã có license + cấu hình + dữ liệu giải.
 * @returns {Promise<{app, page, A, key, data: {dk, dol, von}}>}
 */
export async function openScoreboardApp({ name = 'ui-scoreboard', packageName = 'ENTERPRISE', maxPhones = 10, config = {}, sheets } = {}) {
  const tag = runTag();
  const A = await createAdminWithPool('ui' + tag, { packageName, computers: 5, phones: 50 });
  const key = await createKey(A.admin, { maxComputers: 1, maxPhones, durationDays: 60 });
  const app = await launchDesktopApp({ name });
  try {
    const act = await app.api.post('/license/activate', { license_key: key.licenseKey });
    if (!act.body?.success) throw new Error('Kích hoạt license desktop lỗi: ' + JSON.stringify(act.body).slice(0, 200));
    await setConfig(app, config);
    const S = sheets || SAMPLE_SHEETS;
    const data = {
      dk: await importSheet(app.api, `DK-UI ${tag}`, S['DK-Nhóm E2E']),
      dol: await importSheet(app.api, `DOL-UI ${tag}`, S['DOL-Thập tự quyền E2E']),
      von: await importSheet(app.api, `VON-UI ${tag}`, S['VON-Võ nhạc E2E']),
    };
    // Phiên Electron dùng chung localStorage giữa các lần mở app → xoá phòng cũ, nạp lại giao diện
    await app.page.evaluate(() => { localStorage.removeItem('admin_room'); location.hash = '#/'; });
    await app.page.reload();
    await app.page.waitForLoadState('domcontentloaded');
    await sleep(1500);
    return { app, page: app.page, A, key, tag, data };
  } catch (e) {
    await app.close();
    throw e;
  }
}

/** Cấu hình hệ thống (như màn Cấu hình thi đấu lưu) */
export async function setConfig(app, patch = {}) {
  const r = await app.api.post('/config/update-config-system', { ...SAMPLE_CONFIG, ...patch });
  if (!r.body?.data) throw new Error('Cập nhật cấu hình lỗi: ' + JSON.stringify(r.body).slice(0, 200));
  return r.body.data;
}

export const go = async (page, hash) => {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await sleep(800);
};

/** Bấm nút theo tên (khớp chính xác phần chữ, bỏ khoảng trắng thừa) */
export const btn = (scope, name) => scope.getByRole('button', { name, exact: false });

/** Hộp thoại xác nhận/thông báo (ConfirmModal – headlessui Dialog) đang hiển thị (bỏ qua hộp đang đóng dần) */
// (gốc role=dialog của headlessui cao 0px – nội dung fixed – nên lọc theo phần tử con đang hiển thị)
export const dialog = (page) => page.locator('[role="dialog"]').filter({ has: page.locator('button:visible') }).last();
/** Chụp màn hình khi lỗi (đường dẫn trả về để ghi vào chi tiết lỗi) */
export async function snap(page, name) {
  const f = path.join(env.RUN_DIR, `ui-fail-${name}-${Date.now().toString(36)}.png`);
  try { await page.screenshot({ path: f }); return f; } catch { return '(không chụp được)'; }
}
export async function dialogText(page, timeout = 5000) {
  const d = dialog(page);
  try {
    await d.locator('button:visible').first().waitFor({ state: 'visible', timeout });
  } catch (e) {
    throw new Error(`Không thấy hộp thoại sau ${timeout}ms – ảnh: ${await snap(page, 'dialog')}`);
  }
  return (await d.innerText()).replace(/\s+/g, ' ').trim();
}
/** Thông báo nổi (antd message: showSuccess/showError/showWarning) đang hiện → [{ type, text }] */
export async function toasts(page) {
  return page.evaluate(() => [...document.querySelectorAll('.ant-message-custom-content')].map((el) => ({
    type: (/ant-message-(success|error|warning|info)/.exec(el.className) || [])[1] || '?',
    text: el.textContent.trim(),
  })));
}
/** Chờ 1 thông báo nổi khớp pred (mặc định: bất kỳ) */
export async function waitToast(page, pred = () => true, timeout = 5000) {
  return waitFor(async () => (await toasts(page)).find(pred) || null, { timeout, label: 'thông báo nổi' });
}
/** Bấm nút trong hộp thoại đang mở */
export async function dialogClick(page, name, timeout = 5000) {
  const d = dialog(page);
  await d.getByRole('button', { name, exact: true }).click({ timeout });
  await sleep(300);
}

// ───────────────────────── Màn Kết nối ─────────────────────────

/** Thiết lập phòng mới ở màn Kết nối như người dùng: hộp "Thiết lập phòng" → "Kích hoạt phòng" */
export async function setupRoomViaUi(page) {
  await page.evaluate(() => localStorage.removeItem('admin_room'));
  await go(page, '#/');
  await go(page, '#/management/connect');
  const roomInput = page.locator('#room-id');
  await roomInput.waitFor({ state: 'visible', timeout: 10000 });
  await waitFor(async () => (await roomInput.inputValue()).length === 10, { timeout: 5000, label: 'mã phòng' });
  const room_id = await roomInput.inputValue();
  const uuid_desktop = await page.locator('#uuid-desktop').inputValue();
  // QR trong hộp thiết lập phòng
  const modalQr = page.locator('img[alt="Mã QR"]').first();
  await modalQr.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  await btn(page, 'Kích hoạt phòng').click();
  // bảng điều khiển nối lại socket rồi mới đăng ký phòng → chờ thông báo "…thành công"
  await waitToast(page, (x) => /thành công/i.test(x.text), 8000);
  await waitFor(() => page.evaluate(() => !!localStorage.getItem('admin_room')), { timeout: 5000, label: 'lưu phòng' });
  return { room_id, uuid_desktop };
}

/** Ảnh QR ở thẻ phòng (màn Kết nối) */
export async function connectQrSrc(page, timeout = 10000) {
  const img = page.locator('img[alt="Mã QR"]').first();
  await img.waitFor({ state: 'visible', timeout });
  return img.getAttribute('src');
}

/** Đọc nội dung ảnh QR bằng BarcodeDetector của Chromium (trong cửa sổ app) */
export async function decodeQrImage(page, dataUrl) {
  return page.evaluate(async (u) => {
    if (!('BarcodeDetector' in window)) throw new Error('Chromium không có BarcodeDetector – không đọc được ảnh QR trên máy này');
    const img = new Image(); img.src = u; await img.decode();
    const res = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(img);
    return res[0]?.rawValue || null;
  }, dataUrl);
}

// Khoá/IV mà app mobile dùng để giải mã QR (scoreboard-mobile src/utils/encryption.ts)
const MOBILE_QR_KEY = '0123456789abcdef0123456789abcdef';
const MOBILE_QR_IV = 'abcdef9876543210';
/** Giải mã nội dung QR đúng như app mobile (Encryption.decode → JSON hoặc null nếu sai) */
export function decodeQrText(text) {
  try {
    const d = crypto.createDecipheriv('aes-256-cbc', Buffer.from(MOBILE_QR_KEY), Buffer.from(MOBILE_QR_IV));
    return JSON.parse(d.update(text, 'base64', 'utf8') + d.final('utf8'));
  } catch { return null; }
}

/** Danh sách thiết bị ở màn Kết nối: mở "Tất cả thiết bị" và đọc bảng */
export async function connectDeviceRows(page) {
  // Figma M8: dòng "Tất cả thiết bị (N)" + nút "Mở danh sách / Thu gọn"
  const toggle = page.locator('button[aria-controls="connect-all-devices"]');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await sleep(200);
  return page.evaluate(() => [...document.querySelectorAll('#connect-all-devices tbody tr')].map((tr) => {
    const td = [...tr.querySelectorAll('td')].map((x) => x.innerText.trim());
    return { seat: td[1], name: td[2], conn: td[4], approval: td[5] };
  }));
}

/** Thẻ vị trí GĐn ở màn Kết nối: { state text, device name } */
export async function seatCards(page) {
  return page.evaluate(() => {
    const sec = document.querySelector('section[aria-labelledby="connect-seats-title"]');
    return [...(sec?.querySelectorAll(':scope > div > *') || [])].map((el) => el.innerText.replace(/\s+/g, ' ').trim());
  });
}

// ───────────────────────── Điện thoại giám định (như app mobile) ─────────────────────────

/**
 * Điện thoại giám định mô phỏng app mobile:
 *  - fromQr(qrInfo): như màn Cài đặt quét QR → server = http://domain:port, room_id, uuid_desktop
 *  - connect(): socket + GET_INFO_DEVICE + check-active (refreshSharedLicense)
 *  - register(): nút "Đăng ký" (REGISTER theo room_id trong QR)
 *  - info: dữ liệu màn chấm điểm hiển thị (setInformation từ DK_INFO/QUYEN_INFO/INFO_REF/GET_CONFIG/APPROVE_CONNECT)
 */
export class MobileJudge extends JudgeSim {
  constructor(base, opts = {}) {
    super(base, opts);
    this.info = {};
    this.qr = null;
  }
  static fromQr(qrInfo, opts = {}) {
    const j = new MobileJudge(`http://${qrInfo.domain}:${qrInfo.port}`, opts);
    j.qr = qrInfo;
    j.roomId = qrInfo.room_id;
    return j;
  }
  async connect(opts = {}) {
    await super.connect(opts);
    const s = this.socket;
    s.on('DK_INFO', (r) => { if (r?.data) Object.assign(this.info, r.data, { hinh_thuc_thi: 'Đối Kháng' }); });
    s.on('QUYEN_INFO', (r) => { if (r?.data) Object.assign(this.info, r.data, { hinh_thuc_thi: 'Thi Quyền' }); });
    s.on('INFO_REF', (r) => { if (r?.data) Object.assign(this.info, r.data); });
    s.on('GET_CONFIG', (r) => { if (r?.data) Object.assign(this.info, { ten_giai_dau: r.data.ten_giai_dau, mo_ta_giai_dau: r.data.mo_ta_giai_dau }); });
    s.on('RES_MSG', (r) => {
      if (r?.type === 'APPROVE_CONNECT' && r?.data) {
        Object.assign(this.info, { referrer: r.data.referrer });
        s.emit('GET_CONFIG', {}); // app mobile gửi GET_CONFIG sau khi được duyệt
      }
    });
    if (opts.checkActive !== false) await this.checkActive({ uuid_desktop: this.qr?.uuid_desktop });
    return this;
  }
  /** Lý do chặn chấm điểm như app mobile (utils/license.ts getScoreBlockReason) – null = được chấm */
  scoreBlockReason() {
    if (!this.connected) return 'Chưa kết nối máy chủ. Vui lòng quét mã QR để kết nối.';
    const l = this.license;
    if (!l) return 'Chưa nhận được bản quyền từ máy chủ. Vui lòng kết nối máy chủ (quét mã QR) hoặc làm mới kết nối.';
    const active = l.active === true || l.active === 'true' || l.active === 1;
    const expired = l.expired_date && new Date(l.expired_date).getTime() < Date.now();
    if (!active || expired) return 'License của máy chủ đã hết hạn hoặc bị thu hồi. Vui lòng liên hệ ban tổ chức.';
    if (l.seat_granted === false) {
      return l.max_phones
        ? `Máy chủ đã đủ ${l.max_phones} điện thoại giám định. Vui lòng liên hệ ban tổ chức.`
        : 'Máy chủ đã đủ số điện thoại giám định. Vui lòng liên hệ ban tổ chức.';
    }
    if (this.status !== 'APPROVED') return 'Bạn không có quyền gửi điểm';
    return null;
  }
  /** Bấm gửi điểm trên điện thoại: app mobile chỉ gửi khi không bị chặn */
  press(event, score) {
    const reason = this.scoreBlockReason();
    if (reason) return reason;
    this.score(event, score);
    return null;
  }
}

/** Tạo n điện thoại, kết nối + đăng ký vào phòng (chưa duyệt) */
export async function connectJudges(base, roomId, n, { prefix = 'GĐ', tag = runTag(), qr = null } = {}) {
  const list = [];
  for (let i = 1; i <= n; i++) {
    const opts = { deviceId: `ui-${tag}-${prefix}${i}`.replace(/\s/g, ''), deviceName: `${prefix} máy ${i}` };
    const j = qr ? MobileJudge.fromQr(qr, opts) : new MobileJudge(base, opts);
    if (!qr) j.roomId = roomId;
    await j.connect();
    const r = await j.register(roomId);
    if (r?.status !== 200) throw new Error(`Điện thoại ${i} REGISTER lỗi: ` + JSON.stringify(r));
    list.push(j);
  }
  return list;
}

// ───────────────────────── Đọc trạng thái bảng điểm ─────────────────────────

/** Bảng điểm Đối kháng: điểm, ô GĐ đang nháy, đồng hồ, lỗi, nhãn hiệp, băng thông báo, chế độ phím, âm thanh */
export async function dkState(page) {
  return page.evaluate(() => {
    const side = (label) => {
      const sec = document.querySelector(`section[aria-label="${label}"]`);
      if (!sec) return null;
      const score = sec.querySelector('.font-score')?.innerText.trim();
      const rows = [...sec.querySelectorAll('.flex.flex-col.gap-2 > div')];
      const flashing = [];
      rows.forEach((row, r) => [...row.querySelectorAll('span')].filter((s) => /GĐ\d/.test(s.innerText)).forEach((cell) => {
        if (cell.className.includes('bg-amber-200')) flashing.push({ row: r + 1, ref: Number(cell.innerText.replace(/\D/g, '')) });
      }));
      return { score: Number(score), flashing, name: sec.querySelector('.uppercase')?.innerText.trim(), winner: /✓/.test(sec.innerText) };
    };
    const center = document.querySelector('section[aria-label="Thời gian và lỗi"]');
    const time = center?.querySelector('.font-score')?.innerText.replace(/\s+/g, '') || null;
    const text = document.body.innerText;
    return {
      red: side('Giáp đỏ'), blue: side('Giáp xanh'), time,
      centerText: center?.innerText.replace(/\s+/g, ' ').trim() || '',
      bodyText: text.replace(/\s+/g, ' '),
    };
  });
}

/** Đọc các cặp lỗi ĐỎ|nhãn|XANH ở cột giữa → { 'Nhắc nhở': [r,b], ... } (nhãn theo textContent, không bị CSS viết hoa) */
export async function dkPenalties(page) {
  return page.evaluate(() => {
    const center = document.querySelector('section[aria-label="Thời gian và lỗi"]');
    const out = {};
    if (!center) return out;
    [...(center.lastElementChild?.children || [])].forEach((row) => {
      const sp = [...row.querySelectorAll(':scope > span')];
      if (sp.length === 3) out[sp[1].textContent.trim()] = [Number(sp[0].textContent), Number(sp[2].textContent)];
    });
    return out;
  });
}

/** Bảng Quyền/Võ nhạc: điểm từng GĐ (thẻ), tổng, trạng thái mở chấm, ô bị loại */
export async function perfState(page) {
  return page.evaluate(() => {
    const row = document.querySelector('section[aria-label="Điểm giám định"]');
    const cards = row ? [...row.children].map((c) => {
      const t = c.innerText.replace(/\s+/g, ' ').trim();
      const m = t.match(/GIÁM ĐỊNH (\d+)/);
      return { no: m ? Number(m[1]) : null, text: t };
    }) : [];
    const totalSec = document.querySelector('section[aria-label="Tổng điểm"]');
    const totalTxt = totalSec?.querySelector('.font-score')?.innerText.trim() ?? null;
    const status = document.querySelector('[role="status"]')?.innerText.trim() || '';
    const groups = document.querySelector('section[aria-label="Điểm theo nhóm"]');
    return {
      cards, total: totalTxt, status, open: /ĐANG MỞ CHẤM/.test(status),
      groupsText: groups?.innerText.replace(/\s+/g, ' ').trim() || '',
      bodyText: document.body.innerText.replace(/\s+/g, ' '),
    };
  });
}
