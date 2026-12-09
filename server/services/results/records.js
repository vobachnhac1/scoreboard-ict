/**
 * Biên bản trận / lượt (Figma R8 · R11 · R12) – dữ liệu cho bản in, mỗi trận / lượt một trang.
 *   R8  Đối kháng: điểm và lỗi theo hiệp (round_history + nhật ký thao tác), người thắng, lý do, giám định
 *   R11 Quyền: điểm từng giám định, điểm bị loại (5 giám định: cao nhất / thấp nhất), tổng, hạng
 *   R12 Võ nhạc: 7 giám định chia 4 nhóm (CM, NT, TH, TTT), trung bình nhóm × trọng số 30/30/30/10
 * Không có trong dữ liệu đang lưu: giờ nhận điểm và nguồn (điện thoại / thư ký nhập tay) của từng giám định.
 */
const crypto = require('crypto');
const matchDb = require('../common/db_competition_match');
const ranking = require('../../shared/ranking');

const raw = () => matchDb.db.getRawDB();
const parse = (s, def) => {
  try {
    return JSON.parse(s) ?? def;
  } catch {
    return def;
  }
};
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const hash4 = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 4).toUpperCase();
const readSystem = () => {
  const out = {};
  for (const r of raw().prepare("SELECT child_key, value FROM config_values WHERE key = 'system' ORDER BY id").all()) out[r.child_key] = r.value;
  return out;
};

/** Giám định: [{role r1..r7 | machine | court, full_name}] – của trận / lượt, không có thì lấy của nội dung */
function panelOf(own, dkRef) {
  const list = (Array.isArray(own) && own.length ? own : Array.isArray(dkRef) ? dkRef : []).filter((r) => r && r.role && str(r.full_name));
  const judges = list
    .filter((r) => /^r\d+$/.test(r.role))
    .map((r) => ({ seat: Number(r.role.slice(1)), name: str(r.full_name) }))
    .sort((a, b) => a.seat - b.seat);
  return {
    judges,
    machine: str(list.find((r) => r.role === 'machine')?.full_name),
    court: str(list.find((r) => r.role === 'court')?.full_name),
  };
}

/* ------------------------------------------------------------------ */
/* R8 · Đối kháng                                                       */
/* ------------------------------------------------------------------ */

const LOG_KEYS = { kick: 'kick', medical: 'medical' };

/** Điểm / nhắc nhở / cảnh cáo theo hiệp. round_history có thể lưu điểm cộng dồn → đổi về điểm từng hiệp */
function roundsOf(rh, total) {
  const items = (Array.isArray(rh) ? rh : []).filter((x) => x && (x.red || x.blue));
  const side = (x, k, f) => num(x?.[k]?.round?.[f]) ?? num(x?.[k]?.match?.[f]) ?? 0;
  const rows = items.map((x, i) => ({
    round: Number(x.round) || i + 1,
    type: str(x.roundType || x.round_type) || 'NORMAL',
    red: { score: side(x, 'red', 'score'), remind: side(x, 'red', 'remind'), warn: side(x, 'red', 'warn') },
    blue: { score: side(x, 'blue', 'score'), remind: side(x, 'blue', 'remind'), warn: side(x, 'blue', 'warn') },
  }));
  for (const k of ['red', 'blue']) {
    const seq = rows.map((r) => r[k].score);
    const sum = seq.reduce((a, b) => a + b, 0);
    const cumulative = seq.length > 1 && seq.every((v, i) => i === 0 || v >= seq[i - 1]) && seq[seq.length - 1] === total[k] && sum !== total[k];
    if (cumulative) rows.forEach((r, i) => (r[k].score = seq[i] - (i ? seq[i - 1] : 0)));
  }
  return rows;
}

