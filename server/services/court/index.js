const axios = require('axios');
const matchDb = require('../common/db_competition_match');
const { getIP } = require('../../config/config');

/**
 * Chuyển trận giữa các máy (bản gọn của "Nhóm sân" – Figma N6, N9; app giám định 8B).
 *
 * - Trận được nhận ra giữa hai máy bằng (file_name, sheet_name) của nội dung + match_no
 *   (cùng cách bộ Đồng bộ dữ liệu đang ghép), không cần mã trận chung.
 * - Mỗi trận có transfer_state: 'OUT' (đã chuyển sang máy khác – máy này chỉ xem, không vào trận được),
 *   'IN' (nhận từ máy khác), NULL (bình thường). transfer_peer = "Sân B · 192.168.1.30".
 * - N6: máy A gọi /api/court/transfer-in trên máy B. B ghi nhận rồi A mới khoá trận, nên không có lúc
 *   hai máy cùng không chấm. Mất kết nối với B thì không chuyển được (tránh hai máy cùng chấm).
 * - N9: máy A hỏng – máy B nhận trận về; B ghi một thư chờ gửi, khi A bật lại B báo để A khoá trận đó.
 *   Chưa làm: ghép nhóm mã 6 số, tự đồng bộ kết quả, đối chiếu khi lệch (xem Figma N2–N8).
 */
// Máy nào cũng chạy cổng 6789; DESKTOP_PORT chỉ dùng khi thử nhiều máy chủ trên một máy
const PORT = 6789;
const SELF_PORT = Number(process.env.DESKTOP_PORT) || PORT;
const OUTBOX_RETRY_MS = 30 * 1000;
let notifier = null; // (event, payload) => void – gửi cho điện thoại trong phòng hiện tại (đặt từ socket.js)
let outboxTimer = null;

const raw = () => matchDb.db.getRawDB();

