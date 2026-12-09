// GIAO DIỆN THẬT: kết nối giám định · bảng điểm Đối kháng / Quyền / Võ nhạc · màn hình phụ · điện thoại giám định.
// Mở app desktop thật (Electron, lib/electron-app.mjs) + điện thoại giả lập theo đúng hành vi app mobile
// (lib/scoreboard-ui.mjs MobileJudge: QR → check-active → REGISTER → duyệt → GET_CONFIG; DK_INFO/QUYEN_INFO/INFO_REF;
// chặn bấm điểm khi license/chỗ không hợp lệ như utils/license.ts).
// Thao tác desktop như người dùng: màn Kết nối, danh sách trận → "Vào trận", phím tắt trên bảng điểm, F1/F2/F10…
// Toàn bộ suite dùng MỘT phiên app (cổng 6789 dùng chung – helper xếp hàng), đóng app ở case cuối.
import { defineSuite } from '../lib/harness.mjs';
import { be, createKey } from '../lib/be.mjs';
import { sleep, waitFor } from '../lib/http.mjs';
import { sqlite } from '../lib/cloud-helpers.mjs';
import { JudgeSim } from '../lib/judge-sim.mjs';
import {
  openScoreboardApp, setConfig, go, btn, dialog, dialogText, dialogClick, toasts, waitToast,
  setupRoomViaUi, connectQrSrc, decodeQrImage, decodeQrText, connectDeviceRows, seatCards,
  MobileJudge, dkState, dkPenalties, perfState,
} from '../lib/scoreboard-ui.mjs';

// Cấu hình đồng hồ dài (chấm điểm thoải mái) – nền/màu tiêu đề riêng để kiểm DK-M-11
const BG = '#123456'; const BG_RGB = 'rgb(18, 52, 86)';
const TITLE = '#ff0000'; const TITLE_RGB = 'rgb(255, 0, 0)';
const BASE_CFG = {
  so_giam_dinh: '5', so_hiep: '3', so_hiep_phu: '1', thoi_gian_thi_dau: '60', thoi_gian_nghi: '5', thoi_gian_hiep_phu: '5', thoi_gian_y_te: '30',
  thoi_gian_tinh_diem: '1000', cau_hinh_doi_khang_diem_thap: 1, cau_hinh_tinh_diem_tuyet_doi: 1, khoang_diem_tuyet_toi: '10',
  bat_am_thanh: 1, keyboard_mode: 'default',
  hien_thi_thong_tin_nhac_nho: 1, hien_thi_thong_tin_canh_cao: 1, hien_thi_thong_tin_don_chan: 1, hien_thi_thong_tin_y_te: 1,
  hien_thi_button_ket_thuc: 1, hien_thi_button_tran_tiep_theo: 1, hien_thi_button_tran_truoc: 1,
  bg_doikhang_type: 'color', bg_doikhang_color: BG, header_title_color_doikhang: TITLE,
};
// Đồng hồ ngắn để chạy hết hiệp/nghỉ/hiệp phụ/y tế (DK-M-02, DK-M-05, DK-M-08)
const SHORT_CLOCK = { so_hiep: '3', so_hiep_phu: '1', thoi_gian_thi_dau: '5', thoi_gian_nghi: '3', thoi_gian_hiep_phu: '4', thoi_gian_y_te: '4' };
const WINDOW = 1000;

const tenths = (t) => { const m = /(\d+):(\d+)\.(\d)/.exec(t || ''); return m ? (Number(m[1]) * 60 + Number(m[2])) * 10 + Number(m[3]) : NaN; };

