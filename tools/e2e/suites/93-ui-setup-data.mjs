// GIAO DIỆN APP DESKTOP THẬT (Electron + Playwright): chuẩn bị giải · cấu hình · nhập Excel · bốc thăm ·
// giám định · báo cáo sau giải · đồng bộ LAN · Giải trực tuyến.
// Thay các case thủ công SET-M-*, AFT-M-*, SYN-M-* (cùng mã → run.mjs bỏ case thủ công tương ứng);
// phần chưa tự động được thì dùng mã "<mã>-A" và để nguyên case thủ công.
// - Máy A = app Electron thật (cổng 6789, khoá xếp hàng trong lib/electron-app.mjs) – mở 1 lần, đóng ở case cuối.
// - Máy B = server desktop không giao diện (startMachine, cổng 6851) – máy thứ hai trong mạng LAN.
// - Backend bản quyền đi qua proxy (startProxy) để giả lập mất mạng ở case Giải trực tuyến.
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import readXlsxFile, { readSheetNames } from 'read-excel-file/node';
import { defineSuite } from '../lib/harness.mjs';
import { createAdminWithPool, createKey, runTag } from '../lib/be.mjs';
import { startMachine, startProxy, deadPort, sqlite, sessionGet, sessionSet } from '../lib/cloud-helpers.mjs';
import { importSheet } from '../lib/tournament.mjs';
import { createRequire } from 'node:module';
import { bracket, buildPackage, dkDrawnDivision, teamDivision, athletesOf, teamsOf as onlTeamsOf, uuid } from '../lib/online-package.mjs';
import { createPortalEvent, onlineBackendReady } from '../lib/ui-online.mjs';
import {
  uiMachine, activateUi, go, expectDownload, stubPrint, printCount, toast, clearToasts, dialog, openDialog, writeTmp, waitFor, sleep,
} from '../lib/ui-app.mjs';

const CM = '/management/general-setting/competition-management';
const DRAW = '/management/draw';
const drawLib = createRequire(import.meta.url)('../../../server/shared/draw.js');
const CFG = '/management/general-setting/config-system';
const SYNC = '/management/data-sync';

const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const listDk = async (api) => (await api.get('/competition-dk')).body?.data || [];
const dkByName = async (api, name) => (await listDk(api)).filter((x) => x.sheet_name === name);
const matchesOf = async (api, id) => (await api.get(`/competition-match/by-dk/${id}`)).body?.data || [];
const teamsOf = async (api, id) => (await api.get(`/competition-match-team/by-dk/${id}`)).body?.data || [];
const getCfg = async (api) => (await api.post('/config/get-config-system', {})).body?.data || {};
const referees = async (api) => (await api.get('/referees')).body?.data || [];

