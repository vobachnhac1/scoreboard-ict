const matchDb = require('../common/db_competition_match');

/**
 * Đưa kết quả lên web (Figma N10) và gắn giải chạy từ Excel với giải trên web (N13).
 *
 * N10 – Trên một máy bất kỳ có internet: máy trong nhóm sân đã có kết quả của mọi sân (đồng bộ LAN / gói USB),
 * nên MỘT bản sao lưu kết quả (TOURNAMENT_END) là đủ; backend nhận theo từng trận (event_results), bản tạo sau
 * mới ghi đè. Màn này cho xem tiến độ theo sân, trận còn thiếu (máy sân đó đang tắt / chưa gửi) rồi gửi.
 *
 * N13 – Giải nhập từ Excel chưa có online_link: chọn giải có sẵn trong tài khoản, máy ghép nội dung theo tên,
 * liệt kê nội dung chưa khớp để ghép tay hoặc bỏ qua, ghi online_link rồi gửi kết quả.
 * "Tạo giải mới trên web từ dữ liệu máy" cần API backend riêng (chưa có) – trả `create_supported: false`.
 */
const raw = () => matchDb.db.getRawDB();
let group = null;
let court = null;
let sync = null;

const err = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const lazy = {
  api: () => require('../cloud/api'),
  store: () => require('../cloud/session.store'),
  online: () => require('../online/online.service'),
  rb: () => require('../online/result-backup'),
  cfg: () => require('../../config/cloud'),
};

const parseRows = (s) => { try { const r = JSON.parse(s || '[]'); return Array.isArray(r) ? r : []; } catch { return []; } };

const linkedDkIds = () => {
  lazy.online();
  return raw().prepare('SELECT DISTINCT competition_dk_id AS id FROM online_link').all().map((r) => r.id);
};

/** Tiến độ theo sân: mỗi dòng sheet DK là một trận; sân = cột court của trận (có nhiều sân mà trận chưa chia → nhóm "chưa chia sân") */
const UNASSIGNED = '__none__';
const progress = (dkIds) => {
  const db = raw();
  const self = court.getLabel();
  const multi = (court.getCourts() || []).length > 1;
  const by = new Map();
  const add = (label) => { if (!by.has(label)) by.set(label, { label, total: 0, done: 0, missing: [] }); return by.get(label); };
  add(self);
  const list = dkIds?.length ? db.prepare(`SELECT id, sheet_name, data FROM competition_dk WHERE id IN (${dkIds.map(() => '?').join(',')})`).all(...dkIds)
    : db.prepare('SELECT id, sheet_name, data FROM competition_dk').all();
  for (const d of list) {
    const matches = new Map(db.prepare('SELECT CAST(match_no AS INTEGER) AS no, match_status, winner, court FROM competition_match WHERE competition_dk_id = ?').all(d.id).map((m) => [m.no, m]));
    for (const row of parseRows(d.data).slice(1)) {
      const no = parseInt(row?.[0], 10);
      if (!Number.isInteger(no)) continue;
      const m = matches.get(no);
      const c = add(m?.court || (multi ? UNASSIGNED : self));
      c.total += 1;
      if (m && (m.match_status === 'FIN' || m.winner)) c.done += 1;
      else c.missing.push({ dk_id: d.id, sheet_name: d.sheet_name, match_no: no, round: row?.[2] ?? null });
    }
  }
  const rank = (l) => (l === self ? 0 : l === UNASSIGNED ? 2 : 1);
  return [...by.values()].filter((c) => c.total || c.label === self).sort((a, b) => rank(a.label) - rank(b.label) || a.label.localeCompare(b.label));
};

const eventMeta = async (eventId) => {
  if (!eventId) return null;
  const store = lazy.store();
  const cache = store.get('courtWebEvent') || {};
  if (cache.id === eventId && cache.name) return cache;
  try {
    const list = await lazy.api().request('GET', '/events', { timeout: 6000 });
    const arr = Array.isArray(list) ? list : list?.events || list?.data || [];
    const e = arr.find((x) => String(x.id) === String(eventId));
    if (e) {
      const meta = { id: String(e.id), name: e.name, slug: e.slug || null };
      store.set('courtWebEvent', meta);
      return meta;
    }
  } catch { /* không mạng: dùng bộ nhớ đệm */ }
  return cache.id === eventId ? cache : { id: eventId, name: null, slug: null };
};

