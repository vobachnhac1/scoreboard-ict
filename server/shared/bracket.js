/**
 * Bộ tạo sơ đồ thi đấu loại trực tiếp (Knockout) – LOGIC THUẦN, dùng chung cho:
 *  - renderer (webpack) qua app/utils/bracketGenerator.js (re-export),
 *  - server Node (CommonJS) khi nạp gói "Giải trực tuyến" (máy tự bốc thăm nội dung chưa bốc thăm).
 *
 * KHÔNG import thư viện nào, KHÔNG dùng API trình duyệt/Node để chạy được ở cả hai nơi.
 * Mọi thay đổi ở đây làm đổi kết quả của màn "Tạo sơ đồ tự động" (BracketMergeTab) lẫn gói nạp,
 * và backend sinh sơ đồ "bằng đúng thuật toán desktop" (hợp đồng mục 5) → đổi thì báo backend.
 */

/**
 * Hàm sinh chuỗi hạt giống dựa trên số vị trí trống (slots).
 * Chia cặp sao cho hạt giống đầu và cuối gặp nhau (ví dụ: 1 vs 16, 2 vs 15)
 * @param {number} numSlots - Số vị trí trống trên bracket, phải là luỹ thừa của 2
 * @returns {Array<number>} - Mảng danh sách hạt giống đã xếp cặp
 */
function generateBracketOrder(numSlots) {
    if (numSlots <= 1) return [1];
    let bracket = [1, 2];
    for (let roundSize = 4; roundSize <= numSlots; roundSize *= 2) {
        let nextBracket = [];
        for (let i = 0; i < bracket.length; i++) {
            nextBracket.push(bracket[i]);
            nextBracket.push(roundSize + 1 - bracket[i]);
        }
        bracket = nextBracket;
    }
    return bracket;
}

// Hàm tính toán ưu tiên phân bổ Bye theo quy tắc Bracket chuẩn quốc tế (Seed S, S-1, S-2...)
function getStandardByePriority(numPairs, position) {
    if (numPairs <= 1) return [0];
    const bracket = generateBracketOrder(numPairs * 2);
    const pairsKeys = [];
    for (let i = 0; i < numPairs; i++) {
        // Ưu tiên các cặp chứa seed lớn nhất (ví dụ S=16 thì seed 16 nhận Bye đầu tiên)
        pairsKeys.push({ pairIndex: i, seed: bracket[i * 2 + 1] });
    }
    // Sắp xếp ưu tiên theo seed lớn nhất
    pairsKeys.sort((a, b) => b.seed - a.seed);

    const seq = pairsKeys.map((p) => p.pairIndex);

    if (position === "bottom") {
        // Ưu tiên nhánh dưới: ánh xạ đối xứng (Pair đầu thành Pair cuối)
        return seq.map((p) => numPairs - 1 - p);
    }
    return seq;
}

const isExplicitSeed = (a) => a.seed !== null && a.seed !== undefined && !isNaN(a.seed);

/**
 * Bố cục vòng 1 cho n VĐV (đã sắp: nSeeded VĐV có hạt giống đứng đầu theo thứ tự hạt giống).
 * Trả về mảng cặp theo thứ tự trên sơ đồ: [i] = VĐV i được BYE, [i, j] = VĐV i gặp VĐV j (i, j là chỉ số trong danh sách đã sắp).
 *  - Cặp nhận BYE chọn theo getStandardByePriority (như trước).
 *  - Hạt giống r đặt tại vị trí của r trong generateBracketOrder(S) (BYE dồn cho hạt giống 1..số BYE; 1 và 2 khác nhánh).
 *  - VĐV không hạt giống lấp các ô còn trống theo thứ tự → khi không có hạt giống, kết quả y như cách xếp tuần tự cũ.
 * Backend (src/modules/events/bracket.ts) có bản sao y hệt – sửa thì sửa cả hai.
 */
