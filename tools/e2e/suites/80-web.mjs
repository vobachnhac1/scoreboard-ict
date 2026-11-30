// Giao diện web (trang quản trị + cổng khách hàng) chạy trên trình duyệt headless với backend local.
// Cần: tools/e2e/stack.sh up (Vite admin ở cổng ADMIN_PORT trỏ vào backend local).
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { defineSuite } from '../lib/harness.mjs';
import { env } from '../lib/env.mjs';
import { be, createAdminWithPool, createKey, activateDevice, login, runTag } from '../lib/be.mjs';
import { launchBrowser } from '../lib/browser.mjs';
import { sleep } from '../lib/http.mjs';

const W = env.PORTAL_URL;

async function uploadBackup(devToken) {
  const gz = zlib.gzipSync(crypto.randomBytes(200_000));
  const sha = crypto.createHash('sha256').update(gz).digest('hex');
  const c = await be.post('/client/v1/backups', { sizeBytes: gz.length, sha256: sha, kind: 'MANUAL' }, { token: devToken });
  await fetch(c.body.uploadUrl, { method: 'PUT', headers: c.body.uploadHeaders, body: gz });
  await be.post(`/client/v1/backups/${c.body.id}/complete`, undefined, { token: devToken });
}

export default defineSuite({ id: 'web', area: '80-admin', title: 'Giao diện trang quản trị & cổng khách hàng (trình duyệt)' }, async (t) => {
  const S = t.state;
  const viteUp = await fetch(W).then((r) => r.ok).catch(() => false);
  const browser = viteUp ? await launchBrowser() : null;
  const why = !viteUp ? `Trang quản trị chưa chạy ở ${W} – chạy tools/e2e/stack.sh up` : !browser ? 'Không tìm thấy Chrome/Chromium (đặt CHROME_PATH) hoặc chưa cài: cd tools/e2e && npm i' : null;

  if (!why) {
    const tag = runTag();
    S.A = await createAdminWithPool(`w${tag}`);
    S.org = `CLB Web ${tag}`;
    S.key = await createKey(S.A.admin, { maxComputers: 1, maxPhones: 3, userOrganization: S.org, userEmail: `web-${tag}@test.local` });
    const a = await activateDevice(S.key.licenseKey, `WEB-PC-${tag}`, { info: { hostname: `MAY-WEB-${tag}` } });
    S.dev = a.body.deviceToken;
    S.host = `MAY-WEB-${tag}`;
    await be.post('/client/v1/heartbeat', { appVersion: '2.1.0', hostname: S.host, phones: [{ deviceId: 'WP1', name: `GĐ Web ${tag}`, platform: 'android', connected: true }] }, { token: S.dev });
    await uploadBackup(S.dev);
    S.errors = [];
  }

  const newPage = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => S.errors.push(e.message));
    return p;
  };
  const uiLogin = async (p, user, pass) => {
    await p.goto(`${W}/admin`);
    await p.fill('#login_email', user);
    await p.fill('#login_password', pass);
    await p.click('button[type=submit]');
  };
  const T = (meta, fn) => (why ? t.skip(meta, why) : t.test(meta, fn));

  T({ id: 'WEB-01', title: 'ADMIN đăng nhập trang quản trị', priority: 'P0', steps: ['Mở /admin', 'Nhập email + mật khẩu', 'Đăng nhập'], expected: 'Vào /admin/dashboard' }, async (c) => {
    S.adminPage = await newPage();
    await uiLogin(S.adminPage, S.A.email, 'Admin@12345');
    await S.adminPage.waitForURL(/\/admin\/(dashboard|license|customers)/, { timeout: 15000 });
  });

  T({ id: 'WEB-02', title: 'Sai mật khẩu → báo lỗi, không vào được', kind: 'error', expected: 'Vẫn ở /admin, có thông báo lỗi' }, async (c) => {
    const p = await newPage();
    await uiLogin(p, S.A.email, 'SaiMatKhau!');
    await sleep(2500);
    c.check(/\/admin\/?$/.test(new URL(p.url()).pathname), 'đã rời trang đăng nhập: ' + p.url());
    await p.context().close();
  });

  T({ id: 'WEB-03', title: 'Trang Khách hàng: danh sách + tìm kiếm', priority: 'P0', expected: 'Thấy khách vừa tạo, cột dung lượng sao lưu' }, async (c) => {
    const p = S.adminPage;
    await p.goto(`${W}/admin/customers`);
    await p.waitForSelector(`text=${S.org}`, { timeout: 15000 });
    c.check(/MB/.test(await p.innerText('body')), 'không thấy cột dung lượng (MB)');
  });

  T({ id: 'WEB-04', title: 'Chi tiết khách: license, máy (phiên bản/online), điện thoại, sao lưu, lệnh', priority: 'P0' }, async (c) => {
    const p = S.adminPage;
    await p.click(`text=${S.org}`);
    await p.waitForURL(/\/admin\/customers\/[0-9a-f-]{36}/, { timeout: 15000 });
    await p.waitForSelector(`text=${S.key.licenseKey}`, { timeout: 15000 });
    const body = await p.innerText('body');
    c.check(body.includes(S.host), 'không thấy tên máy');
    c.check(body.includes('2.1.0'), 'không thấy phiên bản app');
    S.customerUrl = p.url();
  });

  T({ id: 'WEB-05', title: 'Gửi lệnh "Sao lưu ngay" từ giao diện → backend ghi nhận', expected: 'Lịch sử lệnh có BACKUP_NOW' }, async (c) => {
    const p = S.adminPage;
    const tab = p.locator('[role=tab]', { hasText: /Lệnh/ });
    c.check(await tab.count(), 'không có tab "Lệnh từ xa"');
    await tab.first().click();
    const radio = p.locator('label.ant-radio-button-wrapper', { hasText: /Sao lưu ngay/ });
    c.check(await radio.count(), 'không có lựa chọn "Sao lưu ngay"');
    await radio.first().click();
    const btn = p.locator('button', { hasText: /Gửi lệnh/ });
    c.check(await btn.count(), 'không có nút "Gửi lệnh"');
    await btn.first().click();
    const ok = p.locator('.ant-modal-confirm-btns button.ant-btn-primary, .ant-popconfirm-buttons button.ant-btn-primary, .ant-modal-footer button.ant-btn-primary');
    if (await ok.count()) await ok.first().click().catch(() => {});
    await sleep(1500);
    const id = S.customerUrl.split('/').pop();
    const hist = await be.get(`/customers/${id}/commands`, { token: S.A.admin });
    c.check(hist.body?.some((x) => x.type === 'BACKUP_NOW'), 'backend chưa có lệnh BACKUP_NOW');
  });

  T({ id: 'WEB-06', title: 'Các trang quản trị chính mở không lỗi', expected: 'License keys, Thiết bị, Đơn đăng ký hiển thị không lỗi JS' }, async (c) => {
    const p = S.adminPage;
    for (const path of ['/admin/license-keys', '/admin/device-activations', '/admin/registrations']) {
      await p.goto(W + path);
      await sleep(1500);
      c.check(!/\/admin\/?$/.test(new URL(p.url()).pathname), `bị đẩy về đăng nhập ở ${path}`);
    }
    c.eq(S.errors.length, 0, 'lỗi JS: ' + S.errors.join(' | '));
  });

  // ── Cổng khách hàng ──
  T({ id: 'POR-W-01', area: '85-portal', title: 'Bấm "Cổng khách hàng" trên desktop → trình duyệt tự đăng nhập', priority: 'P0',
    steps: ['Desktop xin link (POST /client/v1/portal-link)', 'Mở link trong trình duyệt'], expected: 'Vào /portal, thấy đơn vị, máy, điện thoại; token không còn trên thanh địa chỉ' }, async (c) => {
    const link = await be.post('/client/v1/portal-link', undefined, { token: S.dev });
    S.link = link.body.url.replace(/^https?:\/\/[^/]+/, W);
    const p = await newPage();
    await p.goto(S.link);
    await p.waitForURL(/\/portal/, { timeout: 15000 });
    await p.waitForSelector(`text=${S.org}`, { timeout: 15000 });
    const body = await p.innerText('body');
    c.check(body.includes(S.host), 'không thấy máy');
    c.check(body.includes(`GĐ Web`), 'không thấy điện thoại giám định');
    c.check(!p.url().includes('token='), 'token còn trên URL');
    S.portalPage = p;
  });

  T({ id: 'POR-W-02', area: '85-portal', title: 'Mở lại link đã dùng → về trang đăng nhập kèm thông báo', kind: 'error', priority: 'P0' }, async (c) => {
    const p = await newPage();
    await p.goto(S.link);
    await sleep(3000);
    c.check(!p.url().includes('/portal'), 'vẫn vào được cổng bằng link cũ');
    await p.context().close();
  });

  T({ id: 'POR-W-03', area: '85-portal', title: 'Trang Sao lưu & Tài khoản của cổng hiển thị', expected: 'Danh sách bản sao lưu; form thông tin + đổi mật khẩu' }, async (c) => {
    const p = S.portalPage;
    await p.goto(`${W}/portal/backups`);
    await p.waitForSelector('text=/MB|KB/', { timeout: 15000 });
    await p.goto(`${W}/portal/account`);
    await p.waitForSelector('text=/mật khẩu/i', { timeout: 15000 });
  });

  T({ id: 'POR-W-04', area: '90-security', title: 'Tài khoản khách không vào được trang quản trị (bị đưa về /portal)', kind: 'error', priority: 'P0' }, async (c) => {
    const p = S.portalPage;
    await p.goto(`${W}/admin/customers`);
    await sleep(2000);
    c.check(p.url().includes('/portal'), 'USER vào được trang quản trị: ' + p.url());
  });

  T({ id: 'POR-W-05', area: '85-portal', title: 'Khách đăng nhập bằng form → vào /portal', expected: 'Đăng nhập tài khoản USER chuyển tới cổng' }, async (c) => {
    // đặt mật khẩu trong phiên SSO mới rồi đăng nhập bằng form
    const link = await be.post('/client/v1/portal-link', undefined, { token: S.dev });
    const sso = await be.post('/auth/portal-sso', { token: new URL(link.body.url).searchParams.get('token') });
    await be.post('/portal/account/password', { newPassword: 'KhachWeb@123' }, { token: sso.body.access_token });
    const p = await newPage();
    await uiLogin(p, sso.body.user.username, 'KhachWeb@123');
    await p.waitForURL(/\/portal/, { timeout: 15000 });
    await p.context().close();
  });

  T({ id: 'POR-W-06', area: '90-security', title: 'ADMIN mở /portal → về trang quản trị', kind: 'error' }, async (c) => {
    const p = S.adminPage;
    await p.goto(`${W}/portal`);
    await sleep(2000);
    c.check(p.url().includes('/admin/'), 'ADMIN vào cổng khách hàng: ' + p.url());
  });

  T({ id: 'WEB-99', title: 'Không có lỗi JavaScript trong suốt phiên', priority: 'P1' }, async (c) => {
    c.eq(S.errors.length, 0, 'lỗi JS: ' + S.errors.slice(0, 3).join(' | '));
    await browser.close();
  });
});