const publicUrl = (slug) => {
  if (!slug) return null;
  try { return `${new URL(lazy.cfg().getApiBase()).origin}/giai/${encodeURIComponent(slug)}`; } catch { return null; }
};

/** N10 – trạng thái */
const status = async () => {
  const ids = linkedDkIds();
  const linked = ids.length > 0;
  const eventId = linked ? raw().prepare('SELECT online_event_id FROM online_link LIMIT 1').get()?.online_event_id : null;
  const meta = linked ? await eventMeta(eventId) : null;
  const courts = progress(linked ? ids : null);
  const syncSt = sync.status();
  const peerState = Object.fromEntries((syncSt.peers || []).map((p) => [p.label, p]));
  const self = court.getLabel();
  const rb = lazy.rb();
  return {
    linked,
    event: meta ? { ...meta, url: publicUrl(meta.slug) } : null,
    eligible: !rb.eligibility(),
    not_eligible_reason: rb.eligibility(),
    self,
    in_group: !!syncSt.in_group,
    courts: courts.map((c) => ({
      label: c.label === UNASSIGNED ? null : c.label,
      unassigned: c.label === UNASSIGNED,
      total: c.total,
      done: c.done,
      self: c.label === self,
      peer_online: c.label === self ? true : peerState[c.label]?.online ?? null,
      peer_pending: peerState[c.label]?.pending || 0,
      // Trận còn thiếu, gom theo nội dung: [{ sheet_name, nos: [...] }]
      missing: Object.values(c.missing.reduce((acc, m) => { (acc[m.dk_id] ||= { sheet_name: m.sheet_name, nos: [] }).nos.push(m.match_no); return acc; }, {})).slice(0, 4).map((g) => ({ sheet_name: g.sheet_name, nos: g.nos.slice(0, 10), more: Math.max(0, g.nos.length - 10) })),
      missing_count: c.missing.length,
    })),
    last: lazy.store().get('courtWebLast') || null,
    backup: rb.status(),
    conflicts: syncSt.conflicts || 0,
  };
};

/** N10 – gửi ngay */
const upload = async () => {
  if (!linkedDkIds().length) throw err('Giải trên máy này chưa gắn với giải trên web. Gắn giải trước (Gắn giải với web)', 409, { code: 'NOT_LINKED' });
  if ((sync.status().conflicts || 0) > 0) throw err('Còn trận có hai kết quả khác nhau. Đối chiếu xong rồi đưa lên web', 409, { code: 'HAS_CONFLICTS' });
  const st = await lazy.rb().uploadNow();
  const done = progress(linkedDkIds()).reduce((n, c) => n + c.done, 0);
  const last = { at: st.lastBackupAt || new Date().toISOString(), count: done, backup_id: st.lastBackupId || null };
  lazy.store().set('courtWebLast', last);
  return { last };
};

// ───────── N13 · Gắn giải từ Excel với web ─────────

