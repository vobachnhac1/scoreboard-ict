// Backend bản quyền: kích hoạt, heartbeat, lệnh từ xa, sao lưu MinIO, khách hàng, cổng khách hàng, phân quyền.
// Chạy trực tiếp với backend local (tools/e2e/stack.sh up). Mỗi lần chạy tạo admin/khách/key mới (không đụng dữ liệu cũ).
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { defineSuite } from '../lib/harness.mjs';
import { be, createAdminWithPool, createKey, activateDevice, encryptLikeApp, login, runTag } from '../lib/be.mjs';

const MB = 1048576;

async function upload(devToken, sizeMB, { kind = 'MANUAL', corruptSize = false } = {}) {
  const gz = zlib.gzipSync(crypto.randomBytes(Math.max(1, Math.floor(sizeMB * MB))), { level: 1 });
  const sha = crypto.createHash('sha256').update(gz).digest('hex');
  const c = await be.post('/client/v1/backups', { sizeBytes: gz.length, sha256: sha, kind, meta: { label: `e2e ${sizeMB}MB` } }, { token: devToken });
  if (c.status !== 201) return { create: c };
  const body = corruptSize ? gz.subarray(0, gz.length - 10) : gz;
  const put = await fetch(c.body.uploadUrl, { method: 'PUT', headers: c.body.uploadHeaders, body });
  const done = await be.post(`/client/v1/backups/${c.body.id}/complete`, undefined, { token: devToken });
  return { create: c, put: put.status, done, sha, id: c.body.id };
}

