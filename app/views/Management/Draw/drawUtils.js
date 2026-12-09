/**
 * Tiện ích màn Bốc thăm (Figma D1–D6). Logic bốc thăm / dựng sơ đồ nằm ở server/shared/draw.js
 * (dùng chung với server) – ở đây chỉ re-export và thêm nhãn hiển thị.
 */
import axios from "axios";
import drawLib from "../../../../server/shared/draw";
import bracketResult from "../../../../server/shared/bracket-result";

export const { knockoutAthletes, unitKey } = drawLib;
/**
 * Tên vòng: thống nhất với sơ đồ màn Kết quả / bảng điểm – theo khoảng cách tới chung kết
 * (Vòng 1/16, Vòng 1/8, Tứ kết, Bán kết, Chung kết; roundName ở server/shared/bracket-result.js),
 * KHÔNG dùng "Vòng loại N". Đặt lại tên ở đây để màn Bốc thăm và bản in luôn theo quy ước này.
 */
export const { roundName } = bracketResult;
export const bracketTree = (...args) => {
  const tree = drawLib.bracketTree(...args);
  const R = tree.rounds.length;
  return { ...tree, rounds: tree.rounds.map((r, i) => ({ ...r, name: roundName(i + 1, R) })) };
};
export const bracketScale = (n) => {
  const sc = drawLib.bracketScale(n);
  const R = sc.rounds.length;
  return { ...sc, rounds: sc.rounds.map((_, i) => roundName(i + 1, R)) };
};

export const API = "http://localhost:6789/api/draw";
export const DRAW_PATH = "/management/draw";

export const api = {
  list: () => axios.get(API).then((r) => r.data.data),
  get: (id) => axios.get(`${API}/${id}`).then((r) => r.data.data),
  importSheets: (body) => axios.post(`${API}/import`, body).then((r) => r.data.data),
  draw: (id, body) => axios.post(`${API}/${id}/draw`, body).then((r) => r.data.data),
  create: (id) => axios.post(`${API}/${id}/create`).then((r) => r.data.data),
  cancel: (id, reason) => axios.post(`${API}/${id}/cancel`, { reason }).then((r) => r.data.data),
  meta: (id, body) => axios.put(`${API}/${id}/meta`, body).then((r) => r.data.data),
};

const BASE = "http://localhost:6789";

const loadsOk = (src) =>
  new Promise((resolve) => {
    const img = new Image();
    const done = (v) => {
      clearTimeout(timer);
      resolve(v);
    };
    const timer = setTimeout(() => done(false), 3000);
    img.onload = () => done(true);
    img.onerror = () => done(false);
    img.src = src;
  });

/** Đầu trang bản in: thông tin giải (/api/overview) + logo (Cài đặt › Logo, tối đa 2: logo giải, logo BTC) */
export const printContext = async () => {
  const [ov, lg] = await Promise.all([
    fetch(`${BASE}/api/overview`).then((r) => r.json()).catch(() => null),
    fetch(`${BASE}/api/config/logos`).then((r) => r.json()).catch(() => null),
  ]);
  const urls = (lg?.data || [])
    .slice()
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((l) => (/^https?:/i.test(l.url) ? l.url : `${BASE}${l.url}`));
  // Bỏ logo không tải được (tệp đã xoá) để bản in không có ô ảnh hỏng
  const ok = await Promise.all(urls.map(loadsOk));
  const logos = urls.filter((_, i) => ok[i]).slice(0, 2);
  return { tournament: ov?.data?.tournament || null, logos };
};

/** Danh sách trọng tài (chọn Người bốc / người ký biên bản) */
export const fetchReferees = () =>
  axios
    .get(`${BASE}/api/referees`)
    .then((r) => [...new Set((r.data?.data || []).map((x) => String(x.full_name || "").replace(/\s+/g, " ").trim()).filter(Boolean))])
    .catch(() => []);

