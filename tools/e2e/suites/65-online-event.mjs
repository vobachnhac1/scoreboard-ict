// Giải trực tuyến – phía máy chấm: nạp gói (digisports.event-package/1) về máy, nạp lại, sao lưu kết quả về cổng.
// GIAI ĐOẠN A: gói tự dựng đúng hợp đồng (mục 5) nạp qua /api/cloud/events/import-file – không cần API thiết bị mới.
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { defineSuite } from '../lib/harness.mjs';
import { DESKTOP_REPO } from '../lib/env.mjs';
import { be, createAdminWithPool, createKey, runTag } from '../lib/be.mjs';
import { startMachine, sqlite, sessionSet, activate, deadApiBase, download, waitFor, sleep } from '../lib/cloud-helpers.mjs';
import {
  bracket, buildPackage, sealPackage, dkDrawnDivision, hcDivision, teamDivision, athletesOf, teamsOf, uuid,
} from '../lib/online-package.mjs';

const require = createRequire(import.meta.url);
const sheets = require(path.join(DESKTOP_REPO, 'server/shared/import-sheets.js'));

const importFile = (d, body) => d.api.post('/cloud/events/import-file', body);
const previewFile = (d, body) => d.api.post('/cloud/events/preview-file', body);
const matchesOf = async (d, dkId) => (await d.api.get(`/competition-match/by-dk/${dkId}`)).body?.data || [];
const teamsOfDk = async (d, dkId) => (await d.api.get(`/competition-match-team/by-dk/${dkId}`)).body?.data || [];
const dkOf = async (d, dkId) => (await d.api.get(`/competition-dk/${dkId}`)).body?.data || null;
const links = (d) => sqlite(d.dbPath, 'SELECT * FROM online_link ORDER BY id', [], { all: true });
const linkRows = (d, dkId) => sqlite(d.dbPath, 'SELECT * FROM online_link_rows WHERE competition_dk_id = ? ORDER BY match_no', [dkId], { all: true });
const countAll = (d) => sqlite(d.dbPath, `SELECT (SELECT COUNT(*) FROM competition_dk) AS dk, (SELECT COUNT(*) FROM competition_match) AS m,
  (SELECT COUNT(*) FROM competition_match_team) AS t, (SELECT COUNT(*) FROM competition_match_team_athlete) AS a,
  (SELECT COUNT(*) FROM online_link) AS l, (SELECT COUNT(*) FROM online_link_rows) AS r`);
const divOf = (res, id) => res.body?.data?.divisions?.find((x) => x.id === id);

const M_FIELDS = ['match_no', 'row_index', 'red_name', 'red_team', 'blue_name', 'blue_team', 'team_name', 'match_name', 'match_type', 'match_status', 'winner', 'config_system', 'referrers'];
const T_FIELDS = ['match_no', 'row_index', 'match_name', 'team_name', 'match_type', 'match_status', 'scores', 'config_system', 'referrers'];
const pick = (o, f) => Object.fromEntries(f.map((k) => [k, o[k] ?? null]));
const normMatches = (list) => JSON.stringify(list.map((m) => pick(m, M_FIELDS)));
const normTeams = (list) => JSON.stringify(list.map((t) => ({ ...pick(t, T_FIELDS), athletes: (t.athletes || []).map((a) => [a.athlete_name, a.athlete_unit, a.athlete_order]) })));

/** Ghi cùng sheet theo đúng đường nhập Excel của giao diện (POST competition-dk + bulk) → id nội dung đối chứng */
async function importLikeExcel(d, sheetName, rows) {
  const r = await d.api.post('/competition-dk', { sheet_name: sheetName, file_name: 'ref.xlsx', data: rows });
  const id = r.body.data.id;
  const code = rows[0][0];
  if (code === 'DK') await d.api.post('/competition-match/bulk', { matches: sheets.dkMatchesFromRows(rows, id) });
  else await d.api.post('/competition-match-team/bulk', { teams: sheets.teamsFromRows(code, rows, id) });
  return id;
}
/** Ghi theo đúng đường "Tạo sơ đồ tự động" (BracketMergeTab, 1 hạng cân, BYE mặc định) */
async function importLikeBracketTab(d, sheetName, hcRows) {
  const athletes = bracket.athletesFromHCRows(sheetName, hcRows);
  const gen = bracket.generateKnockoutMatches(athletes, bracket.DEFAULT_BYE_POSITION);
  const merged = bracket.mergeSheetMatches([{ sheetName, matches: gen, weight: bracket.sheetWeight(sheetName, athletes) }]);
  const r = await d.api.post('/competition-dk', { sheet_name: `HC_AUTO_ref `, file_name: 'ref.xlsx', data: bracket.bracketTableData(merged) });
  const id = r.body.data.id;
  await d.api.post('/competition-match/bulk', { matches: bracket.bracketMatchRows(merged, id) });
  return { id, merged, athletes };
}

