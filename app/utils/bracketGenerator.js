/**
 * Bộ tạo sơ đồ thi đấu (Knockout) cho renderer.
 * Logic thuần nằm ở server/shared/bracket.js (CommonJS) để server dùng lại khi nạp gói "Giải trực tuyến"
 * – file này chỉ re-export, KHÔNG nhân bản logic.
 */
import bracket from "../../server/shared/bracket";

export const {
    generateBracketOrder,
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
} = bracket;