export default defineSuite({ id: 'backend', area: '10-license', title: 'Backend bản quyền · khách hàng · sao lưu · cổng' }, async (t) => {
  const S = t.state;
  const tag = runTag();
  const A = await createAdminWithPool(`a${tag}`);
  const B = await createAdminWithPool(`b${tag}`);
  S.A = A; S.B = B; S.tag = tag;

  // ═════════════ 10 · Kích hoạt ═════════════
  const L = (m) => ({ area: '10-license', ...m });

  t.test(L({ id: 'LIC-B-01', title: 'Tạo key có email → tự tạo khách hàng + tài khoản cổng', priority: 'P0',
    steps: ['ADMIN tạo license key có userEmail, tên đơn vị', 'Xem danh sách Khách hàng'], expected: 'Có khách hàng theo tên đơn vị, có tài khoản cổng (owner)' }), async (c) => {
    S.key = await createKey(A.admin, { maxComputers: 2, maxPhones: 4, durationDays: 30, userFullName: 'Nguyễn Văn A', userOrganization: `CLB BTA E2E ${tag}`, userEmail: `kh-${tag}@test.local` });
    const list = await be.get(`/customers?search=${encodeURIComponent('E2E ' + tag)}`, { token: A.admin });
    const cust = list.body?.items?.find((x) => x.email === `kh-${tag}@test.local`);
    c.check(cust, 'Không thấy khách hàng tự tạo');
    c.check(cust.owner?.username, 'Khách hàng chưa có tài khoản cổng');
    S.cust = cust;
  });

  t.test(L({ id: 'LIC-B-02', title: 'Kích hoạt với body mã hoá (app desktop/mobile đã cài)', priority: 'P0',
    steps: ['App gửi POST /device-activations/activate body {iv,data} + header x-encrypted: true'], expected: '201, isActive=true' }), async (c) => {
    S.devId = `PC-${tag}`;
    const r = await activateDevice(S.key.licenseKey, S.devId, { encrypted: true, info: { hostname: 'MAY-CHAM-E2E' } });
    c.eq(r.status, 201, 'HTTP');
    c.check(r.body?.isActive, 'isActive phải true');
    S.act = r.body;
    S.dev = r.body.deviceToken;
  });

  t.test(L({ id: 'LIC-B-03', title: 'Phản hồi kích hoạt đủ trường cho app (token, khách, preset, default_values)', priority: 'P0',
    expected: 'deviceToken, customer.id, config_presets (object), features.default_values (object), heartbeatIntervalSec, offlineGraceDays' }), async (c) => {
    const a = S.act;
    c.check(a?.deviceToken, 'thiếu deviceToken');
    c.eq(a.customer?.id, S.cust.id, 'customer.id');
    c.check(a.config_presets && typeof a.config_presets === 'object', 'config_presets');
    c.check(a.features?.default_values && typeof a.features.default_values === 'object', 'features.default_values');
    c.check(a.heartbeatIntervalSec > 0 && a.offlineGraceDays > 0, 'heartbeatIntervalSec/offlineGraceDays');
  });

  t.test(L({ id: 'LIC-B-04', title: 'Kích hoạt lại cùng máy + cùng key không tốn thêm chỗ', expected: '201; token cũ vẫn dùng được' }), async (c) => {
    const r = await activateDevice(S.key.licenseKey, S.devId);
    c.eq(r.status, 201, 'HTTP');
    const hb = await be.post('/client/v1/heartbeat', {}, { token: S.dev });
    c.eq(hb.status, 200, 'token cũ sau khi refresh');
  });

  t.test(L({ id: 'LIC-B-05', title: '/device-activations/validate cho mobile bản cũ', expected: '200, isActive=true' }), async (c) => {
    const r = await be.post('/device-activations/validate', encryptLikeApp({ licenseKey: S.key.licenseKey, deviceId: S.devId }), { headers: { 'x-encrypted': 'true' } });
    c.eq(r.status, 200, 'HTTP');
    c.eq(r.body?.isActive, true, 'isActive');
  });

  t.test(L({ id: 'LIC-B-06', title: 'Key không tồn tại → 404', kind: 'error', expected: '404 License key not found' }), async (c) => {
    const r = await activateDevice('LIC-KHONG-TON-TAI', `PCX-${tag}`);
    c.eq(r.status, 404, 'HTTP');
  });

  t.test(L({ id: 'LIC-B-07', title: 'Body mã hoá hỏng → 400 rõ ràng', kind: 'error', expected: '400 "Không giải mã được dữ liệu…"' }), async (c) => {
    const r = await be.post('/device-activations/activate', { iv: '00'.repeat(16), data: 'abcd', algo: 'aes-256-cbc' }, { headers: { 'x-encrypted': 'true' } });
    c.eq(r.status, 400, 'HTTP');
    c.check(/giải mã/i.test(r.body?.message || ''), 'thông báo: ' + r.body?.message);
  });

  t.test(L({ id: 'LIC-B-08', title: 'Thiếu/sai trường bắt buộc → 400', kind: 'error', expected: '400 validation' }), async (c) => {
    const r = await be.post('/device-activations/activate', { licenseKey: S.key.licenseKey, deviceId: 'x', deviceType: 'TABLET' });
    c.eq(r.status, 400, 'HTTP');
  });

  t.test(L({ id: 'LIC-B-09', title: 'Vượt số máy tính tối đa → 400', kind: 'error', priority: 'P0',
    steps: ['Key maxComputers=1', 'Kích hoạt máy 1 rồi máy 2'], expected: 'Máy 2 nhận 400 "Maximum computers limit reached"' }), async (c) => {
    const k = await createKey(A.admin, { maxComputers: 1, maxPhones: 0 });
    c.eq((await activateDevice(k.licenseKey, `PC1-${tag}`)).status, 201, 'máy 1');
    const r2 = await activateDevice(k.licenseKey, `PC2-${tag}`);
    c.eq(r2.status, 400, 'máy 2');
    c.check(/maximum/i.test(r2.body?.message || ''), r2.body?.message);
  });

  t.test(L({ id: 'LIC-B-10', title: 'Chuyển máy sang key khác → giải phóng chỗ ở key cũ', expected: 'Máy khác kích hoạt được key cũ sau khi chuyển' }), async (c) => {
    const k1 = await createKey(A.admin, { maxComputers: 1 });
    const k2 = await createKey(A.admin, { maxComputers: 1 });
    c.eq((await activateDevice(k1.licenseKey, `MV-${tag}`)).status, 201, 'kích hoạt k1');
    c.eq((await activateDevice(k2.licenseKey, `MV-${tag}`)).status, 201, 'chuyển sang k2');
    c.eq((await activateDevice(k1.licenseKey, `MV2-${tag}`)).status, 201, 'máy khác dùng k1');
  });

  t.test(L({ id: 'LIC-B-11', title: 'Thiết bị bị admin gỡ & cấm → 403; duyệt lại → kích hoạt được', kind: 'error',
    expected: 'Kích hoạt lại 403 cho tới khi admin "duyệt lại"' }), async (c) => {
    const k = await createKey(A.admin, { maxComputers: 1 });
    const r = await activateDevice(k.licenseKey, `BAN-${tag}`);
    const devs = await be.get(`/device-activations?deviceIdentifier=BAN-${tag}`, { token: A.admin });
    const id = (devs.body?.items || devs.body?.data || [])[0]?.id;
    c.check(id && r.status === 201, 'không tìm thấy thiết bị vừa kích hoạt');
    c.eq((await be.del(`/device-activations/${id}`, { token: A.admin })).status, 200, 'admin gỡ');
    c.eq((await activateDevice(k.licenseKey, `BAN-${tag}`)).status, 403, 'kích hoạt khi bị cấm');
    c.check((await be.post(`/device-activations/${id}/approve`, undefined, { token: A.admin })).status < 300, 'duyệt lại');
    c.eq((await activateDevice(k.licenseKey, `BAN-${tag}`)).status, 201, 'kích hoạt sau duyệt');
  });

  t.test(L({ id: 'LIC-B-12', title: 'Key bị thu hồi → không kích hoạt được, máy đang dùng mất token', kind: 'error', priority: 'P0',
    expected: 'Kích hoạt: 400 revoked; heartbeat máy cũ: 401' }), async (c) => {
    const k = await createKey(A.admin, { maxComputers: 1 });
    const a = await activateDevice(k.licenseKey, `RV-${tag}`);
    const rv = await be.del(`/license-keys/${k.id}/revoke`, { token: A.admin });
    c.check(rv.status < 300, 'thu hồi: ' + rv.status);
    const r = await activateDevice(k.licenseKey, `RV-${tag}`);
    c.eq(r.status, 400, 'kích hoạt key đã thu hồi');
    const hb = await be.post('/client/v1/heartbeat', {}, { token: a.body.deviceToken });
    c.check(hb.status === 401 || hb.body?.license?.isActive === false, `heartbeat sau thu hồi: ${hb.status}`);
  });

  t.test(L({ id: 'LIC-B-13', title: '/validate thiết bị chưa kích hoạt → 404', kind: 'error' }), async (c) => {
    const r = await be.post('/device-activations/validate', { licenseKey: S.key.licenseKey, deviceId: 'CHUA-KICH-HOAT' });
    c.eq(r.status, 404, 'HTTP');
  });

  // ═════════════ Heartbeat ═════════════
  t.test(L({ id: 'HB-01', title: 'Heartbeat trả license, hạn mức sao lưu, lệnh, chu kỳ', priority: 'P0', expected: '200; license.isActive; backup.quotaBytes = 300 MB' }), async (c) => {
    const r = await be.post('/client/v1/heartbeat', {
      appVersion: '2.1.0', platform: 'win32', osVersion: '10.0', hostname: 'MAY-CHAM-E2E',
      phones: [{ deviceId: 'P1', name: 'GĐ 1', model: 'SM-A515F', platform: 'android', appVersion: '1.4.0', connected: true }, { deviceId: 'P2', name: 'GĐ 2', connected: false }],
    }, { token: S.dev });
    c.eq(r.status, 200, 'HTTP');
    c.check(r.body?.license?.isActive, 'license.isActive');
    c.eq(r.body?.backup?.quotaBytes, 300 * MB, 'quota');
    c.check(Array.isArray(r.body?.commands), 'commands');
  });

  t.test(L({ id: 'HB-02', title: 'Admin thấy phiên bản app, trạng thái online, điện thoại giám định', area: '80-admin', expected: 'appVersion 2.1.0, online, 2 điện thoại' }), async (c) => {
    const d = await be.get(`/customers/${S.cust.id}`, { token: A.admin });
    const lic = d.body?.licenses?.find((l) => l.licenseKey === S.key.licenseKey);
    const dev = lic?.devices?.find((x) => x.deviceId === S.devId);
    c.eq(dev?.appVersion, '2.1.0', 'appVersion');
    c.check(dev?.online, 'online');
    c.eq(lic?.phones?.length, 2, 'số điện thoại');
  });

  t.test(L({ id: 'HB-03', title: 'Token rác / thiếu token → 401', kind: 'error', area: '90-security' }), async (c) => {
    c.eq((await be.post('/client/v1/heartbeat', {}, { token: 'abc.def.ghi' })).status, 401, 'token rác');
    c.eq((await be.post('/client/v1/heartbeat', {})).status, 401, 'không token');
  });

  t.test(L({ id: 'HB-04', title: 'Payload heartbeat sai kiểu → 400', kind: 'error', expected: 'phones không phải mảng → 400' }), async (c) => {
    c.eq((await be.post('/client/v1/heartbeat', { phones: 'abc' }, { token: S.dev })).status, 400, 'HTTP');
  });

  // ═════════════ 80 · Quản trị khách hàng & lệnh từ xa ═════════════
  const AD = (m) => ({ area: '80-admin', ...m });

  t.test(AD({ id: 'ADM-01', title: 'Tạo khách hàng + tài khoản cổng (mật khẩu tạm hiện 1 lần)', priority: 'P0' }), async (c) => {
    const r = await be.post('/customers', { name: `Liên đoàn E2E ${tag}`, email: `ld-${tag}@test.local`, phone: '0900000000', createAccount: true }, { token: A.admin });
    c.eq(r.status, 201, 'HTTP');
    c.check(r.body?.invite?.tempPassword, 'thiếu mật khẩu tạm');
    S.cust2 = r.body;
    const tok = await login(r.body.invite.username, r.body.invite.tempPassword); // tự đổi mật khẩu lần đầu
    c.check(tok, 'đăng nhập bằng mật khẩu tạm');
  });

  t.test(AD({ id: 'ADM-02', title: 'Danh sách + tìm kiếm khách hàng', expected: 'Tìm theo tên trả đúng khách' }), async (c) => {
    const r = await be.get(`/customers?search=${encodeURIComponent('Liên đoàn E2E ' + tag)}`, { token: A.admin });
    c.eq(r.body?.items?.length, 1, 'số kết quả');
  });

  t.test(AD({ id: 'ADM-03', title: 'Sửa thông tin khách hàng', expected: 'PATCH lưu tên/địa chỉ mới' }), async (c) => {
    const r = await be.patch(`/customers/${S.cust2.id}`, { address: '1 Lê Lợi', organization: 'LĐ E2E' }, { token: A.admin });
    c.eq(r.status, 200, 'HTTP');
    c.eq(r.body?.address, '1 Lê Lợi', 'address');
  });

  t.test(AD({ id: 'ADM-04', title: 'Đặt lại tài khoản cổng → mật khẩu tạm mới đăng nhập được', expected: 'invite trả tempPassword mới' }), async (c) => {
    const r = await be.post(`/customers/${S.cust2.id}/invite`, undefined, { token: A.admin });
    c.check(r.body?.tempPassword, 'tempPassword');
    c.check(await login(r.body.username, r.body.tempPassword), 'đăng nhập');
  });

  t.test(AD({ id: 'ADM-05', title: 'Gắn key vào khách có sẵn (customerId)', expected: 'Key mới hiện trong chi tiết khách' }), async (c) => {
    const k = await createKey(A.admin, { customerId: S.cust2.id });
    const d = await be.get(`/customers/${S.cust2.id}`, { token: A.admin });
    c.check(d.body?.licenses?.some((l) => l.licenseKey === k.licenseKey), 'không thấy key trong khách');
    S.key2 = k;
  });

  t.test(AD({ id: 'ADM-06', title: 'Lệnh MESSAGE + BACKUP_NOW → máy nhận qua heartbeat, ack → DONE', priority: 'P0' }), async (c) => {
    c.eq((await be.post(`/customers/${S.cust.id}/commands`, { type: 'MESSAGE', payload: { title: 'Nhắc', body: 'Cập nhật bản mới' } }, { token: A.admin })).status, 201, 'gửi MESSAGE');
    c.eq((await be.post(`/customers/${S.cust.id}/commands`, { type: 'BACKUP_NOW' }, { token: A.admin })).status, 201, 'gửi BACKUP_NOW');
    const hb = await be.post('/client/v1/heartbeat', {}, { token: S.dev });
    const types = (hb.body?.commands || []).map((x) => x.type).sort().join(',');
    c.eq(types, 'BACKUP_NOW,MESSAGE', 'lệnh nhận được');
    for (const cmd of hb.body.commands) await be.post(`/client/v1/commands/${cmd.id}/ack`, { status: 'DONE' }, { token: S.dev });
    const hist = await be.get(`/customers/${S.cust.id}/commands`, { token: A.admin });
    c.check(hist.body.slice(0, 2).every((x) => x.status === 'DONE'), 'lịch sử chưa DONE');
    const again = await be.post('/client/v1/heartbeat', {}, { token: S.dev });
    c.eq(again.body.commands.length, 0, 'không giao lại lệnh đã ack');
  });

  t.test(AD({ id: 'ADM-07', title: 'Lệnh REFRESH_LICENSE + ack FAILED được ghi nhận', expected: 'Lịch sử ghi FAILED kèm lý do' }), async (c) => {
    await be.post(`/customers/${S.cust.id}/commands`, { type: 'REFRESH_LICENSE' }, { token: A.admin });
    const hb = await be.post('/client/v1/heartbeat', {}, { token: S.dev });
    const cmd = hb.body.commands[0];
    await be.post(`/client/v1/commands/${cmd.id}/ack`, { status: 'FAILED', result: { error: 'mất mạng' } }, { token: S.dev });
    const hist = await be.get(`/customers/${S.cust.id}/commands`, { token: A.admin });
    c.eq(hist.body.find((x) => x.id === cmd.id)?.status, 'FAILED', 'trạng thái');
  });

  t.test(AD({ id: 'ADM-08', title: 'MESSAGE nội dung rỗng → 400', kind: 'error' }), async (c) => {
    c.eq((await be.post(`/customers/${S.cust.id}/commands`, { type: 'MESSAGE', payload: { title: 'x', body: '  ' } }, { token: A.admin })).status, 400, 'HTTP');
  });

  t.test(AD({ id: 'ADM-09', title: 'Gửi lệnh cho khách chưa có máy → 400', kind: 'error' }), async (c) => {
    c.eq((await be.post(`/customers/${S.cust2.id}/commands`, { type: 'BACKUP_NOW' }, { token: A.admin })).status, 400, 'HTTP');
  });

  t.test(AD({ id: 'ADM-10', title: 'Lệnh cho máy không thuộc khách → 404', kind: 'error' }), async (c) => {
    const otherDevice = (await be.get(`/customers/${S.cust.id}`, { token: A.admin })).body.licenses
      .flatMap((l) => l.devices).find((d) => d.deviceId === S.devId);
    const r = await be.post(`/customers/${S.cust2.id}/commands`, { type: 'BACKUP_NOW', deviceActivationId: otherDevice.id }, { token: A.admin });
    c.eq(r.status, 404, 'HTTP');
  });

  t.test(AD({ id: 'ADM-11', title: 'Loại lệnh không hỗ trợ → 400', kind: 'error' }), async (c) => {
    c.eq((await be.post(`/customers/${S.cust.id}/commands`, { type: 'FORMAT_DISK' }, { token: A.admin })).status, 400, 'HTTP');
  });

  t.test(AD({ id: 'ADM-12', title: 'Tạo khách thiếu tên / email sai → 400', kind: 'error' }), async (c) => {
    c.eq((await be.post('/customers', { email: 'a@b.c' }, { token: A.admin })).status, 400, 'thiếu tên');
    c.eq((await be.post('/customers', { name: 'X', email: 'khong-phai-email' }, { token: A.admin })).status, 400, 'email sai');
  });

  t.test(AD({ id: 'ADM-13', title: 'Đơn đăng ký online → khách hàng + tài khoản cổng', priority: 'P1',
    steps: ['Khách gửi form đăng ký (public)', 'ADMIN bấm "Tạo khách hàng" trên đơn'], expected: 'Đơn được đánh dấu đã xử lý; trả tài khoản + mật khẩu tạm' }), async (c) => {
    await be.post('/registrations', { fullName: 'Trần B', phone: '0900000001', email: `reg-${tag}@test.local`, unit: `Đơn vị đăng ký ${tag}` });
    const regs = await be.get('/registrations', { token: A.admin });
    const list = Array.isArray(regs.body) ? regs.body : regs.body?.items || regs.body?.data || [];
    const reg = list.find((x) => x.email === `reg-${tag}@test.local`);
    c.check(reg, 'không thấy đơn đăng ký');
    const conv = await be.post(`/registrations/${reg.id}/convert`, undefined, { token: A.admin });
    c.eq(conv.status, 201, 'HTTP');
    c.check(conv.body?.invite?.tempPassword, 'mật khẩu tạm');
    S.regInvite = conv.body.invite;
  });

  // ═════════════ 60 · Sao lưu (phía backend/MinIO) ═════════════
  const BK = (m) => ({ area: '60-backup', ...m });

  t.test(BK({ id: 'BK-B-01', title: 'Sao lưu 1 MB: xin URL → PUT MinIO → complete = READY', priority: 'P0' }), async (c) => {
    const u = await upload(S.dev, 1);
    c.eq(u.create.status, 201, 'xin URL');
    c.eq(u.put, 200, 'PUT MinIO');
    c.eq(u.done.body?.status, 'READY', 'complete');
    S.bk1 = u;
  });

  t.test(BK({ id: 'BK-B-02', title: 'Tải về qua URL ký sẵn, sha256 khớp', priority: 'P0' }), async (c) => {
    const dl = await be.get(`/client/v1/backups/${S.bk1.id}/download`, { token: S.dev });
    const buf = Buffer.from(await (await fetch(dl.body.url)).arrayBuffer());
    c.eq(crypto.createHash('sha256').update(buf).digest('hex'), S.bk1.sha, 'sha256');
  });

  t.test(BK({ id: 'BK-B-03', title: 'Complete khi chưa tải file → 400', kind: 'error' }), async (c) => {
    const f = await be.post('/client/v1/backups', { sizeBytes: 1000, sha256: 'a'.repeat(64) }, { token: S.dev });
    c.eq((await be.post(`/client/v1/backups/${f.body.id}/complete`, undefined, { token: S.dev })).status, 400, 'HTTP');
  });

  t.test(BK({ id: 'BK-B-04', title: 'File tải lên thiếu byte → complete 400, bản bị huỷ', kind: 'error' }), async (c) => {
    const u = await upload(S.dev, 0.2, { corruptSize: true });
    c.eq(u.done.status, 400, 'complete');
    const list = await be.get('/client/v1/backups', { token: S.dev });
    c.check(!list.body.items.some((x) => x.id === u.id), 'bản lỗi vẫn hiện trong danh sách');
  });

  t.test(BK({ id: 'BK-B-05', title: 'sha256 / sizeBytes không hợp lệ → 400', kind: 'error' }), async (c) => {
    c.eq((await be.post('/client/v1/backups', { sizeBytes: 100, sha256: 'xyz' }, { token: S.dev })).status, 400, 'sha256 sai');
    c.eq((await be.post('/client/v1/backups', { sizeBytes: 0, sha256: 'a'.repeat(64) }, { token: S.dev })).status, 400, 'size 0');
  });

  t.test(BK({ id: 'BK-B-06', title: 'Vượt hạn mức → tự xoá bản cũ nhất KHÔNG ghim', priority: 'P0',
    steps: ['SUPERADMIN hạ hạn mức khách còn 3.5 MB', 'Ghim 1 bản', 'Sao lưu thêm nhiều bản 1 MB'], expected: 'Bản cũ nhất không ghim bị xoá, bản ghim còn, dung lượng ≤ hạn mức' }), async (c) => {
    c.eq((await be.patch(`/customers/${S.cust.id}`, { storageQuotaBytes: Math.floor(3.5 * MB) }, { token: A.sa })).status, 200, 'SA hạ quota');
    const pinned = await upload(S.dev, 1);
    await be.patch(`/backups/${pinned.id}`, { pinned: true }, { token: A.admin });
    await upload(S.dev, 1);
    const last = await upload(S.dev, 1);
    const list = await be.get('/client/v1/backups', { token: S.dev });
    c.check(last.create.body.pruned?.includes(S.bk1.id), 'bản cũ nhất chưa bị xoá');
    c.check(list.body.items.some((x) => x.id === pinned.id), 'bản ghim bị xoá');
    c.check(list.body.quota.usedBytes <= list.body.quota.quotaBytes, 'vượt hạn mức');
    S.pinned = pinned.id;
  });

  t.test(BK({ id: 'BK-B-07', title: 'Một bản lớn hơn hạn mức → 413 với thông báo dễ hiểu', kind: 'error' }), async (c) => {
    const r = await be.post('/client/v1/backups', { sizeBytes: 5 * MB, sha256: 'b'.repeat(64) }, { token: S.dev });
    c.eq(r.status, 413, 'HTTP');
    c.check(/vượt hạn mức/.test(r.body?.message || ''), r.body?.message);
  });

  t.test(BK({ id: 'BK-B-08', title: 'Mọi bản đều ghim và thiếu chỗ → 413 hướng dẫn bỏ ghim', kind: 'error' }), async (c) => {
    const list = await be.get('/client/v1/backups', { token: S.dev });
    for (const b of list.body.items) await be.patch(`/backups/${b.id}`, { pinned: true }, { token: A.admin });
    const r = await be.post('/client/v1/backups', { sizeBytes: Math.floor(1.5 * MB), sha256: 'c'.repeat(64) }, { token: S.dev });
    c.eq(r.status, 413, 'HTTP');
    c.check(/ghim/.test(r.body?.message || ''), r.body?.message);
    for (const b of list.body.items) await be.patch(`/backups/${b.id}`, { pinned: false }, { token: A.admin });
    await be.patch(`/customers/${S.cust.id}`, { storageQuotaBytes: 300 * MB }, { token: A.sa });
  });

  t.test(BK({ id: 'BK-B-09', title: 'Admin xoá bản sao lưu → dung lượng giảm', area: '80-admin' }), async (c) => {
    const before = (await be.get(`/customers/${S.cust.id}/backups`, { token: A.admin })).body;
    const victim = before.items[0];
    c.eq((await be.del(`/backups/${victim.id}`, { token: A.admin })).status, 200, 'xoá');
    const after = (await be.get(`/customers/${S.cust.id}/backups`, { token: A.admin })).body;
    c.eq(after.quota.usedBytes, before.quota.usedBytes - victim.sizeBytes, 'dung lượng');
  });

  t.test(BK({ id: 'BK-B-10', title: 'Máy mới của cùng khách thấy và tải được bản sao lưu cũ', priority: 'P0',
    steps: ['Kích hoạt máy thứ 2 bằng cùng key', 'Liệt kê bản sao lưu'], expected: 'Máy 2 thấy toàn bộ bản của khách, tải được' }), async (c) => {
    const a2 = await activateDevice(S.key.licenseKey, `PC-NEW-${tag}`);
    const list = await be.get('/client/v1/backups', { token: a2.body.deviceToken });
    c.check(list.body.items.length > 0, 'máy mới không thấy bản sao lưu');
    const dl = await be.get(`/client/v1/backups/${list.body.items[0].id}/download`, { token: a2.body.deviceToken });
    c.eq(dl.status, 200, 'tải');
    S.dev2 = a2.body.deviceToken;
  });

  // ═════════════ 85 · Cổng khách hàng ═════════════
  const P = (m) => ({ area: '85-portal', ...m });

  t.test(P({ id: 'POR-01', title: 'Link một lần từ desktop → đăng nhập cổng (role USER)', priority: 'P0',
    steps: ['Desktop gọi POST /client/v1/portal-link', 'Mở URL /auto-login?token=…'], expected: 'Phiên USER, vào được /portal' }), async (c) => {
    const link = await be.post('/client/v1/portal-link', undefined, { token: S.dev });
    c.eq(link.status, 200, 'portal-link');
    S.ssoToken = new URL(link.body.url).searchParams.get('token');
    const sso = await be.post('/auth/portal-sso', { token: S.ssoToken });
    c.eq(sso.status, 200, 'portal-sso');
    c.eq(sso.body?.user?.role, 'USER', 'role');
    S.pt = sso.body.access_token;
  });

  t.test(P({ id: 'POR-02', title: 'Dùng lại link đăng nhập → 401', kind: 'error', priority: 'P0' }), async (c) => {
    c.eq((await be.post('/auth/portal-sso', { token: S.ssoToken })).status, 401, 'HTTP');
  });

  t.test(P({ id: 'POR-03', title: 'Token SSO sai / không dùng được làm access token', kind: 'error', area: '90-security' }), async (c) => {
    c.eq((await be.post('/auth/portal-sso', { token: 'abc' })).status, 401, 'token sai');
    c.eq((await be.get('/portal/overview', { token: S.ssoToken })).status, 401, 'SSO token làm access token');
  });

  t.test(P({ id: 'POR-04', title: 'Tổng quan: khách, license, thiết bị, điện thoại, sao lưu', priority: 'P0' }), async (c) => {
    const o = (await be.get('/portal/overview', { token: S.pt })).body;
    c.eq(o?.customer?.id, S.cust.id, 'customer');
    const lic = o.licenses.find((l) => l.licenseKey === S.key.licenseKey);
    c.check(lic?.devices?.length >= 1 && lic.phones.length === 2, 'thiết bị/điện thoại');
    c.check(o.recentBackups.length > 0 && o.quota.quotaBytes === 300 * MB, 'sao lưu/hạn mức');
    c.eq(o.canSetPasswordWithoutCurrent, true, 'cho đặt mật khẩu trong phiên SSO');
    S.account = o.account.username;
  });

  t.test(P({ id: 'POR-05', title: 'Phiên SSO đặt mật khẩu mới không cần mật khẩu cũ → đăng nhập thường được' }), async (c) => {
    c.eq((await be.post('/portal/account/password', { newPassword: 'Khach@12345' }, { token: S.pt })).status, 200, 'đặt mật khẩu');
    S.kt = await login(S.account, 'Khach@12345');
    c.check(S.kt, 'đăng nhập');
  });

  t.test(P({ id: 'POR-06', title: 'Phiên đăng nhập thường không nhập mật khẩu cũ → 403; sai mật khẩu cũ → 400; mật khẩu mới < 8 ký tự → 400', kind: 'error' }), async (c) => {
    c.eq((await be.post('/portal/account/password', { newPassword: 'Khac@12345678' }, { token: S.kt })).status, 403, 'thiếu mật khẩu cũ');
    c.eq((await be.post('/portal/account/password', { currentPassword: 'sai', newPassword: 'Khac@12345678' }, { token: S.kt })).status, 400, 'sai mật khẩu cũ');
    c.eq((await be.post('/portal/account/password', { currentPassword: 'Khach@12345', newPassword: 'ngan' }, { token: S.kt })).status, 400, 'mật khẩu ngắn');
  });

  t.test(P({ id: 'POR-07', title: 'Khách tải / ghim bản sao lưu của mình' }), async (c) => {
    const list = await be.get('/portal/backups', { token: S.kt });
    const id = list.body.items[0].id;
    c.eq((await be.get(`/portal/backups/${id}/download-url`, { token: S.kt })).status, 200, 'download-url');
    c.eq((await be.patch(`/portal/backups/${id}`, { pinned: true }, { token: S.kt })).body?.pinned, true, 'ghim');
  });

  // Figma Q3 "Gửi thông báo tới máy": khách được gửi thông báo tới máy của mình (tiêu đề ≤ 200, nội dung ≤ 2000, không trống)
  t.test(P({ id: 'POR-08', title: 'Khách yêu cầu "Sao lưu ngay" và gửi thông báo tới máy; nội dung trống / loại lệnh lạ bị từ chối', kind: 'happy' }), async (c) => {
    c.eq((await be.post('/portal/commands', { type: 'BACKUP_NOW' }, { token: S.kt })).status, 201, 'BACKUP_NOW');
    c.eq((await be.post('/portal/commands', { type: 'MESSAGE', payload: { title: 'Thông báo', body: 'Kiểm tra máy trước giờ thi đấu' } }, { token: S.kt })).status, 201, 'MESSAGE');
    c.eq((await be.post('/portal/commands', { type: 'MESSAGE', payload: { body: '   ' } }, { token: S.kt })).status, 400, 'MESSAGE trống');
    c.eq((await be.post('/portal/commands', { type: 'DELETE_DATA' }, { token: S.kt })).status, 400, 'loại lệnh lạ');
  });

  t.test(P({ id: 'POR-09', title: 'Sửa thông tin đơn vị từ cổng' }), async (c) => {
    const r = await be.patch('/portal/customer', { phone: '0911222333' }, { token: S.kt });
    c.eq(r.body?.phone, '0911222333', 'phone');
    c.check(!('ssoNonce' in (r.body || {})), 'lộ ssoNonce');
  });

  t.test(P({ id: 'POR-10', title: 'Khách gỡ máy → token máy đó 401; kích hoạt lại → token mới dùng được, token cũ vẫn 401', priority: 'P0' }), async (c) => {
    const o = (await be.get('/portal/overview', { token: S.kt })).body;
    const dev = o.licenses.find((l) => l.licenseKey === S.key.licenseKey).devices.find((d) => d.deviceId === S.devId);
    c.eq((await be.post(`/portal/devices/${dev.id}/deactivate`, undefined, { token: S.kt })).status, 200, 'gỡ máy');
    c.eq((await be.post('/client/v1/heartbeat', {}, { token: S.dev })).status, 401, 'token máy đã gỡ');
    const re = await activateDevice(S.key.licenseKey, S.devId);
    c.eq((await be.post('/client/v1/heartbeat', {}, { token: S.dev })).status, 401, 'token cũ sau kích hoạt lại');
    c.eq((await be.post('/client/v1/heartbeat', {}, { token: re.body.deviceToken })).status, 200, 'token mới');
    S.dev = re.body.deviceToken;
  });

  t.test(P({ id: 'POR-11', title: 'Tài khoản chưa liên kết → tổng quan rỗng → liên kết bằng key chưa có chủ', steps: ['Đăng ký tài khoản USER mới', 'Mở cổng', 'Nhập license key'], expected: 'customer=null → sau liên kết thấy license' }), async (c) => {
    const email = `selfreg-${tag}@test.local`;
    await be.post('/auth/register', { email, password: 'Self@12345' });
    const tok = await login(email, 'Self@12345');
    const o1 = (await be.get('/portal/overview', { token: tok })).body;
    c.eq(o1?.customer, null, 'customer ban đầu');
    // key thuộc khách chưa có tài khoản (không có email) → được phép nhận
    const k = await createKey(A.admin, { maxComputers: 1 });
    c.eq((await be.post('/portal/link-license', { licenseKey: k.licenseKey }, { token: tok })).status, 200, 'liên kết');
    const o2 = (await be.get('/portal/overview', { token: tok })).body;
    c.check(o2.licenses.some((l) => l.licenseKey === k.licenseKey), 'không thấy key sau liên kết');
    S.selfTok = tok;
  });

  t.test(P({ id: 'POR-12', title: 'Liên kết key đã có chủ → 403; key không tồn tại → 404', kind: 'error', area: '90-security' }), async (c) => {
    c.eq((await be.post('/portal/link-license', { licenseKey: S.key.licenseKey }, { token: S.selfTok })).status, 403, 'key đã có chủ');
    c.eq((await be.post('/portal/link-license', { licenseKey: 'LIC-KHONG-CO' }, { token: S.selfTok })).status, 404, 'key không có');
  });

  // ═════════════ 90 · Phân quyền ═════════════
  const X = (m) => ({ area: '90-security', kind: 'error', priority: 'P0', ...m });

  t.test(X({ id: 'SEC-01', title: 'ADMIN B không xem / không thấy khách của ADMIN A' }), async (c) => {
    c.eq((await be.get(`/customers/${S.cust.id}`, { token: B.admin })).status, 403, 'chi tiết');
    const list = await be.get('/customers', { token: B.admin });
    c.check(!list.body.items.some((x) => x.id === S.cust.id), 'thấy trong danh sách');
  });

  t.test(X({ id: 'SEC-02', title: 'ADMIN B không tải / xoá / gửi lệnh cho khách của ADMIN A' }), async (c) => {
    const id = (await be.get(`/customers/${S.cust.id}/backups`, { token: A.admin })).body.items[0].id;
    c.eq((await be.get(`/backups/${id}/download-url`, { token: B.admin })).status, 403, 'tải');
    c.eq((await be.del(`/backups/${id}`, { token: B.admin })).status, 403, 'xoá');
    c.eq((await be.post(`/customers/${S.cust.id}/commands`, { type: 'BACKUP_NOW' }, { token: B.admin })).status, 403, 'lệnh');
  });

  t.test(X({ id: 'SEC-03', title: 'Máy của khách khác không thấy / không tải được bản sao lưu' }), async (c) => {
    const kB = await createKey(B.admin, { userEmail: `khb-${tag}@test.local` });
    const aB = await activateDevice(kB.licenseKey, `PCB-${tag}`);
    const id = (await be.get(`/customers/${S.cust.id}/backups`, { token: A.admin })).body.items[0].id;
    c.eq((await be.get(`/client/v1/backups/${id}/download`, { token: aB.body.deviceToken })).status, 404, 'tải');
    c.eq((await be.get('/client/v1/backups', { token: aB.body.deviceToken })).body.items.length, 0, 'thấy bản của khách khác');
    S.devB = aB.body.deviceToken;
  });

  t.test(X({ id: 'SEC-04', title: 'ADMIN B không gắn key của mình vào khách của ADMIN A' }), async (c) => {
    const kB = await createKey(B.admin, {});
    c.eq((await be.patch(`/license-keys/${kB.id}`, { customerId: S.cust.id }, { token: B.admin })).status, 403, 'HTTP');
  });

  t.test(X({ id: 'SEC-05', title: 'ADMIN không tự nâng hạn mức sao lưu (chỉ SUPERADMIN)' }), async (c) => {
    c.eq((await be.patch(`/customers/${S.cust.id}`, { storageQuotaBytes: 999999999 }, { token: A.admin })).status, 403, 'HTTP');
  });

  t.test(X({ id: 'SEC-06', title: 'Tài khoản khách (USER) không gọi được API quản trị' }), async (c) => {
    c.eq((await be.get('/customers', { token: S.kt })).status, 403, '/customers');
    c.eq((await be.get('/license-keys', { token: S.kt })).status, 403, '/license-keys');
  });

  t.test(X({ id: 'SEC-07', title: 'Khách không tải được bản sao lưu của khách khác qua cổng' }), async (c) => {
    const u = await upload(S.devB, 0.1);
    c.eq((await be.get(`/portal/backups/${u.id}/download-url`, { token: S.kt })).status, 404, 'HTTP');
  });

  t.test(X({ id: 'SEC-08', title: 'Không có token → 401 với API quản trị / cổng' }), async (c) => {
    c.eq((await be.get('/customers')).status, 401, '/customers');
    c.eq((await be.get('/portal/overview')).status, 401, '/portal/overview');
  });

  t.test(X({ id: 'SEC-09', title: 'Device token không dùng được cho API quản trị; JWT admin không dùng được cho API thiết bị' }), async (c) => {
    c.eq((await be.get('/customers', { token: S.dev })).status, 401, 'device → admin');
    c.eq((await be.post('/client/v1/heartbeat', {}, { token: A.admin })).status, 401, 'admin → device');
  });

  t.test(X({ id: 'SEC-10', title: 'Không lộ hash mật khẩu trong phản hồi khách hàng/tài khoản' }), async (c) => {
    const bodies = [
      await be.get(`/customers/${S.cust.id}`, { token: A.admin }),
      await be.get('/customers', { token: A.admin }),
      await be.get('/portal/overview', { token: S.kt }),
    ];
    for (const r of bodies) c.check(!/"password"\s*:\s*"\$2/.test(JSON.stringify(r.body)), 'lộ hash bcrypt');
  });

  t.test(X({ id: 'SEC-11', title: 'Tài khoản khác không chiếm được key đã có chủ qua đơn đăng ký' }), async (c) => {
    const tok = await login(S.regInvite.username, S.regInvite.tempPassword);
    c.eq((await be.post('/portal/link-license', { licenseKey: S.key.licenseKey }, { token: tok })).status, 403, 'HTTP');
  });
});
