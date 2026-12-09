import React from "react";
import { useTranslation } from "react-i18next";
import { formatMatchName } from "../../../../../utils/nameFormatter";
import { cx, ui } from "../../../../../components/ui";
import RowActions from "./shared/RowActions";
import { StatusPill } from "./shared/MatchListParts";

/** Thẻ gọn cho 1 trận (chế độ xem lưới). Double-click = Cập nhật. */
export default function MatchCard({ row, actions, primaryKey, primaryVariant, onDoubleClick }) {
  const { t } = useTranslation();
  const winner = (row.winner || "").toUpperCase();
  const finished = row.match_status === "FIN";

  const side = (name, unit, color, isWinner) => (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <div className={cx("truncate font-semibold", color)}>{formatMatchName(name, t) || "—"}</div>
        <div className={cx("truncate text-xs", ui.muted)}>{unit || "—"}</div>
      </div>
      {finished && isWinner && (
        <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
          {t("ui.matches.winner", "Thắng")}
        </span>
      )}
    </div>
  );

  return (
    <div className={cx(ui.card, "flex flex-col gap-3 p-4")} onDoubleClick={() => onDoubleClick(row)}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className={cx("font-bold", ui.text)}>
            {t("ui.matches.match", "Trận")} {row.data[0]}
          </div>
          {(row.data[1] || row.data[2]) && (
            <div className={cx("truncate text-xs", ui.muted)}>{[row.data[1], row.data[2]].filter(Boolean).join(" · ")}</div>
          )}
        </div>
        <StatusPill status={row.match_status} />
      </div>
      <div className="flex flex-col gap-2 border-y border-slate-100 py-3 dark:border-slate-700/70">
        {side(row.data[3], row.data[4], "text-red-700 dark:text-red-400", winner === "RED")}
        {side(row.data[6], row.data[7], "text-blue-700 dark:text-blue-400", winner === "BLUE")}
      </div>
      <RowActions actions={actions} primaryKey={primaryKey} primaryVariant={primaryVariant} />
    </div>
  );
}
