/**
 * Vòng đấu của một trận / lượt để hiện trên bảng điểm, màn hình phụ và danh sách trận (F6)
 * (Figma "Screens – Đối kháng" 11:2 · dải đầu trang "Sân A · Trận 37 · Đối kháng Nam 54 kg · Vòng loại 2").
 * Thuần CommonJS, không phụ thuộc DB – renderer dùng qua app/utils/matchRound.js.
 *
 * Nguồn dữ liệu (competition_dk.data – bảng sheet, dòng 0 là tiêu đề):
 *  - Sheet Excel DK: ["DK","Hạng Cân","Loại Trận",đỏ…,xanh…,"CẤP BẬC"] – cột 2 là mã vòng (VL, TK, BK, CK…).
 *  - Sơ đồ tự tạo (Bốc thăm / Tạo sơ đồ tự động, server/shared/bracket.js BRACKET_TABLE_HEADER):
 *    ["STT","Vòng đấu","Hạng Cân",đỏ…,xanh…] – cột 1 là tên vòng, cột 2 là hạng cân.
 *  - Tên "win.<n>" là người thắng trận n → dựng cây; tên vòng theo khoảng cách tới chung kết, dùng lại
 *    roundName() của server/shared/bracket-result.js (cùng cách gọi với sơ đồ nhánh ở màn Kết quả).
 * Trận đứng riêng (không nối với trận nào) thì dựa vào nhãn ở cột vòng; không có nhãn → null (không hiện gì).
 */
const { roundName, refOf } = require("./bracket-result");

const str = (v) => (v === null || v === undefined ? "" : String(v).trim());
/** Bỏ dấu + viết hoa để so mã vòng */
const fold = (v) =>
    str(v)
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "D")
        .toUpperCase()
        .replace(/\s+/g, " ");

/** Vị trí cột vòng / hạng cân theo dòng tiêu đề */
function sheetLayout(header = []) {
    const h1 = fold(header[1]);
    const h2 = fold(header[2]);
    if (/VONG/.test(h1)) return { roundCol: 1, weightCol: 2 };
    return { roundCol: /LOAI TRAN|VONG/.test(h2) || h2 === "" ? 2 : null, weightCol: 1 };
}

/**
 * Mã / chữ ở cột vòng → { name, stage }. stage: 'final' | 'semi' | 'third' | 'quarter' | 'early'.
 * Chữ không nhận ra (không phải vòng) → null.
 */
function parseRoundLabel(raw) {
    const s = fold(raw);
    if (!s) return null;
    if (/^(CK|F|FINAL|CHUNG KET)\b/.test(s)) return { name: "Chung kết", stage: "final" };
    if (/^(T3|H3|TH3|HB|3RD)$|TRANH HANG (BA|3)|TRANH HCD|TRANH HUY CHUONG DONG/.test(s)) return { name: "Tranh hạng ba", stage: "third" };
    if (/^(BK|SF|BAN KET)\b/.test(s)) return { name: "Bán kết", stage: "semi" };
    if (/^(TK|QF|TU KET)\b/.test(s)) return { name: "Tứ kết", stage: "quarter" };
    let m = /^(?:VL|VONG LOAI)\s*(\d+)?$/.exec(s);
    if (m) return { name: m[1] ? `Vòng loại ${m[1]}` : "Vòng loại", stage: "early" };
    m = /^(?:VONG\s*)?1\/(\d+)$/.exec(s);
    if (m) return { name: `Vòng 1/${m[1]}`, stage: "early" };
    m = /^VONG\s*(\d+)$/.exec(s);
    if (m) return { name: `Vòng ${m[1]}`, stage: "early" };
    // Chữ tự do có nhắc vòng / bảng (vd. "Vòng tròn", "Bảng A") – giữ nguyên chữ gốc
    if (/^(VONG|BANG)\b/.test(s) && s.length <= 24) return { name: str(raw), stage: "early" };
    return null;
}

/** Tên vòng theo độ sâu tính từ chung kết (0 = chung kết) – dùng lại roundName của sơ đồ nhánh */
const nameByDepth = (depth, rounds) => roundName(rounds - depth, rounds);
const stageByDepth = (d) => (d === 0 ? "final" : d === 1 ? "semi" : d === 2 ? "quarter" : "early");

