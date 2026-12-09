// Đăng ký giải trực tuyến trên web (repo 2026-digisports-web), trình duyệt headless + backend local:
// BTC tạo giải/nội dung/cấp tài khoản đơn vị → đơn vị kích hoạt bằng mã mời → VĐV (Excel + form) → đăng ký (lỗi trên dòng)
// → đồng ý dữ liệu → lệ phí (QR, BTC xác nhận) → nộp → BTC duyệt → khoá + bốc thăm → trang công khai /giai/:slug
// → BTC kết thúc giải → đơn vị bị chặn kèm link kết quả. Phân quyền USER/UNIT, điện thoại 390px, không lỗi JS.
// Hợp đồng: 2026-quanly-banquyen-be/docs/dang-ky-giai-truc-tuyen.md. Cần: tools/e2e/stack.sh up.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { defineSuite } from '../lib/harness.mjs';
import { env, DESKTOP_REPO } from '../lib/env.mjs';
import { be, createAdminWithPool, createKey, activateDevice, runTag } from '../lib/be.mjs';
import { launchBrowser } from '../lib/browser.mjs';
import { sleep } from '../lib/http.mjs';

const W = env.WEB_URL;
const CUSTOMER_PASS = 'BtcGiai@123';
const UNIT_PASS = 'DonVi@12345';
const FEE = 150000;
const require = createRequire(path.join(DESKTOP_REPO, 'package.json'));

/** Khách hàng (USER) có mật khẩu đăng nhập web: key → kích hoạt máy → link cổng → SSO → đặt mật khẩu */
async function setupCustomerLogin(adminToken, tag) {
  const key = await createKey(adminToken, { maxComputers: 1, maxPhones: 2, userOrganization: `CLB BTA Web ĐK ${tag}`, userEmail: `webdk-${tag}@test.local` });
  const act = await activateDevice(key.licenseKey, `WEBDK-PC-${tag}`, { info: { hostname: `MAY-DK-${tag}` } });
  if (!act.body?.deviceToken) throw new Error('Kích hoạt máy thất bại: ' + JSON.stringify(act.body).slice(0, 150));
  const link = await be.post('/client/v1/portal-link', undefined, { token: act.body.deviceToken });
  const sso = await be.post('/auth/portal-sso', { token: new URL(link.body.url).searchParams.get('token') });
  if (!sso.body?.access_token) throw new Error('SSO thất bại: ' + JSON.stringify(sso.body).slice(0, 150));
  const pw = await be.post('/portal/account/password', { newPassword: CUSTOMER_PASS }, { token: sso.body.access_token });
  if (pw.status >= 300) throw new Error('Đặt mật khẩu khách thất bại: ' + JSON.stringify(pw.body).slice(0, 150));
  return { username: sso.body.user.username, token: sso.body.access_token };
}

