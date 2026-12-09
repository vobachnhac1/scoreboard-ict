/**
 * Kết quả & xếp hạng (Figma "Quy trình – Xếp hạng & In kết quả"):
 *   R1 – mỗi nội dung thi một dòng: tiến độ, trạng thái (Chưa thi / Đang thi / Đủ kết quả / Đã chốt), người nhất
 *   R2 – bảng xếp hạng Quyền / Võ nhạc từ điểm đã lưu, quy tắc phụ khi bằng điểm, huy chương
 *   R3 – nhánh Đối kháng dựng từ kết quả trận, huy chương suy ra từ nhánh
 *   R4 – chốt kết quả (người xác nhận, ảnh chụp bảng xếp hạng); mở khoá phải ghi lý do, ghi nhật ký
 *   R5 – tổng sắp huy chương theo đơn vị, chỉ tính nội dung đã chốt
 * Một sheet Quyền / Võ nhạc có thể gồm nhiều nội dung (cột "Nội dung thi") → mỗi nội dung một dòng.
 * Lưu ở config_values:
 *   ('ranking', 'rules')        quy tắc phụ, số HCĐ, thứ tự tổng sắp, người ký bản in
 *   ('result_lock', '<dk>|<nd>') bản chốt   ·   ('result_log', '<dk>|<nd>') nhật ký chốt / mở khoá
 *   ('result_decision', '<dk>|<nd>') thứ tự Tổng trọng tài quyết khi vẫn bằng điểm
 */
const crypto = require('crypto');
const matchDb = require('../common/db_competition_match');
const ranking = require('../../shared/ranking');
const { buildBracket, roundName } = require('../../shared/bracket-result');

const raw = () => matchDb.db.getRawDB();
const parse = (s, def) => {
  try {
    return JSON.parse(s) ?? def;
  } catch {
    return def;
  }
};
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });

const kindOf = (sheet) => (/^([A-Z]{2,3})\s*[-_]/i.exec(str(sheet))?.[1] || 'DK').toUpperCase();
/** DK/HC → Đối kháng, VON → Võ nhạc, còn lại (DOL, SOL, DAL, TUV…) → Quyền */
const disciplineOf = (sheet) => {
  const k = kindOf(sheet);
  if (k === 'DK' || k === 'HC') return 'dk';
  if (k === 'VON') return 'vonhac';
  return 'quyen';
};
const displayName = (sheet) => str(sheet).replace(/^HC_AUTO_/i, '').replace(/^[A-Za-z]{2,3}\s*[-_]\s*/, '').trim() || str(sheet);
const keyOf = (dkId, content) => `${Number(dkId)}|${str(content)}`;

const readSystem = () => {
  const out = {};
  for (const r of raw().prepare("SELECT child_key, value FROM config_values WHERE key = 'system' ORDER BY id").all()) out[r.child_key] = r.value;
  return out;
};
const cfgGet = (key, child, def) => {
  const row = raw().prepare('SELECT value FROM config_values WHERE key = ? AND child_key = ? ORDER BY id DESC LIMIT 1').get(key, child);
  return row ? parse(row.value, def) : def;
};
const cfgSet = (key, child, value) => {
  const db = raw();
  db.transaction(() => {
    db.prepare('DELETE FROM config_values WHERE key = ? AND child_key = ?').run(key, child);
    if (value !== null && value !== undefined) db.prepare('INSERT INTO config_values (key, child_key, value) VALUES (?, ?, ?)').run(key, child, JSON.stringify(value));
  })();
};
const sha = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');

/* ------------------------------------------------------------------ */
/* Quy tắc phân hạng                                                    */
/* ------------------------------------------------------------------ */

const cleanName = (v) => str(v).replace(/\s+/g, ' ').slice(0, 80);

function getRules() {
  const v = cfgGet('ranking', 'rules', {}) || {};
  return {
    quyen: ranking.normRules('quyen', v.quyen),
    vonhac: ranking.normRules('vonhac', v.vonhac),
    bronze: Number(v.bronze) === 2 ? 2 : 1,
    // Đối kháng: mặc định 2 HCĐ (hai VĐV thua bán kết); 1 = trận tranh hạng ba hoặc Tổng trọng tài quyết
    dkBronze: Number(v.dkBronze) === 1 ? 1 : 2,
    tallyOrder: v.tallyOrder === 'total' ? 'total' : 'gold',
    signers: { secretary: cleanName(v.signers?.secretary), referee: cleanName(v.signers?.referee), head: cleanName(v.signers?.head) },
  };
}

