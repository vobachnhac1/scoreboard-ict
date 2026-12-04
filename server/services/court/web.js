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
 * Hoặc tạo giải mới trên web từ dữ liệu máy (POST /client/v1/events/from-device – nội dung; kết quả lên qua bản sao lưu).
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
  const eventId = linked ? raw().prepare('SELECT online_event_id FROM online_link ORDER BY imported_at DESC, id DESC LIMIT 1').get()?.online_event_id : null;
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
    const arr = Array.isArray(r) ? r : r?.items || r?.divisions || r?.data || [];
    if (arr.length || Array.isArray(r?.items)) return arr.map((d) => ({ id: String(d.id), name: d.name, kind: d.kind || 'DK', sheetName: d.sheetName || null }));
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
  const list = await lazy.api().request('GET', '/events?include=finished', { timeout: 15000 });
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
  const out = { events, local, counts, create_supported: true, default_name: defaultName() };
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

const defaultName = () => {
  try {
    const g = group.readGroup();
    if (g?.name) return g.name;
    const row = raw().prepare("SELECT value FROM config_values WHERE key = 'system' AND child_key = 'ten_giai_dau' ORDER BY id DESC").get();
    return (row && row.value) || '';
  } catch { return ''; }
};

/** Loại nội dung trên web theo tiền tố sheet (HC = danh sách chưa bốc thăm của đối kháng) */
const webKind = (sheet) => {
  const k = kindOf(sheet);
  return k === 'HC' ? 'DK' : ['DK', 'DOL', 'SOL', 'DAL', 'TUV', 'VON'].includes(k) ? k : 'DK';
};
const displayName = (sheet) => String(sheet || '').replace(/^[A-Za-z]{2,3}\s*[-_]\s*/, '').trim() || String(sheet || '');

/** Sân chiếm nhiều trận nhất của nội dung → số sân 1..n trên web */
const courtNoOf = (dkId) => {
  const courts = court.getCourts() || [];
  if (courts.length < 2) return null;
  const r = raw().prepare('SELECT court, COUNT(*) AS n FROM competition_match WHERE competition_dk_id = ? AND court IS NOT NULL GROUP BY court ORDER BY n DESC LIMIT 1').get(dkId);
  const i = r ? courts.indexOf(r.court) : -1;
  return i >= 0 ? i + 1 : null;
};

const writeLinks = (eventId, pairs) => {
  lazy.online();
  const db = raw();
  const now = new Date().toISOString(); // cùng định dạng với nạp gói từ cổng (status() so sánh imported_at dạng chuỗi)
  db.transaction(() => {
    for (const { dk, div, kind } of pairs) {
      db.prepare('DELETE FROM online_link WHERE competition_dk_id = ? OR online_division_id = ?').run(Number(dk), String(div));
      db.prepare("INSERT INTO online_link (online_event_id, online_division_id, kind, package_version, court_no, competition_dk_id, imported_at) VALUES (?, ?, ?, NULL, NULL, ?, ?)")
        .run(String(eventId), String(div), kind || 'DK', Number(dk), now);
    }
  })();
  lazy.store().set('courtWebEvent', null);
};

/** N13 – tạo giải mới trên web từ dữ liệu máy: mỗi nội dung trên máy → một nội dung trên web, rồi ghi online_link */
const createOnWeb = async ({ name, dk_ids: dkIds }) => {
  const title = String(name || defaultName() || '').trim();
  if (title.length < 3) throw err('Nhập tên giải (ít nhất 3 ký tự)');
  const all = localContents();
  const pick = Array.isArray(dkIds) && dkIds.length ? all.filter((c) => dkIds.map(Number).includes(c.id)) : all;
  if (!pick.length) throw err('Máy chưa có nội dung nào để tạo giải');
  const body = {
    name: title,
    courts: Math.max(1, (court.getCourts() || []).length),
    divisions: pick.map((c) => ({ key: String(c.id), kind: webKind(c.sheet_name), name: displayName(c.sheet_name).slice(0, 120), courtNo: courtNoOf(c.id) })),
  };
  let r;
  try {
    r = await lazy.api().request('POST', '/events/from-device', { data: body, timeout: 30000 });
  } catch (e) {
    if (e?.status === 404) throw err('Máy chủ chưa hỗ trợ tạo giải từ máy. Tạo giải trên cổng khách hàng rồi chọn "Gắn vào giải có sẵn"', 409, { code: 'CREATE_UNSUPPORTED' });
    throw e;
  }
  const byKey = new Map((r?.divisions || []).map((d) => [String(d.key), d]));
  const pairs = pick.map((c) => ({ dk: c.id, div: byKey.get(String(c.id))?.id, kind: byKey.get(String(c.id))?.kind })).filter((p) => p.div);
  writeLinks(r.event.id, pairs);
  lazy.store().set('courtWebEvent', { id: String(r.event.id), name: r.event.name, slug: r.event.slug || null });
  return { event: r.event, linked: pairs.length };
};

/** N13 – ghi online_link theo bảng ghép (hoặc tạo giải mới), rồi gửi kết quả */
const link = async ({ event_id: eventId, map, mode, name, dk_ids: dkIds, upload: doUpload = true }) => {
  if (mode === 'create') {
    const result = await createOnWeb({ name, dk_ids: dkIds });
    if (doUpload) {
      try { result.upload = await upload(); } catch (e) { result.upload_error = e.message; }
    }
    return result;
  }
  if (!eventId) throw err('Chưa chọn giải trên web');
  if (!map || typeof map !== 'object') throw err('Thiếu bảng ghép nội dung');
  const divisions = await fetchDivisions(eventId);
  const byId = new Map(divisions.map((d) => [d.id, d]));
  const pairs = Object.entries(map).filter(([, div]) => div && byId.has(String(div)));
  if (!pairs.length) throw err('Chưa ghép nội dung nào');
  const seen = new Set();
  for (const [, div] of pairs) { if (seen.has(String(div))) throw err('Một nội dung trên web chỉ ghép với một nội dung trên máy'); seen.add(String(div)); }
  writeLinks(eventId, pairs.map(([dk, div]) => ({ dk, div, kind: byId.get(String(div)).kind })));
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