export const errMsg = (e) => e?.response?.data?.message || e?.message || "Lỗi không xác định";

/** Môn của nội dung: DK → Đối kháng, VON → Võ nhạc, còn lại Quyền */
export const disciplineOf = (c) => (c.kind === "DK" ? "DK" : c.code === "VON" ? "VONHAC" : "QUYEN");
export const disciplineLabel = (t, c) =>
  ({
    DK: t("ui.competition.kind_dk", "Đối kháng"),
    QUYEN: t("ui.competition.kind_quyen", "Quyền"),
    VONHAC: t("ui.competition.kind_vonhac", "Võ nhạc"),
  }[disciplineOf(c)]);

/** Đội (Võ nhạc, Song luyện, Đa luyện…) hay cá nhân */
export const isTeamEntry = (c) => c.kind === "TEAM" && c.code !== "DOL";

export const entryCountLabel = (t, c, n = c.entry_count ?? c.entries?.length ?? 0) =>
  isTeamEntry(c) ? t("ui.draw.n_teams", { n, defaultValue: "{{n}} đội" }) : String(n);

export const shortUnit = (u) => String(u || "").replace(/^\s*CLB\s+/i, "").trim();

export const fmtTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hm = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  return hm;
};
export const fmtDateTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${fmtTime(iso)} · ${d.toLocaleDateString("vi-VN")}`;
};

export const methodLabel = (t, m) =>
  ({
    random: t("ui.draw.m_random", "Máy bốc ngẫu nhiên"),
    manual: t("ui.draw.m_manual", "Nhập số thăm bốc tay"),
    excel: t("ui.draw.m_excel", "Nhập từ Excel"),
  }[m] || m);

export const byeLabel = (t, b) => (b === "top" ? t("ui.draw.bye_top", "miễn đấu nhánh trên") : t("ui.draw.bye_bottom", "miễn đấu nhánh dưới"));

/** Trạng thái hiển thị ở D1 */
export const statusOf = (t, c) => {
  const single = c.kind === "DK" && c.entry_count <= 1;
  if (c.status === "created") {
    const n = c.progress?.total ?? 0;
    return {
      tone: "success",
      text:
        c.kind === "DK"
          ? t("ui.draw.st_created_dk", { n, defaultValue: "Đã tạo {{n}} trận · đã khoá" })
          : t("ui.draw.st_created_team", { n, defaultValue: "Đã tạo {{n}} lượt · đã khoá" }),
    };
  }
  if (c.status === "drawn")
    return {
      tone: "warning",
      text:
        c.kind === "DK"
          ? t("ui.draw.st_drawn_dk", { time: fmtTime(c.drawn_at), defaultValue: "Đã bốc thăm {{time}} · chưa tạo trận" })
          : t("ui.draw.st_drawn_team", { time: fmtTime(c.drawn_at), defaultValue: "Đã bốc thăm {{time}} · chưa tạo lượt" }),
    };
  if (single) return { tone: "neutral", text: t("ui.draw.st_single", "Chỉ 1 VĐV · không cần bốc thăm"), single: true };
  return { tone: "neutral", text: t("ui.draw.st_new", "Chưa bốc thăm") };
};

/** Tóm tắt từng vòng cho hộp Tạo trận (D4): [{ name, from, to }] và số VĐV miễn đấu */
export const roundSummary = (tree) => {
  const rows = [];
  let byes = 0;
  for (const r of tree.rounds) {
    const nos = r.slots.filter((s) => s.kind === "match").map((s) => s.no);
    byes += r.slots.filter((s) => s.kind === "bye").length;
    if (nos.length) rows.push({ name: r.name, from: Math.min(...nos), to: Math.max(...nos) });
  }
  return { rows, byes };
};

/** Mô tả quy tắc đã dùng (dải D3, biên bản D7) */
export const rulesText = (t, c) => {
  const d = c.draw || {};
  const out = [];
  if (c.kind === "DK") {
    if ((d.seeds || []).length) {
      if (d.seedHalves !== false) out.push(t("ui.draw.rt_halves", "HG1, HG2 khác nhánh"));
      if (d.seedBye !== false) out.push(t("ui.draw.rt_seedbye", "hạt giống ưu tiên miễn đấu"));
    }
    out.push(byeLabel(t, d.byePosition));
    if (d.separateUnits && d.method === "random") out.push(t("ui.draw.rt_sep_dk", "tách cùng đơn vị ở vòng đầu"));
  } else if (d.separateUnits && d.method === "random") out.push(t("ui.draw.rt_sep_team", "không để 2 VĐV cùng đơn vị thi liền nhau"));
  return out.join(" · ");
};

/** Người bốc kèm số đơn vị có đại diện: "Lê Thu Hà · có đại diện 9 đơn vị" */
export const byText = (t, d) =>
  [d?.by, d?.witnessUnits ? t("ui.draw.witness_n", { n: d.witnessUnits, defaultValue: "có đại diện {{n}} đơn vị" }) : null].filter(Boolean).join(" · ");

/**
 * Vị trí của từng VĐV trên sơ đồ (biên bản D7): { [chỉ số VĐV]: { match, color: 'red'|'blue', bye } }
 * VĐV miễn đấu vòng 1 → trận đầu tiên họ thi ở vòng 2.
 */
export const positionsOf = (tree) => {
  const out = {};
  const byeIdx = new Set();
  tree.rounds.forEach((r, ri) =>
    r.slots.forEach((s) => {
      if (s.kind === "bye" && ri === 0 && s.side?.athlete) byeIdx.add(s.side.athlete._idx);
      if (s.kind !== "match") return;
      [
        ["red", s.red],
        ["blue", s.blue],
      ].forEach(([color, side]) => {
        const a = side?.athlete;
        if (a && out[a._idx] == null) out[a._idx] = { match: s.no, color, bye: byeIdx.has(a._idx) };
      });
    })
  );
  return out;
};

/** Phím tắt màn: bỏ qua khi đang gõ trong ô nhập hoặc có hộp thoại mở */
export const hotkeyAllowed = (e) => {
  const tag = (e.target?.tagName || "").toLowerCase();
  if (["input", "textarea", "select"].includes(tag) || e.target?.isContentEditable) return false;
  if (document.querySelector('[role="dialog"]')) return false;
  return true;
};

/**
 * Giới hạn trên của hạng cân ("54kg Nam" → 54). Hạng mở ("trên 75kg", "+75kg", "75kg+") → null.
 * Chuẩn ERP: dùng để báo ngay khi cân thực tế vượt hạng (không chặn bốc thăm).
 */
export const weightLimit = (weight) => {
  const s = String(weight || "");
  if (/trên|\+|>|over/i.test(s)) return null;
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*kg/i);
  return m ? Number(m[1].replace(",", ".")) : null;
};
const toKg = (v) => {
  const n = Number(String(v ?? "").trim().replace(",", "."));
  return String(v ?? "").trim() !== "" && Number.isFinite(n) ? n : null;
};
/** VĐV có cân thực tế vượt hạng: [{ i, name, kg, weight }] */
export const overWeightList = (entries, weighed) =>
  entries
    .map((e, i) => ({ i, name: e.name, kg: toKg(weighed?.[i]), weight: e.weight, lim: weightLimit(e.weight) }))
    .filter((x) => x.kg != null && x.lim != null && x.kg > x.lim);

/** Đơn vị đông VĐV nhất: { unit, n } (bỏ đơn vị trống) */
export const biggestUnit = (entries) => {
  const groups = new Map();
  entries.forEach((e) => {
    const key = unitKey(e.unit);
    if (!key) return;
    const g = groups.get(key) || { unit: e.unit, n: 0 };
    g.n += 1;
    groups.set(key, g);
  });
  return [...groups.values()].sort((a, b) => b.n - a.n)[0] || null;
};
