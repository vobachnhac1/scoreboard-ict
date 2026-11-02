// Chuẩn bị giải qua API desktop: cấu hình hệ thống, nhập Excel (Đối kháng/Quyền/Võ nhạc/Giám định),
// trận đấu, đội thi, trọng tài, sửa/xoá + các case lỗi đầu vào.
// Ghi chú: các API này không yêu cầu license (server không chặn) nên suite không kích hoạt bản quyền.
import path from 'node:path';
import { defineSuite } from '../lib/harness.mjs';
import { startDesktop } from '../lib/desktop.mjs';
import { http } from '../lib/http.mjs';
import { SAMPLE_CONFIG, SAMPLE_SHEETS, writeWorkbook, readWorkbookLikeRenderer, importSheet } from '../lib/tournament.mjs';
import readXlsxFile, { readSheetNames } from 'read-excel-file/node';

const ok = (r) => r.status >= 200 && r.status < 300 && r.body?.success !== false;

export default defineSuite({ id: 'setup', area: '20-setup', title: 'Chuẩn bị giải (cấu hình, nhập Excel, trận đấu)' }, async (t) => {
  const d = await startDesktop({ name: 'setup', port: 6810 });
  const api = d.api;
  const S = t.state;
  const getCfg = async () => (await api.post('/config/get-config-system', {})).body?.data || {};

  // ---------------- Cấu hình hệ thống ----------------
  t.test({
    id: 'SET-01', title: 'Lưu cấu hình giải (tên giải, hệ điểm, số giám định, thời gian hiệp…) và đọc lại đúng kiểu', kind: 'happy', priority: 'P0',
    steps: ['POST /api/config/update-config-system với body như màn Cấu hình hệ thống gửi', 'POST /api/config/get-config-system'],
    expected: 'Trả success; đọc lại: tên giải/mô tả là chuỗi, số giám định=3, hệ điểm=3, thời gian thi đấu=90, thời gian tính điểm=1000 (ms) là số',
  }, async (c) => {
    const r = await api.post('/config/update-config-system', SAMPLE_CONFIG);
    c.check(ok(r) && r.body.data === true, 'Cập nhật cấu hình lỗi: ' + JSON.stringify(r.body));
    const cfg = await getCfg();
    c.eq(cfg.ten_giai_dau, SAMPLE_CONFIG.ten_giai_dau, 'Tên giải');
    c.eq(cfg.mo_ta_giai_dau, SAMPLE_CONFIG.mo_ta_giai_dau, 'Mô tả');
    c.eq(cfg.so_giam_dinh, 3, 'Số giám định');
    c.eq(cfg.he_diem, 3, 'Hệ điểm');
    c.eq(cfg.thoi_gian_thi_dau, 90, 'Thời gian hiệp');
    c.eq(cfg.thoi_gian_tinh_diem, 1000, 'Thời gian tính điểm');
    c.eq(cfg.keyboard_mode, 'default', 'Chế độ bàn phím');
  });

  t.test({
    id: 'SET-02', title: 'Trường mảng/đối tượng (ẩn trường, tuỳ chọn cho phép) lưu và đọc lại nguyên cấu trúc', kind: 'happy', priority: 'P2',
    steps: ['Cập nhật hiddenFields=["bo_mon"], allowedOptions={"so_giam_dinh":["3","5"]}', 'Đọc lại cấu hình'],
    expected: 'hiddenFields là mảng, allowedOptions là object giống lúc lưu',
  }, async (c) => {
    await api.post('/config/update-config-system', { hiddenFields: ['bo_mon'], allowedOptions: { so_giam_dinh: ['3', '5'] } });
    const cfg = await getCfg();
    c.check(Array.isArray(cfg.hiddenFields) && cfg.hiddenFields[0] === 'bo_mon', 'hiddenFields: ' + JSON.stringify(cfg.hiddenFields));
    c.check(JSON.stringify(cfg.allowedOptions) === JSON.stringify({ so_giam_dinh: ['3', '5'] }), 'allowedOptions: ' + JSON.stringify(cfg.allowedOptions));
    await api.post('/config/update-config-system', { hiddenFields: [], allowedOptions: {} });
  });

  t.test({
    id: 'SET-03', title: 'Điện thoại giám định lấy cấu hình rút gọn (client/get-config-system)', kind: 'happy', priority: 'P1',
    steps: ['POST /api/config/client/get-config-system'],
    expected: 'Chỉ trả tên giải, mô tả, hệ điểm, thời gian tính điểm, hình thức quyền/đối kháng; giá trị khớp cấu hình vừa lưu; không lộ các khoá khác',
  }, async (c) => {
    const r = await api.post('/config/client/get-config-system', {});
    const data = r.body?.data || {};
    c.eq(data.ten_giai_dau, SAMPLE_CONFIG.ten_giai_dau, 'Tên giải');
    c.eq(data.he_diem, 3, 'Hệ điểm');
    c.eq(data.thoi_gian_tinh_diem, 1000, 'Thời gian tính điểm');
    const extra = Object.keys(data).filter((k) => !['thoi_gian_tinh_diem', 'he_diem', 'cau_hinh_hinh_thuc_quyen', 'cau_hinh_hinh_thuc_doikhang', 'ten_giai_dau', 'mo_ta_giai_dau'].includes(k));
    c.check(extra.length === 0, 'Lộ khoá không cần: ' + extra.join(','));
  });

  t.test({
    id: 'SET-04', title: 'Cấu hình giá trị sai (thời gian tính điểm âm/không phải số, số giám định không hợp lệ) bị từ chối', kind: 'error', priority: 'P2',
    steps: ['Cập nhật thoi_gian_tinh_diem="-5"', 'Cập nhật so_giam_dinh="abc"', 'Đọc lại cấu hình'],
    expected: 'API báo lỗi (4xx hoặc success=false) và giữ giá trị cũ (1000 ms, 3 giám định) – tránh làm hỏng cửa sổ tính điểm/đồng thuận giám định',
  }, async (c) => {
    const r1 = await api.post('/config/update-config-system', { thoi_gian_tinh_diem: '-5' });
    const r2 = await api.post('/config/update-config-system', { so_giam_dinh: 'abc' });
    const cfg = await getCfg();
    // khôi phục cho các case sau
    await api.post('/config/update-config-system', { thoi_gian_tinh_diem: '1000', so_giam_dinh: '3' });
    c.check(!ok(r1) || r1.body?.data === false, `thoi_gian_tinh_diem=-5 được chấp nhận (HTTP ${r1.status}, data=${r1.body?.data}); đọc lại = ${cfg.thoi_gian_tinh_diem}`);
    c.check(!ok(r2) || r2.body?.data === false, `so_giam_dinh="abc" được chấp nhận (HTTP ${r2.status}); đọc lại = ${JSON.stringify(cfg.so_giam_dinh)}`);
  });

  // ---------------- Nhập Excel ----------------
  t.test({
    id: 'SET-05', title: 'File Excel mẫu của app (/exports/FILE_DIGISPORTS_TEMPLATE.xlsx) tải được và đúng định dạng', kind: 'happy', priority: 'P2',
    steps: ['GET /exports/FILE_DIGISPORTS_TEMPLATE.xlsx', 'Đọc bằng read-excel-file như renderer'],
    expected: 'HTTP 200; có sheet DK/DOL/SOL/VON/REF với ô A1 đúng mã nội dung',
  }, async (c) => {
    const res = await fetch(d.base + '/exports/FILE_DIGISPORTS_TEMPLATE.xlsx');
    c.eq(res.status, 200, 'Tải file mẫu');
    const file = path.join(d.dataDir, 'template.xlsx');
    (await import('node:fs')).writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    const names = await readSheetNames(file);
    const kinds = new Set();
    for (const n of names) { const rows = await readXlsxFile(file, { sheet: n }); kinds.add(String(rows?.[0]?.[0] || '').toUpperCase()); }
    for (const k of ['DK', 'DOL', 'SOL', 'VON', 'REF']) c.check(kinds.has(k), 'Thiếu sheet loại ' + k);
  });

  t.test({
    id: 'SET-06', title: 'Nhập Excel giải (Đối kháng, Quyền đơn, Song luyện, Võ nhạc, Giám định) như màn Quản lý thi đấu', kind: 'happy', priority: 'P0',
    steps: ['Tạo file xlsx (exceljs) gồm sheet DK, DOL, SOL, VON, REF, SKIP', 'Đọc bằng read-excel-file như renderer, bỏ sheet SKIP', 'Gọi API theo ô A1: competition-dk + competition-match/bulk | competition-match-team/bulk | referees/bulk'],
    expected: 'Mọi API thành công; sheet SKIP không được nhập; tạo 3 trận ĐK, 2 đội DOL, 2 đội SOL, 1 đội VON, 2 giám định',
  }, async (c) => {
    const file = await writeWorkbook(path.join(d.dataDir, 'giai-e2e.xlsx'));
    const sheets = await readWorkbookLikeRenderer(file);
    c.check(!sheets.some((s) => s.name.includes('SKIP')), 'Sheet SKIP không được bỏ qua');
    S.sheets = {};
    for (const s of sheets) S.sheets[s.rows[0][0]] = { name: s.name, rows: s.rows, ...(await importSheet(api, s.name, s.rows, 'giai-e2e.xlsx')) };
    c.eq(S.sheets.DK?.count, 3, 'Số trận ĐK');
    c.eq(S.sheets.DOL?.count, 2, 'Số đội DOL');
    c.eq(S.sheets.SOL?.count, 2, 'Số đội SOL');
    c.eq(S.sheets.VON?.count, 1, 'Số đội VON');
    c.eq(S.sheets.REF?.count, 2, 'Số giám định');
    for (const k of ['DOL', 'SOL', 'VON']) c.check(!(S.sheets[k].errors || []).length, `Lỗi tạo đội ${k}: ` + JSON.stringify(S.sheets[k].errors));
  });

  t.test({
    id: 'SET-07', title: 'Danh sách nội dung và dữ liệu sheet đọc lại khớp file Excel', kind: 'happy', priority: 'P1',
    steps: ['GET /api/competition-dk', 'GET /api/competition-dk/:id cho sheet ĐK'],
    expected: 'Có đủ 4 nội dung vừa nhập; data (mảng 2 chiều) giống hệt dữ liệu Excel, referrers=[]',
  }, async (c) => {
    if (!S.sheets?.DK) return 'skip';
    const all = (await api.get('/competition-dk')).body?.data || [];
    for (const k of ['DK', 'DOL', 'SOL', 'VON']) c.check(all.some((x) => x.id === S.sheets[k].dkId), 'Thiếu nội dung ' + k);
    const one = (await api.get('/competition-dk/' + S.sheets.DK.dkId)).body?.data;
    c.eq(JSON.stringify(one?.data), JSON.stringify(S.sheets.DK.rows), 'Dữ liệu sheet ĐK');
    c.check(Array.isArray(one?.referrers) && one.referrers.length === 0, 'referrers mặc định');
  });

  t.test({
    id: 'SET-08', title: 'Trận Đối kháng sinh từ Excel: đúng số trận, tên VĐV đỏ/xanh, trạng thái chờ (WAI)', kind: 'happy', priority: 'P0',
    steps: ['GET /api/competition-match/by-dk/:id'],
    expected: '3 trận, match_no 1..3, red_name/blue_name khớp Excel (trận 3 là win.1/win.2), match_status=WAI',
  }, async (c) => {
    if (!S.sheets?.DK) return 'skip';
    const list = (await api.get('/competition-match/by-dk/' + S.sheets.DK.dkId)).body?.data || [];
    c.eq(list.length, 3, 'Số trận');
    const by = Object.fromEntries(list.map((m) => [String(Number(m.match_no)), m]));
    c.eq(by['1']?.red_name, 'Đỏ Một', 'Đỏ trận 1');
    c.eq(by['1']?.blue_name, 'Xanh Một', 'Xanh trận 1');
    c.eq(by['3']?.red_name, 'win.1', 'Đỏ trận 3');
    c.check(list.every((m) => m.match_status === 'WAI'), 'Trạng thái: ' + list.map((m) => m.match_status).join(','));
    S.match1 = by['1']; S.match3 = by['3'];
  });

  t.test({
    id: 'SET-08B', title: 'Số trận lưu đúng số nguyên và danh sách trận sắp đúng thứ tự khi có ≥10 trận', kind: 'error', priority: 'P1',
    steps: ['Nhập sheet ĐK 11 trận (cột STT 1..11)', 'GET /api/competition-match/by-dk/:id'],
    expected: 'match_no là "1".."11" (không phải "1.0"), danh sách theo thứ tự 1,2,…,10,11 – bảng điểm (F6 chọn trận) tra dòng sheet bằng data[match_no] nên "1.0" sẽ không tìm thấy trận',
  }, async (c) => {
    const header = SAMPLE_SHEETS['DK-Nhóm E2E'][0];
    const rows = [header, ...Array.from({ length: 11 }, (_, i) => [i + 1, '45kg', 'VL', 'Đỏ ' + (i + 1), 'A', 'vietnam', 'Xanh ' + (i + 1), 'B', 'vietnam', ''])];
    const s = await importSheet(api, 'DK-11 trận E2E', rows);
    const list = (await api.get('/competition-match/by-dk/' + s.dkId)).body?.data || [];
    const nos = list.map((m) => String(m.match_no));
    c.check(nos.every((n) => /^\d+$/.test(n)), 'match_no lưu dạng số thực: ' + nos.slice(0, 3).join(',') + ' (server/services/common/db_competition_match.js:128,168 ghi parseInt() vào cột TEXT → "1.0"; app/views/BangDiemDoiKhang/BangDiemDoiKhang.jsx:1529 tra competitionDkData.data[match.match_no])');
    c.eq(nos.map(Number).join(','), '1,2,3,4,5,6,7,8,9,10,11', 'Thứ tự trận (ORDER BY match_no kiểu chuỗi – db_competition_match.js:219)');
  });

  t.test({
    id: 'SET-09', title: 'Đội Quyền/Song luyện/Võ nhạc sinh từ Excel: đúng VĐV trong đội', kind: 'happy', priority: 'P1',
    steps: ['GET /api/competition-match-team/by-dk/:id cho SOL và VON', 'GET /api/competition-match-team/:id'],
    expected: 'SOL: 2 đội, mỗi đội 2 VĐV đúng tên/đơn vị; VON: 1 đội 2 VĐV; trạng thái WAI',
  }, async (c) => {
    if (!S.sheets?.SOL) return 'skip';
    const sol = (await api.get('/competition-match-team/by-dk/' + S.sheets.SOL.dkId)).body?.data || [];
    c.eq(sol.length, 2, 'Số đội SOL');
    const team = (await api.get('/competition-match-team/' + sol.find((x) => String(x.match_no) === '1')?.id)).body?.data;
    c.eq(team?.athletes?.map((a) => a.athlete_name).join('|'), 'Song A1|Song A2', 'VĐV đội SOL 1');
    c.eq(team?.match_status, 'WAI', 'Trạng thái đội');
    const von = (await api.get('/competition-match-team/by-dk/' + S.sheets.VON.dkId)).body?.data || [];
    c.eq(von.length, 1, 'Số đội VON');
    const vt = (await api.get('/competition-match-team/' + von[0]?.id)).body?.data;
    c.eq(vt?.athletes?.length, 2, 'Số VĐV đội VON');
    S.dolTeams = (await api.get('/competition-match-team/by-dk/' + S.sheets.DOL.dkId)).body?.data || [];
  });

  // ---------------- Trọng tài ----------------
  t.test({
    id: 'SET-10', title: 'Giám định nhập từ Excel (cột đánh "X") và CRUD trọng tài', kind: 'happy', priority: 'P1',
    steps: ['GET /api/referees', 'POST /api/referees (thêm 1)', 'PUT /api/referees/:id (đổi đơn vị, bỏ R1)', 'DELETE /api/referees/:id'],
    expected: 'GĐ E2E MỘT có r1..r3=1, is_ref_court=1; thêm/sửa/xoá thành công và phản ánh khi đọc lại',
  }, async (c) => {
    const list = (await api.get('/referees')).body?.data || [];
    const one = list.find((r) => r.full_name === 'GĐ E2E MỘT');
    c.check(one, 'Không thấy giám định nhập từ Excel');
    c.check(one.r1 === 1 && one.r3 === 1 && one.r4 === 0 && one.is_ref_court === 1 && one.is_ref_machine === 0, 'Cờ vai trò sai: ' + JSON.stringify(one));
    const cr = await api.post('/referees', { full_name: 'GĐ THÊM TAY', unit: 'HCM', country: 'VIETNAM', r1: 1, r2: 0, r3: 0, r4: 0, r5: 0, r6: 0, r7: 0, is_ref_machine: 0, is_ref_court: 0 });
    c.check(ok(cr) && cr.body.data?.id, 'Thêm trọng tài lỗi ' + JSON.stringify(cr.body));
    const id = cr.body.data.id;
    const up = await api.put('/referees/' + id, { full_name: 'GĐ THÊM TAY', unit: 'HÀ NỘI', country: 'VIETNAM', r1: 0, r2: 1 });
    c.check(ok(up), 'Sửa trọng tài lỗi');
    const after = ((await api.get('/referees')).body?.data || []).find((r) => r.id === id);
    c.eq(after?.unit, 'HÀ NỘI', 'Đơn vị sau sửa');
    c.eq(after?.r1, 0, 'R1 sau sửa');
    const del = await api.del('/referees/' + id);
    c.check(ok(del), 'Xoá trọng tài lỗi');
    c.check(!((await api.get('/referees')).body?.data || []).some((r) => r.id === id), 'Trọng tài vẫn còn sau xoá');
    S.refs = list;
  });

  t.test({
    id: 'SET-11', title: 'Phân công hội đồng giám định cho nội dung (lưu referrers vào sheet)', kind: 'happy', priority: 'P1',
    steps: ['PUT /api/competition-dk/:id {sheet_name, file_name, data, referrers:[{role:"r1",referee_id,full_name}…]}', 'GET lại'],
    expected: 'referrers đọc lại đúng thứ tự/vai trò; dữ liệu sheet giữ nguyên',
  }, async (c) => {
    if (!S.sheets?.DK || !S.refs?.length) return 'skip';
    const referrers = S.refs.slice(0, 2).map((r, i) => ({ role: 'r' + (i + 1), referee_id: r.id, full_name: r.full_name }));
    const r = await api.put('/competition-dk/' + S.sheets.DK.dkId, { sheet_name: S.sheets.DK.name, file_name: 'giai-e2e.xlsx', data: S.sheets.DK.rows, referrers });
    c.check(ok(r), 'PUT lỗi ' + r.status);
    const one = (await api.get('/competition-dk/' + S.sheets.DK.dkId)).body?.data;
    c.eq(JSON.stringify(one?.referrers), JSON.stringify(referrers), 'referrers');
    c.eq(one?.data?.length, S.sheets.DK.rows.length, 'Số dòng sheet');
  });

  // ---------------- Trận đấu ----------------
  t.test({
    id: 'SET-12', title: 'Tạo trận thủ công ("Vào trận"), cập nhật cấu hình/giám định/trạng thái, đánh lại số trận', kind: 'happy', priority: 'P0',
    steps: ['POST /api/competition-match {competition_dk_id, match_no:4, row_index:3, red_name, blue_name, config_system}', 'PUT /:id/config, /:id/referrers, /:id/status {status:"IN"}', 'POST /competition-match/bulk-update-reindex đổi match_no/tên', 'GET /:id'],
    expected: 'Trận tạo được; config_system/referrers/status/match_no/tên đọc lại đúng',
  }, async (c) => {
    if (!S.sheets?.DK) return 'skip';
    const cr = await api.post('/competition-match', { competition_dk_id: String(S.sheets.DK.dkId), match_no: 4, row_index: 3, red_name: 'Đỏ Bốn', blue_name: 'Xanh Bốn', config_system: { so_giam_dinh: 3, thoi_gian_thi_dau: 90 } });
    c.check(ok(cr) && cr.body.data?.id, 'Tạo trận lỗi ' + JSON.stringify(cr.body));
    const id = cr.body.data.id; S.manualMatch = id;
    c.check(ok(await api.put(`/competition-match/${id}/config`, { config_system: { so_giam_dinh: 5 } })), 'PUT config lỗi');
    c.check(ok(await api.put(`/competition-match/${id}/referrers`, { referrers: [{ role: 'r1', referee_id: 1 }] })), 'PUT referrers lỗi');
    c.check(ok(await api.put(`/competition-match/${id}/status`, { status: 'IN' })), 'PUT status lỗi');
    c.check(ok(await api.post('/competition-match/bulk-update-reindex', { matches: [{ id, match_no: 5, red_name: 'Đỏ Năm', blue_name: 'Xanh Năm' }] })), 'Reindex lỗi');
    const m = (await api.get('/competition-match/' + id)).body?.data;
    c.eq(m?.match_status, 'IN', 'Trạng thái');
    c.eq(m?.config_system?.so_giam_dinh, 5, 'config_system');
    c.eq(m?.referrers?.[0]?.role, 'r1', 'referrers');
    c.eq(Number(m?.match_no), 5, 'match_no sau reindex');
    c.eq(m?.red_name, 'Đỏ Năm', 'Tên đỏ sau reindex');
  });

  t.test({
    id: 'SET-13', title: 'Sửa 1 dòng của sheet (đưa người thắng vào trận sau – win.N)', kind: 'happy', priority: 'P1',
    steps: ['PUT /api/competition-dk/:id/row/2 {data:[3,…,"Đỏ Một",…,"Xanh Hai",…]}', 'GET sheet'],
    expected: 'Dòng trận 3 thay win.1/win.2 bằng tên VĐV; các dòng khác không đổi',
  }, async (c) => {
    if (!S.sheets?.DK) return 'skip';
    const row = [...S.sheets.DK.rows[3]]; row[3] = 'Đỏ Một'; row[6] = 'Xanh Hai';
    const r = await api.put(`/competition-dk/${S.sheets.DK.dkId}/row/2`, { data: row });
    c.check(ok(r), 'PUT row lỗi ' + JSON.stringify(r.body));
    const one = (await api.get('/competition-dk/' + S.sheets.DK.dkId)).body?.data;
    c.eq(one?.data?.[3]?.[3], 'Đỏ Một', 'Ô đỏ trận 3');
    c.eq(one?.data?.[1]?.[3], 'Đỏ Một', 'Dòng trận 1 giữ nguyên');
  });

  t.test({
    id: 'SET-14', title: 'Nhập lại sheet cùng tên thay thế dữ liệu cũ (không nhân đôi trận)', kind: 'happy', priority: 'P1',
    steps: ['POST /api/competition-dk lại với cùng sheet_name (2 trận)', 'POST /competition-match/bulk', 'GET danh sách nội dung + trận của id cũ/mới'],
    expected: 'Chỉ còn 1 nội dung tên đó; trận của id cũ bị xoá; id mới có 2 trận',
  }, async (c) => {
    const name = 'DK-Nhập lại E2E';
    const rows = SAMPLE_SHEETS['DK-Nhóm E2E'].slice(0, 3);
    const first = await importSheet(api, name, rows);
    const second = await importSheet(api, name, rows.slice(0, 3));
    const all = ((await api.get('/competition-dk')).body?.data || []).filter((x) => x.sheet_name === name);
    c.eq(all.length, 1, 'Số nội dung trùng tên');
    c.eq(((await api.get('/competition-match/by-dk/' + first.dkId)).body?.data || []).length, 0, 'Trận của bản cũ còn sót');
    c.eq(((await api.get('/competition-match/by-dk/' + second.dkId)).body?.data || []).length, 2, 'Trận của bản mới');
  });

  t.test({
    id: 'SET-15', title: 'Xoá trận, xoá đội thi', kind: 'happy', priority: 'P1',
    steps: ['DELETE /api/competition-match/:id (trận tạo tay)', 'DELETE /api/competition-match-team/:id (1 đội DOL)', 'GET lại'],
    expected: 'Xoá thành công; GET trả 404',
  }, async (c) => {
    if (!S.manualMatch || !S.dolTeams?.length) return 'skip';
    c.check(ok(await api.del('/competition-match/' + S.manualMatch)), 'Xoá trận lỗi');
    c.eq((await api.get('/competition-match/' + S.manualMatch)).status, 404, 'GET trận đã xoá');
    const tid = S.dolTeams[1].id;
    c.check(ok(await api.del('/competition-match-team/' + tid)), 'Xoá đội lỗi');
    c.eq((await api.get('/competition-match-team/' + tid)).status, 404, 'GET đội đã xoá');
  });

  t.test({
    id: 'SET-16', title: 'Xoá nội dung Đối kháng đang có trận → xoá luôn các trận', kind: 'happy', priority: 'P0',
    steps: ['Nhập sheet ĐK tạm (2 trận)', 'DELETE /api/competition-dk/:id', 'GET /competition-dk/:id và /competition-match/by-dk/:id'],
    expected: 'Nội dung trả 404; không còn trận nào của nội dung đó',
  }, async (c) => {
    const tmp = await importSheet(api, 'DK-Tạm xoá E2E', SAMPLE_SHEETS['DK-Nhóm E2E'].slice(0, 3));
    c.check(ok(await api.del('/competition-dk/' + tmp.dkId)), 'Xoá lỗi');
    c.eq((await api.get('/competition-dk/' + tmp.dkId)).status, 404, 'GET nội dung đã xoá');
    c.eq(((await api.get('/competition-match/by-dk/' + tmp.dkId)).body?.data || []).length, 0, 'Trận còn sót');
  });

  t.test({
    id: 'SET-17', title: 'Xoá nội dung Quyền (Song luyện) đang có đội → xoá luôn các đội', kind: 'happy', priority: 'P1',
    steps: ['Nhập sheet SOL tạm (2 đội)', 'DELETE /api/competition-dk/:id (nút xoá ở màn Quản lý thi đấu)', 'GET /competition-match-team/by-dk/:id'],
    expected: 'Không còn đội nào thuộc nội dung đã xoá (tránh dữ liệu mồ côi hiện ở đồng bộ/báo cáo)',
  }, async (c) => {
    const tmp = await importSheet(api, 'SOL-Tạm xoá E2E', SAMPLE_SHEETS['SOL-Song luyện E2E']);
    c.check(ok(await api.del('/competition-dk/' + tmp.dkId)), 'Xoá lỗi');
    const left = (await api.get('/competition-match-team/by-dk/' + tmp.dkId)).body?.data || [];
    c.eq(left.length, 0, 'Số đội còn sót sau khi xoá nội dung');
  });

  // ---------------- Case lỗi đầu vào ----------------
  t.test({
    id: 'SET-18', title: 'Tạo nội dung thiếu trường bắt buộc (sheet_name/data) bị từ chối', kind: 'error', priority: 'P1',
    steps: ['POST /api/competition-dk thiếu sheet_name', 'POST thiếu data', 'PUT /competition-dk/:id thiếu data'],
    expected: 'HTTP 400 với thông báo "Thiếu thông tin bắt buộc"',
  }, async (c) => {
    c.eq((await api.post('/competition-dk', { data: [['DK']] })).status, 400, 'Thiếu sheet_name');
    c.eq((await api.post('/competition-dk', { sheet_name: 'X' })).status, 400, 'Thiếu data');
    if (S.sheets?.DK) c.eq((await api.put('/competition-dk/' + S.sheets.DK.dkId, { sheet_name: 'X' })).status, 400, 'PUT thiếu data');
  });

  t.test({
    id: 'SET-19', title: 'Tạo nội dung với data sai kiểu (chuỗi/đối tượng thay vì mảng dòng) bị từ chối', kind: 'error', priority: 'P2',
    steps: ['POST /api/competition-dk {sheet_name, data:"abc"}', 'POST {sheet_name, data:{a:1}}'],
    expected: 'HTTP 400; không tạo nội dung rác (các màn chi tiết/đồng bộ giả định data là mảng 2 chiều)',
  }, async (c) => {
    const r1 = await api.post('/competition-dk', { sheet_name: 'E2E-Sai kiểu 1', data: 'abc' });
    const r2 = await api.post('/competition-dk', { sheet_name: 'E2E-Sai kiểu 2', data: { a: 1 } });
    for (const r of [r1, r2]) if (r.body?.data?.id) await api.del('/competition-dk/' + r.body.data.id);
    c.check(r1.status === 400 && r2.status === 400, `Server chấp nhận data sai kiểu: HTTP ${r1.status}/${r2.status} (server/controllers/competition.controller.js:58 chỉ kiểm tra có/không)`);
  });

  t.test({
    id: 'SET-20', title: 'Sửa dòng sheet: id không tồn tại / chỉ số dòng ngoài phạm vi / dữ liệu không phải mảng', kind: 'error', priority: 'P1',
    steps: ['GET /competition-dk/999999', 'PUT /competition-dk/999999/row/0', 'PUT /competition-dk/:id/row/99', 'PUT /competition-dk/:id/row/-1', 'PUT row với data là chuỗi'],
    expected: '404 cho id không tồn tại; 400 cho chỉ số sai và data không phải mảng',
  }, async (c) => {
    c.eq((await api.get('/competition-dk/999999')).status, 404, 'GET id không tồn tại');
    c.eq((await api.put('/competition-dk/999999/row/0', { data: [1] })).status, 404, 'PUT row id không tồn tại');
    if (!S.sheets?.DK) return;
    c.eq((await api.put(`/competition-dk/${S.sheets.DK.dkId}/row/99`, { data: [1] })).status, 400, 'rowIndex 99');
    c.eq((await api.put(`/competition-dk/${S.sheets.DK.dkId}/row/-1`, { data: [1] })).status, 400, 'rowIndex -1');
    c.eq((await api.put(`/competition-dk/${S.sheets.DK.dkId}/row/0`, { data: 'x' })).status, 400, 'data không phải mảng');
  });

  t.test({
    id: 'SET-21', title: 'Tạo trận thiếu trường bắt buộc / danh sách rỗng bị từ chối', kind: 'error', priority: 'P1',
    steps: ['POST /competition-match thiếu competition_dk_id', 'POST thiếu row_index', 'POST /competition-match/bulk {matches:[]}', 'bulk có phần tử thiếu competition_dk_id', 'POST /competition-match-team thiếu match_type', 'POST /competition-match-team/bulk {teams:[]}'],
    expected: 'Tất cả HTTP 400',
  }, async (c) => {
    c.eq((await api.post('/competition-match', { match_no: 1, row_index: 0 })).status, 400, 'Thiếu competition_dk_id');
    c.eq((await api.post('/competition-match', { competition_dk_id: 1, match_no: 1 })).status, 400, 'Thiếu row_index');
    c.eq((await api.post('/competition-match/bulk', { matches: [] })).status, 400, 'bulk rỗng');
    c.eq((await api.post('/competition-match/bulk', { matches: [{ row_index: 0 }] })).status, 400, 'bulk thiếu dk id');
    c.eq((await api.post('/competition-match-team', { competition_dk_id: 1, row_index: 0 })).status, 400, 'Đội thiếu match_type');
    c.eq((await api.post('/competition-match-team/bulk', { teams: [] })).status, 400, 'bulk đội rỗng');
  });

  t.test({
    id: 'SET-22', title: 'Tạo trận cho nội dung không tồn tại bị từ chối', kind: 'error', priority: 'P2',
    steps: ['POST /competition-match {competition_dk_id:999999, match_no:1, row_index:0}'],
    expected: 'Bị từ chối (không success), không tạo trận mồ côi',
  }, async (c) => {
    const r = await api.post('/competition-match', { competition_dk_id: 999999, match_no: 1, row_index: 0, red_name: 'A', blue_name: 'B' });
    if (r.body?.data?.id) await api.del('/competition-match/' + r.body.data.id);
    c.check(!ok(r) && !r.body?.data?.id, `Tạo được trận cho nội dung không tồn tại (HTTP ${r.status}, id=${r.body?.data?.id})`);
    const orphan = (await api.get('/competition-match/by-dk/999999')).body?.data || [];
    c.eq(orphan.length, 0, 'Trận mồ côi');
    if (r.status >= 500) c.note('Bị chặn bởi khoá ngoại SQLite → HTTP 500 thay vì 400/404');
  });

  t.test({
    id: 'SET-23', title: 'Cập nhật trạng thái/người thắng thiếu dữ liệu bị từ chối', kind: 'error', priority: 'P1',
    steps: ['PUT /competition-match/:id/status {}', 'PUT /:id/winner {}', 'PUT /:id/config {}', 'PUT /:id/referrers {}'],
    expected: 'HTTP 400',
  }, async (c) => {
    const id = S.match1?.id || 1;
    c.eq((await api.put(`/competition-match/${id}/status`, {})).status, 400, 'status rỗng');
    c.eq((await api.put(`/competition-match/${id}/winner`, {})).status, 400, 'winner rỗng');
    c.eq((await api.put(`/competition-match/${id}/config`, {})).status, 400, 'config rỗng');
    c.eq((await api.put(`/competition-match/${id}/referrers`, {})).status, 400, 'referrers rỗng');
  });

  t.test({
    id: 'SET-24', title: 'Người thắng không hợp lệ (không phải red/blue) bị từ chối', kind: 'error', priority: 'P2',
    steps: ['PUT /competition-match/:id/winner {winner:"green"}', 'GET trận'],
    expected: 'HTTP 400; trận không bị đánh dấu kết thúc (FIN) với người thắng rác',
  }, async (c) => {
    if (!S.match3) return 'skip';
    const r = await api.put(`/competition-match/${S.match3.id}/winner`, { winner: 'green' });
    const m = (await api.get('/competition-match/' + S.match3.id)).body?.data;
    await api.put(`/competition-match/${S.match3.id}/status`, { status: 'WAI', winner: 'none' });
    c.check(r.status === 400, `Chấp nhận winner="green" (HTTP ${r.status}); trận thành ${m?.match_status}/${m?.winner} (server/controllers/competition_match.controller.js:206 chỉ kiểm tra rỗng)`);
  });

  t.test({
    id: 'SET-25', title: 'Cập nhật/xoá trận, nội dung với id không tồn tại báo lỗi (không báo "thành công")', kind: 'error', priority: 'P2',
    steps: ['PUT /competition-match/999999/status {status:"IN"}', 'PUT /competition-match/999999/winner {winner:"red"}', 'DELETE /competition-dk/999999', 'GET /competition-match/999999'],
    expected: 'HTTP 404 (hoặc success=false) cho mọi thao tác trên id không tồn tại',
  }, async (c) => {
    c.eq((await api.get('/competition-match/999999')).status, 404, 'GET trận không tồn tại');
    const res = {
      status: await api.put('/competition-match/999999/status', { status: 'IN' }),
      winner: await api.put('/competition-match/999999/winner', { winner: 'red' }),
      delDk: await api.del('/competition-dk/999999'),
    };
    const bad = Object.entries(res).filter(([, r]) => ok(r)).map(([k, r]) => `${k}: HTTP ${r.status} success=${r.body?.success} data=${JSON.stringify(r.body?.data)}`);
    c.check(!bad.length, 'Báo thành công cho id không tồn tại → ' + bad.join(' | '));
  });

  t.test({
    id: 'SET-26', title: 'Đội thi: id không tồn tại / lưu điểm thiếu dữ liệu bị từ chối', kind: 'error', priority: 'P1',
    steps: ['GET /competition-match-team/999999', 'POST /competition-match-team/save-score thiếu scores', 'PUT /competition-match-team/:id/scores {}', 'PUT /:id/status {}'],
    expected: '404 cho GET; 400 cho các thao tác thiếu dữ liệu',
  }, async (c) => {
    c.eq((await api.get('/competition-match-team/999999')).status, 404, 'GET đội không tồn tại');
    c.eq((await api.post('/competition-match-team/save-score', { match_id: 1, config_system: {} })).status, 400, 'save-score thiếu scores');
    c.eq((await api.put('/competition-match-team/1/scores', {})).status, 400, 'PUT scores rỗng');
    c.eq((await api.put('/competition-match-team/1/status', {})).status, 400, 'PUT status rỗng');
  });

  t.test({
    id: 'SET-27', title: 'Trọng tài: thiếu họ tên / nhập danh sách không phải mảng bị từ chối', kind: 'error', priority: 'P2',
    steps: ['POST /api/referees {unit:"HCM"} (không có full_name)', 'POST /api/referees/bulk {referees:"abc"}'],
    expected: 'Báo lỗi (4xx/5xx, success=false) và không thêm bản ghi rỗng; bulk sai kiểu → 400',
  }, async (c) => {
    const before = ((await api.get('/referees')).body?.data || []).length;
    const r = await api.post('/referees', { unit: 'HCM' });
    c.check(!ok(r), 'Thêm được trọng tài không có tên');
    if (r.status >= 500) c.note('Thiếu họ tên trả HTTP 500 (lỗi ràng buộc DB) thay vì 400');
    c.eq(((await api.get('/referees')).body?.data || []).length, before, 'Số trọng tài');
    c.eq((await api.post('/referees/bulk', { referees: 'abc' })).status, 400, 'bulk sai kiểu');
  });

  t.test({
    id: 'SET-28', title: 'Server vẫn phục vụ bình thường sau chuỗi request lỗi', kind: 'happy', priority: 'P1',
    steps: ['GET /api/competition-dk', 'POST /api/config/get-config-system'],
    expected: 'HTTP 200, dữ liệu đầy đủ',
  }, async (c) => {
    c.eq((await api.get('/competition-dk')).status, 200, 'competition-dk');
    c.eq((await getCfg()).ten_giai_dau, SAMPLE_CONFIG.ten_giai_dau, 'Cấu hình');
    const r = await http('GET', d.base + '/api/cloud/status');
    c.check(r.status < 500, 'cloud/status');
  });
});