function firstRoundLayout(n, byePosition = "bottom", nSeeded = 0) {
    if (n <= 1) return [];
    let S = 1;
    while (S < n) S *= 2;
    const numPairs = S / 2;
    const byePairs = new Set(getStandardByePriority(numPairs, byePosition).slice(0, S - n));
    const pairs = [];
    for (let p = 0; p < numPairs; p++) pairs.push(byePairs.has(p) ? [null] : [null, null]);
    const order = generateBracketOrder(S);
    const k = Math.min(Math.max(0, nSeeded), n);
    for (let r = 1; r <= k; r++) {
        const pos = order.indexOf(r);
        let p = Math.floor(pos / 2);
        const side = pos % 2;
        if (byePosition === "bottom") p = numPairs - 1 - p;
        if (side < pairs[p].length && pairs[p][side] === null) {
            pairs[p][side] = r - 1;
        } else {
            // Không xảy ra với bố cục chuẩn – phòng hờ: đặt vào ô trống đầu tiên
            const fp = pairs.find((x) => x.includes(null));
            fp[fp.indexOf(null)] = r - 1;
        }
    }
    let idx = k;
    for (const pr of pairs) for (let s = 0; s < pr.length; s++) if (pr[s] === null) pr[s] = idx++;
    return pairs;
}

/**
 * Hàm tạo các trận đấu theo thể thức loại trực tiếp (Knockout) với tính năng xếp Bye.
 * @param {Array} athletes - Danh sách vận động viên. Mỗi vđv là 1 object có thuộc tính { name, weight, unit, country, ... }
 * @param {"top"|"bottom"} byePosition
 * @returns {Array} - Danh sách các trận đấu. Trận thật có thêm `red_src`/`blue_src` = chỉ số VĐV trong mảng
 *   `athletes` đầu vào (null nếu là win.N) – để biết VĐV thực tế của từng trận (không ảnh hưởng dữ liệu lưu).
 */
