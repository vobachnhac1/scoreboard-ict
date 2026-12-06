// Trang chủ + cổng khách hàng ở ứng dụng web riêng (repo 2026-digisports-web), trình duyệt headless + backend local.
// Cần: tools/e2e/stack.sh up (Vite web ở cổng WEB_PORT trỏ vào backend local).
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { defineSuite } from '../lib/harness.mjs';
import { env } from '../lib/env.mjs';
import { be, createAdminWithPool, createKey, activateDevice, runTag } from '../lib/be.mjs';
import { launchBrowser } from '../lib/browser.mjs';
import { sleep } from '../lib/http.mjs';

const W = env.WEB_URL;
const LOGIN = '/khach-hang/dang-nhap';
const CUSTOMER_PASS = 'KhachWeb@123';

async function uploadBackup(devToken) {
  const gz = zlib.gzipSync(crypto.randomBytes(150_000));
  const sha = crypto.createHash('sha256').update(gz).digest('hex');
  const c = await be.post('/client/v1/backups', { sizeBytes: gz.length, sha256: sha, kind: 'MANUAL' }, { token: devToken });
  await fetch(c.body.uploadUrl, { method: 'PUT', headers: c.body.uploadHeaders, body: gz });
  await be.post(`/client/v1/backups/${c.body.id}/complete`, undefined, { token: devToken });
}

