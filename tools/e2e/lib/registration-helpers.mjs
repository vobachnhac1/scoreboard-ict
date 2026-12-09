// Helper cho suite 12-registration: đăng ký giải trực tuyến (backend) – khách hàng/thiết bị, SQLite sao lưu giả lập,
// bộ tạo sơ đồ THẬT của app desktop (app/utils/bracketGenerator.js) để so khớp sơ đồ backend sinh ra.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { DESKTOP_REPO } from './env.mjs';
import { be, activateDevice, createKey } from './be.mjs';

const require = createRequire(import.meta.url);

/** Khách hàng có tài khoản cổng (USER) + 1 máy desktop đã kích hoạt. Trả { pt, dev, deviceId, licenseKey, email } */
export async function setupCustomer(adminToken, tag, { org = `CLB BTA ${tag}` } = {}) {
  const email = `reg-${tag}@test.local`;
  const key = await createKey(adminToken, { maxComputers: 3, maxPhones: 3, durationDays: 60, userFullName: `Chủ ${tag}`, userOrganization: org, userEmail: email });
  const deviceId = `PC-REG-${tag}`;
  const act = await activateDevice(key.licenseKey, deviceId, { info: { hostname: `MAY-${tag}` } });
  if (!act.body?.deviceToken) throw new Error('Kích hoạt máy thất bại: ' + JSON.stringify(act.body).slice(0, 150));
  const link = await be.post('/client/v1/portal-link', undefined, { token: act.body.deviceToken });
  const token = new URL(link.body.url).searchParams.get('token');
  const sso = await be.post('/auth/portal-sso', { token });
  if (!sso.body?.access_token) throw new Error('SSO cổng khách hàng thất bại: ' + JSON.stringify(sso.body).slice(0, 150));
  return { pt: sso.body.access_token, dev: act.body.deviceToken, deviceId, licenseKey: key.licenseKey, email, customerId: act.body.customer?.id };
}

/**
 * Bộ tạo sơ đồ THẬT của app desktop. Bản mới: logic nằm ở server/shared/bracket.js (CommonJS, app/utils/bracketGenerator.js
 * chỉ re-export) – có sẵn mergeSheetMatches của BracketMergeTab. Bản cũ: app/utils/bracketGenerator.js tự chứa (ES module).
 * Trả { generateKnockoutMatches, mergeOne(matches, sheetName, weight), source }.
 */
export async function loadDesktopBracket() {
  const shared = path.join(DESKTOP_REPO, 'server/shared/bracket.js');
  if (fs.existsSync(shared)) {
    const m = require(shared);
    return {
      generateKnockoutMatches: m.generateKnockoutMatches,
      mergeOne: m.mergeSheetMatches ? (matches, sheetName, weight) => m.mergeSheetMatches([{ sheetName, matches, weight }]) : desktopMergeOne,
      source: 'server/shared/bracket.js',
    };
  }
  const src = fs.readFileSync(path.join(DESKTOP_REPO, 'app/utils/bracketGenerator.js'), 'utf8');
  const m = await import('data:text/javascript,' + encodeURIComponent(src));
  return { generateKnockoutMatches: m.generateKnockoutMatches, mergeOne: desktopMergeOne, source: 'app/utils/bracketGenerator.js' };
}

/**
 * Đánh số lại như BracketMergeTab (prepareMerge + reindexComplexMatches) cho MỘT nội dung.
 * Chép nguyên logic từ app/views/.../BracketMergeTab.jsx (file JSX không import trực tiếp được).
 */
