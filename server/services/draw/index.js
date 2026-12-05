/**
 * Bốc thăm trong app (Figma "Quy trình – Bốc thăm & Sơ đồ nhánh đấu", D1–D6).
 *
 * Bảng draw_content: mỗi dòng là một nội dung cần bốc thăm (một hạng cân Đối kháng hoặc một nội dung
 * Quyền / Võ nhạc) cùng danh sách đăng ký, lần bốc hiện tại và lịch sử bốc lại.
 *   status: 'new' (chưa bốc) → 'drawn' (đã bốc, xem lại / bốc lại được) → 'created' (đã tạo trận/lượt, khoá).
 * Tạo trận ghi competition_dk + competition_match / competition_match_team GIỐNG HỆT màn "Tạo sơ đồ tự động"
 * (Đối kháng) và nhập Excel (Quyền / Võ nhạc), nên các màn danh sách trận, bảng điểm, đồng bộ dùng được ngay.
 * Bốc lại sau khi đã tạo trận: chỉ khi chưa trận/lượt nào có kết quả; xoá nội dung đã tạo và ghi lý do.
 */
const dkService = require('../common/db_competition_dk');
const matchService = require('../common/db_competition_match');
const teamService = require('../common/db_competition_match_team');
const bracket = require('../../shared/bracket');
const sheets = require('../../shared/import-sheets');
const draw = require('../../shared/draw');