export default defineSuite({ id: 'web-customer', area: '85-portal', title: 'Trang chủ & cổng khách hàng (web riêng)' }, async (t) => {
  const S = t.state;
  const webUp = await fetch(W).then((r) => r.ok).catch(() => false);
  const browser = webUp ? await launchBrowser() : null;
  const why = !webUp ? `Web khách hàng chưa chạy ở ${W} – chạy tools/e2e/stack.sh up` : !browser ? 'Không tìm thấy Chrome/Chromium (đặt CHROME_PATH) hoặc chưa cài: cd tools/e2e && npm i' : null;

  if (!why) {
    const tag = runTag();
    S.A = await createAdminWithPool(`wc${tag}`);
    S.org = `CLB BTA Web KH ${tag}`;
    S.key = await createKey(S.A.admin, { maxComputers: 1, maxPhones: 3, userOrganization: S.org, userEmail: `webkh-${tag}@test.local` });
    const a = await activateDevice(S.key.licenseKey, `WEBKH-PC-${tag}`, { info: { hostname: `MAY-KH-${tag}` } });
    S.dev = a.body.deviceToken;
    S.host = `MAY-KH-${tag}`;
    await be.post('/client/v1/heartbeat', { appVersion: '2.1.0', hostname: S.host, phones: [{ deviceId: 'KP1', name: `GĐ KH ${tag}`, platform: 'android', connected: true }] }, { token: S.dev });
    await uploadBackup(S.dev);
    S.errors = [];
  }

  const newPage = async (opts = {}) => {
    const ctx = await browser.newContext({ viewport: opts.mobile ? { width: 390, height: 844 } : { width: 1366, height: 900 } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => S.errors.push(e.message));
    return p;
  };
  const portalLink = async () => {
    const link = await be.post('/client/v1/portal-link', undefined, { token: S.dev });
    if (link.status !== 200 && link.status !== 201) throw new Error('portal-link HTTP ' + link.status);
    return link.body.url;
  };
  const uiLogin = async (p, user, pass) => {
    await p.goto(W + LOGIN);
    await p.fill('#username', user);
    await p.fill('#password', pass);
    await p.click('button[type=submit]');
  };
  const path = (p) => new URL(p.url()).pathname;
  const T = (meta, fn) => (why ? t.skip(meta, why) : t.test(meta, fn));

  T({ id: 'WCU-01', area: '85-portal', title: 'Trang chủ công khai mở được, nút đăng nhập dẫn tới trang đăng nhập khách', priority: 'P1',
    steps: ['Mở /', 'Bấm nút đăng nhập ở đầu trang'], expected: 'Trang chủ hiển thị không lỗi; chuyển tới /khach-hang/dang-nhap' }, async (c) => {
    const p = await newPage();
    await p.goto(W + '/');
    await p.waitForLoadState('networkidle');
    c.check((await p.innerText('body')).length > 200, 'trang chủ trống');
    const btn = p.locator('header button').filter({ hasText: /đăng nhập|login/i }).first();
    await btn.click();
    await p.waitForURL((u) => u.pathname === LOGIN, { timeout: 15000 });
    await p.context().close();
  });

  T({ id: 'WCU-02', area: '90-security', title: 'Chưa đăng nhập mở /khach-hang → về trang đăng nhập khách', kind: 'error', priority: 'P0',
    steps: ['Mở /khach-hang, /khach-hang/sao-luu khi chưa đăng nhập'], expected: 'Bị đưa về /khach-hang/dang-nhap' }, async (c) => {
    const p = await newPage();
    for (const u of ['/khach-hang', '/khach-hang/sao-luu']) {
      await p.goto(W + u);
      await p.waitForURL((x) => x.pathname === LOGIN, { timeout: 15000 });
    }
    await p.context().close();
  });

  T({ id: 'WCU-03', area: '85-portal', title: 'Bấm "Cổng khách hàng" trên desktop → trình duyệt tự đăng nhập web khách hàng', priority: 'P0',
    steps: ['Desktop xin link (POST /client/v1/portal-link) – PORTAL_URL trỏ web khách hàng', 'Mở link'],
    expected: 'Vào /khach-hang, thấy đơn vị, máy, điện thoại; token không còn trên thanh địa chỉ' }, async (c) => {
    const url = await portalLink();
    c.check(url.startsWith(W + '/auto-login?token='), 'link không trỏ tới web khách hàng: ' + url.replace(/token=.*/, 'token=…'));
    S.link = url;
    const p = await newPage();
    await p.goto(url);
    await p.waitForURL((u) => u.pathname === '/khach-hang', { timeout: 15000 });
    await p.waitForSelector(`text=${S.org}`, { timeout: 15000 });
    const body = await p.innerText('body');
    c.check(body.includes(S.host), 'không thấy máy');
    c.check(body.includes('GĐ KH'), 'không thấy điện thoại giám định');
    c.check(!p.url().includes('token='), 'token còn trên URL');
    S.page = p;
  });

  T({ id: 'WCU-04', area: '85-portal', title: 'Mở lại link đăng nhập tự động đã dùng → trang đăng nhập kèm thông báo', kind: 'error', priority: 'P0',
    expected: 'Không vào được cổng; trang đăng nhập hiện thông báo link hết hạn / đã dùng' }, async (c) => {
    const p = await newPage();
    await p.goto(S.link);
    await p.waitForURL((u) => u.pathname === LOGIN, { timeout: 15000 });
    await p.waitForSelector('text=/hết hạn|đã được sử dụng/i', { timeout: 10000 });
    await p.context().close();
  });

  T({ id: 'WCU-05', area: '85-portal', title: 'Trang Sao lưu & Tài khoản của cổng hiển thị (đường dẫn tiếng Việt)', priority: 'P1',
    steps: ['Bấm menu Sao lưu → /khach-hang/sao-luu', 'Bấm menu Tài khoản → /khach-hang/tai-khoan'], expected: 'Danh sách bản sao lưu (MB/KB); form đổi mật khẩu' }, async (c) => {
    const p = S.page;
    await p.click('text=Sao lưu >> visible=true');
    await p.waitForURL((u) => u.pathname === '/khach-hang/sao-luu', { timeout: 15000 });
    await p.waitForSelector('text=/MB|KB/', { timeout: 15000 });
    await p.goto(W + '/khach-hang/tai-khoan');
    await p.waitForSelector('text=/mật khẩu/i', { timeout: 15000 });
  });

  T({ id: 'WCU-06', area: '85-portal', title: 'Đường dẫn cũ /portal/*, /login chuyển đúng sang trang mới', priority: 'P1',
    steps: ['(Đã đăng nhập) mở /portal/backups, /portal/account', 'Mở /login'], expected: '/khach-hang/sao-luu, /khach-hang/tai-khoan; /login → /khach-hang (đã đăng nhập)' }, async (c) => {
    const p = S.page;
    await p.goto(W + '/portal/backups');
    await p.waitForURL((u) => u.pathname === '/khach-hang/sao-luu', { timeout: 10000 });
    await p.goto(W + '/portal/account');
    await p.waitForURL((u) => u.pathname === '/khach-hang/tai-khoan', { timeout: 10000 });
    await p.goto(W + '/login');
    await p.waitForURL((u) => u.pathname === '/khach-hang', { timeout: 10000 });
  });

  T({ id: 'WCU-07', area: '90-security', title: 'Phiên khách lưu bằng khoá riêng, không đè phiên trang quản trị cùng tên miền', priority: 'P1',
    steps: ['Đọc localStorage sau khi đăng nhập'], expected: "Có dgs_web_token; không có khoá 'token'/'user' của trang quản trị" }, async (c) => {
    const ls = await S.page.evaluate(() => ({ web: !!localStorage.getItem('dgs_web_token'), token: localStorage.getItem('token'), user: localStorage.getItem('user') }));
    c.check(ls.web, 'không có dgs_web_token');
    c.check(ls.token === null && ls.user === null, "ghi vào khoá 'token'/'user' của trang quản trị");
  });

  T({ id: 'WCU-08', area: '85-portal', title: 'Đăng xuất → về trang đăng nhập; mở lại /khach-hang bị chặn', priority: 'P1' }, async (c) => {
    const p = S.page;
    await p.goto(W + '/khach-hang');
    await p.waitForSelector(`text=${S.org}`, { timeout: 15000 });
    // Máy tính: nút đăng xuất ở cuối thanh bên (Figma P3 "Thoát"); điện thoại: menu tài khoản trên đầu trang
    const side = p.locator('aside button[aria-label="Đăng xuất"]:visible');
    if (await side.count()) await side.first().click();
    else {
      await p.locator('header .ant-avatar:visible').first().click();
      await p.locator('.ant-dropdown:visible .ant-dropdown-menu-item', { hasText: 'Đăng xuất' }).click();
    }
    await p.waitForURL((u) => u.pathname === LOGIN, { timeout: 10000 });
    await p.goto(W + '/khach-hang');
    await p.waitForURL((u) => u.pathname === LOGIN, { timeout: 10000 });
    await p.context().close();
  });

  T({ id: 'WCU-09', area: '85-portal', title: 'Khách đăng nhập bằng form → vào /khach-hang', priority: 'P0',
    steps: ['Khách đặt mật khẩu (trong phiên đăng nhập tự động)', 'Mở /khach-hang/dang-nhap, nhập tên đăng nhập + mật khẩu'], expected: 'Vào /khach-hang, thấy đơn vị' }, async (c) => {
    const sso = await be.post('/auth/portal-sso', { token: new URL(await portalLink()).searchParams.get('token') });
    c.check(sso.body?.access_token, 'không lấy được phiên SSO: ' + JSON.stringify(sso.body).slice(0, 120));
    await be.post('/portal/account/password', { newPassword: CUSTOMER_PASS }, { token: sso.body.access_token });
    S.username = sso.body.user.username;
    const p = await newPage();
    await uiLogin(p, S.username, CUSTOMER_PASS);
    await p.waitForURL((u) => u.pathname === '/khach-hang', { timeout: 15000 });
    await p.waitForSelector(`text=${S.org}`, { timeout: 15000 });
    await p.context().close();
  });

  T({ id: 'WCU-10', area: '85-portal', title: 'Sai mật khẩu ở trang đăng nhập khách → báo lỗi, không vào được', kind: 'error', priority: 'P1' }, async (c) => {
    const p = await newPage();
    await uiLogin(p, S.username, 'SaiMatKhau!9');
    await p.waitForSelector('.ant-alert-error', { timeout: 10000 });
    c.eq(path(p), LOGIN, 'đường dẫn');
    await p.context().close();
  });

  T({ id: 'WCU-11', area: '90-security', title: 'Tài khoản quản trị đăng nhập ở trang khách → bị từ chối, không lưu phiên', kind: 'error', priority: 'P0',
    steps: ['Nhập email + mật khẩu tài khoản ADMIN ở /khach-hang/dang-nhap'], expected: 'Thông báo "tài khoản quản trị" + nút sang trang quản trị; không có dgs_web_token; vẫn ở trang đăng nhập' }, async (c) => {
    const p = await newPage();
    await uiLogin(p, S.A.email, 'Admin@12345');
    await p.waitForSelector('text=/tài khoản quản trị/i', { timeout: 10000 });
    c.eq(path(p), LOGIN, 'đường dẫn');
    c.eq(await p.evaluate(() => localStorage.getItem('dgs_web_token')), null, 'đã lưu phiên quản trị ở web khách hàng');
    c.check(await p.locator('a', { hasText: 'Trang quản trị' }).count() > 0, 'thiếu nút sang trang quản trị');
    await p.context().close();
  });

  T({ id: 'WCU-12', area: '85-portal', title: 'Cổng khách hàng dùng được trên điện thoại (390px), không cuộn ngang', priority: 'P2' }, async (c) => {
    const p = await newPage({ mobile: true });
    await uiLogin(p, S.username, CUSTOMER_PASS);
    await p.waitForURL((u) => u.pathname === '/khach-hang', { timeout: 15000 });
    await p.waitForSelector(`text=${S.org}`, { timeout: 15000 });
    const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    c.check(over <= 2, `trang rộng hơn màn hình ${over}px`);
    await p.context().close();
  });

  T({ id: 'WCU-99', area: '85-portal', title: 'Không có lỗi JavaScript trong suốt phiên (web khách hàng)', priority: 'P1' }, async (c) => {
    c.eq(S.errors.length, 0, 'lỗi JS: ' + S.errors.slice(0, 3).join(' | '));
    await browser.close();
  });
});