function saveRules(body = {}) {
  const cur = getRules();
  const next = {
    quyen: body.quyen !== undefined ? ranking.normRules('quyen', body.quyen) : cur.quyen,
    vonhac: body.vonhac !== undefined ? ranking.normRules('vonhac', body.vonhac) : cur.vonhac,
    bronze: body.bronze !== undefined ? (Number(body.bronze) === 2 ? 2 : 1) : cur.bronze,
    dkBronze: body.dkBronze !== undefined ? (Number(body.dkBronze) === 1 ? 1 : 2) : cur.dkBronze,
    tallyOrder: body.tallyOrder !== undefined ? (body.tallyOrder === 'total' ? 'total' : 'gold') : cur.tallyOrder,
    signers:
      body.signers !== undefined
        ? {
            secretary: cleanName(body.signers?.secretary ?? cur.signers.secretary),
            referee: cleanName(body.signers?.referee ?? cur.signers.referee),
            head: cleanName(body.signers?.head ?? cur.signers.head),
          }
        : cur.signers,
  };
  cfgSet('ranking', 'rules', next);
  return next;
}

/* ------------------------------------------------------------------ */
/* Đối kháng                                                            */
/* ------------------------------------------------------------------ */

/** Tên VĐV → đơn vị, lấy từ dữ liệu Excel của nội dung (cột "Đơn vị đỏ" / "Đơn vị xanh") và cột red_team / blue_team */
function dkUnits(dk, matches) {
  const map = new Map();
  const rows = parse(dk.data, []) || [];
  if (Array.isArray(rows) && rows.length > 1) {
    const head = rows[0].map((h) => str(h).toLowerCase());
    const col = (re) => head.findIndex((h) => re.test(h));
    const pairs = [
      [col(/(họ\s*tên|vđv|tên).*(đỏ)/), col(/đơn\s*vị.*đỏ/)],
      [col(/(họ\s*tên|vđv|tên).*(xanh)/), col(/đơn\s*vị.*xanh/)],
    ];
    for (const r of rows.slice(1)) {
      for (const [n, u] of pairs) {
        if (n >= 0 && u >= 0 && str(r[n]) && str(r[u])) map.set(str(r[n]), str(r[u]));
      }
    }
  }
  for (const m of matches) {
    if (str(m.red_team) && str(m.red_name)) map.set(str(m.red_name), str(m.red_team));
    if (str(m.blue_team) && str(m.blue_name)) map.set(str(m.blue_name), str(m.blue_team));
  }
  return (name) => map.get(str(name)) || '';
}

function dkData(dkId) {
  const db = raw();
  const dk = db.prepare('SELECT id, sheet_name, data FROM competition_dk WHERE id = ?').get(Number(dkId));
  if (!dk) return null;
  const matches = db
    .prepare(
      `SELECT m.id, m.match_no, m.red_name, m.red_team, m.blue_name, m.blue_team, m.winner, m.match_status, m.updated_at,
              h.red_score, h.blue_score
         FROM competition_match m
         LEFT JOIN competition_match_history h ON h.id = (SELECT MAX(id) FROM competition_match_history WHERE match_id = m.id)
        WHERE m.competition_dk_id = ?`
    )
    .all(dk.id);
  const rules = getRules();
  const decision = cfgGet('result_decision', keyOf(dk.id, null), null);
  const b = buildBracket(matches, dkUnits(dk, matches), { bronze: rules.dkBronze, decision: decision?.bronze });
  const hash = sha([
    ...matches.map((m) => [m.id, m.winner || '', m.red_score ?? '', m.blue_score ?? '', m.red_name, m.blue_name]).sort(),
    ...(rules.dkBronze === 1 ? [['bronze', b.bronze.decided || '']] : []),
  ]);
  const lastAt = matches.reduce((a, m) => (m.updated_at && m.updated_at > a ? m.updated_at : a), '');
  return { dk, bracket: b, hash, lastAt };
}

