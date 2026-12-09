/**
 * Bốc thăm trong app (Figma "Quy trình – Bốc thăm & Sơ đồ nhánh đấu", D2 · D3 · D5) – LOGIC THUẦN,
 * dùng chung cho renderer (xem trước, vẽ sơ đồ, bản in) và server (ghi lần bốc, tạo trận).
 *
 * - Thuật toán xếp sơ đồ giữ nguyên server/shared/bracket.js: danh sách đưa vào generateKnockoutMatches là
 *   [VĐV có hạt giống theo thứ tự hạt giống] + [VĐV còn lại theo số thăm]. Bốc thăm chỉ quyết định số thăm.
 * - Mã lần bốc (vd "7F3C-91A2") là hạt của bộ sinh số ngẫu nhiên: cùng danh sách + cùng mã + cùng tuỳ chọn
 *   → ra đúng kết quả cũ, để kiểm tra lại khi có khiếu nại.
 * - "Tách VĐV cùng đơn vị ở vòng đầu" (Đối kháng) / "không để 2 VĐV cùng đơn vị thi liền nhau" (Quyền, Võ nhạc):
 *   sau khi bốc, đổi chỗ tối thiểu theo thứ tự cố định (không dùng thêm số ngẫu nhiên) khi còn đổi được.
 *
 * KHÔNG import thư viện ngoài, KHÔNG dùng API trình duyệt/Node.
 */
const { roundName: resultRoundName } = require("./bracket-result");
const bracket = require("./bracket");

/* ------------------------------------------------------------------ */
/* Mã lần bốc & số ngẫu nhiên có hạt                                    */
/* ------------------------------------------------------------------ */

const CODE_RE = /^[0-9A-F]{4}-[0-9A-F]{4}$/;

/** Mã lần bốc mới: 8 ký tự hex, dạng XXXX-XXXX */
function newDrawCode(rand = Math.random) {
    const hex = () =>
        Math.floor(rand() * 0x10000)
            .toString(16)
            .toUpperCase()
            .padStart(4, "0");
    return `${hex()}-${hex()}`;
}

const normCode = (code) => String(code || "").trim().toUpperCase();
const isDrawCode = (code) => CODE_RE.test(normCode(code));

/** FNV-1a 32 bit của chuỗi → hạt cho mulberry32 */
function hashCode(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
}

function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const rngFromCode = (code) => mulberry32(hashCode(normCode(code)));

/** Fisher–Yates bằng rng có hạt (không đổi mảng đầu vào) */
function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

const unitKey = (u) =>
    String(u || "")
        .normalize("NFC")
        .replace(/^\s*(CLB|ĐƠN VỊ|DON VI|P\.)\s*/i, "")
        .trim()
        .toLowerCase();

/* ------------------------------------------------------------------ */
/* Đối kháng: số thăm → danh sách vào sơ đồ                              */
/* ------------------------------------------------------------------ */

/**
 * Hạt giống người dùng nhập ({ [chỉ số VĐV]: số }) → danh sách chỉ số VĐV theo thứ tự hạt giống.
 * Số trùng / bỏ trống / không phải số dương bị bỏ qua; thứ tự giữ theo giá trị (1, 3 → hạng 1, 2).
 */
function seededOrder(n, seeds) {
    const list = [];
    for (const [k, v] of Object.entries(seeds || {})) {
        const i = Number(k);
        const s = Number(v);
        if (Number.isInteger(i) && i >= 0 && i < n && Number.isFinite(s) && s > 0) list.push({ i, s });
    }
    list.sort((a, b) => a.s - b.s || a.i - b.i);
    const seen = new Set();
    return list.filter((x) => (seen.has(x.i) ? false : (seen.add(x.i), true))).map((x) => x.i);
}

/** Kiểm tra số thăm nhập tay cho m VĐV không hạt giống: phải đủ 1..m, không trùng */
function validateManualLots(unseeded, lots) {
    const m = unseeded.length;
    const used = new Map();
    for (const i of unseeded) {
        const v = Number(lots?.[i]);
        if (!Number.isInteger(v) || v < 1 || v > m) return { ok: false, error: "missing", index: i };
        if (used.has(v)) return { ok: false, error: "duplicate", index: i, lot: v };
        used.set(v, i);
    }
    return { ok: true };
}

/** Cặp vòng 1 (chỉ số trong danh sách đã sắp) */
const pairsOf = (n, byePosition, nSeeded) => bracket.firstRoundLayout(n, byePosition, nSeeded);

