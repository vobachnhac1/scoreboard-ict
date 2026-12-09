const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const QRCode = require('qrcode');
const matchDb = require('../common/db_competition_match');
const { getIP } = require('../../config/config');

/**
 * Nhóm sân (Figma N2 "Tạo nhóm sân", N3 "Tham gia giải (máy Sân B)").
 *
 * - Máy A tạo nhóm: hiện mã 6 số (đổi sau 10 phút) + QR. Máy khác trong LAN thấy nhóm qua /group/announce.
 * - Máy B nhập mã, chọn "Máy này là Sân B" → máy A cấp token dùng một lần → B tải gói giải
 *   (nội dung, trận, kết quả, đội Quyền/Võ nhạc, trọng tài, logo, cấu hình thi đấu, danh sách sân) và nạp
 *   GIỮ NGUYÊN ID, để mọi máy gọi cùng một trận bằng cùng một id (Figma "mỗi trận một mã chung").
 * - B đang có giải khác: hỏi trước, sao lưu CSDL rồi mới thay.
 * - Thành viên báo "còn sống" cho máy A mỗi 30 giây; máy A coi máy im quá 90 giây là mất kết nối.
 * Chưa làm: tự đồng bộ từng kết quả giữa các máy (N5), đối chiếu (N8).
 */
const PORT = 6789;
const SELF_PORT = Number(process.env.DESKTOP_PORT) || PORT;
const CODE_TTL_MS = 10 * 60 * 1000;
const TOKEN_TTL_MS = 2 * 60 * 1000;
const HEARTBEAT_MS = 30 * 1000;
const ONLINE_MS = 90 * 1000;
const MAX_FAILS = 5;
const FAIL_WINDOW_MS = 5 * 60 * 1000;

/** Bảng chép sang máy tham gia (không gồm bản quyền, mã thiết bị, phiên đám mây, hàng đợi nội bộ) */
const PACKAGE_TABLES = [
  'competition_dk',
  'competition_match',
  'competition_match_history',
  'competition_match_team',
  'competition_match_team_athlete',
  'competition_match_team_history',
  'referees',
  'logos',
];

const raw = () => matchDb.db.getRawDB();
let court = null; // module court/index (tránh require vòng)
let code = null; // { code, expiresAt }
const tokens = new Map(); // token -> { expiresAt, member }
const fails = new Map(); // ip -> [ts]
let heartbeatTimer = null;

const addrOf = (ip) => (String(ip).includes(':') ? String(ip) : `${ip}:${PORT}`);
const selfAddr = async () => {
  const ip = await getIP();
  return SELF_PORT === PORT ? ip : `${ip}:${SELF_PORT}`;
};

const readGroup = () => {
  const row = raw().prepare("SELECT value FROM config_values WHERE key = 'court' AND child_key = 'group' ORDER BY id DESC").get();
  try { return row?.value ? JSON.parse(row.value) : null; } catch { return null; }
};
const writeGroup = (g) => {
  const db = raw();
  const row = db.prepare("SELECT id FROM config_values WHERE key = 'court' AND child_key = 'group'").get();
  if (!g) { if (row) db.prepare('DELETE FROM config_values WHERE id = ?').run(row.id); return null; }
  const v = JSON.stringify(g);
  if (row) db.prepare('UPDATE config_values SET value = ? WHERE id = ?').run(v, row.id);
  else db.prepare("INSERT INTO config_values (key, child_key, value) VALUES ('court', 'group', ?)").run(v);
  return g;
};

const tournamentName = () => {
  const row = raw().prepare("SELECT value FROM config_values WHERE key = 'system' AND child_key = 'ten_giai_dau' ORDER BY id DESC").get();
  return (row && row.value) || 'Giải đấu';
};

/** Số trận của từng sân (theo chia sân N1) */
const courtCounts = () => {
  const rows = raw().prepare('SELECT court, COUNT(*) AS n FROM competition_match WHERE court IS NOT NULL GROUP BY court').all();
  return Object.fromEntries(rows.map((r) => [r.court, r.n]));
};
const totalMatches = () => raw().prepare('SELECT COUNT(*) AS n FROM competition_match').get().n;

const currentCode = () => {
  if (!code || code.expiresAt <= Date.now()) code = { code: String(crypto.randomInt(0, 1000000)).padStart(6, '0'), expiresAt: Date.now() + CODE_TTL_MS };
  return code;
};

const recentFails = (ip) => {
  const now = Date.now();
  const list = (fails.get(ip) || []).filter((t) => now - t < FAIL_WINDOW_MS);
  fails.set(ip, list);
  return list;
};

const err = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status, ...extra });