/* ------------------------------------------------------------------ */
/* Quyền / Võ nhạc                                                      */
/* ------------------------------------------------------------------ */

function teamItems(dkId, content) {
  const db = raw();
  const sys = readSystem();
  const teams = db
    .prepare(
      'SELECT id, match_no, match_name, team_name, match_type, match_status, scores, config_system, updated_at FROM competition_match_team WHERE competition_dk_id = ? ORDER BY CAST(match_no AS REAL), id'
    )
    .all(dkId)
    .filter((t) => content === null || content === undefined || str(t.match_name) === str(content));
  const ath = db.prepare('SELECT athlete_name, athlete_unit FROM competition_match_team_athlete WHERE team_id = ? ORDER BY athlete_order, id');
  return teams.map((t) => {
    const athletes = ath.all(t.id);
    const scores = parse(t.scores, {}) || {};
    const cfg = parse(t.config_system, {}) || {};
    const vonhac = str(t.match_type).toUpperCase() === 'VON';
    const n = vonhac ? 7 : Number(cfg.so_giam_dinh || sys.so_giam_dinh) === 3 ? 3 : 5;
    const finished = t.match_status === 'FIN';
    const hasTotal = scores.total !== undefined && scores.total !== null && scores.total !== '';
    return {
      id: t.id,
      turn: Number(t.match_no),
      name: vonhac ? str(t.team_name) || athletes.map((a) => a.athlete_name).join(', ') : athletes.map((a) => a.athlete_name).join(', ') || str(t.team_name),
      unit: vonhac ? (athletes.length ? `${athletes.length} VĐV` : '') : str(t.team_name) || str(athletes[0]?.athlete_unit),
      // Đơn vị tính tổng sắp: Võ nhạc là tên đội (đơn vị), Quyền là đơn vị VĐV
      medalUnit: vonhac ? str(t.team_name) || str(athletes[0]?.athlete_unit) : str(t.team_name) || str(athletes[0]?.athlete_unit),
      judges: ranking.judgeValues(scores, n),
      total: finished && hasTotal ? ranking.round2(scores.total) : null,
      finished,
      running: t.match_status === 'IN',
      hidden: scores.hidden || null,
      nJudges: n,
      updatedAt: t.updated_at,
    };
  });
}

const teamHash = (items) => sha(items.map((x) => [x.id, x.finished ? 1 : 0, x.total ?? '', x.judges]));

/** Nội dung của một sheet đồng đội: nếu không truyền và sheet chỉ có 1 nội dung → nội dung đó */
function contentOf(dkId, content) {
  if (content !== undefined && content !== null && content !== '') return content;
  const groups = raw().prepare('SELECT DISTINCT match_name FROM competition_match_team WHERE competition_dk_id = ?').all(Number(dkId)).map((g) => g.match_name);
  return groups.length === 1 ? groups[0] : null;
}

function performanceRank(dk, content) {
  const discipline = disciplineOf(dk.sheet_name);
  const name = contentOf(dk.id, content);
  const items = teamItems(dk.id, name);
  const rules = getRules();
  const decision = cfgGet('result_decision', keyOf(dk.id, name), null);
  const r = ranking.rankPerformances(items, { kind: discipline, rules: rules[discipline], bronze: rules.bronze, decision });
  const running = items.filter((x) => x.running).map((x) => x.turn);
  const lastAt = items.reduce((a, x) => (x.updatedAt && x.updatedAt > a ? x.updatedAt : a), '');
  return {
    content: name ?? null,
    name: str(name) || displayName(dk.sheet_name),
    discipline,
    nJudges: items[0]?.nJudges || (discipline === 'vonhac' ? 7 : 5),
    status: r.finished === 0 && !running.length ? 'pending' : r.finished === r.total ? 'complete' : 'running',
    current: running.sort((a, b) => a - b)[0] ?? null,
    hash: teamHash(items),
    lastAt,
    decision,
    ...r,
  };
}

/* ------------------------------------------------------------------ */
/* Chốt / mở khoá                                                       */
/* ------------------------------------------------------------------ */

