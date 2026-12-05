/**
 * Nhánh đấu Đối kháng dựng từ kết quả các trận đã lưu (Figma R3 · "Quy trình – Xếp hạng & In kết quả").
 * Thuần CommonJS, không phụ thuộc DB.
 *
 * Trận chung kết = trận có số lớn nhất. Tên dạng "win.<…>_<n>" / "win.<n>" là người thắng trận n
 * → dựng cây ngược từ chung kết. Huy chương: thắng chung kết Vàng, thua chung kết Bạc,
 * thua bán kết đồng hạng ba (mỗi trận bán kết một HCĐ) – hoặc chỉ 1 HCĐ khi BTC cấu hình (opts.bronze = 1):
 * lấy người thắng trận tranh hạng ba nếu có (trận ngoài cây, hai VĐV là hai người thua bán kết),
 * không có thì Tổng trọng tài quyết (opts.decision = tên VĐV được HCĐ).
 */

const str = (v) => (v === null || v === undefined ? "" : String(v).trim());
const refOf = (name) => {
    const m = /^win\..*?(\d+)$/i.exec(str(name));
    return m ? Number(m[1]) : null;
};
const isDone = (m) => m.winner === "red" || m.winner === "blue";

/**
 * @param {Array<{id, match_no, red_name, blue_name, winner, match_status, red_score?, blue_score?}>} matches
 * @param {(name:string) => string} unitOf  đơn vị của VĐV (theo tên)
 * @returns {{
 *   matches: Array<{ id, no, round, red:{name, ref, unit, score}, blue:{…}, winner, status, done }>,
 *   rounds: number, finalNo: number|null,
 *   medals: Array<{ medal:'gold'|'silver'|'bronze', name, unit, matchNo }>,
 *   champion: string|null, done:number, total:number, running:number[], missing:number[]
 * }}
 *   round: 1 = vòng đầu … rounds = chung kết. Trận không nối tới chung kết (nhánh lẻ) xếp theo số trận.
 */
function buildBracket(matches, unitOf = () => "", opts = {}) {
    const bronzeCount = Number(opts.bronze) === 1 ? 1 : 2;
    const byNo = new Map(matches.map((m) => [parseInt(m.match_no, 10), m]));
    const finalM = matches.reduce((a, m) => (!a || parseInt(m.match_no, 10) > parseInt(a.match_no, 10) ? m : a), null);
    const winnerName = (m, depth = 0) => {
        if (!m || !isDone(m) || depth > 30) return null;
        return nameOf(m.winner === "red" ? m.red_name : m.blue_name, depth + 1);
    };
    const loserName = (m) => {
        if (!m || !isDone(m)) return null;
        return nameOf(m.winner === "red" ? m.blue_name : m.red_name);
    };
    function nameOf(nm, depth = 0) {
        const r = refOf(nm);
        if (r === null) return str(nm);
        return winnerName(byNo.get(r), depth);
    }

    // Độ sâu tính từ chung kết (chung kết = 0)
    const depth = new Map();
    const walk = (no, d) => {
        if (no === null || !byNo.has(no) || depth.has(no) || d > 30) return;
        depth.set(no, d);
        const m = byNo.get(no);
        walk(refOf(m.red_name), d + 1);
        walk(refOf(m.blue_name), d + 1);
    };
    if (finalM) walk(parseInt(finalM.match_no, 10), 0);
    const maxDepth = Math.max(0, ...depth.values());
    const rounds = depth.size ? maxDepth + 1 : 0;

    const side = (m, key) => {
        const raw = m[`${key}_name`];
        const ref = refOf(raw);
        const name = ref === null ? str(raw) : winnerName(byNo.get(ref));
        const score = m[`${key}_score`];
        return { name: name || null, ref, unit: name ? str(unitOf(name)) : "", score: score === undefined || score === null ? null : Number(score) };
    };
    const list = matches
        .slice()
        .sort((a, b) => parseInt(a.match_no, 10) - parseInt(b.match_no, 10))
        .map((m) => {
            const no = parseInt(m.match_no, 10);
            return {
                id: m.id,
                no,
                round: depth.has(no) ? rounds - depth.get(no) : null,
                red: side(m, "red"),
                blue: side(m, "blue"),
                winner: isDone(m) ? m.winner : null,
                status: m.match_status || "WAI",
                done: isDone(m),
            };
        });

    const medals = [];
    if (finalM && isDone(finalM)) {
        const g = winnerName(finalM);
        const s = loserName(finalM);
        const fno = parseInt(finalM.match_no, 10);
        if (g) medals.push({ medal: "gold", name: g, unit: str(unitOf(g)), matchNo: fno });
        if (s) medals.push({ medal: "silver", name: s, unit: str(unitOf(s)), matchNo: fno });
    }
    // Người thua bán kết (ứng viên HCĐ)
    const semis = [];
    if (finalM) {
        for (const ref of [refOf(finalM.red_name), refOf(finalM.blue_name)]) {
            const semi = ref !== null ? byNo.get(ref) : null;
            const b = loserName(semi);
            if (b) semis.push({ name: b, unit: str(unitOf(b)), matchNo: parseInt(semi.match_no, 10) });
        }
    }
    let bronze = { count: bronzeCount, candidates: semis, needed: false, decided: null, by: null, thirdNo: null };
    if (bronzeCount === 2) {
        for (const b of semis) medals.push({ medal: "bronze", ...b });
    } else {
        // Trận tranh hạng ba: ngoài cây chung kết, hai VĐV (đã giải tên) là hai người thua bán kết
        const pair = new Set(semis.map((x) => x.name));
        const third =
            semis.length === 2
                ? list.find((m) => m.round === null && m.red.name && m.blue.name && pair.has(m.red.name) && pair.has(m.blue.name) && m.red.name !== m.blue.name)
                : null;
        if (third) {
            bronze.thirdNo = third.no;
            if (third.done) {
                const w = third.winner === "red" ? third.red : third.blue;
                medals.push({ medal: "bronze", name: w.name, unit: w.unit, matchNo: third.no });
                bronze = { ...bronze, decided: w.name, by: "match" };
            }
        } else if (semis.length === 2) {
            const pick = semis.find((x) => x.name === str(opts.decision));
            if (pick) {
                medals.push({ medal: "bronze", ...pick, decidedBy: "referee" });
                bronze = { ...bronze, decided: pick.name, by: "decision" };
            } else bronze.needed = true;
        } else if (semis.length === 1) {
            medals.push({ medal: "bronze", ...semis[0] });
            bronze = { ...bronze, decided: semis[0].name, by: "single" };
        }
    }
    const running = list.filter((m) => m.status === "IN").map((m) => m.no);
    return {
        matches: list,
        rounds,
        finalNo: finalM ? parseInt(finalM.match_no, 10) : null,
        medals,
        bronze,
        champion: medals.find((x) => x.medal === "gold")?.name || null,
        done: list.filter((m) => m.done).length,
        total: list.length,
        running,
        missing: list.filter((m) => !m.done).map((m) => m.no),
    };
}

/** Tên vòng theo khoảng cách tới chung kết */
const roundName = (round, rounds) => {
    const d = rounds - round;
    if (d === 0) return "Chung kết";
    if (d === 1) return "Bán kết";
    if (d === 2) return "Tứ kết";
    return `Vòng 1/${2 ** d}`;
};

module.exports = { buildBracket, roundName, refOf };
