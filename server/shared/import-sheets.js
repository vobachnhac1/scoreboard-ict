/**
 * Chuyển 1 sheet Excel (định dạng exports/FILE_DIGISPORTS_TEMPLATE.xlsx) thành bản ghi trận/đội để ghi CSDL.
 * LOGIC THUẦN, dùng chung cho:
 *  - renderer: màn "Nhập danh sách từ Excel" (CompetitionManagement/index.jsx),
 *  - server: nạp gói "Giải trực tuyến" (gói mang `data` đúng định dạng sheet) → kết quả giống hệt nhập Excel.
 */

/** Mã sheet Quyền/Võ nhạc → số dòng liên tiếp tạo thành 1 đội (VON: theo cột "Số lượng") */
const TEAM_SIZES = { DOL: 1, SOL: 2, TUV: 2, DAL: 4 };
const TEAM_CODES = ["DOL", "SOL", "TUV", "DAL", "VON"];

/**
 * Sheet DK (sơ đồ đối kháng đã xếp) → competition_match.
 * Định dạng: ["DK","Hạng Cân","Loại Trận","VĐV Giáp Đỏ","Tên CLB Đỏ","Quốc kỳ Đỏ","VĐV Giáp Xanh","Tên CLB Xanh","Quốc kỳ Xanh","CẤP BẬC"]
 */
function dkMatchesFromRows(rows, competitionDkId) {
    const dataRows = rows.slice(1); // Bỏ header
    return dataRows.map((row, index) => ({
        competition_dk_id: competitionDkId,
        row_index: index,
        match_no: row[0] || `Match ${index + 1}`, // Cột đầu tiên là số trận
        red_name: row[3] || "", // Tên Giáp Đỏ
        red_team: row[4] || "",
        blue_name: row[6] || "", // Tên Giáp Xanh
        blue_team: row[7] || "",
        match_status: "WAI", // Mặc định là chờ
        config_system: {}, // Config mặc định
    }));
}

/**
 * Sheet DOL/SOL/TUV/DAL: [MÃ, Mã số, Họ tên, Đơn vị, Nội dung thi]
 * DOL: 1 dòng = 1 VĐV; SOL/TUV: 2 dòng liên tục = 1 đội; DAL: 4 dòng liên tục = 1 đội.
 */
function groupedTeamsFromRows(code, rows, competitionDkId, { groupByOrder = false } = {}) {
    const dataRows = rows.slice(1); // Bỏ header
    if (groupByOrder && code !== "DOL") return teamsByOrderMarker(code, dataRows, competitionDkId);
    if (code === "DOL") {
        return dataRows.map((row, index) => ({
            competition_dk_id: competitionDkId,
            row_index: index,
            match_no: row[0] || `${index + 1}`,
            match_name: row[4] || "",
            team_name: row[3] || "",
            match_type: row[1] || "DOL",
            match_status: "WAI",
            config_system: {},
            athletes: [{ name: row[2] || "", unit: row[3] || "" }],
        }));
    }
    const size = TEAM_SIZES[code];
    const teams = [];
    for (let i = 0; i < dataRows.length; i += size) {
        const row1 = dataRows[i];
        if (!row1) continue;
        const athletes = [{ name: row1[2] || "", unit: row1[3] || "" }];
        for (let k = 1; k < size; k++) {
            const r = dataRows[i + k];
            if (r) athletes.push({ name: r[2] || "", unit: r[3] || "" });
        }
        teams.push({
            competition_dk_id: competitionDkId,
            row_index: i,
            match_no: row1[0] || `${teams.length + 1}`,
            match_name: row1[4] ?? "",
            team_name: row1[3] || "",
            match_type: row1[1] || code,
            match_status: "WAI",
            config_system: {},
            athletes,
        });
    }
    return teams;
}

/**
 * Tách đội theo ô "thứ tự" (cột A): dòng có thứ tự = đầu đội, dòng trống thứ tự = VĐV tiếp theo của đội đó.
 * Dùng cho gói Giải trực tuyến (số người/đội theo quy định nội dung, không cố định 2/4).
 * Với đội đủ 2 (SOL/TUV) hoặc 4 (DAL) người kết quả trùng khớp cách tách cố định của nhập Excel.
 */
function teamsByOrderMarker(code, dataRows, competitionDkId) {
    const isBlank = (v) => v === null || v === undefined || String(v).trim() === "";
    const teams = [];
    let cur = null;
    dataRows.forEach((row, i) => {
        if (!Array.isArray(row)) return;
        if (!isBlank(row[0]) || !cur) {
            cur = {
                competition_dk_id: competitionDkId,
                row_index: i,
                match_no: row[0] || `${teams.length + 1}`,
                match_name: row[4] ?? "",
                team_name: row[3] || "",
                match_type: row[1] || code,
                match_status: "WAI",
                config_system: {},
                athletes: [],
            };
            teams.push(cur);
        }
        cur.athletes.push({ name: row[2] || "", unit: row[3] || "" });
    });
    return teams;
}

/**
 * Sheet VON (Võ nhạc): ["VON","Mã","Đơn vị","Họ tên","Nội dung thi","Số lượng"]
 * Dòng đầu của đội có "Số lượng" = số VĐV, các dòng nối chỉ có họ tên.
 */
function vonTeamsFromRows(rows, competitionDkId) {
    const dataRows = rows.slice(1); // Bỏ header
    const teams = [];
    // 1. Lấy dòng 1 kiểm tra cột số lượng cột số 5
    let count = 1;
    for (let i = 0; i < dataRows.length; i += count) {
        const rowMain = dataRows[i];
        const athletes = [];
        if (rowMain.length > 0) {
            if (rowMain[5] != undefined && rowMain[5] != null) {
                count = rowMain[5] > 1 ? rowMain[5] : 1;
                for (let row = 0; row < count; row++) {
                    const item = dataRows[i + row] ?? {};
                    athletes.push({ name: item[3] || "", unit: rowMain[2] || "" });
                }
            }
            teams.push({
                competition_dk_id: competitionDkId,
                row_index: i,
                match_no: rowMain[0] || `${teams.length + 1}`,
                match_name: rowMain[4] ?? "",
                team_name: rowMain[2] || "",
                match_type: rowMain[1] || "DAL",
                match_status: "WAI",
                config_system: {},
                athletes,
            });
        }
    }
    return teams;
}

/**
 * Sheet Quyền/Võ nhạc (DOL/SOL/TUV/DAL/VON) → competition_match_team (kèm athletes)
 * @param {{groupByOrder?: boolean}} [opts] - groupByOrder: SOL/TUV/DAL tách đội theo ô thứ tự thay vì số dòng cố định
 */
function teamsFromRows(code, rows, competitionDkId, opts = {}) {
    if (code === "VON") return vonTeamsFromRows(rows, competitionDkId);
    if (TEAM_SIZES[code]) return groupedTeamsFromRows(code, rows, competitionDkId, opts);
    throw new Error(`Định dạng ${code} không phải Quyền/Võ nhạc`);
}

module.exports = {
    TEAM_CODES,
    TEAM_SIZES,
    dkMatchesFromRows,
    teamsFromRows,
};
