// Đồng bộ dữ liệu giải qua LAN giữa 2 máy desktop (cơ chế staging của server/routes/sync.routes.js):
// Máy gửi: GET /api/sync/export → POST <máy nhận>/api/sync/import-staging (từng phần 100 bản ghi, mỗi phần 1 session)
// Máy nhận: GET /api/sync/staging/sessions → (PUT /staging/:id/mapping) → POST /staging/:sessionId/apply
import fs from 'node:fs';
import path from 'node:path';
import { defineSuite } from '../lib/harness.mjs';
import { DESKTOP_REPO } from '../lib/env.mjs';
import { createAdminWithPool, createKey, runTag } from '../lib/be.mjs';
import { startMachine, activate, sqlite, sessionGet, createTournament, listTournaments, sampleDK, deadPort } from '../lib/cloud-helpers.mjs';

const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const bySheet = async (d, sheet) => (await listTournaments(d)).filter((x) => x.sheet_name === sheet);
const matchesOf = async (d, dkId) => (await d.api.get(`/competition-match/by-dk/${dkId}`)).body?.data || [];
const teamsOf = async (d, dkId) => (await d.api.get(`/competition-match-team/by-dk/${dkId}`)).body?.data || [];
let seq = 0;
const sid = (p = 'sync') => `${p}_${Date.now()}_${++seq}_e2e`;