/**
 * Tách VĐV cùng đơn vị ở vòng 1: đổi chỗ hai VĐV không hạt giống khi cặp của họ trùng đơn vị.
 * @param {string[]} units - đơn vị theo danh sách đã sắp (hạt giống trước)
 * @param {number} k - số VĐV có hạt giống (không di chuyển)
 * @param {object} [layout] - { pairs, fixed:Set } khi hạt giống không đứng ở ô chuẩn (quy tắc HG tắt)
 * @returns {{ order: number[], swaps: Array<[number, number]>, conflicts: number }} order: hoán vị chỉ số trong danh sách
 */
function separateFirstRound(units, k, byePosition, layout) {
    const n = units.length;
    const order = units.map((_, i) => i);
    const pairs = layout ? layout.pairs : pairsOf(n, byePosition, k);
    const isFixed = layout ? (pos) => layout.fixed.has(pos) : (pos) => pos < k;
    const unitAt = (pos) => unitKey(units[order[pos]]);
    const clash = (pr) => pr.length === 2 && unitAt(pr[0]) && unitAt(pr[0]) === unitAt(pr[1]);
    const pairOfPos = new Map();
    pairs.forEach((pr, pi) => pr.forEach((pos) => pairOfPos.set(pos, pi)));
    const swaps = [];
    for (let pass = 0; pass < 3; pass++) {
        let changed = false;
        for (let pi = 0; pi < pairs.length; pi++) {
            const pr = pairs[pi];
            if (!clash(pr)) continue;
            // Ưu tiên dời VĐV ở ô sau (thường là VĐV không hạt giống)
            const movable = [pr[1], pr[0]].filter((pos) => !isFixed(pos));
            let done = false;
            for (const a of movable) {
                for (let b = 0; b < n && !done; b++) {
                    if (isFixed(b)) continue;
                    const pj = pairOfPos.get(b);
                    if (pj === pi) continue;
                    const before = (clash(pr) ? 1 : 0) + (clash(pairs[pj]) ? 1 : 0);
                    [order[a], order[b]] = [order[b], order[a]];
                    const after = (clash(pr) ? 1 : 0) + (clash(pairs[pj]) ? 1 : 0);
                    if (after < before) {
                        swaps.push([order[b], order[a]]);
                        done = true;
                        changed = true;
                    } else {
                        [order[a], order[b]] = [order[b], order[a]];
                    }
                }
                if (done) break;
            }
        }
        if (!changed) break;
    }
    const conflicts = pairs.filter(clash).length;
    return { order, swaps, conflicts };
}

/**
 * Đặt hạt giống khi một trong hai quy tắc HG bị tắt (Figma D2 · Quy tắc):
 *   seedHalves – HG1, HG2 ở hai nửa sơ đồ khác nhau (HG3+ xen kẽ hai nửa)
 *   seedBye    – hạt giống được ưu tiên vào ô miễn đấu
 * Bố cục vòng 1 lấy theo firstRoundLayout(n, bye, 0) (không có ô hạt giống chuẩn); ô của từng hạt giống
 * chọn ngẫu nhiên theo mã lần bốc trong các ô thoả quy tắc còn bật, nới dần nếu không còn ô thoả.
 * @returns {{ pairs, posOfSeed:number[] }} posOfSeed[r] = vị trí (chỉ số đầu vào) của hạt giống thứ r+1
 */
function freeSeedLayout(n, byePosition, k, rules, rng) {
    const pairs = pairsOf(n, byePosition, 0);
    const half = pairs.length / 2;
    const info = [];
    pairs.forEach((pr, pi) => pr.forEach((pos) => (info[pos] = { pos, bye: pr.length === 1, top: pi < half })));
    const taken = new Set();
    const posOfSeed = [];
    for (let r = 0; r < k; r++) {
        const free = info.filter((x) => !taken.has(x.pos));
        const wantTop = r % 2 === 0;
        const tiers = [
            (x) => (!rules.seedHalves || x.top === wantTop) && (!rules.seedBye || x.bye) && (rules.seedBye || !x.bye),
            (x) => (!rules.seedHalves || x.top === wantTop) && (rules.seedBye ? x.bye : true),
            (x) => !rules.seedHalves || x.top === wantTop,
            () => true,
        ];
        let cand = [];
        for (const f of tiers) {
            cand = free.filter(f);
            if (cand.length) break;
        }
        const pick = cand[Math.floor(rng() * cand.length)];
        taken.add(pick.pos);
        posOfSeed.push(pick.pos);
    }
    return { pairs, posOfSeed };
}