const raw = () => matchService.db.getRawDB();
const TEAM_CODES = ['DOL', 'SOL', 'TUV', 'DAL', 'VON'];
const TEAM_HEADER = {
  DOL: ['DOL', 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi'],
  SOL: ['SOL', 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi'],
  TUV: ['TUV', 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi'],
  DAL: ['DAL', 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi'],
  VON: ['VON', 'Mã', 'Đơn vị', 'Họ tên', 'Nội dung thi', 'Số lượng'],
};
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());

const fail = (status, message, code, data) => {
  const e = new Error(message);
  e.status = status;
  e.code = code || null;
  if (data !== undefined) e.data = data;
  return e;
};

let schemaReady = false;
const ensureSchema = () => {
  if (schemaReady) return;
  raw().exec(`
    CREATE TABLE IF NOT EXISTS draw_content (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,            -- 'DK' | 'TEAM'
      code TEXT NOT NULL,            -- 'HC' | DOL | SOL | TUV | DAL | VON
      name TEXT NOT NULL,
      weight TEXT,
      file_name TEXT,
      source_sheet TEXT,
      entries TEXT NOT NULL,         -- JSON danh sách đăng ký
      settings TEXT,                 -- JSON tuỳ chọn lần bốc gần nhất (hạt giống, cách bốc…)
      draw TEXT,                     -- JSON lần bốc hiện tại
      history TEXT,                  -- JSON các lần bốc trước / huỷ trận (kèm lý do)
      status TEXT NOT NULL DEFAULT 'new',
      competition_dk_id INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);
  schemaReady = true;
};

const parse = (v, d) => {
  if (v === null || v === undefined || v === '') return d;
  try {
    return JSON.parse(v);
  } catch (e) {
    return d;
  }
};

const rowOf = (r) =>
  r && {
    id: r.id,
    kind: r.kind,
    code: r.code,
    name: r.name,
    weight: r.weight,
    file_name: r.file_name,
    source_sheet: r.source_sheet,
    entries: parse(r.entries, []),
    settings: parse(r.settings, {}),
    draw: parse(r.draw, null),
    history: parse(r.history, []),
    status: r.status,
    competition_dk_id: r.competition_dk_id,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };

/** Nội dung đã tạo nhưng bị xoá ở màn Giải & nội dung → về lại 'drawn' */
const reconcile = (c) => {
  if (c.status === 'created' && c.competition_dk_id) {
    const ok = raw().prepare('SELECT id FROM competition_dk WHERE id = ?').get(c.competition_dk_id);
    if (!ok) {
      raw()
        .prepare("UPDATE draw_content SET status = ?, competition_dk_id = NULL, updated_at = datetime('now') WHERE id = ?")
        .run(c.draw ? 'drawn' : 'new', c.id);
      c.status = c.draw ? 'drawn' : 'new';
      c.competition_dk_id = null;
    }
  }
  return c;
};

const getRow = (id) => {
  ensureSchema();
  const r = raw().prepare('SELECT * FROM draw_content WHERE id = ?').get(Number(id));
  if (!r) throw fail(404, 'Không tìm thấy nội dung bốc thăm', 'NOT_FOUND');
  return reconcile(rowOf(r));
};

/** Tiến độ của nội dung đã tạo: số trận/lượt, số đã có kết quả */
const progressOf = (c) => {
  if (!c.competition_dk_id) return null;
  if (c.kind === 'DK') {
    const r = raw()
      .prepare(
        "SELECT COUNT(*) n, SUM(CASE WHEN match_status IS NOT NULL AND match_status <> 'WAI' THEN 1 ELSE 0 END) started FROM competition_match WHERE competition_dk_id = ?"
      )
      .get(c.competition_dk_id);
    return { total: r.n || 0, started: r.started || 0 };
  }
  const r = raw()
    .prepare(
      "SELECT COUNT(*) n, SUM(CASE WHEN match_status IS NOT NULL AND match_status <> 'WAI' THEN 1 ELSE 0 END) started FROM competition_match_team WHERE competition_dk_id = ?"
    )
    .get(c.competition_dk_id);
  return { total: r.n || 0, started: r.started || 0 };
};

const summary = (c) => ({
  id: c.id,
  kind: c.kind,
  code: c.code,
  name: c.name,
  weight: c.weight,
  file_name: c.file_name,
  entry_count: c.entries.length,
  status: c.status,
  drawn_at: c.draw?.at || null,
  draw_code: c.draw?.code || null,
  competition_dk_id: c.competition_dk_id,
  progress: progressOf(c),
  matches: c.kind === 'DK' ? draw.bracketScale(c.entries.length).matches : c.entries.length,
});

function list() {
  ensureSchema();
  const rows = raw().prepare('SELECT * FROM draw_content ORDER BY kind, id').all().map(rowOf).map(reconcile);
  const contents = rows.map(summary);
  const single = (c) => c.kind === 'DK' && c.entry_count <= 1;
  return {
    contents,
    stats: {
      total: contents.length,
      created: contents.filter((c) => c.status === 'created').length,
      drawn: contents.filter((c) => c.status === 'drawn').length,
      pending: contents.filter((c) => c.status === 'new' && !single(c)).length,
      matches: contents.filter((c) => c.status === 'created').reduce((s, c) => s + (c.progress?.total || 0), 0),
    },
  };
}

function get(id) {
  const c = getRow(id);
  return { ...c, progress: progressOf(c) };
}

/* ------------------------------------------------------------------ */
/* Nhập danh sách đăng ký từ Excel                                       */
/* ------------------------------------------------------------------ */

const hcName = (sheetName) => str(sheetName).replace(/^HC[\s_\-–]*/i, '').trim() || str(sheetName);

/** Sheet HC → danh sách VĐV đăng ký (giữ cột THỨ TỰ ƯU TIÊN để bốc "Nhập từ Excel" ra đúng như cũ) */
function entriesFromHC(rows) {
  return (rows || [])
    .slice(1)
    .filter((r) => Array.isArray(r) && str(r[3]))
    .map((r) => ({
      stt: r[0] ?? null,
      name: str(r[3]),
      unit: str(r[4]),
      weight: str(r[1]),
      group: str(r[2]),
      birth: str(r[5]),
      priority: r[6] !== null && r[6] !== undefined && str(r[6]) !== '' && !isNaN(r[6]) ? Number(r[6]) : null,
    }));
}

/** Sheet Quyền / Võ nhạc → các nội dung (theo cột "Nội dung thi"), mỗi nội dung là danh sách đội/VĐV */
function teamContentsFromSheet(code, sheetName, rows) {
  const teams = sheets.teamsFromRows(code, rows, null, { groupByOrder: true });
  const groups = new Map();
  for (const t of teams) {
    const key = str(t.match_name) || hcName(sheetName.replace(new RegExp(`^${code}[\\s_\\-–]*`, 'i'), '')) || sheetName;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({
      name: (t.athletes || []).map((a) => str(a.name)).filter(Boolean).join(', ') || str(t.team_name),
      unit: str(t.team_name) || str(t.athletes?.[0]?.unit),
      team_name: str(t.team_name),
      match_type: str(t.match_type) || code,
      athletes: (t.athletes || []).map((a) => ({ name: str(a.name), unit: str(a.unit) })),
    });
  }
  return [...groups.entries()].map(([name, entries]) => ({ name, entries }));
}

/**
 * Nhập danh sách đăng ký. Sheet HC → Đối kháng; sheet DOL/SOL/TUV/DAL/VON → Quyền / Võ nhạc.
 * Nội dung trùng tên (cùng loại) chưa tạo trận → thay danh sách và xoá lần bốc cũ; đã tạo trận → bỏ qua.
 * @param {{ file_name?: string, sheets: Array<{ name: string, rows: Array<Array> }> }} body
 */
function importSheets(body = {}) {
  ensureSchema();
  const input = Array.isArray(body.sheets) ? body.sheets : [];
  if (!input.length) throw fail(400, 'Tệp không có sheet nào', 'EMPTY');
  const fileName = str(body.file_name) || null;
  const items = [];
  const skipped = [];
  for (const s of input) {
    const sheetName = str(s.name);
    const rows = Array.isArray(s.rows) ? s.rows : [];
    const a1 = str(rows?.[0]?.[0]).toUpperCase();
    if (/^HC/i.test(sheetName)) {
      const entries = entriesFromHC(rows);
      if (!entries.length) {
        skipped.push({ sheet: sheetName, reason: 'empty' });
        continue;
      }
      items.push({ kind: 'DK', code: 'HC', name: hcName(sheetName), weight: entries[0].weight || '', sheet: sheetName, entries });
    } else if (TEAM_CODES.includes(a1)) {
      let groups;
      try {
        groups = teamContentsFromSheet(a1, sheetName, rows);
      } catch (e) {
        skipped.push({ sheet: sheetName, reason: 'invalid' });
        continue;
      }
      for (const g of groups) {
        if (!g.entries.length) continue;
        items.push({ kind: 'TEAM', code: a1, name: g.name, weight: '', sheet: sheetName, entries: g.entries });
      }
    } else if (a1 === 'DK') {
      skipped.push({ sheet: sheetName, reason: 'already_drawn' });
    } else {
      skipped.push({ sheet: sheetName, reason: 'unsupported' });
    }
  }
  const db = raw();
  const find = db.prepare('SELECT * FROM draw_content WHERE kind = ? AND code = ? AND name = ?');
  const ins = db.prepare(
    'INSERT INTO draw_content (kind, code, name, weight, file_name, source_sheet, entries, settings, draw, history, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)'
  );
  const upd = db.prepare(
    "UPDATE draw_content SET weight = ?, file_name = ?, source_sheet = ?, entries = ?, settings = ?, draw = NULL, history = ?, status = 'new', updated_at = datetime('now') WHERE id = ?"
  );
  let added = 0;
  let replaced = 0;
  db.transaction(() => {
    for (const it of items) {
      const ex = find.get(it.kind, it.code, it.name);
      if (ex) {
        const c = reconcile(rowOf(ex));
        if (c.status === 'created') {
          skipped.push({ sheet: it.sheet, name: it.name, reason: 'locked' });
          continue;
        }
        const hist = c.draw ? [...c.history, { ...c.draw, action: 'reimport', replaced_at: new Date().toISOString() }] : c.history;
        upd.run(it.weight, fileName, it.sheet, JSON.stringify(it.entries), JSON.stringify({}), JSON.stringify(hist), c.id);
        replaced++;
      } else {
        ins.run(it.kind, it.code, it.name, it.weight, fileName, it.sheet, JSON.stringify(it.entries), JSON.stringify({}), JSON.stringify([]), 'new');
        added++;
      }
    }
  })();
  return { added, replaced, skipped, ...list() };
}

/* ------------------------------------------------------------------ */
/* Bốc thăm                                                             */
/* ------------------------------------------------------------------ */

/**
 * @param body { method, seeds, lots, byePosition, separateUnits, by, reason, code? }
 * Bốc lại (đã có lần bốc) phải có lý do; đã tạo trận thì phải huỷ trận trước.
 */
function doDraw(id, body = {}) {
  const c = getRow(id);
  if (c.status === 'created') throw fail(409, 'Nội dung đã tạo trận – huỷ các trận chưa đấu trước khi bốc lại', 'LOCKED');
  const reason = str(body.reason);
  if (c.draw && !reason) throw fail(400, 'Bốc lại phải ghi lý do', 'REASON_REQUIRED');
  const method = ['random', 'manual', 'excel'].includes(body.method) ? body.method : 'random';
  const by = str(body.by).slice(0, 120);
  const witnessUnits = Number.isInteger(Number(body.witnessUnits)) && Number(body.witnessUnits) > 0 ? Number(body.witnessUnits) : null;
  const separateUnits = body.separateUnits !== false;
  const seedHalves = body.seedHalves !== false;
  const seedBye = body.seedBye !== false;
  const meta = c.settings.meta;
  const code = method === 'random' ? (draw.isDrawCode(body.code) ? draw.normCode(body.code) : draw.newDrawCode()) : draw.newDrawCode();
  const at = new Date().toISOString();
  let result;
  let settings;
  try {
    if (c.kind === 'DK') {
      const byePosition = body.byePosition === 'top' ? 'top' : 'bottom';
      settings = { method, seeds: body.seeds || {}, byePosition, separateUnits, seedHalves, seedBye, by, witnessUnits, meta };
      const r = draw.drawKnockout(c.entries, { method, seeds: body.seeds, lots: body.lots, byePosition, separateUnits, seedHalves, seedBye, code });
      result = { ...r, byePosition };
    } else {
      settings = { method, separateUnits, by, witnessUnits, meta };
      result = draw.drawOrder(c.entries, { method, lots: body.lots, separateUnits, code });
    }
  } catch (e) {
    if (e.code === 'LOT_DUPLICATE' || e.code === 'LOT_MISSING') throw fail(400, e.message, e.code, { index: e.index });
    throw e;
  }
  const rec = { code, at, by, witnessUnits, method, separateUnits, ...result };
  const history = c.draw ? [...c.history, { ...c.draw, action: 'redraw', reason, replaced_at: at }] : c.history;
  raw()
    .prepare("UPDATE draw_content SET draw = ?, settings = ?, history = ?, status = 'drawn', updated_at = datetime('now') WHERE id = ?")
    .run(JSON.stringify(rec), JSON.stringify(settings), JSON.stringify(history), c.id);
  return get(c.id);
}

/** Lưu tuỳ chọn đang soạn (hạt giống, cách bốc…) khi chưa bốc */
function saveSettings(id, body = {}) {
  const c = getRow(id);
  if (c.status !== 'new') return get(c.id);
  const settings = { ...c.settings, ...body, meta: c.settings.meta };
  raw().prepare("UPDATE draw_content SET settings = ?, updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(settings), c.id);
  return get(c.id);
}

const META_TEXT = ['place', 'seedNote', 'secretary', 'referee', 'supervisor'];

/**
 * Thông tin biên bản (Figma D7) và cân thực tế – sửa được ở mọi trạng thái, không đổi kết quả bốc.
 * body: { place, seedNote, secretary, referee, supervisor, weighed: { [chỉ số VĐV]: kg | null } }
 */
function saveMeta(id, body = {}) {
  const c = getRow(id);
  const meta = { ...(c.settings.meta || {}) };
  for (const k of META_TEXT) if (body[k] !== undefined) meta[k] = str(body[k]).slice(0, k === 'seedNote' ? 500 : 120);
  if (body.weighed && typeof body.weighed === 'object') {
    const w = { ...(meta.weighed || {}) };
    for (const [k, v] of Object.entries(body.weighed)) {
      const i = Number(k);
      if (!Number.isInteger(i) || i < 0 || i >= c.entries.length) continue;
      const kg = Number(String(v ?? '').replace(',', '.'));
      if (v === null || v === '' || !Number.isFinite(kg) || kg <= 0 || kg >= 300) delete w[i];
      else w[i] = Math.round(kg * 10) / 10;
    }
    meta.weighed = w;
  }
  raw()
    .prepare("UPDATE draw_content SET settings = ?, updated_at = datetime('now') WHERE id = ?")
    .run(JSON.stringify({ ...c.settings, meta }), c.id);
  return get(c.id);
}

/* ------------------------------------------------------------------ */
/* Tạo trận / lượt và khoá                                              */
/* ------------------------------------------------------------------ */

/** Dòng Excel của nội dung Quyền / Võ nhạc theo thứ tự đã bốc (đúng định dạng sheet để nhập lại được) */
function teamSheetRows(c) {
  const code = c.code;
  const rows = [TEAM_HEADER[code].slice()];
  c.draw.order.forEach((idx, turn) => {
    const e = c.entries[idx];
    const ath = e.athletes && e.athletes.length ? e.athletes : [{ name: e.name, unit: e.unit }];
    const no = turn + 1;
    if (code === 'VON') {
      ath.forEach((a, k) =>
        rows.push(k === 0 ? [no, e.match_type || 'VON', e.team_name || e.unit, a.name, c.name, ath.length] : [null, null, null, a.name])
      );
    } else {
      ath.forEach((a, k) =>
        rows.push(k === 0 ? [no, e.match_type || code, a.name, a.unit || e.unit, c.name] : [null, null, a.name, a.unit || e.unit])
      );
    }
  });
  return rows;
}

const dkSheetName = (c) => `HC_AUTO_${c.name}`;
const teamSheetName = (c) => `${c.code}-${c.name}`;

function create(id) {
  const c = getRow(id);
  if (c.status === 'created') throw fail(409, 'Nội dung đã tạo trận', 'LOCKED');
  if (!c.draw) throw fail(400, 'Chưa bốc thăm', 'NOT_DRAWN');
  const db = raw();
  const fileName = c.file_name || 'Bốc thăm trong app';
  let dkId;
  let count = 0;
  db.transaction(() => {
    if (c.kind === 'DK') {
      if (c.entries.length < 2) throw fail(400, 'Cần ít nhất 2 VĐV để tạo trận', 'TOO_FEW');
      const athletes = draw.knockoutAthletes(c.entries, c.draw);
      const generated = bracket.generateKnockoutMatches(athletes, c.draw.byePosition || 'bottom');
      const merged = bracket.mergeSheetMatches([{ sheetName: dkSheetName(c), matches: generated, weight: c.weight || bracket.sheetWeight(dkSheetName(c), athletes) }]);
      const table = bracket.bracketTableData(merged);
      const dk = dkService.insertCompetitionDKSync(db, { sheet_name: dkSheetName(c), file_name: fileName, data: table });
      dkId = dk.id;
      const recs = bracket.bracketMatchRows(merged, dkId);
      if (recs.length) matchService.bulkInsertMatchesSync(db, recs);
      count = recs.length;
    } else {
      const data = teamSheetRows(c);
      const dk = dkService.insertCompetitionDKSync(db, { sheet_name: teamSheetName(c), file_name: fileName, data });
      dkId = dk.id;
      const teams = sheets.teamsFromRows(c.code, data, dkId, { groupByOrder: true });
      for (const t of teams) teamService.insertTeamSync(db, { ...t, competition_dk_id: dkId });
      count = teams.length;
    }
    const rec = { ...c.draw, created_at: new Date().toISOString(), created_count: count };
    db.prepare("UPDATE draw_content SET status = 'created', competition_dk_id = ?, draw = ?, updated_at = datetime('now') WHERE id = ?").run(
      dkId,
      JSON.stringify(rec),
      c.id
    );
  })();
  return get(c.id);
}

/**
 * Huỷ các trận / lượt đã tạo (để bốc lại). Chỉ khi chưa có trận/lượt nào bắt đầu.
 */
function cancel(id, body = {}) {
  const c = getRow(id);
  if (c.status !== 'created' || !c.competition_dk_id) throw fail(409, 'Nội dung chưa tạo trận', 'NOT_CREATED');
  const reason = str(body.reason);
  if (!reason) throw fail(400, 'Huỷ trận phải ghi lý do', 'REASON_REQUIRED');
  const p = progressOf(c);
  if (p && p.started > 0) throw fail(409, `Đã có ${p.started} trận/lượt bắt đầu hoặc có kết quả – không huỷ được`, 'STARTED', { started: p.started });
  const db = raw();
  const dkId = c.competition_dk_id;
  db.transaction(() => {
    if (c.kind === 'DK') {
      db.prepare('DELETE FROM competition_match_history WHERE match_id IN (SELECT id FROM competition_match WHERE competition_dk_id = ?)').run(dkId);
      db.prepare('DELETE FROM competition_match WHERE competition_dk_id = ?').run(dkId);
    } else {
      const ids = db.prepare('SELECT id FROM competition_match_team WHERE competition_dk_id = ?').all(dkId).map((r) => r.id);
      const delA = db.prepare('DELETE FROM competition_match_team_athlete WHERE team_id = ?');
      const delH = db.prepare('DELETE FROM competition_match_team_history WHERE team_id = ?');
      for (const tid of ids) {
        delA.run(tid);
        delH.run(tid);
      }
      db.prepare('DELETE FROM competition_match_team WHERE competition_dk_id = ?').run(dkId);
    }
    db.prepare('DELETE FROM competition_dk WHERE id = ?').run(dkId);
    const history = [...c.history, { ...c.draw, action: 'cancel', reason, replaced_at: new Date().toISOString() }];
    const rec = { ...c.draw };
    delete rec.created_at;
    delete rec.created_count;
    db.prepare("UPDATE draw_content SET status = 'drawn', competition_dk_id = NULL, draw = ?, history = ?, updated_at = datetime('now') WHERE id = ?").run(
      JSON.stringify(rec),
      JSON.stringify(history),
      c.id
    );
  })();
  return get(c.id);
}

function remove(id) {
  const c = getRow(id);
  if (c.status === 'created') throw fail(409, 'Nội dung đã tạo trận – huỷ trận trước khi xoá', 'LOCKED');
  raw().prepare('DELETE FROM draw_content WHERE id = ?').run(c.id);
  return { id: c.id };
}

/** Nội dung bốc thăm đã tạo ra competition_dk này (để màn danh sách trận mở đúng sơ đồ) */
function byDk(dkId) {
  ensureSchema();
  const r = raw().prepare("SELECT id FROM draw_content WHERE competition_dk_id = ? AND status = 'created'").get(Number(dkId));
  return r ? { id: r.id } : null;
}

module.exports = { ensureSchema, list, get, byDk, importSheets, doDraw, saveSettings, saveMeta, create, cancel, remove, teamSheetRows };