function dkRecord(m, h, dk, sys, unitOf) {
  const logs = (parse(h?.logs, []) || []).filter(Boolean);
  const total = { red: num(h?.red_score) ?? 0, blue: num(h?.blue_score) ?? 0 };
  const rounds = roundsOf(parse(h?.round_history, []), total);
  // Đòn chân / y tế theo hiệp từ nhật ký thao tác
  const count = (type, team, round) => logs.filter((l) => l.actionType === type && l.team === team && (round == null || Number(l.round) === round)).length;
  const notesOf = (round) =>
    logs
      .filter((l) => l.actionType === 'medical' && Number(l.round) === round)
      .map((l) => `Y tế ${l.team === 'red' ? 'Đỏ' : l.team === 'blue' ? 'Xanh' : ''} ${str(l.time).replace(/\.\d+$/, '')}`.trim());
  for (const r of rounds) {
    for (const k of ['red', 'blue']) {
      r[k].kick = count(LOG_KEYS.kick, k, r.round);
      r[k].medical = count(LOG_KEYS.medical, k, r.round);
    }
    r.note = notesOf(r.round).join(', ');
  }
  const sumRemind = (k) => (rounds.length ? rounds.reduce((a, r) => a + r[k].remind, 0) : num(h?.[`${k}_remind`]) ?? 0);
  const sumWarn = (k) => (rounds.length ? rounds.reduce((a, r) => a + r[k].warn, 0) : num(h?.[`${k}_warn`]) ?? 0);
  const totals = {
    red: { score: total.red, remind: sumRemind('red'), warn: sumWarn('red'), kick: count('kick', 'red'), medical: count('medical', 'red') },
    blue: { score: total.blue, remind: sumRemind('blue'), warn: sumWarn('blue'), kick: count('kick', 'blue'), medical: count('medical', 'blue') },
  };
  const cfg = { ...sys, ...(parse(m.config_system, {}) || {}) };
  const times = logs.map((l) => l.timestamp).filter(Boolean).sort();
  const winner = m.winner === 'red' || m.winner === 'blue' ? m.winner : null;
  const lastRound = rounds.length ? rounds[rounds.length - 1].round : num(h?.round);
  let reason = str(h?.notes) && !/^kết thúc trận/i.test(str(h?.notes)) ? str(h.notes) : '';
  if (!reason && winner) {
    const w = total[winner];
    const l = total[winner === 'red' ? 'blue' : 'red'];
    reason = w > l ? `Thắng điểm ${w} – ${l}${lastRound ? ` sau hiệp ${lastRound}` : ''}` : 'Trọng tài quyết định';
  }
  const panel = panelOf(parse(m.referrers, []), parse(dk.referrers, []));
  const nj = num(cfg.so_giam_dinh);
  if (nj) panel.judges = panel.judges.filter((j) => j.seat <= nj);
  return {
    kind: 'dk',
    id: m.id,
    no: Number(m.match_no),
    court: str(m.court),
    red: { name: str(m.red_name), unit: str(m.red_team) || unitOf(m.red_name) },
    blue: { name: str(m.blue_name), unit: str(m.blue_team) || unitOf(m.blue_name) },
    status: m.match_status,
    done: m.match_status === 'FIN' && !!winner,
    winner,
    reason,
    total,
    rounds,
    totals,
    logCount: logs.length,
    startAt: times[0] || null,
    endAt: h?.created_at ? `${String(h.created_at).replace(' ', 'T')}Z` : times[times.length - 1] || null,
    edits: Number(m.edit_rev) || 0,
    editReason: str(m.edit_reason),
    system: {
      points: num(cfg.he_diem),
      judges: num(cfg.so_giam_dinh),
      rounds: num(cfg.so_hiep),
      roundSec: num(cfg.thoi_gian_thi_dau),
      restSec: num(cfg.thoi_gian_nghi),
    },
    panel,
    code: `BB-${String(dk.id).padStart(3, '0')}-T${String(m.match_no).padStart(2, '0')}-${hash4([m.id, m.winner, total, rounds])}`,
  };
}

/* ------------------------------------------------------------------ */
/* R11 · R12 · Quyền / Võ nhạc                                          */
/* ------------------------------------------------------------------ */

const VON_GROUPS = [
  { key: 'cm', label: 'Chuyên môn', seats: [1, 2], weight: 0.3 },
  { key: 'nt', label: 'Nghệ thuật', seats: [3, 4], weight: 0.3 },
  { key: 'th', label: 'Thực hiện', seats: [5, 6], weight: 0.3 },
  { key: 'ttt', label: 'Trọng tài trưởng', seats: [7], weight: 0.1 },
];
const r3 = (v) => Math.round(v * 1000) / 1000;