const lockOf = (dkId, content) => cfgGet('result_lock', keyOf(dkId, content), null);
const logOf = (dkId, content) => cfgGet('result_log', keyOf(dkId, content), []) || [];
const pushLog = (dkId, content, entry) => cfgSet('result_log', keyOf(dkId, content), [...logOf(dkId, content), { at: new Date().toISOString(), ...entry }].slice(-50));

/** Trạng thái chốt gắn vào dữ liệu hiện tại: changed = dữ liệu đổi sau khi chốt mà không mở khoá */
function lockInfo(dkId, content, hash) {
  const lock = lockOf(dkId, content);
  const log = logOf(dkId, content);
  const unlocks = log.filter((x) => x.action === 'unlock');
  if (!lock) return { locked: false, lock: null, unlocks, editedAfterLock: false };
  return {
    locked: true,
    lock: { at: lock.at, confirmer: lock.confirmer, code: lock.code, medals: lock.medals },
    unlocks,
    changed: lock.hash !== hash,
    // "Đã sửa sau khi chốt": đã có lần mở khoá trước lần chốt này
    editedAfterLock: unlocks.length > 0,
  };
}

const verifyCode = (prefix, dkId, hash) => `${prefix}-${String(dkId).padStart(3, '0')}-${hash.slice(0, 4).toUpperCase()}-${hash.slice(4, 8).toUpperCase()}`;

/** Huy chương (cho bảng tóm tắt khi chốt và tổng sắp) */
const medalList = (detail) =>
  detail.discipline === 'dk'
    ? detail.medals.map((m) => ({ medal: m.medal, name: m.name, unit: m.unit }))
    : detail.rows.filter((r) => r.medal).map((r) => ({ medal: r.medal, name: r.name, unit: r.medalUnit || r.unit, total: r.total, decidedBy: r.decidedBy }));

function lock(dkId, content, body = {}) {
  const d = detailOf(dkId, content);
  if (d.status !== 'complete') throw fail(409, 'Nội dung chưa đủ kết quả, chưa chốt được', 'NOT_COMPLETE');
  if (d.locked) throw fail(409, 'Nội dung đã chốt', 'ALREADY_LOCKED');
  if (d.discipline === 'dk' && d.bronze?.needed) throw fail(409, 'Cấu hình 1 HCĐ: cần Tổng trọng tài chọn VĐV nhận HCĐ giữa hai người thua bán kết trước khi chốt', 'BRONZE_UNDECIDED');
  if (d.discipline !== 'dk' && d.ties.some((t) => !t.resolved)) throw fail(409, 'Còn VĐV bằng điểm chưa phân định, cần Tổng trọng tài quyết trước khi chốt', 'TIE_UNRESOLVED');
  const confirmer = cleanName(body.confirmer);
  if (!confirmer) throw fail(400, 'Chọn người xác nhận', 'NO_CONFIRMER');
  if (!body.verified) throw fail(400, 'Xác nhận đã đối chiếu với biên bản giấy', 'NOT_VERIFIED');
  const at = new Date().toISOString();
  const medals = medalList(d);
  cfgSet('result_lock', keyOf(dkId, d.content), {
    at,
    confirmer,
    hash: d.hash,
    code: verifyCode('KQ', dkId, d.hash),
    medals,
    discipline: d.discipline,
    name: d.name,
  });
  pushLog(dkId, d.content, { action: 'lock', by: confirmer });
  return detailOf(dkId, d.content);
}

function unlock(dkId, content, body = {}) {
  const name = contentOf(dkId, content);
  if (!lockOf(dkId, name)) throw fail(409, 'Nội dung chưa chốt', 'NOT_LOCKED');
  const reason = str(body.reason).slice(0, 300);
  if (reason.length < 5) throw fail(400, 'Ghi lý do mở khoá (ít nhất 5 ký tự)', 'NO_REASON');
  cfgSet('result_lock', keyOf(dkId, name), null);
  pushLog(dkId, name, { action: 'unlock', reason, by: cleanName(body.by) });
  return detailOf(dkId, name);
}