const norm = (s) => String(s || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase()
  .replace(/^(dk|hc|dol|sol|tuv|dal|von)\s*[-_:]\s*/, '')
  .replace(/[^a-z0-9]/g, '');

const kindOf = (sheet) => (/^([A-Z]{2,3})\s*[-_]/i.exec(String(sheet || ''))?.[1] || 'DK').toUpperCase();

const fetchDivisions = async (eventId) => {
  const api = lazy.api();
  try {
    const r = await api.request('GET', `/events/${encodeURIComponent(eventId)}/divisions`, { timeout: 15000 });
    const arr = Array.isArray(r) ? r : r?.divisions || r?.data || [];
    if (arr.length) return arr.map((d) => ({ id: String(d.id), name: d.name, kind: d.kind || 'DK', sheetName: d.sheetName || null }));
  } catch (e) {
    if (e?.status && e.status !== 404) throw e;
  }
  // Máy chủ chưa có API liệt kê nội dung cho thiết bị: lấy từ gói giải (chỉ gồm nội dung đã có suất / đã chốt sơ đồ)
  const p = await api.request('GET', `/events/${encodeURIComponent(eventId)}/package`, { timeout: 60000 });
  const pkg = p && p.format ? p : p?.package || p?.data || p;
  return (pkg?.divisions || []).map((d) => ({ id: String(d.id), name: d.name, kind: d.kind || 'DK', sheetName: d.sheetName || null }));
};

const localContents = () => raw().prepare('SELECT id, sheet_name FROM competition_dk ORDER BY id').all()
  .map((d) => ({ id: d.id, sheet_name: d.sheet_name, kind: kindOf(d.sheet_name) }));

/** N13 – giải trong tài khoản + (khi chọn giải) nội dung ghép theo tên */
const linkOptions = async ({ event_id: eventId } = {}) => {
  const list = await lazy.api().request('GET', '/events', { timeout: 15000 });
  const events = (Array.isArray(list) ? list : list?.events || list?.data || [])
    .map((e) => ({ id: String(e.id), name: e.name, slug: e.slug || null, startsAt: e.startsAt || null, endsAt: e.endsAt || null }));
  const local = localContents();
  const db = raw();
  const counts = {
    contents: local.length,
    athletes: (() => {
      const names = new Set();
      for (const d of db.prepare('SELECT data FROM competition_dk').all()) for (const r of parseRows(d.data).slice(1)) for (const i of [3, 6]) { const v = String(r?.[i] || ''); if (v && !/^win\./i.test(v)) names.add(v); }
      return names.size;
    })(),
    units: (() => {
      const u = new Set();
      for (const d of db.prepare('SELECT data FROM competition_dk').all()) for (const r of parseRows(d.data).slice(1)) for (const i of [4, 7]) { const v = String(r?.[i] || ''); if (v) u.add(v); }
      return u.size;
    })(),
  };
  const out = { events, local, counts, create_supported: false };
  const chosen = eventId || (events.length === 1 ? events[0].id : null);
  if (!chosen) return out;
  const divisions = await fetchDivisions(chosen);
  const used = new Set();
  const matches = local.map((c) => {
    const key = norm(c.sheet_name);
    const d = divisions.find((x) => !used.has(x.id) && (norm(x.sheetName) === key || norm(x.name) === key));
    if (d) used.add(d.id);
    return { dk_id: c.id, sheet_name: c.sheet_name, division_id: d?.id || null, division_name: d?.name || null, auto: !!d };
  });
  return { ...out, event_id: chosen, divisions, matches, matched: matches.filter((m) => m.division_id).length };
};

/** N13 – ghi online_link theo bảng ghép, rồi gửi kết quả */
const link = async ({ event_id: eventId, map, upload: doUpload = true }) => {
  if (!eventId) throw err('Chưa chọn giải trên web');
  if (!map || typeof map !== 'object') throw err('Thiếu bảng ghép nội dung');
  const divisions = await fetchDivisions(eventId);
  const byId = new Map(divisions.map((d) => [d.id, d]));
  lazy.online();
  const db = raw();
  const pairs = Object.entries(map).filter(([, div]) => div && byId.has(String(div)));
  if (!pairs.length) throw err('Chưa ghép nội dung nào');
  const seen = new Set();
  for (const [, div] of pairs) { if (seen.has(String(div))) throw err('Một nội dung trên web chỉ ghép với một nội dung trên máy'); seen.add(String(div)); }
  db.transaction(() => {
    for (const [dk, div] of pairs) {
      db.prepare('DELETE FROM online_link WHERE competition_dk_id = ? OR online_division_id = ?').run(Number(dk), String(div));
      db.prepare("INSERT INTO online_link (online_event_id, online_division_id, kind, package_version, court_no, competition_dk_id, imported_at) VALUES (?, ?, ?, NULL, NULL, ?, datetime('now'))")
        .run(String(eventId), String(div), byId.get(String(div)).kind || 'DK', Number(dk));
    }
  })();
  lazy.store().set('courtWebEvent', null);
  const result = { linked: pairs.length, skipped: Object.keys(map).length - pairs.length };
  if (doUpload) {
    try { result.upload = await upload(); } catch (e) { result.upload_error = e.message; }
  }
  return result;
};

const init = (groupModule, courtModule, syncModule) => {
  group = groupModule;
  court = courtModule;
  sync = syncModule;
};

module.exports = { init, status, upload, linkOptions, link };