export function desktopMergeOne(matches, sheetName, weight) {
  const realMatches = matches.filter((m) => !m.isVirtual);
  const combined = realMatches.map((m) => {
    const red_name = m.red_name && m.red_name.startsWith('win.') ? m.red_name.replace('win.', `win.${sheetName}_`) : m.red_name;
    const blue_name = m.blue_name && m.blue_name.startsWith('win.') ? m.blue_name.replace('win.', `win.${sheetName}_`) : m.blue_name;
    return { ...m, db_id: `temp_${sheetName}_${m.matchNo}`, original_win_id: `win.${sheetName}_${m.matchNo}`, original_red_name: red_name, original_blue_name: blue_name, weight, red_name, blue_name };
  });
  combined.sort((a, b) => {
    if (a.roundWeight !== b.roundWeight) return a.roundWeight - b.roundWeight;
    if (a.weight !== b.weight) return a.weight.localeCompare(b.weight);
    return 0;
  });
  const cloned = JSON.parse(JSON.stringify(combined));
  const mapping = {};
  cloned.forEach((m, index) => { mapping[m.original_win_id] = `win.${index + 1}`; m.matchNo = index + 1; });
  cloned.forEach((m) => {
    m.red_name = m.original_red_name && mapping[m.original_red_name] ? mapping[m.original_red_name] : m.original_red_name;
    m.blue_name = m.original_blue_name && mapping[m.original_blue_name] ? mapping[m.original_blue_name] : m.original_blue_name;
  });
  return cloned;
}

/** Mã hoá sha256 hex */
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Kiểm tra gói: sha256 = sha256(JSON.stringify(gói bỏ sha256)) */
export function packageShaOk(pkg) {
  const { sha256: sha, ...rest } = pkg;
  return sha === sha256(JSON.stringify(rest));
}

let SQLP;
async function sqljs() {
  if (!SQLP) {
    const init = require('sql.js');
    SQLP = init({ locateFile: (f) => require.resolve(`sql.js/dist/${f}`) });
  }
  return SQLP;
}

/**
 * Tạo file SQLite giống bản sao lưu desktop (chỉ các bảng backend đọc) → Buffer đã gzip.
 * spec: { links: [[eventId, divisionId, kind, pkgVer, court, dkId]], linkRows: [[dkId, matchNo, red, blue, entry]],
 *         matches: [[id, dkId, matchNo, red, redTeam, blue, blueTeam, winner, status]], history: [[matchId, red, blue]],
 *         teams: [[dkId, matchNo, teamName, status, scoresObj]] }
 */
