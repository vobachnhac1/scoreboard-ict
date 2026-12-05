/**
 * Tiện ích màn Bốc thăm (Figma D1–D6). Logic bốc thăm / dựng sơ đồ nằm ở server/shared/draw.js
 * (dùng chung với server) – ở đây chỉ re-export và thêm nhãn hiển thị.
 */
import axios from "axios";
import drawLib from "../../../../server/shared/draw";

export const { bracketTree, bracketScale, knockoutAthletes, unitKey } = drawLib;

export const API = "http://localhost:6789/api/draw";
export const DRAW_PATH = "/management/draw";

export const api = {
  list: () => axios.get(API).then((r) => r.data.data),
  get: (id) => axios.get(`${API}/${id}`).then((r) => r.data.data),
  importSheets: (body) => axios.post(`${API}/import`, body).then((r) => r.data.data),
  draw: (id, body) => axios.post(`${API}/${id}/draw`, body).then((r) => r.data.data),
  create: (id) => axios.post(`${API}/${id}/create`).then((r) => r.data.data),
  cancel: (id, reason) => axios.post(`${API}/${id}/cancel`, { reason }).then((r) => r.data.data),
};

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

/** Phím tắt màn: bỏ qua khi đang gõ trong ô nhập hoặc có hộp thoại mở */
export const hotkeyAllowed = (e) => {
  const tag = (e.target?.tagName || "").toLowerCase();
  if (["input", "textarea", "select"].includes(tag) || e.target?.isContentEditable) return false;
  if (document.querySelector('[role="dialog"]')) return false;
  return true;
};
