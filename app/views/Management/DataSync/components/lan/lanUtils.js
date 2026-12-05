/**
 * Figma S1 · Gửi & duyệt dữ liệu qua mạng nội bộ – các hàm dùng chung (không phụ thuộc React).
 */

export const QUYEN_CODES = ["DOL", "DAL", "SOL", "TUV"];

const parseList = (v) => {
  if (Array.isArray(v)) return v;
  if (typeof v !== "string") return null;
  try {
    const x = JSON.parse(v);
    return Array.isArray(x) ? x : null;
  } catch (e) {
    return null;
  }
};

/** Loại nội dung của 1 bản ghi competition_dk: DK | QUYEN | VON | null */
export function contentKind(rec) {
  if (!rec) return null;
  const list = parseList(rec.data);
  const code = String(rec.file_type || (list && Array.isArray(list[0]) ? list[0][0] : "") || "").toUpperCase();
  if (code === "DK") return "DK";
  if (code === "VON") return "VON";
  if (QUYEN_CODES.includes(code)) return "QUYEN";
  return null;
}

export const kindLabel = (t, k) =>
  k === "DK" ? t("ui.lan.kind_dk", "Đối kháng") : k === "VON" ? t("ui.lan.kind_von", "Võ nhạc") : k === "QUYEN" ? t("ui.lan.kind_quyen", "Quyền") : "";

/** Số mục (trận Đối kháng / lượt Quyền – Võ nhạc) của 1 bản ghi competition_dk: dòng có số thứ tự */
export function entryCount(rec) {
  const list = parseList(rec?.data);
  if (!list) return null;
  return list.slice(1).filter((r) => Array.isArray(r) && r[0] != null && r[0] !== "").length;
}

/** Số VĐV (dòng có tên) */
export function athleteCount(rec) {
  const list = parseList(rec?.data);
  if (!list) return null;
  const nameCol = 2;
  return list.slice(1).filter((r) => Array.isArray(r) && r[nameCol]).length;
}

