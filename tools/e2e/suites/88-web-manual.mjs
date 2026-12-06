// Case THỦ CÔNG của trang quản trị + cổng khách hàng (cases/manual-core.mjs, manual-data.mjs) đã được tự động hoá:
// trình duyệt headless trên trang quản trị (:5173) và web khách hàng (:5174) + backend local; app desktop thật (server Node)
// cho case tải bản sao lưu; backend thứ hai (bản sao DB, cổng riêng) cho case kho sao lưu chưa cấu hình / MinIO tắt.
// Mã case giữ ĐÚNG mã thủ công → run.mjs tự bỏ case thủ công cùng mã. Cần: tools/e2e/stack.sh up.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { defineSuite } from '../lib/harness.mjs';
import { env } from '../lib/env.mjs';
import { be, createAdminWithPool, createKey, activateDevice, login, loginSA, runTag } from '../lib/be.mjs';
import { launchBrowser } from '../lib/browser.mjs';
import { sleep, waitFor } from '../lib/http.mjs';
import { startMachine, activate, createTournament, sqlite, download, sha256, deadPort } from '../lib/cloud-helpers.mjs';
import { cloneDb, dropDb, startBackend, stackBeEnv, run } from '../lib/deploy-helpers.mjs';

const A_URL = env.PORTAL_URL; // trang quản trị (Vite :5173)
const W_URL = env.WEB_URL; // web khách hàng (Vite :5174)
const BE_ORIGIN = new URL(env.BE_URL).origin;
const ADMIN_PASS = 'Admin@12345';
const CUSTOMER_PASS = 'KhachTay@123';
const LOGIN = '/khach-hang/dang-nhap';
const DESKTOP_PORT = 6855;

/** gzip ngẫu nhiên đẩy lên MinIO bằng đường sao lưu thật của app (xin URL → PUT → complete) */
async function uploadBackup(devToken, size = 150_000) {
  const gz = zlib.gzipSync(crypto.randomBytes(size));
  const c = await be.post('/client/v1/backups', { sizeBytes: gz.length, sha256: sha256(gz), kind: 'MANUAL' }, { token: devToken });
  if (c.status !== 201) throw new Error('Xin URL sao lưu lỗi: ' + JSON.stringify(c.body).slice(0, 150));
  await fetch(c.body.uploadUrl, { method: 'PUT', headers: c.body.uploadHeaders, body: gz });
  const done = await be.post(`/client/v1/backups/${c.body.id}/complete`, undefined, { token: devToken });
  if (done.status >= 300) throw new Error('complete lỗi: ' + JSON.stringify(done.body).slice(0, 150));
  return c.body.id;
}

/** JWT HS256 (giả lập link đăng nhập đã quá 5 phút – cùng bí mật JWT của backend local) */
function signHs256(payload, secret) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64(payload);
  const sig = crypto.createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}
const decodeJwt = (t) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString('utf8'));