function generateKnockoutMatches(athletes, byePosition = "bottom") {
    let sortedAthletes = [...athletes];
    const srcIndex = (node) => (node.type === "athlete" ? athletes.indexOf(node.data) : null);

    const hasExplicitSeeds = sortedAthletes.some(isExplicitSeed);

    // Nếu có dữ liệu seed (Thứ tự ưu tiên), tiến hành sắp xếp
    if (hasExplicitSeeds) {
        sortedAthletes.sort((a, b) => {
            const seedA = a.seed !== null && !isNaN(a.seed) ? Number(a.seed) : 9999;
            const seedB = b.seed !== null && !isNaN(b.seed) ? Number(b.seed) : 9999;
            return seedA - seedB;
        });
    }

    let targetSlots = sortedAthletes.length;
    if (targetSlots <= 1) return [];

    let S = 1;
    while (S < targetSlots) {
        S *= 2;
    }
    const bracketRounds = Math.log2(S);

    // Bố cục vòng 1: VĐV có hạt giống đứng đúng vị trí hạt giống (luôn được BYE trước, hạt giống 1–2 ở hai nhánh),
    // VĐV còn lại xếp tuần tự theo thứ tự đầu vào (số bốc thăm) vào các ô trống.
    const nSeeded = sortedAthletes.filter(isExplicitSeed).length;
    let currentRoundNodes = [];
    for (const pair of firstRoundLayout(sortedAthletes.length, byePosition, nSeeded)) {
        currentRoundNodes.push({ type: "athlete", data: sortedAthletes[pair[0]] });
        currentRoundNodes.push(pair.length === 2 ? { type: "athlete", data: sortedAthletes[pair[1]] } : { type: "bye" });
    }

    const matches = [];
    let matchCounter = 1;

    // Lặp qua từ vòng 1 đến vòng cuối (trung bình log2(S) vòng)
    for (let currentRound = 1; currentRound <= bracketRounds; currentRound++) {
        let nextRoundNodes = [];

        for (let i = 0; i < currentRoundNodes.length; i += 2) {
            const left = currentRoundNodes[i];
            const right = currentRoundNodes[i + 1];

            if (left.type === "bye" && right.type === "bye") {
                matches.push({
                    matchNo: `virtual_${currentRound}_${i / 2}`,
                    isVirtual: true,
                    roundIndex: currentRound,
                    roundName: `Vòng ${currentRound}`,
                    red_name: "Miễn đấu",
                    blue_name: "Miễn đấu",
                });
                nextRoundNodes.push({ type: "bye" });
            } else if (left.type === "bye" || right.type === "bye") {
                const activeNode = left.type === "bye" ? right : left;
                const activeName =
                    activeNode.type === "athlete"
                        ? activeNode.data.name || activeNode.data["Họ và tên"]
                        : `win.${activeNode.matchNo}`;

                matches.push({
                    matchNo: `virtual_${currentRound}_${i / 2}`,
                    isVirtual: true,
                    roundIndex: currentRound,
                    roundName: `Vòng ${currentRound}`,
                    red_name: left.type === "bye" ? "Miễn đấu" : activeName,
                    blue_name: right.type === "bye" ? "Miễn đấu" : activeName,
                });

                nextRoundNodes.push(activeNode);
            } else {
                // Cả hai đều đấu, thiết lập lưu thông tin Match thi đấu
                const redName =
                    left.type === "athlete"
                        ? left.data.name || left.data["Họ và tên"]
                        : `win.${left.matchNo}`;
                const redUnit =
                    left.type === "athlete"
                        ? left.data.unit || left.data.club || left.data["Đơn vị"] || ""
                        : "";
                const redCountry =
                    left.type === "athlete" ? left.data.country || "Việt Nam" : "";

                const blueName =
                    right.type === "athlete"
                        ? right.data.name || right.data["Họ và tên"]
                        : `win.${right.matchNo}`;
                const blueUnit =
                    right.type === "athlete"
                        ? right.data.unit || right.data.club || right.data["Đơn vị"] || ""
                        : "";
                const blueCountry =
                    right.type === "athlete" ? right.data.country || "Việt Nam" : "";

                // Trích chọn dữ liệu hạng cân nếu có từ 1 trong 2 VĐV
                const weightItem =
                    left.type === "athlete"
                        ? left.data
                        : right.type === "athlete"
                            ? right.data
                            : null;
                const weight = weightItem
                    ? weightItem.weight ||
                    weightItem.hang_can ||
                    weightItem["Hạng cân"] ||
                    ""
                    : "";

                // Gán thành trận đấu và đẩy vào Queue
                const match = {
                    matchNo: matchCounter,
                    roundIndex: currentRound,
                    roundName: `Vòng ${currentRound}`,
                    weight: weight,
                    red_name: redName,
                    red_unit: redUnit,
                    red_country: redCountry,
                    blue_name: blueName,
                    blue_unit: blueUnit,
                    blue_country: blueCountry,
                    red_src: srcIndex(left),
                    blue_src: srcIndex(right),
                };

                matches.push(match);
                // Thiết lập trạng thái người thắng chờ đấu tại ID của trận vừa sinh ra
                nextRoundNodes.push({ type: "win", matchNo: matchCounter });
                matchCounter++;
            }
        }

        currentRoundNodes = nextRoundNodes;
    }

    // Chỉnh sửa tên Vòng thành thân thiện hơn (Ví dụ: Vòng Bán Kết, Vòng Tứ Kết)
    const totalMatches = matches.length;
    if (totalMatches > 0) {
        const finalRoundIndex = matches[totalMatches - 1].roundIndex;
        matches.forEach((m) => {
            const distanceFromFinal = finalRoundIndex - m.roundIndex;
            if (distanceFromFinal === 0) {
                m.roundName = "Chung kết";
                m.roundType = "CK";
            } else if (distanceFromFinal === 1) {
                m.roundName = "Bán kết";
                m.roundType = "BK";
            } else if (distanceFromFinal === 2) {
                m.roundName = `Vòng loại ${m.roundIndex}`;
                m.roundType = `VL${m.roundIndex}`;
            } else {
                m.roundName = `Vòng loại ${m.roundIndex}`;
                m.roundType = `VL${m.roundIndex}`;
            }
            // Đảm bảo sắp xếp Vòng loại -> TK -> BK -> CK bất kể số vòng của từng hạng cân khác nhau
            // Càng xa Chung kết (distance cao) thì roundWeight càng nhỏ để được xếp đá trước
            m.roundWeight = 100 - distanceFromFinal;
        });
    }

    return matches;
}