function turnRecord(t, dk, sys, rankRow, rankCount) {
  const scores = parse(t.scores, {}) || {};
  const cfg = { ...sys, ...(parse(t.config_system, {}) || {}) };
  const vonhac = str(t.match_type).toUpperCase() === 'VON';
  const n = vonhac ? 7 : Number(cfg.so_giam_dinh) === 3 ? 3 : 5;
  const vals = ranking.judgeValues(scores, n);
  const panel = panelOf(parse(t.referrers, []), parse(dk.referrers, []));
  const nameOf = (seat) => panel.judges.find((j) => j.seat === seat)?.name || '';
  // 5 giám định: bỏ 1 cao nhất và 1 thấp nhất (lần xuất hiện đầu)
  let dropHigh = -1;
  let dropLow = -1;
  if (!vonhac && n === 5 && vals.every((v) => v !== null)) {
    dropHigh = vals.indexOf(Math.max(...vals));
    dropLow = vals.findIndex((v, i) => v === Math.min(...vals) && i !== dropHigh);
  }
  // Giờ nhận / nguồn từng điểm do bảng điểm ghi (scores.meta.judgeN = { at, src: 'phone' | 'manual' }); bản cũ không có → null
  const meta = scores.meta && typeof scores.meta === 'object' ? scores.meta : {};
  const judges = vals.map((v, i) => {
    const m = meta[`judge${i + 1}`] || {};
    return {
      seat: i + 1,
      name: nameOf(i + 1),
      score: v,
      dropped: i === dropHigh ? 'high' : i === dropLow ? 'low' : null,
      at: v !== null && m.at ? str(m.at) : null,
      src: v !== null && (m.src === 'phone' || m.src === 'manual') ? m.src : null,
    };
  });
  const finished = t.match_status === 'FIN';
  const total = finished && scores.total !== undefined && scores.total !== null && scores.total !== '' ? ranking.round2(scores.total) : null;
  let groups = null;
  if (vonhac) {
    groups = VON_GROUPS.map((g) => {
      const vs = g.seats.map((s) => vals[s - 1]).filter((v) => v !== null);
      const avg = vs.length === g.seats.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null;
      return { ...g, avg: avg === null ? null : r3(avg), weighted: avg === null ? null : r3(avg * g.weight) };
    });
  }
  const db = raw();
  const athletes = db.prepare('SELECT athlete_name, athlete_unit FROM competition_match_team_athlete WHERE team_id = ? ORDER BY athlete_order, id').all(t.id);
  const hist = db.prepare('SELECT time_result, notes, action_type, created_at FROM competition_match_team_history WHERE team_id = ? ORDER BY id').all(t.id);
  const timeResult = str(hist.filter((x) => str(x.time_result)).pop()?.time_result);
  return {
    kind: vonhac ? 'vonhac' : 'quyen',
    id: t.id,
    turn: Number(t.match_no),
    content: str(t.match_name),
    team: str(t.team_name),
    athletes: athletes.map((a) => ({ name: str(a.athlete_name), unit: str(a.athlete_unit) })),
    status: t.match_status,
    done: finished,
    nJudges: n,
    judges,
    groups,
    total,
    rank: rankRow?.rank ?? null,
    rankCount,
    medal: rankRow?.medal || null,
    timeResult,
    savedAt: t.updated_at ? `${String(t.updated_at).replace(' ', 'T')}Z` : null,
    history: hist.map((x) => ({ at: x.created_at ? `${String(x.created_at).replace(' ', 'T')}Z` : null, action: str(x.action_type), notes: str(x.notes) })),
    panel,
    code: `BB-${String(dk.id).padStart(3, '0')}-L${String(t.match_no).padStart(2, '0')}-${hash4([t.id, vals, total])}`,
  };
}

/**
 * Biên bản của một nội dung (detail = kết quả detailOf: tên, trạng thái chốt, bảng xếp hạng).
 * only: id trận / lượt – chỉ lấy biên bản đó. Chỉ trận / lượt đã thi xong.
 */
function recordsOf(detail, { only } = {}) {
  const db = raw();
  const dk = db.prepare('SELECT id, sheet_name, data, referrers FROM competition_dk WHERE id = ?').get(Number(detail.dk_id));
  const sys = readSystem();
  const pick = (x) => !only || Number(only) === Number(x.id);
  if (detail.discipline === 'dk') {
    const units = new Map();
    for (const m of detail.matches || []) {
      if (m.red?.name) units.set(m.red.name, m.red.unit);
      if (m.blue?.name) units.set(m.blue.name, m.blue.unit);
    }
    const rounds = new Map((detail.matches || []).map((m) => [Number(m.no), m.round ? detail.roundNames[m.round - 1] : '']));
    const ms = db
      .prepare('SELECT * FROM competition_match WHERE competition_dk_id = ? ORDER BY CAST(match_no AS REAL), id')
      .all(dk.id)
      .filter(pick);
    const lastHist = db.prepare('SELECT * FROM competition_match_history WHERE match_id = ? ORDER BY id DESC LIMIT 1');
    // Tên VĐV ở trận vòng sau lưu dạng "win.N" → lấy tên đã suy ra từ nhánh
    const resolved = new Map((detail.matches || []).map((m) => [Number(m.id), m]));
    return ms
      .map((m) => {
        const b = resolved.get(Number(m.id));
        const r = dkRecord(m, lastHist.get(m.id), dk, sys, (n) => units.get(str(n)) || '');
        if (b) {
          for (const k of ['red', 'blue']) if (b[k]?.name) r[k] = { name: b[k].name, unit: b[k].unit || r[k].unit };
        }
        return { ...r, roundName: rounds.get(Number(m.match_no)) || '' };
      })
      .filter((r) => r.done);
  }
  const byId = new Map((detail.rows || []).map((r) => [Number(r.id), r]));
  const rankCount = (detail.rows || []).length;
  return db
    .prepare('SELECT * FROM competition_match_team WHERE competition_dk_id = ? ORDER BY CAST(match_no AS REAL), id')
    .all(dk.id)
    .filter((t) => detail.content === null || detail.content === undefined || str(t.match_name) === str(detail.content))
    .filter(pick)
    .map((t) => turnRecord(t, dk, sys, byId.get(Number(t.id)), rankCount))
    .filter((r) => r.done);
}

module.exports = { recordsOf, panelOf, VON_GROUPS };
