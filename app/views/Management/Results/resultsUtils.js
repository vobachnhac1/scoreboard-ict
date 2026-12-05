/**
 * Tiện ích màn Kết quả & In (Figma R1 · R2). Xếp hạng tính ở máy chủ (server/shared/ranking.js).
 */
import axios from "axios";

export const API = "http://localhost:6789/api/results";
export const RESULTS_PATH = "/management/results";

export const api = {
  list: () => axios.get(API).then((r) => r.data.data),
  ranking: (dkId, content) =>
    axios.get(`${API}/ranking/${dkId}`, { params: content !== null && content !== undefined ? { content } : {} }).then((r) => r.data.data),
  saveRules: (body) => axios.put(`${API}/rules`, body).then((r) => r.data.data),
  rules: () => axios.get(`${API}/rules`).then((r) => r.data.data),
  lock: (dkId, body) => axios.post(`${API}/ranking/${dkId}/lock`, body).then((r) => r.data.data),
  unlock: (dkId, body) => axios.post(`${API}/ranking/${dkId}/unlock`, body).then((r) => r.data.data),
  decide: (dkId, body) => axios.put(`${API}/ranking/${dkId}/decision`, body).then((r) => r.data.data),
  tally: (discipline) => axios.get(`${API}/tally`, { params: discipline && discipline !== "all" ? { discipline } : {} }).then((r) => r.data.data),
  details: () => axios.get(`${API}/details`).then((r) => r.data.data),
  records: (dkId, content, id) =>
    axios
      .get(`${API}/records/${dkId}`, { params: { ...(content !== null && content !== undefined ? { content } : {}), ...(id ? { id } : {}) } })
      .then((r) => r.data.data),
};

/** Đường dẫn chi tiết (R2 / R3) và trang In / xuất (R6) */
export const detailPath = (dkId, content) => `${RESULTS_PATH}/${dkId}${content ? `?content=${encodeURIComponent(content)}` : ""}`;
export const printPath = (q = {}) => {
  const p = new URLSearchParams();
  Object.entries(q).forEach(([k, v]) => v !== undefined && v !== null && v !== "" && p.set(k, v));
  const s = p.toString();
  return `${RESULTS_PATH}/print${s ? `?${s}` : ""}`;
};

const pad = (n) => String(n).padStart(2, "0");
/** "10:40" (cùng ngày) hoặc "10:40 29/11" */
export const fmtLockTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.toDateString() === new Date().toDateString() ? hm : `${hm} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
};
export const fmtDateTime = (iso) => {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ngày ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};
/** SQLite "YYYY-MM-DD HH:MM:SS" (UTC) hoặc ISO → dd/mm/yyyy */
/** HH:MM:SS (giờ máy) từ ISO / chuỗi SQLite UTC */
export const fmtClock = (v) => {
  if (!v) return "";
  const d = new Date(/Z$|T/.test(v) ? v : `${String(v).replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
/** 125 giây → 2:05 */
export const fmtSec = (s) => (s === null || s === undefined || s === "" ? "" : `${Math.floor(Number(s) / 60)}:${pad(Number(s) % 60)}`);

export const fmtDate = (v) => {
  if (!v) return "";
  const d = new Date(/Z$|T/.test(v) ? v : `${String(v).replace(" ", "T")}Z`);
  return Number.isNaN(d.getTime()) ? "" : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};

export const errMsg = (e) => e?.response?.data?.message || e?.message || "Lỗi không xác định";

export const disciplineLabel = (t, d) =>
  ({
    dk: t("ui.competition.kind_dk", "Đối kháng"),
    quyen: t("ui.competition.kind_quyen", "Quyền"),
    vonhac: t("ui.competition.kind_vonhac", "Võ nhạc"),
  }[d] || d);


/** "15/15 trận", "12/20 lượt" */
export const progressLabel = (t, r) =>
  r.discipline === "dk"
    ? t("ui.results.progress_matches", { a: r.done, b: r.total, defaultValue: "{{a}}/{{b}} trận" })
    : t("ui.results.progress_turns", { a: r.done, b: r.total, defaultValue: "{{a}}/{{b}} lượt" });

/** Trạng thái hiển thị (chấm màu + chữ) */
export const statusOf = (t, r) => {
  if (r.status === "locked" || r.locked)
    return {
      tone: "success",
      text: `${t("ui.results.st_locked", "Đã chốt")} ${fmtLockTime(r.lockedAt || r.lock?.at)}`.trim(),
    };
  if (r.status === "complete") return { tone: "warning", text: t("ui.results.st_complete", "Đủ kết quả, chờ chốt") };
  if (r.status === "running")
    return {
      tone: "info",
      text:
        r.current != null
          ? r.discipline === "dk"
            ? t("ui.results.st_running_match", { n: r.current, defaultValue: "Đang thi · trận {{n}}" })
            : t("ui.results.st_running_turn", { n: r.current, defaultValue: "Đang thi · lượt {{n}}" })
          : t("ui.results.st_running", "Đang thi"),
    };
  return { tone: "neutral", text: t("ui.results.st_pending", "Chưa thi") };
};

export const MEDAL = {
  gold: { dot: "bg-amber-400", key: "ui.results.gold", label: "Vàng" },
  silver: { dot: "bg-slate-400", key: "ui.results.silver", label: "Bạc" },
  bronze: { dot: "bg-amber-700", key: "ui.results.bronze", label: "Đồng" },
};

/** Tên quy tắc phụ */
export const ruleLabel = (t, kind, rule, nJudges) =>
  ({
    sumAll:
      kind === "vonhac"
        ? t("ui.results.rule_sum7", "Bằng nhau: tổng cả 7 điểm")
        : t("ui.results.rule_sum", { n: nJudges, defaultValue: "Bằng nhau: tổng cả {{n}} điểm" }),
    droppedHigh: t("ui.results.rule_dropped", "Vẫn bằng: điểm cao nhất bị loại"),
    chief: t("ui.results.rule_chief", "Vẫn bằng: điểm Trọng tài trưởng (GĐ7)"),
  }[rule] || rule);

/** Tên ngắn của quy tắc phụ trong câu báo bằng điểm */
export const ruleShort = (t, kind, rule, nJudges) =>
  ({
    sumAll: kind === "vonhac" ? t("ui.results.rs_sum7", "tổng cả 7 điểm") : t("ui.results.rs_sum", { n: nJudges, defaultValue: "tổng cả {{n}} điểm" }),
    droppedHigh: t("ui.results.rs_dropped", "điểm cao nhất bị loại"),
    chief: t("ui.results.rs_chief", "điểm Trọng tài trưởng"),
    referee: t("ui.results.rs_referee", "Tổng trọng tài quyết"),
  }[rule] || rule);

/** Cách tính Tổng (ghi dưới bảng) */
export const formulaNote = (t, kind, nJudges) => {
  if (kind === "vonhac")
    return t("ui.results.formula_von", "Tổng = TB Chuyên môn × 30% + TB Nghệ thuật × 30% + TB Thực hiện × 30% + Trọng tài trưởng × 10%");
  if (nJudges === 3) return t("ui.results.formula_q3", "Tổng = cộng điểm 3 giám định");
  return t("ui.results.formula_q5", "Tổng = cộng 3 điểm giữa, bỏ 1 cao nhất và 1 thấp nhất");
};

export const fmtScore = (v) => {
  if (v === null || v === undefined) return "—";
  const n = Number(v);
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, "");
};
export const pad2 = (n) => String(n).padStart(2, "0");
