/**
 * Xếp hạng Quyền / Võ nhạc từ điểm đã lưu (Figma R2 · "Quy trình – Xếp hạng & In kết quả").
 * Thuần CommonJS, dùng chung cho máy chủ (/api/results) và giao diện.
 *
 * Quy tắc 1 luôn là điểm Tổng đã lưu khi kết thúc lượt (cao → thấp). Khi bằng Tổng, áp lần lượt các quy tắc
 * phụ BTC bật (theo điều lệ giải); nếu vẫn bằng thì cùng hạng và báo "Tổng trọng tài quyết".
 *   Quyền:   sumAll – tổng cả các điểm giám định (không bỏ cao / thấp)
 *            droppedHigh – điểm cao nhất bị loại (cao hơn xếp trên)
 *   Võ nhạc: sumAll – tổng cả 7 điểm
 *            chief – điểm Trọng tài trưởng (GĐ7)
 * Cuối cùng: thứ tự Tổng trọng tài quyết (opt.decision = [id lượt theo thứ tự trên → dưới]), quy tắc "referee".
 */

const RULES = {
    quyen: ["sumAll", "droppedHigh"],
    vonhac: ["sumAll", "chief"],
};
const DEFAULT_RULES = { quyen: ["sumAll", "droppedHigh"], vonhac: ["sumAll", "chief"] };

const round2 = (v) => Math.round(Number(v) * 100) / 100;
const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
};

/** Điểm từng giám định theo thứ tự GĐ1..GĐn (n = số giám định của lượt) */
function judgeValues(scores, n) {
    return Array.from({ length: n }, (_, i) => num(scores?.[`judge${i + 1}`]));
}

/** Giá trị của một quy tắc phụ cho một lượt */
function ruleValue(rule, item) {
    const v = item.judges || [];
    if (rule === "sumAll") return round2(v.reduce((a, b) => a + b, 0));
    if (rule === "droppedHigh") return v.length >= 5 ? Math.max(...v) : null;
    if (rule === "chief") return v.length >= 7 ? v[6] : null;
    return null;
}

/** Chuẩn hoá danh sách quy tắc phụ người dùng chọn (giữ thứ tự, bỏ quy tắc lạ) */
function normRules(kind, rules) {
    const allowed = RULES[kind] || [];
    if (!Array.isArray(rules)) return DEFAULT_RULES[kind].slice();
    const seen = new Set();
    return rules.filter((r) => allowed.includes(r) && !seen.has(r) && seen.add(r));
}

/**
 * @param {Array<{id, turn, name, unit, judges:number[], total:number|null, finished:boolean}>} items
 * @param {{ kind:'quyen'|'vonhac', rules?:string[], bronze?:1|2, decision?:number[] }} opt
 * @returns {{
 *   rows: Array<item & { rank:number|null, medal:'gold'|'silver'|'bronze'|null, tie:boolean, decidedBy:string|null, needsDecision:boolean }>,
 *   ties: Array<{ turns:number[], names:string[], total:number, rule:string|null, values:number[]|null, resolved:boolean }>,
 *   finished:number, total:number, medals:{gold:number, silver:number, bronze:number}
 * }}
 *   decidedBy: quy tắc phụ đã tách dòng này khỏi người bằng Tổng với nó (null nếu không bằng ai)
 */
function rankPerformances(items, opt = {}) {
    const kind = opt.kind === "vonhac" ? "vonhac" : "quyen";
    const rules = normRules(kind, opt.rules);
    const bronze = Number(opt.bronze) === 2 ? 2 : 1;
    const done = items.filter((x) => x.finished && x.total !== null && x.total !== undefined);
    const pending = items.filter((x) => !done.includes(x));
    const decision = Array.isArray(opt.decision) ? opt.decision.map(Number) : [];
    const pos = (it) => decision.indexOf(Number(it.id));

    // So sánh: Tổng, rồi các quy tắc phụ; trả về [kết quả, quy tắc quyết định]
    const cmp = (a, b) => {
        if (num(b.total) !== num(a.total)) return [num(b.total) - num(a.total), null];
        for (const r of rules) {
            const va = ruleValue(r, a);
            const vb = ruleValue(r, b);
            if (va === null || vb === null) continue;
            if (vb !== va) return [vb - va, r];
        }
        const pa = pos(a);
        const pb = pos(b);
        if (pa >= 0 && pb >= 0 && pa !== pb) return [pa - pb, "referee"];
        return [0, null];
    };
    const sorted = done.slice().sort((a, b) => cmp(a, b)[0] || num(a.turn) - num(b.turn));

    // Hạng: bằng nhau hoàn toàn (kể cả quy tắc phụ) → cùng hạng
    const rows = [];
    sorted.forEach((it, i) => {
        const prev = rows[i - 1];
        const same = prev && cmp(prev, it)[0] === 0;
        rows.push({ ...it, rank: same ? prev.rank : i + 1, medal: null, tie: false, decidedBy: null, needsDecision: false });
    });

    // Nhóm bằng Tổng → ghi căn cứ
    const ties = [];
    let i = 0;
    while (i < rows.length) {
        let j = i + 1;
        while (j < rows.length && num(rows[j].total) === num(rows[i].total)) j++;
        if (j - i > 1) {
            const group = rows.slice(i, j);
            let rule = null;
            for (let k = 1; k < group.length; k++) {
                const r = cmp(group[k - 1], group[k])[1];
                if (r && !rule) rule = r;
            }
            const resolved = group.every((g, k) => k === 0 || cmp(group[k - 1], g)[0] !== 0);
            group.forEach((g) => {
                g.tie = true;
                g.decidedBy = rule;
                g.needsDecision = group.some((h) => h !== g && cmp(h, g)[0] === 0);
            });
            ties.push({
                turns: group.map((g) => g.turn),
                names: group.map((g) => g.name),
                total: num(group[0].total),
                rule,
                ids: group.map((g) => g.id),
                values: rule && rule !== "referee" ? group.map((g) => ruleValue(rule, g)) : null,
                resolved,
            });
        }
        i = j;
    }

    // Huy chương theo hạng (đồng hạng xếp kiểu 1, 1, 3): hạng 1 Vàng, hạng 2 Bạc, hạng 3 (và 4 khi có 2 HCĐ) Đồng
    rows.forEach((r) => {
        r.medal = r.rank === 1 ? "gold" : r.rank === 2 ? "silver" : r.rank >= 3 && r.rank <= 2 + bronze ? "bronze" : null;
    });
    const medals = { gold: 0, silver: 0, bronze: 0 };
    rows.forEach((r) => r.medal && (medals[r.medal] += 1));

    return {
        rows: [...rows, ...pending.map((p) => ({ ...p, rank: null, medal: null, tie: false, decidedBy: null, needsDecision: false }))],
        ties,
        finished: done.length,
        total: items.length,
        medals,
        rules,
        bronze,
    };
}

module.exports = { RULES, DEFAULT_RULES, judgeValues, ruleValue, normRules, rankPerformances, round2 };