/** Tệp Excel VĐV tạo bằng SheetJS (nén deflate + sharedStrings như Excel thật) – để kiểm bộ đọc .xlsx của web */
function writeAthletesXlsx(file, rows) {
  const XLSX = require('xlsx');
  const ws = XLSX.utils.aoa_to_sheet([
    ['Họ và tên', 'Giới tính (Nam/Nữ)', 'Ngày sinh (DD/MM/YYYY)', 'Cân nặng (kg)', 'Đai / cấp', 'Số định danh (CCCD / giấy khai sinh)'],
    ...rows,
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'VanDongVien');
  XLSX.writeFile(wb, file, { compression: true });
}

export default defineSuite({ id: 'web-registration', area: '86-registration', title: 'Đăng ký giải trực tuyến trên web (BTC · đơn vị · công khai)' }, async (t) => {
  const S = t.state;
  const webUp = await fetch(W).then((r) => r.ok).catch(() => false);
  const apiUp = webUp ? (await be.get('/public/events')).status === 200 : false;
  const browser = webUp && apiUp ? await launchBrowser() : null;
  const why = !webUp
    ? `Web chưa chạy ở ${W} – chạy tools/e2e/stack.sh up`
    : !apiUp
      ? 'Backend chưa có API đăng ký giải (/public/events)'
      : !browser
        ? 'Không tìm thấy Chrome/Chromium (đặt CHROME_PATH) hoặc chưa cài: cd tools/e2e && npm i'
        : null;

  if (!why) {
    S.tag = runTag();
    const A = await createAdminWithPool(`wr${S.tag}`);
    S.C = await setupCustomerLogin(A.admin, S.tag);
    S.eventName = `Giải Web ĐK ${S.tag}`;
    S.unitName = `CLB BTA Đơn vị ${S.tag}`;
    S.divName = `Nam 45kg 12-16t ${S.tag}`;
    S.errors = [];
    S.publicJson = [];
    S.dir = path.join(env.RUN_DIR || path.join(path.dirname(new URL(import.meta.url).pathname), '..', '.run'), `web-reg-${S.tag}`);
    fs.mkdirSync(S.dir, { recursive: true });
    // 4 VĐV hợp lệ (nam, sinh 2012, 41–44 kg) + 3 VĐV để thử lỗi: sai tuổi, sai hạng cân, sai giới tính
    S.valid = ['Nguyễn Văn Một', 'Trần Văn Hai', 'Lê Văn Ba', 'Phạm Văn Bốn'].map((n, i) => `${n} ${S.tag}`);
    S.badAge = `Võ Văn Lớn ${S.tag}`;
    S.badWeight = `Đỗ Văn Nặng ${S.tag}`;
    S.badGender = `Hồ Thị Nữ ${S.tag}`;
    S.idNumbers = ['079212000101', '079212000102', '079212000103', '079212000104'];
    S.xlsx = path.join(S.dir, 'vdv.xlsx');
    writeAthletesXlsx(S.xlsx, [
      [S.valid[0], 'Nam', '01/02/2012', 41, 'Lam đai', S.idNumbers[0]],
      [S.valid[1], 'Nam', '15/03/2012', 42.5, 'Lam đai', S.idNumbers[1]],
      [S.valid[2], 'Nam', '20/07/2012', 43, 'Lam đai', S.idNumbers[2]],
      [S.valid[3], 'Nam', '09/09/2012', 44, 'Lam đai', S.idNumbers[3]],
      [S.badAge, 'Nam', '01/01/2005', 43, '', '079205000105'],
      [S.badWeight, 'Nam', '05/05/2012', 52, '', ''],
      [S.badGender, 'Nữ', '06/06/2012', 42, '', ''],
    ]);
  }

  const newPage = async (opts = {}) => {
    const ctx = await browser.newContext({ viewport: opts.mobile ? { width: 390, height: 844 } : { width: 1366, height: 900 }, acceptDownloads: true });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => S.errors.push(`${p.url()} → ${e.message}`));
    // Ghi lại mọi phản hồi API công khai để kiểm không lộ dữ liệu cá nhân
    p.on('response', async (r) => {
      if (!r.url().includes('/api/v1/public/')) return;
      try {
        S.publicJson.push({ url: r.url(), body: await r.text() });
      } catch {
        /* bỏ qua */
      }
    });
    return p;
  };
  const pathOf = (p) => new URL(p.url()).pathname;
  const uiLogin = async (p, loginPath, user, pass) => {
    await p.goto(W + loginPath);
    await p.fill('#username', user);
    await p.fill('#password', pass);
    await p.click('button[type=submit]');
  };
  /** Gõ ngày vào ô DatePicker / RangePicker của antd (ô đầu có id) */
  const typeDates = async (p, selector, values) => {
    await p.click(selector);
    for (const v of values) {
      await p.keyboard.press('ControlOrMeta+A');
      await p.keyboard.type(v);
      await p.keyboard.press('Enter');
      await sleep(150);
    }
  };
  const tab = async (p, name) => {
    await p.locator('.ant-tabs-tab', { hasText: name }).first().click();
    await sleep(200);
  };
  const confirmModal = (p) => p.locator('.ant-modal-confirm-btns .ant-btn-primary, .ant-popconfirm-buttons .ant-btn-primary').last().click();
  const pickOption = async (p, rowSel, text) => {
    await p.locator(`${rowSel} .ant-select-selector`).click();
    await p.keyboard.type(text.split(' ').slice(0, 3).join(' '));
    await p.locator('.ant-select-dropdown:visible .ant-select-item-option', { hasText: text }).first().click();
  };
  /** Mục menu cổng đơn vị (menu trái trên máy tính, thanh nút trên điện thoại) */
  const unitGo = async (p, label) => {
    // Máy tính: menu trái (.pt-nav-item) – bản cũ là menu ngang; điện thoại: thanh nút .dgs-unit-nav
    await p.locator('.pt-nav-item:visible, header .ant-menu-item:visible, header .dgs-unit-nav button:visible').filter({ hasText: label }).first().click();
    await sleep(200);
  };
  const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const T = (meta, fn) => (why ? t.skip(meta, why) : t.test(meta, fn));
  const R = (m) => ({ area: '86-registration', ...m });
  const SEC = (m) => ({ area: '90-security', kind: 'error', ...m });

  // ═════════════ Ban tổ chức: giải, nội dung, đơn vị ═════════════

  T(R({ id: 'WREG-01', title: 'BTC tạo giải trên web (hạn đăng ký, số sân, lệ phí + tài khoản nhận, bắt buộc lệ phí trước khi nộp)', priority: 'P0',
    steps: ['Đăng nhập /khach-hang/dang-nhap', 'Menu "Giải đấu" → Tạo giải: tên, ngày thi, thời gian nhận đăng ký, bật lệ phí 150.000đ/VĐV + ngân hàng, bắt buộc trước khi nộp'],
    expected: 'Vào trang chi tiết giải, trạng thái "Nháp"; giải có trong danh sách' }), async (c) => {
    const p = await newPage();
    await uiLogin(p, '/khach-hang/dang-nhap', S.C.username, CUSTOMER_PASS);
    await p.waitForURL((u) => u.pathname === '/khach-hang', { timeout: 15000 });
    // Menu trang khách hàng: thanh bên trái (.pt-nav-item) – bản cũ là menu ngang trên đầu trang
    await p.locator('.pt-nav-item:visible, header .ant-menu-item:visible', { hasText: 'Giải đấu' }).first().click();
    await p.waitForURL((u) => u.pathname === '/khach-hang/giai-dau', { timeout: 10000 });
    await p.getByRole('button', { name: /Tạo giải/ }).first().click();
    await p.fill('#event-name', S.eventName);
    await typeDates(p, '#event-dates', ['20/12/2026', '22/12/2026']);
    const d = (n) => { const x = new Date(Date.now() + n * 86400e3); return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`; };
    await typeDates(p, '#event-reg', [`${d(-1)} 00:00`, `${d(10)} 23:00`]);
    await p.fill('#event-location', 'Nhà thi đấu E2E');
    await p.click('#event-feeEnabled');
    await p.fill('#event-feeAmount', String(FEE));
    await p.click('#event-bankBin');
    await p.keyboard.type('Vietcombank');
    await p.locator('.ant-select-dropdown:visible .ant-select-item-option', { hasText: 'Vietcombank' }).click();
    await p.fill('#event-accountNo', '0123456789');
    await p.fill('#event-accountName', 'BTC GIAI WEB');
    await p.click('#event-feeRequired');
    await p.locator('.ant-modal-wrap:visible .ant-modal-footer .ant-btn-primary').click();
    await p.waitForURL((u) => /^\/khach-hang\/giai-dau\/[0-9a-f-]{36}$/.test(u.pathname), { timeout: 15000 });
    S.eventId = pathOf(p).split('/').pop();
    await p.waitForSelector('[data-testid=event-status] >> text=Nháp', { timeout: 10000 });
    const ev = (await be.get(`/portal/events/${S.eventId}`, { token: S.C.token })).body;
    c.eq(ev.name, S.eventName, 'tên giải');
    c.eq(ev.feeEnabled, true, 'feeEnabled');
    c.eq(ev.feeAmount, FEE, 'feeAmount');
    c.eq(ev.feeRequiredBeforeSubmit, true, 'feeRequiredBeforeSubmit');
    c.eq(ev.feeBank?.bankBin, '970436', 'ngân hàng');
    c.eq(ev.startsAt, '2026-12-20', 'ngày bắt đầu');
    c.check(new Date(ev.regOpenAt) < new Date() && new Date(ev.regCloseAt) > new Date(), `hạn đăng ký ${ev.regOpenAt} → ${ev.regCloseAt}`);
    S.slug = ev.slug;
    S.btc = p;
  });

  T(R({ id: 'WREG-02', title: 'BTC thêm nội dung Đối kháng (giới tính, năm sinh, hạng cân) ở tab Nội dung', priority: 'P0',
    steps: ['Tab Nội dung → Thêm nội dung: Nam, sinh 2010–2014, trên 40 đến 45 kg'], expected: 'Nội dung hiện trong bảng, trạng thái "Đang nhận đăng ký", tiêu chí hiển thị đúng' }), async (c) => {
    const p = S.btc;
    await tab(p, 'Nội dung');
    await p.getByRole('button', { name: /Thêm nội dung/ }).click();
    await p.fill('#division-name', S.divName);
    await p.fill('#division-birthYearFrom', '2010');
    await p.fill('#division-birthYearTo', '2014');
    await p.fill('#division-weightFrom', '40');
    await p.fill('#division-weightTo', '45');
    await p.locator('.ant-modal-wrap:visible .ant-modal-footer .ant-btn-primary').click();
    const row = p.locator('tr', { hasText: S.divName });
    await row.waitFor({ timeout: 10000 });
    const txt = await row.innerText();
    c.check(/sinh 2010–2014/.test(txt) && /trên 40 đến 45 kg/.test(txt), 'tiêu chí: ' + txt.replace(/\s+/g, ' '));
    c.check(txt.includes('Đang nhận đăng ký'), 'trạng thái');
    const divs = (await be.get(`/portal/events/${S.eventId}/divisions`, { token: S.C.token })).body.items;
    S.div = divs.find((d) => d.name === S.divName);
    c.check(S.div && S.div.kind === 'DK' && S.div.gender === 'M' && S.div.birthYearFrom === 2010 && Number(S.div.weightTo) === 45, 'dữ liệu nội dung: ' + JSON.stringify(S.div));
  });

  T(R({ id: 'WREG-03', title: 'BTC thêm đơn vị → hiện TÀI KHOẢN + MÃ MỜI một lần, có nút sao chép', priority: 'P0',
    steps: ['Tab Đơn vị → Thêm đơn vị (đơn vị mới)'], expected: 'Hộp thoại hiện tên đăng nhập + mã mời + hạn; cảnh báo chỉ hiện một lần; đơn vị có trong bảng "Đã cấp tài khoản"' }), async (c) => {
    const p = S.btc;
    await tab(p, 'Đơn vị');
    await p.getByRole('button', { name: /Thêm đơn vị/ }).click();
    await p.fill('#unit-name', S.unitName);
    await p.locator('.ant-modal-wrap:visible .ant-modal-footer .ant-btn-primary').click();
    await p.waitForSelector('[data-testid=invite-code]', { timeout: 10000 });
    S.unitUser = (await p.locator('[data-testid=invite-username]').innerText()).trim();
    S.invite = (await p.locator('[data-testid=invite-code]').innerText()).trim();
    c.check(/^[A-Z0-9]{4,}-?[A-Z0-9]+$/.test(S.invite), 'mã mời: ' + S.invite);
    c.check(S.unitUser.length >= 3, 'tên đăng nhập');
    c.check(await p.locator('text=/chỉ hiện MỘT LẦN/i').count() > 0, 'thiếu cảnh báo mã chỉ hiện một lần');
    c.check(await p.locator('[aria-label="Sao chép mã mời"]').count() > 0, 'thiếu nút sao chép mã');
    await p.getByRole('button', { name: /Đã lưu, đóng/ }).click();
    await p.locator('tr', { hasText: S.unitName }).waitFor({ timeout: 10000 });
    c.check((await p.locator('tr', { hasText: S.unitName }).innerText()).includes('Đã cấp tài khoản'), 'trạng thái đơn vị');
  });

  T(R({ id: 'WREG-04', title: 'BTC bấm "Mở đăng ký" ở tab Tổng quan → giải chuyển "Đang mở đăng ký"', priority: 'P0' }), async (c) => {
    const p = S.btc;
    await tab(p, 'Tổng quan');
    await p.click('button[data-action=open]');
    await confirmModal(p);
    await p.waitForSelector('[data-testid=event-status] >> text=Đang mở đăng ký', { timeout: 10000 });
    c.eq((await be.get(`/portal/events/${S.eventId}`, { token: S.C.token })).body.status, 'OPEN', 'status');
  });

  // ═════════════ Đơn vị ═════════════

  T(R({ id: 'WREG-05', title: 'Đơn vị nhập mã mời + đặt mật khẩu ở /don-vi/kich-hoat → vào cổng đơn vị', priority: 'P0',
    steps: ['Mở link trong email mời /don-vi/kich-hoat?code=<mã>', 'Mã được điền sẵn; nhập mật khẩu mới 2 lần'],
    expected: 'Mã điền sẵn và bị xoá khỏi thanh địa chỉ; vào /don-vi; đầu trang có tên giải, tên đơn vị, hạn đăng ký' }), async (c) => {
    const p = await newPage();
    await p.goto(W + '/don-vi/kich-hoat?code=' + encodeURIComponent(S.invite.toLowerCase()));
    await p.waitForSelector('#code', { timeout: 10000 });
    c.eq((await p.inputValue('#code')).toUpperCase(), S.invite.toUpperCase(), 'mã điền sẵn từ link');
    c.check(!p.url().includes('code='), 'mã mời còn trên thanh địa chỉ');
    await p.fill('#password', UNIT_PASS);
    await p.fill('#confirm', UNIT_PASS);
    await p.click('button[type=submit]');
    await p.waitForURL((u) => u.pathname === '/don-vi', { timeout: 15000 });
    await p.waitForSelector(`[data-testid=unit-event-name] >> text=${S.eventName}`, { timeout: 10000 });
    c.check((await p.locator('[data-testid=unit-name]').innerText()).includes(S.unitName), 'tên đơn vị');
    c.check(/Hạn đăng ký .*còn/.test(await p.locator('[data-testid=unit-deadline]').innerText()), 'hạn đăng ký');
    c.eq(JSON.parse(await p.evaluate(() => localStorage.getItem('dgs_web_user'))).role, 'UNIT', 'phiên UNIT');
    S.unit = p;
  });

  T(SEC({ id: 'WREG-06', title: 'Mã mời đã dùng không kích hoạt lại được', priority: 'P0',
    steps: ['Mở /don-vi/kich-hoat (trình duyệt khác), nhập lại mã vừa dùng'], expected: 'Báo "Mã mời không đúng, đã dùng hoặc đã hết hạn"; không có phiên đăng nhập' }), async (c) => {
    const p = await newPage();
    await p.goto(W + '/don-vi/kich-hoat');
    await p.fill('#code', S.invite);
    await p.fill('#password', 'KhacMatKhau@1');
    await p.fill('#confirm', 'KhacMatKhau@1');
    await p.click('button[type=submit]');
    // Figma U2: lỗi mã mời hiện dưới trường Mã mời (bản cũ: dải lỗi trên form)
    const err = p.locator('.ant-form-item-explain-error, .ant-alert-error').filter({ hasText: /mã mời/i }).first();
    await err.waitFor({ timeout: 10000 });
    c.check(/mã mời/i.test(await err.innerText()), 'thông báo');
    c.eq(pathOf(p), '/don-vi/kich-hoat', 'đường dẫn');
    c.eq(await p.evaluate(() => localStorage.getItem('dgs_web_token')), null, 'không được lưu phiên');
    await p.context().close();
  });

  T(R({ id: 'WREG-07', title: 'Đơn vị tải file mẫu và nhập nhiều VĐV từ Excel (đọc ngay trên trình duyệt)', priority: 'P0',
    steps: ['Vận động viên → "File mẫu" (tải .xlsx)', '"Nhập Excel" → chọn tệp 7 VĐV → "Nhập 7 dòng hợp lệ" (Figma V2)'],
    expected: 'File mẫu là .xlsx có cột "Họ và tên"; xem trước 7 dòng hợp lệ; nhập xong bảng có 7 VĐV, số định danh chỉ hiện 4 số cuối' }), async (c) => {
    const p = S.unit;
    await unitGo(p, 'Vận động viên');
    await p.waitForURL((u) => u.pathname === '/don-vi/van-dong-vien', { timeout: 10000 });
    const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /File mẫu/ }).click()]);
    const tpl = fs.readFileSync(await dl.path());
    c.check(tpl.subarray(0, 2).toString() === 'PK', 'file mẫu không phải .xlsx (zip)');
    c.check(tpl.includes(Buffer.from('Họ và tên')), 'file mẫu thiếu cột "Họ và tên"');
    c.check(/\.xlsx$/.test(dl.suggestedFilename()), 'tên file mẫu ' + dl.suggestedFilename());
    await p.getByRole('button', { name: /Nhập Excel/ }).click();
    await p.locator('.ant-modal-wrap:visible input[type=file]').setInputFiles(S.xlsx);
    await p.waitForSelector('.ant-modal-wrap:visible >> text=/Đọc được 7 dòng/', { timeout: 10000 });
    await p.locator('.ant-modal-wrap:visible .ant-modal-footer button', { hasText: /Nhập 7 (VĐV|dòng hợp lệ)/ }).click();
    await p.waitForSelector('.ant-modal-wrap:visible .ant-alert-success', { timeout: 15000 });
    await p.locator('.ant-modal-wrap:visible .ant-modal-footer button', { hasText: 'Đóng' }).click();
    await p.waitForSelector('.ant-modal-wrap:visible', { state: 'detached', timeout: 5000 }).catch(() => {});
    for (const n of [...S.valid, S.badAge]) await p.locator('main tr, .ant-layout-content tr', { hasText: n }).waitFor({ timeout: 10000 });
    const row = await p.locator('main tr, .ant-layout-content tr', { hasText: S.valid[0] }).innerText();
    c.check(row.includes('0101') && !row.includes(S.idNumbers[0]), 'số định danh phải chỉ hiện 4 số cuối: ' + row.replace(/\s+/g, ' '));
    const list = (await p.evaluate(async () => {
      const r = await fetch('/api/v1/unit/athletes', { headers: { Authorization: `Bearer ${localStorage.getItem('dgs_web_token')}` } });
      return r.json();
    })).items;
    c.eq(list.length, 7, 'số VĐV');
    const a = list.find((x) => x.fullName === S.valid[1]);
    c.check(a && a.birthDate?.startsWith('2012-03-15') && Number(a.weightKg) === 42.5 && a.gender === 'M', 'dữ liệu VĐV từ Excel: ' + JSON.stringify(a));
    c.check(!JSON.stringify(list).includes(S.idNumbers[0]), 'API trả số định danh đầy đủ cho đơn vị');
  });

  T(R({ id: 'WREG-08', title: 'Đơn vị thêm VĐV bằng form (ngày sinh, cân nặng, số định danh chỉ ghi)', priority: 'P1',
    steps: ['"Thêm VĐV": họ tên, Nam, 05/09/2012, 43 kg, số định danh 079212009999'], expected: 'VĐV mới trong bảng, số định danh hiện ••••9999' }), async (c) => {
    const p = S.unit;
    S.formName = `Bùi Văn Form ${S.tag}`;
    await p.getByRole('button', { name: /Thêm VĐV/ }).click();
    await p.fill('#athlete-fullName', S.formName);
    await p.locator('.ant-modal-wrap:visible .ant-radio-wrapper', { hasText: 'Nam' }).first().click();
    await typeDates(p, '#athlete-birthDate', ['05/09/2012']);
    await p.fill('#athlete-weightKg', '43');
    await p.fill('#athlete-idNumber', '079212009999');
    await p.locator('.ant-modal-wrap:visible .ant-modal-footer .ant-btn-primary').click();
    const row = p.locator('main tr, .ant-layout-content tr', { hasText: S.formName });
    await row.waitFor({ timeout: 10000 });
    const txt = (await row.innerText()).replace(/\s+/g, ' ');
    c.check(txt.includes('05/09/2012') && txt.includes('43 kg'), 'ngày sinh / cân: ' + txt);
    c.check(txt.includes('9999') && !txt.includes('079212009999'), 'số định danh: ' + txt);
  });

  T(R({ id: 'WREG-09', title: 'Đăng ký theo nội dung: lỗi tuổi / hạng cân / giới tính hiện ngay trên dòng nội dung', kind: 'error', priority: 'P0',
    steps: ['Đăng ký → dòng nội dung Đối kháng', 'Chọn VĐV sinh 2005 → Đăng ký', 'Chọn VĐV 52 kg → Đăng ký', 'Chọn VĐV nữ → Đăng ký'],
    expected: 'Mỗi lần: dòng đó hiện lỗi tiếng Việt (mã AGE / WEIGHT / GENDER), không tạo lượt đăng ký; thanh dưới đếm lỗi' }), async (c) => {
    const p = S.unit;
    await unitGo(p, 'Đăng ký');
    await p.waitForURL((u) => u.pathname === '/don-vi/dang-ky', { timeout: 10000 });
    const rowSel = `.dgs-division-row[data-division-name="${S.divName}"]`;
    await p.waitForSelector(rowSel, { timeout: 10000 });
    for (const [name, code, re] of [[S.badAge, 'AGE', /năm sinh|tuổi/i], [S.badWeight, 'WEIGHT', /cân|hạng cân/i], [S.badGender, 'GENDER', /giới tính/i]]) {
      await pickOption(p, rowSel, name);
      await p.locator(rowSel).getByRole('button', { name: /Đăng ký/ }).click();
      const err = p.locator(`${rowSel} [data-error-code="${code}"]`);
      await err.waitFor({ timeout: 10000 });
      const msg = await err.innerText();
      c.check(re.test(msg), `${code}: thông báo "${msg}"`);
      c.check(/[à-ỹ]/i.test(msg), `${code}: thông báo không phải tiếng Việt`);
    }
    c.eq(await p.locator(`${rowSel} .dgs-entry`).count(), 0, 'không được tạo lượt đăng ký sai');
    c.check(Number(await p.locator('[data-testid=sum-errors]').innerText()) >= 1, 'thanh dưới không đếm lỗi');
  });

  T(R({ id: 'WREG-10', title: 'Đăng ký 4 VĐV hợp lệ → thanh dưới: số VĐV, nội dung, lệ phí', priority: 'P0',
    steps: ['Chọn lần lượt 4 VĐV hợp lệ → Đăng ký'], expected: 'Dòng nội dung có 4 lượt, hết lỗi; thanh dưới "4 VĐV · 1 nội dung · 0 lỗi · Lệ phí 600.000 đ"' }), async (c) => {
    const p = S.unit;
    const rowSel = `.dgs-division-row[data-division-name="${S.divName}"]`;
    for (const [i, name] of S.valid.entries()) {
      await pickOption(p, rowSel, name);
      await p.locator(rowSel).getByRole('button', { name: /Đăng ký/ }).click();
      await p.waitForFunction(([sel, n]) => document.querySelectorAll(`${sel} .dgs-entry`).length === n, [rowSel, i + 1], { timeout: 10000 });
    }
    await p.waitForFunction(() => document.querySelector('[data-testid=sum-fee]')?.textContent.includes('600.000'), null, { timeout: 10000 });
    c.eq(await p.locator('[data-testid=sum-athletes]').innerText(), '4', 'số VĐV');
    c.eq(await p.locator('[data-testid=sum-divisions]').innerText(), '1', 'số nội dung');
    c.eq(await p.locator('[data-testid=sum-errors]').innerText(), '0', 'số lỗi (lỗi cũ phải mất khi đăng ký thành công)');
  });

  T(R({ id: 'WREG-11', title: 'Lệ phí: số tiền, nội dung chuyển khoản, mã QR VietQR; nộp khi chưa đóng phí bị chặn', kind: 'error', priority: 'P0',
    steps: ['Mục Lệ phí: xem số tiền, nội dung CK, QR', 'Đăng ký: tích đồng ý chia sẻ dữ liệu → Nộp danh sách (chưa đóng phí)'],
    expected: '600.000 đ; ảnh QR từ img.vietqr.io đúng số tiền + nội dung; nộp báo cần hoàn tất lệ phí' }), async (c) => {
    const p = S.unit;
    await unitGo(p, 'Lệ phí');
    await p.waitForURL((u) => u.pathname === '/don-vi/le-phi', { timeout: 10000 });
    await p.waitForSelector('[data-testid=fee-amount]', { timeout: 10000 });
    c.check((await p.locator('[data-testid=fee-amount]').innerText()).includes('600.000'), 'số tiền');
    S.transferNote = (await p.locator('[data-testid=fee-transfer-note]').innerText()).trim();
    c.check(S.transferNote.length > 3, 'nội dung chuyển khoản');
    const src = await p.locator('[data-testid=fee-qr]').getAttribute('src');
    c.check(src.startsWith('https://img.vietqr.io/image/970436-0123456789') && src.includes('amount=600000'), 'QR: ' + src);
    c.check(decodeURIComponent(src.replace(/\+/g, ' ')).includes(S.transferNote), 'QR thiếu nội dung CK');
    c.check((await p.locator('[data-testid=fee-status]').innerText()).includes('Chưa nộp'), 'trạng thái lệ phí');
    await unitGo(p, 'Đăng ký');
    await p.waitForSelector('#consent', { timeout: 10000 });
    await p.click('#consent');
    await p.waitForFunction(() => document.querySelector('#consent')?.checked === true, null, { timeout: 10000 });
    await p.click('[data-testid=submit-button]');
    const err = p.locator('.dgs-submit-bar .dgs-row-error');
    await err.waitFor({ timeout: 10000 });
    c.check(/lệ phí/i.test(await err.innerText()), 'thông báo: ' + (await err.innerText()));
  });

  T(R({ id: 'WREG-12', title: 'BTC xác nhận đã thu lệ phí (tab Lệ phí) → đơn vị thấy "Đã thu", nộp được danh sách', priority: 'P0',
    steps: ['BTC: tab Lệ phí → "Đã thu" → xác nhận', 'Đơn vị: Lệ phí hiện "Đã thu"; Đăng ký → Nộp danh sách'],
    expected: 'Lệ phí PAID; đơn vị nộp thành công, trạng thái "Đã nộp – chờ duyệt"' }), async (c) => {
    const b = S.btc;
    await tab(b, 'Lệ phí');
    const row = b.locator('tr', { hasText: S.unitName });
    await row.waitFor({ timeout: 10000 });
    c.check((await row.innerText()).includes('600.000'), 'BTC thấy số tiền');
    await row.locator('button[data-action=fee-paid]').click();
    await confirmModal(b);
    await b.waitForFunction((n) => [...document.querySelectorAll('tr')].some((tr) => tr.textContent.includes(n) && tr.textContent.includes('Đã thu')), S.unitName, { timeout: 10000 });
    const p = S.unit;
    await unitGo(p, 'Lệ phí');
    await p.waitForSelector('[data-testid=fee-status] >> text=Đã thu', { timeout: 10000 });
    c.eq(await p.locator('[data-testid=fee-qr]').count(), 0, 'đã thu thì không hiện QR nữa');
    await unitGo(p, 'Đăng ký');
    await p.waitForSelector('[data-testid=submit-button]:not([disabled])', { timeout: 10000 });
    await p.click('[data-testid=submit-button]');
    // Trạng thái hồ sơ nằm ở khối thông tin giải (thanh bên trên máy tính, đầu trang trên điện thoại) – Figma V5/V7
    await p.locator('.ut-event, .ut-event-m, header').filter({ hasText: 'Đã nộp – chờ duyệt' }).first().waitFor({ timeout: 10000 });
    const eu = (await be.get(`/portal/events/${S.eventId}/units`, { token: S.C.token })).body.items[0];
    c.eq(eu.status, 'SUBMITTED', 'trạng thái hồ sơ');
    S.eventUnitId = eu.id;
  });

  T(R({ id: 'WREG-13', title: 'BTC xem danh sách đăng ký: số định danh ẩn, bấm "Xem" mới hiện đầy đủ (có ghi log)', priority: 'P1',
    steps: ['Tab Danh sách đăng ký', 'Bấm biểu tượng xem số định danh của 1 VĐV'], expected: 'Mặc định chỉ 4 số cuối; bấm xem → số đầy đủ' }), async (c) => {
    const b = S.btc;
    await tab(b, 'Danh sách đăng ký');
    const row = b.locator('tr', { hasText: S.valid[0] });
    await row.waitFor({ timeout: 10000 });
    c.check(!(await b.locator('body').innerText()).includes(S.idNumbers[0]), 'số định danh đầy đủ hiện sẵn');
    await row.locator('[aria-label="Xem số định danh"]').first().click();
    await row.locator(`text=${S.idNumbers[0]}`).waitFor({ timeout: 10000 });
  });

  T(R({ id: 'WREG-14', title: 'BTC duyệt đơn vị → đơn vị thấy "Đã duyệt", không sửa được danh sách', priority: 'P0',
    steps: ['Tab Đơn vị → "Duyệt"', 'Đơn vị tải lại trang Đăng ký'], expected: 'Trạng thái "Đã duyệt"; trang đăng ký chỉ xem, không còn ô chọn VĐV' }), async (c) => {
    const b = S.btc;
    await tab(b, 'Đơn vị');
    await b.locator('tr', { hasText: S.unitName }).locator('button[data-action=approve]').click();
    await confirmModal(b);
    await b.waitForSelector('[data-testid=event-unit-status] >> text=Đã duyệt', { timeout: 10000 });
    const p = S.unit;
    await p.reload();
    await p.locator('.ut-event, .ut-event-m, header').filter({ hasText: 'Đã duyệt' }).first().waitFor({ timeout: 10000 });
    // Thông báo "đã được duyệt" nằm ở trang Đăng ký (Figma V5)
    await unitGo(p, 'Đăng ký');
    await p.waitForSelector('text=/đã được .*duyệt/i', { timeout: 10000 }).catch(() => {});
    c.check(await p.locator('text=/đã được .*duyệt/i').count() > 0, 'thông báo đã duyệt');
    c.eq(await p.locator('.dgs-athlete-select').count(), 0, 'vẫn còn ô chọn VĐV sau khi duyệt');
  });

  T(R({ id: 'WREG-15', title: 'BTC khoá nội dung → bốc thăm (seed, vị trí BYE) → xem sơ đồ → khoá sơ đồ (công bố)', priority: 'P0',
    steps: ['Tab Nội dung: lọc "Đang nhận" → Khoá', 'Bốc thăm: seed "e2e-web", BYE phía trên', 'Xem sơ đồ', 'Khoá sơ đồ'],
    expected: 'Sơ đồ có các trận với góc Đỏ/Xanh và "Thắng trận N"; nội dung "Đã bốc thăm / Đã công bố"; lọc theo trạng thái hoạt động' }), async (c) => {
    const b = S.btc;
    await tab(b, 'Nội dung');
    await b.locator('.ant-segmented-item', { hasText: 'Đang nhận' }).click();
    const row = b.locator('tr', { hasText: S.divName });
    await row.locator('button[data-action=lock]').click();
    await confirmModal(b);
    await b.locator('.ant-segmented-item', { hasText: 'Đã khoá' }).click();
    await row.locator('button[data-action=draw]').waitFor({ timeout: 10000 });
    await row.locator('button[data-action=draw]').click();
    await b.fill('#draw-seed', 'e2e-web');
    await b.locator('.ant-modal-wrap:visible .ant-radio-wrapper', { hasText: 'Phía trên' }).click();
    await b.locator('.ant-modal-wrap:visible .ant-modal-footer .ant-btn-primary').click();
    await b.waitForSelector('.ant-modal-wrap:visible [data-match-no]', { timeout: 15000 });
    const modal = (await b.locator('.ant-modal-wrap:visible .ant-modal-body').innerText()).replace(/\s+/g, ' ');
    c.check(/Thắng trận \d+/.test(modal), 'sơ đồ thiếu "Thắng trận N": ' + modal.slice(0, 200));
    c.check(S.valid.every((n) => modal.includes(n)), 'sơ đồ thiếu VĐV');
    c.check(modal.includes('Góc Đỏ') && modal.includes('Góc Xanh'), 'chú thích góc Đỏ/Xanh');
    await b.locator('.ant-modal-wrap:visible .ant-modal-close').click();
    await b.waitForSelector('.ant-modal-wrap:visible [data-match-no]', { state: 'detached', timeout: 5000 }).catch(() => {});
    await row.locator('button[data-action=lock-draw]').click();
    await confirmModal(b);
    await b.locator('.ant-segmented-item', { hasText: 'Đã bốc thăm' }).click();
    await b.waitForFunction((n) => [...document.querySelectorAll('tr')].some((tr) => tr.textContent.includes(n) && tr.textContent.includes('Đã công bố')), S.divName, { timeout: 10000 });
    const d = (await be.get(`/portal/events/${S.eventId}/divisions`, { token: S.C.token })).body.items.find((x) => x.name === S.divName);
    c.eq(d.status, 'DRAWN', 'trạng thái nội dung');
  });

  T(R({ id: 'WREG-16', title: 'Đơn vị xem sơ đồ đã công bố trong cổng đơn vị', priority: 'P1' }), async (c) => {
    const p = S.unit;
    await unitGo(p, 'Sơ đồ');
    await p.waitForURL((u) => u.pathname === '/don-vi/so-do', { timeout: 10000 });
    await p.waitForSelector('[data-match-no]', { timeout: 10000 });
    const txt = await p.locator('main, .ant-layout-content').first().innerText();
    c.check(S.valid.every((n) => txt.includes(n)), 'thiếu VĐV trong sơ đồ');
  });

  T(R({ id: 'WREG-17', title: 'Trang công khai /giai/:slug: thông tin giải, sơ đồ Đối kháng (Đỏ/Xanh, "Thắng trận N"); trang chủ có mục Giải đấu', priority: 'P0',
    steps: ['Không đăng nhập, mở / → mục "Giải đấu" → bấm giải', 'Xem nội dung Đối kháng; tab Bảng huy chương; nút Chia sẻ'],
    expected: 'Vào /giai/<slug>; thấy tên giải, VĐV + đơn vị trong sơ đồ, "Thắng trận N"; bảng huy chương mở được' }), async (c) => {
    const p = await newPage();
    await p.goto(W + '/');
    await p.waitForSelector('#giai-dau', { timeout: 15000 });
    // Bộ lọc giai đoạn: nút .pev-tab (bản cũ là Segmented của antd)
    const ph = await p.locator('#giai-dau .pev-tab, #giai-dau .ant-segmented-item', { hasText: 'Sắp diễn ra' });
    if (await ph.count()) await ph.click();
    await p.locator(`#giai-dau a[data-event-slug="${S.slug}"]`).click();
    await p.waitForURL((u) => u.pathname === `/giai/${S.slug}`, { timeout: 15000 });
    await p.waitForSelector('[data-match-no]', { timeout: 15000 });
    const body = (await p.innerText('body')).replace(/\s+/g, ' ');
    c.check(body.includes(S.eventName), 'tên giải');
    c.check(S.valid.every((n) => body.includes(n)), 'thiếu VĐV');
    c.check(body.includes(S.unitName), 'thiếu tên đơn vị');
    c.check(/Thắng trận \d+/.test(body), 'thiếu "Thắng trận N"');
    c.check(!/win\.\d+/.test(body), 'còn hiển thị "win.N" thô');
    c.check(await p.getByRole('button', { name: /Chia sẻ/ }).count() > 0, 'thiếu nút Chia sẻ');
    await p.locator('.ant-segmented-item', { hasText: 'Bảng huy chương' }).click();
    await p.waitForURL((u) => u.searchParams.get('xem') === 'huy-chuong', { timeout: 5000 });
    await p.waitForSelector('text=Bảng huy chương theo đơn vị', { timeout: 5000 });
    S.publicPage = p;
  });

  T(SEC({ id: 'WREG-18', title: 'Trang công khai không lộ dữ liệu cá nhân (ngày sinh, cân nặng, số định danh, liên hệ)', priority: 'P0',
    steps: ['Đọc nội dung trang /giai/:slug và mọi phản hồi /api/v1/public/* trình duyệt đã tải'],
    expected: 'Không có số định danh, ngày sinh, cân nặng, mã mời, tên đăng nhập đơn vị' }), async (c) => {
    const p = S.publicPage;
    await p.goto(W + `/giai/${S.slug}`);
    await p.waitForSelector('[data-match-no]', { timeout: 15000 });
    const body = await p.innerText('body');
    const pub = S.publicJson.filter((x) => x.url.includes(S.slug) || x.url.endsWith('/public/events')).map((x) => x.body).join('\n');
    c.check(pub.length > 50, 'không bắt được phản hồi API công khai');
    const secrets = [...S.idNumbers, '079212009999', '2012-02-01', '2012-03-15', '01/02/2012', '15/03/2012', S.invite, S.unitUser];
    for (const s of secrets) {
      c.check(!body.includes(s), `trang lộ "${s}"`);
      c.check(!pub.includes(s), `API công khai lộ "${s}"`);
    }
    c.check(!/"(birthDate|birth_date|weightKg|weight_kg|idNumber|id_number|idNumberLast4|phone|email|photo)/i.test(pub), 'API công khai có trường dữ liệu cá nhân');
    await p.context().close();
  });

  T(R({ id: 'WREG-19', title: 'Điện thoại 390px: trang công khai và cổng đơn vị không cuộn ngang', priority: 'P1',
    steps: ['Viewport 390×844: /giai/:slug, /don-vi/dang-ky, /don-vi/le-phi, /don-vi/van-dong-vien'], expected: 'Không trang nào rộng hơn màn hình (sơ đồ cuộn ngang trong khung riêng)' }), async (c) => {
    const p = await newPage({ mobile: true });
    await p.goto(W + `/giai/${S.slug}`);
    await p.waitForSelector('[data-match-no]', { timeout: 15000 });
    c.check((await overflow(p)) <= 2, `/giai rộng hơn màn hình ${await overflow(p)}px`);
    await uiLogin(p, '/don-vi/dang-nhap', S.unitUser, UNIT_PASS);
    await p.waitForURL((u) => u.pathname === '/don-vi', { timeout: 15000 });
    for (const u of ['/don-vi', '/don-vi/dang-ky', '/don-vi/le-phi', '/don-vi/van-dong-vien', '/don-vi/so-do']) {
      await p.goto(W + u);
      await p.waitForSelector('[data-testid=unit-event-name]', { timeout: 15000 });
      await p.waitForLoadState('networkidle').catch(() => {});
      const o = await overflow(p);
      c.check(o <= 2, `${u} rộng hơn màn hình ${o}px`);
    }
    await p.context().close();
  });

  // ═════════════ Phân quyền ═════════════

  T(SEC({ id: 'WREG-20', title: 'Tài khoản đơn vị (UNIT) không vào được cổng khách hàng', priority: 'P0',
    steps: ['Phiên UNIT mở /khach-hang, /khach-hang/giai-dau', 'Đăng nhập UNIT ở /khach-hang/dang-nhap'],
    expected: 'Bị đưa về trang đăng nhập khách; form từ chối "tài khoản đơn vị" + nút sang cổng đơn vị, không lưu phiên' }), async (c) => {
    const p = S.unit;
    for (const u of ['/khach-hang', `/khach-hang/giai-dau/${S.eventId}`]) {
      await p.goto(W + u);
      await p.waitForURL((x) => x.pathname === '/khach-hang/dang-nhap', { timeout: 10000 });
    }
    // API cổng khách hàng cũng từ chối token UNIT
    const st = await p.evaluate(async () => (await fetch('/api/v1/portal/events', { headers: { Authorization: `Bearer ${localStorage.getItem('dgs_web_token')}` } })).status);
    c.eq(st, 403, 'API /portal/events với token UNIT');
    const q = await newPage();
    await uiLogin(q, '/khach-hang/dang-nhap', S.unitUser, UNIT_PASS);
    await q.waitForSelector('text=/tài khoản đơn vị/i', { timeout: 10000 });
    c.eq(pathOf(q), '/khach-hang/dang-nhap', 'đường dẫn');
    c.eq(await q.evaluate(() => localStorage.getItem('dgs_web_token')), null, 'đã lưu phiên UNIT ở cổng khách hàng');
    c.check(await q.getByRole('button', { name: /Cổng đơn vị|Trang đơn vị/i }).count() > 0, 'thiếu nút sang cổng đơn vị');
    await q.context().close();
    await p.goto(W + '/don-vi');
    await p.waitForSelector('[data-testid=unit-event-name]', { timeout: 10000 });
  });

  T(SEC({ id: 'WREG-21', title: 'Tài khoản ban tổ chức (USER) không vào được cổng đơn vị', priority: 'P0',
    steps: ['Phiên USER mở /don-vi, /don-vi/dang-ky', 'Đăng nhập USER ở /don-vi/dang-nhap'],
    expected: 'Bị đưa về /don-vi/dang-nhap; form từ chối "tài khoản ban tổ chức", không lưu phiên' }), async (c) => {
    const b = S.btc;
    for (const u of ['/don-vi', '/don-vi/dang-ky']) {
      await b.goto(W + u);
      await b.waitForURL((x) => x.pathname === '/don-vi/dang-nhap', { timeout: 10000 });
    }
    const st = await b.evaluate(async () => (await fetch('/api/v1/unit/me', { headers: { Authorization: `Bearer ${localStorage.getItem('dgs_web_token')}` } })).status);
    c.eq(st, 403, 'API /unit/me với token USER');
    const q = await newPage();
    await uiLogin(q, '/don-vi/dang-nhap', S.C.username, CUSTOMER_PASS);
    await q.waitForSelector('text=/tài khoản ban tổ chức/i', { timeout: 10000 });
    c.eq(pathOf(q), '/don-vi/dang-nhap', 'đường dẫn');
    c.eq(await q.evaluate(() => localStorage.getItem('dgs_web_token')), null, 'đã lưu phiên USER ở cổng đơn vị');
    await q.context().close();
    await b.goto(W + `/khach-hang/giai-dau/${S.eventId}`);
    await b.waitForSelector('[data-testid=event-status]', { timeout: 10000 });
  });

  // ═════════════ Kết thúc giải ═════════════

  T(R({ id: 'WREG-22', title: 'BTC "Kết thúc giải" có xác nhận rõ "khoá mọi tài khoản đơn vị"', priority: 'P0',
    steps: ['Tab Tổng quan → Kết thúc giải', 'Hộp xác nhận: nút bị khoá tới khi tích "Tôi hiểu… khoá mọi tài khoản đơn vị"'],
    expected: 'Giải "Đã kết thúc"; mọi tài khoản đơn vị bị khoá' }), async (c) => {
    const b = S.btc;
    await tab(b, 'Tổng quan');
    await b.click('button[data-action=finish]');
    await b.waitForSelector('#confirm-finish', { timeout: 5000 });
    c.check(/khoá mọi tài khoản đơn vị/i.test(await b.locator('.ant-modal-wrap:visible').innerText()), 'hộp xác nhận thiếu cảnh báo khoá tài khoản đơn vị');
    c.check(await b.locator('#confirm-finish').isDisabled(), 'nút kết thúc phải bị khoá khi chưa tích xác nhận');
    await b.click('#finish-ack');
    await b.click('#confirm-finish');
    await b.waitForSelector('[data-testid=event-status] >> text=Đã kết thúc', { timeout: 10000 });
    const units = (await be.get(`/portal/events/${S.eventId}/units`, { token: S.C.token })).body.items;
    c.check(units.every((u) => u.account?.locked), 'tài khoản đơn vị chưa bị khoá');
  });

  T(SEC({ id: 'WREG-23', title: 'Sau khi kết thúc giải: phiên đơn vị đang mở bị đẩy ra, đăng nhập lại bị chặn kèm link kết quả công khai', priority: 'P0',
    steps: ['Phiên đơn vị đang mở bấm sang trang khác', 'Đăng nhập lại bằng tài khoản đơn vị'],
    expected: 'Về /don-vi/dang-nhap với thông báo "Giải đã kết thúc…"; có link tới /giai/<slug>; không vào được cổng' }), async (c) => {
    const p = S.unit;
    await p.goto(W + '/don-vi/van-dong-vien').catch(() => {}); // trang tự chuyển hướng khi API báo UNIT_LOCKED
    let kicked = false;
    for (let i = 0; i < 50 && !kicked; i += 1) {
      await sleep(300);
      kicked = await p.locator('.dgs-unit-locked').count().then((n) => n > 0 && pathOf(p) === '/don-vi/dang-nhap').catch(() => false);
    }
    c.check(kicked, 'phiên đơn vị không bị đẩy về trang đăng nhập kèm thông báo khoá: ' + p.url());
    c.eq(await p.evaluate(() => localStorage.getItem('dgs_web_token')), null, 'phiên đơn vị chưa bị xoá');
    await uiLogin(p, '/don-vi/dang-nhap', S.unitUser, UNIT_PASS);
    await p.waitForSelector('.dgs-unit-locked', { timeout: 10000 });
    c.check(/kết thúc|khoá/i.test(await p.locator('.dgs-unit-locked').innerText()), 'thông báo khoá');
    const href = await p.locator('[data-testid=locked-results-link]').getAttribute('href');
    c.eq(href, `/giai/${S.slug}`, 'link kết quả công khai');
    c.eq(pathOf(p), '/don-vi/dang-nhap', 'vẫn ở trang đăng nhập');
    c.eq(await p.evaluate(() => localStorage.getItem('dgs_web_token')), null, 'không được lưu phiên');
    await p.locator('[data-testid=locked-results-link]').click();
    await p.waitForURL((u) => u.pathname === `/giai/${S.slug}`, { timeout: 10000 });
    await p.waitForSelector('[data-match-no]', { timeout: 15000 });
    // Thiết bị khác (chưa từng đăng nhập): vẫn bị chặn và có link xem kết quả
    const q = await newPage();
    await uiLogin(q, '/don-vi/dang-nhap', S.unitUser, UNIT_PASS);
    await q.waitForSelector('.dgs-unit-locked', { timeout: 10000 });
    c.check(await q.locator('[data-testid=locked-results-link]').count() > 0, 'thiết bị mới: thiếu link kết quả');
    await q.context().close();
  });

  T(R({ id: 'WREG-99', title: 'Không có lỗi JavaScript trong suốt phiên (đăng ký giải trên web)', priority: 'P1' }), async (c) => {
    c.eq(S.errors.length, 0, 'lỗi JS: ' + S.errors.slice(0, 3).join(' | '));
    await browser.close();
  });
});