export default defineSuite({ id: 'ui-scoreboard', area: '30-connect', title: 'Giao diện thật: kết nối giám định, bảng điểm, màn hình phụ, điện thoại giám định' }, async (t) => {
  const S = t.state;
  S.cfg = { ...BASE_CFG };
  // maxPhones = 7: đủ 7 giám định Võ nhạc; điện thoại thứ 8 dùng cho case vượt giới hạn
  const opened = await openScoreboardApp({ name: 'ui-scoreboard', packageName: 'ENTERPRISE', maxPhones: 7, config: S.cfg });
  Object.assign(S, opened);
  const { app, page, data } = opened;
  page.setDefaultTimeout(10000);
  S.closed = false;
  const closeApp = async () => {
    if (S.closed) return;
    S.closed = true;
    for (const j of Object.values(S.J || {})) j?.close();
    for (const j of S.extra || []) j?.close();
    await app.close();
  };
  process.once('exit', () => { if (!S.closed) try { app.app.process()?.kill('SIGKILL'); } catch {} });

  // Đếm số lần phát âm thanh (chuông, điểm, thắng…) của giao diện
  await page.evaluate(() => {
    window.__plays = [];
    const orig = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function play(...a) { window.__plays.push(this.currentSrc || this.src || '?'); return orig.apply(this, a); };
  });
  const plays = () => page.evaluate(() => window.__plays.length);

  // ───────── điện thoại giám định: 7 máy cố định (mỗi ghế 1 máy) ─────────
  S.J = {};
  S.extra = [];
  const devId = (n) => `ui-${S.tag}-phone${n}`;
  const phone = (n, base = S.serverBase) => {
    const j = S.qr ? MobileJudge.fromQr(S.qr, { deviceId: devId(n), deviceName: `Điện thoại GĐ${n}` }) : new MobileJudge(base, { deviceId: devId(n), deviceName: `Điện thoại GĐ${n}` });
    if (base && base !== S.serverBase) j.base = base;
    return j;
  };
  /** Điện thoại n mở app (kết nối lại nếu cần) và bấm "Đăng ký" vào phòng hiện tại */
  const joinPhone = async (n) => {
    let j = S.J[n];
    if (!j || !j.connected) {
      j?.close();
      j = phone(n);
      j.roomId = S.room.room_id;
      await j.connect();
      S.J[n] = j;
    }
    const r = await j.register(S.room.room_id);
    if (r?.status !== 200) throw new Error(`Điện thoại ${n} đăng ký lỗi: ${JSON.stringify(r)?.slice(0, 160)}`);
    return j;
  };
  const waitStatus = (j, st, timeout = 6000) => waitFor(() => (Array.isArray(st) ? st.includes(j.status) : j.status === st), { timeout, label: `điện thoại ${j.deviceName} ${st} (đang ${j.status})` });

  // ───────── màn Kết nối ─────────
  const openConnect = async () => {
    if (!page.url().includes('/management/connect')) { await go(page, '#/'); await go(page, '#/management/connect'); }
    await page.getByRole('heading', { name: 'Vị trí giám định' }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
    await sleep(500);
  };
  /** Duyệt điện thoại đang chờ vào ghế cụ thể (chọn ghế ở hàng chờ duyệt → Duyệt) */
  const approveAt = async (j, seat) => {
    const sel = page.locator(`[id="seat-${j.id}"]`);
    await sel.waitFor({ timeout: 8000 });
    await sel.selectOption(String(seat));
    await sel.locator('xpath=..').getByRole('button', { name: 'Duyệt', exact: true }).click();
    await waitFor(() => j.status === 'APPROVED' && j.referrer === seat, { timeout: 6000, label: `GĐ${seat} được duyệt (đang ${j.status}/${j.referrer})` });
  };
  /** Đảm bảo điện thoại 1..n đang kết nối, đã duyệt đúng ghế i (qua màn Kết nối như người dùng) */
  const seatPhones = async (n) => {
    const need = [];
    for (let i = 1; i <= n; i++) {
      const j = S.J[i];
      if (!(j?.connected && j.status === 'APPROVED' && j.referrer === i)) need.push(i);
    }
    if (!need.length) return;
    for (const i of need) {
      const j = S.J[i];
      if (j?.connected && j.status === 'APPROVED') {
        // đã duyệt nhưng sai ghế → về chờ duyệt bằng cách đăng ký lại phiên mới
        j.close(); await sleep(200);
      }
      await joinPhone(i);
    }
    await openConnect();
    for (const i of need) await approveAt(S.J[i], i);
  };

  // ───────── bảng điểm ─────────
  const leaveBoard = async () => {
    for (let i = 0; i < 3 && /bang-diem/.test(page.url()); i++) {
      await page.keyboard.press('Escape');
      // còn điểm chưa lưu → nút "Bỏ điểm, thoát" (Figma Quyền/Võ nhạc bước 7)
      await dialogClick(page, /^(Xác nhận|Bỏ điểm, thoát)$/, 2500).catch(() => {});
      await sleep(400);
    }
    await waitFor(() => !/bang-diem/.test(page.url()), { timeout: 5000, label: 'thoát bảng điểm' });
    await sleep(400);
  };
  /** Danh sách trận/bài → dòng có chữ `marker` (tên VĐV) → "Vào trận" (→ xác nhận nếu có) */
  const enterMatch = async (kind, dkId, marker) => {
    await leaveBoard();
    await go(page, '#/');
    await go(page, kind === 'dk' ? `#/management/competition-data/${dkId}` : `#/management/competition-data-other/${dkId}`);
    const row = page.locator('tr', { hasText: marker });
    // Figma M5/M6: "Vào trận" (ĐK chờ) · "Vào lượt" (Quyền/Võ nhạc chờ) · "Vào lại" (đang đấu/đang thi)
    const enter = row.getByRole('button', { name: /^(Vào trận|Vào lượt|Vào lại)$/ });
    await enter.first().waitFor({ timeout: 10000 });
    await sleep(1000); // trang danh sách nạp lại cấu hình hệ thống (fetchConfigSystem) trước khi vào trận
    await enter.first().click();
    await sleep(400);
    const d = page.getByRole('dialog').getByRole('button', { name: 'Vào trận', exact: true });
    if (await d.count()) await d.click();
    const route = kind === 'dk' ? 'doi-khang' : kind === 'von' ? 'vo-nhac' : 'quyen';
    await waitFor(() => page.url().includes(`/bang-diem/${route}`), { timeout: 10000, label: 'mở bảng điểm ' + route });
    await page.locator(kind === 'dk' ? 'section[aria-label="Giáp đỏ"]' : 'section[aria-label="Tổng điểm"]').waitFor({ timeout: 10000 });
    await sleep(1200); // bảng điểm đăng ký phòng + gửi thông tin trận
  };
  /** Bảng Đối kháng trận 1 đang mở và 3 GĐ đã ngồi đúng ghế */
  const ensureDk = async () => {
    await seatPhones(3);
    if (!page.url().includes('/bang-diem/doi-khang')) await enterMatch('dk', data.dk.dkId, 'Đỏ Một');
  };
  const dk = () => dkState(page);
  const waitDk = (pred, label, timeout = 6000) => waitFor(async () => { const s = await dk(); return pred(s) ? s : null; }, { timeout, label });
  const historyText = async () => {
    await page.keyboard.press('F4');
    await page.getByText('Nhật ký thao tác').waitFor({ timeout: 5000 });
    const txt = await page.locator('body').innerText();
    await page.keyboard.press('F4');
    await sleep(300);
    return txt;
  };
  const resetMatch = async () => {
    await page.keyboard.press('g');
    await dialogClick(page, 'OK');
    await waitDk((s) => s.red.score === 0 && s.blue.score === 0, 'reset trận');
  };
  const press = async (j, ev, score) => {
    const reason = j.press(ev, score);
    if (reason) throw new Error(`Điện thoại ${j.deviceName} không bấm được: ${reason}`);
    await sleep(40);
  };
  const secondaryWin = () => app.windows().find((w) => w.url().includes('secondary-display'));
  const dkRunning = async () => { const a = tenths((await dk()).time); await sleep(700); const b = tenths((await dk()).time); return b < a; };

  // =========================================================================================
  // 30-connect: QR, phòng, duyệt / đổi ghế / từ chối / ngắt
  // =========================================================================================
  t.test({
    id: 'CON-M-01-A', area: '30-connect', kind: 'happy', priority: 'P0',
    title: 'Quét QR màn Kết nối (nội dung QR thật) → điện thoại giả lập kết nối, được duyệt vào ghế 1',
    steps: ['Desktop: Kết nối giám định → hộp "Thiết lập phòng" → Kích hoạt phòng', 'Đọc ảnh QR trên thẻ phòng (BarcodeDetector) và giải mã như app mobile',
      'Điện thoại giả lập dùng đúng domain/port/room_id trong QR: kết nối, check-active, bấm Đăng ký', 'Desktop: hàng "Chờ duyệt" chọn GĐ1 → Duyệt'],
    expected: 'QR giải mã được (room_id = mã phòng vừa kích hoạt, port 6789, có domain); điện thoại thấy "Đã duyệt", vị trí GĐ1, tên giải; thẻ GĐ1 trên desktop hiện đúng tên thiết bị. Phần quét bằng camera điện thoại thật vẫn làm tay (CON-M-01).',
  }, async (c) => {
    S.room = await setupRoomViaUi(page);
    const src = await connectQrSrc(page);
    c.check(src?.startsWith('data:image/png;base64,'), 'Thẻ phòng không có ảnh QR (máy chủ trả base64QR rỗng?): ' + String(src).slice(0, 60));
    const raw = await decodeQrImage(page, src);
    c.check(raw, 'Không đọc được nội dung ảnh QR');
    const qr = decodeQrText(raw);
    c.check(qr, 'App mobile không giải mã được nội dung QR (sai khoá mã hoá): ' + raw.slice(0, 40));
    c.eq(qr.room_id, S.room.room_id, 'room_id trong QR');
    c.eq(Number(qr.port), 6789, 'port trong QR');
    c.check(qr.domain, 'QR thiếu domain (IP máy chủ)');
    c.check(/^\d{14}$/.test(qr.expired_datetime || ''), 'QR thiếu hạn dùng expired_datetime: ' + qr.expired_datetime);
    S.qr = qr;
    S.serverBase = `http://${qr.domain}:${qr.port}`;
    c.note(`QR → ${S.serverBase} phòng ${qr.room_id}`);
    const j = phone(1);
    j.roomId = qr.room_id;
    await j.connect();
    S.J[1] = j;
    c.eq(j.license?.seat_granted, true, 'check-active: điện thoại được cấp chỗ ' + JSON.stringify(j.license));
    const r = await j.register(qr.room_id);
    c.eq(r?.status, 200, 'REGISTER');
    await openConnect();
    const pending = await page.locator('section[aria-labelledby="connect-pending-title"]').innerText();
    c.check(pending.includes(j.deviceName), 'Hàng chờ duyệt không có tên điện thoại: ' + pending.slice(0, 200));
    await approveAt(j, 1);
    await waitFor(() => j.info.ten_giai_dau, { timeout: 4000, label: 'tên giải trên điện thoại' }).catch(() => {});
    c.eq(j.info.referrer, 1, 'Vị trí hiển thị trên điện thoại');
    c.eq(j.info.ten_giai_dau, S.cfg.ten_giai_dau || 'Giải E2E 2026', 'Tên giải trên điện thoại (GET_CONFIG)');
    const cards = await seatCards(page);
    c.check(/GĐ1/.test(cards[0]) && cards[0].includes(j.deviceName) && /Đã duyệt/.test(cards[0]), 'Thẻ GĐ1: ' + cards[0]);
  });

  t.test({
    id: 'CON-M-02-A', area: '30-connect', kind: 'error', priority: 'P1',
    title: 'QR của phòng cũ / máy chủ không tới được → điện thoại nhận lỗi rõ, không treo',
    steps: ['Desktop: "Đổi mã phòng" → Tạo mã mới → Dùng mã phòng này (phòng cũ bị đóng)', 'Điện thoại dùng QR CŨ: kết nối + Đăng ký',
      'Điện thoại quét QR MỚI: Đăng ký lại', 'Điện thoại có QR trỏ máy chủ không tới được (khác mạng)'],
    expected: 'QR cũ: REGISTER 400 "Đăng ký không thành công. Vui lòng scanQR…"; QR mới: đăng ký được (chờ duyệt); máy chủ không tới được: báo lỗi kết nối trong vài giây (không treo). QR hết hạn 5 phút: QR có expired_datetime nhưng app mobile/máy chủ không kiểm tra → vẫn làm tay (CON-M-02).',
  }, async (c) => {
    c.check(S.qr, 'Cần QR từ CON-M-01-A');
    const oldQr = S.qr;
    // Đổi mã phòng như người dùng
    await openConnect();
    await btn(page, 'Đổi mã phòng').click();
    const roomInput = page.locator('#room-id');
    await roomInput.waitFor({ timeout: 8000 });
    await btn(page, 'Tạo mã mới').click();
    await waitFor(async () => (await roomInput.inputValue()) !== oldQr.room_id, { timeout: 4000, label: 'mã phòng mới' });
    const newRoom = await roomInput.inputValue();
    await btn(page, 'Dùng mã phòng này').click();
    await sleep(3200); // thông báo "thành công" của lần kích hoạt trước có thể còn hiện → chờ nối lại + đăng ký phòng
    S.room = { room_id: newRoom };
    await waitFor(() => S.J[1].status !== 'APPROVED', { timeout: 6000, label: 'điện thoại phòng cũ bị ngắt' }).catch(() => {});
    c.note('Điện thoại ở phòng cũ sau khi đổi phòng: ' + S.J[1].status);
    // Điện thoại dùng QR cũ
    S.J[1].close();
    const old = MobileJudge.fromQr(oldQr, { deviceId: devId(1), deviceName: 'Điện thoại GĐ1' });
    await old.connect();
    const r = await old.register(oldQr.room_id);
    c.eq(r?.status, 400, 'REGISTER bằng QR phòng cũ');
    c.check(/scanQR|quét/i.test(r?.message || ''), 'Thông báo cho điện thoại: ' + r?.message);
    old.close();
    // QR mới
    await sleep(800);
    const raw = await decodeQrImage(page, await connectQrSrc(page));
    const qr = decodeQrText(raw);
    c.eq(qr?.room_id, newRoom, 'QR mới mang mã phòng mới');
    S.qr = qr;
    const j = await joinPhone(1);
    c.eq(j.status, 'PENDING', 'Đăng ký bằng QR mới');
    // Khác mạng: máy chủ không tới được
    const t0 = Date.now();
    const far = new JudgeSim('http://127.0.0.1:1', { deviceId: devId(1) });
    let err = null;
    try { await far.connect(); } catch (e) { err = e; }
    far.close();
    c.check(err, 'Kết nối tới máy chủ không tới được mà không báo lỗi');
    c.check(Date.now() - t0 < 10000, `Báo lỗi quá chậm (${Date.now() - t0}ms)`);
    c.note(`QR hết hạn: ${qr.expired_datetime} (5 phút) – app mobile không kiểm tra hạn QR, REGISTER không mang hạn QR → phần này làm tay`);
  });

  t.test({
    id: 'CON-M-03', area: '30-connect', kind: 'happy', priority: 'P0',
    title: 'Màn Kết nối: Duyệt tất cả, đổi vị trí, từ chối, ngắt kết nối (5 điện thoại)',
    steps: ['5 điện thoại đăng ký vào phòng', 'Màn Kết nối: "Duyệt tất cả"', 'Thẻ GĐ2 → Đổi vị trí → GĐ4 → Lưu', 'Thẻ GĐ3 → Đổi vị trí → Phê duyệt "Từ chối" → Lưu',
      'Thẻ GĐ5 → Ngắt → Xác nhận ngắt'],
    expected: 'Điện thoại 1..5 được duyệt đúng ghế 1..5; điện thoại 2 nhận vị trí mới GĐ4; điện thoại 3 bị từ chối (mất quyền chấm); điện thoại 5 bị ngắt; bảng "Tất cả thiết bị" cập nhật ngay',
  }, async (c) => {
    for (let i = 2; i <= 5; i++) await joinPhone(i);
    await openConnect();
    const pend = await page.locator('section[aria-labelledby="connect-pending-title"]').innerText();
    c.check(/Chờ duyệt \(5\)/.test(pend), 'Hàng chờ duyệt: ' + pend.slice(0, 80));
    await btn(page, 'Duyệt tất cả').click();
    for (let i = 1; i <= 5; i++) await waitFor(() => S.J[i].status === 'APPROVED', { timeout: 6000, label: `điện thoại ${i} được duyệt` });
    c.eq(JSON.stringify([1, 2, 3, 4, 5].map((i) => S.J[i].referrer)), '[1,2,3,4,5]', 'Ghế sau Duyệt tất cả');
    const cardOf = (n) => page.locator('section[aria-labelledby="connect-seats-title"] > div > *').nth(n - 1);
    // Đổi vị trí GĐ2 → GĐ4
    await cardOf(2).getByRole('button', { name: 'Đổi ghế' }).click();
    await page.locator('#judge_permission').selectOption('4');
    await btn(page, 'Lưu thay đổi').click();
    await waitFor(() => S.J[2].referrer === 4, { timeout: 5000, label: 'điện thoại 2 sang GĐ4' });
    // Từ chối GĐ3
    await sleep(500);
    await cardOf(3).getByRole('button', { name: 'Đổi ghế' }).click();
    await page.getByRole('radio', { name: 'Từ chối' }).check({ force: true });
    await btn(page, 'Lưu thay đổi').click();
    await waitStatus(S.J[3], 'REJECTED');
    // Ngắt GĐ5
    await sleep(500);
    await cardOf(5).getByRole('button', { name: 'Ngắt' }).click();
    await btn(page, 'Xác nhận ngắt').click();
    await waitFor(() => !S.J[5].connected, { timeout: 6000, label: 'điện thoại 5 bị ngắt' });
    c.check(['KICKED', 'DISCONNECTED'].includes(S.J[5].status), 'Điện thoại 5: ' + S.J[5].status);
    await sleep(1500);
    const rows = await connectDeviceRows(page);
    const row = (n) => rows.find((r) => r.name === S.J[n].deviceName);
    c.eq(row(2)?.seat, 'GĐ4', 'Bảng thiết bị: vị trí điện thoại 2');
    c.eq(row(3)?.approval, 'Từ chối', 'Bảng thiết bị: điện thoại 3');
    c.check(!row(5) || /Mất kết nối|Ngắt|Từ chối/.test(`${row(5).conn} ${row(5).approval}`), 'Bảng thiết bị: điện thoại 5 vẫn như đang kết nối ' + JSON.stringify(row(5)));
    c.eq(row(1)?.seat, 'GĐ1', 'Bảng thiết bị: điện thoại 1');
  });

  t.test({
    id: 'CON-M-07', area: '30-connect', kind: 'error', priority: 'P1',
    title: '"Khởi động lại kết nối" khi đang có giám định: cảnh báo rõ, mọi giám định bị ngắt và phải đăng ký/duyệt lại',
    steps: ['Có ≥3 điện thoại đang kết nối', 'Màn Kết nối: "Khởi động lại kết nối"', 'Đọc hộp xác nhận → "Tạo lại"', '5 điện thoại mở lại app, Đăng ký → Duyệt tất cả'],
    expected: 'Hộp xác nhận nói rõ sẽ NGẮT tất cả điện thoại giám định và họ phải đăng ký/duyệt lại; sau khi tạo lại mọi điện thoại mất kết nối; đăng ký lại + Duyệt tất cả thì về đủ ghế 1..5',
  }, async (c) => {
    await openConnect();
    const before = [1, 2, 3, 4].filter((i) => S.J[i]?.connected).length;
    c.check(before >= 3, 'Cần ≥3 điện thoại đang kết nối, có ' + before);
    await btn(page, 'Khởi động lại kết nối').click();
    const msg = await dialogText(page);
    c.check(/ngắt/i.test(msg) && /giám định/i.test(msg) && /duyệt lại|đăng ký/i.test(msg), 'Cảnh báo chưa nói rõ hậu quả cho giám định: ' + msg);
    await dialogClick(page, 'Tạo lại');
    for (const i of [1, 2, 3, 4]) await waitFor(() => !S.J[i].connected, { timeout: 8000, label: `điện thoại ${i} bị ngắt khi tạo lại kết nối` });
    await sleep(1500);
    const rows = await connectDeviceRows(page);
    c.eq(rows.filter((r) => r.name?.startsWith('Điện thoại')).length, 0, 'Danh sách vẫn còn điện thoại cũ ' + JSON.stringify(rows));
    for (let i = 1; i <= 5; i++) { S.J[i]?.close(); S.J[i] = null; await joinPhone(i); }
    await openConnect();
    await btn(page, 'Duyệt tất cả').click();
    for (let i = 1; i <= 5; i++) await waitFor(() => S.J[i].status === 'APPROVED' && S.J[i].referrer === i, { timeout: 6000, label: `điện thoại ${i} về ghế ${i}` });
  });

  // =========================================================================================
  // 40-dk: Đối kháng
  // =========================================================================================
  t.test({
    id: 'DK-M-09', area: '40-dk', kind: 'error', priority: 'P1',
    title: 'Đổi cấu hình (5→3 giám định, tắt lấy điểm thấp) khi giám định đang kết nối → vào lại bảng điểm áp dụng ngay',
    steps: ['5 GĐ đã duyệt, cấu hình 5 GĐ, mở trận 1, Space', 'GĐ1+GĐ2 bấm Đỏ 1', 'Thoát; Cấu hình: 3 GĐ, tắt "lấy điểm thấp"; vào lại trận 1, Space',
      'GĐ1+GĐ2 bấm Đỏ 1', 'GĐ1 bấm Đỏ 1 + GĐ2 bấm Đỏ 2'],
    expected: '5 GĐ: 2 GĐ không đủ đa số → không điểm, lưới 5 cột; sau khi đổi: lưới 3 cột, 2/3 GĐ → Đỏ +1; 1+2 khi tắt điểm thấp → không điểm',
  }, async (c) => {
    await seatPhones(5);
    await enterMatch('dk', data.dk.dkId, 'Đỏ Một');
    let s = await dk();
    c.eq(s.bodyText.match(/GĐ5/g)?.length >= 2, true, 'Lưới GĐ phải có 5 cột khi cấu hình 5 GĐ');
    await page.keyboard.press('Space');
    await press(S.J[1], 'SCORE_RED', 1); await press(S.J[2], 'SCORE_RED', 1);
    await sleep(WINDOW + 800);
    c.eq((await dk()).red.score, 0, '5 GĐ: 2 GĐ bấm Đỏ 1 vẫn được điểm');
    await page.keyboard.press('Space');
    await leaveBoard();
    S.cfg = { ...S.cfg, so_giam_dinh: '3', cau_hinh_doi_khang_diem_thap: 0 };
    await setConfig(app, S.cfg);
    await enterMatch('dk', data.dk.dkId, 'Đỏ Một');
    s = await dk();
    c.check(!/GĐ4/.test(s.bodyText.split('THỜI GIAN')[0]), 'Lưới GĐ vẫn có cột GĐ4 sau khi đổi 3 GĐ');
    await page.keyboard.press('Space');
    await press(S.J[1], 'SCORE_RED', 1); await press(S.J[2], 'SCORE_RED', 1);
    await waitDk((x) => x.red.score === 1, 'Đỏ +1 với 2/3 GĐ (cấu hình mới chưa áp dụng?)', WINDOW + 3000);
    await sleep(600);
    await press(S.J[1], 'SCORE_RED', 1); await press(S.J[2], 'SCORE_RED', 2);
    await sleep(WINDOW + 900);
    c.eq((await dk()).red.score, 1, 'Tắt lấy điểm thấp: GĐ1 cho 1 + GĐ2 cho 2 vẫn được điểm');
    await page.keyboard.press('Space');
    S.cfg = { ...S.cfg, cau_hinh_doi_khang_diem_thap: 1 };
    await setConfig(app, S.cfg);
    await leaveBoard();
    await enterMatch('dk', data.dk.dkId, 'Đỏ Một');
  });

  t.test({
    id: 'DK-M-01', area: '40-dk', kind: 'happy', priority: 'P0',
    title: 'Chấm Đối kháng bằng giám định: ô GĐ nháy đúng hàng điểm + cộng điểm + âm thanh',
    steps: ['3 GĐ đã duyệt ghế 1..3; bảng Đối kháng trận 1; Space bắt đầu', 'GĐ1, GĐ2 bấm Đỏ 1', 'Cả 3 GĐ bấm Xanh 2', 'Chỉ GĐ1 bấm Đỏ 3'],
    expected: 'Ô GĐ1, GĐ2 ở hàng "1 điểm" phía Đỏ sáng, Đỏ +1 kèm âm thanh; Xanh +2; lần cuối ô GĐ1 hàng "3 điểm" sáng nhưng không cộng',
  }, async (c) => {
    await ensureDk();
    let s = await dk();
    c.eq(s.red.score, 0, 'Điểm đầu trận');
    await page.keyboard.press('Space');
    await sleep(300);
    const p0 = await plays();
    await press(S.J[1], 'SCORE_RED', 1); await press(S.J[2], 'SCORE_RED', 1);
    s = await waitDk((x) => x.red.flashing.length >= 2, 'ô GĐ nháy phía Đỏ', 2000);
    c.eq(JSON.stringify(s.red.flashing), JSON.stringify([{ row: 1, ref: 1 }, { row: 1, ref: 2 }]), 'Ô nháy phía Đỏ');
    s = await waitDk((x) => x.red.score === 1, 'Đỏ +1', WINDOW + 3000);
    c.check((await plays()) > p0, 'Không phát âm thanh khi cộng điểm');
    for (const i of [1, 2, 3]) await press(S.J[i], 'SCORE_BLUE', 2);
    s = await waitDk((x) => x.blue.flashing.length === 3, 'ô GĐ nháy phía Xanh', 2000);
    c.check(s.blue.flashing.every((f) => f.row === 2), 'Hàng nháy phía Xanh: ' + JSON.stringify(s.blue.flashing));
    await waitDk((x) => x.blue.score === 2, 'Xanh +2', WINDOW + 3000);
    await sleep(500);
    await press(S.J[1], 'SCORE_RED', 3);
    s = await waitDk((x) => x.red.flashing.length === 1, 'ô GĐ1 hàng 3 điểm nháy', 2000);
    c.eq(JSON.stringify(s.red.flashing), JSON.stringify([{ row: 3, ref: 1 }]), 'Ô nháy khi 1 GĐ bấm Đỏ 3');
    await sleep(WINDOW + 800);
    s = await dk();
    c.eq(s.red.score, 1, '1 GĐ bấm Đỏ 3 mà vẫn cộng');
    c.eq(s.blue.score, 2, 'Điểm Xanh');
    await page.keyboard.press('Space');
  });

  t.test({
    id: 'DEP-06-A', area: '95-deploy', kind: 'happy', priority: 'P1',
    title: 'Điện thoại kết nối bằng QR (không nhập key) dùng chung license máy chủ và chấm điểm được',
    steps: ['Điện thoại 1 (vào phòng bằng QR, không có key riêng) check-active', 'Xem trạng thái bản quyền như màn Bản quyền app mobile', 'Điểm GĐ1 ở DK-M-01 đã được tính'],
    expected: 'check-active: license_key = key của desktop, gói ENTERPRISE, active, được cấp chỗ; điện thoại không bị chặn chấm điểm. Cài bản mobile mới thật vẫn làm tay (DEP-06).',
  }, async (c) => {
    const j = S.J[1];
    c.check(j?.qr, 'Điện thoại 1 phải vào phòng bằng QR');
    await j.checkActive({ uuid_desktop: j.qr.uuid_desktop });
    c.eq(j.license?.license_key, S.key.licenseKey, 'Key hiển thị trên điện thoại');
    c.eq(j.license?.license_name, 'ENTERPRISE', 'Gói');
    c.eq(j.license?.active, true, 'active');
    c.eq(j.license?.seat_granted, true, 'seat_granted');
    c.eq(j.scoreBlockReason(), null, 'Điện thoại bị chặn chấm điểm');
  });

  t.test({
    id: 'CON-M-09', area: '30-connect', kind: 'happy', priority: 'P1',
    title: 'Điện thoại nhận thông tin trận / vị trí (Đối kháng: VĐV, hiệp; Quyền: bài, đơn vị)',
    steps: ['Bảng Đối kháng mở trận 1', 'Xem dữ liệu điện thoại GĐ1..3 nhận (DK_INFO, INFO_REF)', '(Quyền: kiểm ở QY-M-01)'],
    expected: 'Mỗi điện thoại có tên giải, "Trận 1", VĐV Đỏ "Đỏ Một"/Xanh "Xanh Một", hiệp "Hiệp 1", hình thức "Đối Kháng" và đúng vị trí GĐ của mình',
  }, async (c) => {
    for (const i of [1, 2, 3]) {
      const inf = S.J[i].info;
      c.eq(inf.referrer, i, `Vị trí trên điện thoại ${i}`);
      c.eq(inf.hinh_thuc_thi, 'Đối Kháng', `Hình thức thi trên điện thoại ${i}`);
      c.eq(inf.red?.name, 'Đỏ Một', `VĐV Đỏ trên điện thoại ${i}`);
      c.eq(inf.blue?.name, 'Xanh Một', `VĐV Xanh trên điện thoại ${i}`);
      c.check(/Trận\s*1/.test(String(inf.match_no)), `Trận trên điện thoại ${i}: ${inf.match_no}`);
      c.eq(inf.round, 'Hiệp 1', `Hiệp trên điện thoại ${i}`);
      c.check(inf.ten_giai_dau, `Tên giải trên điện thoại ${i}`);
    }
    S.quyenInfoPending = true; // phần Quyền kiểm tiếp trong QY-M-01
  });

  t.test({
    id: 'CON-M-06', area: '30-connect', kind: 'error', priority: 'P0',
    title: 'Mất wifi giữa trận rồi có lại: bảng điểm báo mất kết nối, duyệt lại bằng F1, chấm tiếp',
    steps: ['Trận Đối kháng đang chạy, 3 GĐ', 'Điện thoại GĐ2 mất mạng đột ngột; trong lúc mất mạng bấm Đỏ 1', 'Điện thoại GĐ2 tự kết nối lại + Đăng ký (chờ duyệt), bấm Đỏ 1 khi chưa duyệt',
      'Bảng điểm: F1 → hàng điện thoại GĐ2 → chọn vị trí 2', 'GĐ1 + GĐ2 bấm Đỏ 1'],
    expected: 'Dải giám định hiện "GĐ2 · mất kết nối"; điểm lúc mất mạng/chưa duyệt không được tính; sau khi xếp lại GĐ2 thì 2 GĐ bấm được +1',
  }, async (c) => {
    await ensureDk();
    await page.keyboard.press('Space');
    const start = (await dk()).red.score;
    const j2 = S.J[2];
    j2.drop();
    await waitFor(() => !j2.connected, { timeout: 4000, label: 'điện thoại 2 mất mạng' });
    await waitFor(async () => /GĐ2 · mất kết nối/.test((await dk()).bodyText), { timeout: 5000, label: 'bảng điểm báo GĐ2 mất kết nối' });
    c.check(j2.press('SCORE_RED', 1), 'Điện thoại mất mạng vẫn cho bấm điểm');
    await press(S.J[1], 'SCORE_RED', 1);
    await sleep(WINDOW + 700);
    c.eq((await dk()).red.score, start, 'Điểm khi GĐ2 mất mạng (chỉ 1 GĐ) vẫn được cộng');
    // Kết nối lại: đăng ký → chờ duyệt
    await j2.reconnect(S.room.room_id, { checkActive: true });
    c.eq(j2.status, 'PENDING', 'Sau khi có mạng lại điện thoại chờ duyệt');
    j2.score('SCORE_RED', 1); await press(S.J[1], 'SCORE_RED', 1);
    await sleep(WINDOW + 700);
    c.eq((await dk()).red.score, start, 'Điểm của GĐ2 khi chưa được duyệt lại vẫn được tính');
    // F1 → xếp lại GĐ2
    await page.keyboard.press('F1');
    const modal = page.locator('[aria-labelledby="conn-manager-title"]');
    await modal.waitFor({ timeout: 5000 });
    await sleep(800);
    const rowJ2 = modal.locator('tr', { hasText: j2.deviceName });
    await rowJ2.getByRole('button', { name: '2', exact: true }).click();
    await waitFor(() => j2.status === 'APPROVED' && j2.referrer === 2, { timeout: 5000, label: 'GĐ2 được duyệt lại ghế 2' });
    await page.keyboard.press('F1');
    await sleep(500);
    c.check((await dkRunning()) === false, 'Đồng hồ phải tạm dừng khi mở F1');
    await page.keyboard.press('Space');
    await sleep(300);
    await press(S.J[1], 'SCORE_RED', 1); await press(j2, 'SCORE_RED', 1);
    await waitDk((x) => x.red.score === start + 1, 'Đỏ +1 sau khi GĐ2 được duyệt lại', WINDOW + 3000);
    await page.keyboard.press('Space');
  });

  t.test({
    id: 'DK-M-03', area: '40-dk', kind: 'happy', priority: 'P0',
    title: 'Phím tắt Đối kháng (chế độ default): điểm, nhắc nhở, cảnh cáo, thắng, hoàn tác, đồng hồ',
    steps: ['G (xác nhận) đặt lại trận', 'Q/W/E rồi A/S/D (Đỏ); P/O/I rồi L/K/J (Xanh)', 'R/F, Z/X (Đỏ), U/H, M/N (Xanh), F/H thêm lần nữa khi đã 0', 'D liên tục 40 lần',
      'Ctrl+Z', 'T (thắng Đỏ) → Quay lại; Y (thắng Xanh) → Quay lại', 'Space bắt đầu / Space tạm dừng'],
    expected: 'Mỗi phím tác động đúng bên/mức; điểm không dưới -99; nhắc nhở/cảnh cáo không âm; Ctrl+Z hoàn tác thao tác cuối; T/Y công bố đúng bên; Space chạy/dừng đồng hồ',
  }, async (c) => {
    await resetMatch();
    const kp = async (keys) => { for (const k of keys) { await page.keyboard.press(k); await sleep(60); } await sleep(250); };
    await kp(['q', 'w', 'e']); c.eq((await dk()).red.score, 6, 'Q+W+E');
    await kp(['a', 's', 'd']); c.eq((await dk()).red.score, 0, 'A+S+D');
    await kp(['p', 'o', 'i']); c.eq((await dk()).blue.score, 6, 'P+O+I');
    await kp(['l', 'k', 'j']); c.eq((await dk()).blue.score, 0, 'L+K+J');
    await kp(['r', 'z', 'u', 'm', 'm']);
    let pen = await dkPenalties(page);
    c.eq(JSON.stringify(pen['Nhắc nhở']), '[1,1]', 'Nhắc nhở sau R, U ' + JSON.stringify(pen));
    c.eq(JSON.stringify(pen['Cảnh cáo']), '[1,2]', 'Cảnh cáo sau Z, M, M');
    await kp(['f', 'f', 'x', 'x', 'h', 'h', 'n']);
    pen = await dkPenalties(page);
    c.eq(JSON.stringify(pen['Nhắc nhở']), '[0,0]', 'Nhắc nhở không được âm');
    c.eq(JSON.stringify(pen['Cảnh cáo']), '[0,1]', 'Cảnh cáo không được âm');
    await kp(['p']);
    c.eq((await dk()).blue.score, 1, 'Xanh +1');
    await kp(['Control+z']);
    c.eq((await dk()).blue.score, 0, 'Ctrl+Z hoàn tác Xanh +1');
    await kp(['t']);
    let txt = await dialogText(page);
    c.check(/Vận Động Viên Thắng/i.test(txt) && /ĐỎ MỘT|Đỏ Một/i.test(txt), 'T: công bố Đỏ thắng ' + txt.slice(0, 160));
    await dialog(page).getByRole('button', { name: /Quay lại/ }).click();
    await sleep(300);
    await kp(['y']);
    txt = await dialogText(page);
    c.check(/Xanh Một|XANH MỘT/i.test(txt), 'Y: công bố Xanh thắng ' + txt.slice(0, 160));
    await dialog(page).getByRole('button', { name: /Quay lại/ }).click();
    await sleep(300);
    await page.keyboard.press('Space');
    await sleep(200);
    c.check(await dkRunning(), 'Space không chạy đồng hồ');
    await page.keyboard.press('Space');
    await sleep(200);
    c.check(!(await dkRunning()), 'Space không tạm dừng đồng hồ');
    // Điểm không xuống dưới -99 (cách biệt lớn → hệ thống công bố thắng tuyệt đối, đặt lại trận sau đó)
    for (let i = 0; i < 40; i++) await page.keyboard.press('d');
    await sleep(400);
    c.eq((await dk()).red.score, -99, 'Điểm Đỏ thấp nhất');
    await resetMatch();
  });

  t.test({
    id: 'DK-M-04', area: '40-dk', kind: 'happy', priority: 'P1',
    title: 'Phím tắt chế độ vovinam/pencak/vohiendai + phím hệ thống; phím bị bỏ qua khi mở hộp thoại/ô nhập',
    steps: ['F8 lần lượt: Vovinam → Pencak → Vohiendai → Mặc định', 'Vovinam: Q, W, Ctrl+Q, Ctrl+W, A, S, D, X, Ctrl+X; I, O, J, K, L, M; F/H (thắng) → Quay lại; Ctrl+F/Ctrl+H',
      'F1/F3/F4/F6 mở hộp thoại; bấm Q khi đang mở; gõ "q" trong ô tìm kiếm F6', 'F5 ẩn/hiện điều khiển, F9 âm thanh, F11 toàn màn hình, G reset, Esc thoát (Hủy)'],
    expected: 'Tên chế độ hiện khi đổi; phím đúng chức năng từng chế độ; phím thường bị bỏ qua khi đang mở hộp thoại hoặc gõ trong ô nhập; Ctrl+F/Ctrl+H (giảm thắng) không có tác dụng (ghi nhận)',
  }, async (c) => {
    if ((await dk()).red.score !== 0 || (await dk()).blue.score !== 0) await resetMatch();
    const mode = async () => /Bàn phím:\s*([^(]+?)\s*\(/.exec((await dk()).bodyText)?.[1];
    c.eq(await mode(), 'Mặc định', 'Chế độ ban đầu');
    await page.keyboard.press('F8'); await sleep(300);
    c.eq(await mode(), 'Vovinam', 'F8 lần 1');
    c.check(/Vovinam/.test(await page.locator('body').innerText()), 'Không hiện tên chế độ khi đổi');
    const kp = async (keys) => { for (const k of keys) { await page.keyboard.press(k); await sleep(60); } await sleep(250); };
    await kp(['q', 'w']); c.eq((await dk()).red.score, 3, 'Vovinam Q+W');
    await kp(['Control+q', 'Control+w']); c.eq((await dk()).red.score, 0, 'Vovinam Ctrl+Q, Ctrl+W');
    await kp(['i', 'o']); c.eq((await dk()).blue.score, 3, 'Vovinam I+O');
    await kp(['a', 's', 'd', 'j', 'k', 'l', 'l']);
    const pen = await dkPenalties(page);
    c.eq(JSON.stringify(pen['Nhắc nhở']), '[1,1]', 'Vovinam A/J nhắc nhở ' + JSON.stringify(pen));
    c.eq(JSON.stringify(pen['Cảnh cáo']), '[1,1]', 'Vovinam S/K cảnh cáo');
    c.eq(JSON.stringify(pen['Đòn chân']), '[1,2]', 'Vovinam D/L đòn chân');
    await kp(['x']);
    c.check(/THỜI GIAN Y TẾ/.test((await dk()).bodyText), 'Vovinam X: y tế Đỏ');
    await kp(['x']);
    c.check(!/THỜI GIAN Y TẾ/.test((await dk()).bodyText), 'Vovinam X lần 2: kết thúc y tế');
    await kp(['m']);
    c.check(/THỜI GIAN Y TẾ/.test((await dk()).bodyText), 'Vovinam M: y tế Xanh');
    await kp(['m']);
    await kp(['f']);
    c.check(/Đỏ Một/i.test(await dialogText(page)), 'Vovinam F: thắng Đỏ');
    await dialog(page).getByRole('button', { name: /Quay lại/ }).click(); await sleep(300);
    const before = await dk();
    await kp(['Control+f', 'Control+h']);
    const after = await dk();
    c.note(`Ctrl+F/Ctrl+H (giảm thắng) không có tác dụng: winner Đỏ ${before.red.winner}→${after.red.winner}, Xanh ${before.blue.winner}→${after.blue.winner}`);
    await page.keyboard.press('F8'); await sleep(300); c.eq(await mode(), 'Pencak', 'F8 lần 2');
    await kp(['e']); c.eq((await dk()).red.score, 3, 'Pencak E (+3)');
    await page.keyboard.press('F8'); await sleep(300); c.eq(await mode(), 'Vohiendai', 'F8 lần 3');
    await kp(['d']); c.eq((await dk()).red.score, 0, 'Vohiendai D (-3)');
    await page.keyboard.press('F8'); await sleep(300); c.eq(await mode(), 'Mặc định', 'F8 lần 4 về Mặc định');
    // Phím thường khi đang mở hộp thoại / gõ ô nhập
    const red0 = (await dk()).red.score;
    await page.keyboard.press('F4'); await page.getByText('Nhật ký thao tác').waitFor({ timeout: 4000 });
    await kp(['q']); c.eq((await dk()).red.score, red0, 'Q khi mở Lịch sử (F4) vẫn cộng điểm');
    await page.keyboard.press('F4'); await sleep(300);
    await page.keyboard.press('F1'); await page.locator('[aria-labelledby="conn-manager-title"]').waitFor({ timeout: 4000 });
    await kp(['q']); c.eq((await dk()).red.score, red0, 'Q khi mở Kết nối giám định (F1) vẫn cộng điểm');
    await page.keyboard.press('F1'); await sleep(300);
    await page.keyboard.press('F3'); await sleep(600);
    c.check((await page.getByRole('dialog').count()) > 0 || /Cấu hình/.test(await page.locator('body').innerText()), 'F3 không mở cấu hình');
    await kp(['q']); c.eq((await dk()).red.score, red0, 'Q khi mở Cấu hình (F3) vẫn cộng điểm');
    await page.keyboard.press('F3'); await sleep(300);
    await page.keyboard.press('F6');
    const search = page.locator('#match-list-search');
    await search.waitFor({ timeout: 4000 });
    await kp(['q']); c.eq((await dk()).red.score, red0, 'Q khi mở Danh sách trận (F6) vẫn cộng điểm');
    await search.click(); await page.keyboard.type('q'); await sleep(300);
    c.eq((await dk()).red.score, red0, 'Gõ "q" trong ô tìm kiếm vẫn cộng điểm');
    await page.locator('[aria-labelledby="match-list-title"]').getByRole('button', { name: 'Đóng' }).first().click();
    await sleep(300);
    // F5, F9, F11
    await page.keyboard.press('F5'); await sleep(300);
    c.check(!(await page.getByRole('button', { name: /Hoàn tác/ }).count()), 'F5 không ẩn thanh điều khiển');
    await page.keyboard.press('F5'); await sleep(300);
    c.check((await page.getByRole('button', { name: /Hoàn tác/ }).count()) > 0, 'F5 lần 2 không hiện lại thanh điều khiển');
    await page.keyboard.press('F9'); await sleep(300);
    c.check(/Âm thanh:\s*Tắt/.test((await dk()).bodyText), 'F9 không tắt âm thanh');
    await page.keyboard.press('F9'); await sleep(300);
    c.check(/Âm thanh:\s*Bật/.test((await dk()).bodyText), 'F9 lần 2 không bật lại âm thanh');
    await page.keyboard.press('F11'); await sleep(800);
    c.check(await page.evaluate(() => !!document.fullscreenElement), 'F11 không vào toàn màn hình');
    await page.keyboard.press('F11'); await sleep(800);
    c.check(await page.evaluate(() => !document.fullscreenElement), 'F11 lần 2 không thoát toàn màn hình');
    // G reset, Esc
    await kp(['q']);
    await page.keyboard.press('g');
    c.check(/bắt đầu lại trận đấu/i.test(await dialogText(page)), 'G không hỏi xác nhận reset');
    await dialogClick(page, 'OK');
    await waitDk((x) => x.red.score === 0 && x.blue.score === 0, 'G đặt lại điểm');
    await page.keyboard.press('Escape');
    c.check(/muốn thoát/i.test(await dialogText(page)), 'Esc không hỏi xác nhận thoát');
    await dialogClick(page, 'Hủy');
    c.check(page.url().includes('/bang-diem/doi-khang'), 'Hủy thoát nhưng vẫn rời bảng điểm');
  });

  t.test({
    id: 'DK-M-04-CFG', area: '40-dk', kind: 'happy', priority: 'P2',
    title: 'Cấu hình trận (F3): thời gian nhập phút:giây, chỉ áp dụng khi Lưu (Figma B2)',
    steps: ['F3 → tab Thông tin & thời gian', 'Đổi thời gian thi đấu thành 2:30 → Hủy → F3 lại', 'Nhập 1:75'],
    expected: 'Ô hiện dạng m:ss; Hủy không áp dụng (mở lại vẫn giá trị cũ); 1:75 báo lỗi và khoá nút Lưu',
  }, async (c) => {
    await page.keyboard.press('F3');
    const f = page.locator('#dk-cfg-thoi_gian_thi_dau');
    await f.waitFor({ timeout: 4000 });
    const v0 = await f.inputValue();
    c.check(/^\d+:\d\d$/.test(v0), 'Ô thời gian thi đấu không ở dạng phút:giây: ' + v0);
    await f.fill('2:30');
    await page.getByRole('dialog').getByRole('button', { name: /^(Hủy|Huỷ)$/ }).last().click();
    await sleep(300);
    await page.keyboard.press('F3');
    await f.waitFor({ timeout: 4000 });
    c.eq(await f.inputValue(), v0, 'Hủy nhưng thời gian vẫn bị áp dụng');
    await f.fill('1:75');
    c.eq(await f.getAttribute('aria-invalid'), 'true', '1:75 không báo lỗi');
    c.check(await page.getByRole('button', { name: /Lưu thay đổi/ }).isDisabled(), 'Nút Lưu không bị khoá khi giá trị sai');
    await page.getByRole('dialog').getByRole('button', { name: /^(Hủy|Huỷ)$/ }).last().click();
    await sleep(300);
  });

  t.test({
    id: 'DK-M-04-HIS', area: '40-dk', kind: 'happy', priority: 'P1',
    title: 'Lịch sử thao tác (F4): hoàn tác / làm lại trong hộp, Esc chỉ đóng hộp (Figma B1/B1b)',
    steps: ['Space chạy đồng hồ, P (Xanh +1), Q (Đỏ +1)', 'F4', 'Ctrl+Z hai lần, Ctrl+Y một lần', 'Esc'],
    expected: 'F4 tự dừng đồng hồ, có dòng "Bắt đầu hiệp"; Ctrl+Z hoàn tác mới nhất trước (Đỏ rồi Xanh), dòng hiện "Đã hoàn tác" + "Làm lại"; Ctrl+Y làm lại Xanh; Esc đóng hộp, không hỏi thoát',
  }, async (c) => {
    if ((await dk()).red.score !== 0 || (await dk()).blue.score !== 0) await resetMatch();
    const kp = async (keys) => { for (const k of keys) { await page.keyboard.press(k); await sleep(80); } await sleep(300); };
    await kp(['Space']);
    await kp(['p', 'q']);
    let s = await dk();
    c.check(s.red.score === 1 && s.blue.score === 1, `Điểm trước F4 phải 1–1: ${s.red.score}–${s.blue.score}`);
    await page.keyboard.press('F4');
    await page.getByText('Nhật ký thao tác').waitFor({ timeout: 5000 });
    await sleep(300);
    c.check(!(await dkRunning()), 'Mở F4 nhưng đồng hồ không tự dừng');
    let body = await page.locator('body').innerText();
    c.check(/Bắt đầu hiệp/.test(body), 'Nhật ký thiếu dòng "Bắt đầu hiệp"');
    c.check((await page.getByRole('dialog').getByRole('button', { name: /Hoàn tác/ }).count()) > 0, 'Không có nút Hoàn tác trong hộp F4');
    await kp(['Control+z']);
    s = await dk();
    c.check(s.red.score === 0 && s.blue.score === 1, `Ctrl+Z lần 1 phải hoàn tác Đỏ: ${s.red.score}–${s.blue.score}`);
    body = await page.locator('body').innerText();
    c.check(/Đã hoàn tác/.test(body) && /Làm lại/.test(body), 'Dòng đã hoàn tác thiếu "Đã hoàn tác"/"Làm lại"');
    await kp(['Control+z']);
    s = await dk();
    c.check(s.red.score === 0 && s.blue.score === 0, `Ctrl+Z lần 2 phải hoàn tác Xanh: ${s.red.score}–${s.blue.score}`);
    await kp(['Control+y']);
    s = await dk();
    c.check(s.red.score === 0 && s.blue.score === 1, `Ctrl+Y phải làm lại Xanh: ${s.red.score}–${s.blue.score}`);
    await page.keyboard.press('Escape');
    await sleep(400);
    c.check(!(await page.getByText('Nhật ký thao tác').count()), 'Esc không đóng hộp Lịch sử');
    c.check(!/muốn thoát/i.test(await page.locator('body').innerText()), 'Esc trong F4 lại hỏi thoát bảng điểm');
    await resetMatch();
  });

  t.test({
    id: 'DK-M-10', area: '40-dk', kind: 'happy', priority: 'P1',
    title: 'Màn hình phụ Đối kháng (cửa sổ thứ 2): mở F2, cập nhật tức thì, đóng bằng chuột rồi F2 mở lại ngay',
    steps: ['F2 mở cửa sổ màn hình phụ', 'Bấm Q (Đỏ +1), R (nhắc nhở); 2 GĐ bấm Xanh 1 khi đồng hồ chạy; C (y tế) rồi C', 'T thắng Đỏ → Quay lại',
      'Đóng cửa sổ phụ (như bấm nút đóng)', 'Bấm F2 một lần'],
    expected: 'Cửa sổ phụ hiện cùng VĐV/điểm; điểm, nhắc nhở, ô GĐ nháy, y tế, đồng hồ, người thắng cập nhật ngay; sau khi đóng bằng chuột chỉ cần F2 một lần để mở lại. Màn hình/máy chiếu thật vẫn làm tay',
  }, async (c) => {
    c.check(!secondaryWin(), 'Đã có sẵn cửa sổ phụ');
    await page.keyboard.press('F2');
    const sec = await waitFor(() => secondaryWin(), { timeout: 8000, label: 'cửa sổ màn hình phụ' });
    await sec.waitForLoadState('domcontentloaded');
    await sec.locator('section[aria-label="Giáp đỏ"]').waitFor({ timeout: 8000 });
    const s2 = () => dkState(sec);
    let a = await s2();
    c.eq(a.red.name, 'ĐỎ MỘT', 'Tên VĐV Đỏ trên màn phụ');
    // F11 trên màn phụ: toàn màn hình / thoát
    const secFull = () => app.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
      .filter((w) => w.webContents.getURL().includes('secondary-display'))
      .map((w) => w.isFullScreen() || w.isSimpleFullScreen())[0]);
    // Phím F11 của cửa sổ phụ do tiến trình chính bắt (before-input-event) → gửi phím qua Electron như bàn phím thật
    const secKey = (keyCode) => app.app.evaluate(({ BrowserWindow }, k) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('secondary-display'));
      w.webContents.sendInputEvent({ type: 'keyDown', keyCode: k });
      w.webContents.sendInputEvent({ type: 'keyUp', keyCode: k });
    }, keyCode);
    await secKey('F11');
    const fsOn = await waitFor(() => secFull(), { timeout: 5000, label: 'màn phụ toàn màn hình' }).catch(() => false);
    c.check(fsOn, 'F11 trên màn phụ không vào toàn màn hình');
    await sleep(1200);
    await secKey('F11');
    await waitFor(async () => !(await secFull()), { timeout: 5000, label: 'màn phụ thoát toàn màn hình' }).catch(() => c.note('Màn phụ chưa thoát toàn màn hình sau F11 lần 2'));
    await page.bringToFront();
    await page.keyboard.press('q'); await page.keyboard.press('r');
    await waitFor(async () => (await s2()).red.score === 1, { timeout: 3000, label: 'màn phụ Đỏ 1' });
    c.eq(JSON.stringify((await dkPenalties(sec))['Nhắc nhở']), '[1,0]', 'Nhắc nhở trên màn phụ');
    await page.keyboard.press('Space'); await sleep(300);
    const t1 = tenths((await s2()).time);
    await press(S.J[1], 'SCORE_BLUE', 1); await press(S.J[2], 'SCORE_BLUE', 1);
    a = await waitFor(async () => { const x = await s2(); return x.blue.flashing.length === 2 ? x : null; }, { timeout: 2500, label: 'màn phụ: ô GĐ nháy' });
    await waitFor(async () => (await s2()).blue.score === 1, { timeout: WINDOW + 3000, label: 'màn phụ Xanh +1' });
    c.check(tenths((await s2()).time) < t1, 'Đồng hồ màn phụ không chạy');
    await page.keyboard.press('c');
    await waitFor(async () => /THỜI GIAN Y TẾ/.test((await s2()).bodyText), { timeout: 3000, label: 'màn phụ hiện y tế' });
    await page.keyboard.press('c');
    await waitFor(async () => !/THỜI GIAN Y TẾ/.test((await s2()).bodyText), { timeout: 3000, label: 'màn phụ hết y tế' });
    await page.keyboard.press('t');
    await waitFor(async () => (await s2()).red.winner, { timeout: 3000, label: 'màn phụ hiện Đỏ thắng' });
    await dialog(page).getByRole('button', { name: /Quay lại/ }).click();
    await waitFor(async () => !(await s2()).red.winner, { timeout: 3000, label: 'màn phụ bỏ hiển thị thắng' });
    // Đóng bằng chuột (đóng cửa sổ) → F2 một lần mở lại
    await sec.close();
    await waitFor(() => !secondaryWin(), { timeout: 5000, label: 'cửa sổ phụ đã đóng' });
    await sleep(500);
    await page.bringToFront();
    await page.keyboard.press('F2');
    const again = await waitFor(() => secondaryWin(), { timeout: 5000, label: 'F2 một lần mở lại màn hình phụ (phải bấm 2 lần?)' }).catch(() => null);
    c.check(again, 'Sau khi đóng màn hình phụ bằng chuột, bấm F2 một lần không mở lại');
    S.secDk = again;
  });

  t.test({
    id: 'DK-M-11', area: '40-dk', kind: 'happy', priority: 'P2',
    title: 'Nền, màu tiêu đề bảng điểm (màn chính + màn phụ) và F9 tắt/bật âm thanh khi chấm',
    steps: ['Cấu hình: nền Đối kháng màu #123456, màu tiêu đề #ff0000 (đặt trước khi vào trận)', 'So nền/màu tiêu đề màn chính và màn phụ',
      'F9 tắt âm thanh → 2 GĐ bấm Đỏ 1', 'F9 bật lại → 2 GĐ bấm Đỏ 1'],
    expected: 'Nền và màu tiêu đề đúng cấu hình ở cả 2 màn; khi tắt không phát âm thanh điểm, bật lại thì phát. Nghe loa thật / nền ảnh vẫn làm tay',
  }, async (c) => {
    const look = (p) => p.evaluate(() => {
      const f = document.querySelector('.h-screen.w-screen');
      const h = document.querySelector('header h1');
      return { bg: f && getComputedStyle(f).backgroundColor, title: h && getComputedStyle(h).color };
    });
    const m = await look(page);
    c.eq(m.bg, BG_RGB, 'Nền màn chính');
    c.eq(m.title, TITLE_RGB, 'Màu tiêu đề màn chính');
    const sec = secondaryWin();
    if (sec) {
      // cửa sổ phụ vừa mở lại (DK-M-10): chờ nhận gói dữ liệu Đối kháng rồi mới so màu
      await waitFor(async () => (await sec.locator('section[aria-label="Giáp đỏ"]').count()) > 0, { timeout: 4000, label: 'màn phụ nhận dữ liệu Đối kháng' }).catch(() => {});
      const s = await look(sec);
      c.eq(s.bg, BG_RGB, 'Nền màn phụ');
      c.eq(s.title, TITLE_RGB, 'Màu tiêu đề màn phụ');
    } else c.note('Không có cửa sổ phụ (DK-M-10 lỗi) – chỉ kiểm màn chính');
    await page.bringToFront();
    if (!(await dkRunning())) await page.keyboard.press('Space');
    await page.keyboard.press('F9'); await sleep(300);
    c.check(/Âm thanh:\s*Tắt/.test((await dk()).bodyText), 'F9 không tắt âm thanh');
    let p0 = await plays(); let r0 = (await dk()).red.score;
    await press(S.J[1], 'SCORE_RED', 1); await press(S.J[2], 'SCORE_RED', 1);
    await waitDk((x) => x.red.score === r0 + 1, 'Đỏ +1 (tắt tiếng)', WINDOW + 3000);
    c.eq(await plays(), p0, 'Đã tắt âm thanh mà vẫn phát');
    await page.keyboard.press('F9'); await sleep(300);
    p0 = await plays(); r0 = (await dk()).red.score;
    await press(S.J[1], 'SCORE_RED', 1); await press(S.J[2], 'SCORE_RED', 1);
    await waitDk((x) => x.red.score === r0 + 1, 'Đỏ +1 (bật tiếng)', WINDOW + 3000);
    c.check((await plays()) > p0, 'Bật lại âm thanh nhưng không phát');
    await page.keyboard.press('Space');
    if (sec || S.secDk) { await page.keyboard.press('F2'); await sleep(800); }
    if (secondaryWin()) await secondaryWin().close().catch(() => {});
  });

  t.test({
    id: 'DK-M-06', area: '40-dk', kind: 'happy', priority: 'P1',
    title: 'Thắng tuyệt đối khi cách biệt 10 điểm',
    steps: ['Cấu hình bật tính điểm tuyệt đối, khoảng cách 10', 'G đặt lại; Space; bấm Q đến 10–0', 'Bấm Q thêm'],
    expected: 'Đạt 10–0: đồng hồ dừng, công bố Đỏ thắng; bấm thêm điểm không đổi người thắng',
  }, async (c) => {
    await resetMatch();
    await page.keyboard.press('Space');
    await sleep(300);
    for (let i = 0; i < 10; i++) { await page.keyboard.press('q'); await sleep(80); }
    const txt = await dialogText(page, 4000);
    c.check(/Vận Động Viên Thắng/i.test(txt) && /Đỏ Một/i.test(txt), 'Không công bố Đỏ thắng tuyệt đối: ' + txt.slice(0, 120));
    c.check(!(await dkRunning()), 'Đồng hồ vẫn chạy sau khi thắng tuyệt đối');
    await dialog(page).getByRole('button', { name: /Xác nhận/ }).click();
    await sleep(300);
    await page.keyboard.press('q'); await sleep(400);
    const s = await dk();
    c.check(s.red.winner && !s.blue.winner, 'Người thắng thay đổi sau khi bấm thêm');
    c.check(!(await dkRunning()), 'Đồng hồ chạy lại sau khi bấm thêm');
    // Figma A6 / BUG-21: "Xác nhận" lưu kết quả ngay → trận 1 FIN; trả về chưa thi cho các case sau (DK-M-08, DK-M-07)
    const m1 = (await app.api.get(`/competition-match/by-dk/${data.dk.dkId}`)).body?.data?.find((m) => String(m.match_no) === '1');
    c.check(m1?.match_status === 'FIN' && /red/i.test(m1?.winner || ''), 'Xác nhận thắng tuyệt đối nhưng chưa lưu FIN/Đỏ: ' + JSON.stringify(m1 && { s: m1.match_status, w: m1.winner }));
    if (m1?.id) await app.api.put(`/competition-match/${m1.id}/status`, { status: 'WAI', winner: 'none' });
    await resetMatch();
  });

  t.test({
    id: 'DK-M-02', area: '40-dk', kind: 'error', priority: 'P0',
    title: 'Giám định bấm khi đồng hồ dừng / đang nghỉ giữa hiệp / đang y tế → không cộng, lịch sử ghi score-miss',
    steps: ['Cấu hình đồng hồ ngắn (hiệp 5s, nghỉ 3s, y tế 4s), vào lại trận 1', 'Chưa Space: 3 GĐ bấm Đỏ 1', 'Space, chờ hết hiệp 1 → trong lúc nghỉ 3 GĐ bấm Đỏ 1',
      'Hiệp 2: Space, C (y tế Đỏ), 3 GĐ bấm Xanh 1, C kết thúc y tế', 'F4 xem lịch sử'],
    expected: 'Điểm không đổi trong cả 3 trường hợp; lịch sử có các dòng "score-miss"',
  }, async (c) => {
    S.cfg = { ...S.cfg, ...SHORT_CLOCK };
    await setConfig(app, S.cfg);
    await seatPhones(3);
    await enterMatch('dk', data.dk.dkId, 'Đỏ Một');
    const all = async (ev) => { for (const i of [1, 2, 3]) await press(S.J[i], ev, 1); };
    await all('SCORE_RED');
    await sleep(WINDOW + 700);
    c.eq((await dk()).red.score, 0, 'Chưa bắt đầu mà vẫn cộng');
    await page.keyboard.press('Space');
    await waitFor(async () => /NGHỈ GIẢI LAO/.test((await dk()).bodyText), { timeout: 9000, label: 'vào nghỉ giữa hiệp' });
    await all('SCORE_RED');
    await sleep(WINDOW + 500);
    c.eq((await dk()).red.score, 0, 'Đang nghỉ mà vẫn cộng');
    await waitFor(async () => /HIỆP 2\/3/.test((await dk()).bodyText) && !/NGHỈ GIẢI LAO/.test((await dk()).bodyText), { timeout: 8000, label: 'sang hiệp 2' });
    await page.keyboard.press('Space'); await sleep(300);
    await page.keyboard.press('c');
    await waitFor(async () => /THỜI GIAN Y TẾ/.test((await dk()).bodyText), { timeout: 3000, label: 'y tế' });
    await all('SCORE_BLUE');
    await sleep(WINDOW + 500);
    c.eq((await dk()).blue.score, 0, 'Đang y tế mà vẫn cộng');
    await page.keyboard.press('c'); await sleep(300);
    const h = await historyText();
    const misses = (h.match(/score-miss/g) || []).length;
    c.check(misses >= 9, 'Lịch sử thiếu dòng score-miss: ' + misses);
    await resetMatch();
  });

  t.test({
    id: 'DK-M-05', area: '40-dk', kind: 'happy', priority: 'P0',
    title: 'Đồng hồ hiệp, nghỉ, y tế, hoà sau hiệp chính → nghỉ → hiệp phụ',
    steps: ['Cấu hình 3 hiệp × 5s, nghỉ 3s, hiệp phụ 1 × 4s, y tế 4s', 'Space: hết hiệp 1 có chuông, tự nghỉ đếm ngược, sang hiệp 2', 'Giữa hiệp 2: C (y tế) rồi C',
      'Chạy hết hiệp 2, hiệp 3 hoà 0–0', 'Hiệp phụ'],
    expected: 'Hết hiệp phát chuông, tự vào nghỉ, sang hiệp sau (đồng hồ đứng chờ Space); y tế dừng đồng hồ chính và đếm ngược, bấm lại kết thúc y tế, đồng hồ chính không tự chạy; hoà sau hiệp 3 → nghỉ → "HIỆP PHỤ 1" với thời gian hiệp phụ',
  }, async (c) => {
    let s = await dk();
    c.eq(s.time, '00:05.0', 'Thời gian hiệp');
    let p0 = await plays();
    await page.keyboard.press('Space');
    await sleep(300);
    c.check((await plays()) > p0, 'Bắt đầu hiệp không có chuông');
    p0 = await plays();
    s = await waitFor(async () => { const x = await dk(); return /NGHỈ GIẢI LAO/.test(x.bodyText) ? x : null; }, { timeout: 8000, label: 'hết hiệp 1 → nghỉ' });
    c.check((await plays()) > p0, 'Hết hiệp không có chuông');
    const b1 = tenths(s.time); await sleep(1000); const b2 = tenths((await dk()).time);
    c.check(b2 < b1 && b1 <= 30, `Thời gian nghỉ không đếm ngược (${b1}→${b2})`);
    s = await waitFor(async () => { const x = await dk(); return /HIỆP 2\/3/.test(x.bodyText) && !/NGHỈ GIẢI LAO/.test(x.bodyText) ? x : null; }, { timeout: 8000, label: 'sang hiệp 2' });
    c.eq(s.time, '00:05.0', 'Hiệp 2 đặt lại thời gian');
    c.check(!(await dkRunning()), 'Hiệp 2 tự chạy khi chưa bấm Space');
    await page.keyboard.press('Space'); await sleep(1200);
    await page.keyboard.press('c');
    s = await waitFor(async () => { const x = await dk(); return /THỜI GIAN Y TẾ/.test(x.bodyText) ? x : null; }, { timeout: 3000, label: 'y tế' });
    const main1 = tenths(s.time); await sleep(1000);
    c.eq(tenths((await dk()).time), main1, 'Đồng hồ chính vẫn chạy khi y tế');
    await page.keyboard.press('c'); await sleep(300);
    c.check(!/THỜI GIAN Y TẾ/.test((await dk()).bodyText), 'Bấm lại không kết thúc y tế');
    c.check(!(await dkRunning()), 'Đồng hồ chính tự chạy sau y tế');
    await page.keyboard.press('Space');
    await waitFor(async () => /HIỆP 3\/3/.test((await dk()).bodyText) && !/NGHỈ GIẢI LAO/.test((await dk()).bodyText), { timeout: 12000, label: 'sang hiệp 3' });
    await page.keyboard.press('Space');
    s = await waitFor(async () => { const x = await dk(); return /NGHỈ GIẢI LAO/.test(x.bodyText) ? x : null; }, { timeout: 9000, label: 'hoà sau hiệp 3 → nghỉ' });
    s = await waitFor(async () => { const x = await dk(); return /HIỆP PHỤ 1/.test(x.bodyText) && !/NGHỈ GIẢI LAO/.test(x.bodyText) ? x : null; }, { timeout: 8000, label: 'sang hiệp phụ 1' });
    c.eq(s.time, '00:04.0', 'Thời gian hiệp phụ');
  });

  t.test({
    id: 'DK-M-08', area: '40-dk', kind: 'error', priority: 'P1',
    title: 'Hoà khi hết giờ → hộp chọn người thắng; đóng không chọn thì không lưu; Esc hỏi xác nhận, vào lại trận chưa FIN',
    steps: ['(Tiếp DK-M-05) Space chạy hết hiệp phụ, vẫn hoà 0–0', 'Hộp "Điểm số bằng nhau!" → Hủy', 'Esc → Xác nhận thoát', 'Xem trạng thái trận 1, vào lại trận'],
    expected: 'Hộp chọn người thắng hiện; Hủy thì không lưu kết quả; Esc có hộp xác nhận; trận 1 không bị đánh dấu Kết thúc (FIN), vào lại được',
  }, async (c) => {
    c.check(/HIỆP PHỤ 1/.test((await dk()).bodyText), 'Cần đang ở hiệp phụ (DK-M-05)');
    await page.keyboard.press('Space');
    const txt = await dialogText(page, 9000);
    c.check(/bằng nhau/i.test(txt), 'Không hiện hộp chọn người thắng khi hoà: ' + txt.slice(0, 100));
    await page.locator('[aria-labelledby="dk-winner-select-title"]').getByRole('button', { name: /Hủy/ }).click();
    await sleep(500);
    const m1 = async () => (await app.api.get(`/competition-match/by-dk/${data.dk.dkId}`)).body?.data?.find((m) => String(m.match_no) === '1');
    const before = await m1();
    c.check(before && before.match_status !== 'FIN', 'Đóng hộp chọn thắng mà trận đã FIN: ' + before?.match_status);
    await page.keyboard.press('Escape');
    c.check(/muốn thoát/i.test(await dialogText(page)), 'Esc không hỏi xác nhận');
    await dialogClick(page, 'Xác nhận');
    await waitFor(() => !/bang-diem/.test(page.url()), { timeout: 6000, label: 'thoát' });
    const m = await m1();
    c.check(m && m.match_status !== 'FIN' && !m.winner, 'Trận 1 sau khi thoát: ' + JSON.stringify(m && { status: m.match_status, winner: m.winner }));
    await enterMatch('dk', data.dk.dkId, 'Đỏ Một');
    const s = await dk();
    c.check(s.red.score === 0 && !s.red.winner && !s.blue.winner, 'Vào lại trận hiển thị kết quả cũ');
  });

  t.test({
    id: 'DK-M-07', area: '40-dk', kind: 'happy', priority: 'P0',
    title: 'Kết thúc trận (T chọn thắng) → Trận sau (xác nhận) → lưu FIN, người thắng vào trận win.1, mở trận 2 không lỗi',
    steps: ['Trận 1: Q (Đỏ 1), T → "Xác nhận & Kết thúc"', '→ (Trận sau) → "Kết thúc trận đấu"', 'F6 xem danh sách trận'],
    expected: 'Trận 1 FIN, người thắng Đỏ; dòng trận 3 (win.1) thay bằng "Đỏ Một"; bảng điểm chuyển sang trận 2 (Đỏ Hai – Xanh Hai) và KHÔNG hiện hộp lỗi; F6 thấy trận 1 đã kết thúc',
  }, async (c) => {
    await page.keyboard.press('q'); await sleep(200);
    await page.keyboard.press('t');
    await dialogText(page);
    await dialog(page).getByRole('button', { name: /Xác nhận/ }).click();
    await sleep(400);
    await page.keyboard.press('ArrowRight');
    const w = await dialogText(page);
    // Figma A6 + BUG-21: kết quả đã lưu khi Xác nhận & Kết thúc; hộp tóm tắt + trận kế tiếp
    c.check(/Mở trận 2/.test(w) && /Đã lưu/.test(w), 'Hộp chuyển trận không theo A6 (Mở trận 2, Đã lưu lúc …): ' + w.slice(0, 160));
    await dialogClick(page, 'Mở trận 2');
    await waitDk((x) => x.red.name === 'ĐỎ HAI', 'chuyển sang trận 2', 10000);
    await sleep(1200);
    const errs = (await toasts(page)).filter((x) => x.type === 'error' || /Lỗi/i.test(x.text));
    c.eq(errs.length, 0, 'Hiện thông báo lỗi khi chuyển trận: ' + JSON.stringify(errs).slice(0, 200));
    const matches = (await app.api.get(`/competition-match/by-dk/${data.dk.dkId}`)).body?.data || [];
    const m1 = matches.find((m) => String(m.match_no) === '1');
    c.eq(m1?.match_status, 'FIN', 'Trạng thái trận 1');
    c.eq(m1?.winner, 'red', 'Người thắng trận 1');
    const sheet = (await app.api.get(`/competition-dk/${data.dk.dkId}`)).body?.data?.data || [];
    c.eq(sheet[3]?.[3], 'Đỏ Một', 'Trận 3 (win.1) nhận VĐV thắng');
    const s = await dk();
    c.check(/TRẬN\s*2/.test(s.bodyText), 'Đầu bảng không ghi TRẬN 2'); // ô "TRẬN" + số ở 2 dòng (header mới)
    await page.keyboard.press('F6');
    const list = page.locator('[aria-labelledby="match-list-title"]');
    await list.waitFor({ timeout: 5000 });
    await sleep(800);
    const row1 = (await list.locator('li', { hasText: '#1' }).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    c.check(/Đã kết thúc/i.test(row1), 'Danh sách trận (F6): trận 1 chưa ở trạng thái Đã kết thúc: ' + row1.slice(0, 160));
    await list.getByRole('button', { name: 'Đóng' }).first().click();
    await sleep(300);
    await leaveBoard();
  });

  // =========================================================================================
  // 41-quyen
  // =========================================================================================
  t.test({
    id: 'QY-M-01', area: '41-quyen', kind: 'happy', priority: 'P0',
    title: 'Chấm Quyền 5 giám định: điểm từng ô, tính điểm (bỏ cao/thấp nhất, gạch ô loại), lưu → bài "Kết thúc"',
    steps: ['Cấu hình 5 GĐ; 5 GĐ ghế 1..5; danh sách Quyền → Vào trận bài 1', 'F10 mở chấm', 'GĐ1..5 gửi 8.5, 9, 7.5, 8, 9.5', 'Tính điểm → Lưu kết quả'],
    expected: 'Ô GĐ1..5 đúng điểm; tổng 25.5, ô GĐ5 "Loại · cao nhất", GĐ3 "Loại · thấp nhất"; lưu xong bài 1 ở trạng thái Kết thúc (FIN); điện thoại nhận tên bài/đơn vị (QUYEN_INFO)',
  }, async (c) => {
    S.cfg = { ...S.cfg, so_giam_dinh: '5' };
    await setConfig(app, S.cfg);
    await seatPhones(5);
    await enterMatch('quyen', data.dol.dkId, 'Quyền Một');
    // CON-M-09 phần Quyền: điện thoại nhận thông tin bài
    const inf = S.J[1].info;
    c.eq(inf.hinh_thuc_thi, 'Thi Quyền', 'Điện thoại: hình thức thi');
    c.check(/Thập tự quyền/.test(inf.match_name || '') && /An Lạc/.test(inf.team_name || ''), 'Điện thoại: tên bài/đơn vị ' + JSON.stringify({ m: inf.match_name, t: inf.team_name }));
    // QY-M-04: mở màn hình phụ trước khi chấm
    await page.keyboard.press('F2');
    S.secQ = await waitFor(() => secondaryWin(), { timeout: 8000, label: 'màn hình phụ Quyền' }).catch(() => null);
    await page.bringToFront();
    await page.keyboard.press('F10');
    await waitFor(async () => (await perfState(page)).open, { timeout: 3000, label: 'mở chấm điểm' });
    const vals = [8.5, 9, 7.5, 8, 9.5];
    for (let i = 1; i <= 5; i++) await press(S.J[i], 'SCORE_QUYEN', vals[i - 1]);
    const st = await waitFor(async () => { const x = await perfState(page); return x.cards.every((cd, k) => cd.text.includes(String(vals[k]))) ? x : null; }, { timeout: 4000, label: 'ô điểm GĐ1..5' });
    c.eq(st.cards.length, 5, 'Số ô giám định');
    await btn(page, 'Tính điểm').click();
    const s2 = await waitFor(async () => { const x = await perfState(page); return x.total === '25.5' ? x : null; }, { timeout: 3000, label: 'tổng 25.5' }).catch(async () => perfState(page));
    c.eq(s2.total, '25.5', 'Tổng điểm 5 GĐ');
    c.check(/Loại · cao nhất/i.test(s2.cards[4].text), 'GĐ5 (9.5) không bị gạch cao nhất: ' + s2.cards[4].text);
    c.check(/Loại · thấp nhất/i.test(s2.cards[2].text), 'GĐ3 (7.5) không bị gạch thấp nhất: ' + s2.cards[2].text);
    S.qy1 = s2;
    await btn(page, 'Lưu kết quả').click();
    const ok = await waitToast(page, (x) => /lưu|thành công|lỗi/i.test(x.text)).catch(() => null);
    c.check(ok?.type === 'success', 'Lưu kết quả: ' + JSON.stringify(ok));
    const teams = (await app.api.get(`/competition-match-team/by-dk/${data.dol.dkId}`)).body?.data || [];
    const b1 = teams.find((x) => String(x.match_no) === '1');
    c.eq(b1?.match_status, 'FIN', 'Trạng thái bài 1 sau khi lưu');
    c.eq(Number(b1?.scores?.total), 25.5, 'Tổng điểm đã lưu');
  });

  t.test({
    id: 'QY-M-04', area: '41-quyen', kind: 'happy', priority: 'P1',
    title: 'Màn hình phụ Quyền: điểm từng GĐ, tổng sau "Tính điểm", gạch điểm loại, đúng số giám định',
    steps: ['(Trong QY-M-01) F2 mở màn hình phụ trước khi chấm', 'Chấm 5 GĐ + Tính điểm'],
    expected: 'Màn phụ có đúng 5 ô GĐ, cùng điểm, tổng 25.5, 2 ô bị loại (cao nhất/thấp nhất)',
  }, async (c) => {
    const sec = S.secQ || secondaryWin();
    c.check(sec, 'F2 không mở màn hình phụ Quyền');
    const st = await waitFor(async () => { const x = await perfState(sec); return x.total === '25.5' ? x : null; }, { timeout: 4000, label: 'màn phụ tổng 25.5' }).catch(async () => perfState(sec));
    c.eq(st.cards.length, 5, 'Số ô GĐ trên màn phụ');
    c.eq(st.total, '25.5', 'Tổng trên màn phụ');
    c.check(/Loại · cao nhất/i.test(st.cards[4]?.text) && /Loại · thấp nhất/i.test(st.cards[2]?.text), 'Màn phụ không gạch điểm loại: ' + st.cards.map((x) => x.text).join(' | '));
    [8.5, 9, 7.5, 8, 9.5].forEach((v, k) => c.check(st.cards[k].text.includes(String(v)), `Ô GĐ${k + 1} màn phụ: ${st.cards[k].text}`));
    await page.bringToFront();
    await page.keyboard.press('F2'); await sleep(800);
    c.check(!secondaryWin(), 'F2 lần 2 không đóng màn hình phụ');
  });

  t.test({
    id: 'QY-M-02', area: '41-quyen', kind: 'error', priority: 'P0',
    title: 'Quyền: gửi điểm khi chưa mở chấm / chấm lại / điểm âm, quá lớn / tính điểm khi GĐ1 = 0',
    steps: ['Vào bài 2, chưa F10: 5 GĐ gửi 9', 'F10; GĐ1 gửi 8 rồi 8.7', 'GĐ2 gửi -5; GĐ3 gửi 1000', 'F5 làm mới (xác nhận); GĐ2..5 gửi 8; Tính điểm (GĐ1 = 0)'],
    expected: 'Chưa mở chấm: các ô vẫn 0; chấm lại: ô GĐ1 = 8.7; điểm âm/quá lớn bị từ chối (ô GĐ2, GĐ3 giữ 0); GĐ1 = 0 vẫn tính được tổng (16)',
  }, async (c) => {
    await enterMatch('quyen', data.dol.dkId, 'Quyền Hai');
    for (let i = 1; i <= 5; i++) await press(S.J[i], 'SCORE_QUYEN', 9);
    await sleep(700);
    let st = await perfState(page);
    c.check(!st.open, 'Bảng đang mở chấm sẵn');
    c.check(st.cards.every((x) => !/\b9\b/.test(x.text.replace(/GIÁM ĐỊNH \d/, ''))), 'Chưa mở chấm mà đã nhận điểm: ' + st.cards.map((x) => x.text).join(' | '));
    // Figma Quyền bước 2: điểm gửi sớm bị bỏ qua nhưng có ghi nhật ký
    c.check(/GĐ\d gửi 9 khi chưa mở chấm điểm · bỏ qua/.test(await page.getByTestId('perf-log').innerText()), 'Nhật ký không ghi điểm gửi sớm bị bỏ qua');
    await page.keyboard.press('F10');
    await waitFor(async () => (await perfState(page)).open, { timeout: 3000, label: 'mở chấm' });
    await press(S.J[1], 'SCORE_QUYEN', 8); await sleep(300);
    await press(S.J[1], 'SCORE_QUYEN', 8.7);
    await waitFor(async () => (await perfState(page)).cards[0].text.includes('8.7'), { timeout: 3000, label: 'ô GĐ1 = 8.7' });
    await press(S.J[2], 'SCORE_QUYEN', -5); await press(S.J[3], 'SCORE_QUYEN', 1000);
    await sleep(800);
    st = await perfState(page);
    c.check(!st.cards[1].text.includes('-5'), 'Điểm âm được nhận: ' + st.cards[1].text);
    c.check(!st.cards[2].text.includes('1000'), 'Điểm quá lớn (1000) được nhận: ' + st.cards[2].text);
    await page.keyboard.press('F5');
    await dialogText(page);
    await dialogClick(page, 'Làm mới');
    await sleep(400);
    if (!(await perfState(page)).open) await page.keyboard.press('F10');
    for (let i = 2; i <= 5; i++) await press(S.J[i], 'SCORE_QUYEN', 8);
    await waitFor(async () => (await perfState(page)).cards.slice(1).every((x) => /\b8\b/.test(x.text.replace(/GIÁM ĐỊNH \d/, ''))), { timeout: 3000, label: 'GĐ2..5 = 8' });
    await btn(page, 'Tính điểm').click();
    await sleep(500);
    const d = (await page.getByRole('dialog').count()) ? await dialogText(page, 1000).catch(() => '') : '';
    st = await perfState(page);
    c.check(st.total === '16' || /chưa|thiếu|GĐ1|giám định 1/i.test(d), `GĐ1 = 0: không tính tổng và không báo lý do (tổng ${st.total}, hộp thoại "${d}")`);
    if (d) await dialogClick(page, 'OK').catch(() => {});
  });

  t.test({
    id: 'QY-M-05', area: '41-quyen', kind: 'error', priority: 'P1',
    title: 'Quyền: khung Thao tác (Tiếp theo + nhật ký) và hỏi trước khi chuyển lượt còn điểm chưa lưu',
    steps: ['(Sau QY-M-02) bài 2 đã Tính điểm nhưng chưa lưu', 'Xem khung Tiếp theo / Nhật ký', 'Bấm Lượt sau ▶ → Huỷ'],
    expected: 'Tiếp theo nhắc "4 · Lưu kết quả"; nhật ký có Mở chấm điểm, GĐ gửi điểm, Tính điểm; Lượt sau hiện hộp "Chuyển sang lượt sau?" nêu điểm chưa lưu; Huỷ thì ở lại bài 2, điểm giữ nguyên (Figma Quy trình – Một lượt Quyền, bước 4–7)',
  }, async (c) => {
    c.check(page.url().includes('/bang-diem/quyen'), 'Cần đang ở bảng Quyền');
    const before = await perfState(page);
    const next = await page.getByTestId('perf-next').innerText();
    c.check(/4 · Lưu kết quả/.test(next), 'Tiếp theo không nhắc lưu: ' + next);
    const log = await page.getByTestId('perf-log').innerText();
    for (const re of [/Mở chấm điểm \(F10\)/, /GĐ2 gửi 8/, /Tính điểm/]) c.check(re.test(log), `Nhật ký thiếu ${re}: ${log.slice(0, 300)}`);
    await btn(page, 'Lượt sau').click();
    const d = await dialogText(page, 3000).catch(() => '');
    c.check(/Chuyển sang lượt sau\?/.test(d) && /chưa lưu/.test(d), 'Không hỏi khi chuyển lượt còn điểm chưa lưu: ' + d);
    await dialogClick(page, 'Hủy').catch(() => {});
    await sleep(500);
    c.check(page.url().includes('/bang-diem/quyen'), 'Huỷ nhưng vẫn rời bảng');
    c.eq((await perfState(page)).total, before.total, 'Điểm sau khi Huỷ');
  });

  t.test({
    id: 'QY-M-03', area: '41-quyen', kind: 'happy', priority: 'P1',
    title: 'Quyền 3 giám định: cộng tổng gọn số, nhập điểm tay 0–100 bước 0.01, phím tắt',
    steps: ['Cấu hình 3 GĐ; vào lại bài 2; F5 làm mới; F10', 'GĐ1..3 gửi 8.1, 8.4, 8.7 → Tính điểm', 'Nhập điểm tay: GĐ2 = 8.25 → Xác nhận → Tính điểm; thử 100.5',
      'Space (đồng hồ), F3, F4, F6, F7, Esc (Hủy)'],
    expected: 'Tổng 25.2 (không hiện 25.200000000000003); sau sửa 25.05; 100.5 bị báo lỗi; Space chạy/dừng đồng hồ bài; F3 ẩn/hiện điều khiển; F4 ẩn/hiện VĐV; F6/F7 mở danh sách lượt; Esc hỏi xác nhận',
  }, async (c) => {
    S.cfg = { ...S.cfg, so_giam_dinh: '3' };
    await setConfig(app, S.cfg);
    await enterMatch('quyen', data.dol.dkId, 'Quyền Hai');
    let st = await perfState(page);
    c.eq(st.cards.length, 3, 'Số ô GĐ khi cấu hình 3 GĐ');
    if (st.cards.some((x) => /Đã chấm/i.test(x.text))) { await page.keyboard.press('F5'); await dialogClick(page, 'Làm mới'); }
    if (!(await perfState(page)).open) await page.keyboard.press('F10');
    const vals = [8.1, 8.4, 8.7];
    for (let i = 1; i <= 3; i++) await press(S.J[i], 'SCORE_QUYEN', vals[i - 1]);
    await waitFor(async () => (await perfState(page)).cards.every((x, k) => x.text.includes(String(vals[k]))), { timeout: 3000, label: 'ô điểm 3 GĐ' });
    await btn(page, 'Tính điểm').click(); await sleep(400);
    st = await perfState(page);
    c.eq(st.total, '25.2', 'Tổng 3 GĐ hiển thị');
    await btn(page, 'Nhập điểm tay').click();
    const j2 = page.locator('#manual-judge2');
    await j2.waitFor({ timeout: 4000 });
    c.eq(await j2.getAttribute('step'), '0.01', 'Bước nhập');
    c.eq(await j2.getAttribute('max'), '100', 'Giới hạn trên');
    await j2.fill('100.5');
    await page.getByRole('button', { name: 'Xác nhận điểm' }).click();
    await sleep(300);
    const rejected = (await j2.isVisible()) && ((await j2.getAttribute('aria-invalid')) === 'true' || await j2.evaluate((e) => !e.checkValidity()));
    c.check(rejected, '100.5 không bị báo lỗi (form vẫn nhận)');
    await j2.fill('8.25');
    await page.getByRole('button', { name: 'Xác nhận điểm' }).click();
    await sleep(400);
    await btn(page, 'Tính điểm').click(); await sleep(400);
    st = await perfState(page);
    c.eq(st.total, '25.05', 'Tổng sau khi sửa GĐ2 = 8.25');
    // Phím tắt
    const time = async () => /Thời gian bài\s*(\d\d:\d\d)/i.exec((await perfState(page)).bodyText)?.[1];
    await page.keyboard.press('Space'); await sleep(2200);
    c.check((await time()) !== '00:00', 'Space không chạy đồng hồ bài');
    await page.keyboard.press('Space'); const t1 = await time(); await sleep(1300);
    c.eq(await time(), t1, 'Space lần 2 không dừng đồng hồ');
    await page.keyboard.press('F3'); await sleep(300);
    c.eq(await btn(page, 'Tính điểm').count(), 0, 'F3 không ẩn thanh điều khiển');
    await page.keyboard.press('F3'); await sleep(300);
    c.check((await btn(page, 'Tính điểm').count()) > 0, 'F3 lần 2 không hiện lại điều khiển');
    const athletes = async () => /Quyền Hai/i.test((await perfState(page)).bodyText);
    const a0 = await athletes();
    await page.keyboard.press('F4'); await sleep(300);
    c.check((await athletes()) !== a0, 'F4 không ẩn/hiện VĐV');
    await page.keyboard.press('F4'); await sleep(300);
    for (const k of ['F6', 'F7']) {
      await page.keyboard.press(k);
      const list = page.locator('[aria-labelledby="match-list-title"]');
      await list.waitFor({ timeout: 4000 });
      await list.getByRole('button', { name: 'Đóng' }).first().click();
      await sleep(300);
    }
    await page.keyboard.press('Escape');
    c.check(/muốn thoát/i.test(await dialogText(page)), 'Esc không hỏi xác nhận');
    await dialogClick(page, 'Hủy');
    c.check(page.url().includes('/bang-diem/quyen'), 'Hủy nhưng vẫn thoát');
  });

  t.test({
    id: 'QY-M-06', area: '41-quyen', kind: 'error', priority: 'P2',
    title: 'Mở bảng Quyền không qua Danh sách lượt → màn "Chưa chọn lượt thi" (Figma C1)',
    steps: ['Mở thẳng #/bang-diem/quyen (không có lượt)', 'Esc'],
    expected: 'Hiện "Chưa chọn lượt thi" kèm nút Mở danh sách lượt (F6) và Về màn quản lý (Esc), không có nút chấm; Esc về màn quản lý',
  }, async (c) => {
    await leaveBoard();
    await go(page, '#/bang-diem/quyen');
    const el = page.getByTestId('scoreboard-no-match');
    await el.waitFor({ timeout: 5000 });
    c.eq(await el.innerText(), 'Chưa chọn lượt thi', 'Tiêu đề màn chưa chọn lượt');
    c.check(await page.getByRole('button', { name: /Mở danh sách lượt/ }).isVisible(), 'Thiếu nút Mở danh sách lượt');
    c.eq(await page.getByRole('button', { name: /Tính điểm/ }).count(), 0, 'Vẫn có nút chấm khi chưa chọn lượt');
    await page.keyboard.press('Escape');
    await waitFor(() => !/bang-diem/.test(page.url()), { timeout: 4000, label: 'Esc về màn quản lý' });
  });

  // =========================================================================================
  // 42-vonhac
  // =========================================================================================
  t.test({
    id: 'VN-M-01', area: '42-vonhac', kind: 'happy', priority: 'P0',
    title: 'Chấm Võ nhạc 7 giám định (xếp GĐ6, GĐ7 bằng F1) và lưu',
    steps: ['Điện thoại 6, 7 đăng ký; bảng Võ nhạc → F1 → xếp vào 6, 7', 'F10; GĐ1..7 gửi 8.25 8.5 9 8.75 7.5 8 9.5', 'Tính điểm → Lưu kết quả'],
    expected: 'Tổng hiển thị trực tiếp 8.45 (30%·TB(1,2)+30%·TB(3,4)+30%·TB(5,6)+10%·GĐ7); lưu xong đội ở trạng thái Kết thúc',
  }, async (c) => {
    await seatPhones(5);
    for (const i of [6, 7]) await joinPhone(i);
    await enterMatch('von', data.von.dkId, 'Nhạc A1');
    await page.keyboard.press('F1');
    const modal = page.locator('[aria-labelledby="conn-manager-title"]');
    await modal.waitFor({ timeout: 5000 });
    await sleep(800);
    for (const i of [6, 7]) {
      await modal.locator('tr', { hasText: S.J[i].deviceName }).getByRole('button', { name: String(i), exact: true }).click();
      await waitFor(() => S.J[i].status === 'APPROVED' && S.J[i].referrer === i, { timeout: 5000, label: `GĐ${i} được xếp` });
    }
    await page.keyboard.press('F1'); await sleep(300);
    await page.keyboard.press('F10');
    await waitFor(async () => (await perfState(page)).open, { timeout: 3000, label: 'mở chấm' });
    const vals = [8.25, 8.5, 9, 8.75, 7.5, 8, 9.5];
    for (let i = 1; i <= 7; i++) await press(S.J[i], 'SCORE_VONHAC', vals[i - 1]);
    const st = await waitFor(async () => { const x = await perfState(page); return x.total === '8.45' ? x : null; }, { timeout: 4000, label: 'tổng trực tiếp 8.45' }).catch(async () => perfState(page));
    c.eq(st.total, '8.45', 'Tổng Võ nhạc hiển thị trực tiếp');
    await btn(page, 'Tính điểm').click(); await sleep(300);
    await btn(page, 'Lưu kết quả').click();
    const ok = await waitToast(page, (x) => /lưu|thành công|lỗi/i.test(x.text)).catch(() => null);
    c.check(ok?.type === 'success', 'Lưu kết quả Võ nhạc: ' + JSON.stringify(ok));
    const teams = (await app.api.get(`/competition-match-team/by-dk/${data.von.dkId}`)).body?.data || [];
    c.eq(teams[0]?.match_status, 'FIN', 'Trạng thái đội sau khi lưu');
    c.eq(Number(teams[0]?.scores?.total), 8.45, 'Tổng đã lưu');
  });

  t.test({
    id: 'VN-M-02', area: '42-vonhac', kind: 'error', priority: 'P1',
    title: 'Điện thoại đang ở màn Quyền gửi điểm khi bảng điểm là Võ nhạc → không nhận',
    steps: ['Bảng Võ nhạc đang mở chấm', 'Điện thoại GĐ1 (màn Quyền) gửi SCORE_QUYEN 5'],
    expected: 'Ô GĐ1 của bảng Võ nhạc giữ 8.25 (tách kênh SCORE_QUYEN/SCORE_VONHAC)',
  }, async (c) => {
    await press(S.J[1], 'SCORE_QUYEN', 5);
    await sleep(800);
    const st = await perfState(page);
    c.check(/GĐ1\s*8\.25/.test(st.groupsText), 'Ô GĐ1 Võ nhạc bị thay: ' + st.groupsText.slice(0, 120));
    c.eq(st.total, '8.45', 'Tổng Võ nhạc');
  });

  t.test({
    id: 'CON-M-08', area: '30-connect', kind: 'error', priority: 'P2',
    title: 'F1 "Cấp quyền"/kết nối lại 1 giám định trên bảng Võ nhạc: làm mới thật, báo lỗi khi điện thoại đã rớt',
    steps: ['F1 → GĐ7 "Thu hồi quyền"', 'GĐ7 → "Cấp quyền" (RECONNECT_CLIENT)', 'GĐ6 "Thu hồi quyền", điện thoại 6 rớt mạng, bấm "Cấp quyền" cho GĐ6'],
    expected: 'GĐ7: điện thoại được làm mới phiên (nhận lại trạng thái từ máy chủ) và bảng báo thành công; GĐ6 đã rớt: bảng báo KHÔNG kết nối lại được kèm lý do (không báo thành công giả)',
  }, async (c) => {
    await page.keyboard.press('F1');
    const modal = page.locator('[aria-labelledby="conn-manager-title"]');
    await modal.waitFor({ timeout: 5000 });
    await sleep(800);
    const row = (i) => modal.locator('tr', { hasText: S.J[i].deviceName });
    await row(7).getByRole('button', { name: 'Thu hồi quyền' }).click();
    await waitFor(() => S.J[7].referrer === 0, { timeout: 4000, label: 'GĐ7 bị thu hồi vị trí' });
    await sleep(500);
    const m = S.J[7].rec.mark();
    await row(7).getByRole('button', { name: 'Cấp quyền' }).click();
    const got = await S.J[7].rec.wait('RES_MSG', { mark: m, pred: (p) => ['APPROVE_CONNECT', 'REGISTER'].includes(p?.type) && p?.status === 200, timeout: 3000 }).catch(() => null);
    c.check(got, 'Điện thoại GĐ7 không nhận gì khi bấm "Cấp quyền" (máy chủ không xử lý RECONNECT_CLIENT)');
    c.note('Điện thoại GĐ7 nhận: ' + got?.payload?.type + ' – ' + got?.payload?.message);
    const ok = await waitToast(page, (x) => /kết nối lại/i.test(x.text)).catch(() => null);
    c.check(ok?.type === 'success', 'Thông báo khi làm mới GĐ7: ' + JSON.stringify(ok));
    await sleep(300);
    // GĐ6: thu hồi rồi rớt mạng
    await row(6).getByRole('button', { name: 'Thu hồi quyền' }).click();
    await waitFor(() => S.J[6].referrer === 0, { timeout: 4000, label: 'GĐ6 bị thu hồi' });
    await sleep(400);
    const name6 = S.J[6].deviceName;
    S.J[6].drop();
    await waitFor(() => !S.J[6].connected, { timeout: 4000, label: 'điện thoại 6 rớt' });
    await sleep(300);
    const r6 = modal.locator('tr', { hasText: name6 });
    if (await r6.count()) {
      await r6.getByRole('button', { name: /Cấp quyền|Kết nối lại/ }).first().click();
      const err = await waitToast(page, (x) => x.type === 'error' || /Không thể/i.test(x.text), 5000).catch(() => null);
      c.check(err?.type === 'error', 'Điện thoại đã rớt mà bảng vẫn báo kết nối lại thành công: ' + JSON.stringify(await toasts(page)));
    } else {
      c.note('Danh sách F1 đã tự cập nhật: điện thoại 6 không còn trong danh sách (không thể bấm kết nối lại cho máy đã rớt)');
    }
    await page.keyboard.press('F1'); await sleep(300);
  });

  t.test({
    id: 'VN-M-03', area: '42-vonhac', kind: 'error', priority: 'P2',
    title: 'Thoát bảng Võ nhạc (Esc) → có hộp xác nhận, Hủy thì giữ nguyên điểm',
    steps: ['Bảng Võ nhạc có điểm', 'Esc → Hủy', 'Esc → Xác nhận'],
    expected: 'Esc hiện hộp xác nhận như bảng Quyền; Hủy: vẫn ở bảng, điểm giữ nguyên; Xác nhận: về danh sách',
  }, async (c) => {
    c.check(page.url().includes('/bang-diem/vo-nhac'), 'Cần đang ở bảng Võ nhạc');
    const before = (await perfState(page)).total;
    await page.keyboard.press('Escape');
    await sleep(500);
    c.check(page.url().includes('/bang-diem/vo-nhac'), 'Esc thoát ngay không hỏi (mất điểm chưa lưu)');
    c.check(/muốn thoát/i.test(await dialogText(page)), 'Không có hộp xác nhận');
    await dialogClick(page, 'Hủy');
    c.eq((await perfState(page)).total, before, 'Điểm sau khi Hủy');
    await page.keyboard.press('Escape');
    await dialogClick(page, /^(Xác nhận|Bỏ điểm, thoát)$/);
    await waitFor(() => !/bang-diem/.test(page.url()), { timeout: 5000, label: 'về danh sách' });
  });

  // =========================================================================================
  // 30-connect: giới hạn điện thoại, license
  // =========================================================================================
  t.test({
    id: 'CON-M-04', area: '30-connect', kind: 'error', priority: 'P0',
    title: 'Vượt số điện thoại cho phép (maxPhones) → điện thoại thứ maxPhones+1 bị chặn màn chấm với thông báo rõ',
    steps: ['Key maxPhones = 7, đang có 7 điện thoại giám định (đủ chỗ)', 'Điện thoại thứ 8 quét QR → check-active', 'Điện thoại 8 thử bấm chấm điểm'],
    expected: 'check-active: active=true, seat_granted=false, thông báo "Đã đủ số điện thoại giám định được phép (7/7)."; app mobile hiện "Máy chủ đã đủ 7 điện thoại giám định…" và không cho bấm điểm',
  }, async (c) => {
    await go(page, '#/');
    // đủ 7 máy: điện thoại 6 vừa rớt ở CON-M-08 → mở lại
    for (let i = 1; i <= 7; i++) if (!S.J[i]?.connected) { S.J[i] = null; await joinPhone(i); }
    const p8 = MobileJudge.fromQr(S.qr, { deviceId: devId(8), deviceName: 'Điện thoại GĐ8' });
    await p8.connect();
    S.extra.push(p8);
    S.p8 = p8;
    c.eq(p8.license?.active, true, 'active');
    c.eq(p8.license?.seat_granted, false, 'seat_granted cho máy thứ 8 ' + JSON.stringify(p8.license));
    c.check(/Đã đủ số điện thoại giám định được phép \(7\/7\)/.test(p8.license?.message || ''), 'Thông báo: ' + p8.license?.message);
    const reason = p8.press('SCORE_QUYEN', 9);
    c.check(/đủ 7 điện thoại/.test(reason || ''), 'Điện thoại 8 vẫn được vào màn chấm: ' + reason);
  });

  t.test({
    id: 'CON-LS-M-01', area: '30-connect', kind: 'error', priority: 'P0',
    title: 'Điện thoại thứ (maxPhones+1) bị từ chối; có chỗ trống (ngắt 1 máy, quá 5 phút) thì kết nối được',
    steps: ['(Tiếp CON-M-04) điện thoại 8 bị từ chối chỗ', 'Ngắt điện thoại 7; giả lập đã qua 5 phút (lùi last_seen_at của máy 7 trong license_child)', 'Điện thoại 8 kiểm tra lại (check-active), Đăng ký'],
    expected: 'Sau khi có chỗ trống: seat_granted=true, điện thoại 8 không còn bị chặn bản quyền, đăng ký vào phòng được (chờ duyệt). Chờ 5 phút thật vẫn làm tay',
  }, async (c) => {
    const p8 = S.p8;
    c.check(p8 && p8.license?.seat_granted === false, 'Cần điện thoại 8 đang bị từ chối (CON-M-04)');
    S.J[7].close();
    await waitFor(async () => !S.J[7].connected, { timeout: 3000, label: 'ngắt điện thoại 7' });
    await sleep(500);
    let r = await p8.checkActive({ uuid_desktop: p8.qr.uuid_desktop });
    c.eq(r.body?.data?.seat_granted, false, 'Vừa ngắt (chưa quá 5 phút) đã cấp chỗ – phải đợi điện thoại cũ hết hạn giữ chỗ');
    const old = new Date(Date.now() - 6 * 60 * 1000).toISOString();
    sqlite(app.dbPath, 'UPDATE license_child SET last_seen_at = ? WHERE device_id = ?', [old, devId(7)]);
    r = await p8.checkActive({ uuid_desktop: p8.qr.uuid_desktop });
    c.eq(r.body?.data?.seat_granted, true, 'Sau 5 phút điện thoại 8 được cấp chỗ ' + JSON.stringify(r.body?.data));
    const reg = await p8.register(S.room.room_id);
    c.eq(reg?.status, 200, 'Điện thoại 8 đăng ký vào phòng');
    c.eq(p8.scoreBlockReason(), 'Bạn không có quyền gửi điểm', 'Điện thoại 8 chỉ còn chờ duyệt (không bị chặn bản quyền)');
  });

  t.test({
    id: 'CON-M-05', area: '30-connect', kind: 'error', priority: 'P1',
    title: 'License desktop bị thu hồi khi điện thoại đang dùng → điện thoại bị chặn chấm, desktop yêu cầu kích hoạt lại',
    steps: ['Trang quản trị (API) thu hồi key của desktop', 'Desktop: License → "Kiểm tra ngay" (hoặc heartbeat)', 'Điện thoại mở lại màn chấm (check-active)', 'Desktop mở Kết nối giám định'],
    expected: 'Điện thoại: active=false → "License của máy chủ đã hết hạn hoặc bị thu hồi…", không cho bấm điểm; desktop: không vào được màn Kết nối (về Tổng quan để kích hoạt lại)',
  }, async (c) => {
    const rv = await be.del(`/license-keys/${S.key.id}/revoke`, { token: S.A.admin });
    c.check(rv.status < 300, 'Thu hồi key: HTTP ' + rv.status);
    await go(page, '#/license-activation');
    const checkBtn = page.getByRole('button', { name: /Kiểm tra ngay/ });
    if (await checkBtn.count()) { await checkBtn.first().click(); await sleep(2500); c.note('Đã bấm "Kiểm tra ngay" ở màn License'); }
    const hb = await app.api.post('/cloud/heartbeat', {});
    c.note('heartbeat: HTTP ' + hb.status);
    const st = (await app.api.get('/license/status')).body?.data || {};
    c.eq(st.valid, false, 'Desktop vẫn coi license hợp lệ sau khi thu hồi');
    const j = S.J[1];
    await j.checkActive({ uuid_desktop: j.qr?.uuid_desktop });
    c.eq(j.license?.active, false, 'check-active của điện thoại');
    c.check(/hết hạn hoặc bị thu hồi/.test(j.scoreBlockReason() || ''), 'Điện thoại không bị chặn: ' + j.scoreBlockReason());
    await page.reload(); await sleep(2500);
    await go(page, '#/management/connect');
    await sleep(1500);
    c.check(!page.url().includes('/management/connect'), 'Desktop vẫn vào được màn Kết nối khi license bị thu hồi: ' + page.url());
  });

  t.test({
    id: 'UI-SB-END', area: '30-connect', kind: 'happy', priority: 'P2',
    title: 'Đóng app desktop sau phiên kiểm thử giao diện (không lỗi JS chưa bắt)',
    steps: ['Đóng điện thoại giả lập, đóng app'], expected: 'Không có lỗi JavaScript chưa bắt (pageerror) trong suốt phiên',
  }, async (c) => {
    const errs = [...app.errors];
    await closeApp();
    c.eq(errs.length, 0, 'Lỗi JS trên giao diện: ' + errs.slice(0, 3).join(' | '));
  });
});
