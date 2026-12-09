// Điện thoại giám định dùng chung license của desktop (hợp đồng mục D) + báo điện thoại lên backend qua heartbeat.
import { defineSuite } from '../lib/harness.mjs';
import { be, createAdminWithPool, createKey, runTag } from '../lib/be.mjs';
import { startMachine, findCustomer, customerDetail, activate, heartbeat, sqlite } from '../lib/cloud-helpers.mjs';

const phone = (id, extra = {}) => ({
  device_id: id, key_license: '', uuid_desktop: 'qr-uuid', device_name: `GĐ ${id}`, device_model: 'SM-A515F', platform: 'android', app_version: '1.4.0', ...extra,
});
const checkActive = async (d, body) => {
  const r = await d.api.post('/config/client/check-active', body);
  if (r.status !== 200) throw new Error('check-active HTTP ' + r.status);
  return r.body?.data || {};
};

export default defineSuite({ id: 'shared-phones', area: '30-connect', title: 'Điện thoại giám định dùng chung license desktop' }, async (t) => {
  const S = t.state;
  const tag = runTag();
  S.A = await createAdminWithPool('ph' + tag, { computers: 10, phones: 50 });
  S.email = `e2e-phone-${tag}@test.local`;
  S.key = await createKey(S.A.admin, { maxComputers: 1, maxPhones: 2, userEmail: S.email, userFullName: `KH điện thoại ${tag}` });
  S.d = await startMachine({ name: 'phones', port: 6835 });
  S.p = (n) => `PH-${tag}-${n}`;

  t.test({
    id: 'CON-LS-01', title: 'Desktop chưa kích hoạt → điện thoại check-active nhận active=false, không được cấp chỗ',
    kind: 'error', priority: 'P0',
    steps: ['Desktop mới chưa kích hoạt', 'Điện thoại POST /api/config/client/check-active'],
    expected: 'active=false, seat_granted=false, shared=true, message "Máy chủ chấm điểm chưa kích hoạt bản quyền."; không ghi nhận điện thoại',
  }, async (c) => {
    const r = await checkActive(S.d, phone(S.p(0)));
    c.eq(r.active, false, 'active');
    c.eq(r.seat_granted, false, 'seat_granted');
    c.eq(r.shared, true, 'shared');
    c.check(/chưa kích hoạt/i.test(r.message || ''), 'message: ' + r.message);
    const n = sqlite(S.d.dbPath, 'SELECT COUNT(*) AS n FROM license_child WHERE device_id = ?', [S.p(0)]).n;
    c.eq(n, 0, 'Không được ghi license_child');
  });

  t.test({
    id: 'CON-LS-02', title: 'Desktop đã kích hoạt (maxPhones=2) → điện thoại 1 được cấp chỗ, nhận trạng thái license của desktop',
    kind: 'happy', priority: 'P0',
    steps: ['Desktop kích hoạt key maxPhones=2', 'Điện thoại 1 check-active (đủ trường mới: tên, model, platform, phiên bản)'],
    expected: 'active=true, license_key = key desktop, license_name=BASIC, expired_date có giá trị, active_status_code=ACT, shared=true, max_phones=2, phones_in_use=0, seat_granted=true',
  }, async (c) => {
    const a = await activate(S.d, S.key.licenseKey);
    c.eq(a.status, 200, 'Kích hoạt desktop');
    const r = await checkActive(S.d, phone(S.p(1)));
    c.eq(r.active, true, 'active');
    c.eq(r.license_key, S.key.licenseKey, 'license_key');
    c.eq(r.license_name, 'BASIC', 'license_name');
    c.check(r.expired_date, 'expired_date trống');
    c.eq(r.active_status_code, 'ACT', 'active_status_code');
    c.eq(r.max_phones, 2, 'max_phones');
    c.eq(r.phones_in_use, 0, 'phones_in_use');
    c.eq(r.seat_granted, true, 'seat_granted');
  });

  t.test({
    id: 'CON-LS-03', title: 'Điện thoại bản cũ (không gửi trường mới) vẫn check-active được và được cấp chỗ',
    kind: 'happy', priority: 'P1',
    steps: ['Điện thoại 2 gửi body cũ {device_id, key_license, uuid_desktop}'],
    expected: 'HTTP 200, active=true, các trường cũ (active, expired_date, license_key, active_status_code/name) vẫn có; seat_granted=true, phones_in_use=1',
  }, async (c) => {
    const r = await checkActive(S.d, { device_id: S.p(2), key_license: S.key.licenseKey, uuid_desktop: 'qr-uuid' });
    c.eq(r.active, true, 'active');
    for (const k of ['expired_date', 'license_key', 'active_status_code', 'active_status_name']) c.check(r[k], 'Thiếu trường ' + k);
    c.eq(r.seat_granted, true, 'seat_granted');
    c.eq(r.phones_in_use, 1, 'phones_in_use');
  });

  t.test({
    id: 'CON-LS-04', title: 'Điện thoại thứ 3 khi đã đủ maxPhones → bị từ chối chỗ, thông báo rõ',
    kind: 'error', priority: 'P0',
    steps: ['Điện thoại 3 check-active trong khi 2 điện thoại khác đang dùng'],
    expected: 'active=true nhưng seat_granted=false, phones_in_use=2, message "Đã đủ số điện thoại giám định được phép (2/2)."; điện thoại 3 không được ghi nhận',
  }, async (c) => {
    const r = await checkActive(S.d, phone(S.p(3)));
    c.eq(r.active, true, 'active');
    c.eq(r.seat_granted, false, 'seat_granted');
    c.eq(r.phones_in_use, 2, 'phones_in_use');
    c.check(/Đã đủ.*2\/2/.test(r.message || ''), 'message: ' + r.message);
    c.eq(sqlite(S.d.dbPath, 'SELECT COUNT(*) AS n FROM license_child WHERE device_id = ?', [S.p(3)]).n, 0, 'license_child điện thoại 3');
  });

  t.test({
    id: 'CON-LS-05', title: 'Điện thoại đã có chỗ check-active lại → vẫn được cấp (không tự chiếm chỗ của chính mình)',
    kind: 'happy', priority: 'P1',
    steps: ['Điện thoại 1 check-active lần 2 (đổi tên máy)'],
    expected: 'seat_granted=true, phones_in_use=1 (không tính chính nó); license_child chỉ 1 dòng cho điện thoại 1, tên được cập nhật',
  }, async (c) => {
    const r = await checkActive(S.d, phone(S.p(1), { device_name: 'GĐ 1 đổi tên' }));
    c.eq(r.seat_granted, true, 'seat_granted');
    c.eq(r.phones_in_use, 1, 'phones_in_use');
    const rows = sqlite(S.d.dbPath, 'SELECT device_name FROM license_child WHERE device_id = ?', [S.p(1)], { all: true });
    c.eq(rows.length, 1, 'Số dòng license_child');
    c.eq(rows[0].device_name, 'GĐ 1 đổi tên', 'device_name');
  });

  t.test({
    id: 'CON-LS-06', title: 'Trạng thái đám mây trên desktop liệt kê điện thoại + maxPhones',
    kind: 'happy', priority: 'P2',
    steps: ['GET /api/cloud/status'],
    expected: 'maxPhones=2; phones có điện thoại 1 và 2 (đủ name/model/platform/appVersion với điện thoại gửi trường mới), không có điện thoại 3',
  }, async (c) => {
    const st = (await S.d.api.get('/cloud/status')).body?.data || {};
    c.eq(st.maxPhones, 2, 'maxPhones');
    const ids = (st.phones || []).map((p) => p.deviceId);
    c.check(ids.includes(S.p(1)) && ids.includes(S.p(2)), 'phones: ' + JSON.stringify(ids));
    c.check(!ids.includes(S.p(3)), 'Điện thoại bị từ chối không được liệt kê');
    const p1 = st.phones.find((p) => p.deviceId === S.p(1));
    c.eq(p1.model, 'SM-A515F', 'model');
    c.eq(p1.platform, 'android', 'platform');
    c.eq(p1.appVersion, '1.4.0', 'appVersion');
  });

  t.test({
    id: 'CON-LS-07', title: 'Heartbeat báo điện thoại lên backend → admin thấy điện thoại trong chi tiết khách hàng',
    kind: 'happy', priority: 'P0',
    steps: ['Desktop POST /api/cloud/heartbeat', 'Admin GET /customers/:id → licenses[].phones'],
    expected: 'phones của license gồm điện thoại 1 (tên "GĐ 1 đổi tên", model SM-A515F, android, 1.4.0) và điện thoại 2; không có điện thoại 3',
  }, async (c) => {
    const hb = await heartbeat(S.d);
    c.eq(hb.body?.data?.result?.ok, true, 'heartbeat: ' + JSON.stringify(hb.body?.data?.result));
    const cust = await findCustomer(S.A.admin, S.email);
    c.check(cust, 'Không thấy khách hàng');
    S.customerId = cust.id;
    const det = await customerDetail(S.A.admin, cust.id);
    const lic = (det.licenses || []).find((l) => l.licenseKey === S.key.licenseKey);
    c.check(lic, 'Không thấy license');
    const ph = lic.phones || [];
    const p1 = ph.find((p) => p.deviceId === S.p(1));
    c.check(p1, 'Không thấy điện thoại 1: ' + JSON.stringify(ph.map((p) => p.deviceId)));
    c.eq(p1.name, 'GĐ 1 đổi tên', 'name');
    c.eq(p1.model, 'SM-A515F', 'model');
    c.eq(p1.platform, 'android', 'platform');
    c.eq(p1.appVersion, '1.4.0', 'appVersion');
    c.check(ph.some((p) => p.deviceId === S.p(2)), 'Thiếu điện thoại 2');
    c.check(!ph.some((p) => p.deviceId === S.p(3)), 'Điện thoại 3 (bị từ chối) không được báo lên');
  });

  t.test({
    id: 'CON-LS-08', title: 'Khách xem điện thoại trên cổng khách hàng',
    kind: 'happy', priority: 'P2',
    steps: ['Desktop lấy portal-link → /auth/portal-sso', 'GET /portal/overview'],
    expected: 'licenses[].phones có điện thoại 1 và 2',
  }, async (c) => {
    const pl = await S.d.api.post('/cloud/portal-link', {});
    const s = await be.post('/auth/portal-sso', { token: new URL(pl.body.data.url).searchParams.get('token') });
    const ov = await be.get('/portal/overview', { token: s.body.access_token });
    const ids = (ov.body?.licenses || []).flatMap((l) => l.phones || []).map((p) => p.deviceId);
    c.check(ids.includes(S.p(1)) && ids.includes(S.p(2)), 'phones trên cổng: ' + JSON.stringify(ids));
  });

  t.test({
    id: 'CON-LS-09', title: 'License desktop bị thu hồi → điện thoại check-active nhận active=false',
    kind: 'error', priority: 'P0',
    steps: ['Admin thu hồi key', 'Desktop heartbeat', 'Điện thoại 1 check-active'],
    expected: 'active=false, seat_granted=false (điện thoại không chấm được nữa)',
  }, async (c) => {
    const rv = await be.del(`/license-keys/${S.key.id}/revoke`, { token: S.A.admin });
    c.check(rv.status < 300, 'Thu hồi ' + rv.status);
    await heartbeat(S.d);
    const r = await checkActive(S.d, phone(S.p(1)));
    c.eq(r.active, false, 'active');
    c.eq(r.seat_granted, false, 'seat_granted');
    c.check(r.message, 'Cần message giải thích');
  });

  t.test({
    id: 'CON-LS-10', title: 'Body check-active sai/thiếu (rỗng, không phải JSON) → không lỗi 500, active theo license, không ghi rác',
    kind: 'error', priority: 'P2',
    steps: ['POST check-active body {}', 'POST check-active body text "abc"'],
    expected: 'HTTP 200 (hoặc 4xx), không 500; không thêm dòng license_child không có device_id',
  }, async (c) => {
    const before = sqlite(S.d.dbPath, 'SELECT COUNT(*) AS n FROM license_child').n;
    const r1 = await S.d.api.post('/config/client/check-active', {});
    c.check(r1.status < 500, 'HTTP ' + r1.status);
    const r2 = await fetch(S.d.base + '/api/config/client/check-active', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'abc' });
    c.check(r2.status < 500, 'Body không phải JSON → HTTP ' + r2.status);
    c.eq(sqlite(S.d.dbPath, 'SELECT COUNT(*) AS n FROM license_child').n, before, 'license_child');
  });
});
