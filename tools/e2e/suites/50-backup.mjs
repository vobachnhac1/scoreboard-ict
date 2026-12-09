// Sao lưu & khôi phục: đám mây (backend + MinIO thật) và sao lưu/khôi phục file SQLite tại máy.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { defineSuite } from '../lib/harness.mjs';
import { env, DESKTOP_REPO } from '../lib/env.mjs';
import { be, createAdminWithPool, createKey, runTag } from '../lib/be.mjs';
import {
  startMachine, restartMachine, startProxy, sqlite, sessionGet, findCustomer, activate, heartbeat,
  createTournament, listTournaments, download, sha256, waitFor, sleep,
} from '../lib/cloud-helpers.mjs';

const BE_ORIGIN = new URL(env.BE_URL).origin;
const DEFAULT_QUOTA = 314572800;
const cloud = async (d) => (await d.api.get('/cloud/status')).body?.data || {};
const names = async (d) => (await listTournaments(d)).map((x) => x.sheet_name).sort();
const waitIdle = (d, label = 'sao lưu nền') =>
  waitFor(async () => {
    const a = await cloud(d);
    if (a.backupBusy) return false;
    await sleep(400);
    return !(await cloud(d)).backupBusy;
  }, { timeout: 90000, label });
const backupNow = async (d, label) => {
  await waitIdle(d);
  return d.api.post('/cloud/backups', { label });
};
const custBackups = async (token, customerId) => (await be.get(`/customers/${customerId}/backups`, { token })).body?.items || [];
/** Chuyển tiếp 1 request tới backend thật (dùng trong proxy.intercept) */
async function forward(req, body) {
  const r = await fetch(BE_ORIGIN + req.url, {
    method: req.method,
    headers: { 'Content-Type': 'application/json', ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}) },
    body: ['GET', 'HEAD'].includes(req.method) ? undefined : body,
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
async function postFile(d, buf, fileName = 'backup.sqlite') {
  const fd = new FormData();
  fd.append('db_file', new Blob([buf]), fileName);
  const r = await fetch(d.base + '/api/sync/restore', { method: 'POST', body: fd }).catch((e) => ({ status: 0, error: e }));
  let body = null;
  try { body = r.json ? await r.json() : null; } catch {}
  return { status: r.status, body };
}
const waitExit = (d, ms = 8000) => new Promise((res) => {
  if (d.child.exitCode !== null) return res(true);
  const t = setTimeout(() => res(false), ms);
  d.child.once('exit', () => { clearTimeout(t); res(true); });
});

export default defineSuite({ id: 'backup', area: '60-backup', title: 'Sao lưu & khôi phục dữ liệu' }, async (t) => {
  const S = t.state;
  const tag = runTag();
  S.tag = tag;
  S.A = await createAdminWithPool('bk' + tag, { computers: 20, phones: 50 });
  S.email = `e2e-bk-${tag}@test.local`;
  S.key = await createKey(S.A.admin, { maxComputers: 3, maxPhones: 3, userEmail: S.email, userFullName: `KH sao lưu ${tag}` });
  S.m1 = await startMachine({ name: 'bk-m1', port: 6826 });
  const a = await activate(S.m1, S.key.licenseKey);
  if (a.status !== 200) throw new Error('Kích hoạt máy 1 lỗi: ' + JSON.stringify(a.body).slice(0, 150));
  S.customerId = (await findCustomer(S.A.admin, S.email))?.id;
  if (!S.customerId) throw new Error('Không tìm thấy khách hàng ' + S.email);

  t.test({
    id: 'BK-01', title: 'Tự sao lưu định kỳ: lần heartbeat đầu tiên khi chưa có bản nào → tạo bản SCHEDULED',
    kind: 'happy', priority: 'P2',
    steps: ['Máy mới kích hoạt, chưa có bản sao lưu', 'Heartbeat', 'Chờ sao lưu nền xong'],
    expected: 'Backend có bản kind=SCHEDULED, status READY của máy này; /cloud/status.lastBackupAt có giá trị',
  }, async (c) => {
    const hb = await heartbeat(S.m1);
    c.eq(hb.body?.data?.result?.ok, true, 'heartbeat');
    await waitFor(async () => (await cloud(S.m1)).lastBackupAt, { timeout: 60000, label: 'tự sao lưu' });
    await waitIdle(S.m1);
    const items = await custBackups(S.A.admin, S.customerId);
    c.check(items.some((b) => b.kind === 'SCHEDULED' && b.status === 'READY'), 'Không thấy bản SCHEDULED: ' + JSON.stringify(items.map((b) => b.kind)));
  });

  t.test({
    id: 'BK-02', title: 'Tạo dữ liệu giải mẫu và "Sao lưu ngay" lên đám mây → bản READY trên backend',
    kind: 'happy', priority: 'P0',
    steps: ['Tạo 2 giải (POST /api/competition-dk)', 'POST /api/cloud/backups {label}', 'Admin GET /customers/:id/backups'],
    expected: 'HTTP 200, data.status=READY, sizeBytes>0, meta.tournaments=2, meta.label đúng; backend có bản cùng id/sha256, device = máy này',
  }, async (c) => {
    await createTournament(S.m1, { sheet: `Giải A ${tag}` });
    await createTournament(S.m1, { sheet: `Giải B ${tag}` });
    const r = await backupNow(S.m1, 'Trước giải ' + tag);
    c.eq(r.status, 200, 'HTTP ' + JSON.stringify(r.body).slice(0, 150));
    const b = r.body.data;
    c.eq(b.status, 'READY', 'status');
    c.check(b.sizeBytes > 0, 'sizeBytes');
    c.eq(b.meta?.tournaments, 2, 'meta.tournaments');
    c.eq(b.meta?.label, 'Trước giải ' + tag, 'meta.label');
    const onBe = (await custBackups(S.A.admin, S.customerId)).find((x) => x.id === b.id);
    c.check(onBe, 'Backend không có bản ' + b.id);
    c.eq(onBe.sha256, b.sha256, 'sha256');
    c.eq(onBe.device?.deviceId, S.m1.deviceId, 'device');
    S.b1 = b;
  });

  t.test({
    id: 'BK-03', title: 'File sao lưu tải về đúng sha256, là SQLite gzip hợp lệ, không chứa deviceToken',
    kind: 'happy', priority: 'P0',
    steps: ['Admin GET /backups/:id/download-url', 'Tải file, tính sha256', 'Giải nén, mở SQLite'],
    expected: 'sha256 & kích thước khớp; giải nén ra "SQLite format 3"; competition_dk có 2 giải; bảng client_session rỗng (không mang deviceToken)',
  }, async (c) => {
    c.check(S.b1, 'Thiếu bản sao lưu BK-02');
    const u = await be.get(`/backups/${S.b1.id}/download-url`, { token: S.A.admin });
    c.eq(u.status, 200, 'download-url');
    const gz = await download(u.body.url);
    c.eq(sha256(gz), S.b1.sha256, 'sha256');
    c.eq(gz.length, S.b1.sizeBytes, 'kích thước');
    const raw = zlib.gunzipSync(gz);
    c.eq(raw.subarray(0, 15).toString('latin1'), 'SQLite format 3', 'header');
    const f = path.join(S.m1.dataDir, 'downloaded-b1.sqlite');
    fs.writeFileSync(f, raw);
    c.eq(sqlite(f, 'SELECT COUNT(*) AS n FROM competition_dk').n, 2, 'Số giải trong bản sao lưu');
    c.eq(sqlite(f, 'SELECT COUNT(*) AS n FROM client_session').n, 0, 'client_session phải rỗng');
  });

  t.test({
    id: 'BK-04', title: 'Danh sách sao lưu trên desktop: mới nhất trước, có tên máy, hạn mức đã dùng',
    kind: 'happy', priority: 'P1',
    steps: ['GET /api/cloud/backups', 'GET /api/cloud/status'],
    expected: 'items[0] là bản vừa tạo; mỗi bản có device.name; quota.quotaBytes=300MB, usedBytes = tổng kích thước các bản; status.quota cập nhật',
  }, async (c) => {
    const r = await S.m1.api.get('/cloud/backups');
    c.eq(r.status, 200, 'HTTP');
    const { items, quota } = r.body.data;
    c.eq(items[0]?.id, S.b1.id, 'Bản mới nhất');
    c.check(items.every((b) => b.device?.name), 'Thiếu tên máy');
    c.eq(quota.quotaBytes, DEFAULT_QUOTA, 'quotaBytes');
    const sum = items.reduce((s, b) => s + b.sizeBytes, 0);
    c.eq(quota.usedBytes, sum, 'usedBytes');
    c.eq((await cloud(S.m1)).quota?.usedBytes, sum, 'status.quota.usedBytes');
  });

  t.test({
    id: 'BK-05', title: 'Khôi phục bản sao lưu: dữ liệu giải quay về bản cũ, bảng license giữ nguyên, có bản PRE_RESTORE',
    kind: 'happy', priority: 'P0',
    steps: ['Sửa dữ liệu: xoá Giải B, thêm Giải C', 'POST /api/cloud/backups/:id/restore', 'Kiểm tra giải, license_activation, deviceToken, backend'],
    expected: 'Giải A + B, không còn C; license_activation & deviceToken không đổi, license vẫn hợp lệ; backend có bản PRE_RESTORE mới; có bản sao an toàn tại máy (backups/pre-restore)',
  }, async (c) => {
    const list = await listTournaments(S.m1);
    const bId = list.find((x) => x.sheet_name === `Giải B ${tag}`)?.id;
    await S.m1.api.del(`/competition-dk/${bId}`);
    await createTournament(S.m1, { sheet: `Giải C ${tag}` });
    c.check((await names(S.m1)).includes(`Giải C ${tag}`), 'Chưa thêm được Giải C');
    const licBefore = sqlite(S.m1.dbPath, 'SELECT license_key, device_uuid, status, expiration_date FROM license_activation');
    const tokBefore = sessionGet(S.m1, 'deviceToken');
    await waitIdle(S.m1);
    const r = await S.m1.api.post(`/cloud/backups/${S.b1.id}/restore`, {});
    c.eq(r.status, 200, 'HTTP ' + JSON.stringify(r.body).slice(0, 200));
    c.check(r.body.data.preRestoreBackupId, 'Thiếu preRestoreBackupId');
    c.check(fs.existsSync(r.body.data.localSafetyCopy), 'Không thấy bản sao an toàn tại máy');
    const n = await names(S.m1);
    c.check(n.includes(`Giải A ${tag}`) && n.includes(`Giải B ${tag}`) && !n.includes(`Giải C ${tag}`), 'Giải sau khôi phục: ' + JSON.stringify(n));
    c.eq(JSON.stringify(sqlite(S.m1.dbPath, 'SELECT license_key, device_uuid, status, expiration_date FROM license_activation')), JSON.stringify(licBefore), 'license_activation');
    c.eq(sessionGet(S.m1, 'deviceToken'), tokBefore, 'deviceToken');
    c.eq((await S.m1.api.get('/license/status')).body?.data?.valid, true, 'license còn hợp lệ');
    const pre = (await custBackups(S.A.admin, S.customerId)).find((x) => x.id === r.body.data.preRestoreBackupId);
    c.eq(pre?.kind, 'PRE_RESTORE', 'kind bản trước khôi phục');
    S.preRestoreId = pre?.id;
  });

  t.test({
    id: 'BK-06', title: 'Máy MỚI cùng khách hàng thấy và khôi phục được bản sao lưu của máy 1',
    kind: 'happy', priority: 'P0',
    steps: ['Máy 2 (DB trống) kích hoạt cùng key', 'GET /api/cloud/backups', 'Khôi phục bản của máy 1'],
    expected: 'Danh sách có bản của máy 1 (device = máy 1); khôi phục xong máy 2 có Giải A + B; license máy 2 vẫn là của máy 2 (device_uuid máy 2)',
  }, async (c) => {
    S.m2 = await startMachine({ name: 'bk-m2', port: 6827 });
    const a2 = await activate(S.m2, S.key.licenseKey);
    c.eq(a2.status, 200, 'Kích hoạt máy 2');
    await heartbeat(S.m2);
    await waitIdle(S.m2);
    const r = await S.m2.api.get('/cloud/backups');
    const item = (r.body?.data?.items || []).find((b) => b.id === S.b1.id);
    c.check(item, 'Máy 2 không thấy bản của máy 1');
    c.eq(item.device?.deviceId, S.m1.deviceId, 'device của bản');
    const rs = await S.m2.api.post(`/cloud/backups/${S.b1.id}/restore`, {});
    c.eq(rs.status, 200, 'Khôi phục ' + JSON.stringify(rs.body).slice(0, 200));
    const n = await names(S.m2);
    c.check(n.includes(`Giải A ${tag}`) && n.includes(`Giải B ${tag}`), 'Giải trên máy 2: ' + JSON.stringify(n));
    c.eq(sqlite(S.m2.dbPath, 'SELECT device_uuid FROM license_activation').device_uuid, S.m2.deviceId, 'license máy 2');
    c.eq((await S.m2.api.get('/license/status')).body?.data?.valid, true, 'license máy 2 hợp lệ');
  });

  t.test({
    id: 'BK-07', title: 'Máy của khách hàng KHÁC không thấy, không tải, không khôi phục được bản sao lưu',
    kind: 'error', priority: 'P0',
    steps: ['Máy 3 kích hoạt key của khách khác', 'GET /api/cloud/backups', 'Khôi phục id bản của máy 1', 'Gọi thẳng GET /client/v1/backups/:id/download bằng deviceToken máy 3'],
    expected: 'Danh sách không có bản của khách 1; khôi phục báo lỗi, dữ liệu máy 3 không đổi; API tải trả 404',
  }, async (c) => {
    const k3 = await createKey(S.A.admin, { userEmail: `e2e-bk-other-${tag}@test.local`, userFullName: 'Khách khác' });
    S.m3 = await startMachine({ name: 'bk-m3', port: 6828 });
    c.eq((await activate(S.m3, k3.licenseKey)).status, 200, 'Kích hoạt máy 3');
    await createTournament(S.m3, { sheet: `Giải riêng ${tag}` });
    const r = await S.m3.api.get('/cloud/backups');
    c.eq(r.status, 200, 'list');
    c.check(!(r.body.data.items || []).some((b) => b.id === S.b1.id), 'Máy khách khác thấy bản của khách 1');
    await waitIdle(S.m3);
    const rs = await S.m3.api.post(`/cloud/backups/${S.b1.id}/restore`, {});
    c.check(rs.status >= 400 && rs.body?.success === false, 'Khôi phục chéo phải lỗi, nhận ' + rs.status);
    c.eq(JSON.stringify(await names(S.m3)), JSON.stringify([`Giải riêng ${tag}`]), 'Dữ liệu máy 3');
    const tok = sessionGet(S.m3, 'deviceToken');
    const d = await be.get(`/client/v1/backups/${S.b1.id}/download`, { token: tok });
    c.eq(d.status, 404, 'download chéo');
  });

  t.test({
    id: 'BK-08', title: 'Khôi phục bản không tồn tại / id sai định dạng → lỗi rõ, dữ liệu không đổi',
    kind: 'error', priority: 'P1',
    steps: ['POST /api/cloud/backups/<uuid ngẫu nhiên>/restore', 'POST /api/cloud/backups/abc/restore'],
    expected: 'success=false, message tiếng Việt, không phải 200; giải giữ nguyên',
  }, async (c) => {
    const before = await names(S.m1);
    const r1 = await S.m1.api.post('/cloud/backups/00000000-0000-4000-8000-000000000000/restore', {});
    c.check(r1.status >= 400 && r1.body?.success === false, 'uuid không tồn tại → ' + r1.status);
    c.check(r1.body?.message, 'thiếu message');
    const r2 = await S.m1.api.post('/cloud/backups/abc/restore', {});
    c.check(r2.status >= 400 && r2.body?.success === false, 'id sai → ' + r2.status);
    c.eq(JSON.stringify(await names(S.m1)), JSON.stringify(before), 'Dữ liệu');
  });

  // ---- Sự cố mạng / máy chủ (proxy đứng trước backend thật) ----
  t.test({
    id: 'BK-09', title: 'Mất mạng tới máy chủ khi sao lưu / xem danh sách / khôi phục → lỗi rõ ràng, dữ liệu nguyên vẹn',
    kind: 'error', priority: 'P0',
    steps: ['Máy 4 kích hoạt qua proxy', 'Proxy ngắt mọi kết nối', 'POST /api/cloud/backups, GET /api/cloud/backups, POST restore'],
    expected: 'HTTP 5xx, message "Không kết nối được máy chủ. Vui lòng kiểm tra internet."; giải giữ nguyên; backupBusy về null',
  }, async (c) => {
    S.proxy = await startProxy(env.BE_URL);
    S.m4 = await startMachine({ name: 'bk-m4', port: 6829, licenseApiBase: S.proxy.url });
    c.eq((await activate(S.m4, S.key.licenseKey)).status, 200, 'Kích hoạt máy 4');
    await heartbeat(S.m4);
    await waitIdle(S.m4);
    await createTournament(S.m4, { sheet: `Giải M4 ${tag}` });
    const before = await names(S.m4);
    S.proxy.mode = 'down';
    try {
      const b = await S.m4.api.post('/cloud/backups', { label: 'mất mạng' });
      c.check(b.status >= 500, 'sao lưu HTTP ' + b.status);
      if (b.status !== 502) c.note(`Sao lưu khi mất mạng trả HTTP ${b.status} (lỗi mạng không có status → cloud.routes.js fail() rơi về 500)`);
      c.check(/kết nối|internet/i.test(b.body?.message || ''), 'message: ' + b.body?.message);
      const l = await S.m4.api.get('/cloud/backups');
      c.check(l.status >= 500 && /kết nối|internet/i.test(l.body?.message || ''), 'danh sách: ' + l.status + ' ' + l.body?.message);
      const rs = await S.m4.api.post(`/cloud/backups/${S.b1.id}/restore`, {});
      c.check(rs.status >= 500 && rs.body?.success === false, 'khôi phục HTTP ' + rs.status);
      c.eq(JSON.stringify(await names(S.m4)), JSON.stringify(before), 'Dữ liệu');
      c.eq((await cloud(S.m4)).backupBusy, null, 'backupBusy');
    } finally { S.proxy.mode = 'pass'; }
  });

  t.test({
    id: 'BK-10', title: 'Mất mạng giữa lúc tải file lên kho → báo lỗi, bản dở dang không hiện như bản hợp lệ',
    kind: 'error', priority: 'P1',
    steps: ['Proxy trả uploadUrl trỏ cổng chết (giả lập đứt mạng khi PUT lên MinIO)', 'POST /api/cloud/backups'],
    expected: 'Lỗi "Tải bản sao lưu lên thất bại"; danh sách READY không có bản dở dang; dữ liệu giải không đổi; sao lưu lại sau đó thành công',
  }, async (c) => {
    const before = await names(S.m4);
    let createdId = null;
    S.proxy.intercept = async (req, body) => {
      if (req.method === 'POST' && /\/client\/v1\/backups$/.test(req.url)) {
        const r = await forward(req, body);
        createdId = r.body?.id;
        return { status: r.status, body: { ...r.body, uploadUrl: 'http://127.0.0.1:1/dead-upload' } };
      }
      return null;
    };
    try {
      const b = await S.m4.api.post('/cloud/backups', { label: 'đứt mạng' });
      c.check(b.status >= 400, 'Phải lỗi, nhận ' + b.status);
      c.check(/Tải bản sao lưu lên thất bại/.test(b.body?.message || ''), 'message: ' + b.body?.message);
    } finally { S.proxy.intercept = null; }
    const items = (await S.m4.api.get('/cloud/backups')).body?.data?.items || [];
    c.check(createdId && !items.some((x) => x.id === createdId), 'Bản dở dang hiện trong danh sách');
    c.eq(JSON.stringify(await names(S.m4)), JSON.stringify(before), 'Dữ liệu');
    const ok = await backupNow(S.m4, 'sau khi có mạng');
    c.eq(ok.status, 200, 'Sao lưu lại: ' + JSON.stringify(ok.body).slice(0, 150));
  });

  t.test({
    id: 'BK-11', title: 'File tải về sai sha256 → từ chối khôi phục, không tạo PRE_RESTORE, dữ liệu không đổi',
    kind: 'error', priority: 'P1',
    steps: ['Proxy sửa sha256 trong phản hồi /download', 'POST /api/cloud/backups/:id/restore'],
    expected: 'Lỗi "sai mã kiểm tra sha256"; dữ liệu giải không đổi; không có bản PRE_RESTORE mới',
  }, async (c) => {
    const before = await names(S.m4);
    const preCount = (await custBackups(S.A.admin, S.customerId)).filter((b) => b.kind === 'PRE_RESTORE').length;
    S.proxy.intercept = async (req, body) => {
      if (req.method === 'GET' && /\/client\/v1\/backups\/[^/]+\/download$/.test(req.url)) {
        const r = await forward(req, body);
        return { status: r.status, body: { ...r.body, sha256: 'f'.repeat(64) } };
      }
      return null;
    };
    try {
      const rs = await S.m4.api.post(`/cloud/backups/${S.b1.id}/restore`, {});
      c.check(rs.status >= 400, 'Phải lỗi, nhận ' + rs.status);
      c.check(/sha256/i.test(rs.body?.message || ''), 'message: ' + rs.body?.message);
    } finally { S.proxy.intercept = null; }
    c.eq(JSON.stringify(await names(S.m4)), JSON.stringify(before), 'Dữ liệu');
    c.eq((await custBackups(S.A.admin, S.customerId)).filter((b) => b.kind === 'PRE_RESTORE').length, preCount, 'Số bản PRE_RESTORE');
  });

  t.test({
    id: 'BK-12', title: 'File tải về không phải bản sao lưu hợp lệ (không phải gzip/SQLite) → báo "Tệp sao lưu không hợp lệ"',
    kind: 'error', priority: 'P1',
    steps: ['Proxy trả URL tới file rác (sha256 khớp file rác)', 'POST restore'],
    expected: 'Lỗi "Tệp sao lưu không hợp lệ."; dữ liệu không đổi; app vẫn chạy',
  }, async (c) => {
    const before = await names(S.m4);
    const junk = Buffer.from('day khong phai file sao luu ' + tag);
    const origin = new URL(S.proxy.url).origin;
    S.proxy.intercept = async (req) => {
      if (req.url.startsWith('/__e2e/junk')) return { status: 200, body: junk.toString() };
      if (req.method === 'GET' && /\/client\/v1\/backups\/[^/]+\/download$/.test(req.url)) {
        return { status: 200, body: { url: origin + '/__e2e/junk', expiresIn: 60, sha256: sha256(junk), sizeBytes: junk.length } };
      }
      return null;
    };
    try {
      const rs = await S.m4.api.post(`/cloud/backups/${S.b1.id}/restore`, {});
      c.check(rs.status >= 400, 'Phải lỗi, nhận ' + rs.status);
      c.check(/không hợp lệ/i.test(rs.body?.message || ''), 'message: ' + rs.body?.message);
    } finally { S.proxy.intercept = null; }
    c.eq(JSON.stringify(await names(S.m4)), JSON.stringify(before), 'Dữ liệu');
  });

  t.test({
    id: 'BK-13', title: 'Máy chủ chưa cấu hình kho sao lưu → desktop khoá sao lưu đám mây với thông báo rõ',
    kind: 'error', priority: 'P1',
    steps: ['Proxy: heartbeat trả backup.enabled=false', 'GET /api/cloud/status', 'POST /api/cloud/backups', 'Proxy: POST /client/v1/backups trả 503 (khi heartbeat chưa kịp báo)'],
    expected: 'status.backupEnabled=false; sao lưu báo "Máy chủ chưa bật tính năng sao lưu đám mây."; với 503 → lỗi có thông báo, không treo backupBusy',
  }, async (c) => {
    S.proxy.intercept = async (req, body) => {
      if (req.method === 'POST' && /\/client\/v1\/heartbeat$/.test(req.url)) {
        const r = await forward(req, body);
        return { status: r.status, body: { ...r.body, backup: { ...(r.body.backup || {}), enabled: false } } };
      }
      return null;
    };
    try {
      await heartbeat(S.m4);
      c.eq((await cloud(S.m4)).backupEnabled, false, 'backupEnabled');
      const b = await S.m4.api.post('/cloud/backups', {});
      c.eq(b.body?.success, false, 'success');
      c.check(/chưa bật/i.test(b.body?.message || ''), 'message: ' + b.body?.message);
    } finally { S.proxy.intercept = null; }
    await heartbeat(S.m4);
    c.eq((await cloud(S.m4)).backupEnabled, true, 'bật lại sau heartbeat thường');
    S.proxy.intercept = async (req) => (req.method === 'POST' && /\/client\/v1\/backups$/.test(req.url)
      ? { status: 503, body: { statusCode: 503, message: 'Kho sao lưu chưa được cấu hình trên máy chủ', error: 'Service Unavailable' } } : null);
    try {
      const b2 = await S.m4.api.post('/cloud/backups', {});
      c.check(b2.status >= 400 && b2.body?.message, 'Phải lỗi có message, nhận ' + b2.status);
      c.note('Thông báo khi 503: ' + b2.body?.message);
    } finally { S.proxy.intercept = null; }
    c.eq((await cloud(S.m4)).backupBusy, null, 'backupBusy');
  });

  // ---- Hạn mức ----
  t.test({
    id: 'BK-14', title: 'SA hạ hạn mức của khách → bản mới tự xoá bản cũ nhất KHÔNG ghim, bản ghim giữ nguyên',
    kind: 'happy', priority: 'P0',
    steps: ['Admin ghim bản BK-02', 'SA PATCH /customers/:id {storageQuotaBytes ≈ bản ghim + 2,4 × bản lớn nhất}', 'Máy 1 sao lưu ngay'],
    expected: 'Sao lưu thành công, data.pruned không rỗng gồm bản cũ nhất không ghim; bản ghim còn; tổng dung lượng ≤ hạn mức; desktop hiển thị hạn mức mới',
  }, async (c) => {
    const pin = await be.patch(`/backups/${S.b1.id}`, { pinned: true }, { token: S.A.admin });
    c.eq(pin.body?.pinned, true, 'ghim');
    const items = await custBackups(S.A.admin, S.customerId);
    c.check(items.filter((b) => !b.pinned).length >= 3, 'Cần ≥3 bản không ghim, có ' + items.length);
    const maxSize = Math.max(...items.map((b) => b.sizeBytes));
    const quota = S.b1.sizeBytes + Math.ceil(maxSize * 2.4);
    const p = await be.patch(`/customers/${S.customerId}`, { storageQuotaBytes: quota }, { token: S.A.sa });
    c.check(p.status < 300, 'PATCH quota ' + p.status + ' ' + JSON.stringify(p.body).slice(0, 100));
    const oldestUnpinned = [...items].filter((b) => !b.pinned).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0];
    const r = await backupNow(S.m1, 'sau khi hạ hạn mức');
    c.eq(r.status, 200, 'HTTP ' + JSON.stringify(r.body).slice(0, 200));
    c.check((r.body.data.pruned || []).includes(oldestUnpinned.id), 'pruned: ' + JSON.stringify(r.body.data.pruned));
    const after = await custBackups(S.A.admin, S.customerId);
    c.check(after.some((b) => b.id === S.b1.id), 'Bản ghim bị xoá');
    const used = after.reduce((s, b) => s + b.sizeBytes, 0);
    c.check(used <= quota, `Tổng ${used} > hạn mức ${quota}`);
    await S.m1.api.get('/cloud/backups');
    c.eq((await cloud(S.m1)).quota?.quotaBytes, quota, 'quota trên desktop');
  });

  t.test({
    id: 'BK-15', title: 'Bản sao lưu lớn hơn hạn mức → lỗi 413 hiển thị rõ, không xoá bản nào',
    kind: 'error', priority: 'P0',
    steps: ['SA đặt storageQuotaBytes = 1000 byte', 'POST /api/cloud/backups', 'Trả hạn mức mặc định 300MB'],
    expected: 'HTTP 413, message "Bản sao lưu … MB vượt hạn mức … MB của tài khoản"; số bản trên backend không đổi; sau khi trả hạn mức sao lưu lại được',
  }, async (c) => {
    const before = (await custBackups(S.A.admin, S.customerId)).map((b) => b.id).sort();
    await be.patch(`/customers/${S.customerId}`, { storageQuotaBytes: 1000 }, { token: S.A.sa });
    try {
      const r = await backupNow(S.m1, 'quá lớn');
      c.eq(r.status, 413, 'HTTP');
      c.check(/vượt hạn mức/i.test(r.body?.message || ''), 'message: ' + r.body?.message);
      c.eq(JSON.stringify((await custBackups(S.A.admin, S.customerId)).map((b) => b.id).sort()), JSON.stringify(before), 'Danh sách bản');
    } finally {
      await be.patch(`/customers/${S.customerId}`, { storageQuotaBytes: DEFAULT_QUOTA }, { token: S.A.sa });
    }
    const ok = await backupNow(S.m1, 'hạn mức mặc định');
    c.eq(ok.status, 200, 'Sao lưu sau khi trả hạn mức');
  });

  t.test({
    id: 'BK-16', title: 'Thời điểm tạo bản sao lưu hiển thị đúng (createdAt khớp completedAt, không lệch múi giờ)',
    kind: 'error', priority: 'P2',
    steps: ['GET /api/cloud/backups', 'So createdAt với completedAt của bản vừa tạo (UI hiển thị createdAt)'],
    expected: 'Chênh lệch < 5 phút',
  }, async (c) => {
    const items = (await S.m1.api.get('/cloud/backups')).body?.data?.items || [];
    const b = items[0];
    const diff = Math.abs(Date.parse(b.completedAt) - Date.parse(b.createdAt));
    c.check(diff < 300000, `createdAt=${b.createdAt} completedAt=${b.completedAt} lệch ${(diff / 3600000).toFixed(1)} giờ – UI (CloudBackupSection.jsx:60,191) hiển thị createdAt nên giờ sao lưu sai`);
  });

  // ---- Sao lưu / khôi phục tại máy ----
  t.test({
    id: 'BK-17', title: 'Sao lưu tại máy: tải file .sqlite qua /api/sync/backup',
    kind: 'happy', priority: 'P1',
    steps: ['GET /api/sync/backup'],
    expected: 'HTTP 200, tên file DigiSports_Backup_*.sqlite, nội dung là SQLite hợp lệ chứa các giải hiện có',
  }, async (c) => {
    const r = await fetch(S.m1.base + '/api/sync/backup');
    c.eq(r.status, 200, 'HTTP');
    c.check(/DigiSports_Backup_.*\.sqlite/.test(r.headers.get('content-disposition') || ''), 'content-disposition: ' + r.headers.get('content-disposition'));
    const buf = Buffer.from(await r.arrayBuffer());
    c.eq(buf.subarray(0, 15).toString('latin1'), 'SQLite format 3', 'header');
    const f = path.join(S.m1.dataDir, 'local-backup.sqlite');
    fs.writeFileSync(f, buf);
    S.localBackupFile = f;
    const n = sqlite(f, 'SELECT COUNT(*) AS n FROM competition_dk').n;
    c.eq(n, (await listTournaments(S.m1)).length, 'Số giải trong file');
  });

  t.test({
    id: 'BK-18', title: 'File sao lưu tại máy không chứa mã thiết bị (deviceToken) – tránh lộ quyền truy cập đám mây khi gửi file cho người khác',
    kind: 'error', priority: 'P2',
    steps: ['Mở file từ BK-17', 'Đọc bảng client_session'],
    expected: 'Không có key deviceToken (bản đám mây đã xoá client_session, bản tại máy cũng nên như vậy)',
  }, async (c) => {
    c.check(S.localBackupFile, 'Thiếu file BK-17');
    const row = sqlite(S.localBackupFile, "SELECT COUNT(*) AS n FROM client_session WHERE key = 'deviceToken'");
    c.eq(row.n, 0, 'deviceToken có trong file sao lưu tại máy (sync.controller.js:568-597 sao chép nguyên CSDL)');
  });

  t.test({
    id: 'BK-19', title: 'Khôi phục tại máy bằng file KHÔNG phải SQLite → phải từ chối, CSDL hiện tại không bị ghi đè',
    kind: 'error', priority: 'P0',
    steps: ['Máy 5 có 1 giải', 'POST /api/sync/restore (multipart db_file = file văn bản)', 'Mở lại app'],
    expected: 'HTTP 400 "file không hợp lệ"; app không khởi động lại; giải vẫn còn',
  }, async (c) => {
    let m5 = await startMachine({ name: 'bk-m5', port: 6830 });
    await createTournament(m5, { sheet: `Giải M5 ${tag}` });
    const r = await postFile(m5, Buffer.from('khong phai sqlite ' + tag), 'hong.sqlite');
    const exited = await waitExit(m5, 6000);
    let header = '';
    try { header = fs.readFileSync(m5.dbPath).subarray(0, 15).toString('latin1'); } catch {}
    let survived = false;
    let restartErr = '';
    if (exited) {
      try {
        m5 = await restartMachine(m5);
        survived = (await names(m5)).includes(`Giải M5 ${tag}`);
      } catch (e) { restartErr = e.message.slice(0, 120); }
    } else survived = (await names(m5)).includes(`Giải M5 ${tag}`);
    await m5.stop();
    c.check(r.status === 400 && survived,
      `HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 100)}; app tự thoát=${exited}; header DB sau đó="${header}"; còn dữ liệu=${survived} ${restartErr} – sync.controller.js:599-627 ghi đè file CSDL không kiểm tra`);
  });

  t.test({
    id: 'BK-20', title: 'Khôi phục tại máy bằng file .sqlite của máy khác → giữ nguyên bản quyền & phiên đám mây của máy này',
    kind: 'error', priority: 'P1',
    steps: ['Máy 6 kích hoạt key riêng', 'POST /api/sync/restore với file sao lưu tại máy của máy 1 (BK-17)', 'Mở lại app', 'Đọc license_activation, deviceToken'],
    expected: 'Dữ liệu giải là của máy 1; license_activation vẫn là key/uuid của máy 6; deviceToken của máy 6 (không dùng token của máy 1) – giống quy tắc khôi phục đám mây',
  }, async (c) => {
    c.check(S.localBackupFile, 'Thiếu file BK-17');
    const k6 = await createKey(S.A.admin, { userEmail: S.email, maxComputers: 1 });
    let m6 = await startMachine({ name: 'bk-m6', port: 6823 });
    c.eq((await activate(m6, k6.licenseKey)).status, 200, 'Kích hoạt máy 6');
    const tok6 = sessionGet(m6, 'deviceToken');
    const r = await postFile(m6, fs.readFileSync(S.localBackupFile));
    c.eq(r.status, 200, 'HTTP restore ' + JSON.stringify(r.body).slice(0, 100));
    await waitExit(m6, 6000);
    m6 = await restartMachine(m6);
    const lic = sqlite(m6.dbPath, 'SELECT license_key, device_uuid FROM license_activation');
    const tok = sessionGet(m6, 'deviceToken');
    await m6.stop();
    c.check(lic?.license_key === k6.licenseKey && lic?.device_uuid === m6.deviceId && tok === tok6,
      `Sau khôi phục: license_key=${lic?.license_key === k6.licenseKey ? 'của máy 6' : 'của máy 1'}, device_uuid=${lic?.device_uuid}, deviceToken=${tok === tok6 ? 'của máy 6' : 'KHÁC (của máy 1)'} – /api/sync/restore chép đè toàn bộ file (sync.controller.js:619)`);
  });

  t.test({
    id: 'BK-21', title: 'Giao diện không còn dùng SFTP/Google Drive cũ; API trạng thái Drive không lộ bí mật',
    kind: 'happy', priority: 'P2',
    steps: ['Quét mã giao diện app/ tìm gọi /api/sync/ftp, /api/sync/cloud', 'DataSync.jsx không render BackupSection (FTP)', 'GET /api/sync/cloud/status'],
    expected: 'Không có lời gọi; BackupSection không được dùng; phản hồi không chứa private_key / client_secret / password',
  }, async (c) => {
    const out = (() => { try { return execFileSync('grep', ['-rnE', 'sync/ftp|sync/cloud/', 'app/views', 'app/components', 'app/common', 'app/config/hooks'], { cwd: DESKTOP_REPO, encoding: 'utf8' }); } catch { return ''; } })();
    c.eq(out.trim(), '', 'Giao diện còn gọi API cũ');
    const ds = fs.readFileSync(path.join(DESKTOP_REPO, 'app/views/Management/DataSync/DataSync.jsx'), 'utf8');
    c.check(!/<BackupSection\b/.test(ds), 'DataSync.jsx vẫn render BackupSection (FTP)');
    const r = await fetch(S.m1.base + '/api/sync/cloud/status');
    const text = await r.text();
    c.check(!/private_key|client_secret|password/i.test(text), 'Phản hồi lộ bí mật: ' + text.slice(0, 120));
  });

  t.test({
    id: 'BK-22', title: 'Bản cài không mang theo mật khẩu SFTP / khoá Google service account của hệ thống sao lưu cũ',
    kind: 'error', priority: 'P1',
    steps: ['git ls-files server/google-api', 'Kiểm tra package.json build.files có loại trừ server/google-api'],
    expected: 'Không có file thông tin đăng nhập trong repo/bản build (SFTP dùng chung cho mọi khách → ai có bản cài đều đọc được sao lưu của người khác)',
  }, async (c) => {
    const tracked = execFileSync('git', ['ls-files', 'server/google-api'], { cwd: DESKTOP_REPO, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    const secrets = tracked.filter((f) => {
      try { return /"password"|private_key|client_secret/.test(fs.readFileSync(path.join(DESKTOP_REPO, f), 'utf8')); } catch { return false; }
    });
    const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP_REPO, 'package.json'), 'utf8'));
    const excluded = JSON.stringify(pkg.build?.files || []).includes('google-api');
    c.check(secrets.length === 0 || excluded, `File chứa bí mật được commit & đóng gói (build.files "**/*"): ${secrets.join(', ')}`);
  });
});