/** Máy A: tạo nhóm sân từ giải đang có */
const create = async () => {
  if (readGroup()) throw err('Máy này đang ở trong một nhóm sân. Rời nhóm trước khi tạo nhóm mới', 409);
  if (!totalMatches()) throw err('Chưa có trận nào. Nhập Excel hoặc nạp gói giải trước khi tạo nhóm sân', 409);
  const me = { label: court.getLabel(), ip: await selfAddr(), joined_at: new Date().toISOString(), last_seen: new Date().toISOString() };
  const g = { id: crypto.randomUUID(), secret: crypto.randomBytes(32).toString('hex'), name: tournamentName(), role: 'host', host: { label: me.label, ip: me.ip }, members: [me], created_at: new Date().toISOString() };
  writeGroup(g);
  code = null;
  return status();
};

const leave = async () => {
  const g = readGroup();
  if (g?.role === 'member') {
    // Báo máy chủ nhóm (không bắt buộc thành công)
    await axios.post(`http://${addrOf(g.host.ip)}/api/court/group/left`, { label: court.getLabel(), ip: await selfAddr(), group_id: g.id }, { timeout: 3000 }).catch(() => {});
  }
  writeGroup(null);
  code = null;
  return { left: true };
};

/** Máy A: thành viên báo rời nhóm */
const memberLeft = ({ label, group_id: gid }) => {
  const g = readGroup();
  if (!g || g.role !== 'host' || g.id !== gid) return { ok: false };
  g.members = g.members.filter((m) => m.label !== label || m.label === g.host.label);
  writeGroup(g);
  return { ok: true };
};

/** Trạng thái nhóm cho màn N2 (máy chủ nhóm: kèm mã + QR; thành viên: hỏi danh sách từ máy chủ nhóm) */
const status = async () => {
  const g = readGroup();
  const self = court.getLabel();
  if (!g) return { group: null, self, courts: court.getCourts(), counts: courtCounts(), total: totalMatches() };
  let members = g.members || [];
  let hostReachable = true;
  if (g.role === 'member') {
    try {
      const r = await axios.get(`http://${addrOf(g.host.ip)}/api/court/group/members`, { params: { group_id: g.id }, timeout: 3000 });
      members = r.data?.data?.members || members;
    } catch { hostReachable = false; }
  }
  const now = Date.now();
  const out = {
    group: { id: g.id, name: g.name, role: g.role, host: g.host, created_at: g.created_at },
    self,
    courts: court.getCourts(),
    counts: courtCounts(),
    total: totalMatches(),
    host_reachable: hostReachable,
    members: members.map((m) => ({
      ...m,
      is_self: m.label === self,
      online: m.label === self || (m.last_seen && now - Date.parse(m.last_seen) < ONLINE_MS),
    })),
  };
  if (g.role === 'host') {
    const c = currentCode();
    out.code = c.code;
    out.code_expires_at = new Date(c.expiresAt).toISOString();
    out.qr = await QRCode.toDataURL(JSON.stringify({ t: 'digisports-group', ip: g.host.ip, code: c.code }), { margin: 1, width: 240 });
  }
  return out;
};

/** Máy A: danh sách thành viên (thành viên hỏi) */
const members = ({ group_id: gid }) => {
  const g = readGroup();
  if (!g || g.role !== 'host' || (gid && gid !== g.id)) throw err('Không còn nhóm sân này', 404);
  const host = g.members.find((m) => m.label === g.host.label);
  if (host) host.last_seen = new Date().toISOString();
  return { members: g.members };
};

/** Máy A: công bố nhóm cho máy khác tìm (không cần mã; không lộ dữ liệu) */
const announce = async () => {
  const g = readGroup();
  if (!g || g.role !== 'host') throw err('Máy này không tạo nhóm sân', 404);
  const counts = courtCounts();
  const taken = new Set(g.members.map((m) => m.label));
  return {
    group_id: g.id,
    name: g.name,
    host_label: g.host.label,
    host_ip: g.host.ip,
    total: totalMatches(),
    courts: court.getCourts().map((c) => ({ label: c, matches: counts[c] || 0, taken: taken.has(c) })),
    members: g.members.length,
  };
};