/** Thứ tự Tổng trọng tài quyết cho nhóm bằng điểm: ids theo thứ tự trên → dưới (rỗng = bỏ) */
function decide(dkId, content, body = {}) {
  const name = contentOf(dkId, content);
  if (lockOf(dkId, name)) throw fail(423, 'Nội dung đã chốt. Mở khoá trước khi đổi thứ tự', 'LOCKED');
  const dk = raw().prepare('SELECT id, sheet_name FROM competition_dk WHERE id = ?').get(Number(dkId));
  if (dk && disciplineOf(dk.sheet_name) === 'dk') {
    // Đối kháng 1 HCĐ: { bronze: tên VĐV } (rỗng = bỏ quyết định)
    const pick = str(body.bronze);
    const cand = dkData(dk.id).bracket.bronze;
    if (pick && !cand.candidates.some((c) => c.name === pick)) throw fail(400, 'VĐV không thuộc hai người thua bán kết', 'BAD_BRONZE');
    cfgSet('result_decision', keyOf(dk.id, null), pick ? { bronze: pick } : null);
    if (pick) pushLog(dk.id, null, { action: 'decide', bronze: pick, by: cleanName(body.by) });
    return detailOf(dk.id, null);
  }
  const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(Number.isFinite) : [];
  const cur = cfgGet('result_decision', keyOf(dkId, name), []) || [];
  // gộp: nhóm mới thay chỗ các id cũ trùng
  const next = ids.length ? [...cur.filter((x) => !ids.includes(x)), ...ids] : [];
  cfgSet('result_decision', keyOf(dkId, name), next.length ? next : null);
  if (ids.length) pushLog(dkId, name, { action: 'decide', ids, by: cleanName(body.by) });
  return detailOf(dkId, name);
}

/** Chặn sửa điểm khi nội dung đã chốt (gắn vào các route lưu điểm / người thắng) */
/** Nội dung đã chốt của một sheet: [{ content, name, at, confirmer }] – dùng để chặn đồng bộ ghi đè kết quả */
function lockedContents(dkId) {
  return raw()
    .prepare("SELECT child_key, value FROM config_values WHERE key = 'result_lock' AND child_key LIKE ?")
    .all(`${Number(dkId)}|%`)
    .map((r) => {
      const v = parse(r.value, {}) || {};
      return { content: r.child_key.slice(String(Number(dkId)).length + 1), name: v.name || '', at: v.at, confirmer: v.confirmer };
    });
}
const lockedMessage = (list) =>
  `Nội dung "${list.map((x) => x.name || x.content).join('", "')}" đã chốt kết quả – mở khoá (ghi lý do) ở màn Kết quả & In trước khi nhận dữ liệu đồng bộ`;