export async function makeBackupSqlite(spec = {}, { withOnlineLink = true } = {}) {
  const SQL = await sqljs();
  const db = new SQL.Database();
  db.run(`CREATE TABLE competition_dk (id INTEGER PRIMARY KEY AUTOINCREMENT, sheet_name TEXT, file_name TEXT, data TEXT)`);
  db.run(`CREATE TABLE competition_match (id INTEGER PRIMARY KEY AUTOINCREMENT, competition_dk_id INTEGER NOT NULL, match_no TEXT NOT NULL,
    row_index INTEGER NOT NULL, red_name TEXT, red_team TEXT, blue_name TEXT, blue_team TEXT, team_name TEXT, match_name TEXT,
    match_type TEXT DEFAULT 'DK', winner TEXT, match_status TEXT DEFAULT 'WAI', config_system TEXT, referrers TEXT,
    created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')))`);
  db.run(`CREATE TABLE competition_match_history (id INTEGER PRIMARY KEY AUTOINCREMENT, match_id INTEGER NOT NULL, red_score INTEGER DEFAULT 0,
    blue_score INTEGER DEFAULT 0, round INTEGER DEFAULT 1, status TEXT DEFAULT 'WAI', created_at TEXT DEFAULT (datetime('now')))`);
  db.run(`CREATE TABLE competition_match_team (id INTEGER PRIMARY KEY AUTOINCREMENT, competition_dk_id INTEGER NOT NULL, match_no TEXT NOT NULL,
    row_index INTEGER NOT NULL, match_name TEXT, team_name TEXT, match_type TEXT NOT NULL, match_status TEXT DEFAULT 'WAI', scores TEXT,
    config_system TEXT, referrers TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')))`);
  // Bảng có dữ liệu cá nhân phía máy (backend KHÔNG được đọc) – để chắc không có gì rò ra kết quả
  db.run(`CREATE TABLE competition_match_team_athlete (id INTEGER PRIMARY KEY AUTOINCREMENT, team_id INTEGER, athlete_name TEXT, athlete_unit TEXT)`);
  if (withOnlineLink) {
    db.run(`CREATE TABLE IF NOT EXISTS online_link (id INTEGER PRIMARY KEY AUTOINCREMENT, online_event_id TEXT NOT NULL, online_division_id TEXT NOT NULL UNIQUE,
      kind TEXT, package_version INTEGER, court_no INTEGER, competition_dk_id INTEGER NOT NULL, imported_at TEXT)`);
    db.run(`CREATE TABLE IF NOT EXISTS online_link_rows (id INTEGER PRIMARY KEY AUTOINCREMENT, competition_dk_id INTEGER NOT NULL, match_no INTEGER NOT NULL,
      red_entry_id TEXT, blue_entry_id TEXT, entry_id TEXT, UNIQUE (competition_dk_id, match_no))`);
    for (const l of spec.links || []) db.run(`INSERT INTO online_link (online_event_id, online_division_id, kind, package_version, court_no, competition_dk_id, imported_at) VALUES (?,?,?,?,?,?,datetime('now'))`, l);
    for (const r of spec.linkRows || []) db.run(`INSERT INTO online_link_rows (competition_dk_id, match_no, red_entry_id, blue_entry_id, entry_id) VALUES (?,?,?,?,?)`, r);
  }
  for (const m of spec.matches || []) {
    db.run(`INSERT INTO competition_match (id, competition_dk_id, match_no, row_index, red_name, red_team, blue_name, blue_team, winner, match_status) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [m[0], m[1], String(m[2]), m[2], m[3], m[4], m[5], m[6], m[7], m[8]]);
  }
  for (const h of spec.history || []) db.run(`INSERT INTO competition_match_history (match_id, red_score, blue_score) VALUES (?,?,?)`, h);
  for (const t of spec.teams || []) {
    db.run(`INSERT INTO competition_match_team (competition_dk_id, match_no, row_index, team_name, match_type, match_status, scores) VALUES (?,?,?,?,?,?,?)`,
      [t[0], String(t[1]), t[1], t[2], 'SOL', t[3], JSON.stringify(t[4])]);
  }
  db.run(`INSERT INTO competition_match_team_athlete (team_id, athlete_name, athlete_unit) VALUES (1, 'BÍ MẬT 0912345678', 'X')`);
  const bytes = Buffer.from(db.export());
  db.close();
  return zlib.gzipSync(bytes);
}

/** Đường sao lưu thật của app: xin URL → PUT MinIO; complete gọi riêng (để điều khiển thứ tự) */
export async function startBackup(devToken, buf, { kind = 'TOURNAMENT_END' } = {}) {
  const sha = sha256(buf);
  const c = await be.post('/client/v1/backups', { sizeBytes: buf.length, sha256: sha, kind, meta: { label: 'e2e registration' } }, { token: devToken });
  if (c.status !== 201) throw new Error('Xin URL sao lưu lỗi: ' + JSON.stringify(c.body).slice(0, 150));
  const put = await fetch(c.body.uploadUrl, { method: 'PUT', headers: c.body.uploadHeaders, body: buf });
  if (put.status !== 200) throw new Error('PUT MinIO lỗi ' + put.status);
  return c.body.id;
}

export const completeBackup = (devToken, id) => be.post(`/client/v1/backups/${id}/complete`, undefined, { token: devToken });

/** Chờ backend xử lý nền xong bản sao lưu (GET /portal/backups/:id/import) */
export async function waitImport(userToken, backupId, timeout = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const r = await be.get(`/portal/backups/${backupId}/import`, { token: userToken });
    if (r.status === 200) return r.body;
    await new Promise((res) => setTimeout(res, 300));
  }
  throw new Error(`Hết thời gian chờ nhập kết quả từ bản sao lưu ${backupId}`);
}

/** Lỗi đăng ký: 400 + code */
export function expectCode(c, r, code, label = code) {
  c.eq(r.status, 400, `${label}: HTTP (${JSON.stringify(r.body).slice(0, 160)})`);
  c.eq(r.body?.code, code, `${label}: code`);
}