/** Máy A: máy B xin tham gia bằng mã 6 số */
const requestJoin = async ({ code: rawCode, label, ip }, remoteIp) => {
  const g = readGroup();
  if (!g || g.role !== 'host') throw err('Máy này không còn nhóm sân', 404);
  const key = remoteIp || ip || 'unknown';
  const list = recentFails(key);
  if (list.length >= MAX_FAILS) throw err('Nhập sai mã quá nhiều lần. Thử lại sau 5 phút', 429);
  const c = currentCode();
  if (String(rawCode || '').replace(/\D/g, '') !== c.code) {
    list.push(Date.now());
    throw err(`Mã tham gia không đúng hoặc đã đổi. Còn ${Math.max(0, MAX_FAILS - list.length)} lần thử`, 404);
  }
  fails.delete(key);
  const lbl = String(label || '').trim();
  if (!lbl) throw err('Chưa chọn sân cho máy này');
  if (lbl === g.host.label) throw err(`${lbl} là máy chủ nhóm. Chọn sân khác`, 409);
  const other = g.members.find((m) => m.label === lbl && m.ip !== ip);
  const now = Date.now();
  if (other && other.last_seen && now - Date.parse(other.last_seen) < ONLINE_MS) {
    throw err(`${lbl} đang có máy ${other.ip} tham gia. Chọn sân khác hoặc rời nhóm ở máy đó`, 409);
  }
  g.members = g.members.filter((m) => m.label !== lbl);
  g.members.push({ label: lbl, ip, joined_at: new Date().toISOString(), last_seen: new Date().toISOString() });
  writeGroup(g);
  const token = crypto.randomBytes(24).toString('hex');
  tokens.set(token, { expiresAt: now + TOKEN_TTL_MS, label: lbl });
  return { token, group: { id: g.id, name: g.name, host: g.host, secret: g.secret || null }, courts: court.getCourts(), total: totalMatches() };
};

/** Máy A: gói giải cho máy vừa tham gia (token dùng một lần) */
const pkg = ({ token }) => {
  const t = tokens.get(String(token || ''));
  if (!t || t.expiresAt <= Date.now()) throw err('Phiên tham gia đã hết hạn. Nhập lại mã', 401);
  tokens.delete(String(token));
  const db = raw();
  const tables = {};
  for (const name of PACKAGE_TABLES) {
    const exists = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
    tables[name] = exists ? db.prepare(`SELECT * FROM ${name}`).all() : null;
  }
  const config = db.prepare("SELECT key, child_key, value FROM config_values WHERE key = 'system' OR (key = 'court' AND child_key = 'list')").all();
  return { tables, config };
};

const dataCounts = () => {
  const db = raw();
  const n = (tbl) => db.prepare(`SELECT COUNT(*) AS n FROM ${tbl}`).get().n;
  return { contents: n('competition_dk'), matches: n('competition_match') };
};

const uploadsDir = () =>
  process.env.NODE_ENV === 'development' || !process.env.USER_DATA_PATH
    ? path.join(__dirname, '..', '..', 'uploads')
    : path.join(process.env.USER_DATA_PATH, 'uploads');

/** Nạp gói giải, giữ nguyên id; chạy trong một transaction (lỗi thì giữ nguyên dữ liệu cũ) */
const importPackage = (p) => {
  const db = raw();
  const imported = {};
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      for (const name of PACKAGE_TABLES) {
        const rows = p.tables?.[name];
        if (!Array.isArray(rows)) continue;
        const exists = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
        if (!exists) continue;
        const cols = db.prepare(`PRAGMA table_info(${name})`).all().map((c) => c.name);
        db.prepare(`DELETE FROM ${name}`).run();
        if (!rows.length) { imported[name] = 0; continue; }
        const use = cols.filter((c) => Object.prototype.hasOwnProperty.call(rows[0], c));
        const stmt = db.prepare(`INSERT INTO ${name} (${use.join(', ')}) VALUES (${use.map(() => '?').join(', ')})`);
        for (const r of rows) stmt.run(...use.map((c) => r[c]));
        imported[name] = rows.length;
      }
      // Cấu hình thi đấu + danh sách sân: thay theo máy chủ nhóm
      const del = db.prepare('DELETE FROM config_values WHERE key = ? AND child_key = ?');
      const ins = db.prepare('INSERT INTO config_values (key, child_key, value) VALUES (?, ?, ?)');
      for (const c of p.config || []) { del.run(c.key, c.child_key); ins.run(c.key, c.child_key, c.value); }
    })();
  } finally {
    db.pragma('foreign_keys = ON');
  }
  return imported;
};

/** Máy B: tìm nhóm sân trong mạng (quét dải mạng của máy này) */
const discover = async () => {
  const mine = new Set();
  const subnets = new Set();
  for (const iface of Object.values(os.networkInterfaces())) {
    for (const i of iface || []) {
      if (i.family !== 'IPv4' || i.internal || /^169\.254\./.test(i.address)) continue;
      mine.add(i.address);
      subnets.add(i.address.split('.').slice(0, 3).join('.'));
    }
  }
  const targets = [];
  for (const s of subnets) for (let i = 1; i <= 254; i += 1) targets.push(`${s}.${i}`);
  // Thử nhiều máy chủ trên cùng máy (DESKTOP_PORT khác 6789)
  if (SELF_PORT !== PORT) for (const ip of mine) targets.push(`${ip}:${PORT}`);
  const found = [];
  const BATCH = 128;
  for (let i = 0; i < targets.length; i += BATCH) {
    const res = await Promise.all(targets.slice(i, i + BATCH).map((t) =>
      axios.get(`http://${addrOf(t)}/api/court/group/announce`, { timeout: 600 }).then((r) => r.data?.data || null).catch(() => null)));
    for (const g of res) if (g && !found.some((x) => x.group_id === g.group_id)) found.push(g);
  }
  return { groups: found };
};

