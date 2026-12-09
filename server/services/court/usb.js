const crypto = require('crypto');
const matchDb = require('../common/db_competition_match');

/**
 * Gói kết quả qua USB khi các máy không nối được với nhau (Figma N11 · N12).
 *
 * - Xuất (N11): chỉ các thay đổi CHƯA gửi được cho máy khác (hàng đợi đồng bộ) – kết quả trận, bản sửa,
 *   trận chuyển máy, dòng sơ đồ đã ghép người thắng. Không phải cả file dữ liệu. Xuất nhiều lần được;
 *   hàng đợi giữ nguyên, nối LAN lại vẫn tự gửi (máy nhận bỏ qua phần đã có).
 *   Tuỳ chọn "mọi kết quả trên máy này" khi hai máy chưa từng đồng bộ.
 * - Gói ký HMAC bằng khoá nhóm sân: máy ngoài nhóm không nạp được, gói bị sửa tay bị từ chối.
 * - Nạp (N12): xem trước bao nhiêu kết quả mới / đã có (bỏ qua) / lệch cần đối chiếu (N8), rồi áp dụng
 *   đúng quy tắc gộp của đồng bộ LAN. Không bao giờ xoá kết quả đang có.
 */
const FORMAT = 'digisports.court-results/1';
const raw = () => matchDb.db.getRawDB();

let group = null;
let court = null;
let sync = null;

const err = (message, status = 400, extra = {}) => Object.assign(new Error(message), { status, ...extra });

const keyOf = (g) => g.secret || g.id;
const canonical = (p) => JSON.stringify({ format: p.format, group_id: p.group_id, from_label: p.from_label, created_at: p.created_at, items: p.items });
const sign = (g, p) => crypto.createHmac('sha256', keyOf(g)).update(canonical(p)).digest('hex');

const needGroup = () => {
  const g = group.readGroup();
  if (!g) throw err('Máy này chưa ở trong nhóm sân', 409);
  return g;
};

const pad = (n) => String(n).padStart(2, '0');
const fileStamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
const asciiLabel = (s) => String(s || 'May').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9]/g, '');

/** Danh sách (kind, ref) sẽ đưa vào gói */
const refsFor = (all) => {
  const db = raw();
  if (!all) return db.prepare('SELECT DISTINCT kind, ref FROM court_sync_outbox ORDER BY kind DESC, ref').all();
  const out = db.prepare("SELECT DISTINCT competition_dk_id AS dk, CAST(match_no AS INTEGER) AS no FROM competition_match WHERE (match_status IS NOT NULL AND match_status <> 'WAI') OR winner IS NOT NULL OR transfer_state IS NOT NULL")
    .all().map((r) => ({ kind: 'match', ref: `${r.dk}:${r.no}` }));
  for (const d of db.prepare('SELECT id, data FROM competition_dk').all()) {
    let rows = [];
    try { rows = JSON.parse(d.data) || []; } catch { rows = []; }
    for (let i = 0; i + 1 < rows.length; i++) out.push({ kind: 'dk', ref: `${d.id}:${i}` });
  }
  return out;
};

const countItems = (items) => {
  const c = { results: 0, edited: 0, transfers: 0, rows: 0 };
  for (const it of items) {
    if (it.kind === 'dk') { c.rows += 1; continue; }
    const f = it.fields || {};
    if (Number(f.edit_rev || 0) > 0 || f.result_source === 'MANUAL') c.edited += 1;
    else if (sync.isDone(f)) c.results += 1;
    if (f.transfer_state) c.transfers += 1;
  }
  return c;
};

/** N11 – thông tin trước khi xuất */
const exportInfo = ({ all } = {}) => {
  const g = needGroup();
  const states = Object.fromEntries(raw().prepare('SELECT peer, last_ok_at FROM court_sync_state').all().map((s) => [s.peer, s.last_ok_at]));
  const pk = build(g, !!all);
  return {
    self: court.getLabel(),
    group_name: g.name,
    peers: sync.peers().map((p) => ({ label: p.label, last_ok_at: states[p.label] ? `${states[p.label].replace(' ', 'T')}Z` : null })),
    counts: countItems(pk.items),
    total: pk.items.length,
    bytes: Buffer.byteLength(JSON.stringify(pk)),
    filename: pk.filename,
  };
};

