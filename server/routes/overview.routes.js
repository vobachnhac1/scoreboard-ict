const express = require('express');
const matchDb = require('../services/common/db_competition_match');

/**
 * /api/overview – số liệu cho màn Tổng quan (Figma M1):
 * trận đang thi (để vào lại), số nội dung / trận / nội dung đã xong, điện thoại giám định,
 * trạng thái 5 bước tổ chức giải, số trận chờ theo môn.
 */
const router = express.Router();
const raw = () => matchDb.db.getRawDB();

const kindOf = (sheet) => (/^([A-Z]{2,3})\s*[-_]/i.exec(String(sheet || ''))?.[1] || 'DK').toUpperCase();
/** DK/HC → Đối kháng, VON → Võ nhạc, còn lại (DOL, SOL, DAL, TUV…) → Quyền */
const disciplineOf = (sheet) => {
  const k = kindOf(sheet);
  if (k === 'DK' || k === 'HC') return 'dk';
  if (k === 'VON') return 'vonhac';
  return 'quyen';
};
const displayName = (sheet) => String(sheet || '').replace(/^[A-Za-z]{2,3}\s*[-_]\s*/, '').trim() || String(sheet || '');
const parse = (s, def) => { try { return JSON.parse(s) ?? def; } catch { return def; } };

const readConfig = () => {
  const out = {};
  for (const r of raw().prepare("SELECT child_key, value FROM config_values WHERE key = 'system' ORDER BY id").all()) out[r.child_key] = r.value;
  return out;
};

const safe = (fn, def = null) => { try { return fn(); } catch { return def; } };

const phones = () => {
  const list = safe(() => require('../services/cloud/phones').getConnectedPhones(), null) || [];
  const max = safe(() => require('../services/cloud/session.store').get('maxPhones', null), null);
  return { connected: list.length, max: max == null ? null : Number(max) };
};

const courtLabel = () => safe(() => require('../services/court').getLabel(), null);

/** Trận/lượt đang thi gần nhất – kèm đủ dữ liệu để mở lại bảng điểm Đối kháng */
const resumeMatch = (config) => {
  const db = raw();
  const m = db.prepare(`SELECT m.*, d.sheet_name, d.data AS dk_data, d.referrers AS dk_referrers FROM competition_match m
    JOIN competition_dk d ON d.id = m.competition_dk_id WHERE m.match_status = 'IN' ORDER BY m.updated_at DESC, m.id DESC LIMIT 1`).get();
  const tm = db.prepare(`SELECT t.*, d.sheet_name, d.referrers AS dk_referrers FROM competition_match_team t
    JOIN competition_dk d ON d.id = t.competition_dk_id WHERE t.match_status = 'IN' ORDER BY t.updated_at DESC, t.id DESC LIMIT 1`).get();
  const pickTeam = tm && (!m || String(tm.updated_at) > String(m.updated_at));
  if (!m && !tm) return null;
  if (pickTeam) {
    return {
      discipline: tm.match_type === 'VON' ? 'vonhac' : 'quyen',
      competition_dk_id: tm.competition_dk_id,
      match_no: tm.match_no,
      content: displayName(tm.sheet_name),
      round: tm.match_name || null,
      red: null,
      blue: null,
      team_name: tm.team_name || null,
      match_data: null,
    };
  }
  const rows = parse(m.dk_data, []);
  const row = rows[Number(m.row_index) + 1] || [];
  const red = { name: row[3] ?? m.red_name ?? '', unit: row[4] ?? m.red_team ?? '', country: row[5] ?? '' };
  const blue = { name: row[6] ?? m.blue_name ?? '', unit: row[7] ?? m.blue_team ?? '', country: row[8] ?? '' };
  return {
    discipline: 'dk',
    competition_dk_id: m.competition_dk_id,
    match_no: m.match_no,
    content: displayName(m.sheet_name),
    round: m.match_name || row[9] || null,
    weight: row[1] || null,
    red,
    blue,
    match_data: {
      match_id: m.id, match_no: m.match_no, match_weight: row[1], match_type: row[2], match_level: row[9],
      red, blue, match_status: 'IN',
      ten_giai_dau: config.ten_giai_dau, ten_mon_thi: config.bo_mon,
      config_system: parse(m.config_system, null) || config,
      competition_dk_id: m.competition_dk_id,
      referrers: parse(m.referrers, null) || parse(m.dk_referrers, []),
    },
  };
};

const overview = () => {
  const db = raw();
  const config = readConfig();
  const contents = db.prepare('SELECT id, sheet_name FROM competition_dk ORDER BY id').all();
  const byKind = { dk: 0, quyen: 0, vonhac: 0 };
  const waiting = { dk: 0, quyen: 0, vonhac: 0 };
  let total = 0;
  let done = 0;
  let finished = 0; // nội dung đã thi xong mọi trận/lượt
  let inProgress = 0; // nội dung đã bắt đầu nhưng chưa xong
  let drawn = 0; // nội dung đã có trận/lượt
  const mStat = db.prepare("SELECT COUNT(*) AS n, SUM(match_status = 'FIN') AS f, SUM(match_status = 'IN') AS i, SUM(match_status = 'WAI' OR match_status IS NULL) AS w FROM competition_match WHERE competition_dk_id = ?");
  const tStat = db.prepare("SELECT COUNT(*) AS n, SUM(match_status = 'FIN') AS f, SUM(match_status = 'IN') AS i, SUM(match_status = 'WAI' OR match_status IS NULL) AS w FROM competition_match_team WHERE competition_dk_id = ?");
  for (const c of contents) {
    const d = disciplineOf(c.sheet_name);
    byKind[d] += 1;
    const s = (d === 'dk' ? mStat : tStat).get(c.id);
    const n = s.n || 0;
    const f = s.f || 0;
    total += n;
    done += f;
    waiting[d] += s.w || 0;
    if (n > 0) drawn += 1;
    if (n > 0 && f === n) finished += 1;
    else if (f > 0 || (s.i || 0) > 0) inProgress += 1;
  }
  const lic = safe(() => db.prepare("SELECT package_name, expiration_date, status FROM license_activation ORDER BY id DESC LIMIT 1").get(), null);
  return {
    tournament: {
      name: config.ten_giai_dau || '',
      starts_at: config.thoi_gian_bat_dau || null,
      ends_at: config.thoi_gian_ket_thuc || null,
      sport: config.bo_mon || '',
      // Địa điểm thi (mục Thông tin giải – key 'competition') cho đầu trang bản in bốc thăm
      venue: safe(() => raw().prepare("SELECT value FROM config_values WHERE key = 'competition' AND child_key = 'dia_diem' ORDER BY id DESC LIMIT 1").get()?.value, null) || '',
    },
    config: {
      configured: !!(config.ten_giai_dau && config.he_diem),
      he_diem: config.he_diem ? Number(config.he_diem) : null,
      so_hiep: config.so_hiep ? Number(config.so_hiep) : null,
      so_giam_dinh: config.so_giam_dinh ? Number(config.so_giam_dinh) : null,
    },
    license: lic ? { package_name: lic.package_name, expiration_date: lic.expiration_date } : null,
    court: courtLabel(),
    contents: { total: contents.length, ...byKind, drawn, finished, in_progress: inProgress },
    matches: { total, done },
    waiting,
    phones: phones(),
    resume: resumeMatch(config),
  };
};

router.get('/', (req, res) => {
  try {
    res.json({ success: true, message: 'Thực hiện thành công', data: overview() });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message || 'Hệ thống xử lý lỗi.', data: null });
  }
});

module.exports = router;
module.exports.overview = overview;