/** Máy B: tham gia nhóm – xin vào bằng mã, sao lưu nếu cần, nạp gói giải, đặt tên sân */
const join = async ({ host_ip: hostIp, code: joinCode, label, replace }) => {
  if (!hostIp) throw err('Chưa chọn nhóm sân');
  if (readGroup()) throw err('Máy này đang ở trong một nhóm sân. Rời nhóm trước', 409);
  const before = dataCounts();
  if (before.matches && !replace) {
    throw err(`Máy này đang có dữ liệu giải khác (${before.contents} nội dung, ${before.matches} trận). Sao lưu rồi thay bằng giải của nhóm?`, 409, { code: 'HAS_DATA', data: before });
  }
  const me = await selfAddr();
  let r;
  try {
    r = await axios.post(`http://${addrOf(hostIp)}/api/court/group/request-join`, { code: joinCode, label, ip: me }, { timeout: 8000 });
  } catch (e) {
    throw err(e?.response?.data?.message || `Không kết nối được máy chủ nhóm ${hostIp}`, e?.response?.status || 502);
  }
  const info = r.data?.data;
  let p;
  try {
    p = (await axios.get(`http://${addrOf(hostIp)}/api/court/group/package`, { params: { token: info.token }, timeout: 60000, maxContentLength: 200 * 1024 * 1024 })).data?.data;
  } catch (e) {
    throw err(e?.response?.data?.message || 'Không tải được dữ liệu giải từ máy chủ nhóm', e?.response?.status || 502);
  }
  let backup = null;
  if (before.matches) {
    const dir = path.join(uploadsDir(), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    backup = path.join(dir, `truoc-khi-tham-gia-nhom-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`);
    await raw().backup(backup);
  }
  const imported = importPackage(p);
  court.setLabel(label);
  writeGroup({ id: info.group.id, secret: info.group.secret || null, name: info.group.name, role: 'member', host: info.group.host, members: [], created_at: new Date().toISOString() });
  heartbeat().catch(() => {});
  const { secret, ...pub } = info.group;
  return { group: pub, imported, backup, label, matches: imported.competition_match || 0 };
};

/** Máy A: nhận "còn sống" của thành viên */
const memberHeartbeat = ({ group_id: gid, label, ip }) => {
  const g = readGroup();
  if (!g || g.role !== 'host' || g.id !== gid) throw err('Không còn nhóm sân này', 404);
  const m = g.members.find((x) => x.label === label);
  if (!m) throw err('Máy này không còn trong nhóm', 404);
  m.last_seen = new Date().toISOString();
  if (ip) m.ip = ip;
  writeGroup(g);
  return { ok: true };
};

const heartbeat = async () => {
  const g = readGroup();
  if (!g || g.role !== 'member') return;
  await axios.post(`http://${addrOf(g.host.ip)}/api/court/group/heartbeat`, { group_id: g.id, label: court.getLabel(), ip: await selfAddr() }, { timeout: 3000 });
};

const init = (courtModule) => {
  court = courtModule;
  // Tự đồng bộ kết quả (N5)
  require('./sync').init(module.exports, courtModule);
  require('./usb').init(module.exports, courtModule, require('./sync'));
  require('./web').init(module.exports, courtModule, require('./sync'));
  if (!heartbeatTimer) heartbeatTimer = setInterval(() => { heartbeat().catch(() => {}); }, HEARTBEAT_MS);
};

/** Tóm tắt cho chip trên thanh đầu: "Nhóm sân · 1 / 2 máy" */
const chip = () => {
  const g = readGroup();
  if (!g) return null;
  if (g.role === 'member') return { role: 'member', name: g.name, host: g.host.label };
  const now = Date.now();
  const online = g.members.filter((m) => m.label === g.host.label || (m.last_seen && now - Date.parse(m.last_seen) < ONLINE_MS)).length;
  return { role: 'host', name: g.name, online, total: Math.max(court.getCourts().length, g.members.length) };
};

module.exports = { init, create, leave, memberLeft, status, members, announce, requestJoin, pkg, discover, join, memberHeartbeat, chip, readGroup };