/** Gửi các bản ghi của 1 bảng từ máy A sang máy B giống handleSendToManualServer (useDataSync.js) */
async function send(A, B, table, filter = () => true) {
  const ex = await A.api.get(`/sync/export?tables=${table}`);
  if (!ex.body?.success) throw new Error('export lỗi ' + ex.status);
  const rows = (ex.body.data[table] || []).filter(filter);
  const sessions = [];
  for (let i = 0; i < rows.length; i += 100) {
    const session_id = sid();
    const r = await B.api.post('/sync/import-staging', { table, data: rows.slice(i, i + 100), session_id, source_ip: '10.0.0.11' });
    if (r.status !== 200) throw new Error('import-staging HTTP ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 120));
    sessions.push(session_id);
  }
  return { rows, sessions };
}
const applyAll = async (B, sessions) => {
  const out = [];
  for (const s of sessions) out.push((await B.api.post(`/sync/staging/${s}/apply`, {})).body);
  return out;
};
const sessionRow = async (B, s) => ((await B.api.get('/sync/staging/sessions')).body?.data || []).find((x) => x.session_id === s);

export default defineSuite({ id: 'sync', area: '70-sync', title: 'Đồng bộ dữ liệu giải giữa 2 máy (LAN)' }, async (t) => {
  const S = t.state;
  const tag = runTag();
  S.dk = `DK ${tag}`;
  S.dol = `DOL ${tag}`;
  S.A = await startMachine({ name: 'syn-a', port: 6831 });
  S.B = await startMachine({ name: 'syn-b', port: 6832 });
  // Máy A: 1 giải đối kháng (3 trận) + 1 nội dung quyền đơn luyện (2 VĐV)
  const dk = await createTournament(S.A, { sheet: S.dk, rows: 3 });
  S.aDkId = dk.id;
  const m = await S.A.api.post('/competition-match/bulk', {
    matches: sampleDK(3, S.dk).slice(1).map((r, i) => ({ competition_dk_id: dk.id, match_no: r[0], row_index: i, red_name: r[3], red_team: r[4], blue_name: r[6], blue_team: r[7], match_name: r[1], match_type: r[2] })),
  });
  if (!m.body?.success) throw new Error('Tạo trận lỗi ' + JSON.stringify(m.body).slice(0, 100));
  const dolData = [['DOL', 'STT', 'Tên', 'Đơn vị', 'Nội dung'], [1, '', `VĐV Q1 ${tag}`, 'CLB BTA 1', 'Đơn luyện nam'], [2, '', `VĐV Q2 ${tag}`, 'CLB BTA 2', 'Đơn luyện nam']];
  const dol = await S.A.api.post('/competition-dk', { sheet_name: S.dol, file_name: 'quyen.xlsx', data: dolData });
  S.aDolId = dol.body.data.id;
  const tm = await S.A.api.post('/competition-match-team/bulk', {
    teams: [1, 2].map((i) => ({ competition_dk_id: S.aDolId, match_no: String(i), row_index: i - 1, match_name: 'Đơn luyện nam', match_type: 'DOL', team_name: `CLB BTA ${i}`, athletes: [{ name: `VĐV Q${i} ${tag}`, unit: `CLB BTA ${i}` }] })),
  });
  if (!tm.body?.success) throw new Error('Tạo đội quyền lỗi ' + JSON.stringify(tm.body).slice(0, 100));

  t.test({
    id: 'SYN-01', title: 'Kết nối máy đích và liệt kê bảng có thể đồng bộ',
    kind: 'happy', priority: 'P0',
    steps: ['Máy A gọi GET <máy B>/api/sync/local-ip (như nút "Kết nối")', 'Máy A GET /api/sync/tables, /api/sync/metadata'],
    expected: 'local-ip success=true có ip; bảng đồng bộ = competition_dk, competition_match_team; metadata competition_dk.count = 2',
  }, async (c) => {
    const ip = await S.B.api.get('/sync/local-ip');
    c.eq(ip.body?.success, true, 'local-ip');
    c.check(ip.body.data?.ip, 'Thiếu ip');
    const tb = (await S.A.api.get('/sync/tables')).body?.data || [];
    c.eq(JSON.stringify(tb.map((x) => x.name).sort()), JSON.stringify(['competition_dk', 'competition_match_team']), 'Bảng đồng bộ');
    const md = (await S.A.api.get('/sync/metadata')).body?.data || {};
    c.eq(md.competition_dk?.count, 2, 'metadata competition_dk');
  });

  t.test({
    id: 'SYN-02', title: 'Gửi giải đối kháng A → B, B duyệt phiên staging → có giải + danh sách trận',
    kind: 'happy', priority: 'P0',
    steps: ['A export competition_dk (chọn giải đối kháng) → POST B/api/sync/import-staging', 'B GET /api/sync/staging/sessions', 'B POST /api/sync/staging/:session/apply'],
    expected: 'B thấy phiên chờ duyệt (pending=1, source_ip máy A); sau khi áp dụng có đúng 1 giải cùng tên/dữ liệu và 3 trận; phiên chuyển approved',
  }, async (c) => {
    const { sessions } = await send(S.A, S.B, 'competition_dk', (r) => r.sheet_name === S.dk);
    c.eq(sessions.length, 1, 'Số phiên');
    const s0 = await sessionRow(S.B, sessions[0]);
    c.eq(s0?.pending_count, 1, 'pending');
    c.eq(s0?.source_ip, '10.0.0.11', 'source_ip');
    const res = (await applyAll(S.B, sessions))[0];
    S.applyDk = res;
    c.eq(res?.success, true, 'apply');
    c.eq((res.data.errors || []).length, 0, 'errors: ' + JSON.stringify(res.data.errors));
    const onB = await bySheet(S.B, S.dk);
    c.eq(onB.length, 1, 'Số giải trên B');
    c.eq(JSON.stringify(parse(onB[0].data)), JSON.stringify(sampleDK(3, S.dk)), 'Dữ liệu giải');
    c.eq((await matchesOf(S.B, onB[0].id)).length, 3, 'Số trận trên B');
    c.eq((await sessionRow(S.B, sessions[0]))?.approved_count, 1, 'approved');
  });

  t.test({
    id: 'SYN-03', title: 'Kết quả áp dụng báo đúng số bản ghi đã thêm',
    kind: 'error', priority: 'P2',
    steps: ['(Tiếp SYN-02) đọc thông báo/kết quả apply'],
    expected: 'inserted ≥ 1, thông báo "Đã áp dụng: 1 thêm mới…" (người dùng thấy số liệu đúng)',
  }, async (c) => {
    const d = S.applyDk?.data;
    c.check(d, 'Thiếu kết quả SYN-02');
    c.check(d.inserted + d.updated >= 1, `Kết quả: "${S.applyDk.message}" – nhánh thêm giải đối kháng/quyền không tăng results.inserted (server/services/sync/index.js:1229-1289, 1334-1461)`);
  });

  t.test({
    id: 'SYN-04', title: 'Gửi nội dung Quyền (đơn luyện) A → B → đúng 1 nội dung và đúng số VĐV, không nhân đôi',
    kind: 'error', priority: 'P0',
    steps: ['A gửi bản ghi competition_dk loại DOL (2 VĐV)', 'B áp dụng phiên', 'Đếm giải và đội trên B'],
    expected: 'B có đúng 1 nội dung, 2 đội/VĐV',
  }, async (c) => {
    const { sessions } = await send(S.A, S.B, 'competition_dk', (r) => r.sheet_name === S.dol);
    await applyAll(S.B, sessions);
    const onB = await bySheet(S.B, S.dol);
    let teams = 0;
    for (const x of onB) teams += (await teamsOf(S.B, x.id)).length;
    c.check(onB.length === 1 && teams === 2,
      `B có ${onB.length} nội dung "${S.dol}" và ${teams} đội – khối xử lý trong applyStagingChanges bị lặp 2 lần (server/services/sync/index.js:1178-1628 và 1630-2078 chạy liên tiếp)`);
  });

  t.test({
    id: 'SYN-05', title: 'Đồng bộ bảng "Danh sách Quyền/Võ Nhạc" (competition_match_team) như UI cho chọn',
    kind: 'error', priority: 'P1',
    steps: ['A export competition_match_team → B import-staging', 'B áp dụng phiên'],
    expected: 'Áp dụng không lỗi, phiên approved, các đội có trên B',
  }, async (c) => {
    const { sessions } = await send(S.A, S.B, 'competition_match_team', (r) => r.competition_dk_id === S.aDolId);
    const res = (await applyAll(S.B, sessions))[0];
    const errs = res?.data?.errors || [];
    c.check(errs.length === 0, `Lỗi khi áp dụng: ${JSON.stringify(errs).slice(0, 160)} – JSON.parse(record_data.data) với bản ghi không có cột data (server/services/sync/index.js:1227)`);
    c.eq((await sessionRow(S.B, sessions[0]))?.pending_count, 0, 'pending');
  });

  t.test({
    id: 'SYN-06', title: 'Gửi lại cùng giải (trùng) khi máy nhận đã sửa giải đó → không nhân bản, bản mới từ máy gửi được áp dụng',
    kind: 'happy', priority: 'P1',
    steps: ['B sửa giải (PUT /api/competition-dk/:id)', 'A gửi lại giải đối kháng (mặc định "thêm mới")', 'B áp dụng'],
    expected: 'B vẫn chỉ có 1 giải cùng tên, dữ liệu = bản của A, 3 trận',
  }, async (c) => {
    const onB = (await bySheet(S.B, S.dk))[0];
    await S.B.api.put(`/competition-dk/${onB.id}`, { sheet_name: S.dk, file_name: 'e2e.xlsx', data: sampleDK(5, 'B sửa') });
    const { sessions } = await send(S.A, S.B, 'competition_dk', (r) => r.sheet_name === S.dk);
    await applyAll(S.B, sessions);
    const after = await bySheet(S.B, S.dk);
    c.eq(after.length, 1, 'Số giải trùng tên');
    c.eq(JSON.stringify(parse(after[0].data)), JSON.stringify(sampleDK(3, S.dk)), 'Dữ liệu');
    c.eq((await matchesOf(S.B, after[0].id)).length, 3, 'Số trận');
  });

  t.test({
    id: 'SYN-07', title: 'Ghép vào giải có sẵn (mapping "cập nhật") → giải cập nhật, danh sách trận dựng lại đủ',
    kind: 'error', priority: 'P0',
    steps: ['A sửa giải thành 4 trận và gửi', 'B PUT /api/sync/staging/:id/mapping {mapping_to_id: giải trên B, action: update}', 'B áp dụng'],
    expected: 'Áp dụng không lỗi; giải trên B có 4 trận mới; không mất danh sách trận',
  }, async (c) => {
    await S.A.api.put(`/competition-dk/${S.aDkId}`, { sheet_name: S.dk, file_name: 'e2e.xlsx', data: sampleDK(4, S.dk) });
    const target = (await bySheet(S.B, S.dk))[0];
    const { sessions } = await send(S.A, S.B, 'competition_dk', (r) => r.sheet_name === S.dk);
    const st = (await S.B.api.get(`/sync/staging/${sessions[0]}`)).body?.data || [];
    const mp = await S.B.api.put(`/sync/staging/${st[0].id}/mapping`, { mapping_to_id: target.id, action: 'update' });
    c.eq(mp.body?.success, true, 'mapping');
    const res = (await applyAll(S.B, sessions))[0];
    const after = await bySheet(S.B, S.dk);
    const nMatch = after[0] ? (await matchesOf(S.B, after[0].id)).length : 0;
    c.check((res?.data?.errors || []).length === 0 && nMatch === 4,
      `errors=${JSON.stringify(res?.data?.errors)}; số trận trên B=${nMatch} – nhánh "update" dùng biến competition_dk_id chưa khai báo (server/services/sync/index.js:1307/1321) sau khi đã xoá trận → mất danh sách trận`);
  });

  t.test({
    id: 'SYN-08', title: 'Gửi từng dòng (trận) đã chọn của giải đối kháng → máy nhận cập nhật đúng dòng, phiên hoàn tất',
    kind: 'error', priority: 'P1',
    steps: ['B có sẵn giải (đồng bộ lại bản đầy đủ)', 'A gửi body partial_rows như handleSyncSelectedDataRows (dòng 2 đổi tên VĐV đỏ, kèm match_detail)', 'B áp dụng'],
    expected: 'Dòng 2 trên B đổi tên; kết quả apply không có lỗi; phiên chuyển approved',
  }, async (c) => {
    const full = await send(S.A, S.B, 'competition_dk', (r) => r.sheet_name === S.dk);
    await applyAll(S.B, full.sessions);
    const rec = (await bySheet(S.A, S.dk))[0];
    const row = [2, 'Nam 42kg', 'Vòng loại', `ĐỎ SỬA ${tag}`, 'CLB BTA A2', '', `${S.dk} Xanh 2`, 'CLB BTA B2'];
    const md = (await matchesOf(S.A, rec.id)).filter((x) => x.row_index + 1 === 2);
    const session_id = `sync_rows_${Date.now()}_${rec.id}`;
    const payload = { sheet_name: rec.sheet_name, file_name: rec.file_name, file_type: 'DK', items: [row], match_detail: md };
    const r = await S.B.api.post('/sync/import-staging', { table: 'competition_dk', session_id, source_ip: '10.0.0.11', partial_rows: true, data: payload, meta: { ...payload, type: 'partial_rows', ids: [2] } });
    c.eq(r.status, 200, 'import-staging');
    const res = (await applyAll(S.B, [session_id]))[0];
    const onB = (await bySheet(S.B, S.dk))[0];
    c.eq(parse(onB.data)[2]?.[3], `ĐỎ SỬA ${tag}`, 'Dòng 2 trên B');
    const sr = await sessionRow(S.B, session_id);
    c.check((res?.data?.errors || []).length === 0 && sr?.pending_count === 0,
      `errors=${JSON.stringify(res?.data?.errors)}, pending=${sr?.pending_count} – khối lặp (server/services/sync/index.js:1636-1641) đòi meta.record_id nên báo lỗi và phiên không được duyệt`);
  });

  t.test({
    id: 'SYN-09', title: 'Giao diện "gửi dòng đã chọn" của giải đối kháng gửi tới MÁY ĐÍCH (không gọi cứng localhost:6789)',
    kind: 'error', priority: 'P0',
    steps: ['Đọc app/views/Management/DataSync/hooks/useDataSync.js (handleSyncSelectedDataRows, nhánh đối kháng)'],
    expected: 'Lời gọi import-staging dùng manualServerInfo.url như nhánh Quyền',
  }, async (c) => {
    const file = path.join(DESKTOP_REPO, 'app/views/Management/DataSync/hooks/useDataSync.js');
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    const bad = lines.map((l, i) => ({ l: l.trim(), n: i + 1 })).filter((x) => !x.l.startsWith('//') && /axios\.post\(`http:\/\/localhost:6789\/api\/sync\/import-staging`/.test(x.l));
    c.check(bad.length === 0, `Gửi tới localhost thay vì máy đích: useDataSync.js:${bad.map((x) => x.n).join(',')} → dữ liệu đối kháng được "đồng bộ" vào chính máy gửi`);
  });

  t.test({
    id: 'SYN-10', title: 'Máy đích không chạy → máy gửi nhận lỗi kết nối, không tạo dữ liệu dở dang ở máy gửi',
    kind: 'error', priority: 'P1',
    steps: ['POST import-staging tới cổng không có máy nào nghe', 'Kiểm tra staging của máy A'],
    expected: 'Lỗi kết nối (ECONNREFUSED) để UI báo "Không kết nối được"; staging máy A không đổi',
  }, async (c) => {
    const before = ((await S.A.api.get('/sync/staging/sessions')).body?.data || []).length;
    const port = await deadPort();
    let err = null;
    try { await fetch(`http://127.0.0.1:${port}/api/sync/local-ip`, { signal: AbortSignal.timeout(5000) }); } catch (e) { err = e; }
    c.check(err, 'Phải lỗi kết nối');
    c.eq(((await S.A.api.get('/sync/staging/sessions')).body?.data || []).length, before, 'staging máy A');
  });

  t.test({
    id: 'SYN-11', title: 'Payload sai gửi vào import-staging → từ chối 400, không ghi rác vào staging',
    kind: 'error', priority: 'P2',
    steps: ['Thiếu session_id', 'Thiếu table', 'data là chuỗi "abc" (không phải mảng)'],
    expected: 'Cả 3 trả 400; không có phiên mới',
  }, async (c) => {
    const r1 = await S.B.api.post('/sync/import-staging', { table: 'competition_dk', data: [] });
    c.eq(r1.status, 400, 'thiếu session_id');
    const r2 = await S.B.api.post('/sync/import-staging', { data: [{}], session_id: sid() });
    c.eq(r2.status, 400, 'thiếu table');
    const s3 = sid('bad');
    const r3 = await S.B.api.post('/sync/import-staging', { table: 'competition_dk', data: 'abc', session_id: s3 });
    const row = await sessionRow(S.B, s3);
    await S.B.api.del(`/sync/staging/${s3}`);
    c.check(r3.status === 400 && !row, `data="abc" → HTTP ${r3.status}, lưu ${row?.total_records || 0} bản ghi rác (sync.controller.js:383-395 không kiểm tra kiểu data)`);
  });

  t.test({
    id: 'SYN-12', title: 'Bỏ qua bản ghi (mapping "skip") và xoá phiên staging',
    kind: 'happy', priority: 'P2',
    steps: ['A gửi giải mới', 'B đặt mapping action=skip rồi áp dụng', 'B DELETE /api/sync/staging/:session'],
    expected: 'Giải không được tạo trên B, skipped ≥ 1; phiên bị xoá khỏi danh sách',
  }, async (c) => {
    const sheet = `Bỏ qua ${tag}`;
    await createTournament(S.A, { sheet });
    const { sessions } = await send(S.A, S.B, 'competition_dk', (r) => r.sheet_name === sheet);
    const st = (await S.B.api.get(`/sync/staging/${sessions[0]}`)).body?.data || [];
    await S.B.api.put(`/sync/staging/${st[0].id}/mapping`, { mapping_to_id: null, action: 'skip' });
    const res = (await applyAll(S.B, sessions))[0];
    c.check(res.data.skipped >= 1, 'skipped=' + res.data.skipped);
    c.eq((await bySheet(S.B, sheet)).length, 0, 'Giải bị bỏ qua vẫn được tạo');
    await S.B.api.del(`/sync/staging/${sessions[0]}`);
    c.check(!(await sessionRow(S.B, sessions[0])), 'Phiên chưa bị xoá');
  });

  // ---- Bảo mật API đồng bộ (không xác thực, mở cho cả mạng LAN) ----
  t.test({
    id: 'SYN-13', title: 'API đồng bộ không cho máy khác trong LAN đọc mã thiết bị (deviceToken) / bảng phiên đám mây',
    kind: 'error', priority: 'P1',
    steps: ['Máy A kích hoạt bản quyền', 'Máy khác gọi GET A/api/sync/records/client_session'],
    expected: 'Bị từ chối (403/404) hoặc không chứa deviceToken',
  }, async (c) => {
    const adm = await createAdminWithPool('syn' + tag, { computers: 5, phones: 10 });
    const k = await createKey(adm.admin, { userEmail: `e2e-syn-${tag}@test.local` });
    c.eq((await activate(S.A, k.licenseKey)).status, 200, 'Kích hoạt A');
    const tok = sessionGet(S.A, 'deviceToken');
    c.check(tok, 'A chưa có deviceToken');
    const r = await fetch(S.A.base + '/api/sync/records/client_session');
    const text = await r.text();
    c.check(!text.includes(tok), `HTTP ${r.status} trả về deviceToken – getTableRecords đọc mọi bảng (server/services/sync/index.js:306-341)`);
  });

  t.test({
    id: 'SYN-14', title: 'API đồng bộ không cho ghi vào bảng bản quyền (chèn license giả qua /api/sync/import)',
    kind: 'error', priority: 'P0',
    steps: ['Máy B chưa kích hoạt', 'POST B/api/sync/import {table: license_activation, data: [license giả hết hạn 2099], strategy: skip}', 'GET B/api/license/status, điện thoại check-active'],
    expected: 'Bị từ chối (400/403), B vẫn "cần kích hoạt"; điện thoại active=false',
  }, async (c) => {
    c.eq((await S.B.api.get('/license/status')).body?.data?.valid, false, 'B ban đầu chưa kích hoạt');
    const fake = { license_key: `FAKE-${tag}`, device_uuid: S.B.deviceId, activation_date: '2026-01-01', expiration_date: '2099-01-01', status: 'active', package_name: 'ENTERPRISE', max_devices: 99, features: '{}' };
    const r = await S.B.api.post('/sync/import', { table: 'license_activation', data: [fake], strategy: 'skip' });
    const st = (await S.B.api.get('/license/status')).body?.data || {};
    const ca = (await S.B.api.post('/config/client/check-active', { device_id: 'PH-FAKE' })).body?.data || {};
    c.check(r.status >= 400 && !st.valid && !ca.active,
      `import HTTP ${r.status} ${JSON.stringify(r.body?.data || r.body).slice(0, 80)}; sau đó license valid=${st.valid}, check-active=${ca.active} – importData nhận mọi bảng (server/services/sync/index.js:429-438); key giả bị backend trả 404 → rơi về kiểm tra offline`);
  });

  t.test({
    id: 'SYN-15', title: 'API dọn CSDL không cho xoá bảng bản quyền / phiên đám mây',
    kind: 'error', priority: 'P1',
    steps: ['Máy C (thử) POST /api/sync/delete-tables {tables: [license_activation, client_session]}', 'GET /api/license/status'],
    expected: 'Hai bảng nằm trong failed (bảng được bảo vệ); /api/license/status vẫn trả 200',
  }, async (c) => {
    const C = await startMachine({ name: 'syn-c', port: 6833 });
    try {
      const r = await C.api.post('/sync/delete-tables', { tables: ['license_activation', 'client_session'] });
      const dropped = r.body?.data?.success || [];
      const st = await C.api.get('/license/status');
      c.check(dropped.length === 0 && st.status === 200,
        `Đã xoá: ${JSON.stringify(dropped)}; /license/status → HTTP ${st.status} – protectedTables chỉ có competition_dk, competition_match_team (server/services/sync/index.js:10-24)`);
    } finally { await C.stop(); }
  });
});