/** Ghi workbook từ { tên sheet: mảng 2 chiều } (exceljs) → Buffer */
async function workbookBuffer(sheets) {
  const wb = new ExcelJS.Workbook();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = wb.addWorksheet(name);
    rows.forEach((r) => ws.addRow(r.map((v) => (v === null ? undefined : v))));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export default defineSuite({ id: 'ui-setup-data', area: '20-setup', title: 'Giao diện app desktop: chuẩn bị giải, báo cáo, đồng bộ LAN, Giải trực tuyến' }, async (t) => {
  const S = t.state;
  S.tag = runTag();
  // Bản quyền ENTERPRISE (màn Đồng bộ cần gói Doanh nghiệp)
  S.adm = await createAdminWithPool('ui' + S.tag, { packageName: 'ENTERPRISE', computers: 10, phones: 10 });
  S.key = await createKey(S.adm.admin, { maxComputers: 3, maxPhones: 3, durationDays: 60, userEmail: `e2e-ui-${S.tag}@test.local`, userFullName: `BTC UI ${S.tag}`, userOrganization: `LĐ UI ${S.tag}` });
  S.proxy = await startProxy();
  S.A = uiMachine({ name: 'setup', licenseApiBase: S.proxy.url });
  S.B = await startMachine({ name: 'ui-b', port: 6851 });

  /** Mở app (nếu chưa) + kích hoạt lần đầu; lỗi → chụp màn hình vào thư mục dữ liệu */
  const app = async () => {
    if (S.A.running && S.A.page.isClosed()) await S.A.close(); // cửa sổ bị đóng/treo → mở lại
    const a = await S.A.open();
    if (!S.activated) { await activateUi(a, S.key.licenseKey); S.activated = true; }
    return a;
  };
  // Chỉ dùng khi phát triển: UISD_ONLY="SET-M-0[12]" chạy một số case giao diện (vẫn đóng app ở case cuối)
  const only = process.env.UISD_ONLY ? new RegExp(process.env.UISD_ONLY) : null;
  const ui = (meta, fn) => t.test(meta, async (c) => {
    if (only && !only.test(meta.id)) return 'skip';
    try {
      return await fn(c, await app());
    } catch (e) {
      const f = await S.A.shot(meta.id);
      if (f) c.note('Ảnh màn hình: ' + path.relative(process.cwd(), f));
      throw e;
    }
  });
  const btn = (page, name, o = {}) => page.getByRole('button', { name, exact: !!o.exact }).first();

  /** Màn Giải & nội dung (danh sách) */
  const openCM = async (page) => {
    await go(page, '/');
    await go(page, CM);
    await page.getByRole('heading', { name: 'Giải & nội dung' }).first().waitFor({ timeout: 15000 });
  };
  /** Màn Cấu hình thi đấu, chờ dữ liệu nạp vào form */
  const openCfg = async (page) => {
    await go(page, '/');
    const loaded = page.waitForResponse((r) => r.url().includes('/config/get-config-system'), { timeout: 15000 });
    await go(page, CFG);
    await loaded;
    await page.locator('#thoi_gian_thi_dau').waitFor({ timeout: 15000 });
    await sleep(800); // form reset theo dữ liệu vừa tải
    await waitFor(async () => (await page.locator('#thoi_gian_thi_dau').inputValue()) !== '', { timeout: 15000, label: 'form cấu hình có dữ liệu' });
  };
  const saveCfg = (page) => btn(page, 'Lưu cấu hình').click();

  // ════════════════════════ 20 · Cấu hình hệ thống ════════════════════════
  const CFG_INPUT = {
    ten_giai_dau: `Giải UI E2E ${S.tag}`, mo_ta_giai_dau: 'Kiểm thử giao diện app thật',
    // Figma M7: thời gian nhập phút:giây, lưu bằng giây
    thoi_gian_thi_dau: '1:30', thoi_gian_nghi: '0:45', thoi_gian_y_te: '2:00', thoi_gian_tinh_diem: '1000',
  };
  const minSec = (sec) => `${Math.floor(Number(sec) / 60)}:${String(Number(sec) % 60).padStart(2, '0')}`;

  ui({
    id: 'SET-M-01', title: 'Cấu hình hệ thống trên giao diện và áp dụng cho bảng điểm', kind: 'happy', priority: 'P0',
    steps: ['Cấu hình thi đấu: nhập tên giải, mô tả, hệ điểm 3, số giám định 3, thi đấu 1:30, nghỉ 0:45, y tế 2:00 (phút:giây), tính điểm 1000ms', 'Lưu cấu hình', 'Tắt app → mở lại (cùng máy) → mở lại màn cấu hình', 'Mở 1 trận Đối kháng → Vào trận (bảng điểm)'],
    expected: 'Thông báo "Đã lưu cấu hình."; mở lại vẫn giữ giá trị; bảng điểm hiện đúng tên giải, đồng hồ 01:30, 3 giám định (GĐ1–GĐ3), 3 hàng nút điểm',
  }, async (c, a) => {
    let p = a.page;
    await openCfg(p);
    for (const [k, v] of Object.entries(CFG_INPUT)) await p.locator('#' + k).fill(v);
    await p.locator('#he_diem').selectOption('3');
    await p.locator('#so_giam_dinh').selectOption('3');
    await saveCfg(p);
    await toast(p, 'Đã lưu cấu hình');
    const cfg = await getCfg(a.api);
    c.eq(cfg.ten_giai_dau, CFG_INPUT.ten_giai_dau, 'Tên giải đã lưu');
    c.eq(cfg.mo_ta_giai_dau, CFG_INPUT.mo_ta_giai_dau, 'Mô tả đã lưu');
    c.eq(`${cfg.he_diem}/${cfg.so_giam_dinh}/${cfg.thoi_gian_thi_dau}/${cfg.thoi_gian_nghi}/${cfg.thoi_gian_y_te}/${cfg.thoi_gian_tinh_diem}`, '3/3/90/45/120/1000', 'Giá trị đã lưu');

    // Thoát app → mở lại
    const a2 = await S.A.restart();
    p = a2.page;
    await openCfg(p);
    for (const [k, v] of Object.entries(CFG_INPUT)) c.eq(await p.locator('#' + k).inputValue(), v, `Mở lại – ô ${k}`);
    c.eq(await p.locator('#he_diem').inputValue(), '3', 'Mở lại – hệ điểm');
    c.eq(await p.locator('#so_giam_dinh').inputValue(), '3', 'Mở lại – số giám định');

    // Bảng điểm Đối kháng (vào từ 1 trận)
    const sheet = 'DK-Bảng điểm ' + S.tag;
    const r = await importSheet(a2.api, sheet, [
      ['DK', 'Hạng Cân', 'Loại Trận', 'VĐV Giáp Đỏ', 'Tên CLB Đỏ', 'Quốc kỳ Đỏ', 'VĐV Giáp Xanh', 'Tên CLB Xanh', 'Quốc kỳ Xanh', 'CẤP BẬC'],
      [1, '45kg -Nam', 'VL', 'Bảng Điểm Đỏ', 'CLB BTA A', 'vietnam', 'Bảng Điểm Xanh', 'CLB BTA B', 'vietnam', 'THCS'],
    ]);
    await go(p, '/management/competition-data/' + r.dkId);
    await p.locator('tbody').getByRole('button', { name: 'Vào trận', exact: true }).click();
    await dialog(p).getByRole('button', { name: 'Vào trận' }).click();
    await p.getByText('THỜI GIAN').waitFor({ timeout: 15000 });
    const board = await p.locator('body').innerText();
    c.check(board.toUpperCase().includes(CFG_INPUT.ten_giai_dau.toUpperCase()), 'Bảng điểm không hiện tên giải');
    c.check(/01:30/.test(board), 'Đồng hồ không phải 01:30');
    c.check(/GĐ3/.test(board) && !/GĐ4/.test(board), 'Số giám định trên bảng điểm khác 3');
    c.check(/3 điểm/.test(board) && !/4 điểm/.test(board), 'Số hàng nút điểm khác 3');
    c.check(board.toUpperCase().includes('BẢNG ĐIỂM ĐỎ'), 'Bảng điểm không hiện VĐV đỏ');
    await go(p, '/');
  });

  ui({
    id: 'SET-M-02', title: 'Nhập giá trị không hợp lệ ở Cấu hình hệ thống', kind: 'error', priority: 'P1',
    steps: ['Xoá trống "Thời gian thi đấu" → Lưu', 'Thời gian tính điểm = 0, -5, gõ "abc" → Lưu', 'Thời gian y tế = -5 → Lưu'],
    expected: 'Ô lỗi viền đỏ + thông báo dưới ô, thanh lưu báo số ô lỗi, KHÔNG lưu (cấu hình trên máy giữ nguyên 90s / 1000ms / 120s); ô số không nhận chữ',
  }, async (c, a) => {
    const p = a.page;
    await openCfg(p);
    const before = await getCfg(a.api);
    const field = (id) => p.locator('#' + id);
    const errOf = (id) => field(id).locator('xpath=ancestor::div[contains(@class,"flex-col")][1]').locator('span.text-status-danger');
    const trySave = async () => { await clearToasts(p); await saveCfg(p); await sleep(700); };
    const notSaved = async (label) => {
      const now = await getCfg(a.api);
      c.eq(`${now.thoi_gian_thi_dau}/${now.thoi_gian_tinh_diem}/${now.thoi_gian_y_te}`, `${before.thoi_gian_thi_dau}/${before.thoi_gian_tinh_diem}/${before.thoi_gian_y_te}`, `${label}: cấu hình bị lưu`);
      c.eq((await p.locator('.ant-message-notice').filter({ hasText: 'Đã lưu cấu hình' }).count()), 0, `${label}: vẫn báo lưu thành công`);
    };

    // 1. Trống trường bắt buộc
    await field('thoi_gian_thi_dau').fill('');
    await trySave();
    c.eq(await field('thoi_gian_thi_dau').getAttribute('aria-invalid'), 'true', 'Ô thời gian thi đấu trống không báo lỗi');
    c.check(/bắt buộc/.test(await errOf('thoi_gian_thi_dau').innerText()), 'Thiếu thông báo "bắt buộc" dưới ô');
    c.check(await p.getByText('Còn 1 ô bắt buộc chưa nhập.').isVisible(), 'Thanh lưu không báo ô bắt buộc');
    await notSaved('Trống thời gian thi đấu');
    await field('thoi_gian_thi_dau').fill(String(before.thoi_gian_thi_dau));

    // 2. Thời gian tính điểm 0 / -5 / chữ
    for (const v of ['0', '-5']) {
      await field('thoi_gian_tinh_diem').fill(v);
      await trySave();
      c.eq(await field('thoi_gian_tinh_diem').getAttribute('aria-invalid'), 'true', `Tính điểm = ${v} không báo lỗi`);
      const msg = await errOf('thoi_gian_tinh_diem').innerText();
      c.check(/không hợp lệ/.test(msg) && /100/.test(msg), `Thông báo lỗi chưa rõ: "${msg}"`);
      c.check(await p.getByText('1 ô có giá trị không hợp lệ.').isVisible(), 'Thanh lưu không báo ô sai giá trị');
      await notSaved(`Tính điểm = ${v}`);
    }
    await field('thoi_gian_tinh_diem').fill('');
    await field('thoi_gian_tinh_diem').click();
    await p.keyboard.type('abc');
    c.eq(await field('thoi_gian_tinh_diem').inputValue(), '', 'Ô số nhận chữ "abc"');
    await trySave();
    c.eq(await field('thoi_gian_tinh_diem').getAttribute('aria-invalid'), 'true', 'Ô tính điểm rỗng sau khi gõ chữ không báo lỗi');
    await notSaved('Tính điểm = "abc"');
    await field('thoi_gian_tinh_diem').fill(String(before.thoi_gian_tinh_diem));

    // 3. Thời gian y tế âm
    await field('thoi_gian_y_te').fill('-5');
    await trySave();
    c.eq(await field('thoi_gian_y_te').getAttribute('aria-invalid'), 'true', 'Y tế âm không báo lỗi');
    c.check(/không hợp lệ/.test(await errOf('thoi_gian_y_te').innerText()), 'Thiếu thông báo lỗi y tế');
    await notSaved('Y tế = -5');

    // Huỷ thay đổi → form trở lại giá trị đã lưu
    await btn(p, 'Huỷ thay đổi').click();
    c.eq(await field('thoi_gian_y_te').inputValue(), minSec(before.thoi_gian_y_te), 'Huỷ thay đổi không khôi phục');

    // 4. Phút:giây sai (giây ≥ 60)
    await field('thoi_gian_nghi').fill('1:75');
    await trySave();
    c.eq(await field('thoi_gian_nghi').getAttribute('aria-invalid'), 'true', 'Nghỉ = 1:75 không báo lỗi');
    c.check(/phút:giây/.test(await errOf('thoi_gian_nghi').innerText()), 'Thiếu hướng dẫn nhập phút:giây');
    await notSaved('Nghỉ = 1:75');
    await btn(p, 'Huỷ thay đổi').click();
  });

  ui({
    id: 'SET-M-02-LOGO', title: 'Logo bảng điểm lưu cùng nút "Lưu cấu hình"', kind: 'happy', priority: 'P2',
    steps: ['Thêm logo bằng đường dẫn', 'Huỷ thay đổi', 'Thêm lại → Lưu cấu hình', 'Xoá logo vừa thêm → Lưu cấu hình'],
    expected: 'Thêm logo chỉ là nháp (nhãn "Mới · chưa lưu", thanh lưu báo thay đổi, server chưa có); Huỷ bỏ nháp; Lưu mới ghi lên server; xoá + Lưu thì gỡ khỏi server (Figma M7)',
  }, async (c, a) => {
    const p = a.page;
    const URL_ = `https://example.com/e2e-logo-${S.tag}.png`;
    const logos = async () => ((await a.api.get('/config/logos')).body?.data || []).map((l) => l.url);
    await openCfg(p);
    const add = async () => {
      await btn(p, 'Nhập URL').click().catch(() => {});
      await p.locator('#cfg-logo-url').fill(URL_);
      await p.locator('#cfg-logo-url').locator('xpath=..').getByRole('button').click();
    };
    await add();
    c.check(await p.getByText('Mới · chưa lưu').first().isVisible(), 'Không có nhãn "Mới · chưa lưu"');
    c.check(!(await logos()).includes(URL_), 'Logo đã ghi lên server trước khi Lưu');
    await btn(p, 'Huỷ thay đổi').click();
    await sleep(300);
    c.eq(await p.getByText('Mới · chưa lưu').count(), 0, 'Huỷ thay đổi không bỏ logo nháp');
    await add();
    await saveCfg(p);
    await toast(p, 'Đã lưu cấu hình');
    await waitFor(async () => (await logos()).includes(URL_), { timeout: 8000, label: 'logo lên server' }).catch(() => {});
    c.check((await logos()).includes(URL_), 'Lưu cấu hình không ghi logo');
    const item = p.getByTestId('cfg-logo-item').filter({ hasText: URL_ });
    await item.getByRole('button', { name: /Xoá|Xóa|Delete/ }).click();
    await p.locator('.ant-modal, [role="dialog"]').getByRole('button', { name: /Xoá|Xóa/ }).last().click();
    c.check((await logos()).includes(URL_), 'Xoá logo ghi lên server trước khi Lưu');
    await saveCfg(p);
    await waitFor(async () => !(await logos()).includes(URL_), { timeout: 8000, label: 'logo bị gỡ' }).catch(() => {});
    c.check(!(await logos()).includes(URL_), 'Lưu cấu hình không gỡ logo đã xoá');
  });

  // ════════════════════════ 20 · Nhập Excel ════════════════════════
  const DK_HEAD = ['DK', 'Hạng Cân', 'Loại Trận', 'VĐV Giáp Đỏ', 'Tên CLB Đỏ', 'Quốc kỳ Đỏ', 'VĐV Giáp Xanh', 'Tên CLB Xanh', 'Quốc kỳ Xanh', 'CẤP BẬC'];
  S.names = { dk: `DK-UI ${S.tag}`, dol: `DOL-UI ${S.tag}`, sol: `SOL-UI ${S.tag}`, von: `VON-UI ${S.tag}`, ref: `REF-UI ${S.tag}` };
  /** 8 trận: 4 vòng loại, 2 bán kết (win.1–4), chung kết (win.5/6), 1 trận hạng cân khác */
  const dkRows = (rename = {}) => {
    const n = (s) => rename[s] || s;
    return [
      [1, '45kg -Nam', 'VL', n('Đỏ Một'), 'CLB BTA A', 'vietnam', n('Xanh Một'), 'CLB BTA B', 'vietnam', 'THCS'],
      [2, '45kg -Nam', 'VL', n('Đỏ Hai'), 'CLB BTA C', 'vietnam', n('Xanh Hai'), 'CLB BTA D', 'vietnam', 'THCS'],
      [3, '45kg -Nam', 'VL', n('Đỏ Ba'), 'CLB BTA A', 'vietnam', n('Xanh Ba'), 'CLB BTA C', 'vietnam', 'THCS'],
      [4, '45kg -Nam', 'VL', n('Đỏ Bốn'), 'CLB BTA B', 'vietnam', n('Xanh Bốn'), 'CLB BTA D', 'vietnam', 'THCS'],
      [5, '45kg -Nam', 'BK', 'win.1', null, 'vietnam', 'win.2', null, 'vietnam', 'THCS'],
      [6, '45kg -Nam', 'BK', 'win.3', null, 'vietnam', 'win.4', null, 'vietnam', 'THCS'],
      [7, '45kg -Nam', 'CK', 'win.5', null, 'vietnam', 'win.6', null, 'vietnam', 'THCS'],
      [8, '42kg -Nữ', 'CK', n('Nữ Đỏ'), 'CLB BTA A', 'vietnam', n('Nữ Xanh'), 'CLB BTA B', 'vietnam', 'THCS'],
    ];
  };
  const dolRows = (rename = {}) => [1, 2, 3].map((i) => [i, 'DOL', rename[`Quyền ${i}`] || `Quyền ${i}`, `P. Đơn vị ${i}`, 'Thập tự quyền Nam']);
  const solRows = () => [[1, 'SOL', 'Song A1', 'P. An Lạc', 'Song luyện 1'], [null, 'SOL', 'Song A2', 'P. An Lạc', null], [2, 'SOL', 'Song B1', 'P. Tân Tạo', 'Song luyện 1'], [null, 'SOL', 'Song B2', 'P. Tân Tạo', null]];
  const vonRows = () => [[1, 'VON', 'P. An Lạc', 'Nhạc 1', 'Võ nhạc', 3], [null, null, null, 'Nhạc 2', null, null], [null, null, null, 'Nhạc 3', null, null]];
  const refRows = () => [
    [1, `GĐ Một ${S.tag}`, 'HCM', 'VIETNAM', 'X', 'X', 'X', null, null, null, null, 'X', null],
    [2, `GĐ Hai ${S.tag}`, 'HÀ NỘI', 'VIETNAM', 'X', 'X', 'X', null, null, null, null, null, 'X'],
    [3, `GĐ Ba ${S.tag}`, 'ĐÀ NẴNG', 'VIETNAM', 'X', 'X', 'X', null, null, null, null, null, null],
  ];

  /** Bước nhập Excel trên giao diện: chọn file → (chọn sheet) → xác nhận → nhập → chờ kết quả. Trả text bảng kết quả */
  const importViaUi = async (p, file, { check = [], expectN } = {}) => {
    await openCM(p);
    await btn(p, 'Nhập từ Excel').click();
    await p.locator('#cm-import-file').setInputFiles(file);
    await p.getByText('Chọn sheet cần nhập').waitFor({ timeout: 20000 });
    for (const name of check) await p.getByRole('checkbox', { name, exact: true }).check();
    await btn(p, 'Tiếp tục xác nhận').click();
    await btn(p, `Nhập ${expectN} sheet`).click();
    await p.getByText(/Đã nhập \d+\/\d+ nội dung vào dữ liệu\./).waitFor({ timeout: 60000 });
    return p.locator('table').first().innerText();
  };

  ui({
    id: 'SET-M-03', title: 'Tải file Excel mẫu và nhập giải đầy đủ', kind: 'happy', priority: 'P0',
    steps: ['Giải & nội dung → Nhập từ Excel → "Tải file mẫu Excel" (file tải về thật)', 'Điền vào file mẫu: sheet DK 8 trận (có win.N), DOL, SOL, VON, REF; giữ sheet SKIP-Master và 1 sheet HC', 'Chọn file → kiểm tra → tích thêm sheet REF → Tiếp tục xác nhận → Nhập 5 sheet', 'Về danh sách nội dung'],
    expected: 'File mẫu tải về có đủ sheet DK/DOL/SOL/VON/REF; bước kiểm tra không liệt kê sheet SKIP/HC; kết quả từng sheet: DK 8 mục, DOL 3, SOL 2 đội, VON 1 đội, REF 3; danh sách nội dung có đủ 4 nội dung; dữ liệu trên máy đúng (8 trận, win.N giữ nguyên)',
  }, async (c, a) => {
    const p = a.page;
    await openCM(p);
    await btn(p, 'Nhập từ Excel').click();
    const dl = await expectDownload(a, () => p.getByText('Tải file mẫu Excel').click());
    c.eq(dl.name, 'FILE_DIGISPORTS_TEMPLATE.xlsx', 'Tên file mẫu');
    const names = await readSheetNames(dl.file);
    const codes = new Set();
    for (const n of names) codes.add(String((await readXlsxFile(dl.file, { sheet: n }))[0]?.[0] || '').toUpperCase());
    for (const k of ['DK', 'DOL', 'SOL', 'VON', 'REF']) c.check(codes.has(k), `File mẫu thiếu sheet ${k}`);
    // Điền vào chính file mẫu: giữ dòng tiêu đề của mẫu, thay dữ liệu
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(dl.file);
    const header = (code) => {
      const ws = wb.worksheets.find((w) => String(w.getRow(1).getCell(1).value || '').toUpperCase() === code);
      return ws.getRow(1).values.slice(1);
    };
    const out = {
      [S.names.dk]: [header('DK'), ...dkRows()],
      [S.names.dol]: [header('DOL'), ...dolRows()],
      [S.names.sol]: [header('SOL'), ...solRows()],
      [S.names.von]: [header('VON'), ...vonRows()],
      [S.names.ref]: [header('REF'), ...refRows()],
    };
    const keep = wb.worksheets.filter((w) => w.name === 'SKIP-Master' || w.name.startsWith('HC')).slice(0, 2);
    for (const w of keep) out[w.name] = w.getSheetValues().slice(1).map((r) => (Array.isArray(r) ? r.slice(1) : []));
    S.importFile = writeTmp(S.A, `giai-${S.tag}.xlsx`, await workbookBuffer(out));
    const refBefore = (await referees(a.api)).length;

    await btn(p, 'Đổi file').click().catch(() => {});
    await p.locator('#cm-import-file').setInputFiles(S.importFile);
    await p.getByText('Chọn sheet cần nhập').waitFor({ timeout: 20000 });
    const panel = await p.locator('section[aria-labelledby="cm-sheets-h"]').innerText();
    for (const n of Object.values(S.names)) c.check(panel.includes(n), `Bước kiểm tra thiếu sheet ${n}`);
    c.check(!panel.includes('SKIP-Master') && !/\bHC-/.test(panel), 'Sheet SKIP/HC bị liệt kê để nhập như nội dung thường');
    c.eq(await p.getByRole('checkbox', { name: S.names.ref, exact: true }).isChecked(), false, 'Sheet REF không được chọn sẵn');
    await p.getByRole('checkbox', { name: S.names.ref, exact: true }).check();
    await btn(p, 'Tiếp tục xác nhận').click();
    await btn(p, 'Nhập 5 sheet').click();
    await p.getByText('Đã nhập 5/5 nội dung vào dữ liệu.').waitFor({ timeout: 60000 });
    await toast(p, 'Đã nhập 5 nội dung');
    const rowText = async (n) => p.locator('tr').filter({ hasText: n }).first().innerText();
    for (const [n, cnt] of [[S.names.dk, 8], [S.names.dol, 3], [S.names.sol, 2], [S.names.von, 1], [S.names.ref, 3]]) {
      c.check((await rowText(n)).includes(`Đã nhập ${cnt} mục`), `Kết quả sheet ${n}: "${(await rowText(n)).replace(/\s+/g, ' ')}" (cần ${cnt} mục)`);
    }
    await btn(p, 'Về danh sách nội dung').click();
    await p.locator('#cm-search').waitFor();
    const list = await p.locator('main').innerText();
    for (const n of [S.names.dk, S.names.dol, S.names.sol, S.names.von]) c.check(list.includes(n), `Danh sách nội dung thiếu ${n}`);
    // Dữ liệu trên máy
    const [dk] = await dkByName(a.api, S.names.dk);
    const ms = await matchesOf(a.api, dk.id);
    c.eq(ms.length, 8, 'Số trận DK');
    c.eq(parse(dk.data)[7][3], 'win.5', 'win.N trong sheet');
    c.eq((await teamsOf(a.api, (await dkByName(a.api, S.names.sol))[0].id)).length, 2, 'Số đội SOL');
    c.eq((await teamsOf(a.api, (await dkByName(a.api, S.names.von))[0].id))[0]?.athletes?.length, 3, 'Số VĐV đội Võ nhạc');
    c.eq((await referees(a.api)).length - refBefore, 3, 'Số giám định thêm');
    c.eq((await listDk(a.api)).filter((x) => /SKIP|^HC/.test(x.sheet_name)).length, 0, 'Sheet SKIP/HC bị nhập');
  });

  ui({
    id: 'SET-M-04-A', title: 'Nhập Excel lỗi: sai định dạng, file hỏng, ô A1 không hợp lệ, thiếu tên VĐV', kind: 'error', priority: 'P1',
    steps: ['Chọn file .csv đổi đuôi .xlsx', 'Chọn file .xlsx bị cắt dở (hỏng)', 'File có sheet A1="ABC" và sheet DK có 2 dòng thiếu tên VĐV đỏ/xanh → xem kiểm tra → bỏ chọn sheet DK', '(Còn làm tay: nhập file đang mở trong Excel trên Windows)'],
    expected: 'File sai/hỏng: báo "Lỗi khi đọc file Excel", vẫn ở bước chọn file; sheet ABC: "Bỏ qua – Không nhận ra định dạng (ABC)", không chọn được; sheet DK: "2 dòng cần xem", dòng thiếu tên tô cảnh báo "Thiếu dữ liệu cơ bản"; không có nội dung nào được tạo; app không treo',
  }, async (c, a) => {
    const p = a.page;
    const before = (await listDk(a.api)).length;
    for (const [label, file] of [
      ['csv đổi đuôi', writeTmp(S.A, 'sai-dinh-dang.xlsx', Buffer.from('DK,Hạng cân,Loại\n1,45kg,VL\n', 'utf8'))],
      ['xlsx hỏng', writeTmp(S.A, 'hong.xlsx', fs.readFileSync(S.importFile).subarray(0, 1500))],
    ]) {
      await openCM(p);
      await btn(p, 'Nhập từ Excel').click();
      await clearToasts(p);
      await p.locator('#cm-import-file').setInputFiles(file);
      await toast(p, 'Lỗi khi đọc file Excel');
      c.check(await p.getByText('Kéo thả file Excel vào đây hoặc bấm để chọn').isVisible(), `${label}: không quay về bước chọn file`);
    }
    const bad = writeTmp(S.A, `loi-${S.tag}.xlsx`, await workbookBuffer({
      'ABC-Lạ': [['ABC', 'Cột'], [1, 'x']],
      'DK-Thiếu tên': [DK_HEAD, [1, '45kg', 'VL', 'Có Tên', 'CLB', 'vn', null, 'CLB BTA B', 'vn', 'X'], [2, '45kg', 'VL', null, 'CLB', 'vn', 'Xanh', 'CLB BTA B', 'vn', 'X'], [3, '45kg', 'VL', 'Đỏ', 'CLB', 'vn', 'Xanh', 'CLB BTA B', 'vn', 'X']],
    }));
    await openCM(p);
    await btn(p, 'Nhập từ Excel').click();
    await p.locator('#cm-import-file').setInputFiles(bad);
    await p.getByText('Chọn sheet cần nhập').waitFor({ timeout: 20000 });
    const panel = await p.locator('section[aria-labelledby="cm-sheets-h"]').innerText();
    c.check(panel.includes('Không nhận ra định dạng (ABC)') && panel.includes('Bỏ qua'), 'Sheet ABC không báo "Bỏ qua – không nhận ra định dạng"');
    c.eq(await p.getByRole('checkbox', { name: 'ABC-Lạ', exact: true }).isDisabled(), true, 'Sheet ABC vẫn chọn được');
    c.check(panel.includes('2 dòng cần xem'), 'Sheet DK thiếu tên không báo "2 dòng cần xem"');
    await p.getByRole('button', { name: /DK-Thiếu tên/ }).click();
    c.eq(await p.getByText('Thiếu dữ liệu cơ bản').count(), 2, 'Số dòng tô cảnh báo thiếu tên');
    c.check(await p.getByText('1 sheet có dòng cần xem lại').isVisible(), 'Thanh xác nhận không cảnh báo sheet có dòng thiếu');
    await p.getByRole('checkbox', { name: 'DK-Thiếu tên', exact: true }).uncheck();
    c.eq(await btn(p, 'Tiếp tục xác nhận').isDisabled(), true, 'Không còn sheet hợp lệ nhưng vẫn cho tiếp tục');
    await btn(p, 'Quay lại').click();
    c.eq((await listDk(a.api)).length, before, 'Có nội dung rác được tạo');
    c.eq(a.errors.length, 0, 'Lỗi JS trên trang: ' + a.errors.join(' | '));
  });

  ui({
    id: 'SET-M-05', title: 'Nhập lại cùng file (ghi đè) và xoá nội dung', kind: 'happy', priority: 'P1',
    steps: ['Sửa vài tên VĐV trong file (DK, DOL) → nhập lại 2 sheet đó', 'Danh sách nội dung: ⋯ → Xóa nội dung DK → Hủy (không xoá) → Xóa lại → xác nhận', 'Xóa nội dung Song luyện (Quyền)'],
    expected: 'Bước kiểm tra báo "Ghi đè", xác nhận ghi "Thay thế nội dung cùng tên"; sau nhập vẫn 1 nội dung mỗi tên, 8 trận / 3 VĐV với tên mới; xoá có hộp xác nhận, Hủy thì còn; xác nhận → "Xóa dữ liệu thành công!", trận/đội của nội dung không còn',
  }, async (c, a) => {
    const p = a.page;
    const file = writeTmp(S.A, `giai-sua-${S.tag}.xlsx`, await workbookBuffer({
      [S.names.dk]: [DK_HEAD, ...dkRows({ 'Đỏ Một': 'Đỏ Một Sửa', 'Xanh Bốn': 'Xanh Bốn Sửa' })],
      [S.names.dol]: [['DOL', 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi'], ...dolRows({ 'Quyền 2': 'Quyền Hai Sửa' })],
    }));
    await openCM(p);
    await btn(p, 'Nhập từ Excel').click();
    await p.locator('#cm-import-file').setInputFiles(file);
    await p.getByText('Chọn sheet cần nhập').waitFor({ timeout: 20000 });
    const panel = await p.locator('section[aria-labelledby="cm-sheets-h"]').innerText();
    c.eq((panel.match(/Ghi đè/g) || []).length, 2, 'Số sheet báo "Ghi đè"');
    await btn(p, 'Tiếp tục xác nhận').click();
    c.eq(await p.getByText(/Thay nội dung .+ đã có – xoá \d+ trận \/ lượt chưa thi của nó/).count(), 2, 'Bước xác nhận không báo thay thế');
    await btn(p, 'Nhập 2 sheet').click();
    await p.getByText('Đã nhập 2/2 nội dung vào dữ liệu.').waitFor({ timeout: 60000 });
    const dks = await dkByName(a.api, S.names.dk);
    c.eq(dks.length, 1, 'Nội dung DK bị nhân đôi');
    const ms = await matchesOf(a.api, dks[0].id);
    c.eq(ms.length, 8, 'Số trận sau khi ghi đè');
    c.check(ms.some((m) => m.red_name === 'Đỏ Một Sửa') && ms.some((m) => m.blue_name === 'Xanh Bốn Sửa') && !ms.some((m) => m.red_name === 'Đỏ Một'), 'Tên VĐV chưa cập nhật');
    const dols = await dkByName(a.api, S.names.dol);
    c.eq(dols.length, 1, 'Nội dung DOL bị nhân đôi');
    const tms = await teamsOf(a.api, dols[0].id);
    c.eq(tms.length, 3, 'Số VĐV DOL');
    c.check(tms.some((x) => x.athletes?.[0]?.athlete_name === 'Quyền Hai Sửa'), 'Tên VĐV DOL chưa cập nhật');

    // Xoá nội dung (có xác nhận)
    const del = async (name, confirm) => {
      await openCM(p);
      await p.locator('#cm-search').fill(name);
      const row = p.locator('tr').filter({ hasText: name }).first();
      await row.getByRole('button', { name: 'Thao tác khác' }).click();
      await p.getByRole('menuitem', { name: 'Xóa' }).click();
      const dlg = await openDialog(p, 'Bạn có chắc chắn muốn xóa dữ liệu này?');
      await dlg.getByRole('button', { name: confirm ? 'Xóa' : 'Hủy', exact: true }).click();
    };
    await del(S.names.dk, false);
    await sleep(500);
    c.eq((await dkByName(a.api, S.names.dk)).length, 1, 'Bấm Hủy vẫn xoá nội dung');
    for (const [name, kind] of [[S.names.dk, 'dk'], [S.names.sol, 'sol']]) {
      const [x] = await dkByName(a.api, name);
      await clearToasts(p);
      await del(name, true);
      await toast(p, 'Xóa dữ liệu thành công!');
      c.eq((await dkByName(a.api, name)).length, 0, `Nội dung ${name} còn sau khi xoá`);
      if (kind === 'dk') c.eq((await matchesOf(a.api, x.id)).length, 0, 'Trận của nội dung DK còn');
      else c.eq((await teamsOf(a.api, x.id)).length, 0, 'Đội của nội dung Quyền còn');
      await p.locator('#cm-search').fill('');
      c.check(!(await p.locator('main').innerText()).includes(name), `Danh sách vẫn hiện ${name}`);
    }
  });

  // ════════════════════════ 20 · Bốc thăm / ghép nhánh ════════════════════════
  ui({
    id: 'SET-M-06', title: 'Bốc thăm/ghép cặp (tab HC) và đánh lại số trận', kind: 'happy', priority: 'P1',
    steps: ['Tạo sơ đồ tự động → chọn file có 2 sheet HC: 45kg (5 VĐV, ưu tiên 1 và 2), 50kg (9 VĐV) + 1 sheet DK', 'Chọn hạng cân → Xác nhận & xem trước → Tiếp tục → Tiếp tục → đặt tên → Tiến hành lưu', 'Mở danh sách trận của nội dung vừa tạo'],
    expected: 'Bước chọn chỉ có 2 sheet HC; xem trước đúng số VĐV/số trận; lưu báo thành công; nội dung HC_AUTO_<tên> có 12 trận đánh số liên tục 1..12, đúng thuật toán sơ đồ (server/shared/bracket.js), win.N chỉ trỏ trận trước, hạt giống ưu tiên 1 và 2 được miễn đấu vòng 1 và ở hai nhánh; danh sách trận ≥10 trận sắp đúng thứ tự 1..12',
  }, async (c, a) => {
    const p = a.page;
    const HC_HEAD = ['STT', 'HẠNG CÂN', 'NHÓM THI', 'HỌ TÊN', 'ĐƠN VỊ', 'NĂM SINH', 'THỨ TỰ ƯU TIÊN'];
    const hc45 = [HC_HEAD, ...['A Một', 'B Hai', 'C Ba', 'D Bốn', 'E Năm'].map((n, i) => [i + 1, '45KG - NAM', 1, n, `CLB BTA ${i + 1}`, 2010, i === 0 ? 1 : i === 1 ? 2 : null])];
    const hc50 = [HC_HEAD, ...Array.from({ length: 9 }, (_, i) => [i + 1, '50KG - NAM', 1, `VĐV 50kg ${i + 1}`, `CLB BTA ${(i % 3) + 1}`, 2009, null])];
    const sheets = { 'HC-45kg': hc45, 'HC-50kg': hc50, 'DK-Khác': [DK_HEAD, ...dkRows().slice(0, 1)] };
    const file = writeTmp(S.A, `hc-${S.tag}.xlsx`, await workbookBuffer(sheets));
    // Sơ đồ mong đợi = đúng các bước của BracketMergeTab trên bộ tạo dùng chung
    const exp = bracket.mergeSheetMatches(['HC-45kg', 'HC-50kg'].map((n) => {
      const ath = bracket.athletesFromHCRows(n, sheets[n]);
      return { sheetName: n, matches: bracket.generateKnockoutMatches(ath, bracket.DEFAULT_BYE_POSITION), weight: bracket.sheetWeight(n, ath) };
    }));
    // Màn "Tạo sơ đồ gộp từ Excel" (bản cũ "Tạo sơ đồ tự động"); nút Bốc thăm ở M2 nay mở màn bốc thăm trong app (D1)
    await openCM(p);
    await go(p, CM + '?view=bracket');
    await p.locator('#bm-file').setInputFiles(file);
    await btn(p, 'Xác Nhận & Xem Trước Bracket').waitFor({ timeout: 15000 });
    const step2 = await p.locator('main').innerText();
    c.check(step2.includes('HC-45kg') && step2.includes('HC-50kg') && !step2.includes('DK-Khác'), 'Bước chọn hạng cân liệt kê sai sheet');
    await btn(p, 'Xác Nhận & Xem Trước Bracket').click();
    await btn(p, 'Tiếp Tục: Kéo Thả Trộn Bảng').waitFor({ timeout: 15000 });
    const step3 = (await p.locator('main').innerText()).replace(/\s+/g, ' ');
    c.check(/VĐV Tham Gia: 5 · Số trận thi đấu: 4/.test(step3), 'Xem trước 45kg không phải 5 VĐV / 4 trận');
    c.check(/VĐV Tham Gia: 9 · Số trận thi đấu: 8/.test(step3), 'Xem trước 50kg không phải 9 VĐV / 8 trận');
    await btn(p, 'Tiếp Tục: Kéo Thả Trộn Bảng').click();
    await btn(p, 'Tiếp tục', { exact: true }).click();
    await p.locator('#bm-suffix').fill(`UI ${S.tag}`);
    await clearToasts(p);
    await btn(p, 'Tiến Hành Lưu').click();
    await toast(p, 'Lưu giải đấu gộp thành công');
    const saved = (await listDk(a.api)).find((x) => x.sheet_name.trim() === `HC_AUTO_UI ${S.tag}`);
    c.check(saved, 'Không thấy nội dung HC_AUTO_UI ' + S.tag);
    const ms = (await matchesOf(a.api, saved.id)).sort((x, y) => Number(x.match_no) - Number(y.match_no));
    c.eq(ms.length, 12, 'Số trận');
    c.eq(ms.map((m) => Number(m.match_no)).join(','), Array.from({ length: 12 }, (_, i) => i + 1).join(','), 'Số trận không liên tục');
    c.eq(JSON.stringify(ms.map((m) => [m.red_name, m.blue_name])), JSON.stringify(exp.map((m) => [m.red_name, m.blue_name])), 'Sơ đồ khác thuật toán dùng chung');
    for (const m of ms) for (const s of [m.red_name, m.blue_name]) {
      const w = /^win\.(\d+)$/.exec(s || '');
      if (w) c.check(Number(w[1]) < Number(m.match_no), `Trận ${m.match_no} tham chiếu ${s} không phải trận trước`);
    }
    const firstOf = (name) => ms.find((m) => m.red_name === name || m.blue_name === name);
    const f1 = firstOf('A Một');
    c.check(f1 && /^win\./.test(f1.red_name === 'A Một' ? f1.blue_name : f1.red_name), 'Hạt giống ưu tiên 1 không được miễn đấu vòng 1');
    // 5 VĐV → 3 BYE: hạt giống 1 và 2 đều được miễn đấu vòng 1 (vòng 1 chỉ có 1 trận, giữa 2 VĐV không ưu tiên)
    const r1_45 = bracket.generateKnockoutMatches(bracket.athletesFromHCRows('HC-45kg', hc45), bracket.DEFAULT_BYE_POSITION)
      .filter((m) => !m.isVirtual && m.roundIndex === 1);
    c.eq(r1_45.length, 1, '45kg: số trận vòng 1');
    c.check(r1_45.every((m) => ![m.red_name, m.blue_name].some((n) => n === 'A Một' || n === 'B Hai')), `Hạt giống 1/2 phải được miễn đấu vòng 1: ${JSON.stringify(r1_45.map((m) => [m.red_name, m.blue_name]))}`);
    const f2 = firstOf('B Hai');
    c.check(f2 && Number(f2.match_no) > 1 && f2.red_name !== 'A Một' && f2.blue_name !== 'A Một', `Hạt giống 2 không gặp hạt giống 1 trước chung kết: ${JSON.stringify(f2)}`);
    // Danh sách trận trên giao diện: ≥10 trận vẫn đúng thứ tự
    await go(p, '/management/competition-data/' + saved.id);
    await p.getByText('Hiển thị 1–12 / 12').waitFor({ timeout: 15000 });
    // Số trận: bản ERP bỏ font-mono (dùng tabular-nums) → bám data-testid thay vì class trình bày
    const nums = await p.locator('tbody tr [data-testid="match-no"]').allInnerTexts();
    c.eq(nums.map((x) => x.trim()).join(','), Array.from({ length: 12 }, (_, i) => i + 1).join(','), 'Thứ tự trận trên danh sách');
  });


  // ════════════════════════ 20 · Bốc thăm trong app (Figma D1–D6) ════════════════════════
  const drawList = async (api) => (await api.get('/draw')).body?.data || { contents: [], stats: {} };
  const drawGet = async (api, id) => (await api.get('/draw/' + id)).body?.data;
  const DRW_UNITS = ['CLB BTA', 'CLB BTA Đông', 'CLB BTA', 'CLB BTA Tây', 'CLB BTA Nam', 'CLB BTA Bắc', 'CLB BTA', 'CLB BTA Trung', 'CLB BTA Hưng', 'CLB BTA Thịnh', 'CLB BTA Phát'];
  const DRW_HC = [['STT', 'HẠNG CÂN', 'NHÓM THI', 'HỌ TÊN', 'ĐƠN VỊ', 'NĂM SINH', 'THỨ TỰ ƯU TIÊN'],
    ...DRW_UNITS.map((u, i) => [i + 1, '54KG - NAM', 1, `Bốc ${S.tag} ${String(i + 1).padStart(2, '0')}`, u, 2005, null])];
  const DRW_DOL = [['DOL', 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi'],
    ...['A', 'A', 'B', 'C', 'A', 'D'].map((u, i) => [i + 1, 'DOL', `Quyền ${S.tag} ${i + 1}`, `CLB BTA ${u}`, `Long hổ quyền ${S.tag}`])];
  const DRW_NAME = `54kg ${S.tag}`;

  ui({
    id: 'DRW-UI-01', title: 'Bốc thăm Đối kháng trong app: nhập danh sách, hạt giống, sơ đồ nhánh, tạo trận và khoá (D1–D4)', kind: 'happy', priority: 'P0',
    steps: ['Bốc thăm → Nhập từ Excel: tệp có sheet HC-54kg (11 VĐV, 3 VĐV cùng CLB BTA) và sheet DOL', 'Mở 54kg → hạt giống 1, 2 → Bốc thăm (Enter)', 'Enter → hộp Tạo 10 trận → Tạo trận và khoá sơ đồ'],
    expected: 'D1 có 2 nội dung Chưa bốc thăm; D2 báo quy mô "11 VĐV → sơ đồ 16 · 5 miễn đấu"; D3 có mã lần bốc, sơ đồ đúng thuật toán server/shared/bracket.js trên thứ tự bốc, bốc lại cùng mã ra cùng kết quả, hạt giống 1–2 miễn đấu, 3 VĐV cùng đơn vị không gặp nhau ở vòng đầu; D4 tóm tắt Vòng 1/8 Trận 1–3 … Chung kết Trận 10; sau khi tạo: nội dung HC_AUTO_<tên> có 10 trận khớp sơ đồ, trạng thái Đã tạo 10 trận · đã khoá',
  }, async (c, a) => {
    const p = a.page;
    const file = writeTmp(S.A, `drw-${S.tag}.xlsx`, await workbookBuffer({ [`HC-54kg ${S.tag}`]: DRW_HC, 'DOL-Quyền': DRW_DOL }));
    await go(p, '/');
    await go(p, DRAW);
    await p.getByRole('heading', { name: 'Bốc thăm' }).first().waitFor({ timeout: 15000 });
    await btn(p, 'Nhập từ Excel').click();
    await p.locator('[data-testid=draw-import-file]').setInputFiles(file);
    await p.locator('[data-testid=draw-import-result]').waitFor({ timeout: 15000 });
    c.check(/Đã thêm 2 nội dung/.test(await p.locator('[data-testid=draw-import-result]').innerText()), 'Nhập danh sách không ra 2 nội dung');
    await p.keyboard.press('Escape');
    const L = await drawList(a.api);
    S.drwDk = L.contents.find((x) => x.kind === 'DK' && x.name === DRW_NAME);
    S.drwTeam = L.contents.find((x) => x.kind === 'TEAM' && x.name === `Long hổ quyền ${S.tag}`);
    c.check(S.drwDk && S.drwDk.entry_count === 11 && S.drwDk.status === 'new', 'Thiếu nội dung 54kg / sai số VĐV: ' + JSON.stringify(S.drwDk));
    c.check(S.drwTeam && S.drwTeam.entry_count === 6, 'Thiếu nội dung Quyền / sai số VĐV');
    const row = p.locator('[data-testid=draw-row]').filter({ hasText: DRW_NAME });
    c.check(/Chưa bốc thăm/.test(await row.innerText()), 'D1: trạng thái không phải Chưa bốc thăm');
    await row.getByRole('button', { name: `Bốc thăm: ${DRW_NAME}` }).click();
    await p.locator('[data-testid=draw-scale]').waitFor({ timeout: 15000 });
    c.eq((await p.locator('[data-testid=draw-scale]').innerText()).trim(), '11 VĐV → sơ đồ 16 · 5 miễn đấu', 'Quy mô sơ đồ');
    const names = DRW_HC.slice(1).map((r) => r[3]);
    await p.getByLabel(`Hạt giống của ${names[0]}`, { exact: true }).fill('1');
    await p.getByLabel(`Hạt giống của ${names[1]}`, { exact: true }).fill('2');
    await p.fill('#draw-by', 'Thư ký E2E');
    await p.locator('main h1').first().click();
    await p.keyboard.press('Enter');
    await p.locator('[data-testid=draw-bracket]').waitFor({ timeout: 15000 });
    const d = await drawGet(a.api, S.drwDk.id);
    c.eq(d.status, 'drawn', 'Trạng thái sau bốc');
    c.check(/^[0-9A-F]{4}-[0-9A-F]{4}$/.test(d.draw.code), 'Mã lần bốc sai dạng: ' + d.draw.code);
    c.check((await p.locator('[data-testid=draw-strip]').innerText()).includes(d.draw.code), 'Dải trên không ghi mã lần bốc');
    c.eq(d.draw.by, 'Thư ký E2E', 'Người bốc');
    c.eq(JSON.stringify(d.draw.seeds), '[0,1]', 'Hạt giống');
    // Bốc lại với cùng mã → cùng kết quả (kiểm tra lại khi khiếu nại)
    const again = drawLib.drawKnockout(d.entries, { method: 'random', seeds: { 0: 1, 1: 2 }, byePosition: 'bottom', separateUnits: true, code: d.draw.code });
    c.eq(JSON.stringify(again.order), JSON.stringify(d.draw.order), 'Cùng mã lần bốc không ra cùng thứ tự');
    const athletes = drawLib.knockoutAthletes(d.entries, d.draw);
    const exp = bracket.generateKnockoutMatches(athletes, 'bottom').filter((m) => !m.isVirtual);
    c.eq(exp.length, 10, 'Số trận theo thuật toán');
    const r1 = exp.filter((m) => m.roundIndex === 1);
    c.check(r1.every((m) => ![m.red_name, m.blue_name].some((x) => x === names[0] || x === names[1])), 'Hạt giống 1/2 phải miễn đấu vòng 1');
    const unitOf = (nm) => DRW_UNITS[names.indexOf(nm)];
    c.check(r1.every((m) => unitOf(m.red_name) !== unitOf(m.blue_name)), 'Có cặp vòng 1 cùng đơn vị: ' + JSON.stringify(r1.map((m) => [m.red_name, m.blue_name])));
    // Sơ đồ trên màn = thuật toán (mỗi trận vòng 1 có đúng 2 VĐV)
    const shown = await p.locator('[data-testid=draw-bracket]').innerText();
    for (const m of r1) c.check(shown.includes(m.red_name) && shown.includes(m.blue_name), 'Sơ đồ thiếu VĐV trận ' + m.matchNo);
    c.check(/Thắng trận 10/.test(shown), 'Cột Vô địch không phải Thắng trận 10');
    // D4
    await p.locator('main h1').first().click();
    await p.keyboard.press('Enter');
    await p.locator('[data-testid=draw-create-confirm]').waitFor({ timeout: 10000 });
    const dlg = (await p.getByRole('dialog').innerText()).replace(/\s+/g, ' ');
    c.check(/Tạo 10 trận cho/.test(dlg) && /Vòng 1\/8 Trận 1–3/.test(dlg) && /Chung kết Trận 10/.test(dlg) && /5 VĐV vào thẳng vòng 2/.test(dlg), 'Hộp Tạo trận sai: ' + dlg.slice(0, 300));
    await p.locator('[data-testid=draw-create-confirm]').click();
    await p.locator('[data-testid=draw-open-matches]').waitFor({ timeout: 15000 });
    const d2 = await drawGet(a.api, S.drwDk.id);
    c.eq(d2.status, 'created', 'Trạng thái sau tạo trận');
    const dk = (await listDk(a.api)).find((x) => x.id === d2.competition_dk_id);
    c.eq(dk?.sheet_name, `HC_AUTO_${DRW_NAME}`, 'Tên nội dung đã tạo');
    const ms = (await matchesOf(a.api, d2.competition_dk_id)).sort((x, y) => Number(x.match_no) - Number(y.match_no));
    c.eq(JSON.stringify(ms.map((m) => [m.red_name, m.blue_name])), JSON.stringify(exp.map((m) => [m.red_name, m.blue_name])), 'Trận đã tạo khác sơ đồ');
    c.check(/Đã tạo 10 trận · đã khoá/.test(await p.locator('[data-testid=draw-strip]').innerText()), 'Không báo đã khoá');
    // Tạo lại / bốc lại khi đã khoá bị từ chối ở máy chủ
    c.eq((await a.api.post(`/draw/${S.drwDk.id}/draw`, { method: 'random', reason: 'thử' })).status, 409, 'Bốc lại khi đã tạo trận phải bị chặn');
    c.eq((await a.api.post(`/draw/${S.drwDk.id}/create`, {})).status, 409, 'Tạo trận lần 2 phải bị chặn');
  });

  ui({
    id: 'DRW-UI-02', title: 'Bốc lại phải ghi lý do; huỷ trận chỉ khi chưa trận nào bắt đầu (D3 · D4)', kind: 'error', priority: 'P1',
    steps: ['Trên nội dung đã tạo trận: cho 1 trận bắt đầu → nút Huỷ trận để bốc lại bị khoá', 'Trả trận về chờ → Huỷ trận để bốc lại, chưa ghi lý do / ghi lý do', 'Bốc lại: chưa ghi lý do / ghi lý do'],
    expected: 'Có trận bắt đầu → không huỷ được (API 409); hộp huỷ chưa có lý do thì nút bị khoá; huỷ xong các trận và nội dung bị xoá, sơ đồ mở khoá, lịch sử ghi "Huỷ trận" kèm lý do; bốc lại chưa ghi lý do thì nút bị khoá (API 400), có lý do ra mã lần bốc mới',
  }, async (c, a) => {
    const p = a.page;
    c.check(S.drwDk, 'Cần DRW-UI-01 chạy trước');
    const d = await drawGet(a.api, S.drwDk.id);
    const dkId = d.competition_dk_id;
    const ms = await matchesOf(a.api, dkId);
    await a.api.put(`/competition-match/${ms[0].id}/status`, { status: 'IN' });
    await go(p, '/');
    await go(p, `${DRAW}/${S.drwDk.id}`);
    await p.locator('[data-testid=draw-cancel-matches]').waitFor({ timeout: 15000 });
    c.check(await p.locator('[data-testid=draw-cancel-matches]').isDisabled(), 'Có trận đang đấu mà vẫn huỷ được');
    c.eq((await a.api.post(`/draw/${S.drwDk.id}/cancel`, { reason: 'thử' })).status, 409, 'API huỷ khi có trận bắt đầu');
    await a.api.put(`/competition-match/${ms[0].id}/status`, { status: 'WAI' });
    await go(p, '/');
    await go(p, `${DRAW}/${S.drwDk.id}`);
    await p.locator('[data-testid=draw-cancel-matches]').click();
    await p.locator('[data-testid=draw-cancel-confirm]').waitFor({ timeout: 10000 });
    c.check(await p.locator('[data-testid=draw-cancel-confirm]').isDisabled(), 'Huỷ trận chưa có lý do mà nút vẫn bấm được');
    await p.fill('#draw-cancel-reason', 'Nhập sai hạt giống');
    await p.locator('[data-testid=draw-cancel-confirm]').click();
    await p.locator('[data-testid=draw-create]').waitFor({ timeout: 15000 });
    const d2 = await drawGet(a.api, S.drwDk.id);
    c.eq(d2.status, 'drawn', 'Trạng thái sau huỷ trận');
    c.check(!(await listDk(a.api)).some((x) => x.id === dkId), 'Nội dung đã tạo chưa bị xoá');
    c.eq((await matchesOf(a.api, dkId)).length, 0, 'Còn trận của nội dung đã huỷ');
    c.check(d2.history.some((h) => h.action === 'cancel' && h.reason === 'Nhập sai hạt giống'), 'Lịch sử không ghi huỷ trận + lý do');
    // Bốc lại
    await p.locator('[data-testid=draw-redraw]').click();
    await p.locator('#draw-reason').waitFor({ timeout: 10000 });
    c.check(await p.locator('[data-testid=draw-submit]').isDisabled(), 'Bốc lại chưa ghi lý do mà nút vẫn bấm được');
    c.eq((await a.api.post(`/draw/${S.drwDk.id}/draw`, { method: 'random' })).status, 400, 'API bốc lại không lý do');
    await p.fill('#draw-reason', 'Đại diện đơn vị đề nghị bốc lại');
    await p.locator('[data-testid=draw-submit]').click();
    await p.locator('[data-testid=draw-strip]').waitFor({ timeout: 15000 });
    const d3 = await drawGet(a.api, S.drwDk.id);
    c.check(d3.draw.code !== d2.draw.code, 'Bốc lại không ra mã lần bốc mới');
    c.check(d3.history.some((h) => h.action === 'redraw' && h.reason === 'Đại diện đơn vị đề nghị bốc lại' && h.code === d2.draw.code), 'Lịch sử không ghi lần bốc cũ + lý do');
  });

  ui({
    id: 'DRW-UI-03', title: 'Bốc thứ tự lượt Quyền, tạo lượt và in sơ đồ / thứ tự (D5 · D6)', kind: 'happy', priority: 'P1',
    steps: ['Mở nội dung Quyền → Máy bốc ngẫu nhiên, không để 2 VĐV cùng đơn vị thi liền nhau → Bốc thăm', 'Tạo 6 lượt', 'In (Ctrl P) ở D3 và D5; In sơ đồ / thứ tự ở D1'],
    expected: 'Bảng Lượt 01–06 có số thăm; không 2 VĐV cùng đơn vị liền nhau; tạo lượt ghi 6 lượt đúng thứ tự (match_no 1..6 theo thứ tự bốc) vào nội dung DOL-<tên>; mỗi lần In gọi hộp in, trang in có "Sơ đồ thi đấu · Đối kháng" / "Thứ tự thi" và mã xác thực',
  }, async (c, a) => {
    const p = a.page;
    c.check(S.drwTeam, 'Cần DRW-UI-01 chạy trước');
    await go(p, '/');
    await go(p, `${DRAW}/${S.drwTeam.id}`);
    await p.locator('[data-testid=draw-submit]').waitFor({ timeout: 15000 });
    await p.locator('[data-testid=draw-submit]').click();
    await p.locator('[data-testid=draw-order]').waitFor({ timeout: 15000 });
    const d = await drawGet(a.api, S.drwTeam.id);
    const units = d.draw.order.map((i) => d.entries[i].unit);
    for (let i = 1; i < units.length; i++) c.check(units[i] !== units[i - 1], `Lượt ${i} và ${i + 1} cùng đơn vị: ${units.join(', ')}`);
    const turns = await p.locator('[data-testid=draw-order] tbody tr td:first-child').allInnerTexts();
    c.eq(turns.map((x) => x.trim()).join(','), '01,02,03,04,05,06', 'Cột Lượt');
    await stubPrint(p);
    await p.locator('[data-testid=draw-print]').click();
    await waitFor(async () => (await printCount(p)) === 1, { timeout: 10000, label: 'hộp in D5' });
    c.check(/Thứ tự thi/.test(await p.evaluate(() => document.querySelector('.ds-print-root')?.textContent || '')), 'Trang in thiếu tiêu đề Thứ tự thi');
    await btn(p, 'Tạo 6 lượt').click();
    await p.locator('[data-testid=draw-create-confirm]').click();
    await p.locator('[data-testid=draw-open-matches]').waitFor({ timeout: 15000 });
    const d2 = await drawGet(a.api, S.drwTeam.id);
    const teams = (await teamsOf(a.api, d2.competition_dk_id)).sort((x, y) => Number(x.match_no) - Number(y.match_no));
    c.eq(teams.length, 6, 'Số lượt đã tạo');
    c.eq(JSON.stringify(teams.map((x) => (x.athletes || [])[0]?.athlete_name)), JSON.stringify(d.draw.order.map((i) => d.entries[i].name)), 'Thứ tự lượt khác kết quả bốc');
    c.eq((await listDk(a.api)).find((x) => x.id === d2.competition_dk_id)?.sheet_name, `DOL-Long hổ quyền ${S.tag}`, 'Tên nội dung Quyền đã tạo');
    // In sơ đồ D6 từ D3
    await go(p, '/');
    await go(p, `${DRAW}/${S.drwDk.id}`);
    await p.locator('[data-testid=draw-bracket]').waitFor({ timeout: 15000 });
    await stubPrint(p);
    await p.keyboard.press('Control+p');
    await waitFor(async () => (await printCount(p)) === 1, { timeout: 10000, label: 'hộp in D6' });
    const printed = await p.evaluate(() => document.querySelector('.ds-print-root')?.textContent || '');
    c.check(printed.includes(`Sơ đồ thi đấu · Đối kháng ${DRW_NAME}`) && /Mã xác thực SD-/.test(printed), 'Trang in sơ đồ thiếu tiêu đề / mã xác thực');
    // In tất cả ở D1
    await go(p, DRAW);
    await p.locator('[data-testid=draw-list]').waitFor({ timeout: 15000 });
    await stubPrint(p);
    await p.locator('[data-testid=draw-print-all]').click();
    await waitFor(async () => (await printCount(p)) === 1, { timeout: 15000, label: 'hộp in D1' });
    const pages = await p.evaluate(() => document.querySelectorAll('.ds-print-root .ds-print-page').length);
    c.check(pages >= 2, 'In tất cả phải có ít nhất 2 trang (sơ đồ + thứ tự): ' + pages);
  });

  ui({
    id: 'DRW-UI-04', title: 'Quy tắc hạt giống tắt được, cân thực tế, người bốc + đơn vị chứng kiến, in biên bản bốc thăm (D2 · D3 · D7)', kind: 'happy', priority: 'P1',
    steps: ['Mở 54kg → Bốc lại (ghi lý do) → bỏ "Hạt giống được ưu tiên miễn đấu", nhập cân thực tế 54,6 cho VĐV 1, số đơn vị có đại diện 7 → Bốc lại', 'In biên bản → nhập Thư ký / Tổng trọng tài / Giám sát → Lưu và in'],
    expected: 'HG1, HG2 vẫn ở hai nửa sơ đồ nhưng phải thi vòng 1 (không miễn đấu); sơ đồ trên màn = trận server tạo; cân thực tế lưu 54.6 kg; dải trên ghi "có đại diện 7 đơn vị"; biên bản có tiêu đề, HG1/HG2, vị trí "Trận n · Đỏ/Xanh", mã xác thực BT-, tên người ký; cân ngoài khoảng bị bỏ',
  }, async (c, a) => {
    const p = a.page;
    c.check(S.drwDk, 'Cần DRW-UI-01 chạy trước');
    const names = DRW_HC.slice(1).map((r) => r[3]);
    await go(p, '/');
    await go(p, `${DRAW}/${S.drwDk.id}`);
    await p.locator('[data-testid=draw-redraw]').click();
    await p.locator('#draw-reason').fill('Điều lệ không cho hạt giống miễn đấu');
    await p.locator('#draw-r2').uncheck();
    const w = p.getByLabel(`Cân thực tế của ${names[0]} (kg)`, { exact: true });
    await w.fill('54,6');
    await w.press('Enter');
    await waitFor(async () => (await drawGet(a.api, S.drwDk.id)).settings?.meta?.weighed?.[0] === 54.6, { timeout: 8000, label: 'lưu cân thực tế' });
    await p.fill('#draw-witness', '7');
    await p.locator('[data-testid=draw-submit]').click();
    await waitFor(async () => (await drawGet(a.api, S.drwDk.id)).draw?.layout === 'free', { timeout: 10000, label: 'bốc lại với quy tắc mới' });
    await p.locator('[data-testid=draw-strip]').waitFor({ timeout: 15000 });
    const d = await drawGet(a.api, S.drwDk.id);
    c.eq(d.draw.seedBye, false, 'Quy tắc ưu tiên miễn đấu chưa tắt');
    c.eq(d.draw.witnessUnits, 7, 'Số đơn vị có đại diện');
    c.check((await p.locator('[data-testid=draw-strip]').innerText()).includes('có đại diện 7 đơn vị'), 'Dải trên không ghi số đơn vị có đại diện');
    const athletes = drawLib.knockoutAthletes(d.entries, d.draw);
    const exp = bracket.generateKnockoutMatches(athletes, 'bottom').filter((m) => !m.isVirtual);
    const r1 = exp.filter((m) => m.roundIndex === 1);
    const seedMatch = (nm) => r1.findIndex((m) => m.red_name === nm || m.blue_name === nm);
    c.check(seedMatch(names[0]) >= 0 && seedMatch(names[1]) >= 0, 'Tắt ưu tiên miễn đấu mà hạt giống vẫn miễn đấu vòng 1');
    const tree = drawLib.bracketTree(athletes, 'bottom');
    const half = tree.rounds[0].slots.length / 2;
    const slotOf = (nm) => tree.rounds[0].slots.findIndex((s) => [s.red, s.blue, s.side].some((x) => x?.athlete?.name === nm));
    c.check((slotOf(names[0]) < half) !== (slotOf(names[1]) < half), 'HG1, HG2 phải ở hai nửa sơ đồ');
    const shown = await p.locator('[data-testid=draw-bracket]').innerText();
    for (const m of r1) c.check(shown.includes(m.red_name) && shown.includes(m.blue_name), 'Sơ đồ thiếu VĐV trận ' + m.matchNo);
    c.check(/HG1/.test(shown) && /HG2/.test(shown), 'Sơ đồ không gắn nhãn HG1 / HG2');
    // Biên bản D7
    await stubPrint(p);
    await p.locator('[data-testid=draw-print-record]').click();
    await p.locator('#draw-rec-secretary').fill('Thư ký E2E');
    await p.locator('#draw-rec-referee').fill('Tổng trọng tài E2E');
    await p.locator('#draw-rec-supervisor').fill('Giám sát E2E');
    await p.locator('[data-testid=draw-record-confirm]').click();
    await waitFor(async () => (await printCount(p)) === 1, { timeout: 10000, label: 'hộp in biên bản' });
    const rec = await p.evaluate(() => document.querySelector('[data-testid=draw-record]')?.textContent || '');
    c.check(/Biên bản bốc thăm/.test(rec) && /Mã xác thực BT-/.test(rec), 'Biên bản thiếu tiêu đề / mã xác thực');
    c.check(rec.includes('HG1') && rec.includes('HG2') && /Trận \d+ · (Đỏ|Xanh)/.test(rec), 'Biên bản thiếu hạt giống / vị trí trên sơ đồ');
    c.check(['Thư ký E2E', 'Tổng trọng tài E2E', 'Giám sát E2E'].every((x) => rec.includes(x)), 'Biên bản thiếu tên người ký');
    c.check(rec.includes(d.draw.code), 'Biên bản thiếu mã lần bốc');
    const m = (await drawGet(a.api, S.drwDk.id)).settings.meta;
    c.eq(m.secretary, 'Thư ký E2E', 'Lưu tên thư ký');
    // Cân ngoài khoảng hợp lệ bị bỏ
    const bad = await a.api.put(`/draw/${S.drwDk.id}/meta`, { weighed: { 0: 500 } });
    c.check(bad.status === 200 && bad.body?.data?.settings?.meta?.weighed?.[0] === undefined, 'Cân 500 kg không bị bỏ');
  });

  // ════════════════════════ 20 · Giám định ════════════════════════
  ui({
    id: 'SET-M-07-A', title: 'Quản lý giám định và phân công hội đồng', kind: 'happy', priority: 'P1',
    steps: ['Giải & nội dung → Trọng tài: Thêm trọng tài (GĐ1–3, TT máy) → Sửa tên + bật GĐ4 → bấm ô GĐ5 trong bảng → Tìm kiếm → Xóa', 'Mở nội dung DK → Phân bổ giám định: chọn GĐ1–GĐ3, TT máy, TT sân → Lưu phân bổ → mở lại', '(Còn làm tay: biên bản trận in tên hội đồng – biên bản hiện chưa có tên hội đồng)'],
    expected: 'Thêm/sửa/xoá báo thành công và dữ liệu đúng (vai trò r1..r5, máy); tìm kiếm chỉ còn dòng khớp; xoá có xác nhận; phân bổ lưu thành công, mở lại vẫn đúng người, dữ liệu nội dung có referrers đúng vai trò',
  }, async (c, a) => {
    const p = a.page;
    await a.api.post('/config/update-config-system', { so_giam_dinh: '3' });
    const name = `Trọng Tài UI ${S.tag}`;
    await openCM(p);
    await btn(p, 'Trọng tài').click();
    await btn(p, 'Thêm trọng tài').click();
    await p.locator('#ref-full-name').fill(name);
    await p.locator('#ref-unit').fill('CLB BTA Kiểm thử');
    await p.locator('#ref-country').fill('VIỆT NAM');
    for (const n of [1, 2, 3]) await p.locator(`#ref-seat-${n}`).check();
    await p.locator('#ref-machine').check();
    await clearToasts(p);
    await p.getByRole('dialog').getByRole('button', { name: /^Thêm trọng tài/ }).click();
    await toast(p, 'Thêm trọng tài thành công!');
    let me = (await referees(a.api)).find((r) => r.full_name === name);
    c.check(me, 'Không thấy trọng tài vừa thêm');
    c.eq(`${me.r1}${me.r2}${me.r3}${me.r4}${me.is_ref_machine}${me.is_ref_court}`, '111010', 'Vai trò sau khi thêm');
    const row = () => p.locator('tr').filter({ hasText: name }).first();
    await row().waitFor();
    // Sửa
    await row().getByRole('button', { name: 'Sửa' }).click();
    await p.locator('#ref-full-name').fill(name + ' Sửa');
    await p.locator('#ref-seat-4').check();
    await clearToasts(p);
    await p.getByRole('dialog').getByRole('button', { name: /^Lưu thay đổi/ }).click();
    await toast(p, 'Cập nhật trọng tài thành công!');
    me = (await referees(a.api)).find((r) => r.id === me.id);
    c.eq(me.full_name, name + ' Sửa', 'Tên sau khi sửa');
    c.eq(me.r4, 1, 'GĐ4 sau khi sửa');
    // Bấm ô vai trò trong bảng
    await row().getByTitle(/Vị trí giám định 5/).click();
    await waitFor(async () => (await referees(a.api)).find((r) => r.id === me.id)?.r5 === 1, { timeout: 8000, label: 'bật GĐ5 từ bảng' });
    // Tìm kiếm
    await p.locator('#cm-ref-search').fill(`UI ${S.tag} Sửa`);
    await waitFor(async () => (await p.locator('tbody tr').count()) === 1, { timeout: 8000, label: 'kết quả tìm kiếm 1 dòng' });
    await p.locator('#cm-ref-search').fill('');
    await waitFor(async () => (await p.locator('tbody tr').count()) > 1, { timeout: 8000, label: 'bỏ tìm kiếm' });
    // Xoá
    await row().getByRole('button', { name: /^Xóa / }).click();
    const dlg = await openDialog(p, 'Bạn có chắc chắn muốn xóa trọng tài này?');
    await clearToasts(p);
    await dlg.getByRole('button', { name: 'Xóa', exact: true }).click();
    await toast(p, 'Xóa trọng tài thành công!');
    c.check(!(await referees(a.api)).some((r) => r.id === me.id), 'Trọng tài chưa bị xoá');

    // Phân bổ hội đồng cho 1 nội dung DK
    const refs = await referees(a.api);
    const byName = (n) => refs.find((r) => r.full_name === n);
    const [g1, g2, g3] = [`GĐ Một ${S.tag}`, `GĐ Hai ${S.tag}`, `GĐ Ba ${S.tag}`].map(byName);
    c.check(g1 && g2 && g3, 'Thiếu giám định nhập từ Excel (SET-M-03)');
    const sheet = `DK-Hội đồng ${S.tag}`;
    const r = await importSheet(a.api, sheet, [DK_HEAD, ...dkRows().slice(0, 2)]);
    S.councilDk = r.dkId;
    await go(p, '/management/competition-data/' + r.dkId);
    await p.getByRole('tab', { name: 'Phân bổ giám định' }).or(p.getByRole('button', { name: 'Phân bổ giám định' })).first().click();
    const pick = { r1: g1, r2: g2, r3: g3, machine: g1, court: g2 };
    for (const [role, ref] of Object.entries(pick)) await p.locator(`#council-${role}`).selectOption(String(ref.id));
    await clearToasts(p);
    await btn(p, 'Lưu phân bổ').click();
    await toast(p, 'Lưu phân bổ giám định thành công!');
    const dk = (await a.api.get('/competition-dk/' + r.dkId)).body.data;
    const got = Object.fromEntries((parse(dk.referrers) || []).map((x) => [x.role, x.referee_id]));
    c.eq(JSON.stringify(got), JSON.stringify(Object.fromEntries(Object.entries(pick).map(([k, v]) => [k, v.id]))), 'referrers đã lưu');
    await go(p, '/');
    await go(p, '/management/competition-data/' + r.dkId);
    await p.getByRole('tab', { name: 'Phân bổ giám định' }).or(p.getByRole('button', { name: 'Phân bổ giám định' })).first().click();
    for (const [role, ref] of Object.entries(pick)) c.eq(await p.locator(`#council-${role}`).inputValue(), String(ref.id), `Mở lại – ${role}`);
  });

  ui({
    id: 'SET-M-08', title: 'Xoá dòng trong nội dung Quyền (CompetitionDataOther)', kind: 'error', priority: 'P2',
    steps: ['Mở nội dung DOL (3 VĐV) → ⋯ → Xóa VĐV thứ nhất → xác nhận', 'Xóa tiếp VĐV cuối danh sách'],
    expected: 'Mỗi lần: hộp "Xác nhận xóa", báo "Xóa thành công!", danh sách giảm 1 dòng; dữ liệu sheet và danh sách đội khớp nhau (đúng VĐV còn lại), không lỗi 404',
  }, async (c, a) => {
    const p = a.page;
    const [dol] = await dkByName(a.api, S.names.dol);
    c.check(dol, 'Thiếu nội dung DOL (SET-M-03)');
    const failed = [];
    p.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) failed.push(`${r.request().method()} ${r.url().replace(/^.*\/api/, '')} → ${r.status()}`); });
    const delRow = async (athlete) => {
      await go(p, '/');
      await go(p, '/management/competition-data-other/' + dol.id);
      const row = p.locator('tbody tr').filter({ hasText: athlete }).first();
      await row.waitFor({ timeout: 15000 });
      await row.getByRole('button', { name: 'Thao tác khác' }).click();
      await p.getByRole('menuitem', { name: 'Xóa' }).click();
      await p.getByText('Xoá lượt thi này?').waitFor({ timeout: 10000 }); // Figma M6: bản cũ "XÓA VĨNH VIỄN"
      await clearToasts(p);
      await btn(p, 'Xác nhận xóa').click();
      await toast(p, 'Xóa thành công!');
      await waitFor(async () => (await p.locator('tbody tr').filter({ hasText: athlete }).count()) === 0, { timeout: 8000, label: `dòng ${athlete} biến mất` });
    };
    const consistent = async (label, expectNames) => {
      const sheet = parse((await a.api.get('/competition-dk/' + dol.id)).body.data.data).slice(1).map((r) => r[2]);
      const teams = (await teamsOf(a.api, dol.id)).map((x) => x.athletes?.[0]?.athlete_name);
      c.eq(JSON.stringify(sheet), JSON.stringify(expectNames), `${label}: dữ liệu sheet`);
      c.eq(JSON.stringify(teams.sort()), JSON.stringify([...expectNames].sort()), `${label}: danh sách VĐV`);
      c.eq((await p.locator('tbody tr').count()), expectNames.length, `${label}: số dòng trên màn hình`);
    };
    const names0 = parse((await a.api.get('/competition-dk/' + dol.id)).body.data.data).slice(1).map((r) => r[2]);
    c.eq(names0.length, 3, 'Số VĐV ban đầu');
    await delRow(names0[0]);
    await consistent('Sau xoá VĐV 1', [names0[1], names0[2]]);
    await delRow(names0[2]);
    await consistent('Sau xoá VĐV cuối', [names0[1]]);
    c.eq(failed.length, 0, 'Có request lỗi: ' + failed.join('; '));
  });

  // ════════════════════════ 50 · Sau giải: báo cáo, lịch sử ════════════════════════
  /** Dữ liệu đã thi: 1 nội dung DK (trận 1 kết thúc, có lịch sử + nhật ký kể cả score-miss), 1 nội dung DOL (VĐV 1 có điểm) */
  const playedData = async (api) => {
    if (S.played) return S.played;
    const dk = await importSheet(api, `DK-Kết quả ${S.tag}`, [DK_HEAD,
      [1, '48kg -Nam', 'VL', 'Nguyễn Văn Đỏ', 'CLB BTA Đông', 'vietnam', 'Trần Thị Xanh', 'CLB BTA Tây', 'vietnam', 'THCS'],
      [2, '48kg -Nam', 'VL', 'Lê Đỏ Hai', 'CLB BTA A', 'vietnam', 'Phạm Xanh Hai', 'CLB BTA B', 'vietnam', 'THCS']]);
    const m1 = (await matchesOf(api, dk.dkId)).find((m) => Number(m.match_no) === 1);
    await api.put(`/competition-match/${m1.id}/status`, { status: 'IN' });
    await api.put(`/competition-match/${m1.id}/winner`, { winner: 'red' });
    const L = (o) => ({ id: Date.now() + Math.random(), timestamp: new Date().toISOString(), remindRed: 0, remindBlue: 0, warnRed: 0, warnBlue: 0, ...o });
    const logs = [
      L({ time: '01:20.0', round: 1, actionType: 'score', team: 'red', value: 2, description: 'Điểm đỏ +2 (đồng thuận)', redScore: 2, blueScore: 0 }),
      L({ time: '00:58.4', round: 1, actionType: 'score-miss', team: 'blue', value: 1, description: '[MISS] Điểm xanh +1 (Giám định: 2)', redScore: 2, blueScore: 0 }),
      L({ time: '00:40.0', round: 1, actionType: 'remind', team: 'blue', value: 1, description: 'Nhắc nhở xanh', redScore: 2, blueScore: 0 }),
      L({ time: '00:12.0', round: 2, actionType: 'score', team: 'blue', value: 1, description: 'Điểm xanh +1', redScore: 2, blueScore: 1 }),
      L({ time: '00:05.0', round: 2, actionType: 'warn', team: 'red', value: 1, description: 'Cảnh cáo đỏ', redScore: 2, blueScore: 1 }),
      L({ time: '00:00.0', round: 2, actionType: 'finish', team: 'red', value: 0, description: 'Kết thúc trận đấu', redScore: 3, blueScore: 1 }),
    ];
    const rh = [
      { round: 1, roundType: 'NORMAL', red: { ten: 'Nguyễn Văn Đỏ', match: { score: 2, fall: 0, remind: 0, warn: 0 } }, blue: { ten: 'Trần Thị Xanh', match: { score: 0, fall: 0, remind: 1, warn: 0 } } },
      { round: 2, roundType: 'NORMAL', red: { ten: 'Nguyễn Văn Đỏ', match: { score: 1, fall: 1, remind: 0, warn: 1 } }, blue: { ten: 'Trần Thị Xanh', match: { score: 1, fall: 0, remind: 0, warn: 0 } } },
    ];
    const h = await api.post(`/competition-match/${m1.id}/history`, {
      match_id: m1.id, red_score: 3, blue_score: 1, red_remind: 0, blue_remind: 1, red_warn: 1, blue_warn: 0, round: 2, round_type: 'NORMAL',
      status: 'FIN', action_type: 'finish', action_by: 'red', notes: 'Kết thúc trận đấu', logs, roundHistory: rh,
    });
    if (h.status !== 200) throw new Error('Lưu lịch sử lỗi ' + JSON.stringify(h.body).slice(0, 120));
    await api.put(`/competition-match/${m1.id}/status`, { status: 'FIN' });
    const dol = await importSheet(api, `DOL-Kết quả ${S.tag}`, [['DOL', 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi'],
      [1, 'DOL', 'Võ Thị Quyền', 'P. Phú Nhuận', 'Long hổ quyền Nữ'], [2, 'DOL', 'Đặng Văn Hai', 'P. Tân Định', 'Long hổ quyền Nữ']]);
    const t1 = (await teamsOf(api, dol.dkId))[0];
    const sc = await api.post('/competition-match-team/save-score', { match_id: t1.id, scores: { judge1: 8.5, judge2: 8.8, judge3: 9, total: 26.3 }, config_system: { so_giam_dinh: 3 }, referrers: [] });
    if (sc.status !== 200) throw new Error('save-score lỗi ' + JSON.stringify(sc.body).slice(0, 120));
    S.played = { dkId: dk.dkId, m1, logs, dolId: dol.dkId, team: t1 };
    return S.played;
  };
  const openResults = async (p, url) => {
    await go(p, '/');
    await go(p, url);
    await p.getByRole('tab', { name: /Kết quả & biên bản/ }).click();
  };

  ui({
    id: 'AFT-M-01-A', area: '50-after', title: 'Báo cáo kết quả Đối kháng / Quyền: xem, in, xuất Excel', kind: 'happy', priority: 'P0',
    steps: ['Nội dung Đối kháng đã thi → Kết quả & biên bản → Biên bản trận 1 → In biên bản', 'Lịch sử trận → Xuất Excel → mở file', 'Nội dung Quyền đã chấm → Kết quả & biên bản → Biên bản → In', '(Còn làm tay: in ra PDF xem vỡ trang; Quyền/Võ nhạc chưa có nút xuất Excel kết quả)'],
    expected: 'Biên bản ĐK có tên/đơn vị 2 VĐV, người thắng, tổng điểm 3–1; In gọi lệnh in của hệ thống không lỗi; file Excel tải về mở được, đúng tiếng Việt có dấu, người thắng = VĐV đỏ, điểm 3/1; biên bản Quyền có VĐV, điểm từng giám định và tổng 26.3',
  }, async (c, a) => {
    const p = a.page;
    const P = await playedData(a.api);
    await openResults(p, '/management/competition-data/' + P.dkId);
    const row = p.locator('tbody tr').filter({ hasText: 'Nguyễn Văn Đỏ' }).first();
    await row.waitFor({ timeout: 15000 });
    c.check((await row.innerText()).includes('Đỏ thắng'), 'Danh sách kết quả không hiện "Đỏ thắng"');
    await row.getByRole('button', { name: 'Biên bản' }).click();
    await p.getByRole('button', { name: 'In biên bản' }).waitFor({ timeout: 15000 });
    await waitFor(async () => !(await p.getByText('Đang chuẩn bị').count()), { timeout: 10000, label: 'biên bản tải xong' }).catch(() => {});
    await sleep(800);
    const rep = await p.locator('[role="dialog"]').last().innerText();
    for (const s of ['Nguyễn Văn Đỏ', 'Trần Thị Xanh', 'CLB BTA Đông', 'CLB BTA Tây']) c.check(rep.includes(s) || rep.includes(s.toUpperCase()), `Biên bản thiếu "${s}"`);
    c.check(/NGUYỄN VĂN ĐỎ|Nguyễn Văn Đỏ/.test(rep.split(/WINNER/i).pop() || ''), 'Biên bản không ghi người thắng là VĐV đỏ');
    await stubPrint(p);
    await btn(p, 'In biên bản').click();
    c.eq(await printCount(p), 1, 'Nút In biên bản không gọi lệnh in');
    await btn(p, 'Đóng', { exact: true }).click();

    // Xuất Excel (từ Lịch sử trận)
    await p.getByRole('tab', { name: 'Danh sách trận' }).click();
    const r1 = p.locator('tbody tr').filter({ hasText: 'Nguyễn Văn Đỏ' }).first();
    await r1.getByRole('button', { name: 'Thao tác khác' }).click();
    await p.getByRole('menuitem', { name: 'Lịch sử' }).click();
    await btn(p, 'Xuất Excel').waitFor({ timeout: 15000 });
    await sleep(800);
    await clearToasts(p);
    const dl = await expectDownload(a, () => btn(p, 'Xuất Excel').click());
    c.check(/\.xlsx$/.test(dl.name) && dl.name.includes('Nguyễn Văn Đỏ'), 'Tên file Excel: ' + dl.name);
    const names = await readSheetNames(dl.file);
    c.eq(names.join('|'), 'Tổng quan|Kết quả hiệp|Lịch sử chi tiết', 'Các sheet của file Excel');
    const sum = (await readXlsxFile(dl.file, { sheet: 'Tổng quan' })).map((r) => r.filter((x) => x != null).join(' '));
    const sumText = sum.join('\n');
    c.check(sumText.includes('Nguyễn Văn Đỏ') && sumText.includes('Trần Thị Xanh') && sumText.includes('CLB BTA Đông'), 'Excel thiếu tên/đơn vị có dấu: ' + sumText.slice(0, 200));
    const winRow = sum.find((r) => /thắng/i.test(r)) || '';
    c.check(winRow.includes('Nguyễn Văn Đỏ'), `Excel ghi người thắng sai: "${winRow}"`);
    c.check(sum.some((r) => /\b3$/.test(r)) && sum.some((r) => /\b1$/.test(r)), 'Excel thiếu điểm 3/1');
    c.eq((await p.locator('.ant-message-notice').filter({ hasText: 'lỗi' }).count()), 0, 'Xuất Excel báo lỗi');
    await btn(p, 'Đóng', { exact: true }).click();

    // Quyền
    await openResults(p, '/management/competition-data-other/' + P.dolId);
    const q = p.locator('tbody tr').filter({ hasText: 'Võ Thị Quyền' }).first();
    await q.waitFor({ timeout: 15000 });
    await q.getByRole('button', { name: 'Biên bản' }).click();
    await p.getByRole('button', { name: 'In biên bản' }).waitFor({ timeout: 15000 });
    await sleep(800);
    const qrep = await p.locator('[role="dialog"]').last().innerText();
    c.check(/VÕ THỊ QUYỀN|Võ Thị Quyền/.test(qrep), 'Biên bản Quyền thiếu tên VĐV');
    for (const v of ['8.5', '8.8', '26.3']) c.check(qrep.includes(v), `Biên bản Quyền thiếu điểm ${v}`);
    await stubPrint(p);
    await btn(p, 'In biên bản').click();
    c.eq(await printCount(p), 1, 'In biên bản Quyền không gọi lệnh in');
    c.eq(a.errors.length, 0, 'Lỗi JS: ' + a.errors.join(' | '));
  });

  ui({
    id: 'AFT-M-02', area: '50-after', title: 'Lịch sử trận và nhật ký chấm', kind: 'happy', priority: 'P1',
    steps: ['Trận ĐK đã thi → ⋯ → Lịch sử: xem bảng hiệp và nhật ký', 'Lọc theo hiệp', 'Xuất Excel → mở sheet "Lịch sử chi tiết"', 'Kết quả & biên bản → Nhật ký → In nhật ký'],
    expected: 'Bảng hiệp: 2 hiệp, điểm 2–0 / 1–1, nhắc nhở, cảnh cáo; nhật ký đủ 6 dòng kể cả lần bấm ngoài giờ (score-miss) và mô tả; file Excel có đủ 6 dòng nhật ký với loại hành động + bên (Đỏ/Xanh) + mô tả; Nhật ký in được',
  }, async (c, a) => {
    const p = a.page;
    const P = await playedData(a.api);
    await go(p, '/');
    await go(p, '/management/competition-data/' + P.dkId);
    const r1 = p.locator('tbody tr').filter({ hasText: 'Nguyễn Văn Đỏ' }).first();
    await r1.getByRole('button', { name: 'Thao tác khác' }).click();
    await p.getByRole('menuitem', { name: 'Lịch sử' }).click();
    await btn(p, 'Xuất Excel').waitFor({ timeout: 15000 });
    await sleep(1000);
    const view = await p.locator('[role="dialog"]').last().innerText();
    for (const d of P.logs.map((l) => l.description)) c.check(view.includes(d), `Lịch sử thiếu dòng nhật ký "${d}"`);
    c.check(view.includes('[MISS]'), 'Lịch sử không hiện lần bấm ngoài giờ (score-miss)');
    const rounds = await p.locator('[role="dialog"] table').first().locator('tbody tr').allInnerTexts();
    c.eq(rounds.length, 2, 'Số hiệp');
    c.check(/2\s+0/.test(rounds[0].replace(/\s+/g, ' ')) && /0 – 1/.test(rounds[0]), `Hiệp 1 sai: ${rounds[0].replace(/\s+/g, ' ')}`);
    c.check(/1 – 0/.test(rounds[1]) , `Hiệp 2 (ngã/cảnh cáo đỏ) sai: ${rounds[1].replace(/\s+/g, ' ')}`);
    await clearToasts(p);
    const dl = await expectDownload(a, () => btn(p, 'Xuất Excel').click());
    const det = (await readXlsxFile(dl.file, { sheet: 'Lịch sử chi tiết' })).slice(3).filter((r) => r[0] != null);
    c.eq(det.length, P.logs.length, 'Số dòng nhật ký trong Excel');
    const flat = det.map((r) => r.map((x) => (x == null ? '' : String(x))));
    c.check(flat.every((r) => r[3] && r[3] !== 'undefined'), 'Excel thiếu loại hành động: ' + JSON.stringify(flat.map((r) => r[3])));
    c.check(flat.some((r) => r[4] === 'Đỏ') && flat.some((r) => r[4] === 'Xanh'), 'Excel thiếu bên Đỏ/Xanh: ' + JSON.stringify(flat.map((r) => r[4])));
    c.check(flat.some((r) => r.join(' ').includes('[MISS]')), 'Excel thiếu dòng score-miss');
    c.check(flat.some((r) => r[3] === 'Nhắc nhở') && flat.some((r) => r[3] === 'Cảnh cáo'), 'Excel thiếu nhắc nhở/cảnh cáo: ' + JSON.stringify(flat.map((r) => r[3])));
    await btn(p, 'Đóng', { exact: true }).click();
    // Nhật ký
    await p.getByRole('tab', { name: /Kết quả & biên bản/ }).click();
    await p.locator('tbody tr').filter({ hasText: 'Nguyễn Văn Đỏ' }).first().getByRole('button', { name: 'Nhật ký' }).click();
    await btn(p, 'In nhật ký').waitFor({ timeout: 15000 });
    await sleep(1000);
    const logView = await p.locator('[role="dialog"]').last().innerText();
    c.check(logView.includes('Điểm đỏ +2') && logView.includes('Cảnh cáo đỏ'), 'Nhật ký thiếu dòng chấm');
    await stubPrint(p);
    await btn(p, 'In nhật ký').click();
    c.eq(await printCount(p), 1, 'In nhật ký không gọi lệnh in');
    await btn(p, 'Đóng', { exact: true }).click();
  });

  ui({
    id: 'AFT-M-03', area: '50-after', title: 'Báo cáo khi chưa có trận nào thi / dữ liệu bị xoá', kind: 'error', priority: 'P1',
    steps: ['Mở Kết quả & biên bản của nội dung ĐK và Quyền chưa thi', 'Mở biên bản/lịch sử trận chưa thi', 'Xoá nội dung (trên danh sách) rồi mở lại đường dẫn trang chi tiết đã mở trước đó'],
    expected: 'Hiện "Chưa có trận/lượt thi nào kết thúc"; lịch sử trận chưa thi không lỗi; trang nội dung đã xoá hiện "Không tìm thấy dữ liệu", không trắng màn hình / không lỗi JS',
  }, async (c, a) => {
    const p = a.page;
    const dk = await importSheet(a.api, `DK-Chưa thi ${S.tag}`, [DK_HEAD, ...dkRows().slice(0, 2)]);
    const dol = await importSheet(a.api, `DOL-Chưa thi ${S.tag}`, [['DOL', 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi'], [1, 'DOL', 'Chưa Thi', 'P. A', 'Quyền']]);
    const errs0 = a.errors.length;
    for (const url of ['/management/competition-data/' + dk.dkId, '/management/competition-data-other/' + dol.dkId]) {
      await openResults(p, url);
      await p.getByText(/Chưa có (trận|lượt thi) nào kết thúc/).waitFor({ timeout: 10000 });
    }
    // Lịch sử của trận chưa thi
    await go(p, '/');
    await go(p, '/management/competition-data/' + dk.dkId);
    await p.getByRole('tab', { name: 'Danh sách trận' }).click();
    const r = p.locator('tbody tr').first();
    await r.getByRole('button', { name: 'Thao tác khác' }).click();
    const hasHistory = await p.getByRole('menuitem', { name: 'Lịch sử' }).count();
    c.note(`Trận chưa thi ${hasHistory ? 'có' : 'không có'} mục Lịch sử`);
    await p.keyboard.press('Escape');
    // Xoá nội dung trên danh sách rồi mở lại trang cũ
    for (const [name, url] of [[`DK-Chưa thi ${S.tag}`, '/management/competition-data/' + dk.dkId], [`DOL-Chưa thi ${S.tag}`, '/management/competition-data-other/' + dol.dkId]]) {
      await openCM(p);
      await p.locator('#cm-search').fill(name);
      await p.locator('tr').filter({ hasText: name }).first().getByRole('button', { name: 'Thao tác khác' }).click();
      await p.getByRole('menuitem', { name: 'Xóa' }).click();
      const dlg = await openDialog(p, 'Bạn có chắc chắn muốn xóa dữ liệu này?');
      await clearToasts(p);
      await dlg.getByRole('button', { name: 'Xóa', exact: true }).click();
      await toast(p, 'Xóa dữ liệu thành công!');
      await go(p, url);
      await p.getByText(/^Không tìm thấy dữ liệu( nào)?$/).first().waitFor({ timeout: 10000 });
      c.eq(await p.locator('[data-testid="app-error"]').count(), 0, 'Màn hình lỗi (ErrorBoundary, Figma C3) khi mở nội dung đã xoá');
      c.check((await p.locator('body').innerText()).trim().length > 50, 'Trắng màn hình');
    }
    c.eq(a.errors.slice(errs0).length, 0, 'Lỗi JS: ' + a.errors.slice(errs0).join(' | '));
  });

  // ════════════════════════ 55 · Kết quả & In (Figma R1 · R2) ════════════════════════
  const RES = '/management/results';
  const resRank = async (api, dkId, content) => (await api.get(`/results/ranking/${dkId}?content=${encodeURIComponent(content)}`)).body?.data;
  /** Quyền 5 giám định: VĐV 1 nhất; VĐV 2 và 3 cùng 25.5 và cùng tổng 5 điểm, VĐV 2 có điểm bị loại cao hơn; VĐV 4 chưa thi */
  const rankedData = async (api) => {
    if (S.ranked) return S.ranked;
    const content = `Ngũ môn quyền ${S.tag}`;
    const names = ['Hạng Nhất Một', 'Bằng Điểm Hai', 'Bằng Điểm Ba', 'Chưa Thi Bốn'];
    const dol = await importSheet(api, `DOL-Xếp hạng ${S.tag}`, [['DOL', 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi'],
      ...names.map((n, i) => [i + 1, 'DOL', n, 'P. Bến Nghé', content])]);
    const teams = (await teamsOf(api, dol.dkId)).sort((x, y) => Number(x.match_no) - Number(y.match_no));
    const save = async (tm, js, total) => {
      const scores = Object.fromEntries(js.map((v, i) => ['judge' + (i + 1), v]));
      const r = await api.post('/competition-match-team/save-score', { match_id: tm.id, scores: { ...scores, total }, config_system: { so_giam_dinh: 5 }, referrers: [] });
      if (r.status !== 200) throw new Error('save-score lỗi ' + JSON.stringify(r.body).slice(0, 120));
    };
    await save(teams[0], [9, 9, 9, 9, 9], 27);
    await save(teams[1], [8, 8.5, 8.5, 8.5, 9], 25.5);
    await save(teams[2], [8.4, 8.5, 8.5, 8.5, 8.6], 25.5);
    S.ranked = { dkId: dol.dkId, content, names, teams, save };
    return S.ranked;
  };
  const resRow = (p, name) => p.locator('[data-testid=results-row]').filter({ hasText: name }).first();

  ui({
    id: 'RES-UI-01', area: '55-results', title: 'Kết quả theo nội dung → Xếp hạng Quyền: bằng điểm, quy tắc phụ, huy chương (R1 · R2)', kind: 'happy', priority: 'P0',
    steps: ['Nội dung Quyền 4 VĐV, đã chấm 3 → Kết quả & In → tìm nội dung', 'Chấm VĐV 4 → mở lại → Xếp hạng', 'Bỏ quy tắc "Vẫn bằng: điểm cao nhất bị loại" → chọn 2 HCĐ → bật lại, về 1 HCĐ'],
    expected: 'R1: "3/4 lượt · Đang thi" rồi "4/4 lượt · Đủ kết quả, chờ chốt", cột Nhất = VĐV 1, nút Xếp hạng nổi bật; R2: VĐV 2 hạng 2 (Bạc), VĐV 3 hạng 3 (Đồng), báo "Lượt 02 và 03 cùng 25.5 điểm… quy tắc phụ 3"; tắt quy tắc 3 → hai VĐV đồng hạng 2, báo cần Tổng trọng tài quyết; 2 HCĐ → VĐV hạng 4 nhận Đồng',
  }, async (c, a) => {
    const p = a.page;
    const R = await rankedData(a.api);
    const errs0 = a.errors.length;
    await go(p, '/');
    await go(p, RES);
    await p.locator('#results-search').fill(R.content);
    const row = resRow(p, R.content);
    await row.waitFor({ timeout: 15000 });
    let txt = await row.innerText();
    c.check(txt.includes('3/4 lượt') && txt.includes('Đang thi'), 'R1 khi còn 1 lượt chưa thi: ' + txt.replace(/\s+/g, ' '));
    await R.save(R.teams[3], [7, 7, 7, 7, 7], 21);
    await go(p, '/');
    await go(p, RES);
    await p.locator('#results-search').fill(R.content);
    await waitFor(async () => (await resRow(p, R.content).innerText()).includes('4/4 lượt'), { timeout: 10000, label: 'R1 cập nhật 4/4 lượt' });
    txt = await resRow(p, R.content).innerText();
    c.check(txt.includes('Đủ kết quả, chờ chốt'), 'R1 chưa báo "Đủ kết quả, chờ chốt": ' + txt.replace(/\s+/g, ' '));
    c.check(txt.includes(R.names[0]), 'Cột Nhất không phải VĐV 1');
    await resRow(p, R.content).getByRole('button', { name: new RegExp('^Xếp hạng') }).click();
    await p.locator('[data-testid=ranking-table]').waitFor({ timeout: 15000 });
    c.eq(await p.getByRole('heading', { level: 1 }).first().innerText(), R.content, 'Tiêu đề R2');
    const table = async () => (await p.locator('[data-testid=ranking-row]').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim());
    let rows = await table();
    c.eq(rows.length, 4, 'Số dòng xếp hạng');
    c.check(/^1 01 Hạng Nhất Một .*27 Vàng$/.test(rows[0]), 'Dòng 1: ' + rows[0]);
    c.check(/^2 02 Bằng Điểm Hai .*25\.5 Bạc$/.test(rows[1]), 'Dòng 2: ' + rows[1]);
    c.check(/^3 03 Bằng Điểm Ba .*25\.5 Đồng$/.test(rows[2]), 'Dòng 3: ' + rows[2]);
    c.check(/^4 04 Chưa Thi Bốn .*21 —$/.test(rows[3]), 'Dòng 4: ' + rows[3]);
    let tie = await p.locator('[data-testid=ranking-tie]').innerText();
    c.check(tie.includes('Lượt 02 và 03 cùng 25.5 điểm') && tie.includes('quy tắc phụ 3') && tie.includes('Bằng Điểm Hai 9 > Bằng Điểm Ba 8.6'), 'Thông báo bằng điểm: ' + tie);
    c.check((await p.locator('[data-testid=ranking-caption]').innerText()).includes('bỏ 1 cao nhất và 1 thấp nhất'), 'Chú thích cách tính Tổng (5 giám định)');
    // Tắt quy tắc phụ 3 → đồng hạng, cần Tổng trọng tài quyết
    await p.getByLabel('Vẫn bằng: điểm cao nhất bị loại').uncheck();
    await waitFor(async () => /Tổng trọng tài quyết/.test(await p.locator('[data-testid=ranking-tie]').innerText()), { timeout: 10000, label: 'bằng điểm chưa phân định' });
    rows = await table();
    c.check(rows[1].startsWith('2 ') && rows[2].startsWith('2 ') && rows[1].endsWith('Bạc') && rows[2].endsWith('Bạc'), 'Đồng hạng 2: ' + rows.slice(1, 3).join(' | '));
    c.check(/^4 04 .*—$/.test(rows[3]), 'Hạng 4 không có huy chương khi 1 HCĐ: ' + rows[3]);
    c.eq((await a.api.get('/results/rules')).body?.data?.quyen?.join(','), 'sumAll', 'Quy tắc Quyền lưu sau khi tắt');
    // 2 HCĐ → hạng 4 nhận Đồng
    await p.locator('#ranking-bronze').selectOption('2');
    await waitFor(async () => (await table())[3].endsWith('Đồng'), { timeout: 10000, label: 'hạng 4 nhận HCĐ' });
    c.eq((await resRank(a.api, R.dkId, R.content)).medals.bronze, 1, 'Số HCĐ (hạng 3 trống vì đồng hạng 2)');
    // Trả lại cấu hình mặc định
    await p.getByLabel('Vẫn bằng: điểm cao nhất bị loại').check();
    await p.locator('#ranking-bronze').selectOption('1');
    await waitFor(async () => { const r = (await a.api.get('/results/rules')).body?.data; return r?.quyen?.length === 2 && r.bronze === 1; }, { timeout: 10000, label: 'khôi phục quy tắc' });
    await waitFor(async () => (await table())[2].endsWith('Đồng'), { timeout: 10000, label: 'bảng về như ban đầu' });
    c.eq(a.errors.slice(errs0).length, 0, 'Lỗi JS: ' + a.errors.slice(errs0).join(' | '));
  });

  ui({
    id: 'RES-UI-02', area: '55-results', title: 'Kết quả theo nội dung: lọc môn / trạng thái, Đối kháng mở sơ đồ nhánh, nội dung chưa thi (R1)', kind: 'edge', priority: 'P1',
    steps: ['Kết quả & In → chọn "Đối kháng" → nội dung ĐK đã thi 1/2 trận → Xếp hạng', 'Bấm ô "Chưa thi" → bấm lại', 'Mở đường dẫn xếp hạng của nội dung không tồn tại'],
    expected: 'Chip môn chỉ để lại dòng Đối kháng; ĐK "1/2 trận · Đang thi", mở sơ đồ nhánh (R3) và nút Chốt kết quả bị khoá; ô Chưa thi chỉ để lại dòng Chưa thi, số trên ô = số dòng; nội dung không tồn tại báo "Không tìm thấy nội dung", không trắng màn hình',
  }, async (c, a) => {
    const p = a.page;
    const P = await playedData(a.api);
    const errs0 = a.errors.length;
    await go(p, '/');
    await go(p, RES);
    await p.locator('[data-testid=results-list]').waitFor({ timeout: 15000 });
    await p.getByRole('button', { name: 'Đối kháng', exact: true }).click();
    const discs = await p.locator('[data-testid=results-row] td:nth-child(2)').allInnerTexts();
    c.check(discs.length > 0 && discs.every((d) => d.trim() === 'Đối kháng'), 'Lọc môn Đối kháng còn: ' + [...new Set(discs)].join(','));
    const name = `Kết quả ${S.tag}`;
    const dk = resRow(p, name);
    const t = (await dk.innerText()).replace(/\s+/g, ' ');
    c.check(t.includes('1/2 trận') && t.includes('Đang thi'), 'Dòng ĐK: ' + t);
    await dk.getByRole('button', { name: new RegExp('^Xếp hạng') }).click();
    await waitFor(async () => p.url().includes(`${RES}/${P.dkId}`), { timeout: 10000, label: 'mở xếp hạng ĐK (R3)' });
    await p.locator('[data-testid=result-bracket]').waitFor({ timeout: 15000 });
    c.eq(await p.locator('[data-testid=ranking-lock]').isDisabled(), true, 'Chốt kết quả phải khoá khi ĐK còn trận chưa thi');
    // Lọc theo ô trạng thái
    await go(p, RES);
    await p.locator('[data-testid=results-list]').waitFor({ timeout: 15000 });
    const card = p.locator('[data-testid=results-stat-pending]');
    const n = Number((await card.innerText()).match(/\d+/)[0]);
    await card.click();
    c.eq(await card.getAttribute('aria-pressed'), 'true', 'Ô Chưa thi chưa được chọn');
    const sts = await p.locator('[data-testid=results-row] td:nth-child(4)').allInnerTexts();
    c.eq(sts.length, n, 'Số dòng Chưa thi = số trên ô');
    c.check(sts.every((s) => s.trim() === 'Chưa thi'), 'Lọc Chưa thi còn: ' + [...new Set(sts)].join(','));
    await card.click();
    c.check((await p.locator('[data-testid=results-row]').count()) > n, 'Bấm lại ô không bỏ lọc');
    // Nội dung không tồn tại
    await go(p, RES + '/999999');
    await p.getByText('Không tìm thấy nội dung').waitFor({ timeout: 10000 });
    c.check((await p.locator('body').innerText()).trim().length > 50, 'Trắng màn hình');
    c.eq(a.errors.slice(errs0).length, 0, 'Lỗi JS: ' + a.errors.slice(errs0).join(' | '));
  });

  /** ĐK 3 trận: 2 bán kết + chung kết win.1 / win.2 — kết thúc trận qua API như bàn điều khiển */
  const finishDk = async (api, m, winner, rs, bs) => {
    await api.put(`/competition-match/${m.id}/status`, { status: 'IN' });
    const w = await api.put(`/competition-match/${m.id}/winner`, { winner });
    if (w.status !== 200) return w;
    const h = await api.post(`/competition-match/${m.id}/history`, {
      match_id: m.id, red_score: rs, blue_score: bs, red_remind: 0, blue_remind: 0, red_warn: 0, blue_warn: 0, round: 2, round_type: 'NORMAL',
      status: 'FIN', action_type: 'finish', action_by: winner, notes: 'Kết thúc trận đấu', logs: [], roundHistory: [],
    });
    if (h.status !== 200) throw new Error('Lưu lịch sử lỗi ' + JSON.stringify(h.body).slice(0, 120));
    await api.put(`/competition-match/${m.id}/status`, { status: 'FIN' });
    return w;
  };
  const bracketData = async (api) => {
    if (S.bracket) return S.bracket;
    const name = `Nhánh ${S.tag}`;
    const dk = await importSheet(api, `DK-${name}`, [DK_HEAD,
      [1, '50kg -Nam', 'BK', 'Vàng Đỏ Một', 'CLB BTA Bắc', 'vietnam', 'Đồng Xanh Một', 'CLB BTA Đông', 'vietnam', 'THPT'],
      [2, '50kg -Nam', 'BK', 'Đồng Đỏ Hai', 'CLB BTA Nam', 'vietnam', 'Bạc Xanh Hai', 'CLB BTA Tây', 'vietnam', 'THPT'],
      [3, '50kg -Nam', 'CK', 'win.1', null, 'vietnam', 'win.2', null, 'vietnam', 'THPT']]);
    const ms = (await matchesOf(api, dk.dkId)).sort((x, y) => Number(x.match_no) - Number(y.match_no));
    await finishDk(api, ms[0], 'red', 5, 2);
    await finishDk(api, ms[1], 'blue', 1, 4);
    S.bracket = { dkId: dk.dkId, name, ms };
    return S.bracket;
  };

  ui({
    id: 'RES-UI-03', area: '55-results', title: 'Xếp hạng Đối kháng → chốt kết quả → khoá sửa điểm → mở khoá có lý do (R3 · R4)', kind: 'happy', priority: 'P0',
    steps: ['ĐK 3 trận, đã thi 2 bán kết → mở Xếp hạng', 'Kết thúc chung kết → mở lại → Chốt kết quả: chọn người xác nhận, tick đối chiếu', 'Thử đổi người thắng trận chung kết', 'Mở khoá: lý do ngắn → lý do đủ'],
    expected: 'Sơ đồ 3 trận, Chốt kết quả khoá khi chưa đủ; đủ trận: Vàng/Bạc theo chung kết, 2 Đồng là người thua bán kết; chốt xong hiện "Đã chốt" + mã KQ-, R1 "Đã chốt", sửa người thắng bị chặn (423 RESULT_LOCKED); mở khoá cần lý do ≥ 5 ký tự, nhật ký ghi lý do, sửa điểm lại được',
  }, async (c, a) => {
    const p = a.page;
    const B = await bracketData(a.api);
    const errs0 = a.errors.length;
    await go(p, '/');
    await go(p, `${RES}/${B.dkId}`);
    await p.locator('[data-testid=result-bracket]').waitFor({ timeout: 15000 });
    c.eq(await p.locator('[data-testid=result-bracket-match]').count(), 3, 'Số trận trên sơ đồ');
    c.eq(await p.locator('[data-testid=ranking-lock]').isDisabled(), true, 'Chốt kết quả phải khoá khi chưa thi chung kết');
    await finishDk(a.api, B.ms[2], 'red', 6, 3);
    await go(p, '/');
    await go(p, `${RES}/${B.dkId}`);
    const medals = p.locator('[data-testid=ranking-dk-medals]');
    await medals.waitFor({ timeout: 15000 });
    await waitFor(async () => (await medals.innerText()).includes('Vàng Đỏ Một'), { timeout: 10000, label: 'huy chương ĐK' });
    const items = (await medals.locator('li').allInnerTexts()).map((s) => s.replace(/\s+/g, ' '));
    const has = (name, medal) => items.some((s) => s.includes(name) && new RegExp(`${medal}$`).test(s));
    c.check(has('Vàng Đỏ Một', 'Vàng'), 'HCV: ' + items.join(' | '));
    c.check(has('Bạc Xanh Hai', 'Bạc'), 'HCB: ' + items.join(' | '));
    c.check(has('Đồng Xanh Một', 'Đồng') && has('Đồng Đỏ Hai', 'Đồng'), '2 HCĐ là người thua bán kết: ' + items.join(' | '));
    // Chốt
    const lockBtn = p.locator('[data-testid=ranking-lock]');
    c.eq(await lockBtn.isDisabled(), false, 'Chốt kết quả vẫn khoá khi đã đủ trận');
    await lockBtn.click();
    const confirm = p.locator('[data-testid=results-lock-confirm]');
    await confirm.waitFor({ timeout: 10000 });
    c.check((await p.locator('[data-testid=results-lock-medals]').innerText()).includes('Vàng Đỏ Một'), 'Hộp chốt không liệt kê huy chương');
    c.eq(await confirm.isDisabled(), true, 'Xác nhận chốt phải khoá khi chưa chọn người / chưa tick');
    await p.locator('#results-confirmer').fill('TTT Nguyễn Văn E2E');
    await p.locator('#results-verified').check();
    await confirm.click();
    const status = p.locator('[data-testid=ranking-status]');
    await waitFor(async () => /Đã chốt/.test(await status.innerText()), { timeout: 10000, label: 'trạng thái Đã chốt' });
    const st = await status.innerText();
    c.check(st.includes('TTT Nguyễn Văn E2E'), 'Không hiện người xác nhận: ' + st.replace(/\s+/g, ' '));
    const det = await resRank(a.api, B.dkId);
    c.check(det.locked && /^KQ-/.test(det.lock?.code || ''), 'API chưa chốt / thiếu mã: ' + JSON.stringify(det.lock));
    c.check(st.includes(det.lock.code), 'Không hiện mã xác thực ' + det.lock.code);
    await p.locator('[data-testid=ranking-unlock]').waitFor({ timeout: 5000 });
    // Khoá sửa điểm
    const w = await a.api.put(`/competition-match/${B.ms[2].id}/winner`, { winner: 'blue' });
    c.eq(w.status, 423, 'Đổi người thắng sau khi chốt phải bị chặn');
    c.eq(w.body?.code, 'RESULT_LOCKED', 'Mã lỗi khoá');
    c.eq((await resRank(a.api, B.dkId)).lock?.medals?.find((m) => m.medal === 'gold')?.name, 'Vàng Đỏ Một', 'HCV đổi sau khi chốt');
    // R1 hiện Đã chốt
    await go(p, RES);
    await p.locator('#results-search').fill(B.name);
    await waitFor(async () => /Đã chốt/.test(await resRow(p, B.name).innerText()), { timeout: 10000, label: 'R1 Đã chốt' });
    // Mở khoá
    await resRow(p, B.name).getByRole('button', { name: new RegExp('^Xem') }).click();
    await p.locator('[data-testid=ranking-unlock]').click();
    const reason = p.locator('#results-unlock-reason');
    await reason.fill('sai');
    c.eq(await p.locator('[data-testid=results-unlock-confirm]').isDisabled(), true, 'Mở khoá phải cần lý do ≥ 5 ký tự');
    await reason.fill('Sửa người thắng chung kết theo biên bản');
    await p.locator('[data-testid=results-unlock-confirm]').click();
    await p.locator('[data-testid=ranking-lock]').waitFor({ timeout: 10000 });
    await waitFor(async () => (await p.locator('[data-testid=ranking-unlock-log]').innerText()).includes('Sửa người thắng chung kết theo biên bản'), { timeout: 10000, label: 'nhật ký mở khoá' });
    const w2 = await a.api.put(`/competition-match/${B.ms[2].id}/winner`, { winner: 'red' });
    c.eq(w2.status, 200, 'Sửa người thắng sau khi mở khoá');
    c.eq(a.errors.slice(errs0).length, 0, 'Lỗi JS: ' + a.errors.slice(errs0).join(' | '));
  });

  ui({
    id: 'RES-UI-04', area: '55-results', title: 'Tổng trọng tài quyết bằng điểm → chốt Quyền → tổng sắp huy chương → in / Excel / PDF (R2 · R5 · R6)', kind: 'happy', priority: 'P0',
    steps: ['Nội dung Quyền 4 VĐV đã chấm đủ, tắt quy tắc phụ 3 → Tổng trọng tài quyết: đưa VĐV 3 lên trên', 'Bật lại quy tắc → chốt qua API', 'Tổng sắp huy chương', 'In / xuất: In, Excel, PDF; mẫu Tổng sắp'],
    expected: 'Sau khi quyết, VĐV 3 hạng 2 (Bạc), hết cảnh báo; tổng sắp có dòng "P. Bến Nghé" 1 Vàng 1 Bạc 1 Đồng; trang in có bảng xếp hạng + mã KQ-, không có chữ "Bản nháp"; In gọi hộp thoại in 1 lần; Excel và PDF tải về được (PDF bắt đầu %PDF); mẫu Tổng sắp có dòng đơn vị',
  }, async (c, a) => {
    const p = a.page;
    const R = await rankedData(a.api);
    if ((await resRank(a.api, R.dkId, R.content)).status !== 'complete') await R.save(R.teams[3], [7, 7, 7, 7, 7], 21);
    const errs0 = a.errors.length;
    const rule = 'Vẫn bằng: điểm cao nhất bị loại';
    await go(p, '/');
    await go(p, `${RES}/${R.dkId}?content=${encodeURIComponent(R.content)}`);
    await p.locator('[data-testid=ranking-table]').waitFor({ timeout: 15000 });
    try {
      await p.getByLabel(rule).uncheck();
      await p.locator('[data-testid=ranking-decide]').click();
      const list = p.locator('[data-testid=results-decide-list]');
      await list.waitFor({ timeout: 10000 });
      await p.getByRole('button', { name: `Đưa ${R.names[2]} lên` }).click();
      c.check((await list.locator('li').first().innerText()).includes(R.names[2]), 'Đổi thứ tự trong hộp quyết');
      await p.locator('[data-testid=results-decide-confirm]').click();
      const rowsOf = async () => (await p.locator('[data-testid=ranking-row]').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim());
      await waitFor(async () => (await rowsOf())[1].includes(R.names[2]), { timeout: 10000, label: 'thứ tự sau khi quyết' });
      const rows = await rowsOf();
      c.check(new RegExp(`^2 03 ${R.names[2]} .*Bạc$`).test(rows[1]), 'Sau khi quyết, dòng 2: ' + rows[1]);
      c.check(new RegExp(`^3 02 ${R.names[1]} .*Đồng$`).test(rows[2]), 'Sau khi quyết, dòng 3: ' + rows[2]);
      c.eq((await resRank(a.api, R.dkId, R.content)).ties?.[0]?.rule, 'referee', 'Quy tắc phân định = Tổng trọng tài');
    } finally {
      await a.api.put('/results/rules', { quyen: ['sumAll', 'droppedHigh'] });
    }
    // Chốt qua API (luồng chốt trên màn đã kiểm ở RES-UI-03)
    const lk = await a.api.post(`/results/ranking/${R.dkId}/lock`, { content: R.content, confirmer: 'TTT E2E', verified: true });
    c.eq(lk.status, 200, 'Chốt Quyền: ' + JSON.stringify(lk.body).slice(0, 160));
    const code = lk.body?.data?.lock?.code;
    // Tổng sắp
    await go(p, `${RES}/tally`);
    await p.locator('[data-testid=tally-table]').waitFor({ timeout: 15000 });
    const unitRow = p.locator('[data-testid=tally-row]').filter({ hasText: 'P. Bến Nghé' }).first();
    await unitRow.waitFor({ timeout: 10000 });
    c.check(/P\. Bến Nghé\s+1\s+1\s+1\s+3$/.test((await unitRow.innerText()).replace(/\s+/g, ' ').trim()), 'Dòng tổng sắp: ' + (await unitRow.innerText()).replace(/\s+/g, ' '));
    // In nội dung
    await go(p, printPathE2E({ dk: R.dkId, content: R.content }));
    const preview = p.locator('[data-testid=print-preview] [data-testid=results-print-page]').first();
    await preview.waitFor({ timeout: 15000 });
    const pv = await p.locator('[data-testid=print-preview]').innerText();
    c.check(pv.includes(R.names[0]) && pv.includes(code), 'Trang in thiếu VĐV / mã ' + code);
    c.eq(await p.locator('[data-testid=print-preview] [data-testid=results-print-draft]').count(), 0, 'Nội dung đã chốt không được in chữ Bản nháp');
    await stubPrint(p);
    await p.locator('[data-testid=print-go]').click();
    await waitFor(async () => (await printCount(p)) === 1, { timeout: 10000, label: 'hộp thoại in' });
    const xl = await expectDownload(a, () => p.locator('[data-testid=print-excel]').click());
    c.check(/\.xlsx$/i.test(xl.file), 'File Excel: ' + xl.file);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(xl.file);
    const cells = [];
    wb.eachSheet((ws) => ws.eachRow((r) => cells.push(r.values.join('|'))));
    c.check(cells.some((x) => x.includes(R.names[0])), 'Excel không có VĐV hạng nhất');
    const pdf = await expectDownload(a, () => p.locator('[data-testid=print-pdf]').click(), { timeout: 30000 });
    c.eq(fs.readFileSync(pdf.file).subarray(0, 4).toString(), '%PDF', 'File PDF hỏng: ' + pdf.file);
    // Mẫu tổng sắp
    await go(p, printPathE2E({ template: 'tally' }));
    await p.locator('[data-testid=print-preview] [data-testid=results-print-table]').first().waitFor({ timeout: 15000 });
    c.check((await p.locator('[data-testid=print-preview]').innerText()).includes('P. Bến Nghé'), 'Mẫu tổng sắp thiếu đơn vị');
    c.eq(a.errors.slice(errs0).length, 0, 'Lỗi JS: ' + a.errors.slice(errs0).join(' | '));
  });
  const printPathE2E = (q) => `${RES}/print?${new URLSearchParams(q)}`;

  ui({
    id: 'RES-UI-05', area: '55-results', title: 'Biên bản trận / lượt và giấy chứng nhận: mở từ nhánh / bảng xếp hạng, in, xuất PDF (R8 · R9 · R11)', kind: 'happy', priority: 'P1',
    steps: ['ĐK 3 trận đã thi xong → Xếp hạng → bấm trận chung kết trên nhánh', 'Quyền đã chấm đủ → Xếp hạng → bấm dòng hạng nhất', 'In / xuất → mẫu Giấy chứng nhận → In, Xuất PDF'],
    expected: 'Bấm trận → In / xuất mẫu Biên bản, phạm vi "Trận / lượt này", 1 trang có tỷ số 6 – 3, bảng theo hiệp, người thắng; bấm dòng Quyền → 1 trang biên bản lượt, 5 giám định có 2 điểm bị loại (cao nhất / thấp nhất); giấy chứng nhận: A4 ngang, 1 trang mỗi huy chương (Vàng, Bạc, Đồng), tên VĐV hạng nhất, có số GCN-; In gọi hộp in, PDF tải về được',
  }, async (c, a) => {
    const p = a.page;
    const B = await bracketData(a.api);
    if ((await resRank(a.api, B.dkId)).status !== 'complete' && !(await resRank(a.api, B.dkId)).locked) await finishDk(a.api, B.ms[2], 'red', 6, 3);
    const R = await rankedData(a.api);
    if ((await resRank(a.api, R.dkId, R.content)).status !== 'complete') await R.save(R.teams[3], [7, 7, 7, 7, 7], 21);
    const errs0 = a.errors.length;
    const info = () => p.locator('[data-testid=print-preview-info]').innerText();
    const pv = p.locator('[data-testid=print-preview]');
    // R8 · bấm trận chung kết trên nhánh
    await go(p, '/');
    await go(p, `${RES}/${B.dkId}`);
    await p.locator('[data-testid=result-bracket]').waitFor({ timeout: 15000 });
    await p.getByRole('button', { name: /^Trận 3:/ }).click();
    await waitFor(async () => /template=record/.test(p.url()) && /match=/.test(p.url()), { timeout: 10000, label: 'mở In / xuất mẫu biên bản' });
    await pv.locator('[data-testid=results-record-score]').first().waitFor({ timeout: 15000 });
    c.check(/· 1 trang/.test(await info()), 'Số trang biên bản trận: ' + (await info()));
    c.eq((await pv.locator('[data-testid=results-record-score]').innerText()).trim(), '6 – 3', 'Tỷ số trên biên bản');
    c.check((await pv.locator('[data-testid=results-record-result]').innerText()).includes('Vàng Đỏ Một'), 'Biên bản không ghi người thắng');
    c.eq(await p.locator('input[name=print-template][value=record]').isChecked(), true, 'Mẫu Biên bản chưa được chọn');
    c.eq(await p.getByRole('button', { name: 'Trận / lượt này' }).getAttribute('aria-pressed'), 'true', 'Phạm vi Trận / lượt này');
    // R11 · bấm dòng hạng nhất ở R2
    await go(p, `${RES}/${R.dkId}?content=${encodeURIComponent(R.content)}`);
    await p.locator('[data-testid=ranking-row]').first().waitFor({ timeout: 15000 });
    await p.locator('[data-testid=ranking-row]').first().click();
    await waitFor(async () => /template=record/.test(p.url()), { timeout: 10000, label: 'mở biên bản lượt' });
    const judges = pv.locator('[data-testid=results-record-judges]').first();
    await judges.waitFor({ timeout: 15000 });
    const jt = await judges.innerText();
    c.check(jt.includes('Loại · cao nhất') && jt.includes('Loại · thấp nhất'), 'Biên bản lượt không đánh dấu điểm bị loại: ' + jt.replace(/\s+/g, ' ').slice(0, 200));
    c.check((await pv.innerText()).includes(R.names[0]), 'Biên bản lượt không có tên VĐV');
    c.check(/· 1 trang/.test(await info()), 'Số trang biên bản lượt: ' + (await info()));
    // R9 · giấy chứng nhận
    await go(p, printPathE2E({ template: 'cert', dk: R.dkId, content: R.content }));
    await pv.locator('[data-testid=results-cert-page]').first().waitFor({ timeout: 15000 });
    c.eq(await pv.locator('[data-testid=results-cert-page]').count(), 3, 'Số giấy chứng nhận (Vàng, Bạc, Đồng)');
    c.eq((await p.locator('[data-testid=print-paper] option:checked').innerText()).trim(), 'A4 ngang', 'Khổ giấy chứng nhận');
    c.eq((await pv.locator('[data-testid=results-cert-name]').first().innerText()).trim(), R.names[0], 'Tên trên giấy chứng nhận Vàng');
    c.check(/Huy chương Vàng/.test(await pv.locator('[data-testid=results-cert-medal]').first().innerText()), 'Giấy đầu tiên không phải HCV');
    c.check(/GCN-\d{4}-/.test(await pv.locator('[data-testid=results-print-code]').first().innerText()), 'Thiếu số chứng nhận');
    await stubPrint(p);
    await p.locator('[data-testid=print-go]').click();
    await waitFor(async () => (await printCount(p)) === 1, { timeout: 10000, label: 'hộp thoại in giấy chứng nhận' });
    const pdf = await expectDownload(a, () => p.locator('[data-testid=print-pdf]').click(), { timeout: 30000 });
    c.eq(fs.readFileSync(pdf.file).subarray(0, 4).toString(), '%PDF', 'PDF giấy chứng nhận hỏng: ' + pdf.file);
    c.eq(a.errors.slice(errs0).length, 0, 'Lỗi JS: ' + a.errors.slice(errs0).join(' | '));
  });

  ui({
    id: 'RES-UI-06', area: '55-results', title: 'Cấu hình 1 HCĐ Đối kháng, khổ A5, giờ nhận / nguồn điểm Quyền, in khi còn sân chưa đồng bộ, chặn đồng bộ sau khi chốt (R3 · R6 · R6b · R11 · R4)', kind: 'happy', priority: 'P1',
    steps: [
      'ĐK 3 trận đã thi xong → Quy tắc: 1 HCĐ → Xếp hạng → Tổng trọng tài chọn VĐV nhận HCĐ → chốt',
      'Máy chủ nhóm sân: nhận kết quả đổi người thắng của nội dung đã chốt',
      'Nội dung ĐK khác có 1 trận chia cho "Sân Z" chưa về → Kết quả & In / In / xuất',
      'Lưu điểm Quyền có giờ nhận / nguồn → biên bản lượt; chọn khổ A5',
    ],
    expected: '1 HCĐ: chưa chọn thì không chốt được (BRONZE_UNDECIDED), chọn xong còn đúng 1 HCĐ; đồng bộ ghi đè bị đưa vào đối chiếu RESULT_LOCKED, kết quả chốt không đổi, chọn "bản nhận về" bị chặn 423; dải cảnh báo nêu "Sân Z" và trận 3, bản in nội dung đó ghi "Tạm tính", không khối chữ ký; biên bản lượt có cột Giờ nhận, Nguồn "Điện thoại" / "Nhập tay"; A5 xem trước khổ A5',
  }, async (c, a) => {
    const p = a.page;
    const api = a.api;
    const errs0 = a.errors.length;
    const rules0 = (await api.get('/results/rules')).body?.data;
    const courts0 = (await api.get('/court/courts')).body?.data;
    const hadGroup = !!(await api.get('/court/sync/status')).body?.data?.in_group;
    const mk = async (name) => {
      const dk = await importSheet(api, `DK-${name}`, [DK_HEAD,
        [1, '45kg -Nam', 'BK', `A ${name}`, 'CLB BTA Một', 'vietnam', `B ${name}`, 'CLB BTA Hai', 'vietnam', 'THPT'],
        [2, '45kg -Nam', 'BK', `C ${name}`, 'CLB BTA Ba', 'vietnam', `D ${name}`, 'CLB BTA Bốn', 'vietnam', 'THPT'],
        [3, '45kg -Nam', 'CK', 'win.1', null, 'vietnam', 'win.2', null, 'vietnam', 'THPT']]);
      return { dkId: dk.dkId, ms: (await matchesOf(api, dk.dkId)).sort((x, y) => Number(x.match_no) - Number(y.match_no)) };
    };
    let groupMade = false;
    let gapDk = null;
    try {
      // ── 1 HCĐ ──
      const one = await mk(`Một HCĐ ${S.tag}`);
      await finishDk(api, one.ms[0], 'red', 5, 2);
      await finishDk(api, one.ms[1], 'blue', 1, 4);
      await finishDk(api, one.ms[2], 'red', 6, 3);
      await api.put('/results/rules', { dkBronze: 1 });
      await go(p, '/');
      await go(p, `${RES}/${one.dkId}`);
      await p.locator('[data-testid=ranking-bronze-decision]').waitFor({ timeout: 15000 });
      c.eq(await p.locator('[data-testid=ranking-lock]').isDisabled(), true, 'Chốt phải khoá khi chưa chọn HCĐ');
      c.eq(await p.locator('[data-testid=ranking-dk-medals] li').count(), 2, 'Chưa chọn: chỉ Vàng, Bạc');
      const lk0 = await api.post(`/results/ranking/${one.dkId}/lock`, { confirmer: 'TT E2E', verified: true });
      c.eq(lk0.body?.code, 'BRONZE_UNDECIDED', 'Chốt khi chưa chọn HCĐ');
      await p.locator('[data-testid=ranking-bronze-pick]').filter({ hasText: `B ${'Một HCĐ ' + S.tag}` }).click();
      await waitFor(async () => (await p.locator('[data-testid=ranking-dk-medals] li').count()) === 3, { timeout: 10000, label: 'HCĐ sau khi chọn' });
      const mt = await p.locator('[data-testid=ranking-dk-medals]').innerText();
      c.check(mt.includes(`B Một HCĐ ${S.tag}`) && !mt.includes(`C Một HCĐ ${S.tag}`), 'Danh sách huy chương 1 HCĐ: ' + mt.replace(/\s+/g, ' '));
      c.check((await p.locator('[data-testid=ranking-dk-bronze-note]').innerText()).includes('1 HCĐ'), 'Ghi chú 1 HCĐ');
      const lk = await api.post(`/results/ranking/${one.dkId}/lock`, { confirmer: 'TT E2E', verified: true });
      c.eq(lk.body?.data?.locked, true, 'Chốt sau khi chọn HCĐ: ' + JSON.stringify(lk.body).slice(0, 160));
      c.eq((lk.body?.data?.lock?.medals || []).filter((m) => m.medal === 'bronze').length, 1, 'Bản chốt có 1 HCĐ');

      // ── Chặn đồng bộ sau khi chốt ──
      if (!hadGroup) {
        const g = await api.post('/court/group/create', {});
        c.eq(g.status, 200, 'Tạo nhóm sân: ' + JSON.stringify(g.body).slice(0, 160));
        groupMade = true;
      }
      const gid = (await api.get('/court/group')).body?.data?.group?.id;
      const fin = one.ms[2];
      const push = await api.post('/court/sync/push', { group_id: gid, from: { label: 'Sân Z' }, items: [{ kind: 'match', ref: `${one.dkId}:3`, competition_dk_id: one.dkId, match_no: 3,
        fields: { ...fin, id: undefined, winner: 'blue', match_status: 'FIN', edit_rev: 99 } }] });
      c.eq(push.body?.data?.conflict, 1, 'Đồng bộ ghi đè nội dung đã chốt phải thành đối chiếu: ' + JSON.stringify(push.body).slice(0, 200));
      const cf = ((await api.get('/court/sync/conflicts')).body?.data?.conflicts || []).find((x) => x.reason === 'RESULT_LOCKED' && String(x.ref || '').startsWith(`${one.dkId}:`));
      c.check(!!cf, 'Không có đối chiếu RESULT_LOCKED');
      if (cf) {
        const rs = await api.post(`/court/sync/conflicts/${cf.id}/resolve`, { choose: 'incoming' });
        c.eq(rs.status, 423, 'Chọn bản nhận về khi đã chốt');
        await api.post(`/court/sync/conflicts/${cf.id}/resolve`, { choose: 'local' });
      }
      const after = await resRank(api, one.dkId);
      c.eq(after.champion, `A Một HCĐ ${S.tag}`, 'Kết quả chốt bị ghi đè');
      c.eq(!!after.changed, false, 'Nội dung chốt bị đổi sau đồng bộ');

      // ── R6b: còn sân chưa gửi kết quả ──
      const gap = await mk(`Sân Z ${S.tag}`);
      gapDk = gap.dkId;
      await finishDk(api, gap.ms[0], 'red', 5, 2);
      const self = courts0?.self || 'Sân A';
      const sp = await api.put('/court/split', { courts: [...new Set([...(courts0?.courts || [self]), 'Sân Z'])], assignments: [{ competition_dk_id: gap.dkId, match_no: 3, court: 'Sân Z' }] });
      c.eq(sp.status, 200, 'Chia trận cho Sân Z');
      await go(p, '/');
      await go(p, RES);
      const ban = p.locator('[data-testid=results-court-gap]');
      await ban.waitFor({ timeout: 15000 });
      const bt = await ban.innerText();
      c.check(bt.includes('Sân Z') && /trận 3 · /.test(bt) && bt.includes('Tạm tính'), 'Dải cảnh báo R6b: ' + bt.replace(/\s+/g, ' '));
      await go(p, printPathE2E({ dk: gap.dkId }));
      const pv = p.locator('[data-testid=print-preview]');
      await pv.locator('[data-testid=results-print-page]').first().waitFor({ timeout: 15000 });
      await p.locator('[data-testid=results-court-gap]').waitFor({ timeout: 10000 });
      c.eq((await pv.locator('[data-testid=results-print-draft]').first().innerText()).trim().toLowerCase(), 'tạm tính', 'Dấu chìm "Tạm tính"');
      c.eq(await pv.locator('[data-testid=results-print-signers]').count(), 0, 'Bản tạm tính không có khối chữ ký');

      // ── A5 ──
      await p.selectOption('[data-testid=print-paper]', 'A5');
      await waitFor(async () => (await pv.locator('[data-paper=A5]').count()) > 0, { timeout: 5000, label: 'xem trước khổ A5' });
      await p.selectOption('[data-testid=print-paper]', 'A4');

      // ── R11: giờ nhận / nguồn ──
      const R = await rankedData(api);
      const t0 = R.teams[0];
      const meta = { judge1: { at: '2026-11-29T02:12:03Z', src: 'phone' }, judge2: { at: '2026-11-29T02:12:05Z', src: 'manual' } };
      if ((await resRank(api, R.dkId, R.content)).locked) await api.post(`/results/ranking/${R.dkId}/unlock`, { content: R.content, reason: 'E2E thêm giờ nhận', by: 'E2E' });
      const sv = await api.post('/competition-match-team/save-score', { match_id: t0.id, scores: { judge1: 9, judge2: 9, judge3: 9, judge4: 9, judge5: 9, total: 27, meta }, config_system: { so_giam_dinh: 5 }, referrers: [] });
      c.eq(sv.status, 200, 'Lưu điểm kèm giờ nhận');
      await go(p, printPathE2E({ template: 'record', dk: R.dkId, content: R.content, match: t0.id }));
      const jt = pv.locator('[data-testid=results-record-judges]').first();
      await jt.waitFor({ timeout: 15000 });
      const src = await pv.locator('[data-testid=results-record-source]').allInnerTexts();
      c.eq(src.slice(0, 3).map((x) => x.trim()).join('|'), 'Điện thoại|Nhập tay|—', 'Cột Nguồn');
      const at = await pv.locator('[data-testid=results-record-recv-at]').allInnerTexts();
      c.check(/^\d\d:12:03$/.test(at[0].trim()) && at[2].trim() === '—', 'Cột Giờ nhận: ' + at.join('|'));
      c.check((await jt.innerText()).includes('Giờ nhận'), 'Thiếu tiêu đề cột Giờ nhận');
      c.check((await pv.innerText()).includes('GĐ2 nhập tay'), 'Nhật ký lượt chưa ghi GĐ nhập tay');
    } finally {
      await api.put('/results/rules', { dkBronze: rules0?.dkBronze ?? 2 });
      if (gapDk) await api.put('/court/split', { assignments: [{ competition_dk_id: gapDk, match_no: 3, court: null }] });
      if (courts0?.courts) await api.put('/court/courts', { courts: courts0.courts });
      if (groupMade) await api.post('/court/group/leave', {});
    }
    c.eq(a.errors.slice(errs0).length, 0, 'Lỗi JS: ' + a.errors.slice(errs0).join(' | '));
  });

  // ════════════════════════ 70 · Đồng bộ LAN (A = app thật, B = máy thứ hai) ════════════════════════
  const openSync = async (p) => {
    await go(p, '/');
    await go(p, SYNC);
    await p.getByRole('heading', { name: 'Đồng bộ & sao lưu' }).first().waitFor({ timeout: 15000 });
    await btn(p, 'Kết nối…').or(btn(p, 'Gửi toàn bộ dữ liệu')).first().waitFor({ timeout: 15000 });
  };
  /** Nút "Kết nối…" → nhập địa chỉ → Kết nối; trả thời gian chờ (ms) */
  const connectTo = async (p, addr) => {
    await btn(p, 'Kết nối…').click();
    await p.locator('#sync-target-ip').fill(addr);
    await clearToasts(p);
    const t0 = Date.now();
    await p.getByRole('button', { name: 'Kết nối', exact: true }).click();
    return t0;
  };
  const sendAll = async (p) => {
    await clearToasts(p);
    await btn(p, 'Gửi toàn bộ dữ liệu').click();
    // Figma S1b: hộp "Gửi dữ liệu sang …" chọn nhóm dữ liệu (thay cho hộp xác nhận OK)
    await p.getByTestId('lan-send-confirm').click();
  };
  const sessionsOf = async (api) => (await api.get('/sync/staging/sessions')).body?.data || [];
  /** Máy B (không giao diện) duyệt & áp dụng mọi phiên đang chờ – như bấm "Áp dụng vào hệ thống" */
  const applyPending = async (api) => {
    const out = [];
    for (const s of await sessionsOf(api)) if (s.pending_count > 0) out.push((await api.post(`/sync/staging/${s.session_id}/apply`, {})).body);
    return out;
  };
  /** Máy B gửi bảng competition_dk (lọc theo tên) sang máy A như nút "Gửi sang …" của B */
  const bSendToA = async (names) => {
    const ex = await S.B.api.get('/sync/export?tables=competition_dk');
    const rows = (ex.body?.data?.competition_dk || []).filter((r) => names.includes(r.sheet_name));
    const session_id = `sync_${Date.now()}_e2eB`;
    const r = await (await app()).api.post('/sync/import-staging', { table: 'competition_dk', data: rows, session_id, source_ip: '127.0.0.1' });
    if (r.status !== 200) throw new Error('B gửi sang A lỗi ' + r.status);
    return session_id;
  };
  /** Máy A (giao diện): banner gói chờ duyệt → Xem và duyệt → (tuỳ chỉnh) → Áp dụng N mục (Figma S1e/S1f) */
  const applyOnA = async (p, before) => {
    await openSync(p);
    await p.getByText(/gói dữ liệu nhận đang chờ duyệt/).waitFor({ timeout: 15000 });
    await btn(p, 'Xem và duyệt').first().click();
    // nhiều gói đang chờ → danh sách gói: mở gói mới nhất
    if (!(await p.getByTestId('lan-review').count())) {
      await p.getByTestId('lan-packages').waitFor({ timeout: 15000 });
      await p.getByTestId('lan-packages').getByRole('button', { name: 'Xem và duyệt' }).first().click();
    }
    await p.getByTestId('lan-apply').waitFor({ timeout: 15000 });
    await p.getByTestId('lan-review-row').first().waitFor({ timeout: 15000 });
    if (before) await before();
    await clearToasts(p);
    await p.getByTestId('lan-apply').click();
    return toast(p, 'Áp dụng thành công');
  };
  const SYN_DK = `DK-Đồng bộ ${S.tag}`;
  const SYN_DOL = `DOL-Đồng bộ ${S.tag}`;

  ui({
    id: 'SYN-M-01', area: '70-sync', title: 'Đồng bộ toàn bộ giữa 2 máy trong cùng mạng LAN (cả 2 chiều)', kind: 'happy', priority: 'P0',
    steps: ['Máy A (app): Đồng bộ & sao lưu → Kết nối… → nhập IP:cổng của máy B → Kết nối', 'Máy A: Gửi toàn bộ dữ liệu → Gửi N bản ghi', 'Máy B: duyệt các phiên chờ → áp dụng', 'Chiều ngược lại: máy B gửi 1 giải sang A; máy A thấy thông báo gói chờ duyệt → Xem và duyệt → Áp dụng N mục'],
    expected: 'A báo "Kết nối thành công" và "Đã nối với <B>"; gửi xong báo "Đồng bộ toàn bộ dữ liệu thành công!"; B có giải đối kháng đủ 3 trận và nội dung quyền đúng 2 VĐV (không nhân đôi); A nhận giải của B đủ 4 trận, phiên chuyển hết chờ',
  }, async (c, a) => {
    const p = a.page;
    await importSheet(a.api, SYN_DK, [DK_HEAD, ...dkRows().slice(0, 3)]);
    await importSheet(a.api, SYN_DOL, [['DOL', 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi'], [1, 'DOL', 'Đồng Bộ Một', 'P. A', 'Quyền'], [2, 'DOL', 'Đồng Bộ Hai', 'P. B', 'Quyền']]);
    await openSync(p);
    await connectTo(p, `127.0.0.1:${S.B.port}`);
    await toast(p, 'Kết nối thành công');
    await p.getByText(`Đã nối với 127.0.0.1:${S.B.port}`).waitFor({ timeout: 5000 });
    await sendAll(p);
    await toast(p, 'Đồng bộ toàn bộ dữ liệu thành công!', { timeout: 60000 });
    const ses = (await sessionsOf(S.B.api)).filter((s) => s.pending_count > 0);
    c.eq(ses.length, 1, 'Số phiên chờ trên B (1 lần gửi = 1 phiên)');
    const staged = (await S.B.api.get(`/sync/staging/${ses[0].session_id}`)).body?.data || [];
    c.check(staged.some((r) => r.table_name === 'competition_dk') && staged.some((r) => r.table_name === 'competition_match_team'), 'Phiên thiếu bảng Danh sách tổng / Quyền');
    const res = await applyPending(S.B.api);
    c.eq(res.filter((x) => !x?.success).length, 0, 'Áp dụng trên B lỗi: ' + JSON.stringify(res).slice(0, 200));
    const errs = res.flatMap((x) => x?.data?.errors || []);
    c.eq(errs.length, 0, 'Lỗi khi áp dụng trên B: ' + JSON.stringify(errs).slice(0, 200));
    const onB = await dkByName(S.B.api, SYN_DK);
    c.eq(onB.length, 1, 'Số giải ĐK trên B');
    c.eq((await matchesOf(S.B.api, onB[0].id)).length, 3, 'Số trận trên B');
    const dolB = await dkByName(S.B.api, SYN_DOL);
    c.eq(dolB.length, 1, 'Số nội dung Quyền trên B');
    let nTeams = 0;
    for (const d of dolB) nTeams += (await teamsOf(S.B.api, d.id)).length;
    c.eq(nTeams, 2, 'Số VĐV Quyền trên B (nhân đôi?)');

    // Chiều B → A
    const fromB = `DK-Từ máy B ${S.tag}`;
    await importSheet(S.B.api, fromB, [DK_HEAD, ...dkRows().slice(0, 4)]);
    const sid = await bSendToA([fromB]);
    const msg = await applyOnA(p);
    // Bản ERP: "Áp dụng thành công N mục từ <máy>: a thêm mới · b cập nhật · c bỏ qua." (bản cũ: "N records đã được cập nhật")
    c.check(/[1-9]\d* (records|mục|bản ghi)/.test(msg), 'Thông báo áp dụng không nêu số bản ghi: ' + msg.replace(/\s+/g, ' '));
    const onA = await dkByName(a.api, fromB);
    c.eq(onA.length, 1, 'Giải từ B trên A');
    c.eq((await matchesOf(a.api, onA[0].id)).length, 4, 'Số trận trên A');
    c.eq((await sessionsOf(a.api)).find((s) => s.session_id === sid)?.pending_count, 0, 'Phiên trên A vẫn chờ');
  });

  ui({
    id: 'SYN-M-02', area: '70-sync', title: 'Gửi từng dòng đã chọn (kết quả vài trận) sang máy tổng hợp', kind: 'happy', priority: 'P1',
    steps: ['Máy A chấm xong 2 trận đối kháng của giải đã đồng bộ', 'Đồng bộ → Xem bản ghi (Danh sách tổng) → Xem giải → tích 2 dòng → Gửi đồng bộ', 'Máy B: duyệt phiên → áp dụng'],
    expected: 'A báo "Đã gửi 2 dòng"; B (không phải A) nhận phiên; 2 trận trên B có trạng thái kết thúc, người thắng và lịch sử như A; trận còn lại giữ nguyên',
  }, async (c, a) => {
    const p = a.page;
    const [dkA] = await dkByName(a.api, SYN_DK);
    c.check(dkA, 'Thiếu giải đồng bộ (SYN-M-01)');
    const [dkB] = await dkByName(S.B.api, SYN_DK);
    c.check(dkB, 'B chưa có giải (SYN-M-01)');
    const msA = (await matchesOf(a.api, dkA.id)).sort((x, y) => Number(x.match_no) - Number(y.match_no));
    for (const [i, w] of [[0, 'red'], [1, 'blue']]) {
      await a.api.put(`/competition-match/${msA[i].id}/winner`, { winner: w });
      await a.api.post(`/competition-match/${msA[i].id}/history`, { match_id: msA[i].id, red_score: w === 'red' ? 5 : 2, blue_score: w === 'red' ? 1 : 4, round: 3, round_type: 'NORMAL', status: 'FIN', action_type: 'finish', action_by: w, notes: 'Kết thúc', logs: [{ actionType: 'finish', team: w }], roundHistory: [] });
      await a.api.put(`/competition-match/${msA[i].id}/status`, { status: 'FIN' });
    }
    const aSessions = (await sessionsOf(a.api)).length;
    const bBefore = (await sessionsOf(S.B.api)).length;
    await openSync(p);
    await connectTo(p, `127.0.0.1:${S.B.port}`);
    await toast(p, 'Kết nối thành công');
    await p.getByRole('tab', { name: 'Dữ liệu trên máy này' }).click();
    const tr = p.locator('tr').filter({ hasText: 'competition_dk' }).first();
    await tr.getByRole('button', { name: 'Xem bản ghi' }).click();
    const rec = p.locator('tr').filter({ has: p.getByRole('checkbox', { name: `ID ${dkA.id}`, exact: true }) }).first();
    await rec.getByRole('button', { name: /^Xem/ }).first().click();
    // Thẻ của giải trong chế độ xem gộp: bấm để mở rồi tích dòng #1, #2
    if (!(await p.getByRole('checkbox', { name: '#1', exact: true }).count())) await p.getByText(SYN_DK).last().click();
    await p.getByRole('checkbox', { name: '#1', exact: true }).first().check();
    await p.getByRole('checkbox', { name: '#2', exact: true }).first().check();
    await clearToasts(p);
    await btn(p, /Gửi đồng bộ/).click();
    await toast(p, 'Đã gửi 2 dòng', { timeout: 30000 });
    c.eq((await sessionsOf(a.api)).length, aSessions, 'Dữ liệu bị gửi về chính máy A');
    c.check((await sessionsOf(S.B.api)).length > bBefore, 'B không nhận phiên');
    const res = await applyPending(S.B.api);
    c.eq(res.flatMap((x) => x?.data?.errors || []).length, 0, 'Lỗi áp dụng trên B: ' + JSON.stringify(res).slice(0, 200));
    const msB = (await matchesOf(S.B.api, dkB.id)).sort((x, y) => Number(x.match_no) - Number(y.match_no));
    c.eq(msB.length, 3, 'Số trận trên B');
    c.eq(msB.map((m) => `${m.match_status}/${m.winner || ''}`).join(','), 'FIN/red,FIN/blue,WAI/', 'Trạng thái/người thắng trên B');
    for (const i of [0, 1]) {
      const h = (await S.B.api.get(`/competition-match/${msB[i].id}/history`)).body?.data || [];
      c.check(h.length >= 1, `Trận ${i + 1} trên B không có lịch sử`);
      c.eq(`${h[0]?.red_score}-${h[0]?.blue_score}`, i === 0 ? '5-1' : '2-4', `Điểm trận ${i + 1} trên B`);
    }
  });

  ui({
    id: 'SYN-M-03', area: '70-sync', title: 'Máy đích tắt / sai IP / khác mạng', kind: 'error', priority: 'P1',
    steps: ['Kết nối tới IP không tồn tại (10.255.255.1)', 'Kết nối tới IP:cổng không có máy nào chạy', 'Nhập địa chỉ sai định dạng', 'Kết nối đúng máy C rồi tắt máy C → Gửi toàn bộ dữ liệu', 'Quét mạng'],
    expected: 'IP không tồn tại: báo hết thời gian chờ dưới ô nhập trong ≤ 10 giây; cổng không có máy: báo "Không kết nối được máy kia"; địa chỉ sai: báo "Địa chỉ chưa đúng"; máy đích tắt: bảng "Mất kết nối với …" có "Gửi tiếp từ lô k", nút trở lại bình thường; quét mạng xong (≤ 90 giây) báo kết quả, không treo',
  }, async (c, a) => {
    const p = a.page;
    await openSync(p);
    let t0 = await connectTo(p, '10.255.255.1');
    // Figma S1a: lỗi kết nối hiện ngay dưới ô nhập (bản cũ: thông báo nổi)
    const fieldErr = (re, timeout) => p.locator('[role="alert"]', { hasText: re }).first().waitFor({ timeout });
    // IP không định tuyến được: tuỳ mạng là hết thời gian chờ hoặc lỗi mạng ngay
    await fieldErr(/thời gian chờ|Không kết nối được máy kia/, 15000);
    c.check(Date.now() - t0 <= 10000, `Báo timeout sau ${Date.now() - t0} ms`);
    c.eq(await p.getByRole('button', { name: 'Kết nối', exact: true }).isEnabled(), true, 'Nút Kết nối không trở lại');
    await p.locator('#sync-target-ip').fill(`127.0.0.1:${await deadPort()}`);
    await clearToasts(p);
    await p.getByRole('button', { name: 'Kết nối', exact: true }).click();
    await fieldErr(/Không kết nối được máy kia/, 10000);
    await p.locator('#sync-target-ip').fill('abc.def');
    await p.getByRole('button', { name: 'Kết nối', exact: true }).click();
    await fieldErr(/Địa chỉ chưa đúng/, 5000);
    await p.keyboard.press('Escape');
    // Máy đích tắt giữa chừng
    const C = await startMachine({ name: 'ui-c', port: 6852 });
    await openSync(p);
    await connectTo(p, `127.0.0.1:${C.port}`);
    await toast(p, 'Kết nối thành công');
    await C.stop();
    t0 = Date.now();
    await sendAll(p);
    // Figma S1d: bảng "Mất kết nối với …" giữ lô đang dở, có "Gửi tiếp từ lô k"
    const panel = p.getByTestId('lan-send-progress');
    await panel.filter({ hasText: 'Mất kết nối với' }).waitFor({ timeout: 40000 });
    c.check(Date.now() - t0 <= 35000, `Báo lỗi sau ${Date.now() - t0} ms`);
    c.check(await panel.getByRole('button', { name: /^Gửi tiếp từ lô \d+/ }).isVisible(), 'Thiếu nút Gửi tiếp');
    await panel.getByRole('button', { name: 'Đóng', exact: true }).click();
    await waitFor(async () => btn(p, 'Gửi toàn bộ dữ liệu').isEnabled(), { timeout: 5000, label: 'nút Gửi toàn bộ trở lại' });
    await btn(p, 'Ngắt').click();
    // Quét mạng (màn hình tự quét 1 lần khi mở – chờ xong rồi bấm quét lại)
    await waitFor(async () => (await btn(p, 'Quét mạng').count()) > 0, { timeout: 90000, interval: 1000, label: 'lượt tự quét khi mở màn xong' });
    t0 = Date.now();
    await btn(p, 'Quét mạng').click();
    await waitFor(async () => (await p.getByText('Đang quét...').count()) === 0, { timeout: 90000, interval: 1000, label: 'quét mạng xong' });
    const dlgText = await p.locator('[role="dialog"]').last().innerText();
    const none = dlgText.includes('Không tìm thấy máy nào đang trực tuyến');
    c.note(`Quét mạng ${Math.round((Date.now() - t0) / 1000)} giây – ${none ? 'không tìm thấy máy' : 'có máy khác trong mạng LAN thật'}`);
    c.check(none || /Máy tìm thấy trong mạng · [1-9]/.test(dlgText), 'Quét xong không hiện kết quả');
    await p.keyboard.press('Escape');
  });

  ui({
    id: 'SYN-M-04', area: '70-sync', title: 'Xung đột: cả 2 máy cùng sửa một giải', kind: 'error', priority: 'P1',
    steps: ['A và B cùng có giải X (6 trận); A (máy nhận) sửa VĐV dòng 3, B sửa VĐV dòng 5', 'B gửi giải X sang A', 'A: Xem và duyệt → dòng X → Đổi → Cập nhật vào nội dung có sẵn → đích = giải X của A → Lưu cách xử lý → Áp dụng'],
    expected: 'Trước khi áp dụng A thấy cảnh báo "Bản ghi ID … trên máy này sẽ bị THAY bằng dữ liệu nhận"; sau áp dụng A vẫn 1 giải X, dữ liệu = bản của B (dòng 5 mới, dòng 3 về bản B), danh sách trận đủ 6 trận với tên mới',
  }, async (c, a) => {
    const p = a.page;
    const X = `DK-Xung đột ${S.tag}`;
    const base = [DK_HEAD, ...dkRows().slice(0, 6)];
    await importSheet(S.B.api, X, base);
    const sid0 = await bSendToA([X]);
    await a.api.post(`/sync/staging/${sid0}/apply`, {});
    const [xA] = await dkByName(a.api, X);
    const [xB] = await dkByName(S.B.api, X);
    c.check(xA && xB, 'Chuẩn bị giải X trên 2 máy lỗi');
    const row = (r, name) => { const x = [...base[r]]; x[3] = name; return x; };
    await a.api.put(`/competition-dk/${xA.id}/row/2`, { data: row(3, 'A Sửa Dòng 3') });
    await S.B.api.put(`/competition-dk/${xB.id}/row/4`, { data: row(5, 'B Sửa Dòng 5') });
    await S.B.api.put(`/competition-dk/${xB.id}`, { sheet_name: X, file_name: xB.file_name, data: parse((await S.B.api.get('/competition-dk/' + xB.id)).body.data.data) });
    await bSendToA([X]);
    let warned = false;
    await applyOnA(p, async () => {
      // Figma S1f/S1g: dòng của X → Đổi → Cập nhật vào nội dung có sẵn → chọn đích = X của A → Lưu cách xử lý
      const row = p.getByTestId('lan-review-row').filter({ hasText: X }).first();
      await row.getByRole('button', { name: /^Đổi cách xử lý/ }).click();
      await p.getByLabel('Cập nhật vào nội dung có sẵn').check();
      await p.locator('#pcm-search').fill(X);
      await p.getByRole('option', { name: new RegExp(`ID ${xA.id}\\b`) }).click();
      warned = await p.getByText(new RegExp(`Bản ghi ID ${xA.id} trên máy này sẽ bị THAY bằng dữ liệu nhận`)).isVisible();
      await p.getByTestId('lan-map-save').click();
      await row.filter({ hasText: 'Cập nhật' }).waitFor({ timeout: 5000 });
    });
    c.check(warned, 'Không cảnh báo dữ liệu máy nhận sẽ bị thay');
    const after = await dkByName(a.api, X);
    c.eq(after.length, 1, 'Số giải X trên A');
    const data = parse(after[0].data);
    c.eq(data[5][3], 'B Sửa Dòng 5', 'Dòng 5 = bản của B');
    c.eq(data[3][3], base[3][3], 'Dòng 3 = bản của B (đã cảnh báo)');
    const ms = (await matchesOf(a.api, after[0].id)).sort((x, y) => Number(x.match_no) - Number(y.match_no));
    c.eq(ms.length, 6, 'Số trận sau khi cập nhật');
    c.eq(ms[4]?.red_name, 'B Sửa Dòng 5', 'Trận 5 dùng tên mới');
  });

  ui({
    id: 'SYN-M-05', area: '70-sync', title: 'Mất mạng giữa lúc gửi dữ liệu nhiều phần', kind: 'error', priority: 'P1',
    steps: ['Máy A có > 100 bản ghi giải', 'Kết nối qua đường mạng giả (proxy) tới máy B → Gửi toàn bộ dữ liệu', 'Mạng đứt ngay sau phần đầu tiên (100 bản ghi)', 'Máy B xem danh sách phiên, xoá phiên dở dang'],
    expected: 'A hiện bảng "Mất kết nối" dừng ở lô 2, nút trở lại bình thường; B chỉ có 1 phiên mới (100 bản ghi) ở trạng thái chờ, KHÔNG tự áp dụng (số giải trên B không đổi); xoá được phiên dở dang',
  }, async (c, a) => {
    const p = a.page;
    const need = 105 - (await listDk(a.api)).length;
    for (let i = 0; i < need; i++) {
      const r = await a.api.post('/competition-dk', { sheet_name: `DK-Nhiều ${i} ${S.tag}`, file_name: 'nhieu.xlsx', data: [DK_HEAD, dkRows()[0]] });
      if (!r.body?.success) throw new Error('Tạo giải lỗi');
    }
    const proxy = await startProxy(S.B.base + '/');
    let n = 0;
    // Đứt mạng ngay sau phần đầu (POST thật – bỏ qua OPTIONS preflight của trình duyệt)
    proxy.intercept = (req) => { if (req.method === 'POST' && req.url.includes('/import-staging') && ++n === 1) proxy.mode = 'down'; return null; };
    try {
      const bDk = (await listDk(S.B.api)).length;
      const bSes = new Set((await sessionsOf(S.B.api)).map((s) => s.session_id));
      await openSync(p);
      await connectTo(p, proxy.url.replace(/^http:\/\//, '').replace(/\/.*$/, ''));
      await toast(p, 'Kết nối thành công');
      await sendAll(p);
      // Figma S1d: bảng "Mất kết nối với …" (đã gửi 100/N, dừng ở lô 2)
      const panel = p.getByTestId('lan-send-progress').filter({ hasText: 'Mất kết nối với' });
      await panel.waitFor({ timeout: 45000 });
      c.check(/dừng ở lô 2\//.test(await panel.innerText()), 'Không nêu lô đang dở: ' + (await panel.innerText()).replace(/\s+/g, ' '));
      await panel.getByRole('button', { name: 'Đóng', exact: true }).click();
      await waitFor(async () => btn(p, 'Gửi toàn bộ dữ liệu').isEnabled(), { timeout: 5000, label: 'nút Gửi toàn bộ trở lại' });
      const fresh = (await sessionsOf(S.B.api)).filter((s) => !bSes.has(s.session_id));
      c.eq(fresh.length, 1, 'Số phiên mới trên B');
      c.eq(fresh[0]?.total_records ?? fresh[0]?.pending_count, 100, 'Số bản ghi của phiên dở dang');
      c.check(fresh[0]?.pending_count > 0, 'Phiên dở dang không ở trạng thái chờ');
      c.eq((await listDk(S.B.api)).length, bDk, 'B tự áp dụng dữ liệu thiếu');
      await S.B.api.del(`/sync/staging/${fresh[0].session_id}`);
      c.check(!(await sessionsOf(S.B.api)).some((s) => s.session_id === fresh[0].session_id), 'Không xoá được phiên dở dang');
      await btn(p, 'Ngắt').click();
    } finally { await proxy.close(); }
  });

  // ════════════════════════ 86 · Giải trực tuyến (màn mới) ════════════════════════
  const openOnline = async (p) => {
    await openCM(p);
    await btn(p, 'Giải trực tuyến').click();
    await p.getByText('Giải trên cổng đăng ký').waitFor({ timeout: 15000 });
    await waitFor(async () => !(await btn(p, 'Tải lại').isDisabled()), { timeout: 20000, label: 'tải danh sách giải' });
  };
  const ONL = { area: '86-registration' };

  ui({
    ...ONL, id: 'ONL-UI-01', title: 'Giải trực tuyến: danh sách giải từ cổng, chọn sân', kind: 'happy', priority: 'P0',
    steps: ['Trên cổng: tạo giải 2 sân (ĐK sân 1 đã bốc thăm, Đơn luyện sân 2), 1 đơn vị đăng ký, duyệt, bắt đầu', 'App: Giải & nội dung → Giải trực tuyến'],
    expected: 'Bảng có giải: tên, ngày thi, 2 sân, "— / vN", nhãn "Chưa nạp"; ô "Sân của máy này" có Sân 1, Sân 2; nút Nạp bị khoá khi chưa xem trước',
  }, async (c, a) => {
    if (!(await onlineBackendReady())) { c.note('Backend chưa có API giải trực tuyến'); return 'skip'; }
    S.onl = await createPortalEvent(a.api, S.tag);
    const p = a.page;
    await openOnline(p);
    const row = p.locator('tbody tr').filter({ hasText: S.onl.ev.name }).first();
    await row.waitFor({ timeout: 15000 });
    const txt = (await row.innerText()).replace(/\s+/g, ' ');
    c.check(/\b2\b/.test(txt), 'Không hiện số sân 2: ' + txt);
    c.check(/— \/ v\d+/.test(txt), 'Cột phiên bản sai: ' + txt);
    c.check(txt.includes('Chưa nạp'), 'Thiếu nhãn "Chưa nạp": ' + txt);
    S.onlVersion = Number(/v(\d+)/.exec(txt)[1]);
    await row.click();
    const sel = p.locator('select').filter({ has: p.locator('option', { hasText: 'Sân 2' }) }).first();
    c.eq((await sel.locator('option').allInnerTexts()).map((x) => x.trim()).join(','), 'Sân 1,Sân 2', 'Danh sách sân');
    c.eq(await btn(p, /^Nạp v\d+ về máy/).isDisabled(), true, 'Nạp được khi chưa xem trước');
  });

  ui({
    ...ONL, id: 'ONL-UI-02', title: 'Giải trực tuyến: xem trước theo sân rồi nạp về máy', kind: 'happy', priority: 'P0',
    steps: ['Chọn Sân 1 → Xem trước', 'Nạp vN về máy', 'Xem trước lại', 'Về danh sách nội dung'],
    expected: 'Xem trước chỉ có nội dung sân 1 (ĐK, "Thêm mới", số trận); không có Đơn luyện sân 2; nạp hiện hộp "Đã nạp gói vN về máy"; mục "Đã nạp trên máy này" có giải (Sân 1), nhãn "Mới nhất"; xem trước lại: "Đã có bản này" và không cho nạp; danh sách nội dung có nội dung ĐK vừa nạp',
  }, async (c, a) => {
    if (!S.onl) return 'skip';
    const p = a.page;
    await openOnline(p);
    await p.locator('tbody tr').filter({ hasText: S.onl.ev.name }).first().click();
    const sel = p.locator('select').filter({ has: p.locator('option', { hasText: 'Sân 2' }) }).first();
    await sel.selectOption('1');
    await btn(p, 'Xem trước', { exact: true }).click();
    await p.getByText(`Xem trước v${S.onlVersion} · Sân 1`).waitFor({ timeout: 20000 });
    const pvText = await p.locator('main').innerText();
    c.check(pvText.includes(S.onl.dk.name), 'Xem trước thiếu nội dung ĐK sân 1');
    c.check(!pvText.includes(S.onl.dol.name), 'Xem trước có nội dung sân 2');
    c.check(/Thêm mới/.test(pvText), 'Không ghi cách nạp "Thêm mới"');
    await clearToasts(p);
    await btn(p, /^Nạp v\d+ về máy/).click();
    // Figma S6b: hộp tổng kết thay cho thông báo nổi
    const dlg = p.locator('[role=dialog]').filter({ hasText: `Đã nạp gói v${S.onlVersion} về máy` });
    // Gốc [role=dialog] của WsDialog rộng 0px (con là fixed) → Playwright coi là ẩn; chờ nút bên trong
    await dlg.getByRole('button', { name: /Đóng/ }).waitFor({ timeout: 30000 });
    c.check((await dlg.innerText()).includes(S.onl.ev.name), 'Hộp tổng kết thiếu tên giải');
    await dlg.getByRole('button', { name: /Đóng/ }).click();
    await p.getByText('Đã nạp trên máy này').waitFor({ timeout: 15000 });
    const row = p.locator('tbody tr').filter({ hasText: S.onl.ev.name }).first();
    c.check((await row.innerText()).includes('Mới nhất'), 'Nhãn phiên bản không phải "Mới nhất"');
    c.check((await p.locator('main').innerText()).includes(`Sân 1`), 'Mục đã nạp không ghi sân');
    await btn(p, 'Xem trước', { exact: true }).click();
    await p.getByText('Đã có bản này').first().waitFor({ timeout: 20000 });
    c.eq(await btn(p, /^Nạp v\d+ về máy/).isDisabled(), true, 'Vẫn cho nạp lại bản đã có');
    await p.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('button', { name: 'Giải & nội dung' }).click();
    await p.locator('#cm-search').fill(S.onl.dk.name);
    await p.locator('tr').filter({ hasText: S.onl.dk.name }).first().waitFor({ timeout: 10000 });
    const dk = (await listDk(a.api)).find((x) => x.sheet_name.includes(S.onl.dk.name));
    c.check(dk && (await matchesOf(a.api, dk.id)).length === 2, 'Nội dung ĐK 3 VĐV phải có 2 trận');
  });

  /** Gói giải trực tuyến (file USB) tự dựng đúng hợp đồng */
  const filePackage = () => {
    const event = { id: uuid(), name: `Giải file UI ${S.tag}`, slug: `giai-file-ui-${S.tag}`, packageVersion: 3 };
    const dk = dkDrawnDivision({ name: `Nữ 50kg file ${S.tag}`, athletes: athletesOf(4, 'Nữ file') });
    const dol = teamDivision('DOL', { name: `Đơn luyện file ${S.tag}`, teams: onlTeamsOf(3, 1, 'DOL file') });
    return { event, dk, dol, pkg: buildPackage({ event, courtNo: 1, divisions: [dk, dol] }) };
  };
  const pickPackageFile = async (p, file) => {
    await p.locator('input[type="file"][accept*="json"]').setInputFiles(file);
  };

  ui({
    ...ONL, id: 'ONL-UI-03', title: 'Giải trực tuyến: nhập gói từ file (USB) – xem trước rồi nạp', kind: 'happy', priority: 'P0',
    steps: ['Giải trực tuyến → Nhập gói từ file → chọn file .json (gói 2 nội dung)', 'Xem trước từ file → Nạp v3 về máy'],
    expected: 'Xem trước ghi "Từ file: <tên file>", 2 nội dung "Thêm mới"; nạp hiện hộp "Đã nạp gói v3 về máy"; "Đã nạp trên máy này" có giải; trên máy có nội dung ĐK 4 VĐV (3 trận) và Đơn luyện 3 VĐV',
  }, async (c, a) => {
    const p = a.page;
    const F = filePackage();
    S.filePkg = F;
    const file = writeTmp(S.A, `goi-${S.tag}.json`, Buffer.from(JSON.stringify(F.pkg), 'utf8'));
    await openOnline(p);
    await pickPackageFile(p, file);
    await p.getByText(`Từ file: goi-${S.tag}.json`, { exact: false }).waitFor({ timeout: 20000 });
    const pvText = await p.locator('main').innerText();
    c.check(pvText.includes(F.dk.name) && pvText.includes(F.dol.name), 'Xem trước thiếu nội dung trong gói');
    c.eq((pvText.match(/Thêm mới/g) || []).length >= 2, true, 'Cách nạp không phải "Thêm mới"');
    await clearToasts(p);
    await btn(p, 'Nạp v3 về máy').click();
    const dlg3 = p.locator('[role=dialog]').filter({ hasText: 'Đã nạp gói v3 về máy' });
    // Gốc [role=dialog] của WsDialog rộng 0px (con là fixed) → Playwright coi là ẩn; chờ nút bên trong
    await dlg3.getByRole('button', { name: /Đóng/ }).waitFor({ timeout: 30000 });
    await dlg3.getByRole('button', { name: /Đóng/ }).click();
    await waitFor(async () => (await p.locator('main').innerText()).includes(F.event.name), { timeout: 10000, label: 'mục đã nạp có giải từ file' });
    const all = await listDk(a.api);
    const dk = all.find((x) => x.sheet_name === F.dk.sheetName);
    const dol = all.find((x) => x.sheet_name === F.dol.sheetName);
    c.check(dk && dol, 'Thiếu nội dung sau khi nạp');
    c.eq((await matchesOf(a.api, dk.id)).length, 3, 'Số trận ĐK');
    c.eq((await teamsOf(a.api, dol.id)).length, 3, 'Số VĐV Đơn luyện');
  });

  ui({
    ...ONL, id: 'ONL-UI-04', title: 'Giải trực tuyến: gói lỗi (sai mã kiểm tra / không phải JSON) bị từ chối', kind: 'error', priority: 'P0',
    steps: ['Nhập gói từ file: gói bị sửa tên VĐV (giữ mã sha256 cũ)', 'Nhập file không phải JSON'],
    expected: 'Cả 2 lần báo "Gói dữ liệu bị lỗi… Hãy tải lại gói từ cổng."; không hiện xem trước; dữ liệu trên máy không đổi',
  }, async (c, a) => {
    const p = a.page;
    const F = filePackage();
    const bad = JSON.parse(JSON.stringify(F.pkg));
    bad.divisions[0].data[1][3] = 'Người lạ';
    const before = (await listDk(a.api)).length;
    await openOnline(p);
    for (const [name, buf] of [[`goi-loi-${S.tag}.json`, Buffer.from(JSON.stringify(bad))], [`khong-phai-json-${S.tag}.json`, Buffer.from('{"format": "digisports.event-package/1", ')]]) {
      await clearToasts(p);
      await pickPackageFile(p, writeTmp(S.A, name, buf));
      const m = await toast(p, 'Gói dữ liệu bị lỗi', { timeout: 15000 });
      c.check(m.includes('Hãy tải lại gói từ cổng'), 'Thông báo thiếu hướng dẫn: ' + m);
      c.eq(await p.getByText(`Từ file: ${name}`).count(), 0, 'Vẫn hiện xem trước gói lỗi');
    }
    c.eq((await listDk(a.api)).length, before, 'Dữ liệu trên máy bị thay đổi');
  });

  ui({
    ...ONL, id: 'ONL-UI-05', title: 'Giải trực tuyến: mất mạng / máy chưa có mã thiết bị → báo lỗi rõ, vẫn dùng được gói từ file', kind: 'error', priority: 'P1',
    steps: ['Mạng tới máy chủ bị đứt → Tải lại', 'Mã thiết bị (deviceToken) bị xoá (cần kích hoạt lại) → Tải lại', 'Khôi phục mạng/mã → Tải lại'],
    expected: 'Mất mạng: cảnh báo "Mất kết nối máy chủ… Nhập gói từ file (USB)"; chưa có mã: "Máy chưa kích hoạt bản quyền (hoặc cần kích hoạt lại)…"; mục "Đã nạp trên máy này" vẫn hiện khi mất mạng; khôi phục thì danh sách giải hiện lại',
  }, async (c, a) => {
    const p = a.page;
    await openOnline(p);
    S.proxy.mode = 'down';
    try {
      await btn(p, 'Tải lại').click();
      await p.getByRole('alert').filter({ hasText: 'Mất kết nối máy chủ' }).waitFor({ timeout: 30000 });
      c.check((await p.getByRole('alert').innerText()).includes('Nhập gói từ file'), 'Cảnh báo mất mạng thiếu gợi ý nhập gói từ file');
      if (S.filePkg) c.check((await p.locator('main').innerText()).includes(S.filePkg.event.name), 'Mất mạng thì mất mục "Đã nạp trên máy này"');
    } finally { S.proxy.mode = 'pass'; }
    const tok = sessionGet(S.A, 'deviceToken');
    c.check(tok, 'App chưa có deviceToken');
    sqlite(S.A.dbPath, "DELETE FROM client_session WHERE key = 'deviceToken'");
    try {
      await btn(p, 'Tải lại').click();
      await p.getByRole('alert').filter({ hasText: 'Máy chưa kích hoạt bản quyền' }).waitFor({ timeout: 20000 });
    } finally { sessionSet(S.A, 'deviceToken', tok); }
    await btn(p, 'Tải lại').click();
    await waitFor(async () => (await p.getByRole('alert').count()) === 0, { timeout: 20000, label: 'hết cảnh báo sau khi khôi phục' });
    if (S.onl) await p.locator('tbody tr').filter({ hasText: S.onl.ev.name }).first().waitFor({ timeout: 10000 });
  });


  t.test({
    id: 'UISD-99', title: 'Đóng app desktop sau khi kiểm thử giao diện (nhả lượt dùng cổng 6789)', kind: 'happy', priority: 'P2',
    steps: ['Đóng app Electron, dừng máy B và proxy'], expected: 'App đóng, cổng 6789 trống',
  }, async () => {
    await S.A.close();
    await S.B.stop();
    await S.proxy.close();
  });
});
