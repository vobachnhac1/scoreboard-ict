// Bản quyền trên app desktop: kích hoạt, trạng thái, đồng bộ tính năng, heartbeat, lệnh từ xa,
// thu hồi/gỡ máy, offline grace, cổng khách hàng. Backend thật (lib/be.mjs), desktop chạy độc lập.
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { defineSuite } from '../lib/harness.mjs';
import { env, DESKTOP_REPO } from '../lib/env.mjs';
import { be, createAdminWithPool, createKey, activateDevice, runTag } from '../lib/be.mjs';
import {
  startMachine, restartMachine, deadApiBase, sessionSet, beSql, findCustomer, customerDetail, findActivation,
  activate, heartbeat, waitCommands, createTournament, listTournaments, waitFor,
} from '../lib/cloud-helpers.mjs';

const APP_VERSION = JSON.parse(fs.readFileSync(path.join(DESKTOP_REPO, 'package.json'), 'utf8')).version;
const DAY = 86400000;
const configValue = async (d, childKey) => {
  const r = await d.api.get('/sync/records/config_values?limit=2000');
  return (r.body?.data?.records || []).find((x) => x.key === 'system' && x.child_key === childKey)?.value;
};
const status = async (d) => (await d.api.get('/license/status')).body?.data || {};
const cloud = async (d) => (await d.api.get('/cloud/status')).body?.data || {};
const checkActive = async (d, deviceId = 'PH-LIC-' + Date.now()) =>
  (await d.api.post('/config/client/check-active', { device_id: deviceId, uuid_desktop: 'x', device_name: 'GĐ thử' })).body?.data || {};