export default defineSuite({ id: 'online-event', area: '86-registration', title: 'Giải trực tuyến: nạp gói về máy chấm & kết quả về cổng' }, async (t) => {
  const S = t.state;
  S.tag = runTag();
  // Máy 1: không kết nối backend (nạp bằng file USB)
  S.m1 = await startMachine({ name: 'onl-m1', port: 6840, licenseApiBase: await deadApiBase() });
  S.event = { id: uuid(), name: `Giải trực tuyến E2E ${S.tag}`, slug: `giai-e2e-${S.tag}` };

  // Gói v1: DK đã bốc thăm (5 VĐV), DK chưa bốc thăm (6 VĐV, có ưu tiên), SOL/DAL/VON/DOL/TUV
  S.dkAth = athletesOf(5, 'Đỏ Xanh');
  S.hcAth = athletesOf(6, 'Nữ HC').map((a, i) => ({ ...a, birthYear: 2011 + (i % 3), priority: i === 4 ? 1 : i === 1 ? 2 : null }));
  S.teams = {
    SOL: teamsOf(3, 2, 'SOL'), DAL: teamsOf(2, 4, 'DAL'), VON: teamsOf(2, 3, 'VON'), DOL: teamsOf(4, 1, 'DOL'), TUV: teamsOf(2, 2, 'TUV'),
  };
  S.div = {
    dk: dkDrawnDivision({ name: `Nam 45kg ${S.tag}`, athletes: S.dkAth }),
    hc: hcDivision({ name: `Nữ 42kg ${S.tag}`, athletes: S.hcAth }),
    SOL: teamDivision('SOL', { name: `Song luyện 1 ${S.tag}`, teams: S.teams.SOL }),
    DAL: teamDivision('DAL', { name: `Đa luyện ${S.tag}`, teams: S.teams.DAL }),
    VON: teamDivision('VON', { name: `Võ nhạc ${S.tag}`, teams: S.teams.VON }),
    DOL: teamDivision('DOL', { name: `Đơn luyện ${S.tag}`, teams: S.teams.DOL }),
    TUV: teamDivision('TUV', { name: `Tự vệ ${S.tag}`, teams: S.teams.TUV }),
  };
  S.pkg1 = buildPackage({ event: { ...S.event, packageVersion: 1 }, courtNo: 1, divisions: Object.values(S.div) });

  t.test({
    id: 'ONL-01', title: 'Gói sai mã sha256 / không phải JSON → 400 "Gói dữ liệu bị lỗi", máy không ghi gì',
    kind: 'error', priority: 'P0',
    steps: ['Sửa 1 tên VĐV trong gói (giữ nguyên sha256)', 'POST /api/cloud/events/import-file', 'Gửi nội dung file không phải JSON', 'Gửi gói sai format'],
    expected: 'Cả 3 lần HTTP 400, message "Gói dữ liệu bị lỗi", code BAD_PACKAGE; số nội dung/trận/đội/online_link trên máy không đổi',
  }, async (c) => {
    const before = countAll(S.m1);
    const tampered = JSON.parse(JSON.stringify(S.pkg1));
    tampered.divisions[0].data[1][3] = 'Người lạ';
    const r1 = await importFile(S.m1, { package: tampered });
    c.eq(r1.status, 400, 'sai sha256 HTTP');
    c.eq(r1.body?.message, 'Gói dữ liệu bị lỗi', 'message');
    c.eq(r1.body?.code, 'BAD_PACKAGE', 'code');
    const r2 = await importFile(S.m1, { text: '{"format": "digisports.event-package/1", ' });
    c.eq(r2.status, 400, 'không phải JSON');
    const r3 = await importFile(S.m1, { package: sealPackage({ ...S.pkg1, format: 'khac/1' }) });
    c.eq(r3.status, 400, 'sai format');
    const p4 = await previewFile(S.m1, { package: tampered });
    c.eq(p4.status, 400, 'xem trước gói sai sha256');
    c.eq(JSON.stringify(countAll(S.m1)), JSON.stringify(before), 'Dữ liệu trên máy bị thay đổi');
  });

  t.test({
    id: 'ONL-02', title: 'Xem trước gói mới: mọi nội dung là "thêm mới", không ghi gì vào máy',
    kind: 'happy', priority: 'P1',
    steps: ['POST /api/cloud/events/preview-file với gói v1 (7 nội dung)'],
    expected: 'Mỗi nội dung mode=new, counts.add = số trận/đội; DK chưa bốc thăm 6 VĐV → 5 trận; chưa có online_link',
  }, async (c) => {
    const r = await previewFile(S.m1, { package: S.pkg1 });
    c.eq(r.status, 200, 'HTTP ' + JSON.stringify(r.body).slice(0, 200));
    const d = r.body.data;
    c.eq(d.packageVersion, 1, 'packageVersion');
    c.eq(d.divisions.length, 7, 'số nội dung');
    c.check(d.divisions.every((x) => x.mode === 'new'), 'mode: ' + d.divisions.map((x) => x.mode));
    c.eq(divOf(r, S.div.dk.id).counts.add, 4, 'DK 5 VĐV → 4 trận');
    c.eq(divOf(r, S.div.hc.id).counts.add, 5, 'HC 6 VĐV → 5 trận');
    c.eq(divOf(r, S.div.SOL.id).counts.add, 3, 'SOL 3 đội');
    c.eq(links(S.m1).length, 0, 'Xem trước không được ghi online_link');
  });

  t.test({
    id: 'ONL-03', title: 'Nạp gói v1 từ file: DK đã bốc thăm tạo trận giống hệt nhập sheet DK từ Excel, win.N đúng, online_link_rows theo VĐV',
    kind: 'happy', priority: 'P0',
    steps: ['POST /api/cloud/events/import-file { package: v1 }', 'So trận của nội dung DK với cùng sheet nhập theo đường Excel', 'Đọc online_link / online_link_rows'],
    expected: 'HTTP 200; competition_dk sheet "DK-…", data = data trong gói, file_name = tên giải; trận (match_no/row_index/tên/win.N/trạng thái…) giống hệt đường Excel; online_link: version 1, sân 1; online_link_rows: đỏ/xanh = entry của VĐV ở trận đó',
  }, async (c) => {
    const r = await importFile(S.m1, { package: S.pkg1 });
    c.eq(r.status, 200, 'HTTP ' + JSON.stringify(r.body).slice(0, 300));
    S.res1 = r.body.data;
    S.dkId = Object.fromEntries(S.res1.divisions.map((x) => [x.id, x.competitionDkId]));
    const dkId = S.dkId[S.div.dk.id];
    c.check(dkId, 'Thiếu competitionDkId');
    const dk = await dkOf(S.m1, dkId);
    c.eq(dk.sheet_name, S.div.dk.sheetName, 'sheet_name');
    c.eq(dk.file_name, S.event.name, 'file_name = tên giải');
    c.eq(JSON.stringify(dk.data), JSON.stringify(S.div.dk.data), 'competition_dk.data');
    const got = await matchesOf(S.m1, dkId);
    const refId = await importLikeExcel(S.m1, 'DK-ref', S.div.dk.data);
    const ref = await matchesOf(S.m1, refId);
    c.eq(got.length, 4, 'số trận');
    c.eq(normMatches(got), normMatches(ref), 'Khác đường nhập Excel');
    // win.N trỏ về trận trước đó
    for (const m of got) for (const n of [m.red_name, m.blue_name]) {
      const w = /^win\.(\d+)$/.exec(n);
      if (w) c.check(Number(w[1]) < Number(m.match_no), `Trận ${m.match_no}: ${n} không trỏ về trận trước`);
    }
    const l = links(S.m1).find((x) => x.online_division_id === S.div.dk.id);
    c.check(l, 'Thiếu online_link');
    c.eq(l.online_event_id, S.event.id, 'online_event_id');
    c.eq(l.package_version, 1, 'package_version');
    c.eq(l.court_no, 1, 'court_no');
    c.eq(l.kind, 'DK', 'kind');
    c.eq(l.competition_dk_id, dkId, 'competition_dk_id');
    const lr = linkRows(S.m1, dkId);
    const entryOf = Object.fromEntries(S.dkAth.map((a) => [a.name, a.entryId]));
    for (const m of got) {
      const row = lr.find((x) => String(x.match_no) === String(m.match_no));
      const expRed = entryOf[m.red_name] || null;
      const expBlue = entryOf[m.blue_name] || null;
      if (!expRed && !expBlue) continue;
      c.check(row, `Thiếu online_link_rows trận ${m.match_no}`);
      c.eq(row.red_entry_id, expRed, `Trận ${m.match_no} đỏ`);
      c.eq(row.blue_entry_id, expBlue, `Trận ${m.match_no} xanh`);
    }
    const covered = new Set(lr.flatMap((x) => [x.red_entry_id, x.blue_entry_id]).filter(Boolean));
    c.eq(covered.size, S.dkAth.length, 'Mỗi VĐV phải có trong online_link_rows');
    await S.m1.api.del(`/competition-dk/${refId}`);
  });

  t.test({
    id: 'ONL-04', title: 'DK chưa bốc thăm (HC): máy tự bốc thăm = đúng bộ tạo sơ đồ (BYE mặc định), giống hệt "Tạo sơ đồ tự động"',
    kind: 'happy', priority: 'P0',
    steps: ['Nội dung HC 6 VĐV (có thứ tự ưu tiên) trong gói v1', 'So với cùng danh sách tạo theo đường BracketMergeTab', 'Đọc online_link_rows'],
    expected: '5 trận, không còn trận ảo; match_no 1..5, win.N theo số mới; data/trận giống hệt đường Tạo sơ đồ tự động; VĐV ưu tiên 1 nhận BYE; online_link_rows đỏ/xanh = entry của VĐV thực tế',
  }, async (c) => {
    const dkId = S.dkId[S.div.hc.id];
    const dk = await dkOf(S.m1, dkId);
    c.eq(dk.sheet_name, S.div.hc.sheetName, 'sheet_name');
    const got = await matchesOf(S.m1, dkId);
    const ref = await importLikeBracketTab(S.m1, S.div.hc.sheetName, S.div.hc.data);
    const refMatches = await matchesOf(S.m1, ref.id);
    c.eq(got.length, 5, 'số trận');
    c.eq(got.map((m) => m.match_no).join(','), '1,2,3,4,5', 'match_no');
    c.eq(normMatches(got), normMatches(refMatches), 'Khác đường Tạo sơ đồ tự động');
    c.eq(JSON.stringify(dk.data), JSON.stringify((await dkOf(S.m1, ref.id)).data), 'competition_dk.data');
    c.check(!got.some((m) => /Miễn đấu/.test(`${m.red_name}${m.blue_name}`)), 'Còn trận ảo');
    // VĐV ưu tiên 1 (Nữ HC 5) được xếp hạt giống 1 → miễn đấu vòng 1 (chỉ xuất hiện ở trận vòng 2 với win.N)
    const seed1 = S.hcAth[4].name;
    const m1 = got.find((m) => m.red_name === seed1 || m.blue_name === seed1);
    c.check(m1 && /^win\./.test(m1.red_name === seed1 ? m1.blue_name : m1.red_name), `VĐV ưu tiên 1 phải được BYE: ${JSON.stringify(m1)}`);
    const lr = linkRows(S.m1, dkId);
    const entryOf = Object.fromEntries(S.hcAth.map((a) => [a.name, a.entryId]));
    for (const m of got) {
      const row = lr.find((x) => String(x.match_no) === String(m.match_no));
      c.eq(row?.red_entry_id ?? null, entryOf[m.red_name] || null, `Trận ${m.match_no} đỏ`);
      c.eq(row?.blue_entry_id ?? null, entryOf[m.blue_name] || null, `Trận ${m.match_no} xanh`);
    }
    await S.m1.api.del(`/competition-dk/${ref.id}`);
  });

  t.test({
    id: 'ONL-05', title: 'Quyền/Võ nhạc (SOL, DAL, VON, DOL, TUV): đội + VĐV giống hệt nhập Excel; online_link_rows.entry_id theo thứ tự thi',
    kind: 'happy', priority: 'P0',
    steps: ['5 nội dung Quyền/Võ nhạc trong gói v1', 'So đội/VĐV với cùng sheet nhập theo đường Excel', 'Đọc online_link_rows'],
    expected: 'Số đội đúng (SOL 3, DAL 2, VON 2, DOL 4, TUV 2); tên đội/đơn vị/nội dung/VĐV (thứ tự) giống hệt đường Excel; online_link_rows: match_no = thứ tự thi, entry_id đúng',
  }, async (c) => {
    const expectCount = { SOL: 3, DAL: 2, VON: 2, DOL: 4, TUV: 2 };
    for (const kind of Object.keys(expectCount)) {
      const div = S.div[kind];
      const dkId = S.dkId[div.id];
      const got = await teamsOfDk(S.m1, dkId);
      c.eq(got.length, expectCount[kind], `${kind} số đội`);
      const refId = await importLikeExcel(S.m1, `${kind}-ref`, div.data);
      const ref = await teamsOfDk(S.m1, refId);
      c.eq(normTeams(got), normTeams(ref), `${kind} khác đường nhập Excel`);
      S.teams[kind].forEach((tm, i) => {
        const team = got.find((x) => Number(x.match_no) === i + 1);
        c.eq(team.athletes.map((a) => a.athlete_name).join('|'), tm.members.join('|'), `${kind} đội ${i + 1} VĐV`);
        c.eq(team.athletes[0].athlete_unit, tm.unit, `${kind} đội ${i + 1} đơn vị`);
      });
      const lr = linkRows(S.m1, dkId);
      c.eq(lr.map((x) => `${x.match_no}:${x.entry_id}`).join(','), S.teams[kind].map((tm, i) => `${i + 1}:${tm.entryId}`).join(','), `${kind} online_link_rows`);
      await S.m1.api.del(`/competition-dk/${refId}`);
    }
    c.eq(links(S.m1).length, 7, 'online_link: 7 nội dung');
  });

  t.test({
    id: 'ONL-06', title: 'Nạp lại cùng phiên bản → không nhân đôi nội dung/trận/đội',
    kind: 'error', priority: 'P0',
    steps: ['POST import-file gói v1 lần 2', 'Đếm competition_dk / trận / đội / online_link / online_link_rows'],
    expected: 'HTTP 200, mọi nội dung mode=same_version; số bản ghi không đổi',
  }, async (c) => {
    const before = countAll(S.m1);
    const r = await importFile(S.m1, { package: S.pkg1 });
    c.eq(r.status, 200, 'HTTP');
    c.check(r.body.data.divisions.every((x) => x.mode === 'same_version'), 'mode: ' + r.body.data.divisions.map((x) => x.mode));
    c.eq(JSON.stringify(countAll(S.m1)), JSON.stringify(before), 'Số bản ghi thay đổi');
  });

  t.test({
    id: 'ONL-07', title: 'Nạp lại phiên bản mới khi đã có trận FIN: giữ trận/bài đã thi, cập nhật dòng WAI, báo danh sách bỏ qua',
    kind: 'happy', priority: 'P0',
    steps: [
      'DK: trận 1 kết thúc (PUT winner red) + màn chi tiết thay win.1 bằng tên người thắng',
      'SOL: đội 1 lưu kết quả (save-score → FIN)',
      'Gói v2: đổi tên VĐV ở trận 1 (đã FIN) và ở 1 trận WAI; SOL đổi VĐV đội 1 (FIN) và đội 2 (WAI), thêm đội 4',
      'Xem trước rồi nạp v2',
    ],
    expected: 'Trận kế tiếp có tên + đơn vị người thắng trong competition_match; xem trước: DK update 1 / skip 1, SOL update 1 / skip 1 / add 1; sau nạp: trận/đội FIN giữ nguyên tên + kết quả, WAI đổi theo gói, win.1 đã thay tên người thắng không bị ghi đè; skipped liệt kê đúng; online_link version 2',
    }, async (c) => {
    const dkId = S.dkId[S.div.dk.id];
    const ms = await matchesOf(S.m1, dkId);
    const first = ms.find((m) => m.match_no === '1');
    const w = await S.m1.api.put(`/competition-match/${first.id}/winner`, { winner: 'red' });
    c.eq(w.status, 200, 'PUT winner');
    // Màn chi tiết đối kháng thay "win.1" bằng tên người thắng ở các dòng sau
    const dk = await dkOf(S.m1, dkId);
    const winnerName = first.red_name;
    const winnerUnit = dk.data[first.row_index + 1][4];
    for (let i = 1; i < dk.data.length; i++) {
      const row = [...dk.data[i]];
      let hit = false;
      for (let j = 0; j < row.length; j++) if (String(row[j]).toLowerCase() === 'win.1') { row[j] = winnerName; row[j + 1] = winnerUnit; hit = true; }
      if (hit) { await S.m1.api.put(`/competition-dk/${dkId}/row/${i - 1}`, { data: row }); S.nextRow = i - 1; }
    }
    // Nội dung Giải trực tuyến: trận kế tiếp nhận tên + đơn vị người thắng trong competition_match (backend đọc bảng này)
    c.check(S.nextRow !== undefined, 'Không có trận nào chờ win.1');
    const next = await waitFor(async () => {
      const x = (await matchesOf(S.m1, dkId)).find((m) => m.row_index === S.nextRow);
      return x && (x.red_name === winnerName || x.blue_name === winnerName) ? x : null;
    }, { timeout: 5000, label: 'đồng bộ tên người thắng sang competition_match' });
    const side = next.red_name === winnerName ? 'red' : 'blue';
    c.eq(next[`${side}_team`], winnerUnit, 'Đơn vị người thắng ở trận kế tiếp');
    const solId = S.dkId[S.div.SOL.id];
    const sol = await teamsOfDk(S.m1, solId);
    const t1 = sol.find((x) => x.match_no === 1);
    const sv = await S.m1.api.post('/competition-match-team/save-score', { match_id: t1.id, scores: { total: 8.5 }, config_system: {} });
    c.eq(sv.status, 200, 'save-score');

    // Gói v2
    const dk2 = JSON.parse(JSON.stringify(S.div.dk));
    const waiRow = dk2.data.findIndex((r, i) => i > 0 && r[0] !== 1 && !/^win\./.test(r[3]));
    c.check(waiRow > 0, 'Không có trận WAI có VĐV thật');
    S.waiNo = String(dk2.data[waiRow][0]);
    dk2.data[1][3] = 'Đổi tên (trận đã FIN)';
    dk2.data[waiRow][6] = 'VĐV thay thế';
    const newEntry = uuid();
    const lr = dk2.rows.find((x) => String(x.matchNo) === S.waiNo);
    lr.blueEntryId = newEntry;
    const solTeams = JSON.parse(JSON.stringify(S.teams.SOL));
    solTeams[0].members[1] = 'Đổi VĐV đội đã thi';
    solTeams[1].members[1] = 'VĐV mới đội 2';
    solTeams.push({ unit: 'CLB BTA Mới', members: ['SOL 4.1', 'SOL 4.2'], entryId: uuid() });
    const sol2 = teamDivision('SOL', { id: S.div.SOL.id, name: S.div.SOL.name, teams: solTeams });
    const divs2 = Object.values(S.div).map((d) => (d.id === S.div.dk.id ? dk2 : d.id === S.div.SOL.id ? sol2 : d));
    S.pkg2 = buildPackage({ event: { ...S.event, packageVersion: 2 }, courtNo: 1, divisions: divs2 });

    const pv = await previewFile(S.m1, { package: S.pkg2 });
    c.eq(pv.status, 200, 'preview HTTP ' + JSON.stringify(pv.body).slice(0, 200));
    const pdk = divOf(pv, S.div.dk.id);
    c.eq(pdk.mode, 'partial', 'DK mode');
    c.eq(`${pdk.counts.update}/${pdk.counts.skip}/${pdk.counts.add}/${pdk.counts.remove}`, '1/1/0/0', 'DK update/skip/add/remove');
    c.eq(pdk.changes.find((x) => x.action === 'skip')?.matchNo, 1, 'DK trận bỏ qua');
    const psol = divOf(pv, S.div.SOL.id);
    c.eq(psol.mode, 'partial', 'SOL mode');
    c.eq(`${psol.counts.update}/${psol.counts.skip}/${psol.counts.add}`, '1/1/1', 'SOL update/skip/add');
    c.check(divOf(pv, S.div.hc.id).mode === 'version_only', 'HC không đổi → version_only: ' + divOf(pv, S.div.hc.id).mode);
    const before = countAll(S.m1);
    c.eq(links(S.m1).every((x) => x.package_version === 1), true, 'Xem trước không được đổi online_link');
    const r = await importFile(S.m1, { package: S.pkg2 });
    c.eq(r.status, 200, 'import HTTP ' + JSON.stringify(r.body).slice(0, 200));
    const sk = r.body.data.skipped;
    c.eq(sk.length, 2, 'Số dòng bỏ qua: ' + JSON.stringify(sk));
    c.check(sk.some((x) => x.divisionId === S.div.dk.id && x.matchNo === 1 && x.status === 'FIN'), 'Thiếu trận DK 1 trong danh sách bỏ qua');
    c.check(sk.some((x) => x.divisionId === S.div.SOL.id && x.matchNo === 1 && x.status === 'FIN'), 'Thiếu đội SOL 1 trong danh sách bỏ qua');

    const after = await matchesOf(S.m1, dkId);
    const f = after.find((m) => m.match_no === '1');
    c.eq(f.id, first.id, 'Trận FIN giữ id');
    c.eq(f.match_status, 'FIN', 'Trận FIN giữ trạng thái');
    c.eq(f.winner, 'red', 'Trận FIN giữ người thắng');
    c.eq(f.red_name, first.red_name, 'Trận FIN giữ tên');
    const wm = after.find((m) => m.match_no === S.waiNo);
    c.eq(wm.blue_name, 'VĐV thay thế', 'Trận WAI cập nhật tên');
    const dkAfter = await dkOf(S.m1, dkId);
    c.eq(dkAfter.data[f.row_index + 1][3], first.red_name, 'Dòng dữ liệu trận FIN giữ nguyên');
    c.eq(dkAfter.data[wm.row_index + 1][6], 'VĐV thay thế', 'Dòng dữ liệu trận WAI cập nhật');
    c.check(!JSON.stringify(dkAfter.data).toLowerCase().includes('"win.1"'), 'win.1 đã thay tên người thắng bị ghi đè lại');
    const lrow = linkRows(S.m1, dkId).find((x) => String(x.match_no) === S.waiNo);
    c.eq(lrow.blue_entry_id, newEntry, 'online_link_rows cập nhật entry');
    c.eq(countAll(S.m1).m, before.m, 'DK không thêm/bớt trận');

    const solAfter = await teamsOfDk(S.m1, solId);
    c.eq(solAfter.length, 4, 'SOL thêm đội 4');
    const s1 = solAfter.find((x) => x.match_no === 1);
    c.eq(s1.match_status, 'FIN', 'Đội FIN giữ trạng thái');
    c.eq(s1.athletes[1].athlete_name, S.teams.SOL[0].members[1], 'Đội FIN giữ VĐV');
    c.eq(JSON.stringify(s1.scores), JSON.stringify({ total: 8.5 }), 'Đội FIN giữ điểm');
    c.eq(solAfter.find((x) => x.match_no === 2).athletes[1].athlete_name, 'VĐV mới đội 2', 'Đội WAI cập nhật VĐV');
    c.eq(linkRows(S.m1, solId).find((x) => x.match_no === 4)?.entry_id, solTeams[3].entryId, 'online_link_rows đội mới');
    c.check(links(S.m1).every((x) => x.package_version === 2), 'online_link chưa lên version 2');
    c.eq(r.body.data.divisions.find((x) => x.id === S.div.hc.id).competitionDkId, S.dkId[S.div.hc.id], 'HC giữ nội dung');
  });

  t.test({
    id: 'ONL-08', title: 'Nạp lại phiên bản mới khi chưa thi trận nào: thay toàn bộ (sơ đồ HC thêm VĐV → bốc thăm lại)',
    kind: 'happy', priority: 'P1',
    steps: ['Gói v3: HC thêm 1 VĐV (7 VĐV), DOL bỏ 1 VĐV', 'Nạp v3'],
    expected: 'HC mode=replace, giữ competition_dk_id, 6 trận đúng bộ tạo; DOL mode=replace còn 3 bài; online_link_rows khớp; nội dung đã thi (DK, SOL) không bị đụng (DK vẫn báo bỏ qua trận 1 đã FIN)',
  }, async (c) => {
    const hcAth3 = [...S.hcAth, { name: 'Nữ HC 7', unit: 'CLB BTA D', entryId: uuid(), birthYear: 2012, priority: null }];
    const hc3 = hcDivision({ id: S.div.hc.id, name: S.div.hc.name, athletes: hcAth3 });
    const dol3 = teamDivision('DOL', { id: S.div.DOL.id, name: S.div.DOL.name, teams: S.teams.DOL.slice(0, 3) });
    const solNow = (await teamsOfDk(S.m1, S.dkId[S.div.SOL.id])).length;
    const divs3 = S.pkg2.divisions.map((d) => (d.id === hc3.id ? hc3 : d.id === dol3.id ? dol3 : d));
    S.pkg3 = buildPackage({ event: { ...S.event, packageVersion: 3 }, courtNo: 1, divisions: divs3 });
    const r = await importFile(S.m1, { package: S.pkg3 });
    c.eq(r.status, 200, 'HTTP ' + JSON.stringify(r.body).slice(0, 200));
    const hc = divOf(r, hc3.id);
    c.eq(hc.mode, 'replace', 'HC mode');
    c.eq(hc.competitionDkId, S.dkId[hc3.id], 'HC giữ competition_dk_id');
    const got = await matchesOf(S.m1, hc.competitionDkId);
    c.eq(got.length, 6, 'HC 7 VĐV → 6 trận');
    const ath = bracket.athletesFromHCRows(hc3.sheetName, hc3.data);
    const merged = bracket.mergeSheetMatches([{ sheetName: hc3.sheetName, matches: bracket.generateKnockoutMatches(ath, 'top'), weight: bracket.sheetWeight(hc3.sheetName, ath) }]);
    c.eq(got.map((m) => `${m.match_no}:${m.red_name}/${m.blue_name}`).join(','), merged.map((m) => `${m.matchNo}:${m.red_name}/${m.blue_name}`).join(','), 'Sơ đồ khác bộ tạo');
    c.eq(linkRows(S.m1, hc.competitionDkId).length, 6, 'online_link_rows HC');
    const dol = divOf(r, dol3.id);
    c.eq(dol.mode, 'replace', 'DOL mode');
    c.eq((await teamsOfDk(S.m1, dol.competitionDkId)).length, 3, 'DOL còn 3 bài');
    c.eq(linkRows(S.m1, dol.competitionDkId).length, 3, 'online_link_rows DOL');
    // DK: gói v3 = v2, trận 1 (FIN) vẫn khác gói → tiếp tục báo bỏ qua, không cập nhật gì thêm
    const dk = divOf(r, S.div.dk.id);
    c.eq(`${dk.mode} ${dk.counts.update}/${dk.counts.skip}/${dk.counts.add}/${dk.counts.remove}`, 'partial 0/1/0/0', 'DK đã thi, không đổi');
    c.eq((await teamsOfDk(S.m1, S.dkId[S.div.SOL.id])).length, solNow, 'SOL không đổi');
  });

  t.test({
    id: 'ONL-09', title: 'Nạp lỗi giữa chừng (nội dung sau bị trùng số trận) → rollback toàn bộ, không để dữ liệu dở dang',
    kind: 'error', priority: 'P0',
    steps: ['Gói mới (giải khác) gồm 1 nội dung DOL hợp lệ + 1 nội dung DK có 2 dòng cùng số trận', 'POST import-file'],
    expected: 'HTTP 400 Gói dữ liệu bị lỗi; nội dung DOL hợp lệ KHÔNG được tạo; số bản ghi không đổi',
  }, async (c) => {
    const before = countAll(S.m1);
    const ok = teamDivision('DOL', { name: `Hợp lệ ${S.tag}`, teams: teamsOf(2, 1, 'OK') });
    const bad = dkDrawnDivision({ name: `Trùng số ${S.tag}`, athletes: athletesOf(4, 'Trùng') });
    bad.data[2][0] = bad.data[1][0];
    const pkg = buildPackage({ event: { id: uuid(), name: 'Giải lỗi', slug: 'giai-loi', packageVersion: 1 }, courtNo: 1, divisions: [ok, bad] });
    const r = await importFile(S.m1, { package: pkg });
    c.eq(r.status, 400, 'HTTP ' + JSON.stringify(r.body).slice(0, 200));
    c.eq(r.body?.message, 'Gói dữ liệu bị lỗi', 'message');
    c.check(String(r.body?.detail || '').includes('trùng'), 'detail: ' + r.body?.detail);
    c.eq(JSON.stringify(countAll(S.m1)), JSON.stringify(before), 'Có dữ liệu dở dang');
  });

  t.test({
    id: 'ONL-10', title: 'Chỉ nạp các nội dung được chọn (divisionIds)',
    kind: 'happy', priority: 'P2',
    steps: ['Gói giải mới 2 nội dung (TUV, VON)', 'POST import-file { divisionIds: [TUV] }', 'Gửi divisionIds không có trong gói'],
    expected: 'Chỉ TUV được tạo + online_link; id không có trong gói → 400',
  }, async (c) => {
    const tuv = teamDivision('TUV', { name: `Chọn TUV ${S.tag}`, teams: teamsOf(2, 2, 'Chọn') });
    const von = teamDivision('VON', { name: `Không chọn ${S.tag}`, teams: teamsOf(1, 2, 'Không') });
    const pkg = buildPackage({ event: { id: uuid(), name: `Giải chọn ${S.tag}`, slug: 'giai-chon', packageVersion: 4 }, courtNo: 2, divisions: [tuv, von] });
    const r = await importFile(S.m1, { package: pkg, divisionIds: [tuv.id] });
    c.eq(r.status, 200, 'HTTP ' + JSON.stringify(r.body).slice(0, 200));
    c.eq(r.body.data.divisions.length, 1, 'Số nội dung được nạp');
    const ls = links(S.m1);
    c.check(ls.some((x) => x.online_division_id === tuv.id && x.court_no === 2 && x.package_version === 4), 'Thiếu online_link TUV');
    c.check(!ls.some((x) => x.online_division_id === von.id), 'VON không được chọn mà vẫn nạp');
    const bad = await importFile(S.m1, { package: pkg, divisionIds: ['khong-co'] });
    c.eq(bad.status, 400, 'divisionIds sai');
    const local = (await S.m1.api.get('/cloud/events/local')).body?.data || [];
    const ev = local.find((x) => x.eventId === S.event.id);
    c.check(ev && ev.packageVersion === 3 && ev.eventName === S.event.name && ev.divisions.length === 7, 'GET /cloud/events/local: ' + JSON.stringify(ev).slice(0, 200));
  });

  t.test({
    id: 'ONL-11', title: 'Chưa kích hoạt bản quyền / mất mạng: liệt kê & nạp từ máy chủ báo lỗi rõ ràng',
    kind: 'error', priority: 'P1',
    steps: ['Máy chưa có deviceToken: GET /api/cloud/events, POST /api/cloud/events/:id/import', 'Có deviceToken nhưng máy chủ không truy cập được: GET /api/cloud/events, GET /:id/preview'],
    expected: 'Chưa kích hoạt → 409 code NO_TOKEN, message nhắc kích hoạt bản quyền; mất mạng → 503 code NETWORK_ERROR, message gợi ý nhập gói từ file',
  }, async (c) => {
    const a = await S.m1.api.get('/cloud/events');
    c.eq(a.status, 409, 'GET events không token');
    c.eq(a.body?.code, 'NO_TOKEN', 'code');
    c.check(/kích hoạt bản quyền/.test(a.body?.message || ''), 'message: ' + a.body?.message);
    const b = await S.m1.api.post(`/cloud/events/${S.event.id}/import`, { courtNo: 1 });
    c.eq(b.status, 409, 'import không token');
    sessionSet(S.m1, 'deviceToken', 'e2e-fake-token');
    try {
      const n = await S.m1.api.get('/cloud/events');
      c.eq(n.status, 503, 'GET events mất mạng');
      c.eq(n.body?.code, 'NETWORK_ERROR', 'code');
      c.check(/từ file/.test(n.body?.message || ''), 'message: ' + n.body?.message);
      const p = await S.m1.api.get(`/cloud/events/${S.event.id}/preview?court=1`);
      c.eq(p.status, 503, 'preview mất mạng');
    } finally {
      sqlite(S.m1.dbPath, "DELETE FROM client_session WHERE key = 'deviceToken'");
    }
  });

  t.test({
    id: 'ONL-12', title: 'Trận của nội dung không thuộc Giải trực tuyến kết thúc → không hẹn sao lưu kết quả',
    kind: 'error', priority: 'P2',
    steps: ['Tạo nội dung DK thường (nhập Excel)', 'Kết thúc 1 trận', 'GET /api/cloud/events/result-backup'],
    expected: 'triggers không tăng, không có lịch hẹn',
  }, async (c) => {
    const before = (await S.m1.api.get('/cloud/events/result-backup')).body.data;
    const id = await importLikeExcel(S.m1, 'DK-thuong', S.div.dk.data);
    const m = (await matchesOf(S.m1, id))[0];
    await S.m1.api.put(`/competition-match/${m.id}/winner`, { winner: 'blue' });
    await sleep(500);
    const after = (await S.m1.api.get('/cloud/events/result-backup')).body.data;
    c.eq(after.triggers, before.triggers, 'triggers');
    c.eq(after.pending, false, 'pending');
  });

  t.test({
    id: 'ONL-13', title: 'Trận/bài của nội dung Giải trực tuyến FIN → hẹn 1 bản sao lưu TOURNAMENT_END (gộp), bản sao lưu có online_link',
    kind: 'happy', priority: 'P0',
    steps: [
      'Máy 2 kích hoạt key thật (backend local), thời gian gộp rút còn 6 giây (ONLINE_RESULT_BACKUP_DELAY_MS)',
      'Nạp gói, kết thúc 1 trận DK (PUT winner) + 1 bài SOL (save-score) liên tiếp',
      'Đợi sao lưu, xem /api/cloud/backups; tải bản sao lưu',
    ],
    expected: 'API chấm điểm trả ngay (< 1 giây); có lịch hẹn; sau ~6 giây có ĐÚNG 1 bản TOURNAMENT_END READY mới; file sao lưu chứa online_link + online_link_rows và trận FIN',
  }, async (c) => {
    const A = await createAdminWithPool('onl' + S.tag, { computers: 5, phones: 5 });
    const email = `e2e-onl-${S.tag}@test.local`;
    const key = await createKey(A.admin, { maxComputers: 2, maxPhones: 2, userEmail: email, userFullName: `KH giải trực tuyến ${S.tag}` });
    S.m2 = await startMachine({ name: 'onl-m2', port: 6841, extraEnv: { ONLINE_RESULT_BACKUP_DELAY_MS: '6000' } });
    const act = await activate(S.m2, key.licenseKey);
    c.eq(act.status, 200, 'Kích hoạt ' + JSON.stringify(act.body).slice(0, 150));
    const tdOf = async () => ((await S.m2.api.get('/cloud/backups')).body?.data?.items || []).filter((b) => b.kind === 'TOURNAMENT_END');
    const pre = (await tdOf()).length;
    const r = await importFile(S.m2, { package: S.pkg1 });
    c.eq(r.status, 200, 'Nạp gói');
    const ids = Object.fromEntries(r.body.data.divisions.map((x) => [x.id, x.competitionDkId]));
    const m = (await matchesOf(S.m2, ids[S.div.dk.id]))[0];
    const t0 = Date.now();
    const w = await S.m2.api.put(`/competition-match/${m.id}/winner`, { winner: 'blue' });
    c.eq(w.status, 200, 'PUT winner');
    c.check(Date.now() - t0 < 1000, `API chấm điểm chậm: ${Date.now() - t0}ms`);
    const tm = (await teamsOfDk(S.m2, ids[S.div.SOL.id]))[0];
    const sv = await S.m2.api.post('/competition-match-team/save-score', { match_id: tm.id, scores: { total: 9 }, config_system: {} });
    c.eq(sv.status, 200, 'save-score');
    const st = await waitFor(async () => {
      const s = (await S.m2.api.get('/cloud/events/result-backup')).body.data;
      return s.triggers >= 2 ? s : null;
    }, { timeout: 5000, label: 'ghi nhận trận FIN' });
    c.check(st.pending || st.running || st.lastBackupAt, 'Không có lịch hẹn sao lưu: ' + JSON.stringify(st));
    const done = await waitFor(async () => {
      const s = (await S.m2.api.get('/cloud/events/result-backup')).body.data;
      if (s.lastError) throw new Error(s.lastError);
      return s.lastBackupId ? s : null;
    }, { timeout: 90000, interval: 1000, label: 'sao lưu TOURNAMENT_END' });
    await sleep(8000); // đủ thời gian để lộ thêm bản thừa nếu không gộp
    const list = await tdOf();
    c.eq(list.length - pre, 1, 'Số bản TOURNAMENT_END mới (phải gộp còn 1)');
    const b = list.find((x) => x.id === done.lastBackupId);
    c.check(b && b.status === 'READY', 'Bản sao lưu chưa READY: ' + JSON.stringify(b).slice(0, 200));
    // Tải về kiểm nội dung (đường dẫn tải của quản trị)
    const u = await be.get(`/backups/${b.id}/download-url`, { token: A.admin });
    c.eq(u.status, 200, 'download-url');
    const raw = zlib.gunzipSync(await download(u.body.url));
    const f = path.join(S.m2.dataDir, 'onl-backup.sqlite');
    fs.writeFileSync(f, raw);
    c.eq(sqlite(f, 'SELECT COUNT(*) AS n FROM online_link').n, 7, 'online_link trong bản sao lưu');
    c.check(sqlite(f, 'SELECT COUNT(*) AS n FROM online_link_rows').n > 0, 'online_link_rows trong bản sao lưu');
    c.eq(sqlite(f, 'SELECT match_status, winner FROM competition_match WHERE id = ?', [m.id]).winner, 'blue', 'Trận FIN trong bản sao lưu');
    S.customerEmail = email;
  });

  t.test({
    id: 'ONL-14', title: 'Đa luyện/Song luyện có số người/đội khác chuẩn (3, 5 người) → tách đội theo ô thứ tự, không lệch VĐV',
    kind: 'error', priority: 'P1',
    steps: ['Gói DAL: đội 1 có 3 người, đội 2 có 5 người, đội 3 có 4 người', 'Nạp từ file'],
    expected: '3 đội, mỗi đội đúng VĐV của mình (3/5/4), online_link_rows.entry_id theo thứ tự thi',
  }, async (c) => {
    const teams = [3, 5, 4].map((n, i) => ({ unit: `CLB BTA ĐL${i + 1}`, members: Array.from({ length: n }, (_, k) => `ĐL ${i + 1}.${k + 1}`), entryId: uuid() }));
    const dal = teamDivision('DAL', { name: `Đa luyện lệch ${S.tag}`, teams });
    const pkg = buildPackage({ event: { id: uuid(), name: `Giải ĐL ${S.tag}`, slug: 'giai-dl', packageVersion: 1 }, courtNo: 1, divisions: [dal] });
    const r = await importFile(S.m1, { package: pkg });
    c.eq(r.status, 200, 'HTTP ' + JSON.stringify(r.body).slice(0, 200));
    const dkId = r.body.data.divisions[0].competitionDkId;
    const got = await teamsOfDk(S.m1, dkId);
    c.eq(got.length, 3, 'Số đội');
    teams.forEach((tm, i) => {
      const g = got.find((x) => x.match_no === i + 1);
      c.eq(g.athletes.map((a) => a.athlete_name).join('|'), tm.members.join('|'), `Đội ${i + 1}`);
      c.eq(g.team_name, tm.unit, `Đơn vị đội ${i + 1}`);
    });
    c.eq(linkRows(S.m1, dkId).map((x) => x.entry_id).join(','), teams.map((x) => x.entryId).join(','), 'online_link_rows');
  });

  // ───────────── GIAI ĐOẠN B: luồng thật với backend (API thiết bị /client/v1/events) ─────────────
  const P = {}; // dữ liệu dùng chung của luồng thật
  const pt = (m, p, body) => (m === 'get' ? be.get(p, { token: P.pt }) : be[m](p, body, { token: P.pt }));
  const need = (r, label, okStatus = [200, 201]) => {
    if (!okStatus.includes(r.status)) throw new Error(`${label}: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    return r.body;
  };
  const backendReady = async () => (await be.get('/client/v1/events')).status !== 404;

  t.test({
    id: 'ONL-20', title: 'Luồng thật: tạo giải trên cổng → đơn vị đăng ký → duyệt → khoá/bốc thăm → máy liệt kê giải',
    kind: 'happy', priority: 'P0',
    steps: [
      'Khách hàng (key thật) kích hoạt máy desktop, đăng nhập cổng (SSO)',
      'Tạo giải 2 sân: DK Nam 45kg (bốc thăm trên cổng, sân 1), DK Nữ 42kg (chưa bốc thăm, sân 1), Song luyện (bốc thăm, sân 1), Đơn luyện (sân 2)',
      '2 đơn vị nhận mã mời, đăng ký VĐV/suất, đồng ý điều khoản, nộp; BTC duyệt; khoá nội dung, bốc thăm',
      'Máy: GET /api/cloud/events',
    ],
    expected: 'Máy thấy giải: tên, ngày, 2 sân, packageVersion > 0, chưa nạp (local = null, upToDate = false)',
  }, async (c) => {
    if (!(await backendReady())) { c.note('Backend chưa có API thiết bị /client/v1/events'); return 'skip'; }
    const A = await createAdminWithPool('onlb' + S.tag, { computers: 5, phones: 5 });
    const key = await createKey(A.admin, { maxComputers: 2, maxPhones: 2, durationDays: 60, userEmail: `e2e-onlb-${S.tag}@test.local`, userFullName: `BTC ${S.tag}`, userOrganization: `LĐ ${S.tag}` });
    P.m = await startMachine({ name: 'onl-m3', port: 6842, extraEnv: { ONLINE_RESULT_BACKUP_DELAY_MS: '5000' } });
    need(await activate(P.m, key.licenseKey), 'Kích hoạt máy');
    const link = need(await P.m.api.post('/cloud/portal-link', {}), 'portal-link');
    const sso = need(await be.post('/auth/portal-sso', { token: new URL(link.data.url).searchParams.get('token') }), 'portal-sso');
    P.pt = sso.access_token;
    const today = new Date().toISOString().slice(0, 10);
    const ev = need(await pt('post', '/portal/events', { name: `Giải thật E2E ${S.tag}`, startsAt: today, endsAt: today, courts: 2, location: 'NTĐ E2E' }), 'Tạo giải');
    P.ev = ev;
    need(await pt('post', `/portal/events/${ev.id}/open`), 'Mở đăng ký');
    const mk = async (body) => need(await pt('post', `/portal/events/${ev.id}/divisions`, body), 'Tạo nội dung ' + body.name);
    P.dk1 = await mk({ kind: 'DK', name: `Nam 45kg ${S.tag}`, gender: 'M', weightFrom: 40, weightTo: 45, courtNo: 1, sortOrder: 1 });
    P.dk2 = await mk({ kind: 'DK', name: `Nữ 42kg ${S.tag}`, gender: 'F', weightTo: 42, courtNo: 1, sortOrder: 2 });
    P.sol = await mk({ kind: 'SOL', name: `Song luyện ${S.tag}`, gender: 'MIXED', teamSizeMin: 2, teamSizeMax: 2, courtNo: 1, sortOrder: 3 });
    P.dol = await mk({ kind: 'DOL', name: `Đơn luyện ${S.tag}`, gender: 'MIXED', teamSizeMin: 1, teamSizeMax: 1, courtNo: 2, sortOrder: 4 });
    const units = [
      { name: `CLB BTA Rồng ${S.tag}`, men: 3, women: 2 },
      { name: `CLB BTA Hổ ${S.tag}`, men: 2, women: 1 },
    ];
    P.names = {};
    for (const [ui, u] of units.entries()) {
      const added = need(await pt('post', `/portal/events/${ev.id}/units`, { name: u.name }), 'Thêm đơn vị');
      const red = need(await be.post('/auth/unit/redeem', { code: added.account.inviteCode, password: 'DonVi@12345' }), 'Đổi mã mời');
      const ut = red.access_token;
      const ath = [];
      for (let i = 0; i < u.men; i++) ath.push({ fullName: `Nam ${ui + 1}-${i + 1} ${S.tag}`, gender: 'M', birthDate: '2010-05-01', weightKg: 43 });
      for (let i = 0; i < u.women; i++) ath.push({ fullName: `Nữ ${ui + 1}-${i + 1} ${S.tag}`, gender: 'F', birthDate: '2011-03-02', weightKg: 40 });
      const items = need(await be.post('/unit/athletes/bulk', { athletes: ath }, { token: ut }), 'Thêm VĐV').items;
      const men = items.filter((a) => a.gender === 'M');
      const women = items.filter((a) => a.gender === 'F');
      const entry = async (divisionId, athleteIds) => need(await be.post('/unit/entries', { divisionId, athleteIds }, { token: ut }), 'Đăng ký');
      for (const a of men) await entry(P.dk1.id, [a.id]);
      for (const a of women) await entry(P.dk2.id, [a.id]);
      await entry(P.sol.id, [men[0].id, women[0].id]);
      await entry(P.dol.id, [men[1].id]);
      const terms = need(await be.get('/unit/terms', { token: ut }), 'Điều khoản');
      need(await be.post('/unit/consent', { termsVersion: terms.version }, { token: ut }), 'Đồng ý');
      need(await be.post('/unit/submit', undefined, { token: ut }), 'Nộp hồ sơ');
      P.names[u.name] = items.map((a) => a.fullName);
    }
    const eus = need(await pt('get', `/portal/events/${ev.id}/units`), 'DS đơn vị').items;
    for (const eu of eus) need(await pt('patch', `/portal/event-units/${eu.id}/review`, { status: 'APPROVED' }), 'Duyệt');
    for (const d of [P.dk1, P.dk2, P.sol, P.dol]) need(await pt('post', `/portal/divisions/${d.id}/lock`), 'Khoá ' + d.name);
    for (const d of [P.dk1, P.sol]) {
      need(await pt('post', `/portal/divisions/${d.id}/draw`, { byePosition: 'TOP', seed: 'e2e-' + S.tag }), 'Bốc thăm ' + d.name);
      need(await pt('post', `/portal/divisions/${d.id}/draw/lock`), 'Chốt sơ đồ ' + d.name);
    }
    need(await pt('post', `/portal/events/${ev.id}/start`), 'Bắt đầu giải');
    const r = await P.m.api.get('/cloud/events');
    c.eq(r.status, 200, 'GET /cloud/events ' + JSON.stringify(r.body).slice(0, 200));
    const me = r.body.data.find((x) => x.id === ev.id);
    c.check(me, 'Máy không thấy giải');
    c.eq(me.name, ev.name, 'Tên giải');
    c.eq(me.courts, 2, 'Số sân');
    c.check(me.packageVersion > 0, 'packageVersion');
    c.eq(me.local, null, 'Chưa nạp');
    c.eq(me.upToDate, false, 'upToDate');
    P.version = me.packageVersion;
  });

  t.test({
    id: 'ONL-21', title: 'Luồng thật: xem trước gói sân 1 (chỉ nội dung sân 1, đúng loại đã/chưa bốc thăm)',
    kind: 'happy', priority: 'P0',
    steps: ['GET /api/cloud/events/:id/preview?court=1'],
    expected: '3 nội dung (DK đã bốc thăm 5 VĐV → 4 trận, DK chưa bốc thăm 3 VĐV → máy tự bốc thăm 2 trận, Song luyện 2 đội), mode=new; Đơn luyện (sân 2) không có',
  }, async (c) => {
    if (!P.ev) return 'skip';
    const r = await P.m.api.get(`/cloud/events/${P.ev.id}/preview?court=1`);
    c.eq(r.status, 200, 'HTTP ' + JSON.stringify(r.body).slice(0, 200));
    const d = r.body.data;
    c.eq(d.packageVersion, P.version, 'packageVersion');
    c.eq(d.courtNo, 1, 'courtNo');
    c.eq(d.divisions.map((x) => x.id).sort().join(), [P.dk1.id, P.dk2.id, P.sol.id].sort().join(), 'Nội dung sân 1');
    c.check(d.divisions.every((x) => x.mode === 'new'), 'mode');
    const by = Object.fromEntries(d.divisions.map((x) => [x.id, x]));
    c.eq(`${by[P.dk1.id].drawn}/${by[P.dk1.id].counts.add}`, 'true/4', 'DK đã bốc thăm');
    c.eq(`${by[P.dk2.id].drawn}/${by[P.dk2.id].counts.add}`, 'false/2', 'DK chưa bốc thăm');
    c.eq(by[P.sol.id].counts.add, 2, 'Song luyện');
  });

  t.test({
    id: 'ONL-22', title: 'Luồng thật: nạp gói về máy + ack → sơ đồ trên máy = sơ đồ đã chốt trên cổng, cổng thấy máy đã nhận bản mới nhất',
    kind: 'happy', priority: 'P0',
    steps: ['POST /api/cloud/events/:id/import { courtNo: 1 }', 'So competition_dk.data với GET /portal/divisions/:id/draw', 'GET /portal/events/:id/devices', 'GET /api/cloud/events'],
    expected: 'HTTP 200, ack.ok; data DK = data sơ đồ trên cổng; online_link_rows = entry của suất; cổng: máy sân 1, packageVersion = bản mới nhất; máy: upToDate = true',
  }, async (c) => {
    if (!P.ev) return 'skip';
    const r = await P.m.api.post(`/cloud/events/${P.ev.id}/import`, { courtNo: 1 });
    c.eq(r.status, 200, 'HTTP ' + JSON.stringify(r.body).slice(0, 200));
    c.eq(r.body.data.ack?.ok, true, 'ack ' + JSON.stringify(r.body.data.ack));
    P.dkIds = Object.fromEntries(r.body.data.divisions.map((x) => [x.id, x.competitionDkId]));
    const draw = need(await pt('get', `/portal/divisions/${P.dk1.id}/draw`), 'Xem sơ đồ');
    const dk = await dkOf(P.m, P.dkIds[P.dk1.id]);
    c.eq(JSON.stringify(dk.data), JSON.stringify(draw.data), 'Sơ đồ trên máy khác sơ đồ đã chốt');
    const lr = linkRows(P.m, P.dkIds[P.dk1.id]);
    c.eq(JSON.stringify(lr.filter((x) => x.red_entry_id || x.blue_entry_id).map((x) => ({ matchNo: x.match_no, redEntryId: x.red_entry_id, blueEntryId: x.blue_entry_id }))),
      JSON.stringify(draw.rows), 'online_link_rows khác rows của sơ đồ');
    c.eq((await matchesOf(P.m, P.dkIds[P.dk2.id])).length, 2, 'DK chưa bốc thăm: máy tự bốc thăm 2 trận');
    const devs = need(await pt('get', `/portal/events/${P.ev.id}/devices`), 'devices');
    const mine = devs.items.find((x) => x.deviceId === P.m.deviceId);
    c.check(mine, 'Cổng không thấy máy: ' + JSON.stringify(devs).slice(0, 200));
    c.eq(mine.courtNo, 1, 'Sân của máy');
    c.eq(mine.packageVersion, P.version, 'Bản máy đã nhận');
    c.eq(mine.upToDate, true, 'upToDate trên cổng');
    const me = (await P.m.api.get('/cloud/events')).body.data.find((x) => x.id === P.ev.id);
    c.eq(me.upToDate, true, 'upToDate trên máy');
    c.eq(me.local?.packageVersion, P.version, 'local.packageVersion');
  });

  t.test({
    id: 'ONL-23', title: 'Luồng thật: chấm trận/bài → sao lưu TOURNAMENT_END → kết quả hiện ở trang công khai /public/events/:slug/results',
    kind: 'happy', priority: 'P0',
    steps: [
      'DK Nam: trận 1 kết thúc (đỏ thắng) + bảng điểm thay win.1 bằng người thắng ở trận sau',
      'Song luyện: bài 1 = 9.5 điểm, bài 2 = 8 điểm (save-score)',
      'Đợi máy tự sao lưu (gộp ~5 giây) và backend nhập kết quả nền',
      'GET /public/events/:slug/results',
    ],
    expected: 'Trận 1: FIN, winner red, tên/đơn vị VĐV đỏ; trận chờ win.1 hiện tên + đơn vị người thắng; Song luyện: bài 9.5 hạng 1, bài 8 hạng 2; không lộ số định danh/ngày sinh',
  }, async (c) => {
    if (!P.dkIds) return 'skip';
    const dkId = P.dkIds[P.dk1.id];
    const ms = await matchesOf(P.m, dkId);
    const m1 = ms.find((m) => m.match_no === '1');
    need(await P.m.api.put(`/competition-match/${m1.id}/winner`, { winner: 'red' }), 'winner');
    const dk = await dkOf(P.m, dkId);
    const wName = dk.data[m1.row_index + 1][3];
    const wUnit = dk.data[m1.row_index + 1][4];
    let nextNo = null;
    for (let i = 1; i < dk.data.length; i++) {
      const row = [...dk.data[i]];
      let hit = false;
      for (let j = 0; j < row.length; j++) if (String(row[j]).toLowerCase() === 'win.1') { row[j] = wName; row[j + 1] = wUnit; hit = true; }
      if (hit) { need(await P.m.api.put(`/competition-dk/${dkId}/row/${i - 1}`, { data: row }), 'Cập nhật dòng'); nextNo = row[0]; }
    }
    const teams = await teamsOfDk(P.m, P.dkIds[P.sol.id]);
    need(await P.m.api.post('/competition-match-team/save-score', { match_id: teams[0].id, scores: { total: 9.5 }, config_system: {} }), 'save-score 1');
    need(await P.m.api.post('/competition-match-team/save-score', { match_id: teams[1].id, scores: { total: 8 }, config_system: {} }), 'save-score 2');
    await waitFor(async () => {
      const s = (await P.m.api.get('/cloud/events/result-backup')).body.data;
      if (s.lastError) throw new Error(s.lastError);
      return s.lastBackupId;
    }, { timeout: 90000, interval: 1000, label: 'sao lưu TOURNAMENT_END' });
    const res = await waitFor(async () => {
      const r = await be.get(`/public/events/${P.ev.slug}/results`);
      const div = r.body?.divisions?.find((x) => x.id === P.dk1.id);
      const sol = r.body?.divisions?.find((x) => x.id === P.sol.id);
      const fin = div?.results?.find((x) => x.matchNo === 1);
      return fin?.status === 'FIN' && sol?.results?.filter((x) => x.status === 'FIN').length === 2 ? r.body : null;
    }, { timeout: 60000, interval: 1000, label: 'kết quả công khai' });
    const div = res.divisions.find((x) => x.id === P.dk1.id);
    const r1 = div.results.find((x) => x.matchNo === 1);
    c.eq(r1.winner, 'red', 'winner');
    c.eq(r1.redName, wName, 'Tên VĐV đỏ');
    if (nextNo != null) {
      const rn = div.results.find((x) => x.matchNo === Number(nextNo));
      c.check(rn && (rn.redName === wName || rn.blueName === wName), 'Trận sau chưa có tên người thắng: ' + JSON.stringify(rn));
      c.check(rn.redUnit === wUnit || rn.blueUnit === wUnit, 'Trận sau thiếu đơn vị người thắng: ' + JSON.stringify(rn));
    }
    const sol = res.divisions.find((x) => x.id === P.sol.id).results;
    const top = sol.find((x) => x.rank === 1);
    c.eq(Number(top?.totalScore), 9.5, 'Bài hạng 1');
    c.eq(Number(sol.find((x) => x.rank === 2)?.totalScore), 8, 'Bài hạng 2');
    const raw = JSON.stringify(res);
    c.check(!/2010-05-01|2011-03-02|birthDate|idNumber/.test(raw), 'Lộ dữ liệu cá nhân trên trang công khai');
  });

  t.test({
    id: 'ONL-24', title: 'Luồng thật: BTC đổi sân nội dung (package_version tăng) → máy thấy "Có bản mới", nạp lại không đụng trận đã thi',
    kind: 'happy', priority: 'P1',
    steps: ['PATCH /portal/divisions/:id { courtNo: 1 } cho Đơn luyện', 'Máy GET /api/cloud/events, xem trước, nạp lại sân 1'],
    expected: 'Máy: upToDate=false, packageVersion mới; xem trước: Đơn luyện thêm mới, các nội dung đã thi không bỏ qua/không cập nhật dòng nào; sau nạp: trận FIN giữ nguyên, ack bản mới',
  }, async (c) => {
    if (!P.dkIds) return 'skip';
    need(await pt('patch', `/portal/divisions/${P.dol.id}`, { courtNo: 1 }), 'Đổi sân');
    const me = (await P.m.api.get('/cloud/events')).body.data.find((x) => x.id === P.ev.id);
    c.check(me.packageVersion > P.version, 'packageVersion không tăng');
    c.eq(me.upToDate, false, 'upToDate');
    const pv = await P.m.api.get(`/cloud/events/${P.ev.id}/preview?court=1`);
    c.eq(pv.status, 200, 'preview');
    const by = Object.fromEntries(pv.body.data.divisions.map((x) => [x.id, x]));
    c.eq(by[P.dol.id]?.mode, 'new', 'Đơn luyện');
    for (const id of [P.dk1.id, P.dk2.id, P.sol.id]) {
      c.eq(`${by[id].mode} ${by[id].counts.update}/${by[id].counts.skip}/${by[id].counts.add}`, 'version_only 0/0/0', 'Nội dung ' + by[id].name);
    }
    const before = await matchesOf(P.m, P.dkIds[P.dk1.id]);
    const r = await P.m.api.post(`/cloud/events/${P.ev.id}/import`, { courtNo: 1 });
    c.eq(r.status, 200, 'import');
    c.eq(r.body.data.ack?.ok, true, 'ack');
    const after = await matchesOf(P.m, P.dkIds[P.dk1.id]);
    c.eq(JSON.stringify(after.map((m) => [m.id, m.match_status, m.winner])), JSON.stringify(before.map((m) => [m.id, m.match_status, m.winner])), 'Trận DK thay đổi');
    const mine = need(await pt('get', `/portal/events/${P.ev.id}/devices`), 'devices').items.find((x) => x.deviceId === P.m.deviceId);
    c.eq(mine.packageVersion, me.packageVersion, 'Cổng ghi nhận bản mới');
  });
  // ───────────── Nhóm sân N13 / N10: gắn giải từ Excel với web, đưa kết quả lên web ─────────────
  t.test({
    id: 'ONL-25', title: 'N13: thiết bị liệt kê nội dung giải (chỉ đọc) → máy ghép nội dung theo tên → gắn vào giải có sẵn',
    kind: 'happy', priority: 'P1',
    steps: ['GET /client/v1/events/:id/divisions (token thiết bị)', 'Máy: GET /api/court/web/link-options?event_id=', 'POST /api/court/web/link { event_id, map }'],
    expected: 'Danh sách nội dung không có dữ liệu VĐV; nội dung đã nạp trên máy tự khớp theo tên; online_link ghi đúng nội dung',
  }, async (c) => {
    if (!P.dkIds) return 'skip';
    const lo = await P.m.api.get(`/court/web/link-options?event_id=${P.ev.id}`);
    c.eq(lo.status, 200, 'link-options ' + JSON.stringify(lo.body).slice(0, 200));
    const d = lo.body.data;
    c.check(d.create_supported, 'create_supported');
    const divIds = d.divisions.map((x) => x.id).sort();
    c.eq(JSON.stringify(divIds), JSON.stringify([P.dk1.id, P.dk2.id, P.sol.id, P.dol.id].sort()), 'Nội dung của giải');
    c.check(!/entryId|athlete|birth|data/.test(JSON.stringify(d.divisions)), 'Danh sách nội dung lộ dữ liệu VĐV');
    const auto = Object.fromEntries(d.matches.filter((m) => m.auto).map((m) => [m.dk_id, m.division_id]));
    c.eq(auto[P.dkIds[P.dk1.id]], P.dk1.id, 'Tự khớp DK Nam');
    c.eq(auto[P.dkIds[P.sol.id]], P.sol.id, 'Tự khớp Song luyện');
    const r = await P.m.api.post('/court/web/link', { event_id: P.ev.id, map: { [P.dkIds[P.dk1.id]]: P.dk1.id }, upload: false });
    c.eq(r.status, 200, 'link ' + JSON.stringify(r.body).slice(0, 200));
    c.eq(r.body.data.linked, 1, 'Số nội dung gắn');
    const row = sqlite(P.m.dbPath, "SELECT online_event_id || '|' || online_division_id AS v FROM online_link WHERE competition_dk_id = ?", [P.dkIds[P.dk1.id]])?.v;
    c.eq(row, `${P.ev.id}|${P.dk1.id}`, 'online_link');
  });

  t.test({
    id: 'ONL-26', title: 'N13 + N10: giải chạy từ Excel → tạo giải mới trên web từ dữ liệu máy → kết quả hiện ở trang công khai',
    kind: 'happy', priority: 'P0',
    steps: [
      'Máy: nhập nội dung DK từ Excel (không qua cổng), trận 1 đỏ thắng',
      'POST /api/court/web/link { mode: "create", name, dk_ids } → backend POST /client/v1/events/from-device',
      'Máy tự gửi bản sao lưu kết quả; GET /public/events/:slug/results',
    ],
    expected: 'Giải mới RUNNING (không mở đăng ký) thuộc khách hàng; nội dung khoá; kết quả trận 1 FIN, đỏ thắng, đúng tên VĐV; máy ghi online_link',
  }, async (c) => {
    if (!P.m) return 'skip';
    const sheet = `DK-Excel ${S.tag}`;
    const header = ['DK', 'Hạng Cân', 'Loại Trận', 'VĐV Giáp Đỏ', 'Tên CLB Đỏ', 'Quốc kỳ Đỏ', 'VĐV Giáp Xanh', 'Tên CLB Xanh', 'Quốc kỳ Xanh', 'CẤP BẬC'];
    const ins = need(await P.m.api.post('/competition-dk', { sheet_name: sheet, file_name: 'excel-e2e.xlsx', data: [header, [1, '48kg - Nam', 'CK', `Lê Excel ${S.tag}`, 'CLB BTA Excel', 'vietnam', `Trần Excel ${S.tag}`, 'CLB BTA Sheet', 'vietnam', '']] }), 'Nhập nội dung');
    const dkId = Number(ins.data?.id ?? ins.data?.lastInsertRowid ?? ins.data);
    c.check(dkId > 0, 'id nội dung ' + JSON.stringify(ins).slice(0, 120));
    need(await P.m.api.put('/court/split', { assignments: [{ competition_dk_id: dkId, match_no: 1, court: null }] }), 'Tạo trận');
    const m1 = (await matchesOf(P.m, dkId)).find((m) => String(m.match_no) === '1');
    need(await P.m.api.put(`/competition-match/${m1.id}/winner`, { winner: 'red' }), 'winner');
    const before = (await P.m.api.get('/cloud/events/result-backup')).body.data.lastBackupId;
    const r = await P.m.api.post('/court/web/link', { mode: 'create', name: `Giải Excel E2E ${S.tag}`, dk_ids: [dkId] });
    c.eq(r.status, 200, 'link create ' + JSON.stringify(r.body).slice(0, 300));
    const ev = r.body.data.event;
    c.eq(r.body.data.linked, 1, 'Số nội dung gắn');
    c.check(!r.body.data.upload_error, 'Gửi kết quả lỗi: ' + r.body.data.upload_error);
    c.check(ev?.slug, 'slug giải mới');
    const mine = need(await pt('get', '/portal/events'), 'DS giải');
    const list = Array.isArray(mine) ? mine : mine.items || [];
    const got = list.find((x) => x.id === ev.id);
    c.eq(got?.status, 'RUNNING', 'Trạng thái giải mới');
    const divs = need(await pt('get', `/portal/events/${ev.id}/divisions`), 'Nội dung').items;
    c.eq(divs.length, 1, 'Số nội dung trên web');
    c.eq(divs[0].name, `Excel ${S.tag}`, 'Tên nội dung (bỏ tiền tố DK-)');
    c.eq(divs[0].status, 'LOCKED', 'Nội dung khoá');
    const link = sqlite(P.m.dbPath, 'SELECT online_division_id AS v FROM online_link WHERE competition_dk_id = ?', [dkId])?.v;
    c.eq(link, divs[0].id, 'online_link');
    c.check(r.body.data.upload?.last?.backup_id && r.body.data.upload.last.backup_id !== before, 'Chưa tạo bản sao lưu mới');
    const res = await waitFor(async () => {
      const x = await be.get(`/public/events/${ev.slug}/results`);
      const div = x.body?.divisions?.find((d) => d.id === divs[0].id);
      const fin = div?.results?.find((y) => y.matchNo === 1);
      return fin?.status === 'FIN' ? fin : null;
    }, { timeout: 60000, interval: 1000, label: 'kết quả công khai giải Excel' });
    c.eq(res.winner, 'red', 'winner');
    c.eq(res.redName, `Lê Excel ${S.tag}`, 'Tên VĐV đỏ');
    c.eq(res.redUnit, 'CLB BTA Excel', 'Đơn vị VĐV đỏ');
    const st = (await P.m.api.get('/court/web/status')).body.data;
    c.eq(st.event?.id, ev.id, 'N10: giải đang gắn');
    c.check(st.last?.count >= 1, 'N10: số kết quả đã lên web');
  });
});