/**
 * Bốc thăm một nội dung Đối kháng.
 * @param {Array<{name:string, unit:string, priority?:number}>} entries - danh sách đăng ký
 * @param {object} opt
 *   method: 'random' | 'manual' | 'excel'
 *   seeds: { [idx]: number } – hạt giống (bỏ qua khi method = 'excel': dùng cột THỨ TỰ ƯU TIÊN như sheet HC)
 *   lots: { [idx]: number } – số thăm nhập tay (method = 'manual')
 *   byePosition: 'top' | 'bottom'
 *   separateUnits: boolean
 *   code: mã lần bốc (method = 'random')
 * @returns {{ seeds:number[], lots:{[idx]:number}, order:number[], swaps:Array, conflicts:number }}
 *   order: chỉ số VĐV theo đúng thứ tự đưa vào generateKnockoutMatches
 */
function drawKnockout(entries, opt = {}) {
    const n = entries.length;
    const byePosition = opt.byePosition === "top" ? "top" : "bottom";
    let seeded;
    let unseeded;
    if (opt.method === "excel") {
        // Giống athletesFromHCRows + generateKnockoutMatches: có THỨ TỰ ƯU TIÊN → hạt giống theo số đó, còn lại theo dòng
        const pr = {};
        entries.forEach((e, i) => {
            if (e.priority !== null && e.priority !== undefined && e.priority !== "" && !isNaN(e.priority)) pr[i] = Number(e.priority);
        });
        seeded = seededOrder(n, pr);
        const s = new Set(seeded);
        unseeded = entries.map((_, i) => i).filter((i) => !s.has(i));
    } else {
        seeded = seededOrder(n, opt.seeds);
        const s = new Set(seeded);
        const rest = entries.map((_, i) => i).filter((i) => !s.has(i));
        if (opt.method === "manual") {
            const v = validateManualLots(rest, opt.lots);
            if (!v.ok) {
                const err = new Error(v.error === "duplicate" ? `Số thăm ${v.lot} bị trùng` : "Chưa nhập đủ số thăm");
                err.code = v.error === "duplicate" ? "LOT_DUPLICATE" : "LOT_MISSING";
                err.index = v.index;
                throw err;
            }
            unseeded = rest.slice().sort((a, b) => Number(opt.lots[a]) - Number(opt.lots[b]));
        } else {
            unseeded = shuffle(rest, rngFromCode(opt.code));
        }
    }
    const rules = { seedHalves: opt.seedHalves !== false, seedBye: opt.seedBye !== false };
    if (opt.method !== "excel" && seeded.length && (!rules.seedHalves || !rules.seedBye)) {
        // Quy tắc HG tắt: tự đặt hạt giống, còn lại xếp theo số thăm vào các ô trống
        const lay = freeSeedLayout(n, byePosition, seeded.length, rules, rngFromCode(`${opt.code || ""}|HG`));
        const fixed = new Set(lay.posOfSeed);
        let list = new Array(n);
        lay.posOfSeed.forEach((pos, r) => (list[pos] = seeded[r]));
        let q = 0;
        for (let pos = 0; pos < n; pos++) if (!fixed.has(pos)) list[pos] = unseeded[q++];
        let swaps = 0;
        const clashOf = (pr) => pr.length === 2 && unitKey(entries[list[pr[0]]].unit) && unitKey(entries[list[pr[0]]].unit) === unitKey(entries[list[pr[1]]].unit);
        if (opt.separateUnits && opt.method === "random") {
            const sep = separateFirstRound(list.map((i) => entries[i].unit), 0, byePosition, { pairs: lay.pairs, fixed });
            list = sep.order.map((p) => list[p]);
            swaps = sep.swaps.length;
        }
        const conflicts = lay.pairs.filter(clashOf).length;
        const lots = {};
        let lot = 0;
        list.forEach((i, pos) => {
            if (!fixed.has(pos)) lots[i] = ++lot;
        });
        return { seeds: seeded, lots, order: list, swaps, conflicts, layout: "free", seedHalves: rules.seedHalves, seedBye: rules.seedBye };
    }
    let list = [...seeded, ...unseeded];
    let swaps = 0;
    let conflicts = 0;
    if (opt.separateUnits && opt.method === "random") {
        const sep = separateFirstRound(
            list.map((i) => entries[i].unit),
            seeded.length,
            byePosition
        );
        list = sep.order.map((p) => list[p]);
        swaps = sep.swaps.length;
        conflicts = sep.conflicts;
    } else {
        const pairs = pairsOf(n, byePosition, seeded.length);
        conflicts = pairs.filter(
            (pr) => pr.length === 2 && unitKey(entries[list[pr[0]]].unit) && unitKey(entries[list[pr[0]]].unit) === unitKey(entries[list[pr[1]]].unit)
        ).length;
    }
    const lots = {};
    list.slice(seeded.length).forEach((i, pos) => {
        lots[i] = pos + 1;
    });
    return { seeds: seeded, lots, order: list, swaps, conflicts, seedHalves: true, seedBye: true };
}

