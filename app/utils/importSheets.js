/**
 * Chuyển sheet Excel → bản ghi trận/đội. Logic thuần nằm ở server/shared/import-sheets.js (CommonJS)
 * để server dùng lại khi nạp gói "Giải trực tuyến" – file này chỉ re-export.
 */
import importSheets from "../../server/shared/import-sheets";

export const { TEAM_CODES, TEAM_SIZES, dkMatchesFromRows, teamsFromRows } = importSheets;