/**
 * Hàm đồng bộ và tính toán lại tham chiếu chuỗi ID 'win.X' sau khi mảng các trận đấu bị xáo trộn vị trí (qua Drag & Drop)
 * @param {Array} mixedMatches - Dàn danh sách mảng các Match đã được gộp lại và sắp xếp thủ công trên giao diện Kéo/Thả
 * @returns {Array} - Array Clone đã được làm mới lại matchNo chạy tịnh tiến, tính toàn vẹn phụ thuộc được giữ gốc
 */
function reindexMatches(mixedMatches) {
    if (!mixedMatches || mixedMatches.length === 0) return [];

    // Clone mảng để không ảnh hưởng dữ liệu cũ
    const updatedMatches = JSON.parse(JSON.stringify(mixedMatches));

    // Bước 1: Lập Map ánh xạ ID cũ -> ID mới
    const mappingDict = {};

    updatedMatches.forEach((match, index) => {
        const oldMatchNo = match.matchNo;
        const newMatchNo = index + 1;

        mappingDict[oldMatchNo] = newMatchNo;
        match.matchNo = newMatchNo; // Reset thứ tự mới
    });

    // Helper sửa tham chiếu win.
    const updateWinReference = (name) => {
        if (name && typeof name === "string" && name.startsWith("win.")) {
            const parts = name.split(".");
            if (parts.length === 2) {
                const waitingForMatchNo = Number(parts[1]);
                if (mappingDict[waitingForMatchNo]) {
                    return `win.${mappingDict[waitingForMatchNo]}`;
                }
            }
        }
        return name;
    };

    // Bước 2: Quét sửa reference để vòng đời trọn vẹn
    updatedMatches.forEach((match) => {
        match.red_name = updateWinReference(match.red_name);
        match.blue_name = updateWinReference(match.blue_name);
    });

    return updatedMatches;
}

/* ------------------------------------------------------------------ */
/* Các bước của màn "Tạo sơ đồ tự động" (BracketMergeTab)              */
/* ------------------------------------------------------------------ */

/** Mặc định vị trí BYE của màn Tạo sơ đồ tự động */
const DEFAULT_BYE_POSITION = "top";

/** Tiêu đề bảng dữ liệu lưu vào competition_dk.data của sơ đồ tự tạo */
const BRACKET_TABLE_HEADER = [
    "STT",
    "Vòng đấu",
    "Hạng Cân",
    "Họ tên đỏ",
    "Đơn vị đỏ",
    "Quốc kỳ",
    "Họ tên xanh",
    "Đơn vị xanh",
    "Quốc kỳ",
];

/**
 * Sheet HC (danh sách VĐV một hạng cân) → danh sách VĐV đầu vào của generateKnockoutMatches.
 * Định dạng: ["STT","HẠNG CÂN","NHÓM THI","HỌ TÊN","ĐƠN VỊ","NĂM SINH","THỨ TỰ ƯU TIÊN"]
 * @param {string} sheetName
 * @param {Array<Array>} rows - gồm cả dòng tiêu đề
 */
function athletesFromHCRows(sheetName, rows) {
    const dataRows = (rows || []).slice(1);
    return dataRows.map((row) => ({
        name: row[3] || "",
        weight: row[1] || sheetName.replace("HC", "").trim(),
        unit: row[4] || "",
        country: "Việt Nam",
        seed: row[6] ? parseInt(row[6]) : null,
    }));
}

/** Hạng cân đại diện của một sheet HC (như bước 2 của BracketMergeTab) */
const sheetWeight = (sheetName, athletes) => athletes[0]?.weight || sheetName.replace("HC", "").trim();

/**
 * Đánh số lại các trận đã gộp theo vị trí hiện tại và sửa tham chiếu win.N
 * (dựa trên original_* gắn ở bước gộp).
 */
