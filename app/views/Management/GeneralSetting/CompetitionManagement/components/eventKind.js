/**
 * Hàm dùng chung cho màn "Giải & nội dung": nhận diện loại nội dung từ tên sheet / dòng tiêu đề.
 * Quy tắc định tuyến giữ nguyên như cũ: sheet bắt đầu bằng "DK" hoặc "HC" → trang chi tiết đối kháng,
 * còn lại → trang chi tiết quyền / võ nhạc.
 */

/** Mã định dạng Excel được hỗ trợ khi nhập (ô A1 của sheet) */
export const SUPPORTED_SHEET_CODES = ["DK", "DOL", "SOL", "TUV", "DAL", "VON", "REF"];

/** Nội dung tạo tự động (sơ đồ knockout) */
export const isAutoSheet = (sheetName = "") => sheetName.startsWith("HC_AUTO") || sheetName.startsWith("HC");

/** Nội dung đối kháng → trang chi tiết đối kháng (giữ đúng logic định tuyến cũ) */
export const isCombatSheet = (sheetName = "") => sheetName.startsWith("DK") || sheetName.startsWith("HC");

/** Đường dẫn trang chi tiết của một nội dung đã lưu */
export const getEventDetailPath = (item) =>
  isCombatSheet(item?.sheet_name || "")
    ? `/management/competition-data/${item.id}`
    : `/management/competition-data-other/${item.id}`;

/** Mã ở ô đầu tiên của dòng tiêu đề (DK, SOL, VON…) */
export const getHeaderCode = (rows) => {
  const v = Array.isArray(rows) && Array.isArray(rows[0]) ? rows[0][0] : null;
  return v === null || v === undefined ? "" : String(v).trim();
};

/**
 * Loại nội dung: 'DK' (Đối kháng) | 'QUYEN' (Quyền) | 'VONHAC' (Võ nhạc).
 * Khớp với EVENT_TYPE_TONE của bộ giao diện.
 */
export const getEventKind = (sheetName = "", rows = null) => {
  if (isCombatSheet(sheetName)) return "DK";
  const code = getHeaderCode(rows);
  if (sheetName.startsWith("VON") || code === "VON") return "VONHAC";
  return "QUYEN";
};

/** Nhãn hiển thị của loại nội dung */
export const getEventKindLabel = (kind, t) =>
  ({
    DK: t("ui.competition.kind_dk", "Đối kháng"),
    QUYEN: t("ui.competition.kind_quyen", "Quyền"),
    VONHAC: t("ui.competition.kind_vonhac", "Võ nhạc"),
    REF: t("ui.competition.kind_ref", "Trọng tài"),
  }[kind] || kind);

/**
 * Mã định dạng dùng khi nhập (giống nhánh xử lý cũ): HC theo tên sheet, còn lại theo ô A1.
 * Trả về null nếu không hỗ trợ.
 */
export const detectImportCode = (sheetName = "", rows = []) => {
  if (sheetName.startsWith("HC")) return "HC";
  const code = getHeaderCode(rows);
  return SUPPORTED_SHEET_CODES.includes(code) ? code : null;
};

/** Loại nội dung suy ra từ mã nhập */
export const kindFromImportCode = (code, sheetName = "") => {
  if (code === "REF") return "REF";
  if (code === "DK" || code === "HC") return "DK";
  if (code === "VON") return "VONHAC";
  if (code) return "QUYEN";
  return getEventKind(sheetName);
};

const isBlank = (v) => v === null || v === undefined || String(v).trim() === "";

/**
 * Kiểm tra nhanh 1 dòng dữ liệu (không bắt buộc, chỉ để cảnh báo):
 * trả về true nếu dòng trống hoặc thiếu cột tên cơ bản theo định dạng.
 */
export const isRowMissingBasics = (code, row) => {
  if (!Array.isArray(row) || row.every(isBlank)) return true;
  switch (code) {
    case "DK":
      return isBlank(row[3]) || isBlank(row[6]);
    case "DOL":
    case "SOL":
    case "TUV":
    case "DAL":
      return isBlank(row[2]);
    case "REF":
      return isBlank(row[1]);
    default:
      return false;
  }
};