export default defineSuite({ id: 'desktop-license', area: '10-license', title: 'Bản quyền trên app desktop' }, async (t) => {
  const S = t.state;
  const tag = runTag();
  const A = await createAdminWithPool('lic' + tag, { computers: 20, phones: 60 });
  S.A = A;
  S.email = `e2e-lic-${tag}@test.local`;
  S.key = await createKey(A.admin, { maxComputers: 2, maxPhones: 3, durationDays: 30, userEmail: S.email, userFullName: `KH bản quyền ${tag}` });
  const pf = await be.patch(`/license-keys/${S.key.id}/features`, { hidden_configs: ['e2e_field_a'], module_overrides: { '/bang-diem/quyen': false } }, { token: A.sa });
  if (pf.status >= 300) throw new Error('SA cập nhật features lỗi ' + pf.status + ' ' + JSON.stringify(pf.body).slice(0, 120));
  S.m1 = await startMachine({ name: 'lic-m1', port: 6820 });

  t.test({
    id: 'LIC-D-01', title: 'Máy mới chưa kích hoạt: trạng thái yêu cầu kích hoạt, API đám mây báo cần kích hoạt',
    kind: 'happy', priority: 'P0',
    steps: ['Mở app trên máy mới (DB trống)', 'GET /api/license/status', 'GET /api/cloud/status', 'POST /api/cloud/portal-link và GET /api/cloud/backups'],
    expected: 'requireActivation=true, valid=false; cloud status license=null, connected=false; các API đám mây trả 409 code NO_TOKEN kèm thông báo cần kích hoạt',
  }, async (c) => {
    const st = await status(S.m1);
    c.eq(st.valid, false, 'valid');
    c.eq(st.requireActivation, true, 'requireActivation');
    const cs = await cloud(S.m1);
    c.eq(cs.license, null, 'cloud.license');
    c.eq(cs.connected, false, 'cloud.connected');
    const pl = await S.m1.api.post('/cloud/portal-link', {});
    c.eq(pl.status, 409, 'portal-link khi chưa kích hoạt');
    c.eq(pl.body?.code, 'NO_TOKEN', 'mã lỗi');
    c.check(/kích hoạt/i.test(pl.body?.message || ''), 'Thông báo phải nhắc kích hoạt: ' + pl.body?.message);
    const bl = await S.m1.api.get('/cloud/backups');
    c.eq(bl.status, 409, 'danh sách sao lưu khi chưa kích hoạt');
  });

  t.test({
    id: 'LIC-D-02', title: 'Kích hoạt bằng key không tồn tại → báo lỗi rõ, máy vẫn chưa kích hoạt',
    kind: 'error', priority: 'P0',
    steps: ['POST /api/license/activate { license_key: "LIC-KHONG-TON-TAI" }', 'GET /api/license/status'],
    expected: 'HTTP 404, success=false, thông báo tiếng Việt có mã lỗi; trạng thái vẫn requireActivation',
  }, async (c) => {
    const r = await activate(S.m1, 'LIC-KHONG-TON-TAI-' + tag);
    c.eq(r.status, 404, 'HTTP');
    c.eq(r.body?.success, false, 'success');
    c.check(/Mã lỗi/.test(r.body?.error || ''), 'Thông báo phải có mã lỗi: ' + r.body?.error);
    c.eq((await status(S.m1)).requireActivation, true, 'vẫn cần kích hoạt');
    const empty = await activate(S.m1, '');
    c.eq(empty.status, 400, 'key rỗng → 400');
  });

  t.test({
    id: 'LIC-D-03', title: 'Kích hoạt bằng key đã bị thu hồi → từ chối',
    kind: 'error', priority: 'P0',
    steps: ['Admin tạo key rồi thu hồi (DELETE /license-keys/:id/revoke)', 'Desktop kích hoạt bằng key đó'],
    expected: 'HTTP 400, thông báo license đã bị thu hồi; máy vẫn chưa kích hoạt',
  }, async (c) => {
    const k = await createKey(A.admin, { userEmail: S.email });
    const rv = await be.del(`/license-keys/${k.id}/revoke`, { token: A.admin });
    c.check(rv.status < 300, 'Thu hồi key lỗi ' + rv.status);
    S.revokedKey = k.licenseKey;
    const r = await activate(S.m1, k.licenseKey);
    c.eq(r.status, 400, 'HTTP');
    c.check(/revoked|thu hồi/i.test(r.body?.error || ''), 'Thông báo: ' + r.body?.error);
    c.eq((await status(S.m1)).valid, false, 'valid');
  });

  t.test({
    id: 'LIC-D-04', title: 'Kích hoạt bằng key đã hết hạn → từ chối',
    kind: 'error', priority: 'P0',
    steps: ['Tạo key, chỉnh expires_at về quá khứ trên DB backend', 'Desktop kích hoạt bằng key đó'],
    expected: 'HTTP 400, thông báo license đã hết hạn; máy vẫn chưa kích hoạt',
  }, async (c) => {
    const k = await createKey(A.admin, { userEmail: S.email });
    beSql(`UPDATE license_keys SET status='ACTIVE', activated_at = now() - interval '40 days', expires_at = now() - interval '2 days' WHERE id='${k.id}'`);
    const r = await activate(S.m1, k.licenseKey);
    c.eq(r.status, 400, 'HTTP');
    c.check(/expired|hết hạn/i.test(r.body?.error || ''), 'Thông báo: ' + r.body?.error);
    c.eq((await status(S.m1)).valid, false, 'valid');
  });

  t.test({
    id: 'LIC-D-05', title: 'Key đã dùng hết số máy tính (maxComputers) → máy mới bị từ chối',
    kind: 'error', priority: 'P1',
    steps: ['Tạo key maxComputers=1', 'Máy khác kích hoạt trước (API backend)', 'Desktop này kích hoạt cùng key'],
    expected: 'HTTP 400 "Maximum computers limit reached (1)"; máy vẫn chưa kích hoạt',
  }, async (c) => {
    const k = await createKey(A.admin, { userEmail: S.email, maxComputers: 1 });
    const o = await activateDevice(k.licenseKey, `E2E-OTHER-${tag}`);
    c.check(o.status < 300, 'Máy khác kích hoạt lỗi ' + o.status);
    const r = await activate(S.m1, k.licenseKey);
    c.eq(r.status, 400, 'HTTP');
    c.check(/maximum computers|tối đa/i.test(r.body?.error || ''), 'Thông báo: ' + r.body?.error);
    c.eq((await status(S.m1)).valid, false, 'valid');
  });

  t.test({
    id: 'LIC-D-06', title: 'Kích hoạt key hợp lệ → license hợp lệ, có deviceToken, thông tin khách hàng, hạn mức',
    kind: 'happy', priority: 'P0',
    steps: ['POST /api/license/activate với key hợp lệ (maxComputers=2, maxPhones=3, 30 ngày)', 'GET /api/license/status', 'GET /api/cloud/status'],
    expected: 'activate 200 valid=true ~30 ngày; status valid=true online=true; cloud: connected=true, customer có id/tên, maxPhones=3, offline.graceDays=30, quota 300MB',
  }, async (c) => {
    const r = await activate(S.m1, S.key.licenseKey);
    c.eq(r.status, 200, 'HTTP activate ' + JSON.stringify(r.body).slice(0, 150));
    c.eq(r.body?.data?.valid, true, 'valid');
    c.check(r.body.data.daysRemaining >= 29 && r.body.data.daysRemaining <= 31, 'daysRemaining=' + r.body.data.daysRemaining);
    const st = await status(S.m1);
    c.eq(st.valid, true, 'status.valid');
    c.eq(st.online, true, 'status.online');
    const cs = await cloud(S.m1);
    c.eq(cs.connected, true, 'cloud.connected');
    c.eq(cs.license?.valid, true, 'cloud.license.valid');
    c.check(cs.customer?.id, 'Thiếu customer');
    c.eq(cs.maxPhones, 3, 'maxPhones');
    c.eq(cs.offline?.graceDays, 30, 'graceDays');
    c.eq(cs.quota?.quotaBytes, 314572800, 'quotaBytes');
    c.check(!String(cs.license?.licenseKey).includes(S.key.licenseKey), 'Key phải được che bớt trên /cloud/status');
    const cust = await findCustomer(A.admin, S.email);
    c.eq(cs.customer.id, cust?.id, 'Khách hàng trên desktop khớp backend');
    S.customerId = cust.id;
  });

  t.test({
    id: 'LIC-D-07', title: 'Tính năng của license được đồng bộ vào cấu hình hệ thống khi kích hoạt',
    kind: 'happy', priority: 'P1',
    steps: ['SA đặt features key: hidden_configs=[e2e_field_a], module_overrides quyền=false', 'Kích hoạt (LIC-D-06)', 'Đọc config_values key=system'],
    expected: 'hiddenFields = ["e2e_field_a"], ap_dung_quyen = "0"',
  }, async (c) => {
    c.eq(await configValue(S.m1, 'hiddenFields'), JSON.stringify(['e2e_field_a']), 'hiddenFields');
    c.eq(await configValue(S.m1, 'ap_dung_quyen'), '0', 'ap_dung_quyen');
  });

  t.test({
    id: 'LIC-D-08', title: 'SA đổi tính năng license → heartbeat cập nhật cấu hình trên desktop',
    kind: 'happy', priority: 'P1',
    steps: ['SA PATCH /license-keys/:id/features (hidden_configs=[e2e_field_b], quyền=true)', 'Desktop POST /api/cloud/heartbeat', 'Đọc config_values'],
    expected: 'hiddenFields = ["e2e_field_b"], ap_dung_quyen = "1" ngay sau heartbeat (không cần kích hoạt lại)',
  }, async (c) => {
    const pf = await be.patch(`/license-keys/${S.key.id}/features`, { hidden_configs: ['e2e_field_b'], module_overrides: { '/bang-diem/quyen': true } }, { token: A.sa });
    c.check(pf.status < 300, 'PATCH features ' + pf.status);
    const hb = await heartbeat(S.m1);
    c.eq(hb.body?.data?.result?.ok, true, 'heartbeat ok: ' + JSON.stringify(hb.body?.data?.result));
    c.eq(await configValue(S.m1, 'hiddenFields'), JSON.stringify(['e2e_field_b']), 'hiddenFields');
    c.eq(await configValue(S.m1, 'ap_dung_quyen'), '1', 'ap_dung_quyen');
  });

  t.test({
    id: 'LIC-D-09', title: 'Heartbeat báo phiên bản app, hệ điều hành, tên máy lên backend',
    kind: 'happy', priority: 'P1',
    steps: ['Desktop POST /api/cloud/heartbeat', 'Admin GET /customers/:id; đọc device_info trên backend'],
    expected: `appVersion = ${APP_VERSION}, platform = ${process.platform}, hostname = tên máy, last_heartbeat_at vừa cập nhật, máy "online"`,
  }, async (c) => {
    await heartbeat(S.m1);
    const det = await customerDetail(A.admin, S.customerId);
    const act = findActivation(det, S.m1.deviceId);
    c.check(act, 'Không thấy máy trong chi tiết khách hàng');
    c.eq(act.appVersion, APP_VERSION, 'appVersion');
    c.eq(act.platform, process.platform, 'platform');
    c.eq(act.online, true, 'online');
    const [hostname, lastHb, osv] = beSql(`SELECT device_info->>'hostname', device_info->>'last_heartbeat_at', device_info->>'os_version' FROM device_activations WHERE device_id='${S.m1.deviceId}'`).split('\t');
    c.eq(hostname, os.hostname(), 'hostname');
    c.eq(osv, os.release(), 'os_version');
    c.check(Date.now() - Date.parse(lastHb) < 120000, 'last_heartbeat_at cũ: ' + lastHb);
    S.activationId = act.id;
  });

  t.test({
    id: 'LIC-D-10', title: 'Lệnh MESSAGE từ quản trị → desktop nhận, lưu thông báo, xác nhận DONE',
    kind: 'happy', priority: 'P0',
    steps: ['Admin POST /customers/:id/commands {type: MESSAGE, payload {title, body}, deviceActivationId: máy này}', 'Desktop heartbeat', 'GET /api/cloud/messages?unread=1', 'Admin xem /customers/:id/commands'],
    expected: 'Thông báo xuất hiện trong danh sách chưa đọc (đúng tiêu đề/nội dung); lệnh trên backend chuyển DONE; đánh dấu đã đọc thì biến khỏi danh sách chưa đọc',
  }, async (c) => {
    const title = `Thông báo E2E ${tag}`;
    const r = await be.post(`/customers/${S.customerId}/commands`, { type: 'MESSAGE', payload: { title, body: 'Giải đấu sắp bắt đầu' }, deviceActivationId: S.activationId }, { token: A.admin });
    c.eq(r.body?.created, 1, 'created');
    await heartbeat(S.m1);
    const cmds = await waitCommands(A.admin, S.customerId, (l) => l.some((x) => x.type === 'MESSAGE' && x.payload?.title === title && x.status === 'DONE'), { label: 'MESSAGE → DONE' });
    c.check(cmds, 'MESSAGE chưa DONE');
    const m = (await S.m1.api.get('/cloud/messages?unread=1')).body?.data || [];
    const msg = m.find((x) => x.title === title);
    c.check(msg, 'Không thấy thông báo trên desktop');
    c.eq(msg.body, 'Giải đấu sắp bắt đầu', 'body');
    const cs = await cloud(S.m1);
    c.check((cs.messages || []).some((x) => x.id === msg.id), '/cloud/status phải kèm thông báo chưa đọc');
    const rd = await S.m1.api.post(`/cloud/messages/${msg.id}/read`, {});
    c.eq(rd.body?.data?.updated, true, 'đánh dấu đã đọc');
    const m2 = (await S.m1.api.get('/cloud/messages?unread=1')).body?.data || [];
    c.check(!m2.some((x) => x.id === msg.id), 'Thông báo vẫn trong danh sách chưa đọc');
  });

  t.test({
    id: 'LIC-D-11', title: 'Lệnh REFRESH_LICENSE → desktop kiểm tra lại license, xác nhận DONE kèm kết quả',
    kind: 'happy', priority: 'P1',
    steps: ['Admin gửi lệnh REFRESH_LICENSE', 'Desktop heartbeat', 'Admin xem danh sách lệnh'],
    expected: 'Lệnh DONE, result.valid=true, result.expirationDate = hạn của key',
  }, async (c) => {
    await be.post(`/customers/${S.customerId}/commands`, { type: 'REFRESH_LICENSE', deviceActivationId: S.activationId }, { token: A.admin });
    await heartbeat(S.m1);
    const list = await waitCommands(A.admin, S.customerId, (l) => l.some((x) => x.type === 'REFRESH_LICENSE' && ['DONE', 'FAILED'].includes(x.status)), { label: 'REFRESH_LICENSE' });
    const cmd = list.find((x) => x.type === 'REFRESH_LICENSE');
    c.eq(cmd.status, 'DONE', 'status (result=' + JSON.stringify(cmd.result) + ')');
    c.eq(cmd.result?.valid, true, 'result.valid');
  });

  t.test({
    id: 'LIC-D-12', title: 'Lệnh BACKUP_NOW → desktop tự sao lưu lên đám mây, xác nhận DONE kèm mã bản sao lưu',
    kind: 'happy', priority: 'P1',
    steps: ['Admin gửi lệnh BACKUP_NOW', 'Desktop heartbeat', 'Admin xem lệnh + GET /customers/:id/backups'],
    expected: 'Lệnh DONE, result.backupId là bản READY có trên backend',
  }, async (c) => {
    await be.post(`/customers/${S.customerId}/commands`, { type: 'BACKUP_NOW', deviceActivationId: S.activationId }, { token: A.admin });
    await heartbeat(S.m1);
    const list = await waitCommands(A.admin, S.customerId, (l) => l.some((x) => x.type === 'BACKUP_NOW' && ['DONE', 'FAILED'].includes(x.status)), { label: 'BACKUP_NOW', timeout: 90000 });
    const cmd = list.find((x) => x.type === 'BACKUP_NOW');
    c.eq(cmd.status, 'DONE', 'status (result=' + JSON.stringify(cmd.result) + ')');
    const bl = await be.get(`/customers/${S.customerId}/backups`, { token: A.admin });
    const b = (bl.body?.items || []).find((x) => x.id === cmd.result?.backupId);
    c.check(b, 'Không thấy bản sao lưu ' + cmd.result?.backupId);
    c.eq(b.status, 'READY', 'status bản sao lưu');
  });

  t.test({
    id: 'LIC-D-13', title: 'Cổng khách hàng: link đăng nhập một lần dùng được với /auth/portal-sso, dùng lại bị từ chối',
    kind: 'happy', priority: 'P0',
    steps: ['Desktop POST /api/cloud/portal-link', 'Lấy token trong URL → POST /auth/portal-sso', 'GET /portal/overview bằng access_token', 'Dùng lại token lần 2'],
    expected: `URL bắt đầu ${env.WEB_URL}/auto-login?token= (web khách hàng; khi không có repo web thì ${env.PORTAL_URL}), expiresIn=300; SSO trả access_token role USER; overview thấy máy này; lần 2 → 401`,
  }, async (c) => {
    const r = await S.m1.api.post('/cloud/portal-link', {});
    c.eq(r.status, 200, 'HTTP portal-link');
    const url = r.body?.data?.url || '';
    c.check([env.WEB_URL, env.PORTAL_URL].some((base) => url.startsWith(`${base}/auto-login?token=`)), 'URL: ' + url.slice(0, 80));
    c.eq(r.body.data.expiresIn, 300, 'expiresIn');
    const token = new URL(url).searchParams.get('token');
    const s = await be.post('/auth/portal-sso', { token });
    c.eq(s.status, 200, 'HTTP portal-sso');
    c.eq(s.body?.user?.role, 'USER', 'role');
    S.portalToken = s.body.access_token;
    const ov = await be.get('/portal/overview', { token: S.portalToken });
    c.eq(ov.body?.customer?.id, S.customerId, 'overview.customer');
    const devs = (ov.body?.licenses || []).flatMap((l) => l.devices || []);
    c.check(devs.some((d) => d.deviceId === S.m1.deviceId), 'Overview không thấy máy desktop');
    const s2 = await be.post('/auth/portal-sso', { token });
    c.eq(s2.status, 401, 'Dùng lại link');
    const bad = await be.post('/auth/portal-sso', { token: token.slice(0, -3) + 'abc' });
    c.eq(bad.status, 401, 'Token giả');
  });

  // ---- Offline grace ----
  t.test({
    id: 'LIC-D-14', title: 'Backend không truy cập được (trong hạn grace) → app vẫn dùng được, báo lỗi kết nối rõ',
    kind: 'error', priority: 'P0',
    steps: ['Khởi động lại desktop với LICENSE_API_BASE trỏ cổng chết', 'GET /api/license/status', 'POST /api/cloud/heartbeat', 'Điện thoại check-active', 'Thử kích hoạt key khi mất mạng'],
    expected: 'status valid=true online=false requireOnline=false, offlineDaysLeft≈29; heartbeat báo "Không kết nối được máy chủ"; check-active active=true; kích hoạt khi mất mạng báo lỗi kết nối và KHÔNG làm mất license đang có',
  }, async (c) => {
    await createTournament(S.m1, { sheet: 'Giải giữ lại ' + tag });
    S.m1 = await restartMachine(S.m1, { licenseApiBase: await deadApiBase() });
    const st = await status(S.m1);
    c.eq(st.valid, true, 'valid (' + st.error + ')');
    c.eq(st.online, false, 'online');
    c.eq(st.requireOnline, false, 'requireOnline');
    c.check(st.offlineDaysLeft >= 28, 'offlineDaysLeft=' + st.offlineDaysLeft);
    const hb = await heartbeat(S.m1);
    c.eq(hb.body?.data?.result?.ok, false, 'heartbeat ok');
    c.check(/kết nối|internet/i.test(hb.body?.data?.result?.error || ''), 'Lỗi heartbeat: ' + hb.body?.data?.result?.error);
    c.eq((await checkActive(S.m1)).active, true, 'check-active');
    const a = await activate(S.m1, S.key.licenseKey);
    c.check(a.status >= 400, 'Kích hoạt khi mất mạng phải lỗi, nhận ' + a.status);
    c.eq((await status(S.m1)).valid, true, 'License vẫn hợp lệ sau lần kích hoạt lỗi');
    S.offlineActivate = a;
  });

  t.test({
    id: 'LIC-D-14b', title: 'Kích hoạt khi không kết nối được máy chủ → thông báo "không kết nối được máy chủ" (không phải lỗi hệ thống 500)',
    kind: 'error', priority: 'P1',
    steps: ['(Backend tắt) POST /api/license/activate với key hợp lệ'],
    expected: 'HTTP 502/503 (hoặc 4xx), error chứa "Không thể kết nối tới máy chủ bản quyền… kiểm tra kết nối internet"',
  }, async (c) => {
    const a = S.offlineActivate;
    c.check(a, 'Thiếu kết quả từ LIC-D-14');
    c.check(/kết nối|internet/i.test(a.body?.error || ''),
      `Nhận HTTP ${a.status} ${JSON.stringify(a.body).slice(0, 160)} – controller gọi res.status('INTERNAL_ERROR') (license.controller.js:80 + license.service.js:369) nên rơi vào lỗi hệ thống 500`);
  });

  t.test({
    id: 'LIC-D-15', title: 'Quá hạn offline grace (30 ngày không xác thực) → bắt buộc xác thực online',
    kind: 'error', priority: 'P0',
    steps: ['(Mất mạng) đặt client_session.lastOnlineAt = 40 ngày trước', 'GET /api/license/status', 'Điện thoại check-active'],
    expected: 'valid=false, requireOnline=true, offlineReason=GRACE_EXPIRED, thông báo "Cần kết nối internet để xác thực bản quyền"; check-active active=false',
  }, async (c) => {
    sessionSet(S.m1, 'lastOnlineAt', new Date(Date.now() - 40 * DAY).toISOString());
    const st = await status(S.m1);
    c.eq(st.valid, false, 'valid');
    c.eq(st.requireOnline, true, 'requireOnline');
    c.eq(st.offlineReason, 'GRACE_EXPIRED', 'offlineReason');
    c.check(/internet/i.test(st.error || ''), 'Thông báo: ' + st.error);
    const ca = await checkActive(S.m1);
    c.eq(ca.active, false, 'check-active.active');
    c.eq((await cloud(S.m1)).license?.valid, false, 'cloud.license.valid');
  });

  t.test({
    id: 'LIC-D-16', title: 'Đồng hồ máy bị chỉnh lùi > 1 ngày khi offline → bắt buộc xác thực online',
    kind: 'error', priority: 'P1',
    steps: ['(Mất mạng) lastOnlineAt = hôm nay, maxSeenTime = 3 ngày sau (giả lập đồng hồ đã lùi)', 'GET /api/license/status'],
    expected: 'valid=false, requireOnline=true, offlineReason=CLOCK_ROLLBACK',
  }, async (c) => {
    sessionSet(S.m1, 'lastOnlineAt', new Date().toISOString());
    sessionSet(S.m1, 'maxSeenTime', new Date(Date.now() + 3 * DAY).toISOString());
    const st = await status(S.m1);
    c.eq(st.valid, false, 'valid');
    c.eq(st.offlineReason, 'CLOCK_ROLLBACK', 'offlineReason');
  });

  t.test({
    id: 'LIC-D-17', title: 'Có mạng trở lại → tự xác thực online, hết khoá, dữ liệu giải còn nguyên',
    kind: 'happy', priority: 'P0',
    steps: ['Khởi động lại desktop trỏ backend thật', 'GET /api/license/status', 'GET /api/cloud/status', 'GET /api/competition-dk'],
    expected: 'valid=true online=true; offline.requireOnline=false; giải tạo trước khi mất mạng vẫn còn',
  }, async (c) => {
    S.m1 = await restartMachine(S.m1, { licenseApiBase: env.BE_URL });
    const st = await status(S.m1);
    c.eq(st.valid, true, 'valid (' + st.error + ')');
    c.eq(st.online, true, 'online');
    const cs = await cloud(S.m1);
    c.eq(cs.offline?.requireOnline, false, 'offline.requireOnline');
    c.check((await listTournaments(S.m1)).some((x) => x.sheet_name === 'Giải giữ lại ' + tag), 'Mất dữ liệu giải');
  });

  // ---- Gỡ máy / thu hồi ----
  t.test({
    id: 'LIC-D-18', title: 'Khách gỡ máy trên cổng → heartbeat 401 → desktop chuyển "cần kích hoạt lại", không mất dữ liệu giải',
    kind: 'error', priority: 'P0',
    steps: ['Khách (cổng) POST /portal/devices/:activationId/deactivate', 'Desktop heartbeat', 'GET /api/license/status, /api/cloud/status', 'Gọi API đám mây', 'GET /api/competition-dk'],
    expected: 'heartbeat status 401; status deviceRemoved=true requireActivation=true; cloud needReactivation=true connected=false; API đám mây 409 NO_TOKEN; giải vẫn còn',
  }, async (c) => {
    c.check(S.portalToken && S.activationId, 'Thiếu dữ liệu từ LIC-D-09/13');
    const r = await be.post(`/portal/devices/${S.activationId}/deactivate`, {}, { token: S.portalToken });
    c.eq(r.status, 200, 'HTTP gỡ máy ' + JSON.stringify(r.body).slice(0, 100));
    const hb = await heartbeat(S.m1);
    c.eq(hb.body?.data?.result?.status, 401, 'heartbeat status');
    const st = await status(S.m1);
    c.eq(st.valid, false, 'valid');
    c.eq(st.deviceRemoved, true, 'deviceRemoved');
    c.eq(st.requireActivation, true, 'requireActivation');
    const cs = await cloud(S.m1);
    c.eq(cs.needReactivation, true, 'needReactivation');
    c.eq(cs.connected, false, 'connected');
    const b = await S.m1.api.get('/cloud/backups');
    c.eq(b.status, 409, 'GET /cloud/backups');
    c.eq((await checkActive(S.m1)).active, false, 'check-active');
    c.check((await listTournaments(S.m1)).some((x) => x.sheet_name === 'Giải giữ lại ' + tag), 'Mất dữ liệu giải');
  });

  t.test({
    id: 'LIC-D-19', title: 'Kích hoạt lại sau khi bị gỡ → dùng lại bình thường',
    kind: 'happy', priority: 'P1',
    steps: ['POST /api/license/activate cùng key', 'GET /api/cloud/status', 'Heartbeat'],
    expected: 'valid=true, needReactivation=false, connected=true, heartbeat ok',
  }, async (c) => {
    const r = await activate(S.m1, S.key.licenseKey);
    c.eq(r.status, 200, 'HTTP ' + JSON.stringify(r.body).slice(0, 120));
    const cs = await cloud(S.m1);
    c.eq(cs.needReactivation, false, 'needReactivation');
    c.eq(cs.connected, true, 'connected');
    c.eq(cs.license?.valid, true, 'license.valid');
    const hb = await heartbeat(S.m1);
    c.eq(hb.body?.data?.result?.ok, true, 'heartbeat');
  });

  t.test({
    id: 'LIC-D-20', title: 'Admin thu hồi license → sau heartbeat desktop bị khoá, điện thoại bị từ chối',
    kind: 'error', priority: 'P0',
    steps: ['Admin DELETE /license-keys/:id/revoke', 'Desktop heartbeat', 'GET /api/license/status, /api/cloud/status', 'Điện thoại check-active'],
    expected: 'license.valid=false (khoá chấm điểm); check-active active=false; dữ liệu giải không bị xoá',
  }, async (c) => {
    // Dùng key riêng để không ảnh hưởng case sau
    const k = await createKey(A.admin, { userEmail: S.email, maxComputers: 1 });
    const r0 = await activate(S.m1, k.licenseKey);
    c.eq(r0.status, 200, 'Kích hoạt key thu hồi-thử');
    const rv = await be.del(`/license-keys/${k.id}/revoke`, { token: A.admin });
    c.check(rv.status < 300, 'Thu hồi ' + rv.status);
    const hb = await heartbeat(S.m1);
    c.note('heartbeat sau thu hồi: ' + JSON.stringify(hb.body?.data?.result));
    const st = await status(S.m1);
    c.eq(st.valid, false, 'status.valid');
    c.eq((await cloud(S.m1)).license?.valid ?? false, false, 'cloud.license.valid');
    c.eq((await checkActive(S.m1)).active, false, 'check-active');
    c.check((await listTournaments(S.m1)).some((x) => x.sheet_name === 'Giải giữ lại ' + tag), 'Mất dữ liệu giải');
  });

  t.test({
    id: 'LIC-D-21', title: 'Đang có license hợp lệ, nhập nhầm key đã bị thu hồi → license đang dùng KHÔNG bị xoá',
    kind: 'error', priority: 'P1',
    steps: ['Máy 2 kích hoạt key hợp lệ', 'Nhập tiếp key đã bị thu hồi (từ LIC-D-03) ở màn kích hoạt', 'GET /api/license/status'],
    expected: 'Kích hoạt key mới báo lỗi "đã bị thu hồi"; license cũ vẫn valid=true, vẫn còn deviceToken (connected=true)',
  }, async (c) => {
    S.key2 = await createKey(A.admin, { userEmail: S.email, maxComputers: 2 });
    S.m2 = await startMachine({ name: 'lic-m2', port: 6821 });
    const r = await activate(S.m2, S.key2.licenseKey);
    c.eq(r.status, 200, 'Kích hoạt máy 2');
    c.check(S.revokedKey, 'Thiếu key thu hồi từ LIC-D-03');
    const bad = await activate(S.m2, S.revokedKey);
    c.eq(bad.status, 400, 'HTTP key thu hồi');
    const st = await status(S.m2);
    c.eq(st.valid, true, 'License đang dùng bị xoá sau khi nhập nhầm key thu hồi (license.service.js:346-357 gọi deleteAllLicenses)');
    c.eq((await cloud(S.m2)).connected, true, 'deviceToken còn');
  });

  t.test({
    id: 'LIC-D-22', title: 'Admin cấm thiết bị → desktop bị khoá, kích hoạt lại bị từ chối với thông báo liên hệ Admin',
    kind: 'error', priority: 'P0',
    steps: ['Máy 2 kích hoạt (lại) key hợp lệ', 'Admin DELETE /device-activations/:id (cấm)', 'Desktop heartbeat', 'Desktop kích hoạt lại cùng key'],
    expected: 'heartbeat 401 → cần kích hoạt lại; kích hoạt lại → 403 "Thiết bị đã bị gỡ bỏ… liên hệ Admin"; license không hợp lệ',
  }, async (c) => {
    let r = await activate(S.m2, S.key2.licenseKey);
    c.eq(r.status, 200, 'Kích hoạt máy 2');
    const det = await customerDetail(A.admin, S.customerId);
    const act = findActivation(det, S.m2.deviceId);
    c.check(act, 'Không thấy máy 2 trên backend');
    const ban = await be.del(`/device-activations/${act.id}`, { token: A.admin });
    c.check(ban.status < 300, 'Cấm thiết bị ' + ban.status);
    const hb = await heartbeat(S.m2);
    c.eq(hb.body?.data?.result?.status, 401, 'heartbeat');
    r = await activate(S.m2, S.key2.licenseKey);
    c.eq(r.status, 403, 'HTTP kích hoạt lại');
    S.bannedActivate = r;
    c.eq((await status(S.m2)).valid, false, 'valid');
  });

  t.test({
    id: 'LIC-D-22b', title: 'Thiết bị bị cấm: thông báo trên desktop nêu đúng lý do (máy bị gỡ, liên hệ Admin)',
    kind: 'error', priority: 'P2',
    steps: ['(Tiếp LIC-D-22) đọc thông báo lỗi khi kích hoạt lại máy bị cấm'],
    expected: 'Thông báo chứa lý do của máy chủ "Thiết bị đã bị gỡ bỏ… liên hệ Admin", không nói chung chung "bản quyền có thể đã bị thu hồi"',
  }, async (c) => {
    const r = S.bannedActivate;
    c.check(r, 'Thiếu kết quả LIC-D-22');
    c.check(/gỡ bỏ|Admin/i.test(r.body?.error || ''),
      'Thông báo: "' + r.body?.error + '" – _getFriendlyErrorMessage bỏ qua message của server cho mã 403 (license.service.js:146-147)');
  });

  t.test({
    id: 'LIC-D-23', title: 'Huỷ kích hoạt trên máy (revoke-device) → giải phóng chỗ trên backend và xoá license local',
    kind: 'happy', priority: 'P1',
    steps: ['Máy 3 kích hoạt key maxComputers=1', 'DELETE /api/license/revoke-device', 'Kiểm tra backend + máy khác kích hoạt cùng key'],
    expected: 'success=true onlineRevoked=true; status requireActivation=true; backend: máy isActive=false; máy khác kích hoạt được (chỗ đã giải phóng)',
  }, async (c) => {
    const k = await createKey(A.admin, { userEmail: S.email, maxComputers: 1 });
    const m3 = await startMachine({ name: 'lic-m3', port: 6822 });
    let r = await activate(m3, k.licenseKey);
    c.eq(r.status, 200, 'Kích hoạt máy 3');
    r = await m3.api.del('/license/revoke-device');
    c.eq(r.body?.success, true, 'success');
    c.eq(r.body?.data?.onlineRevoked, true, 'onlineRevoked (' + r.body?.data?.onlineError + ')');
    c.eq((await status(m3)).requireActivation, true, 'requireActivation');
    const active = beSql(`SELECT is_active FROM device_activations WHERE device_id='${m3.deviceId}'`);
    c.eq(active, 'f', 'Backend is_active');
    const o = await activateDevice(k.licenseKey, `E2E-AFTER-REVOKE-${tag}`);
    c.check(o.status < 300, 'Máy khác không kích hoạt được sau khi giải phóng: ' + o.status);
    await m3.stop();
  });
});
