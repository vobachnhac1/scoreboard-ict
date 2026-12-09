const axios = require('axios');
const matchDb = require('../common/db_competition_match');
const results = require('../results');

/**
 * Tự đồng bộ từng kết quả giữa các máy trong nhóm sân (Figma N5, nguyên tắc 03 – 04).
 *
 * - Trận thay đổi (trạng thái, người thắng, lịch sử chấm) hoặc dòng sheet thay đổi (người thắng điền sang trận
 *   sau) → ghi "cần gửi" cho từng máy trong nhóm. Cứ 3 giây gửi ẢNH CHỤP MỚI NHẤT (không gửi cả file,
 *   gửi lại nhiều lần không trùng). Mất kết nối: xếp hàng, nối lại tự gửi.
 * - Thành viên gửi cho máy chủ nhóm; máy chủ nhóm chuyển tiếp cho các máy còn lại.
 * - Trận nhận ra bằng (competition_dk_id, match_no) – nội dung có cùng id trên mọi máy (chép khi tham gia nhóm).
 * - Gộp theo nội dung, không dựa vào đồng hồ máy: đã xong thắng chưa đấu; hai bản đã xong khác người thắng
 *   thì bản sửa mới hơn (edit_rev lớn hơn) thắng; không phân định được, hoặc kết quả nhập tay khác kết quả
 *   thật → ghi vào danh sách đối chiếu (N8), không ghi đè.
 */
const FLUSH_MS = 3000;
const PORT = 6789;
const MATCH_FIELDS = ['match_status', 'winner', 'config_system', 'referrers', 'red_name', 'red_team', 'blue_name', 'blue_team',
  'match_name', 'team_name', 'row_index', 'court', 'edit_rev', 'result_source', 'edit_reason', 'edited_by'];

const raw = () => matchDb.db.getRawDB();
let group = null; // module group
let court = null; // module court/index
let timer = null;
let appliedSeq = 0;

const addrOf = (ip) => (String(ip).includes(':') ? String(ip) : `${ip}:${PORT}`);