const build = (g, all) => {
  const items = refsFor(all)
    .map((r) => (r.kind === 'match' ? sync.snapshotMatch(r.ref) : sync.snapshotDk(r.ref)))
    .filter(Boolean);
  const now = new Date();
  const p = { format: FORMAT, group_id: g.id, group_name: g.name, from_label: court.getLabel(), created_at: now.toISOString(), all: !!all, items };
  p.sig = sign(g, p);
  p.filename = `${asciiLabel(court.getLabel())}_${fileStamp(now)}.dsgoi`;
  return p;
};

/** N11 – tạo gói (máy gọi lưu ra USB) */
const exportPackage = ({ all } = {}) => {
  const g = needGroup();
  const p = build(g, !!all);
  if (!p.items.length) throw err('Không có thay đổi nào chờ gửi. Chọn "Gồm mọi kết quả trên máy này" nếu máy kia chưa từng nhận dữ liệu', 400, { code: 'EMPTY' });
  const { filename, ...pkg } = p;
  return { filename, package: pkg, counts: countItems(p.items) };
};

/** Kiểm tra gói: đúng định dạng, cùng nhóm, chữ ký khớp */
const verify = (pkg) => {
  const g = needGroup();
  if (!pkg || typeof pkg !== 'object' || pkg.format !== FORMAT || !Array.isArray(pkg.items)) throw err('Không phải gói kết quả DigiSports (.dsgoi)', 400, { code: 'BAD_FORMAT' });
  if (pkg.group_id !== g.id) throw err(`Gói của nhóm sân khác${pkg.group_name ? ` (${pkg.group_name})` : ''}. Chỉ nạp được gói trong cùng nhóm sân`, 409, { code: 'OTHER_GROUP' });
  const expect = sign(g, pkg);
  const got = String(pkg.sig || '');
  if (got.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expect))) throw err('Chữ ký gói không khớp – gói bị sửa hoặc hỏng. Xuất lại gói ở máy gửi', 400, { code: 'BAD_SIG' });
  if (pkg.from_label === court.getLabel()) throw err('Đây là gói do chính máy này xuất', 400, { code: 'OWN_PACKAGE' });
  return g;
};

const sheetRowName = (dk, no) => {
  const d = raw().prepare('SELECT data, sheet_name FROM competition_dk WHERE id = ?').get(dk);
  return d?.sheet_name || '';
};

/** N12 – xem trước, không ghi gì */
const preview = ({ package: pkg }) => {
  verify(pkg);
  const out = { from_label: pkg.from_label, created_at: pkg.created_at, all: !!pkg.all, new: 0, have: 0, conflicts: [], rows: 0 };
  for (const it of pkg.items) {
    if (it.kind === 'dk') { out.rows += 1; continue; }
    if (it.kind !== 'match') continue;
    const d = sync.decideMatch(it);
    if (d.action === 'apply') out.new += 1;
    else if (d.action === 'conflict') {
      out.conflicts.push({
        competition_dk_id: it.competition_dk_id,
        match_no: it.match_no,
        sheet_name: sheetRowName(it.competition_dk_id),
        reason: d.reason,
        local_winner: d.local?.winner || null,
        local_source: d.local?.result_source || null,
        incoming_winner: it.fields?.winner || null,
      });
    } else out.have += 1;
  }
  return out;
};

/** N12 – áp dụng (cùng quy tắc gộp với LAN) */
const importPackage = ({ package: pkg }) => {
  const g = verify(pkg);
  const r = sync.push({ group_id: g.id, from: { label: pkg.from_label }, items: pkg.items });
  return { ...r, from_label: pkg.from_label };
};

const init = (groupModule, courtModule, syncModule) => {
  group = groupModule;
  court = courtModule;
  sync = syncModule;
};

module.exports = { init, exportInfo, exportPackage, preview, importPackage, FORMAT };