const fmtTime = (v) => {
  if (!v) return "";
  const d = new Date(String(v).includes("T") || String(v).endsWith("Z") ? v : String(v).replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
};
export { fmtTime };

/** Tên + mô tả ngắn của 1 bản ghi (nhận hoặc trên máy) theo bảng */
export function describe(t, table, rec) {
  if (!rec) return { name: "", line: "", sub: "" };
  if (table === "competition_dk") {
    const k = contentKind(rec);
    const n = entryCount(rec);
    const unit = k === "DK" ? t("ui.lan.unit_match", "trận") : t("ui.lan.unit_turn", "lượt");
    const parts = [kindLabel(t, k) || rec.file_type || ""];
    if (k === "DK") {
      const a = athleteCount(rec);
      if (a != null) parts.push(`${a} ${t("ui.lan.unit_athlete", "VĐV")}`);
    }
    if (n != null) parts.push(`${n} ${unit}`);
    const at = fmtTime(rec.updated_at || rec.created_at);
    return {
      name: rec.sheet_name || rec.file_name || `#${rec.id ?? ""}`,
      line: parts.filter(Boolean).join(" · "),
      sub: at ? t("ui.lan.updated_at", { time: at, defaultValue: "Cập nhật {{time}}" }) : rec.file_name || "",
    };
  }
  if (table === "competition_match_team") {
    const no = rec.match_no != null && rec.match_no !== "" ? (Number.isFinite(Number(rec.match_no)) ? String(Number(rec.match_no)) : String(rec.match_no)) : null;
    const status = { WAI: t("ui.lan.ms_wai", "Chưa thi"), IN: t("ui.lan.ms_in", "Đang thi"), FIN: t("ui.lan.ms_fin", "Đã thi") }[rec.match_status] || rec.match_status || "";
    return {
      name: [rec._dk_sheet_name, no ? t("ui.lan.turn_no", { n: no, defaultValue: "lượt {{n}}" }) : null].filter(Boolean).join(" · ") || `#${rec.id ?? ""}`,
      line: [rec.match_name, rec.team_name].filter(Boolean).join(" · "),
      sub: status,
    };
  }
  const vals = Object.entries(rec).filter(([k, v]) => k !== "id" && v != null && typeof v !== "object");
  return { name: String(vals[0]?.[1] ?? `#${rec.id ?? ""}`), line: vals.slice(1, 3).map(([, v]) => v).join(" · "), sub: "" };
}

/** So sánh dữ liệu 2 bản ghi competition_dk → số dòng khác nhau (null nếu không so được) */
export function diffRowCount(a, b) {
  const la = parseList(a?.data);
  const lb = parseList(b?.data);
  if (!la || !lb) return null;
  const n = Math.max(la.length, lb.length);
  let d = 0;
  for (let i = 1; i < n; i++) if (JSON.stringify(la[i] ?? null) !== JSON.stringify(lb[i] ?? null)) d++;
  return d;
}

/**
 * Gợi ý cách xử lý cho bản ghi competition_dk nhận về (khi máy chủ chưa lưu cách xử lý):
 * cùng tên + cùng loại → Cập nhật vào nội dung đó (Giống hệt → Bỏ qua); cùng tên khác loại → Cần chọn lại.
 */
export function suggestMapping(staging, localList) {
  if (staging.table_name !== "competition_dk" || staging.meta?.type === "partial_rows") return null;
  const inc = staging.record_data || {};
  const same = (localList || []).filter((r) => r.sheet_name === inc.sheet_name);
  if (!same.length) return { action: "insert", mapping_to_id: null };
  const k = contentKind(inc);
  const target = same.find((r) => contentKind(r) === k) || same[0];
  if (contentKind(target) === k && diffRowCount(inc, target) === 0) return { action: "skip", mapping_to_id: target.id, identical: true };
  return { action: "update", mapping_to_id: target.id };
}

/** Trạng thái hiển thị của 1 dòng: insert | update | skip | choose (cần chọn lại) */
export function rowState(staging, mapping, localList) {
  const m = mapping || { action: "insert" };
  if (m.action === "skip") return "skip";
  if (m.action === "update") {
    if (staging.table_name === "competition_dk") {
      const target = (localList || []).find((r) => r.id === m.mapping_to_id);
      if (!target && staging.meta?.type !== "partial_rows") return "choose";
      if (target && contentKind(target) && contentKind(staging.record_data) && contentKind(target) !== contentKind(staging.record_data)) return "choose";
    }
    return "update";
  }
  // Đội/lượt Quyền – Võ nhạc: máy chủ chỉ cập nhật kết quả cho đội đã có
  if (staging.table_name === "competition_match_team") return "update";
  return "insert";
}

export const STATE_TONE = {
  insert: "bg-status-success",
  update: "bg-ws-primary",
  skip: "bg-slate-400",
  choose: "bg-status-danger",
};

export const stateLabel = (t, s) =>
  ({
    insert: t("ui.lan.st_insert", "Thêm mới"),
    update: t("ui.lan.st_update", "Cập nhật"),
    skip: t("ui.lan.st_skip", "Bỏ qua"),
    choose: t("ui.lan.st_choose", "Cần chọn lại"),
  })[s];

/** Nhóm dữ liệu khi gửi toàn bộ (Figma S1b) */
export const SEND_GROUPS = [
  { key: "dk", label: "Danh sách nội dung và trận", unit: "nội dung", tables: ["competition_dk", "competition_match", "competition_match_history"] },
  { key: "team", label: "Lượt thi Quyền / Võ nhạc", unit: "lượt", tables: ["competition_match_team", "competition_match_team_athlete", "competition_match_team_history"] },
];

export function groupOfTable(table) {
  return SEND_GROUPS.find((g) => g.tables.includes(table))?.key || "other";
}
