// Dữ liệu giải mẫu + nhập Excel giống renderer (Management/GeneralSetting/CompetitionManagement/index.jsx):
// renderer đọc xlsx bằng read-excel-file (mảng 2 chiều, dòng 0 là tiêu đề, ô A1 quyết định loại nội dung)
// rồi gọi API: POST /api/competition-dk → POST /api/competition-match/bulk | /api/competition-match-team/bulk | /api/referees/bulk.
import ExcelJS from 'exceljs';
import readXlsxFile, { readSheetNames } from 'read-excel-file/node';

export const SAMPLE_SHEETS = {
  'DK-Nhóm E2E': [
    ['DK', 'Hạng Cân', 'Loại Trận', 'VĐV Giáp Đỏ', 'Tên CLB Đỏ', 'Quốc kỳ Đỏ', 'VĐV Giáp Xanh', 'Tên CLB Xanh', 'Quốc kỳ Xanh', 'CẤP BẬC'],
    [1, '36kg -Nam', 'VL', 'Đỏ Một', 'CLB BTA A', 'vietnam', 'Xanh Một', 'CLB BTA B', 'vietnam', 'THCS'],
    [2, '36kg -Nam', 'VL', 'Đỏ Hai', 'CLB BTA C', 'vietnam', 'Xanh Hai', 'CLB BTA D', 'vietnam', 'THCS'],
    [3, '36kg -Nam', 'CK', 'win.1', null, 'vietnam', 'win.2', null, 'vietnam', 'THCS'],
  ],
  'DOL-Thập tự quyền E2E': [
    ['DOL', 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi'],
    [1, 'DOL', 'Quyền Một', 'P. An Lạc', 'Thập tự quyền Nam'],
    [2, 'DOL', 'Quyền Hai', 'P. Bình Trị', 'Thập tự quyền Nam'],
  ],
  'SOL-Song luyện E2E': [
    ['SOL', 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi'],
    [1, 'SOL', 'Song A1', 'P. An Lạc', 'Song luyện 1'],
    [null, 'SOL', 'Song A2', 'P. An Lạc', null],
    [2, 'SOL', 'Song B1', 'P. Tân Tạo', 'Song luyện 1'],
    [null, 'SOL', 'Song B2', 'P. Tân Tạo', null],
  ],
  'VON-Võ nhạc E2E': [
    ['VON', 'Mã', 'Đơn vị', 'Họ tên', 'Nội dung thi', 'Số lượng'],
    [1, 'VON', 'P. An Lạc', 'Nhạc A1', 'Võ nhạc', 2],
    [null, null, null, 'Nhạc A2', null, null],
  ],
  'REF-Giám định E2E': [
    ['REF', 'HỌ TÊN', 'ĐƠN VỊ', 'QUỐC GIA', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'MAY', 'SAN'],
    [1, 'GĐ E2E MỘT', 'HCM', 'VIETNAM', 'X', 'X', 'X', null, null, null, null, null, 'X'],
    [2, 'GĐ E2E HAI', 'HÀ NỘI', 'VIETNAM', null, null, null, 'X', 'X', null, null, 'X', null],
  ],
  'SKIP-Master': [['DON', 'Đơn luyện']],
};

/** Ghi file xlsx mẫu (exceljs) */
export async function writeWorkbook(file, sheets = SAMPLE_SHEETS) {
  const wb = new ExcelJS.Workbook();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = wb.addWorksheet(name);
    rows.forEach((r) => ws.addRow(r.map((v) => (v === null ? undefined : v))));
  }
  await wb.xlsx.writeFile(file);
  return file;
}

/** Đọc như renderer (ExcelImportPanel.jsx): bỏ sheet có "SKIP" hoặc tiền tố "HC" */
export async function readWorkbookLikeRenderer(file) {
  const names = await readSheetNames(file);
  const out = [];
  for (const name of names) {
    if (name.toUpperCase().includes('SKIP') || name.split('-')[0].toUpperCase().includes('HC')) continue;
    out.push({ name, rows: await readXlsxFile(file, { sheet: name }) });
  }
  return out;
}

/** Nhập 1 sheet theo ô A1 – trả { kind, dkId?, count } */
export async function importSheet(api, sheetName, rows, fileName = 'e2e.xlsx') {
  const kind = String(rows?.[0]?.[0] ?? '').trim().toUpperCase();
  const dataRows = rows.slice(1);
  if (kind === 'REF') {
    const referees = dataRows.map((row) => ({
      full_name: row[1] || '', unit: row[2] || '', country: row[3] || '',
      r1: !!row[4], r2: !!row[5], r3: !!row[6], r4: !!row[7], r5: !!row[8], r6: !!row[9], r7: !!row[10],
      is_ref_machine: !!row[11], is_ref_court: !!row[12],
    }));
    const r = await api.post('/referees/bulk', { referees });
    if (r.status !== 200) throw new Error('referees/bulk HTTP ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 120));
    return { kind, count: referees.length };
  }
  const dk = await api.post('/competition-dk', { sheet_name: sheetName, file_name: fileName, data: rows });
  if (!dk.body?.success) throw new Error('competition-dk HTTP ' + dk.status + ' ' + JSON.stringify(dk.body).slice(0, 120));
  const dkId = dk.body.data.id;
  if (kind === 'DK') {
    const matches = dataRows.map((row, index) => ({
      competition_dk_id: dkId, row_index: index, match_no: row[0] || `Match ${index + 1}`,
      red_name: row[3] || '', red_team: row[4] || '', blue_name: row[6] || '', blue_team: row[7] || '', match_status: 'WAI', config_system: {},
    }));
    const r = await api.post('/competition-match/bulk', { matches });
    if (r.status !== 200) throw new Error('competition-match/bulk HTTP ' + r.status);
    return { kind, dkId, count: matches.length };
  }
  const teams = [];
  if (kind === 'DOL') {
    dataRows.forEach((row, index) => teams.push({
      competition_dk_id: dkId, row_index: index, match_no: row[0] || `${index + 1}`, match_name: row[4] || '', team_name: row[3] || '',
      match_type: row[1] || 'DOL', match_status: 'WAI', config_system: {}, athletes: [{ name: row[2] || '', unit: row[3] || '' }],
    }));
  } else if (kind === 'SOL' || kind === 'TUV') {
    for (let i = 0; i < dataRows.length; i += 2) {
      const r1 = dataRows[i]; const r2 = dataRows[i + 1];
      if (!r1) continue;
      const athletes = [{ name: r1[2] || '', unit: r1[3] || '' }];
      if (r2) athletes.push({ name: r2[2] || '', unit: r2[3] || '' });
      teams.push({ competition_dk_id: dkId, row_index: i, match_no: r1[0] || `${teams.length + 1}`, match_name: r1[4] ?? '', team_name: r1[3] || '', match_type: r1[1] || kind, match_status: 'WAI', config_system: {}, athletes });
    }
  } else if (kind === 'VON') {
    let count = 1;
    for (let i = 0; i < dataRows.length; i += count) {
      const main = dataRows[i];
      const athletes = [];
      if (main[5] != null) {
        count = main[5] > 1 ? main[5] : 1;
        for (let k = 0; k < count; k++) athletes.push({ name: (dataRows[i + k] || {})[3] || '', unit: main[2] || '' });
      }
      teams.push({ competition_dk_id: dkId, row_index: i, match_no: main[0] || `${teams.length + 1}`, match_name: main[4] ?? '', team_name: main[2] || '', match_type: main[1] || 'DAL', match_status: 'WAI', config_system: {}, athletes });
    }
  } else {
    throw new Error('Không nhận diện được loại nội dung ở ô A1: ' + kind);
  }
  const r = await api.post('/competition-match-team/bulk', { teams });
  if (r.status !== 200) throw new Error('competition-match-team/bulk HTTP ' + r.status);
  return { kind, dkId, count: teams.length, errors: r.body?.data?.errors || [] };
}

/** Cấu hình hệ thống mẫu (giống body màn Cấu hình hệ thống gửi) */
export const SAMPLE_CONFIG = {
  ten_giai_dau: 'Giải E2E 2026', mo_ta_giai_dau: 'Kiểm thử tự động', bo_mon: 'Vovinam', thoi_gian_bat_dau: '2026-11-03', thoi_gian_ket_thuc: '2026-11-04',
  he_diem: '3', so_giam_dinh: '3', so_hiep: '3', so_hiep_phu: '1',
  thoi_gian_thi_dau: '90', thoi_gian_nghi: '45', thoi_gian_hiep_phu: '60', thoi_gian_y_te: '120', thoi_gian_tinh_diem: '1000', khoang_diem_tuyet_toi: '10',
  diem_don_chan: 2, diem_nga: 0, diem_bien_tru: 1, diem_bien_cong: 0,
  cau_hinh_doi_khang_diem_thap: 1, cau_hinh_quyen_tinh_tong: 1, cau_hinh_y_te: 1, cau_hinh_tinh_diem_tuyet_doi: 1, cau_hinh_xoa_nhac_nho: 1, cau_hinh_xoa_canh_cao: 1, cau_hinh_hinh_thuc_quyen: 1,
  ap_dung_doikhang: 1, ap_dung_quyen: 1, ap_dung_vonhac: 1, bat_am_thanh: 1, ap_dung_diem_bien_tru: 1, ap_dung_diem_bien_cong: 0,
  keyboard_mode: 'default', hiddenFields: [], disabledFields: [], allowedOptions: {},
};