export default defineSuite({ id: 'web-manual', area: '80-admin', title: 'Trang quản trị & cổng khách hàng – case thủ công đã tự động hoá' }, async (t) => {
  const S = t.state;
  const adminUp = await fetch(A_URL).then((r) => r.ok).catch(() => false);
  const webUp = await fetch(W_URL).then((r) => r.ok).catch(() => false);
  const browser = adminUp && webUp ? await launchBrowser() : null;
  const why = !adminUp ? `Trang quản trị chưa chạy ở ${A_URL} – chạy tools/e2e/stack.sh up`
    : !webUp ? `Web khách hàng chưa chạy ở ${W_URL} – chạy tools/e2e/stack.sh up`
      : !browser ? 'Không tìm thấy Chrome/Chromium (đặt CHROME_PATH) hoặc chưa cài: cd tools/e2e && npm i' : null;

  if (!why) {
    S.tag = runTag();
    S.A = await createAdminWithPool(`wm${S.tag}`, { computers: 20, phones: 50 });
    S.errors = [];
    // Khách "cổng": 1 máy desktop (giả lập qua API), 2 điện thoại, 1 bản sao lưu, có mật khẩu đăng nhập web
    S.P = { org: `CLB BTA Cổng Tay ${S.tag}`, host: `MAY-TAY-${S.tag}`, email: `cong-tay-${S.tag}@test.local` };
    S.P.key = await createKey(S.A.admin, { maxComputers: 2, maxPhones: 5, userOrganization: S.P.org, userEmail: S.P.email });
    const act = await activateDevice(S.P.key.licenseKey, `TAY-PC-${S.tag}`, { info: { hostname: S.P.host } });
    if (!act.body?.deviceToken) throw new Error('Kích hoạt máy (giả lập) lỗi: ' + JSON.stringify(act.body).slice(0, 150));
    S.P.dev = act.body.deviceToken;
    S.P.customerId = act.body.customer?.id;
    await be.post('/client/v1/heartbeat', { appVersion: '2.1.0', hostname: S.P.host }, { token: S.P.dev });
    await uploadBackup(S.P.dev);
    const link = await be.post('/client/v1/portal-link', undefined, { token: S.P.dev });
    const sso = await be.post('/auth/portal-sso', { token: new URL(link.body.url).searchParams.get('token') });
    if (!sso.body?.access_token) throw new Error('SSO khách cổng lỗi: ' + JSON.stringify(sso.body).slice(0, 150));
    await be.post('/portal/account/password', { newPassword: CUSTOMER_PASS }, { token: sso.body.access_token });
    S.P.username = sso.body.user.username;
  }

  const newPage = async ({ mobile = false, clipboard = false } = {}) => {
    const ctx = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 900 }, isMobile: mobile, hasTouch: mobile });
    if (clipboard) await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: A_URL });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => S.errors.push(`${new URL(p.url()).pathname}: ${e.message}`));
    return p;
  };
  /** Đăng nhập trang quản trị bằng form; chờ rời trang đăng nhập */
  const adminLogin = async (p, user, pass, re = /\/admin\/(dashboard|customers|license)/) => {
    await p.goto(`${A_URL}/admin`);
    await p.fill('#login_email', user);
    await p.fill('#login_password', pass);
    await p.click('button[type=submit]');
    await p.waitForURL(re, { timeout: 15000 });
  };
  /** Đăng nhập web khách hàng bằng form */
  const webLogin = async (p, user, pass) => {
    await p.goto(W_URL + LOGIN);
    await p.fill('#username', user);
    await p.fill('#password', pass);
    await p.click('button[type=submit]');
  };
  const visibleModal = (p, title) => p.locator('.ant-modal-content:visible').filter({ has: p.locator('.ant-modal-title', { hasText: title }) });
  const toast = (p, re) => p.locator('.ant-message-notice').filter({ hasText: re }).first().waitFor({ timeout: 10000 });
  const hScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const pathOf = (p) => new URL(p.url()).pathname;
  const adminPage = async () => {
    if (!S.adminPage) { S.adminPage = await newPage({ clipboard: true }); await adminLogin(S.adminPage, S.A.email, ADMIN_PASS); }
    return S.adminPage;
  };
  const T = (meta, fn) => (why ? t.skip(meta, why) : t.test(meta, fn));

  // ═════════════ Trang quản trị ═════════════

  T({ id: 'ADM-M-01', title: 'Tạo khách hàng có tài khoản cổng từ giao diện', priority: 'P0',
    steps: ['Đăng nhập ADMIN', 'Khách hàng → Tạo khách hàng (để bật "Tạo tài khoản cổng")', 'Bấm "Sao chép tất cả" trong modal', 'Đóng modal, xem danh sách; đăng nhập bằng mật khẩu tạm'],
    expected: 'Modal hiện tên đăng nhập + mật khẩu tạm MỘT lần, nút sao chép chép đúng; khách có trong danh sách (tài khoản cổng "Có"); mật khẩu tạm đăng nhập được (bắt đổi mật khẩu); mở lại không còn thấy mật khẩu tạm' }, async (c) => {
    const p = await adminPage();
    S.C1 = { name: `KH Cổng ${S.tag}`, email: `kh-cong-${S.tag}@test.local` };
    await p.goto(`${A_URL}/admin/customers`);
    await p.click('button:has-text("Tạo khách hàng")');
    const m = visibleModal(p, 'Tạo khách hàng');
    await m.waitFor({ timeout: 10000 });
    await m.locator('#name').fill(S.C1.name);
    await m.locator('#email').fill(S.C1.email);
    await m.locator('#phone').fill('0909000111');
    c.check(await m.locator('#createAccount').isChecked(), 'ô "Tạo tài khoản cổng" không bật sẵn');
    await m.locator('.ant-modal-footer button.ant-btn-primary').click();
    const inv = visibleModal(p, 'Tài khoản cổng khách hàng');
    await inv.waitFor({ timeout: 15000 });
    const txt = await inv.innerText();
    c.check(/chỉ hiển thị MỘT lần/i.test(txt), 'thiếu cảnh báo mật khẩu chỉ hiện một lần');
    S.C1.username = (await inv.locator('tr.ant-descriptions-row').filter({ hasText: 'Tên đăng nhập' }).locator('.ant-descriptions-item-content').innerText()).trim();
    S.C1.temp = (await inv.locator('tr.ant-descriptions-row').filter({ hasText: 'Mật khẩu tạm' }).locator('code').innerText()).trim();
    c.check(S.C1.username && S.C1.temp && S.C1.temp.length >= 8, `thiếu tên đăng nhập/mật khẩu tạm: ${S.C1.username} / ${S.C1.temp}`);
    await inv.locator('button:has-text("Sao chép tất cả")').click();
    await toast(p, /Đã sao chép/);
    const clip = await p.evaluate(() => navigator.clipboard.readText());
    c.check(clip.includes(S.C1.username) && clip.includes(S.C1.temp), 'nội dung đã chép thiếu tên đăng nhập/mật khẩu: ' + clip.slice(0, 120));
    await inv.locator('button:has-text("Tôi đã lưu lại")').click();
    const row = p.locator('.ant-table-row').filter({ hasText: S.C1.name });
    await row.waitFor({ timeout: 10000 });
    c.check(/Có/.test(await row.innerText()), 'cột Tài khoản cổng không phải "Có"');
    // Mật khẩu tạm dùng được và bắt đổi ở lần đầu
    const l = await be.post('/auth/login', { emailOrUsername: S.C1.username, password: S.C1.temp });
    c.check(l.body?.requirePasswordChange === true, 'mật khẩu tạm không đăng nhập được / không bắt đổi: ' + JSON.stringify(l.body).slice(0, 120));
    // Chỉ hiện MỘT lần: chi tiết khách (giao diện + API) không còn mật khẩu tạm
    await row.click();
    await p.waitForURL(/\/admin\/customers\/[0-9a-f-]{36}/, { timeout: 10000 });
    S.C1.id = pathOf(p).split('/').pop();
    await p.waitForSelector(`text=${S.C1.username}`, { timeout: 10000 });
    c.check(!(await p.innerText('body')).includes(S.C1.temp), 'trang chi tiết còn hiện mật khẩu tạm');
    const d = await be.get(`/customers/${S.C1.id}`, { token: S.A.admin });
    c.check(!JSON.stringify(d.body).includes(S.C1.temp), 'API chi tiết khách trả mật khẩu tạm');
  });

  T({ id: 'ADM-M-02', title: 'Sửa khách hàng: ADMIN không sửa được hạn mức, SUPERADMIN sửa được', priority: 'P1',
    steps: ['ADMIN: chi tiết khách → Sửa thông tin', 'ADMIN gọi thẳng API đổi hạn mức', 'SUPERADMIN: Sửa thông tin → hạn mức 500 MB → Lưu'],
    expected: 'Ô hạn mức bị khoá với ADMIN, API trả 403; SUPERADMIN lưu được, thanh dung lượng thành "… / 500 MB", backend lưu 500 MB' }, async (c) => {
    c.check(S.C1?.id, 'thiếu khách từ ADM-M-01');
    const p = await adminPage();
    await p.goto(`${A_URL}/admin/customers/${S.C1.id}`);
    await p.click('button:has-text("Sửa thông tin")');
    const m = visibleModal(p, 'Sửa thông tin khách hàng');
    await m.waitFor({ timeout: 10000 });
    c.check(await m.locator('#storageQuotaMB').isDisabled(), 'ADMIN sửa được ô hạn mức');
    // ADMIN vẫn sửa được thông tin thường
    await m.locator('#phone').fill('0909000222');
    await m.locator('.ant-modal-footer button.ant-btn-primary').click();
    await toast(p, /Đã cập nhật thông tin khách hàng/);
    const f = await be.patch(`/customers/${S.C1.id}`, { storageQuotaBytes: 999 * 1024 * 1024 }, { token: S.A.admin });
    c.eq(f.status, 403, 'ADMIN đổi hạn mức qua API');
    // SUPERADMIN
    const sp = await newPage();
    await adminLogin(sp, env.SA_USER, env.SA_PASSWORD);
    await sp.goto(`${A_URL}/admin/customers/${S.C1.id}`);
    await sp.click('button:has-text("Sửa thông tin")');
    const sm = visibleModal(sp, 'Sửa thông tin khách hàng');
    await sm.waitFor({ timeout: 10000 });
    const q = sm.locator('#storageQuotaMB');
    c.check(!(await q.isDisabled()), 'SUPERADMIN không sửa được hạn mức');
    await q.fill('500');
    await sm.locator('.ant-modal-footer button.ant-btn-primary').click();
    await toast(sp, /Đã cập nhật thông tin khách hàng/);
    await sp.waitForSelector('text=/\\/ 500 MB/', { timeout: 10000 });
    const d = await be.get(`/customers/${S.C1.id}`, { token: S.A.admin });
    c.eq(Number(d.body.customer.storageQuotaBytes), 500 * 1024 * 1024, 'hạn mức trên backend');
    c.eq(d.body.customer.phone, '0909000222', 'số điện thoại ADMIN đã sửa');
    await sp.context().close();
  });

  T({ id: 'ADM-M-05', title: 'Chọn khách hàng khi tạo / sửa license key', priority: 'P1',
    steps: ['License keys → Tạo License Key → chọn khách có sẵn (tìm theo tên) → Tạo', 'Mở chi tiết khách', 'Key → Xem chi tiết → Sửa thông tin người dùng → bỏ chọn khách → Cập nhật'],
    expected: 'Key hiện trong chi tiết khách; bỏ chọn thì key rời khỏi khách (backend customerId = null)' }, async (c) => {
    c.check(S.C1?.id, 'thiếu khách từ ADM-M-01');
    const p = await adminPage();
    await p.goto(`${A_URL}/admin/license-keys`);
    await p.click('button:has-text("Tạo License Key")');
    const m = visibleModal(p, 'Tạo License Key mới');
    await m.waitFor({ timeout: 10000 });
    await m.locator('.ant-form-item:has(label[for="customerId"]) .ant-select-selector').click();
    await p.keyboard.type(S.C1.name);
    const opt = p.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({ hasText: S.C1.name });
    await opt.first().waitFor({ timeout: 10000 });
    await opt.first().click();
    await m.locator('#maxComputers').fill('1');
    await m.locator('#maxPhones').fill('2');
    await m.locator('#durationDays').fill('30');
    await m.locator('button[type=submit]').click();
    const ok = p.locator('.ant-message-notice').filter({ hasText: /Tạo license key thành công/ }).first();
    await ok.waitFor({ timeout: 15000 });
    S.K5 = (await ok.innerText()).match(/LIC-[A-Z0-9-]+/)?.[0];
    c.check(S.K5, 'không đọc được key vừa tạo từ thông báo');
    const lic = (await be.get(`/license-keys?search=${S.K5}&limit=5`, { token: S.A.admin })).body;
    const rec = (lic?.items || lic?.data || (Array.isArray(lic) ? lic : [])).find((x) => x.licenseKey === S.K5);
    if (rec) c.eq(rec.customerId, S.C1.id, 'customerId của key mới');
    await p.goto(`${A_URL}/admin/customers/${S.C1.id}`);
    await p.waitForSelector(`text=${S.K5}`, { timeout: 15000 });
    // Bỏ chọn khách
    await p.goto(`${A_URL}/admin/license-keys`);
    const row = p.locator('.ant-table-row').filter({ hasText: S.K5 });
    await row.waitFor({ timeout: 15000 });
    await row.locator('button:has-text("Xem chi tiết")').click();
    // Figma B3: chi tiết mã là ngăn kéo bên phải (không còn hộp giữa màn)
    const dm = p.locator('.ant-drawer-content:visible').filter({ has: p.locator('button:has-text("Sửa thông tin người dùng")') });
    await dm.waitFor({ timeout: 10000 });
    await dm.locator('button:has-text("Sửa thông tin người dùng")').click();
    const em = visibleModal(p, 'Sửa thông tin License Key');
    await em.waitFor({ timeout: 10000 });
    const sel = em.locator('.ant-form-item:has(label[for="customerId"]) .ant-select');
    const shown = await sel.filter({ hasText: S.C1.name }).waitFor({ timeout: 5000 }).then(() => true, () => false);
    c.check(shown, `ô Khách hàng không hiện khách đang gắn (đang hiện: ${await sel.innerText().catch(() => '?')})`);
    await sel.hover();
    await sel.locator('.ant-select-clear').click();
    await em.locator('button[type=submit]').click();
    await toast(p, /Cập nhật license key thành công/);
    const d = await be.get(`/customers/${S.C1.id}`, { token: S.A.admin });
    c.check(!(d.body.licenses || []).some((l) => l.licenseKey === S.K5), 'key vẫn nằm trong chi tiết khách sau khi bỏ chọn');
    await p.goto(`${A_URL}/admin/customers/${S.C1.id}`);
    await p.waitForSelector(`text=${S.C1.name}`, { timeout: 10000 });
    await sleep(1000);
    c.check(!(await p.innerText('body')).includes(S.K5), 'giao diện chi tiết khách vẫn hiện key');
  });

  T({ id: 'ADM-M-06', title: 'Đơn đăng ký online → Tạo khách hàng', priority: 'P1',
    steps: ['Trang chủ web khách hàng: điền form đăng ký → Gửi', 'Trang quản trị → Yêu cầu đăng ký → tìm đơn → "Tạo khách hàng" → Có', 'Đóng modal, bấm nút mở khách hàng'],
    expected: 'Form gửi thành công; modal hiện tài khoản + mật khẩu tạm; đơn chuyển "Đã xử lý"; nút đổi thành "Mở khách hàng đã tạo" và mở đúng khách' }, async (c) => {
    S.R = { fullName: `Người ĐK ${S.tag}`, phone: '0912345678', email: `dk-online-${S.tag}@test.local`, unit: `CLB BTA Đăng Ký ${S.tag}` };
    const w = await newPage();
    await w.goto(W_URL + '/');
    const sec = w.locator('#registration-section');
    await sec.scrollIntoViewIfNeeded();
    await sec.locator('#fullName').fill(S.R.fullName);
    await sec.locator('#phone').fill(S.R.phone);
    await sec.locator('#email').fill(S.R.email);
    await sec.locator('#unit').fill(S.R.unit);
    await sec.locator('#notes').fill('Đăng ký từ kiểm thử tự động');
    await sec.locator('button[type=submit]').click();
    // Figma W8: gửi xong thì form được thay bằng lời xác nhận (bản cũ: thông báo nổi)
    await w.locator('[data-testid=consult-sent], .ant-message-success').first().waitFor({ timeout: 15000 });
    await w.context().close();
    const p = await adminPage();
    await p.goto(`${A_URL}/admin/registrations`);
    await p.fill('input[placeholder="Tìm kiếm"]', S.R.email);
    const row = p.locator('tr.ant-table-row').filter({ hasText: S.R.email });
    await row.waitFor({ timeout: 15000 });
    c.check(/Chưa xử lý/.test(await row.innerText()), 'đơn mới không ở trạng thái "Chưa xử lý"');
    await row.locator('button:has(.anticon-user-add)').click();
    // Figma B13: nút Tạo khách hàng mở hộp điền sẵn từ yêu cầu (trước là Popconfirm)
    await p.locator('[data-testid=reg-create-customer-submit]').click();
    const inv = visibleModal(p, 'Tài khoản cổng khách hàng');
    await inv.waitFor({ timeout: 15000 });
    const username = (await inv.locator('tr.ant-descriptions-row').filter({ hasText: 'Tên đăng nhập' }).locator('.ant-descriptions-item-content').innerText()).trim();
    const temp = (await inv.locator('tr.ant-descriptions-row').filter({ hasText: 'Mật khẩu tạm' }).locator('code').innerText()).trim();
    c.check(username && temp, 'modal thiếu tài khoản / mật khẩu tạm');
    c.check(await inv.locator('button:has-text("Mở trang khách hàng")').count(), 'modal thiếu nút "Mở trang khách hàng"');
    await inv.locator('button:has-text("Tôi đã lưu lại")').click();
    await inv.waitFor({ state: 'hidden', timeout: 10000 });
    await waitFor(async () => /Đã xử lý/.test(await row.innerText()), { timeout: 10000, label: 'đơn chuyển "Đã xử lý"' });
    const openBtn = row.locator('button:has(.anticon-user-add)');
    const tip = p.locator('.ant-tooltip:visible', { hasText: 'Mở khách hàng đã tạo' });
    await waitFor(async () => { await p.mouse.move(0, 0); await openBtn.hover(); return tip.isVisible(); }, { timeout: 10000, interval: 600, label: 'nút đổi thành "Mở khách hàng đã tạo"' });
    await openBtn.click();
    await p.waitForURL(/\/admin\/customers\/[0-9a-f-]{36}/, { timeout: 10000 });
    await p.waitForSelector(`text=${S.R.unit}`, { timeout: 10000 });
    const customerId = pathOf(p).split('/').pop();
    // Đơn đã gắn khách → không tạo trùng khi bấm/gọi lại
    const regs = (await be.get('/registrations', { token: S.A.admin })).body;
    const reg = (Array.isArray(regs) ? regs : regs?.items || []).find((x) => x.email === S.R.email);
    c.check(reg?.isProcessed === true, 'đơn chưa đánh dấu đã xử lý');
    c.eq(reg?.customerId, customerId, 'đơn không gắn khách hàng đã tạo');
    const again = await be.post(`/registrations/${reg.id}/convert`, undefined, { token: S.A.admin });
    c.eq(again.status, 409, 'tạo khách lần 2 từ cùng đơn: ' + JSON.stringify(again.body).slice(0, 120));
    const same = (await be.get(`/customers?search=${encodeURIComponent(S.R.email)}&limit=10`, { token: S.A.admin })).body?.items || [];
    c.eq(same.length, 1, 'số khách có email của đơn');
    const l = await be.post('/auth/login', { emailOrUsername: username, password: temp });
    c.check(l.body?.requirePasswordChange === true, 'mật khẩu tạm của khách từ đơn đăng ký không dùng được');
  });

  T({ id: 'ADM-M-07', title: 'Tải bản sao lưu từ trang quản trị và mở được', priority: 'P1',
    steps: ['App desktop thật (server Node): kích hoạt key, tạo 2 giải, "Sao lưu ngay"', 'Trang quản trị → chi tiết khách → tab Sao lưu → Tải về', 'Giải nén .sqlite.gz, mở bằng SQLite'],
    expected: 'File tải về đúng sha256; giải nén ra SQLite hợp lệ (integrity_check ok), có 2 giải; không mang token máy (client_session rỗng / không có)' }, async (c) => {
    const email = `bk-tay-${S.tag}@test.local`;
    S.K7 = await createKey(S.A.admin, { maxComputers: 1, maxPhones: 2, userEmail: email, userOrganization: `CLB BTA Sao Lưu Tay ${S.tag}` });
    const d = await startMachine({ name: 'wm-bk', port: DESKTOP_PORT });
    S.desktop = d;
    const a = await activate(d, S.K7.licenseKey);
    c.eq(a.status, 200, 'kích hoạt desktop: ' + JSON.stringify(a.body).slice(0, 150));
    await createTournament(d, { sheet: `Giải Tay A ${S.tag}` });
    await createTournament(d, { sheet: `Giải Tay B ${S.tag}` });
    // Chờ sao lưu nền (tự sao lưu lần đầu) xong rồi mới "Sao lưu ngay"
    const busy = async () => !!(await d.api.get('/cloud/status')).body?.data?.backupBusy;
    await waitFor(async () => { if (await busy()) return false; await sleep(1500); return !(await busy()); }, { timeout: 90000, label: 'sao lưu nền' });
    const b = await d.api.post('/cloud/backups', { label: 'Tải từ trang quản trị' });
    c.eq(b.status, 200, 'sao lưu ngay: ' + JSON.stringify(b.body).slice(0, 150));
    S.B7 = b.body.data;
    const cust = (await be.get(`/customers?search=${encodeURIComponent(email)}&limit=5`, { token: S.A.admin })).body?.items?.[0];
    c.check(cust?.id, 'không thấy khách của máy desktop');
    S.C7 = cust;
    const p = await adminPage();
    await p.goto(`${A_URL}/admin/customers/${cust.id}`);
    await p.click('[role=tab]:has-text("Sao lưu")');
    const row = p.locator('.ant-tabs-tabpane-active .ant-table-row').filter({ hasText: /Thủ công|MB/ }).first();
    await row.waitFor({ timeout: 15000 });
    const reqP = p.context().waitForEvent('request', { predicate: (r) => r.url().includes(`:${env.MINIO_PORT}/`), timeout: 15000 });
    // Bản mới nhất ở đầu danh sách
    await p.locator('.ant-tabs-tabpane-active .ant-table-row').first().locator('button:has(.anticon-download)').click();
    const url = (await reqP).url();
    for (const pg of p.context().pages()) if (pg !== p) await pg.close().catch(() => {});
    const gz = await download(url);
    c.eq(sha256(gz), S.B7.sha256, 'sha256 file tải về');
    const raw = zlib.gunzipSync(gz);
    c.eq(raw.subarray(0, 15).toString('latin1'), 'SQLite format 3', 'không phải file SQLite');
    const f = path.join(d.dataDir, 'tai-tu-trang-quan-tri.sqlite');
    fs.writeFileSync(f, raw);
    // Mở bằng SQLite: sqlite3 của hệ điều hành nếu có (như DB Browser), luôn kiểm thêm bằng better-sqlite3 của app
    const cli = run('sqlite3', [f, 'PRAGMA integrity_check;']);
    if (cli.status === 0) c.eq(cli.stdout.trim(), 'ok', 'sqlite3 integrity_check');
    else c.note('Máy không có sqlite3 CLI – chỉ kiểm bằng better-sqlite3');
    c.eq(sqlite(f, 'PRAGMA integrity_check')?.integrity_check, 'ok', 'integrity_check');
    const names = sqlite(f, 'SELECT sheet_name FROM competition_dk ORDER BY sheet_name', [], { all: true }).map((x) => x.sheet_name);
    c.check(names.includes(`Giải Tay A ${S.tag}`) && names.includes(`Giải Tay B ${S.tag}`), 'thiếu dữ liệu giải: ' + JSON.stringify(names));
    const hasSession = sqlite(f, "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'client_session'").n;
    const tokens = hasSession ? sqlite(f, 'SELECT COUNT(*) AS n FROM client_session').n : 0;
    c.eq(tokens, 0, 'bản sao lưu còn dữ liệu client_session (token máy)');
    const devToken = sqlite(d.dbPath, "SELECT value FROM client_session WHERE key = 'deviceToken'")?.value;
    c.check(devToken, 'máy desktop không có deviceToken (chưa kích hoạt?)');
    const tokStr = JSON.parse(devToken);
    if (raw.includes(Buffer.from(tokStr))) {
      // Chỉ ra bảng/cột còn giữ token để báo lỗi rõ
      const where = [];
      for (const { name } of sqlite(f, "SELECT name FROM sqlite_master WHERE type = 'table'", [], { all: true })) {
        for (const { name: col } of sqlite(f, `PRAGMA table_info("${name}")`, [], { all: true })) {
          const n = sqlite(f, `SELECT COUNT(*) AS n FROM "${name}" WHERE instr(CAST("${col}" AS TEXT), ?) > 0`, [tokStr.slice(-40)]).n;
          if (n) where.push(`${name}.${col}`);
        }
      }
      c.check(false, `File sao lưu (ai có quyền tải đều đọc được) vẫn chứa nguyên token máy ở ${where.join(', ') || 'trang trống của SQLite'} – lỗi app desktop (server/services/cloud/backup.service.js _prepareSnapshot chỉ xoá client_session/client_message)`);
    }
    await d.stop();
  });

  T({ id: 'ADM-M-08', kind: 'error', title: 'Gửi lệnh khi khách chưa có máy / kho sao lưu chưa cấu hình / MinIO tắt', priority: 'P1',
    steps: ['Khách mới chưa kích hoạt máy → tab Lệnh từ xa, tab Sao lưu; gọi API gửi lệnh',
      'Backend thứ hai (bản sao DB) KHÔNG cấu hình MinIO → mở tab Sao lưu của khách có bản sao lưu, bấm Tải về',
      'Backend thứ ba trỏ MinIO đã tắt (cổng chết) → mở tab Sao lưu, bấm Tải về'],
    expected: 'Không trắng trang; "chưa có máy tính nào đang kích hoạt", nút sao lưu bị khoá, API 400 tiếng Việt; kho chưa cấu hình/MinIO tắt: cảnh báo tiếng Việt, nút sao lưu bị khoá, Tải về báo lỗi tiếng Việt' }, async (c) => {
    const p = await adminPage();
    // 1) Khách chưa có máy
    const cr = await be.post('/customers', { name: `KH Chưa Máy ${S.tag}`, createAccount: false }, { token: S.A.admin });
    c.check(cr.body?.id, 'tạo khách lỗi: ' + JSON.stringify(cr.body).slice(0, 120));
    await p.goto(`${A_URL}/admin/customers/${cr.body.id}`);
    await p.click('[role=tab]:has-text("Lệnh từ xa")');
    await p.waitForSelector('text=Khách hàng chưa có máy tính nào đang kích hoạt', { timeout: 10000 });
    await p.click('[role=tab]:has-text("Sao lưu")');
    c.check(await p.locator('button:has-text("Yêu cầu mọi máy sao lưu")').isDisabled(), 'nút "Yêu cầu mọi máy sao lưu" không bị khoá khi chưa có máy');
    const cmd = await be.post(`/customers/${cr.body.id}/commands`, { type: 'BACKUP_NOW' }, { token: S.A.admin });
    c.eq(cmd.status, 400, 'API gửi lệnh khi chưa có máy');
    c.check(/chưa có máy tính/i.test(cmd.body?.message), 'thông báo lỗi không rõ: ' + JSON.stringify(cmd.body).slice(0, 120));

    // 2) + 3) Backend riêng trên bản sao DB: MinIO chưa cấu hình / MinIO tắt
    const db = `wm_${S.tag}`.toLowerCase().replace(/[^a-z0-9_]/g, '');
    cloneDb(db);
    const dead = await deadPort();
    const backends = [];
    try {
      const noMinio = await startBackend({ name: 'wm-nominio', envOverride: { DB_DATABASE: db, MINIO_ENDPOINT: null, MINIO_ACCESS_KEY: null, MINIO_SECRET_KEY: null } });
      backends.push(noMinio);
      const downMinio = await startBackend({ name: 'wm-minio-tat', envOverride: { DB_DATABASE: db, MINIO_PORT: dead, MINIO_BUCKET: `wm-${S.tag}`.toLowerCase() } });
      backends.push(downMinio);
      for (const [label, b2, alertRe] of [
        ['kho chưa cấu hình', noMinio, /chưa bật kho lưu trữ sao lưu/],
        ['MinIO tắt', downMinio, /không truy cập được/],
      ]) {
        // Trình duyệt gọi backend riêng thay cho backend của stack (cùng bí mật JWT, DB là bản sao)
        const q = await newPage();
        await q.route(`${BE_ORIGIN}/**`, (route) => route.continue({ url: route.request().url().replace(BE_ORIGIN, b2.base) }));
        // Trang quản trị chạy bằng Vite gọi /api/v1 trên chính địa chỉ của nó (Vite chuyển tiếp tới backend) → chuyển cả đường này
        const A_ORIGIN = new URL(A_URL).origin;
        await q.route(`${A_ORIGIN}/api/**`, (route) => route.continue({ url: route.request().url().replace(A_ORIGIN, b2.base) }));
        await adminLogin(q, S.A.email, ADMIN_PASS);
        await q.goto(`${A_URL}/admin/customers/${S.P.customerId}`);
        await q.waitForSelector(`text=${S.P.org}`, { timeout: 15000 });
        await q.click('[role=tab]:has-text("Sao lưu")');
        await q.locator('.ant-tabs-tabpane-active .ant-alert-warning').filter({ hasText: alertRe }).waitFor({ timeout: 10000 })
          .catch(() => { throw new Error(`${label}: không có cảnh báo kho sao lưu`); });
        c.check(await q.locator('button:has-text("Yêu cầu mọi máy sao lưu")').isDisabled(), `${label}: nút "Yêu cầu mọi máy sao lưu" không bị khoá`);
        await q.click('[role=tab]:has-text("License & thiết bị")');
        const devBtn = q.locator('.ant-tabs-tabpane-active button:has-text("Sao lưu")').first();
        c.check(await devBtn.isDisabled(), `${label}: nút sao lưu từng máy không bị khoá`);
        await q.click('[role=tab]:has-text("Sao lưu")');
        await q.locator('.ant-tabs-tabpane-active .ant-table-row').first().locator('button:has(.anticon-download)').click();
        const err = q.locator('.ant-message-error').first();
        await err.waitFor({ timeout: 10000 }).catch(() => { throw new Error(`${label}: bấm Tải về không báo lỗi`); });
        const msg = await err.innerText();
        c.check(/kho sao lưu/i.test(msg), `${label}: thông báo lỗi không rõ/không phải tiếng Việt: "${msg}"`);
        c.check((await q.innerText('body')).includes(S.P.org), `${label}: trang bị trắng`);
        await q.context().close();
      }
    } finally {
      for (const b2 of backends) await b2.stop();
      dropDb(db);
    }
  });

  T({ id: 'ADM-M-09', title: 'Hiển thị trên màn hình nhỏ (390px)', priority: 'P2',
    steps: ['Mở trang quản trị ở khung 390×844', 'Danh sách khách hàng, chi tiết khách', 'Mở menu bằng nút ☰ → chọn License Keys'],
    expected: 'Trang không cuộn ngang (bảng tự cuộn bên trong); tên khách, tài khoản cổng, dung lượng vẫn đọc được; menu mở/đóng được, điều hướng đúng' }, async (c) => {
    const p = await newPage({ mobile: true });
    await adminLogin(p, S.A.email, ADMIN_PASS);
    await p.goto(`${A_URL}/admin/customers`);
    const row = p.locator('.ant-table-row').filter({ hasText: S.P.org }).first();
    await row.waitFor({ timeout: 15000 });
    let over = await hScroll(p);
    c.check(over <= 2, `danh sách khách: trang rộng hơn màn hình ${over}px`);
    const nameBox = await row.locator('td').first().boundingBox();
    c.check(nameBox && nameBox.x >= 0 && nameBox.x + 40 <= 390, 'cột tên khách không nằm trong màn hình');
    const storage = row.locator('td').filter({ hasText: /MB/ }).first();
    await storage.scrollIntoViewIfNeeded();
    const sb = await storage.boundingBox();
    c.check(sb && sb.x >= 0 && sb.x + sb.width <= 392, 'cột dung lượng không xem được kể cả khi cuộn bảng');
    c.eq(await hScroll(p), over, 'cuộn bảng làm trang cuộn ngang');
    await p.goto(`${A_URL}/admin/customers/${S.P.customerId}`);
    await p.waitForSelector(`text=${S.P.org}`, { timeout: 15000 });
    await p.waitForSelector('text=/\\/ \\d+ MB/', { timeout: 10000 });
    over = await hScroll(p);
    c.check(over <= 2, `chi tiết khách: trang rộng hơn màn hình ${over}px`);
    const title = await p.locator('h3', { hasText: S.P.org }).boundingBox();
    c.check(title && title.x >= 0 && title.x < 390, 'tên khách ở chi tiết không nằm trong màn hình');
    // Menu
    const menuBtn = p.locator('button[aria-label="Mở menu"]');
    c.check(await menuBtn.isVisible(), 'không có nút mở menu trên màn hình nhỏ');
    await menuBtn.click();
    // Điện thoại: thanh bên mở dạng ngăn kéo (aside.pt-sider.is-open) – bản cũ là Sider của antd
    const item = p.locator('aside.pt-sider.is-open .pt-nav-item, .ant-layout-sider .ant-menu-item', { hasText: 'License Keys' }).first();
    await item.waitFor({ state: 'visible', timeout: 5000 });
    await item.click();
    await p.waitForURL(/\/admin\/license-keys/, { timeout: 10000 });
    await sleep(800);
    const open = await p.locator('aside.pt-sider.is-open').count();
    const sider = await p.locator('.ant-layout-sider').boundingBox().catch(() => null);
    c.check(!open && (!sider || sider.width < 5), 'menu không tự đóng sau khi chọn');
    over = await hScroll(p);
    c.check(over <= 2, `License Keys: trang rộng hơn màn hình ${over}px`);
    await p.context().close();
  });

  T({ id: 'SEC-M-03', area: '90-security', kind: 'error', title: 'Tài khoản khách không thấy menu quản trị', priority: 'P1',
    steps: ['Đăng nhập tài khoản khách (USER) ở /admin', 'Gõ thẳng /admin/license-keys, /admin/customers, /admin/users, /admin/dashboard', 'Gọi API quản trị bằng token khách'],
    expected: 'Trang đăng nhập báo đây là tài khoản khách hàng và dẫn sang trang khách hàng (Figma A1); không thấy menu quản trị; API quản trị trả 403' }, async (c) => {
    c.check(S.C1?.username, 'thiếu tài khoản khách từ ADM-M-01');
    const tok = await login(S.C1.username, S.C1.temp);
    const p = await newPage();
    await p.goto(`${A_URL}/admin`);
    await p.fill('#login_email', S.C1.username);
    await p.fill('#login_password', S.C1.temp);
    await p.click('button[type=submit]');
    await p.locator('.ant-alert-warning', { hasText: 'tài khoản khách hàng' }).waitFor({ timeout: 15000 });
    for (const u of ['/admin/license-keys', '/admin/customers', '/admin/users', '/admin/dashboard', '/admin/registrations']) {
      await p.goto(A_URL + u);
      await sleep(800);
      c.check(!pathOf(p).startsWith(u), `${u}: vào được trang quản trị`);
      c.eq(await p.locator('aside.pt-sider, .ant-layout-sider').count(), 0, `${u}: thấy menu quản trị`);
      const body = await p.innerText('body');
      c.check(!/License Pools|Kích hoạt thiết bị|Yêu cầu đăng ký/.test(body), `${u}: thấy mục menu quản trị`);
    }
    for (const api of ['/license-keys', '/customers', '/users', '/registrations']) {
      const r = await be.get(api, { token: tok });
      c.eq(r.status, 403, `API ${api} bằng token khách`);
    }
    await p.context().close();
  });

  // ═════════════ Kết nối điện thoại: danh sách trên cổng + trang quản trị ═════════════

  T({ id: 'CON-LS-M-02', area: '30-connect', title: 'Danh sách điện thoại trên cổng/trang quản trị', priority: 'P1',
    steps: ['Desktop gửi heartbeat có 2 điện thoại đang kết nối (giả lập đúng body app gửi)', 'Mở cổng khách hàng (web) + chi tiết khách trên trang quản trị',
      'Heartbeat kế tiếp chỉ còn điện thoại 1', 'Tải lại cả hai trang'],
    expected: 'Thấy 2 điện thoại đúng tên, model, phiên bản app, trạng thái "Đang kết nối"; điện thoại đã ngắt chuyển "Không kết nối" sau heartbeat kế tiếp, vẫn còn trong danh sách' }, async (c) => {
    const ph = [
      { deviceId: `PH1-${S.tag}`, name: `GĐ Một ${S.tag}`, model: 'SM-A515F', platform: 'android', appVersion: '1.4.0', connected: true },
      { deviceId: `PH2-${S.tag}`, name: `GĐ Hai ${S.tag}`, model: 'iPhone14,5', platform: 'ios', appVersion: '1.4.1', connected: true },
    ];
    const hb = await be.post('/client/v1/heartbeat', { appVersion: '2.1.0', hostname: S.P.host, phones: ph }, { token: S.P.dev });
    c.check(hb.status < 300, 'heartbeat: ' + hb.status);
    const w = await newPage();
    await webLogin(w, S.P.username, CUSTOMER_PASS);
    await w.waitForURL((u) => u.pathname === '/khach-hang', { timeout: 15000 });
    const a = await adminPage();
    await a.goto(`${A_URL}/admin/customers/${S.P.customerId}`);
    const rowOf = (pg, name) => pg.locator('tr.ant-table-row').filter({ hasText: name }).first();
    const expectPhones = async (pg, label, states) => {
      for (const [i, p] of ph.entries()) {
        const r = rowOf(pg, p.name);
        await r.waitFor({ timeout: 15000 }).catch(() => { throw new Error(`${label}: không thấy điện thoại "${p.name}"`); });
        const txt = await r.innerText();
        c.check(txt.includes(p.model), `${label}: thiếu model ${p.model}`);
        c.check(txt.includes(`v${p.appVersion}`), `${label}: thiếu phiên bản v${p.appVersion}`);
        c.check(txt.includes(states[i]), `${label}: ${p.name} không ở trạng thái "${states[i]}" (${txt.replace(/\s+/g, ' ')})`);
      }
    };
    await expectPhones(w, 'cổng khách hàng', ['Đang kết nối', 'Đang kết nối']);
    await expectPhones(a, 'trang quản trị', ['Đang kết nối', 'Đang kết nối']);
    await be.post('/client/v1/heartbeat', { appVersion: '2.1.0', hostname: S.P.host, phones: [ph[0]] }, { token: S.P.dev });
    await w.reload();
    await a.reload();
    await expectPhones(w, 'cổng khách hàng (sau ngắt)', ['Đang kết nối', 'Không kết nối']);
    await expectPhones(a, 'trang quản trị (sau ngắt)', ['Đang kết nối', 'Không kết nối']);
    await w.context().close();
  });

  // ═════════════ Cổng khách hàng (web :5174) ═════════════

  T({ id: 'POR-M-02', area: '85-portal', kind: 'error', title: 'Link đăng nhập quá 5 phút / đã dùng', priority: 'P1',
    steps: ['Desktop xin link (POST /client/v1/portal-link)', 'Mở link đã quá 5 phút (cùng nonce, token ký lại với thời điểm cấp lùi 6 phút)', 'Mở link còn hạn → vào được', 'Mở lại link đã dùng'],
    expected: 'Link quá hạn và link đã dùng: về /khach-hang/dang-nhap với thông báo "Link đã hết hạn hoặc đã được sử dụng"; link còn hạn vẫn vào được (quá hạn không đốt nonce)' }, async (c) => {
    const link = await be.post('/client/v1/portal-link', undefined, { token: S.P.dev });
    const url = new URL(link.body.url);
    const real = url.searchParams.get('token');
    const pl = decodeJwt(real);
    c.eq(pl.exp - pl.iat, 300, 'link có hạn 5 phút');
    const now = Math.floor(Date.now() / 1000);
    const old = signHs256({ ...pl, iat: now - 360, exp: now - 60 }, stackBeEnv().JWT_SECRET);
    const expectExpired = async (tok, label) => {
      const p = await newPage();
      await p.goto(`${W_URL}/auto-login?token=${encodeURIComponent(tok)}`);
      await p.waitForURL((u) => u.pathname === LOGIN, { timeout: 15000 }).catch(() => { throw new Error(`${label}: không về trang đăng nhập (${pathOf(p)})`); });
      await p.waitForSelector('text=/Link đã hết hạn hoặc đã được sử dụng/', { timeout: 10000 }).catch(() => { throw new Error(`${label}: thiếu thông báo "Link đã hết hạn"`); });
      c.check(!p.url().includes('token='), `${label}: token còn trên thanh địa chỉ`);
      c.eq(await p.evaluate(() => localStorage.getItem('dgs_web_token')), null, `${label}: vẫn lưu phiên`);
      await p.context().close();
    };
    await expectExpired(old, 'link quá 5 phút');
    const p = await newPage();
    await p.goto(`${W_URL}/auto-login?token=${encodeURIComponent(real)}`);
    await p.waitForURL((u) => u.pathname === '/khach-hang', { timeout: 15000 });
    await p.context().close();
    await expectExpired(real, 'link đã dùng');
  });

  T({ id: 'POR-M-05', area: '85-portal', title: 'Tài khoản tự đăng ký liên kết license key', priority: 'P1',
    steps: ['Đăng ký tài khoản mới (POST /auth/register – web không có trang tự đăng ký)', 'Đăng nhập web khách hàng → màn "Liên kết license"', 'Nhập key chưa có chủ → Liên kết'],
    expected: 'Màn "Liên kết license" hiện cho tài khoản chưa gắn khách; liên kết thành công, tổng quan hiện license' }, async (c) => {
    S.U1 = { email: `tu-dk1-${S.tag}@test.local`, pass: 'TuDangKy@123' };
    const r = await be.post('/auth/register', { email: S.U1.email, password: S.U1.pass });
    c.check(r.status < 300, 'đăng ký tài khoản: ' + JSON.stringify(r.body).slice(0, 120));
    S.K_free = await createKey(S.A.admin, { maxComputers: 1, maxPhones: 1, durationDays: 30 });
    c.check(!S.K_free.customerId, 'key mới đã có chủ');
    const p = await newPage();
    await webLogin(p, S.U1.email, S.U1.pass);
    await p.waitForURL((u) => u.pathname === '/khach-hang', { timeout: 15000 });
    await p.waitForSelector('text=/Liên kết (license|bản quyền)/', { timeout: 15000 });
    await p.fill('input[placeholder="LIC-XXXX-XXXX-XXXX"]', S.K_free.licenseKey.toLowerCase());
    await p.click('button:has-text("Liên kết")');
    await toast(p, /Đã liên kết license với tài khoản/);
    await p.waitForSelector(`text=${S.K_free.licenseKey}`, { timeout: 15000 });
    const tok = await login(S.U1.email, S.U1.pass);
    const ov = await be.get('/portal/overview', { token: tok });
    c.check((ov.body?.licenses || []).some((l) => l.licenseKey === S.K_free.licenseKey), 'tổng quan (API) không có license vừa liên kết');
    await p.context().close();
  });

  T({ id: 'POR-M-06', area: '85-portal', kind: 'error', title: 'Liên kết key đã thuộc người khác / key sai', priority: 'P1',
    steps: ['Tài khoản tự đăng ký thứ hai → màn "Liên kết license"', 'Nhập key của khách khác (POR-M-05)', 'Nhập key không tồn tại'],
    expected: 'Thông báo "License này đã thuộc một tài khoản khác" / "License key không tồn tại"; vẫn ở màn liên kết, key không bị chuyển chủ' }, async (c) => {
    c.check(S.K_free, 'thiếu key từ POR-M-05');
    const email = `tu-dk2-${S.tag}@test.local`;
    await be.post('/auth/register', { email, password: 'TuDangKy@456' });
    const p = await newPage();
    await webLogin(p, email, 'TuDangKy@456');
    await p.waitForSelector('text=/Liên kết (license|bản quyền)/', { timeout: 15000 });
    const tryKey = async (key, re, label) => {
      await p.fill('input[placeholder="LIC-XXXX-XXXX-XXXX"]', key);
      await p.click('button:has-text("Liên kết")');
      // Figma P2: lỗi hiện ngay dưới trường mã bản quyền (bản cũ: thông báo nổi)
      const e = p.locator('.ant-form-item-explain-error, .ant-message-error').filter({ hasText: re }).first();
      await e.waitFor({ timeout: 10000 }).catch(async () => {
        throw new Error(`${label}: không thấy thông báo ${re} (có: ${await p.locator('.ant-form-item-explain-error, .ant-message').first().innerText().catch(() => '')})`);
      });
      await p.locator('.ant-message-notice').first().waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
    };
    await tryKey(S.K_free.licenseKey, /đã gắn với tài khoản khác|đã thuộc một tài khoản khác/, 'key của khách khác');
    await tryKey('LIC-00000000-00000000-0000NOPE', /Không tìm thấy mã|không tồn tại/, 'key không tồn tại');
    c.check(await p.locator('text=/Liên kết (license|bản quyền)/').first().isVisible(), 'rời màn liên kết sau khi lỗi');
    const tok = await login(S.U1.email, S.U1.pass);
    const ov = await be.get('/portal/overview', { token: tok });
    c.check((ov.body?.licenses || []).some((l) => l.licenseKey === S.K_free.licenseKey), 'key bị chuyển khỏi chủ cũ');
    await p.context().close();
  });

  T({ id: 'POR-M-07', area: '85-portal', title: 'Cổng khách hàng trên điện thoại (390px)', priority: 'P2',
    steps: ['Mở web khách hàng ở khung 390×844 (cảm ứng)', 'Đăng nhập', 'Menu → Sao lưu → Tải về; menu → Tài khoản'],
    expected: 'Không trang nào cuộn ngang; menu bấm được (kể cả mục bị gom vào "…"); bảng thiết bị thấy tên máy; danh sách sao lưu có nút Tải về nằm trong màn hình và tải được' }, async (c) => {
    const p = await newPage({ mobile: true });
    await webLogin(p, S.P.username, CUSTOMER_PASS);
    await p.waitForURL((u) => u.pathname === '/khach-hang', { timeout: 15000 });
    await p.waitForSelector(`text=${S.P.host}`, { timeout: 15000 });
    c.check(await hScroll(p) <= 2, `tổng quan rộng hơn màn hình ${await hScroll(p)}px`);
    // Mở mục menu bằng tay: mục hiện sẵn trên đầu trang thì chạm; không thì chạm nút menu (☰ / "…") rồi chạm mục trong danh sách thả xuống
    const go = async (label, pathname) => {
      const direct = p.locator('.pt-nav-item:visible, header .ant-menu-item:visible', { hasText: label });
      if (await direct.count()) await direct.first().tap();
      else {
        const opener = p.locator('header button.customer-mobile-menu:visible, header button[aria-label="Menu trang khách hàng"]:visible, header button[aria-label="Menu cổng khách hàng"]:visible, header .ant-menu-overflow-item-rest:visible .ant-menu-submenu-title').first();
        c.check(await opener.count(), `không có mục "${label}" cũng không có nút mở menu trên đầu trang`);
        const item = p.locator('.ant-dropdown:visible .ant-dropdown-menu-item, .ant-menu-submenu-popup:visible .ant-menu-item').filter({ hasText: label }).first();
        await opener.tap();
        await item.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
        await sleep(400); // hết hiệu ứng mở
        const box = await item.boundingBox();
        c.check(box && box.width > 0 && box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844,
          `mục "${label}" của menu không nằm trong màn hình: ${JSON.stringify(box)}`);
        await item.tap();
      }
      await p.waitForURL((u) => u.pathname === pathname, { timeout: 10000 });
    };
    await go('Sao lưu', '/khach-hang/sao-luu');
    const row = p.locator('.ant-table-row').filter({ hasText: /MB|KB/ }).first();
    await row.waitFor({ timeout: 15000 });
    c.check(await hScroll(p) <= 2, `trang Sao lưu rộng hơn màn hình ${await hScroll(p)}px`);
    const btn = row.locator('button:has(.anticon-download)');
    const bb = await btn.boundingBox();
    c.check(bb && bb.x >= 0 && bb.x + bb.width <= 390 && bb.height >= 24, 'nút Tải về nằm ngoài màn hình hoặc quá nhỏ: ' + JSON.stringify(bb));
    const reqP = p.context().waitForEvent('request', { predicate: (r) => r.url().includes(`:${env.MINIO_PORT}/`), timeout: 15000 });
    await btn.tap();
    await reqP;
    for (const pg of p.context().pages()) if (pg !== p) await pg.close().catch(() => {});
    await go('Tài khoản', '/khach-hang/tai-khoan');
    await p.waitForSelector('text=Đổi mật khẩu', { timeout: 10000 });
    c.check(await hScroll(p) <= 2, `trang Tài khoản rộng hơn màn hình ${await hScroll(p)}px`);
    const inp = await p.locator('#newPassword').boundingBox();
    c.check(inp && inp.x >= 0 && inp.x + inp.width <= 390, 'ô mật khẩu mới tràn màn hình');
    await go('Tổng quan', '/khach-hang');
    c.check(await hScroll(p) <= 2, `tổng quan (sau khi quay lại) rộng hơn màn hình ${await hScroll(p)}px`);
    await p.context().close();
  });

  T({ id: 'POR-M-08', area: '85-portal', kind: 'error', title: 'Đổi mật khẩu sai mật khẩu hiện tại', priority: 'P2',
    steps: ['Đăng nhập thường (form) → Tài khoản', 'Nhập sai mật khẩu hiện tại + mật khẩu mới → Đổi mật khẩu', 'Tải lại trang; đăng nhập lại bằng mật khẩu cũ'],
    expected: 'Báo "Mật khẩu hiện tại không đúng", KHÔNG bị đăng xuất (vẫn ở trang Tài khoản, phiên còn); mật khẩu không đổi' }, async (c) => {
    const p = await newPage();
    await webLogin(p, S.P.username, CUSTOMER_PASS);
    await p.waitForURL((u) => u.pathname === '/khach-hang', { timeout: 15000 });
    await p.goto(W_URL + '/khach-hang/tai-khoan');
    await p.waitForSelector('text=Đổi mật khẩu', { timeout: 10000 });
    await p.fill('#currentPassword', 'SaiMatKhau@999');
    await p.fill('#newPassword', 'MoiMoi@12345');
    await p.fill('#confirmPassword', 'MoiMoi@12345');
    await p.click('button:has-text("Đổi mật khẩu")');
    await p.locator('.ant-message-error').filter({ hasText: 'Mật khẩu hiện tại không đúng' }).first().waitFor({ timeout: 10000 });
    await sleep(1500);
    c.eq(pathOf(p), '/khach-hang/tai-khoan', 'bị chuyển trang');
    c.check(await p.evaluate(() => !!localStorage.getItem('dgs_web_token')), 'phiên bị xoá (đăng xuất)');
    await p.reload();
    await p.waitForSelector('text=Đổi mật khẩu', { timeout: 10000 });
    c.eq(pathOf(p), '/khach-hang/tai-khoan', 'tải lại trang bị đẩy ra đăng nhập');
    const l = await be.post('/auth/login', { emailOrUsername: S.P.username, password: CUSTOMER_PASS });
    c.check(l.body?.access_token, 'mật khẩu cũ không còn dùng được');
    await p.context().close();
  });

  T({ id: 'WEBM-99', area: '85-portal', title: 'Không có lỗi JavaScript trong suốt các case trên', priority: 'P1' }, async (c) => {
    await S.desktop?.stop().catch(() => {});
    await browser.close().catch(() => {});
    c.eq(S.errors.length, 0, 'lỗi JS: ' + S.errors.slice(0, 3).join(' | '));
  });
});