const ensureSchema = () => {
  const db = raw();
  const cols = db.prepare('PRAGMA table_info(competition_match)').all().map((c) => c.name);
  for (const [name, type] of [['transfer_state', 'TEXT'], ['transfer_peer', 'TEXT'], ['transfer_at', 'TEXT'], ['court', 'TEXT']]) {
    if (!cols.includes(name)) db.exec(`ALTER TABLE competition_match ADD COLUMN ${name} ${type}`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS court_transfer_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    peer_ip TEXT NOT NULL,
    payload TEXT NOT NULL,
    attempts INTEGER DEFAULT 0,
    last_error TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`);
};

const getLabel = () => {
  const row = raw().prepare("SELECT value FROM config_values WHERE key = 'court' AND child_key = 'label' ORDER BY id DESC").get();
  return (row && row.value) || 'Sân A';
};

const setLabel = (label) => {
  const v = String(label || '').trim().slice(0, 40);
  if (!v) throw new Error('Tên sân không được trống');
  const db = raw();
  const row = db.prepare("SELECT id FROM config_values WHERE key = 'court' AND child_key = 'label'").get();
  if (row) db.prepare('UPDATE config_values SET value = ? WHERE id = ?').run(v, row.id);
  else db.prepare("INSERT INTO config_values (key, child_key, value) VALUES ('court', 'label', ?)").run(v);
  return v;
};

/** Danh sách sân của giải (Figma N1). Mặc định: sân của máy này + một sân kế tiếp */
const getCourts = () => {
  const row = raw().prepare("SELECT value FROM config_values WHERE key = 'court' AND child_key = 'list' ORDER BY id DESC").get();
  let list = [];
  try { list = JSON.parse(row?.value || '[]'); } catch { list = []; }
  list = Array.isArray(list) ? list.map((x) => String(x).trim()).filter(Boolean) : [];
  const me = getLabel();
  if (!list.length) {
    const m = me.match(/^(.*?)([A-Z])$/);
    list = [me, m ? `${m[1]}${String.fromCharCode(m[2].charCodeAt(0) + 1)}` : `${me} 2`];
  }
  if (!list.includes(me)) list.unshift(me);
  return list;
};

const setCourts = (list) => {
  const clean = [...new Set((list || []).map((x) => String(x).trim().slice(0, 40)).filter(Boolean))];
  if (!clean.length) throw Object.assign(new Error('Cần ít nhất một sân'), { status: 400 });
  if (clean.length > 8) throw Object.assign(new Error('Tối đa 8 sân'), { status: 400 });
  const db = raw();
  const row = db.prepare("SELECT id FROM config_values WHERE key = 'court' AND child_key = 'list'").get();
  if (row) db.prepare('UPDATE config_values SET value = ? WHERE id = ?').run(JSON.stringify(clean), row.id);
  else db.prepare("INSERT INTO config_values (key, child_key, value) VALUES ('court', 'list', ?)").run(JSON.stringify(clean));
  return clean;
};

const isCombatSheet = (name = '') => /^(DK|HC)/.test(String(name));

/**
 * Phương án chia sân hiện tại (Figma N1): mọi nội dung Đối kháng, mỗi trận một dòng (theo sheet)
 * kèm sân đang gán, trạng thái, vòng (cột 3 của sheet: VL / BK / CK…).
 */
const getSplit = () => {
  const db = raw();
  const contents = db.prepare('SELECT id, sheet_name, file_name, data FROM competition_dk ORDER BY id').all().filter((c) => isCombatSheet(c.sheet_name));
  const matches = db.prepare('SELECT competition_dk_id, match_no, row_index, match_status, winner, court, transfer_state FROM competition_match').all();
  const byDk = new Map();
  for (const m of matches) {
    if (!byDk.has(m.competition_dk_id)) byDk.set(m.competition_dk_id, new Map());
    byDk.get(m.competition_dk_id).set(parseInt(m.match_no, 10), m);
  }
  return {
    self: getLabel(),
    courts: getCourts(),
    contents: contents.map((c) => {
      let rows = [];
      try { rows = JSON.parse(c.data) || []; } catch { rows = []; }
      const map = byDk.get(c.id) || new Map();
      const items = rows.slice(1)
        .filter((r) => Array.isArray(r) && r[0] !== null && r[0] !== undefined && r[0] !== '')
        .map((r) => {
          const no = parseInt(r[0], 10);
          const m = map.get(no) || {};
          return {
            match_no: no,
            round: r[2] ?? null,
            weight: r[1] ?? null,
            status: m.match_status || 'WAI',
            done: m.match_status === 'FIN' || !!m.winner,
            court: m.court || null,
          };
        });
      return { id: c.id, sheet_name: c.sheet_name, file_name: c.file_name, matches: items };
    }),
  };
};

/** Lưu phương án chia sân: [{ competition_dk_id, match_no, court }] */
const saveSplit = ({ courts, assignments }) => {
  const list = courts ? setCourts(courts) : getCourts();
  const db = raw();
  const upd = db.prepare("UPDATE competition_match SET court = ?, updated_at = datetime('now') WHERE id = ?");
  let saved = 0;
  db.transaction(() => {
    for (const a of assignments || []) {
      const court = a.court && list.includes(a.court) ? a.court : null;
      const id = ensureMatch(Number(a.competition_dk_id), a.match_no);
      if (!id) continue;
      upd.run(court, id);
      saved += 1;
    }
  })();
  return { saved, courts: list };
};

const self = async () => {
  const ip = await getIP();
  // Địa chỉ để máy khác gọi lại: thêm cổng khi không phải 6789
  return { label: getLabel(), ip: SELF_PORT === PORT ? ip : `${ip}:${SELF_PORT}`, port: SELF_PORT };
};

/** Thông tin trận kèm khoá tự nhiên để máy khác tìm ra cùng trận */
const loadMatches = (ids) => {
  if (!ids.length) return [];
  const placeholders = ids.map(() => '?').join(',');
  return raw()
    .prepare(
      `SELECT m.id, m.match_no, m.row_index, m.red_name, m.red_team, m.blue_name, m.blue_team, m.match_name, m.team_name,
              m.match_type, m.match_status, m.winner, m.transfer_state, m.transfer_peer, m.competition_dk_id,
              d.file_name, d.sheet_name
       FROM competition_match m JOIN competition_dk d ON d.id = m.competition_dk_id
       WHERE m.id IN (${placeholders})`,
    )
    .all(...ids);
};

const markMatches = (ids, state, peer) => {
  if (!ids.length) return 0;
  const placeholders = ids.map(() => '?').join(',');
  return raw()
    .prepare(`UPDATE competition_match SET transfer_state = ?, transfer_peer = ?, transfer_at = datetime('now'), updated_at = datetime('now') WHERE id IN (${placeholders})`)
    .run(state, peer, ...ids).changes;
};

/**
 * Lấy id trận theo (nội dung, số trận); trận chưa từng vào (chỉ có dòng trong sheet) thì tạo bản ghi WAI
 * từ dòng sheet – giống lúc bấm "Vào trận" lần đầu.
 */
const ensureMatch = (dkId, matchNo) => {
  const db = raw();
  const found = db
    .prepare('SELECT id FROM competition_match WHERE competition_dk_id = ? AND CAST(match_no AS INTEGER) = CAST(? AS INTEGER) ORDER BY id LIMIT 1')
    .get(dkId, matchNo);
  if (found) return found.id;
  const dk = db.prepare('SELECT data FROM competition_dk WHERE id = ?').get(dkId);
  if (!dk) return null;
  let rows = [];
  try { rows = JSON.parse(dk.data) || []; } catch { rows = []; }
  const body = rows.slice(1);
  const r = body.findIndex((row) => Array.isArray(row) && parseInt(row[0], 10) === parseInt(matchNo, 10));
  if (r < 0) return null;
  const row = body[r];
  const info = db
    .prepare(`INSERT INTO competition_match (competition_dk_id, match_no, row_index, red_name, red_team, blue_name, blue_team, match_type, match_status)
              VALUES (?, ?, ?, ?, ?, ?, ?, 'DK', 'WAI')`)
    .run(dkId, matchDb.normalizeMatchNo(matchNo), r, row[3] ?? null, row[4] ?? null, row[6] ?? null, row[7] ?? null);
  return Number(info.lastInsertRowid);
};

/** items: [{ competition_dk_id, match_no }] (từ danh sách trận) → id trận trên máy này */
const resolveItems = (items) =>
  (items || [])
    .map((it) => ensureMatch(Number(it.competition_dk_id), it.match_no))
    .filter(Boolean);

/** Đổi sân phụ trách của trận (chuyển / nhận trận cập nhật luôn phương án chia sân) */
const setCourtFor = (ids, court) => {
  if (!ids.length || !court) return;
  const placeholders = ids.map(() => '?').join(',');
  raw().prepare(`UPDATE competition_match SET court = ? WHERE id IN (${placeholders})`).run(court, ...ids);
};

/** Trận chưa đấu mới được chuyển; trận đang đấu / đã xong / đã chuyển đi thì không */
const checkMovable = (m) => {
  if (m.transfer_state === 'OUT') return `Trận ${m.match_no} đã chuyển sang ${m.transfer_peer || 'máy khác'}`;
  if (m.match_status === 'IN') return `Trận ${m.match_no} đang đấu, không chuyển được`;
  if (m.match_status === 'FIN' || m.winner) return `Trận ${m.match_no} đã xong`;
  return null;
};

const peerUrl = (addr) => `http://${String(addr).includes(':') ? addr : `${addr}:${PORT}`}/api/court`;

/** Mã phòng + số cuối IP của máy này để điện thoại vào nhanh (8B) */
const currentRoomInvite = async (getRoomId) => {
  try {
    const roomId = getRoomId ? getRoomId() : null;
    if (!roomId) return { room_code: null, octet: null };
    const AdminService = require('../admin');
    const r = await AdminService.connect_active_device(roomId);
    return { room_code: r?.room_code || null, octet: r?.server_octet || null };
  } catch {
    return { room_code: null, octet: null };
  }
};

let roomIdGetter = null;

/** N6 (máy A): chuyển các trận chưa đấu sang máy B */
const transferOut = async ({ items, peer_ip: peerIp }) => {
  const ids = resolveItems(items);
  if (!ids.length) throw Object.assign(new Error('Chưa chọn trận'), { status: 400 });
  if (!peerIp) throw Object.assign(new Error('Chưa chọn máy nhận'), { status: 400 });
  const matches = loadMatches(ids);
  const blocked = matches.map(checkMovable).filter(Boolean);
  if (blocked.length) throw Object.assign(new Error(blocked.join('. ')), { status: 409 });

  const me = await self();
  let res;
  try {
    res = await axios.post(`${peerUrl(peerIp)}/transfer-in`, {
      from: { label: me.label, ip: me.ip },
      matches: matches.map(({ id, match_no, row_index, red_name, red_team, blue_name, blue_team, match_name, team_name, match_type, file_name, sheet_name }) => ({
        source_id: id, match_no, row_index, red_name, red_team, blue_name, blue_team, match_name, team_name, match_type, file_name, sheet_name,
      })),
    }, { timeout: 8000 });
  } catch (e) {
    const msg = e?.response?.data?.message || `Không kết nối được máy ${peerIp}. Kiểm tra dây mạng / Wi-Fi rồi thử lại`;
    throw Object.assign(new Error(msg), { status: 502 });
  }
  const peer = res?.data?.data || {};
  const peerLabel = `${peer.label || 'Máy khác'} · ${peerIp}`;
  const moved = matches.filter((m) => !(peer.missing || []).includes(m.id)).map((m) => m.id);
  markMatches(moved, 'OUT', peerLabel);
  setCourtFor(moved, peer.label || null);

  // 8B: điện thoại đang chấm trận đã chuyển thì khoá chấm và chỉ sang máy mới
  notifier && notifier('MATCH_MOVED', {
    match_ids: moved,
    match_nos: matches.filter((m) => moved.includes(m.id)).map((m) => m.match_no),
    to_label: peer.label || 'máy khác',
    to_ip: peerIp,
    to_octet: peer.octet || String(peerIp).split(':')[0].split('.').pop(),
    to_room_code: peer.room_code || null,
    from_label: me.label,
    at: new Date().toISOString(),
  });
  return { moved: moved.length, missing: peer.missing || [], peer_label: peer.label || null };
};

/** Tìm (hoặc tạo từ sheet) trận cùng (file_name, sheet_name, match_no) trên máy này */
const findLocal = (m) => {
  const dk = raw().prepare('SELECT id FROM competition_dk WHERE file_name IS ? AND sheet_name = ? ORDER BY id DESC LIMIT 1').get(m.file_name ?? null, m.sheet_name);
  if (!dk) return null;
  const id = ensureMatch(dk.id, m.match_no);
  return id ? { id } : null;
};

/** N6 (máy B): máy A báo chuyển trận sang đây */
const transferIn = async ({ from, matches }) => {
  if (!from?.ip || !Array.isArray(matches)) throw Object.assign(new Error('Dữ liệu chuyển trận không hợp lệ'), { status: 400 });
  const label = `${from.label || 'Máy khác'} · ${from.ip}`;
  const found = [];
  const missing = [];
  for (const m of matches) {
    const row = findLocal(m);
    if (row) found.push(row.id);
    else missing.push(m.source_id);
  }
  // Trận chưa có trên máy này: nội dung chưa được đồng bộ sang – báo lại để máy A không khoá trận đó
  if (!found.length) {
    throw Object.assign(new Error('Máy nhận chưa có nội dung thi này. Đồng bộ dữ liệu giải sang máy nhận trước'), { status: 404 });
  }
  markMatches(found, 'IN', label);
  const me = await self();
  setCourtFor(found, me.label);
  const invite = await currentRoomInvite(roomIdGetter);
  return { label: me.label, received: found.length, missing, ...invite };
};

/** N9 (máy B): nhận các trận của máy A bị hỏng / mất kết nối */
const takeOver = async ({ items, peer_ip: peerIp, peer_label: peerLabelRaw }) => {
  const ids = resolveItems(items);
  if (!ids.length) throw Object.assign(new Error('Chưa chọn trận'), { status: 400 });
  const matches = loadMatches(ids);
  const blocked = matches.filter((m) => m.transfer_state === 'OUT').map((m) => `Trận ${m.match_no} đã chuyển sang ${m.transfer_peer}`);
  if (blocked.length) throw Object.assign(new Error(blocked.join('. ')), { status: 409 });
  const peerLabel = `${peerLabelRaw || 'Máy khác'}${peerIp ? ` · ${peerIp}` : ''}`;
  markMatches(ids, 'IN', peerLabel);
  setCourtFor(ids, getLabel());
  if (peerIp) {
    const me = await self();
    // Khi máy A bật lại: báo để A khoá các trận này (chỉ xem) – gửi lại tới khi được
    raw()
      .prepare('INSERT INTO court_transfer_outbox (peer_ip, payload) VALUES (?, ?)')
      .run(peerIp, JSON.stringify({
        from: { label: me.label, ip: me.ip },
        matches: matches.map(({ match_no, file_name, sheet_name }) => ({ match_no, file_name, sheet_name })),
      }));
    flushOutbox();
  }
  return { taken: ids.length };
};

/** Máy A (vừa bật lại) nhận thông báo: máy B đã nhận các trận này → khoá, chỉ xem */
const takenNotice = async ({ from, matches }) => {
  if (!from?.ip || !Array.isArray(matches)) throw Object.assign(new Error('Dữ liệu không hợp lệ'), { status: 400 });
  const ids = matches.map(findLocal).filter(Boolean).map((r) => r.id);
  const label = `${from.label || 'Máy khác'} · ${from.ip}`;
  markMatches(ids, 'OUT', label);
  setCourtFor(ids, from.label || null);
  if (ids.length && notifier) {
    notifier('MATCH_MOVED', {
      match_ids: ids,
      match_nos: matches.map((m) => m.match_no),
      to_label: from.label || 'máy khác',
      to_ip: from.ip,
      to_octet: String(from.ip).split(':')[0].split('.').pop(),
      to_room_code: null,
      from_label: getLabel(),
      at: new Date().toISOString(),
    });
  }
  return { locked: ids.length };
};

/** Trả lại trận về máy này (bỏ khoá OUT / bỏ đánh dấu IN) */
const resetTransfer = ({ items }) => {
  const ids = resolveItems(items);
  if (!ids.length) return { reset: 0 };
  const placeholders = ids.map(() => '?').join(',');
  const n = raw()
    .prepare(`UPDATE competition_match SET transfer_state = NULL, transfer_peer = NULL, transfer_at = NULL WHERE id IN (${placeholders})`)
    .run(...ids).changes;
  return { reset: n };
};

const outboxCount = () => raw().prepare('SELECT COUNT(*) AS n FROM court_transfer_outbox').get().n;

let flushing = false;
const flushOutbox = async () => {
  if (flushing) return;
  flushing = true;
  try {
    const rows = raw().prepare('SELECT * FROM court_transfer_outbox ORDER BY id').all();
    for (const row of rows) {
      try {
        await axios.post(`${peerUrl(row.peer_ip)}/taken-notice`, JSON.parse(row.payload), { timeout: 5000 });
        raw().prepare('DELETE FROM court_transfer_outbox WHERE id = ?').run(row.id);
      } catch (e) {
        raw().prepare('UPDATE court_transfer_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?').run(String(e?.message || e), row.id);
      }
    }
  } finally {
    flushing = false;
  }
};

const init = ({ notify, getRoomId } = {}) => {
  if (notify) notifier = notify;
  if (getRoomId) roomIdGetter = getRoomId;
  try {
    ensureSchema();
  } catch (e) {
    console.log('[court] ensureSchema error:', e?.message);
  }
  if (!outboxTimer) outboxTimer = setInterval(() => { flushOutbox().catch(() => {}); }, OUTBOX_RETRY_MS);
  // Nhóm sân (N2 / N3)
  require('./group').init(module.exports);
};

module.exports = { init, self, getLabel, setLabel, getCourts, setCourts, getSplit, saveSplit, transferOut, transferIn, takeOver, takenNotice, resetTransfer, outboxCount, flushOutbox };