/** Danh sách VĐV đưa vào generateKnockoutMatches theo order đã bốc */
function knockoutAthletes(entries, draw) {
    const seeds = draw.seeds || [];
    const k = seeds.length;
    const free = draw.layout === "free";
    // hg: nhãn hạt giống để hiển thị. Bố cục "free" (quy tắc HG tắt) không đặt seed để generateKnockoutMatches
    // giữ nguyên thứ tự đã bốc thay vì đưa hạt giống về ô chuẩn.
    const rank = new Map(seeds.map((idx, r) => [idx, r + 1]));
    return (draw.order || []).map((i, pos) => ({
        name: entries[i].name,
        unit: entries[i].unit,
        weight: entries[i].weight,
        country: "Việt Nam",
        seed: free ? null : pos < k ? pos + 1 : null,
        hg: free ? rank.get(i) ?? null : pos < k ? pos + 1 : null,
        _idx: i,
    }));
}

/** Số liệu quy mô sơ đồ: n VĐV → S ô, số miễn đấu, số trận, tên các vòng */
function bracketScale(n) {
    if (n <= 1) return { n, slots: n, byes: 0, matches: 0, rounds: [] };
    let S = 1;
    while (S < n) S *= 2;
    const R = Math.log2(S);
    const rounds = [];
    for (let r = 1; r <= R; r++) rounds.push(roundName(r, R));
    return { n, slots: S, byes: S - n, matches: n - 1, rounds };
}

/**
 * Tên vòng giống generateKnockoutMatches – thống nhất với sơ đồ nhánh màn Kết quả và bảng điểm
 * (khoảng cách tới chung kết: Chung kết, Bán kết, Tứ kết, Vòng 1/8, Vòng 1/16…; Figma 11:2)
 */
function roundName(r, R) {
    return resultRoundName(r, R);
}

/**
 * Cây sơ đồ để vẽ / in: lặp đúng như generateKnockoutMatches nhưng giữ thông tin từng ô.
 * Mỗi vòng có S/2^r ô theo thứ tự trên sơ đồ:
 *   { kind:'match', no, red, blue } | { kind:'bye', side } | { kind:'empty' }
 *   side: { athlete: {…, pos} } | { win: no }
 * @returns {{ rounds: Array<{ index, name, slots }>, matches: number }}
 */
function bracketTree(athletes, byePosition = "bottom") {
    const n = athletes.length;
    if (n <= 1) return { rounds: [], matches: 0 };
    const nSeeded = athletes.filter((a) => a.seed !== null && a.seed !== undefined).length;
    let S = 1;
    while (S < n) S *= 2;
    const R = Math.log2(S);
    let nodes = [];
    for (const pair of bracket.firstRoundLayout(n, byePosition, nSeeded)) {
        nodes.push({ athlete: { ...athletes[pair[0]], pos: pair[0] } });
        nodes.push(pair.length === 2 ? { athlete: { ...athletes[pair[1]], pos: pair[1] } } : null);
    }
    const rounds = [];
    let counter = 1;
    for (let r = 1; r <= R; r++) {
        const slots = [];
        const next = [];
        for (let i = 0; i < nodes.length; i += 2) {
            const a = nodes[i];
            const b = nodes[i + 1];
            if (!a && !b) {
                slots.push({ kind: "empty" });
                next.push(null);
            } else if (!a || !b) {
                const side = a || b;
                slots.push({ kind: "bye", side });
                next.push(side);
            } else {
                const no = counter++;
                slots.push({ kind: "match", no, red: a, blue: b });
                next.push({ win: no });
            }
        }
        rounds.push({ index: r, name: roundName(r, R), slots });
        nodes = next;
    }
    return { rounds, matches: counter - 1, champion: nodes[0] || null };
}