function lockedFor({ teamId, matchId }) {
  const db = raw();
  if (teamId) {
    const t = db.prepare('SELECT competition_dk_id, match_name FROM competition_match_team WHERE id = ?').get(Number(teamId));
    return t ? lockOf(t.competition_dk_id, t.match_name) : null;
  }
  if (matchId) {
    const m = db.prepare('SELECT competition_dk_id FROM competition_match WHERE id = ?').get(Number(matchId));
    return m ? lockOf(m.competition_dk_id, null) : null;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* R6b – in khi còn sân chưa đồng bộ                                    */
/* ------------------------------------------------------------------ */

/**
 * Trận Đối kháng chia cho sân khác (Nhóm sân, N1) mà máy này chưa có kết quả.
 * null khi máy không ở trong nhóm sân hoặc không thiếu trận nào.
 * → { self, courts: [{ court, online, offlineSince, pendingOut, matches: [{ dk_id, no }], contents: [{ dk_id, name, nos }] }], dkIds }
 */
function courtGaps() {
  let st;
  try {
    // nạp muộn: court/sync cũng require module này
    if (!require('../court/group').readGroup()) return null;
    st = require('../court/sync').status();
  } catch {
    return null;
  }
  if (!st?.in_group) return null;
  const rows = raw()
    .prepare(
      `SELECT m.match_no, m.court, m.competition_dk_id AS dk_id, d.sheet_name
         FROM competition_match m JOIN competition_dk d ON d.id = m.competition_dk_id
        WHERE m.court IS NOT NULL AND m.court <> ? AND (m.winner IS NULL OR m.winner NOT IN ('red', 'blue'))
        ORDER BY m.court, d.id, CAST(m.match_no AS INTEGER)`
    )
    .all(st.self);
  if (!rows.length) return null;
  const byCourt = new Map();
  for (const r of rows) {
    if (!byCourt.has(r.court)) {
      const p = (st.peers || []).find((x) => x.label === r.court);
      byCourt.set(r.court, { court: r.court, online: p ? p.online : null, offlineSince: p?.offline_since || null, pendingOut: p?.pending || 0, matches: [], contents: [] });
    }
    const c = byCourt.get(r.court);
    const no = Number(r.match_no);
    c.matches.push({ dk_id: r.dk_id, no });
    let ct = c.contents.find((x) => x.dk_id === r.dk_id);
    if (!ct) c.contents.push((ct = { dk_id: r.dk_id, name: displayName(r.sheet_name), nos: [] }));
    ct.nos.push(no);
  }
  const courts = [...byCourt.values()];
  return { self: st.self, courts, dkIds: [...new Set(rows.map((r) => r.dk_id))] };
}

/** Phần thiếu của một nội dung Đối kháng: [{ court, nos }] */
const courtPendingOf = (gaps, dkId) =>
  (gaps?.courts || []).flatMap((c) => c.contents.filter((x) => x.dk_id === Number(dkId)).map((x) => ({ court: c.court, online: c.online, nos: x.nos })));

/* ------------------------------------------------------------------ */
/* R1 / R2 / R3                                                         */
/* ------------------------------------------------------------------ */

function detailOf(dkId, content, gaps) {
  const dk = raw().prepare('SELECT id, sheet_name, data FROM competition_dk WHERE id = ?').get(Number(dkId));
  if (!dk) throw fail(404, 'Không tìm thấy nội dung', 'NOT_FOUND');
  const discipline = disciplineOf(dk.sheet_name);
  let d;
  if (discipline === 'dk') {
    const { bracket, hash, lastAt } = dkData(dk.id);
    const status = !bracket.total || (bracket.done === 0 && !bracket.running.length) ? 'pending' : bracket.done === bracket.total ? 'complete' : 'running';
    d = {
      content: null,
      name: displayName(dk.sheet_name),
      discipline,
      status,
      current: bracket.running[0] ?? null,
      hash,
      lastAt,
      ...bracket,
      roundNames: Array.from({ length: bracket.rounds }, (_, i) => roundName(i + 1, bracket.rounds)),
      finished: bracket.done,
      courtPending: courtPendingOf(gaps === undefined ? courtGaps() : gaps, dk.id),
    };
  } else {
    d = performanceRank(dk, content);
  }
  const li = lockInfo(dk.id, d.content, d.hash);
  return { dk_id: dk.id, sheet_name: dk.sheet_name, ...d, ...li, code: li.lock?.code || verifyCode(li.locked ? 'KQ' : 'NH', dk.id, d.hash) };
}

const rowOf = (dk, d) => ({
  key: `${d.discipline === 'dk' ? 'dk' : 't'}-${dk.id}-${d.content ?? ''}`,
  dk_id: dk.id,
  content: d.content,
  name: d.name,
  discipline: d.discipline,
  total: d.total,
  done: d.finished,
  current: d.current,
  status: d.locked ? 'locked' : d.status,
  lockedAt: d.lock?.at || null,
  changed: !!d.changed,
  courtPending: d.courtPending || [],
  first:
    d.status === 'complete' || d.locked
      ? d.discipline === 'dk'
        ? d.champion
        : d.rows.filter((x) => x.rank === 1).map((x) => x.name).join(' / ') || null
      : null,
});

/** Mọi nội dung (đã tính chi tiết) – dùng cho R1, R5, R6 */
function allDetails() {
  const out = [];
  const gaps = courtGaps();
  for (const dk of raw().prepare('SELECT id, sheet_name FROM competition_dk ORDER BY id').all()) {
    if (disciplineOf(dk.sheet_name) === 'dk') {
      out.push({ dk, d: detailOf(dk.id, null, gaps) });
      continue;
    }
    const names = raw()
      .prepare('SELECT match_name, MIN(CAST(match_no AS REAL)) AS first FROM competition_match_team WHERE competition_dk_id = ? GROUP BY match_name ORDER BY first')
      .all(dk.id);
    if (!names.length) {
      out.push({ dk, d: { content: null, name: displayName(dk.sheet_name), discipline: disciplineOf(dk.sheet_name), total: 0, finished: 0, current: null, status: 'pending', rows: [] } });
      continue;
    }
    for (const { match_name } of names) out.push({ dk, d: detailOf(dk.id, match_name ?? '') });
  }
  return out;
}

/** R1 – danh sách kết quả theo nội dung */
function list() {
  const rows = allDetails().map(({ dk, d }) => rowOf(dk, d));
  const stats = { locked: 0, complete: 0, running: 0, pending: 0 };
  rows.forEach((r) => (stats[r.status] += 1));
  const sys = readSystem();
  return { tournament: sys.ten_giai_dau || '', rows, stats, courtGaps: courtGaps() };
}

/** R2 / R3 – chi tiết một nội dung */
function rankingOf(dkId, content) {
  return detailOf(dkId, content);
}

/* ------------------------------------------------------------------ */
/* R5 – tổng sắp huy chương                                             */
/* ------------------------------------------------------------------ */

function tally({ discipline } = {}) {
  const rules = getRules();
  const all = allDetails().filter(({ d }) => !discipline || discipline === 'all' || d.discipline === discipline);
  const units = new Map();
  const byDisc = { dk: { contents: 0, gold: 0, silver: 0, bronze: 0 }, quyen: { contents: 0, gold: 0, silver: 0, bronze: 0 }, vonhac: { contents: 0, gold: 0, silver: 0, bronze: 0 } };
  const counts = { locked: 0, complete: 0, running: 0, pending: 0 };
  let lastLockAt = null;
  for (const { d } of all) {
    counts[d.locked ? 'locked' : d.status] += 1;
    if (!d.locked) continue;
    if (!lastLockAt || d.lock.at > lastLockAt) lastLockAt = d.lock.at;
    byDisc[d.discipline].contents += 1;
    for (const m of d.lock.medals || []) {
      const u = str(m.unit) || '(Không rõ đơn vị)';
      if (!units.has(u)) units.set(u, { unit: u, gold: 0, silver: 0, bronze: 0 });
      units.get(u)[m.medal] += 1;
      byDisc[d.discipline][m.medal] += 1;
    }
  }
  const rows = [...units.values()].map((r) => ({ ...r, total: r.gold + r.silver + r.bronze }));
  const key = (r) => (rules.tallyOrder === 'total' ? [r.total, r.gold, r.silver, r.bronze] : [r.gold, r.silver, r.bronze]);
  const cmp = (a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (kb[i] !== ka[i]) return kb[i] - ka[i];
    return 0;
  };
  rows.sort((a, b) => cmp(a, b) || a.unit.localeCompare(b.unit, 'vi'));
  rows.forEach((r, i) => (r.rank = i > 0 && cmp(rows[i - 1], r) === 0 ? rows[i - 1].rank : i + 1));
  const sum = rows.reduce((a, r) => ({ gold: a.gold + r.gold, silver: a.silver + r.silver, bronze: a.bronze + r.bronze, total: a.total + r.total }), { gold: 0, silver: 0, bronze: 0, total: 0 });
  const total = all.length;
  const hash = sha([rows, counts]);
  return {
    tournament: readSystem().ten_giai_dau || '',
    rows,
    sum,
    byDiscipline: byDisc,
    counts,
    total,
    final: total > 0 && counts.locked === total,
    courtGaps: courtGaps(),
    order: rules.tallyOrder,
    lastLockAt,
    code: verifyCode(counts.locked === total && total ? 'TS' : 'TT', 0, hash),
  };
}

module.exports = {
  list,
  rankingOf,
  detailOf,
  allDetails,
  getRules,
  saveRules,
  lock,
  unlock,
  decide,
  lockedFor,
  courtGaps,
  lockedContents,
  lockedMessage,
  tally,
  disciplineOf,
  displayName,
};