const ensureSchema = () => {
  const db = raw();
  const cols = db.prepare('PRAGMA table_info(competition_match)').all().map((c) => c.name);
  for (const [n, t] of [['edit_rev', 'INTEGER DEFAULT 0'], ['result_source', 'TEXT'], ['edit_reason', 'TEXT'], ['edited_by', 'TEXT']]) {
    if (!cols.includes(n)) db.exec(`ALTER TABLE competition_match ADD COLUMN ${n} ${t}`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS court_sync_outbox (
    peer TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, origin TEXT,
    created_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (peer, kind, ref))`);
  db.exec(`CREATE TABLE IF NOT EXISTS court_sync_state (
    peer TEXT PRIMARY KEY, last_ok_at TEXT, offline_since TEXT, last_error TEXT)`);
  db.exec(`CREATE TABLE IF NOT EXISTS court_sync_conflict (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL, local TEXT, incoming TEXT, from_label TEXT,
    reason TEXT, created_at TEXT DEFAULT (datetime('now')), resolved_at TEXT, resolution TEXT)`);
};

/** Máy cần gửi tới: thành viên → máy chủ nhóm; máy chủ nhóm → mọi thành viên */
const peers = () => {
  const g = group.readGroup();
  if (!g) return [];
  const self = court.getLabel();
  if (g.role === 'member') return [{ label: g.host.label, ip: g.host.ip }];
  return (g.members || []).filter((m) => m.label !== self).map((m) => ({ label: m.label, ip: m.ip }));
};

const enqueue = (kind, ref, { except } = {}) => {
  const list = peers().filter((p) => p.label !== except);
  if (!list.length) return;
  const stmt = raw().prepare("INSERT INTO court_sync_outbox (peer, kind, ref, origin, created_at) VALUES (?, ?, ?, ?, datetime('now')) ON CONFLICT(peer, kind, ref) DO UPDATE SET created_at = excluded.created_at");
  for (const p of list) stmt.run(p.label, kind, ref, except || null);
};

/** Gọi sau khi trận thay đổi trên máy này. edited = sửa kết quả đã có (đổi người thắng) → edit_rev + 1 */
const markMatch = (matchId, { edited = false, reason = null, source = null } = {}) => {
  try {
    if (!group?.readGroup()) return;
    const db = raw();
    const m = db.prepare('SELECT id, competition_dk_id, match_no FROM competition_match WHERE id = ?').get(matchId);
    if (!m) return;
    if (edited || source) {
      db.prepare("UPDATE competition_match SET edit_rev = COALESCE(edit_rev, 0) + ?, edited_by = ?, edit_reason = COALESCE(?, edit_reason), result_source = ? WHERE id = ?")
        .run(edited ? 1 : 0, court.getLabel(), reason, source, m.id);
    }
    enqueue('match', `${m.competition_dk_id}:${parseInt(m.match_no, 10)}`);
  } catch (e) {
    console.log('[court-sync] markMatch error:', e?.message);
  }
};

/** Gọi sau khi dòng sheet (hoặc cả sheet khi rowIndex null) của nội dung thay đổi */
const markDk = (dkId, rowIndex = null) => {
  try {
    if (!group?.readGroup()) return;
    enqueue('dk', rowIndex === null || rowIndex === undefined ? `${dkId}:*` : `${dkId}:${rowIndex}`);
  } catch (e) {
    console.log('[court-sync] markDk error:', e?.message);
  }
};

const findMatch = (dkId, no) =>
  raw().prepare('SELECT * FROM competition_match WHERE competition_dk_id = ? AND CAST(match_no AS INTEGER) = ? ORDER BY id LIMIT 1').get(dkId, no);

const snapshotMatch = (ref) => {
  const [dk, no] = ref.split(':').map(Number);
  const m = findMatch(dk, no);
  if (!m) return null;
  const fields = Object.fromEntries(MATCH_FIELDS.map((f) => [f, m[f] ?? null]));
  const history = raw().prepare('SELECT * FROM competition_match_history WHERE match_id = ? ORDER BY id').all(m.id)
    .map(({ id, match_id: _mid, ...rest }) => rest);
  return { kind: 'match', ref, competition_dk_id: dk, match_no: no, fields, history };
};

const snapshotDk = (ref) => {
  const [dkStr, rowStr] = ref.split(':');
  const d = raw().prepare('SELECT id, data, sheet_name, file_name FROM competition_dk WHERE id = ?').get(Number(dkStr));
  if (!d) return null;
  if (rowStr === '*') return { kind: 'dk', ref, competition_dk_id: d.id, data: d.data };
  let rows = [];
  try { rows = JSON.parse(d.data) || []; } catch { rows = []; }
  const idx = Number(rowStr);
  return { kind: 'dk', ref, competition_dk_id: d.id, row_index: idx, row: rows[idx + 1] ?? null };
};

const isDone = (m) => !!m && (m.match_status === 'FIN' || !!m.winner);
const rank = (s) => ({ WAI: 0, IN: 1, FIN: 2 }[s] ?? 0);

/** Quyết định gộp (không ghi): { action: 'apply' | 'skip' | 'conflict', reason?, local } – dùng chung cho LAN và gói USB (N12) */
const decideMatch = (item) => {
  const local = findMatch(item.competition_dk_id, item.match_no);
  const inc = item.fields || {};
  const lr = Number(local?.edit_rev || 0);
  const ir = Number(inc.edit_rev || 0);
  let accept = false;
  let conflictReason = null;
  // Kết quả nhập tay (N7) chỉ để sân khác đi tiếp: máy của chính sân đó và máy đã có kết quả thật bỏ qua
  if (inc.result_source === 'MANUAL' && local && (local.court === court.getLabel() || (isDone(local) && local.result_source !== 'MANUAL'))) {
    return { action: 'skip', reason: 'MANUAL_IGNORED', local };
  }
  if (!local) accept = true;
  else if (!isDone(local) && isDone(inc)) accept = true;
  else if (isDone(local) && !isDone(inc)) accept = false;
  else if (!isDone(local) && !isDone(inc)) accept = rank(inc.match_status) >= rank(local.match_status) && ir >= lr;
  else if ((local.winner || '').toLowerCase() === (inc.winner || '').toLowerCase()) {
    // Cùng kết quả: giống hệt (cùng lần sửa, cùng số dòng lịch sử) → đã có, không ghi lại
    const same = ir === lr && local.match_status === inc.match_status && (!Array.isArray(item.history)
      || raw().prepare('SELECT COUNT(*) AS n FROM competition_match_history WHERE match_id = ?').get(local.id).n === item.history.length);
    if (same) return { action: 'skip', reason: 'SAME', local };
    accept = ir >= lr;
  }
  else if (local.result_source === 'MANUAL' && inc.result_source !== 'MANUAL') conflictReason = 'MANUAL_VS_REAL';
  else if (ir > lr) accept = true;
  else if (ir < lr) accept = false;
  else conflictReason = 'BOTH_EDITED';
  if (conflictReason) return { action: 'conflict', reason: conflictReason, local };
  // Nội dung đã chốt (R4): không ghi đè kết quả – đưa vào danh sách đối chiếu, mở khoá rồi xử lý
  if (accept && local && results.lockedContents(item.competition_dk_id).length) return { action: 'conflict', reason: 'RESULT_LOCKED', local };
  return { action: accept ? 'apply' : 'skip', local };
};

/** Áp một trận nhận được; trả 'applied' | 'skipped' | 'conflict' */
const applyMatch = (item, fromLabel) => {
  const db = raw();
  const { action, reason: conflictReason, local } = decideMatch(item);
  if (action === 'conflict') {
    const existing = db.prepare('SELECT id FROM court_sync_conflict WHERE ref = ? AND resolved_at IS NULL').get(item.ref);
    const localSnap = JSON.stringify(snapshotMatch(item.ref));
    if (existing) db.prepare('UPDATE court_sync_conflict SET local = ?, incoming = ?, from_label = ?, reason = ? WHERE id = ?').run(localSnap, JSON.stringify(item), fromLabel, conflictReason, existing.id);
    else db.prepare('INSERT INTO court_sync_conflict (ref, local, incoming, from_label, reason) VALUES (?, ?, ?, ?, ?)').run(item.ref, localSnap, JSON.stringify(item), fromLabel, conflictReason);
    return 'conflict';
  }
  if (action !== 'apply') return 'skipped';
  writeMatch(item, local);
  // Máy kia đã chọn bản đúng (bản sửa mới hơn) → đóng mục đối chiếu của trận này trên máy này
  db.prepare("UPDATE court_sync_conflict SET resolved_at = datetime('now'), resolution = 'REMOTE' WHERE ref = ? AND resolved_at IS NULL").run(item.ref);
  return 'applied';
};

/** Ghi ảnh chụp trận vào máy này (thêm nếu chưa có), thay lịch sử chấm */
const writeMatch = (item, local) => {
  const db = raw();
  const inc = item.fields || {};
  const cols = db.prepare('PRAGMA table_info(competition_match)').all().map((c) => c.name);
  const use = MATCH_FIELDS.filter((f) => cols.includes(f));
  let id = local?.id;
  if (id) {
    db.prepare(`UPDATE competition_match SET ${use.map((f) => `${f} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...use.map((f) => inc[f] ?? null), id);
  } else {
    const ins = ['competition_dk_id', 'match_no', ...use];
    id = Number(db.prepare(`INSERT INTO competition_match (${ins.join(', ')}) VALUES (${ins.map(() => '?').join(', ')})`)
      .run(item.competition_dk_id, String(item.match_no), ...use.map((f) => inc[f] ?? null)).lastInsertRowid);
  }
  if (Array.isArray(item.history)) {
    db.prepare('DELETE FROM competition_match_history WHERE match_id = ?').run(id);
    if (item.history.length) {
      const hcols = db.prepare('PRAGMA table_info(competition_match_history)').all().map((c) => c.name).filter((c) => c !== 'id' && c !== 'match_id');
      const huse = hcols.filter((c) => Object.prototype.hasOwnProperty.call(item.history[0], c));
      const stmt = db.prepare(`INSERT INTO competition_match_history (match_id, ${huse.join(', ')}) VALUES (?, ${huse.map(() => '?').join(', ')})`);
      for (const h of item.history) stmt.run(id, ...huse.map((c) => h[c]));
    }
  }
  return id;
};

const applyDk = (item) => {
  const db = raw();
  const d = db.prepare('SELECT id, data FROM competition_dk WHERE id = ?').get(item.competition_dk_id);
  if (!d) return 'skipped';
  if (item.data !== undefined) {
    db.prepare("UPDATE competition_dk SET data = ?, updated_at = datetime('now') WHERE id = ?").run(item.data, d.id);
    return 'applied';
  }
  let rows = [];
  try { rows = JSON.parse(d.data) || []; } catch { return 'skipped'; }
  if (!Array.isArray(item.row) || item.row_index < 0 || item.row_index + 1 >= rows.length) return 'skipped';
  const cur = rows[item.row_index + 1];
  const next = item.row.slice();
  // Không lùi tên người thắng đã ghép về "win.N" (gói/ảnh chụp cũ hơn)
  if (Array.isArray(cur)) for (const [n, u] of [[3, 4], [6, 7]]) {
    if (/^win\.\d+$/i.test(String(next[n] ?? '').trim()) && cur[n] && !/^win\.\d+$/i.test(String(cur[n]).trim())) { next[n] = cur[n]; next[u] = cur[u]; }
  }
  if (JSON.stringify(next) === JSON.stringify(cur)) return 'skipped';
  rows[item.row_index + 1] = next;
  db.prepare("UPDATE competition_dk SET data = ?, updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(rows), d.id);
  return 'applied';
};

/** Nhận từ máy khác (LAN, hoặc gói USB – N12) */
const push = ({ group_id: gid, from, items }) => {
  const g = group.readGroup();
  if (!g || g.id !== gid) throw Object.assign(new Error('Không cùng nhóm sân'), { status: 409 });
  const result = { applied: 0, skipped: 0, conflict: 0 };
  const db = raw();
  db.transaction(() => {
    for (const it of items || []) {
      const r = it.kind === 'match' ? applyMatch(it, from?.label) : it.kind === 'dk' ? applyDk(it) : 'skipped';
      result[r] += 1;
      // Máy chủ nhóm chuyển tiếp cho các máy khác (trừ máy gửi)
      if (r === 'applied' && g.role === 'host') enqueue(it.kind, it.ref, { except: from?.label });
    }
  })();
  if (result.applied) appliedSeq += 1;
  return result;
};

// ───────── Đối chiếu (N8) và nhập tay (N7) ─────────

const sheetRows = (dkId) => {
  const d = raw().prepare('SELECT data, sheet_name FROM competition_dk WHERE id = ?').get(dkId);
  let rows = [];
  try { rows = JSON.parse(d?.data || '[]') || []; } catch { rows = []; }
  return { rows, sheet_name: d?.sheet_name || '' };
};
const sheetRowOf = (rows, no) => rows.slice(1).find((r) => Array.isArray(r) && parseInt(r[0], 10) === Number(no)) || null;
const sideOf = (row, w) => {
  if (!row) return { name: null, unit: null };
  return String(w || '').toLowerCase() === 'red' ? { name: row[3] ?? null, unit: row[4] ?? null } : String(w || '').toLowerCase() === 'blue' ? { name: row[6] ?? null, unit: row[7] ?? null } : { name: null, unit: null };
};

/** Trận sau đã ghép người thắng `old` (tên + đơn vị): chưa đấu thì đổi được, đã đấu thì cần xử lý tay */
const dependents = (dkId, matchNo, oldSide) => {
  if (!oldSide?.name) return [];
  const { rows } = sheetRows(dkId);
  const out = [];
  rows.slice(1).forEach((r, i) => {
    if (!Array.isArray(r) || parseInt(r[0], 10) <= Number(matchNo)) return;
    for (const [nameIdx, side] of [[3, 'red'], [6, 'blue']]) {
      if (String(r[nameIdx] ?? '') === String(oldSide.name) && String(r[nameIdx + 1] ?? '') === String(oldSide.unit ?? '')) {
        const m = findMatch(dkId, parseInt(r[0], 10));
        out.push({ row_index: i, match_no: parseInt(r[0], 10), side, played: isDone(m) || m?.match_status === 'IN', round: r[2] ?? null });
      }
    }
  });
  return out;
};

const conflicts = () => {
  const list = raw().prepare('SELECT * FROM court_sync_conflict WHERE resolved_at IS NULL ORDER BY id').all();
  return list.map((c) => {
    const local = JSON.parse(c.local || 'null');
    const incoming = JSON.parse(c.incoming || 'null');
    const [dk, no] = c.ref.split(':').map(Number);
    const { rows, sheet_name: sheet } = sheetRows(dk);
    const row = sheetRowOf(rows, no);
    const lw = local?.fields?.winner;
    const iw = incoming?.fields?.winner;
    return {
      id: c.id,
      ref: c.ref,
      reason: c.reason,
      from_label: c.from_label,
      created_at: c.created_at,
      competition_dk_id: dk,
      match_no: no,
      sheet_name: sheet,
      red: sideOf(row, 'red'),
      blue: sideOf(row, 'blue'),
      local: { ...local?.fields, winner_side: sideOf(row, lw), last_score: local?.history?.slice(-1)[0] || null },
      incoming: { ...incoming?.fields, winner_side: sideOf(row, iw), last_score: incoming?.history?.slice(-1)[0] || null },
      // Ảnh hưởng nếu chọn bản của máy kia (người thắng khác bản máy này)
      affected_if_incoming: lw && iw && lw !== iw ? dependents(dk, no, sideOf(row, lw)) : [],
      affected_if_local: lw && iw && lw !== iw ? dependents(dk, no, sideOf(row, iw)) : [],
    };
  });
};

/** Thay người thắng cũ bằng người thắng mới ở các trận sau CHƯA ĐẤU; trả danh sách trận đã đổi / cần xử lý */
const repointDependents = (dkId, matchNo, oldSide, newSide) => {
  const deps = dependents(dkId, matchNo, oldSide);
  if (!deps.length || !newSide?.name) return { changed: [], blocked: deps.filter((d) => d.played) };
  const db = raw();
  const d = db.prepare('SELECT data FROM competition_dk WHERE id = ?').get(dkId);
  const rows = JSON.parse(d.data);
  const changed = [];
  for (const dep of deps.filter((x) => !x.played)) {
    const r = rows[dep.row_index + 1];
    const idx = dep.side === 'red' ? 3 : 6;
    r[idx] = newSide.name;
    r[idx + 1] = newSide.unit;
    changed.push(dep);
  }
  db.prepare("UPDATE competition_dk SET data = ?, updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(rows), dkId);
  for (const c of changed) markDk(dkId, c.row_index);
  return { changed, blocked: deps.filter((x) => x.played) };
};

/** Chọn bản đúng cho một mục đối chiếu; bản được chọn thành bản sửa mới nhất và gửi cho mọi máy */
const resolveConflict = (id, { choose }) => {
  const db = raw();
  const c = db.prepare('SELECT * FROM court_sync_conflict WHERE id = ? AND resolved_at IS NULL').get(Number(id));
  if (!c) throw Object.assign(new Error('Mục đối chiếu không còn'), { status: 404 });
  const incoming = JSON.parse(c.incoming);
  const localSnap = JSON.parse(c.local || 'null');
  const [dk, no] = c.ref.split(':').map(Number);
  const locks = choose === 'incoming' ? results.lockedContents(dk) : [];
  if (locks.length) throw Object.assign(new Error(results.lockedMessage(locks)), { status: 423, code: 'RESULT_LOCKED' });
  const local = findMatch(dk, no);
  const { rows } = sheetRows(dk);
  const row = sheetRowOf(rows, no);
  const oldW = local?.winner;
  let result = { changed: [], blocked: [] };
  db.transaction(() => {
    if (choose === 'incoming') writeMatch(incoming, local);
    const m = findMatch(dk, no);
    const rev = Math.max(Number(localSnap?.fields?.edit_rev || 0), Number(incoming?.fields?.edit_rev || 0)) + 1;
    db.prepare('UPDATE competition_match SET edit_rev = ?, result_source = NULL, edited_by = ? WHERE id = ?').run(rev, court.getLabel(), m.id);
    if (choose === 'incoming' && oldW && String(oldW).toLowerCase() !== String(incoming.fields?.winner || '').toLowerCase()) {
      result = repointDependents(dk, no, sideOf(row, oldW), sideOf(row, incoming.fields?.winner));
    }
    db.prepare("UPDATE court_sync_conflict SET resolved_at = datetime('now'), resolution = ? WHERE id = ?").run(choose === 'incoming' ? 'INCOMING' : 'LOCAL', c.id);
  })();
  enqueue('match', c.ref);
  appliedSeq += 1;
  return { resolved: true, ...result };
};

/** N7: nhập tay người thắng của trận ở sân khác khi kết quả chưa về (đánh dấu "nhập tay") */
const manualWinner = ({ competition_dk_id: dkId, match_no: no, winner, reporter }) => {
  const w = String(winner || '').toLowerCase();
  if (!['red', 'blue'].includes(w)) throw Object.assign(new Error('Chọn người thắng'), { status: 400 });
  if (!String(reporter || '').trim()) throw Object.assign(new Error('Ghi người báo kết quả'), { status: 400 });
  const m = findMatch(Number(dkId), Number(no));
  if (!m) throw Object.assign(new Error('Không tìm thấy trận'), { status: 404 });
  if (isDone(m)) throw Object.assign(new Error(`Trận ${no} đã có kết quả`), { status: 409 });
  const locks = results.lockedContents(Number(dkId));
  if (locks.length) throw Object.assign(new Error(results.lockedMessage(locks)), { status: 423, code: 'RESULT_LOCKED' });
  raw().prepare("UPDATE competition_match SET winner = ?, match_status = 'FIN', result_source = 'MANUAL', edit_reason = ?, edited_by = ?, updated_at = datetime('now') WHERE id = ?")
    .run(w, String(reporter).trim().slice(0, 200), court.getLabel(), m.id);
  enqueue('match', `${Number(dkId)}:${Number(no)}`);
  appliedSeq += 1;
  return { match_id: m.id, winner: w };
};

const setState = (peer, ok, error) => {
  const db = raw();
  const cur = db.prepare('SELECT * FROM court_sync_state WHERE peer = ?').get(peer);
  if (ok) {
    db.prepare("INSERT INTO court_sync_state (peer, last_ok_at, offline_since, last_error) VALUES (?, datetime('now'), NULL, NULL) ON CONFLICT(peer) DO UPDATE SET last_ok_at = datetime('now'), offline_since = NULL, last_error = NULL").run(peer);
  } else {
    db.prepare("INSERT INTO court_sync_state (peer, offline_since, last_error) VALUES (?, datetime('now'), ?) ON CONFLICT(peer) DO UPDATE SET offline_since = COALESCE(court_sync_state.offline_since, datetime('now')), last_error = excluded.last_error").run(peer, String(error || ''));
  }
  return cur;
};

let flushing = false;
const flush = async () => {
  if (flushing) return;
  const g = group?.readGroup();
  if (!g) return;
  flushing = true;
  try {
    const list = peers();
    for (const p of list) {
      const rows = raw().prepare('SELECT rowid, kind, ref FROM court_sync_outbox WHERE peer = ? ORDER BY created_at LIMIT 200').all(p.label);
      try {
        const items = rows.map((r) => (r.kind === 'match' ? snapshotMatch(r.ref) : snapshotDk(r.ref))).filter(Boolean);
        // Không có gì để gửi: vẫn hỏi thăm để biết còn kết nối (dải "đồng bộ x giây trước")
        await axios.post(`http://${addrOf(p.ip)}/api/court/sync/push`, { group_id: g.id, from: { label: court.getLabel() }, items }, { timeout: 5000 });
        const del = raw().prepare('DELETE FROM court_sync_outbox WHERE rowid = ?');
        for (const r of rows) del.run(r.rowid);
        setState(p.label, true);
      } catch (e) {
        setState(p.label, false, e?.response?.data?.message || e?.message);
      }
    }
  } finally {
    flushing = false;
  }
};

const ago = (iso) => (iso ? Math.max(0, Math.round((Date.now() - Date.parse(`${iso.replace(' ', 'T')}Z`)) / 1000)) : null);

/** Trạng thái cho chip / dải vàng (N5) */
const status = () => {
  const g = group?.readGroup();
  if (!g) return { in_group: false };
  const db = raw();
  // pending = số trận (kết quả) chờ gửi; pending_all gồm cả dòng sheet đổi tên/ghép người thắng
  const pend = db.prepare("SELECT peer, SUM(kind = 'match') AS n, COUNT(*) AS total FROM court_sync_outbox GROUP BY peer").all();
  const pendingRefs = db.prepare("SELECT DISTINCT ref FROM court_sync_outbox WHERE kind = 'match'").all().map((r) => r.ref);
  const states = Object.fromEntries(db.prepare('SELECT * FROM court_sync_state').all().map((s) => [s.peer, s]));
  return {
    in_group: true,
    role: g.role,
    self: court.getLabel(),
    applied_seq: appliedSeq,
    conflicts: db.prepare('SELECT COUNT(*) AS n FROM court_sync_conflict WHERE resolved_at IS NULL').get().n,
    pending_refs: pendingRefs,
    peers: peers().map((p) => {
      const s = states[p.label] || {};
      return {
        label: p.label,
        ip: p.ip,
        online: !!s.last_ok_at && !s.offline_since,
        last_ok_sec: ago(s.last_ok_at),
        offline_since: s.offline_since ? `${s.offline_since.replace(' ', 'T')}Z` : null,
        offline_sec: ago(s.offline_since),
        pending: pend.find((x) => x.peer === p.label)?.n || 0,
        pending_all: pend.find((x) => x.peer === p.label)?.total || 0,
      };
    }),
  };
};

const init = (groupModule, courtModule) => {
  group = groupModule;
  court = courtModule;
  try { ensureSchema(); } catch (e) { console.log('[court-sync] ensureSchema error:', e?.message); }
  if (!timer) timer = setInterval(() => { flush().catch(() => {}); }, FLUSH_MS);
};

module.exports = { init, markMatch, markDk, push, status, flush, snapshotMatch, snapshotDk, writeMatch, findMatch, decideMatch, isDone, conflicts, resolveConflict, manualWinner, peers: () => peers() };