/* ------------------------------------------------------------------ */
/* Quyền / Võ nhạc: thứ tự lượt                                          */
/* ------------------------------------------------------------------ */

/**
 * Bốc thứ tự lượt.
 * @param {Array<{unit:string}>} entries
 * @param {object} opt - method: 'random'|'manual'|'excel', lots (manual), separateUnits, code
 * @returns {{ lots:{[idx]:number}, order:number[], notes:{[idx]:{sameAsTurn:number}} }}
 *   lots: số thăm bốc được; order: thứ tự thi cuối cùng (sau khi tách cùng đơn vị)
 */
function drawOrder(entries, opt = {}) {
    const n = entries.length;
    const all = entries.map((_, i) => i);
    let drawn;
    if (opt.method === "excel") drawn = all;
    else if (opt.method === "manual") {
        const v = validateManualLots(all, opt.lots);
        if (!v.ok) {
            const err = new Error(v.error === "duplicate" ? `Số thăm ${v.lot} bị trùng` : "Chưa nhập đủ số thăm");
            err.code = v.error === "duplicate" ? "LOT_DUPLICATE" : "LOT_MISSING";
            err.index = v.index;
            throw err;
        }
        drawn = all.slice().sort((a, b) => Number(opt.lots[a]) - Number(opt.lots[b]));
    } else drawn = shuffle(all, rngFromCode(opt.code));
    const lots = {};
    drawn.forEach((i, pos) => {
        lots[i] = pos + 1;
    });
    let order = drawn.slice();
    const notes = {};
    if (opt.separateUnits && opt.method === "random" && n > 2) {
        // Xếp lại theo thứ tự bốc: mỗi lượt lấy VĐV bốc sớm nhất khác đơn vị lượt trước mà phần còn lại vẫn
        // xếp được không trùng (đơn vị đông nhất còn lại không vượt nửa số lượt còn lại). Không dùng thêm số ngẫu nhiên.
        const u = (i) => unitKey(entries[i].unit);
        const feasible = (rest, first) => {
            const R = rest.length;
            if (!R) return true;
            const cnt = new Map();
            rest.forEach((i) => {
                const k = u(i) || `__${i}`;
                cnt.set(k, (cnt.get(k) || 0) + 1);
            });
            for (const [k, m] of cnt) if (m > (k === first ? Math.floor(R / 2) : Math.ceil(R / 2))) return false;
            return true;
        };
        const rest = drawn.slice();
        const out = [];
        while (rest.length) {
            const prev = out.length ? u(out[out.length - 1]) : null;
            const ok = (i) => !prev || !u(i) || u(i) !== prev;
            let pick = rest.findIndex((i, k) => ok(i) && feasible(rest.filter((_, x) => x !== k), u(i)));
            if (pick < 0) {
                // Không xếp được trọn: ưu tiên đơn vị còn đông nhất để giảm số cặp trùng
                const cnt = new Map();
                rest.forEach((i) => u(i) && cnt.set(u(i), (cnt.get(u(i)) || 0) + 1));
                let best = -1;
                rest.forEach((i, k) => {
                    if (ok(i) && (best < 0 || (cnt.get(u(i)) || 0) > (cnt.get(u(rest[best])) || 0))) best = k;
                });
                pick = best;
            }
            if (pick < 0) pick = 0;
            if (pick > 0 && prev && u(rest[0]) === prev && !notes[rest[0]]) notes[rest[0]] = { sameAsTurn: out.length };
            out.push(rest.splice(pick, 1)[0]);
        }
        order = out;
    }
    let conflicts = 0;
    for (let i = 1; i < n; i++) {
        const a = unitKey(entries[order[i]].unit);
        if (a && a === unitKey(entries[order[i - 1]].unit)) conflicts++;
    }
    return { lots, order, notes, conflicts };
}

module.exports = {
    freeSeedLayout,
    newDrawCode,
    isDrawCode,
    normCode,
    rngFromCode,
    shuffle,
    unitKey,
    seededOrder,
    validateManualLots,
    separateFirstRound,
    drawKnockout,
    knockoutAthletes,
    bracketScale,
    roundName,
    bracketTree,
    drawOrder,
};