function reindexComplexMatches(matchesArr) {
    const cloned = JSON.parse(JSON.stringify(matchesArr));
    const mapping = {};

    // Khởi tạo map ID gốc -> STT hiển thị mới
    cloned.forEach((m, index) => {
        const newIndex = index + 1;
        mapping[m.original_win_id] = `win.${newIndex}`;
        m.matchNo = newIndex;
    });

    // Xoay vòng cập nhật lại dependency bằng original_name map sang index hiển thị
    cloned.forEach((m) => {
        if (m.original_red_name && mapping[m.original_red_name]) {
            m.red_name = mapping[m.original_red_name];
        } else {
            m.red_name = m.original_red_name;
        }

        if (m.original_blue_name && mapping[m.original_blue_name]) {
            m.blue_name = mapping[m.original_blue_name];
        } else {
            m.blue_name = m.original_blue_name;
        }
    });

    return cloned;
}

/**
 * Gộp sơ đồ của nhiều hạng cân: bỏ trận ảo (miễn đấu), xếp Vòng loại → BK → CK,
 * rồi đánh số lại toàn bộ và sửa win.N theo số trận mới.
 * @param {Array<{sheetName:string, matches:Array, weight:string}>} sheets - theo thứ tự đã chọn
 */
function mergeSheetMatches(sheets) {
    let combined = [];

    for (const { sheetName, matches, weight } of sheets) {
        const realMatches = matches.filter((m) => !m.isVirtual);

        let mapped = realMatches.map((m) => {
            const red_name =
                m.red_name && m.red_name.startsWith("win.")
                    ? m.red_name.replace("win.", `win.${sheetName}_`)
                    : m.red_name;
            const blue_name =
                m.blue_name && m.blue_name.startsWith("win.")
                    ? m.blue_name.replace("win.", `win.${sheetName}_`)
                    : m.blue_name;

            return {
                ...m,
                db_id: `temp_${sheetName}_${m.matchNo}`,
                original_win_id: `win.${sheetName}_${m.matchNo}`,
                original_red_name: red_name,
                original_blue_name: blue_name,
                weight: weight,
                red_name: red_name,
                blue_name: blue_name,
            };
        });

        combined = [...combined, ...mapped];
    }

    // Auto sort by roundWeight (Dồn Vòng loại về trước, sau đó TK -> BK -> CK)
    combined.sort((a, b) => {
        if (a.roundWeight !== b.roundWeight) return a.roundWeight - b.roundWeight;
        if (a.weight !== b.weight) return a.weight.localeCompare(b.weight);
        return 0; // retain mapped original order within same round/weight
    });

    return reindexComplexMatches(combined);
}

/** Bảng dữ liệu (competition_dk.data) của danh sách trận đã gộp */
function bracketTableData(mergedMatches) {
    const tableData = [BRACKET_TABLE_HEADER.slice()];
    mergedMatches.forEach((m) => {
        tableData.push([
            m.matchNo,
            m.roundName,
            m.weight,
            m.red_name,
            m.red_unit,
            "Việt Nam",
            m.blue_name,
            m.blue_unit,
            "Việt Nam",
        ]);
    });
    return tableData;
}

/** Danh sách trận để ghi competition_match (bulk) từ các trận đã gộp */
function bracketMatchRows(mergedMatches, competitionDkId) {
    return mergedMatches.map((match, index) => ({
        competition_dk_id: competitionDkId,
        row_index: index,
        match_no: match.matchNo.toString(),
        match_type: "DK",
        red_name: match.red_name,
        red_team: match.red_unit,
        blue_name: match.blue_name,
        blue_team: match.blue_unit,
        match_status: "WAI",
        config_system: {},
    }));
}

module.exports = {
    generateBracketOrder,
    getStandardByePriority,
    firstRoundLayout,
    generateKnockoutMatches,
    reindexMatches,
    DEFAULT_BYE_POSITION,
    BRACKET_TABLE_HEADER,
    athletesFromHCRows,
    sheetWeight,
    reindexComplexMatches,
    mergeSheetMatches,
    bracketTableData,
    bracketMatchRows,
};
