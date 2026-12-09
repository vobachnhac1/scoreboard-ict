// Dựng 1 "Giải trực tuyến" thật trên backend local cho máy desktop đã kích hoạt (dùng ở suite 93-ui-setup-data):
// SSO cổng khách hàng từ máy (POST /api/cloud/portal-link) → tạo giải 2 sân → 1 đơn vị đăng ký → duyệt → khoá/bốc thăm → bắt đầu.
// Giống luồng ONL-20 của suite 65-online-event nhưng tối giản.
import { be } from './be.mjs';

const need = (r, label, ok = [200, 201]) => {
  if (!ok.includes(r.status)) throw new Error(`${label}: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  return r.body;
};

/** Backend có API giải trực tuyến cho thiết bị chưa */
export const onlineBackendReady = async () => (await be.get('/client/v1/events')).status !== 404;

/**
 * @param {object} api  API server desktop của máy đã kích hoạt (app.api)
 * @param {string} tag
 * @returns {{ ev, dk, dol, names }}  ev: giải (id, name, …); dk: nội dung ĐK sân 1 (đã bốc thăm); dol: Đơn luyện sân 2
 */
export async function createPortalEvent(api, tag) {
  const link = need(await api.post('/cloud/portal-link', {}), 'portal-link');
  const sso = need(await be.post('/auth/portal-sso', { token: new URL(link.data.url).searchParams.get('token') }), 'portal-sso');
  const pt = (m, p, body) => be[m](p, ...(m === 'get' || m === 'del' ? [{ token: sso.access_token }] : [body, { token: sso.access_token }]));
  const today = new Date().toISOString().slice(0, 10);
  const ev = need(await pt('post', '/portal/events', { name: `Giải trực tuyến UI ${tag}`, startsAt: today, endsAt: today, courts: 2, location: 'NTĐ UI E2E' }), 'Tạo giải');
  need(await pt('post', `/portal/events/${ev.id}/open`), 'Mở đăng ký');
  const dk = need(await pt('post', `/portal/events/${ev.id}/divisions`, { kind: 'DK', name: `Nam 45kg UI ${tag}`, gender: 'M', weightFrom: 40, weightTo: 45, courtNo: 1, sortOrder: 1 }), 'Nội dung ĐK');
  const dol = need(await pt('post', `/portal/events/${ev.id}/divisions`, { kind: 'DOL', name: `Đơn luyện UI ${tag}`, gender: 'MIXED', teamSizeMin: 1, teamSizeMax: 1, courtNo: 2, sortOrder: 2 }), 'Nội dung DOL');
  const added = need(await pt('post', `/portal/events/${ev.id}/units`, { name: `CLB BTA UI ${tag}` }), 'Thêm đơn vị');
  const ut = need(await be.post('/auth/unit/redeem', { code: added.account.inviteCode, password: 'DonVi@12345' }), 'Đổi mã mời').access_token;
  const ath = [1, 2, 3].map((i) => ({ fullName: `VĐV UI ${i} ${tag}`, gender: 'M', birthDate: '2010-05-01', weightKg: 43 }));
  const items = need(await be.post('/unit/athletes/bulk', { athletes: ath }, { token: ut }), 'Thêm VĐV').items;
  for (const a of items) need(await be.post('/unit/entries', { divisionId: dk.id, athleteIds: [a.id] }, { token: ut }), 'Đăng ký ĐK');
  need(await be.post('/unit/entries', { divisionId: dol.id, athleteIds: [items[0].id] }, { token: ut }), 'Đăng ký DOL');
  const terms = need(await be.get('/unit/terms', { token: ut }), 'Điều khoản');
  need(await be.post('/unit/consent', { termsVersion: terms.version }, { token: ut }), 'Đồng ý');
  need(await be.post('/unit/submit', undefined, { token: ut }), 'Nộp hồ sơ');
  for (const eu of need(await pt('get', `/portal/events/${ev.id}/units`), 'DS đơn vị').items) {
    need(await pt('patch', `/portal/event-units/${eu.id}/review`, { status: 'APPROVED' }), 'Duyệt');
  }
  for (const d of [dk, dol]) need(await pt('post', `/portal/divisions/${d.id}/lock`), 'Khoá ' + d.name);
  need(await pt('post', `/portal/divisions/${dk.id}/draw`, { byePosition: 'TOP', seed: 'ui-' + tag }), 'Bốc thăm');
  need(await pt('post', `/portal/divisions/${dk.id}/draw/lock`), 'Chốt sơ đồ');
  need(await pt('post', `/portal/events/${ev.id}/start`), 'Bắt đầu giải');
  return { ev, dk, dol, names: items.map((a) => a.fullName) };
}