/**
 * Vòng của mọi trận trong sheet Đối kháng.
 * @param {Array<Array>} rows  competition_dk.data (gồm dòng tiêu đề)
 * @returns {Map<string, { name, stage, division }>}  khoá = số trận (chuỗi)
 */
function dkRoundMap(rows) {
    const out = new Map();
    if (!Array.isArray(rows) || rows.length < 2) return out;
    const { roundCol, weightCol } = sheetLayout(rows[0] || []);
    const list = rows
        .slice(1)
        .filter((r) => Array.isArray(r) && str(r[0]) !== "" && Number.isFinite(parseInt(r[0], 10)))
        .map((r) => ({ no: parseInt(r[0], 10), red: refOf(r[3]), blue: refOf(r[6]), label: roundCol !== null ? r[roundCol] : null, division: str(r[weightCol]) }));
    const byNo = new Map(list.map((m) => [m.no, m]));
    const referenced = new Set();
    list.forEach((m) => [m.red, m.blue].forEach((x) => x !== null && byNo.has(x) && referenced.add(x)));

    // Rừng sơ đồ: mỗi trận không bị trận nào tham chiếu là một gốc (chung kết của một hạng cân)
    const depth = new Map();
    const treeOf = new Map();
    for (const root of list.filter((m) => !referenced.has(m.no))) {
        const members = [];
        const walk = (no, d) => {
            if (no === null || !byNo.has(no) || depth.has(no) || d > 30) return;
            depth.set(no, d);
            members.push(no);
            const m = byNo.get(no);
            walk(m.red, d + 1);
            walk(m.blue, d + 1);
        };
        walk(root.no, 0);
        const rounds = Math.max(0, ...members.map((no) => depth.get(no))) + 1;
        members.forEach((no) => treeOf.set(no, { rounds, size: members.length }));
    }

    for (const m of list) {
        const tree = treeOf.get(m.no);
        const label = parseRoundLabel(m.label);
        let info = null;
        if (tree && tree.size > 1) {
            const d = depth.get(m.no);
            info = { name: nameByDepth(d, tree.rounds), stage: stageByDepth(d) };
        } else if (label) info = label;
        if (info) out.set(String(m.no), { ...info, division: m.division });
        else if (m.division) out.set(String(m.no), { name: "", stage: null, division: m.division });
    }
    return out;
}

/**
 * Nhãn nổi bật cho trận tranh huy chương (chip trên bảng điểm).
 * dkBronze: số HCĐ của Đối kháng (cấu hình Kết quả; 2 = hai người thua bán kết cùng nhận HCĐ → bán kết quyết HCĐ).
 * @returns {string|null}  vd. "Chung kết · Tranh HCV"
 */
function medalLabel(info, { dkBronze = 2 } = {}) {
    if (!info || !info.stage) return null;
    if (info.stage === "final") return `${info.name} - Tranh HCV`;
    if (info.stage === "third") return `${info.name} - HCĐ`;
    if (info.stage === "semi" && Number(dkBronze) !== 1) return `${info.name} - Tranh HCĐ`;
    return null;
}

/**
 * Vòng của một lượt Quyền / Võ nhạc: dữ liệu chỉ có "Nội dung thi" (match_name) – lấy phần nhắc vòng nếu có
 * (vd. "Long hổ quyền – Chung kết", "Đơn luyện nam · Vòng loại"). Không có → null.
 */
function performanceRound(...texts) {
    for (const t of texts) {
        const s = str(t);
        if (!s) continue;
        const parts = s.split(/\s*[-–·|,()]\s*/).filter(Boolean);
        for (const p of parts.reverse()) {
            const r = parseRoundLabel(p);
            if (r) return r;
        }
        const f = fold(s);
        if (/CHUNG KET/.test(f)) return { name: "Chung kết", stage: "final" };
        if (/BAN KET/.test(f)) return { name: "Bán kết", stage: "semi" };
        const m = /VONG LOAI\s*(\d+)?/.exec(f);
        if (m) return { name: m[1] ? `Vòng loại ${m[1]}` : "Vòng loại", stage: "early" };
    }
    return null;
}

module.exports = { sheetLayout, parseRoundLabel, dkRoundMap, medalLabel, performanceRound };
