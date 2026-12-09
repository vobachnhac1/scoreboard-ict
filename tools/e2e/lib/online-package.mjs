// Dựng gói "Giải trực tuyến" (format digisports.event-package/1) đúng hợp đồng mục 5 để kiểm thử desktop
// khi chưa cần backend: sơ đồ DK đã bốc thăm sinh bằng ĐÚNG bộ tạo của desktop (server/shared/bracket.js).
import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DESKTOP_REPO } from './env.mjs';

const require = createRequire(import.meta.url);
export const bracket = require(path.join(DESKTOP_REPO, 'server/shared/bracket.js'));

export const PACKAGE_FORMAT = 'digisports.event-package/1';
export const uuid = () => crypto.randomUUID();

/** sha256 = sha256 hex của JSON.stringify(gói bỏ khoá sha256), giữ thứ tự khoá */
export function sealPackage(pkg) {
  const rest = {};
  for (const k of Object.keys(pkg)) if (k !== 'sha256') rest[k] = pkg[k];
  return { ...rest, sha256: crypto.createHash('sha256').update(JSON.stringify(rest), 'utf8').digest('hex') };
}

export function buildPackage({ event, courtNo = 1, divisions }) {
  return sealPackage({
    format: PACKAGE_FORMAT,
    event: {
      id: event.id, name: event.name, slug: event.slug, startsAt: event.startsAt || '2026-11-20', endsAt: event.endsAt || '2026-11-22',
      location: event.location || 'Nhà thi đấu E2E', packageVersion: event.packageVersion,
    },
    courtNo,
    generatedAt: new Date().toISOString(),
    divisions,
  });
}

const DK_HEADER = ['DK', 'Hạng Cân', 'Loại Trận', 'VĐV Giáp Đỏ', 'Tên CLB Đỏ', 'Quốc kỳ Đỏ', 'VĐV Giáp Xanh', 'Tên CLB Xanh', 'Quốc kỳ Xanh', 'CẤP BẬC'];
const HC_HEADER = ['STT', 'HẠNG CÂN', 'NHÓM THI', 'HỌ TÊN', 'ĐƠN VỊ', 'NĂM SINH', 'THỨ TỰ ƯU TIÊN'];

/** VĐV mẫu: [{ name, unit, entryId }] */
export const athletesOf = (n, prefix, units = ['CLB BTA A', 'CLB BTA B', 'CLB BTA C']) =>
  Array.from({ length: n }, (_, i) => ({ name: `${prefix} ${i + 1}`, unit: units[i % units.length], entryId: uuid() }));

/**
 * Nội dung DK đã bốc thăm trên cổng: sơ đồ = generateKnockoutMatches(thứ tự đã xáo, TOP) + bỏ trận ảo + đánh số lại
 * (giống backend). rows: VĐV thực tế ở các trận có VĐV.
 */
export function dkDrawnDivision({ id = uuid(), name, weight = '45kg - Nam', level = '12-14t', athletes, courtNo = 1 }) {
  const input = athletes.map((a) => ({ name: a.name, unit: a.unit, weight, country: 'Việt Nam', seed: null }));
  const gen = bracket.generateKnockoutMatches(input, 'top');
  const merged = bracket.mergeSheetMatches([{ sheetName: name, matches: gen, weight }]);
  const data = [DK_HEADER.slice()];
  const rows = [];
  for (const m of merged) {
    data.push([m.matchNo, weight, m.roundType, m.red_name, m.red_unit || '', 'vietnam', m.blue_name, m.blue_unit || '', 'vietnam', level]);
    const red = m.red_src != null ? athletes[m.red_src].entryId : null;
    const blue = m.blue_src != null ? athletes[m.blue_src].entryId : null;
    if (red || blue) rows.push({ matchNo: m.matchNo, redEntryId: red, blueEntryId: blue });
  }
  return { id, kind: 'DK', name, sheetName: `DK-${name}`, courtNo, drawn: true, data, rows };
}

/** Nội dung DK chưa bốc thăm: danh sách HC */
export function hcDivision({ id = uuid(), name, weight = '42kg - Nữ', athletes, courtNo = 1 }) {
  const data = [HC_HEADER.slice()];
  const rows = [];
  athletes.forEach((a, i) => {
    data.push([i + 1, weight, 1, a.name, a.unit, a.birthYear || 2012, a.priority ?? null]);
    rows.push({ stt: i + 1, entryId: a.entryId });
  });
  return { id, kind: 'DK', name, sheetName: `HC-${name}`, courtNo, drawn: false, data, rows };
}

/**
 * Nội dung Quyền/Võ nhạc. teams: [{ unit, members: [tên…], entryId }]
 * DOL/SOL/TUV/DAL: [kind,"Mã","Họ tên","Đơn vị","Nội dung thi"]; dòng nối SOL/TUV [null,kind,name,unit], DAL [null,null,name,unit]
 * VON: ["VON","Mã","Đơn vị","Họ tên","Nội dung thi","Số lượng"]; [order,"VON",unit,name,divName,count], dòng nối [null,null,null,name]
 */
export function teamDivision(kind, { id = uuid(), name, teams, courtNo = 1 }) {
  const data = [];
  const rows = [];
  if (kind === 'VON') {
    data.push(['VON', 'Mã', 'Đơn vị', 'Họ tên', 'Nội dung thi', 'Số lượng']);
    teams.forEach((t, i) => {
      t.members.forEach((m, k) => data.push(k === 0 ? [i + 1, 'VON', t.unit, m, name, t.members.length] : [null, null, null, m]));
      rows.push({ matchNo: i + 1, entryId: t.entryId });
    });
  } else {
    data.push([kind, 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi']);
    teams.forEach((t, i) => {
      t.members.forEach((m, k) => {
        if (k === 0) data.push([i + 1, kind, m, t.unit, name]);
        else data.push(kind === 'DAL' ? [null, null, m, t.unit] : [null, kind, m, t.unit]);
      });
      rows.push({ matchNo: i + 1, entryId: t.entryId });
    });
  }
  return { id, kind, name, sheetName: `${kind}-${name}`, courtNo, drawn: true, data, rows };
}

/** Đội mẫu: n đội, mỗi đội `size` người */
export const teamsOf = (n, size, prefix, units = ['CLB BTA 1', 'CLB BTA 7', 'CLB BTA 3']) =>
  Array.from({ length: n }, (_, i) => ({
    unit: units[i % units.length],
    members: Array.from({ length: size }, (_, k) => `${prefix} ${i + 1}.${k + 1}`),
    entryId: uuid(),
  }));
