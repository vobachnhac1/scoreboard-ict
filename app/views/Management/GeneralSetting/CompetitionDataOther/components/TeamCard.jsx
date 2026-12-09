import React from "react";
import { useTranslation } from "react-i18next";
import { cx, EVENT_TYPE_TONE, Pill, ui } from "../../../../../components/ui";
import RowActions from "../../CompetitionDataDetail/components/shared/RowActions";
import { StatusPill } from "../../CompetitionDataDetail/components/shared/MatchListParts";

export const TYPE_LABEL_KEYS = {
  DOL: "competition_data_other.type_doi_luyen",
  SOL: "competition_data_other.type_song_luyen",
  TUV: "competition_data_other.type_tu_ve",
  DAL: "competition_data_other.type_da_luyen",
  VON: "competition_data_other.type_vo_nhac",
};

export const TypePill = ({ type }) => {
  const { t } = useTranslation();
  if (!type) return null;
  return (
    <Pill tone={type === "VON" ? EVENT_TYPE_TONE.VONHAC : EVENT_TYPE_TONE.QUYEN}>
      {TYPE_LABEL_KEYS[type] ? t(TYPE_LABEL_KEYS[type]) : type}
    </Pill>
  );
};

/** Thẻ gọn cho 1 lượt thi Quyền/Võ nhạc (chế độ xem lưới). Double-click = Cập nhật. */
export default function TeamCard({ row, actions, primaryKey, primaryVariant, onDoubleClick }) {
  const { t } = useTranslation();
  const athletes = row.athletes || [];

  return (
    <div className={cx(ui.card, "flex flex-col gap-3 p-4")} onDoubleClick={() => onDoubleClick(row)}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className={cx("font-bold", ui.text)}>
            {t("ui.matches.code", "Mã")} {row.match_no ?? "—"}
          </div>
          <div className={cx("truncate text-sm", ui.muted)}>{row.match_name || "—"}</div>
        </div>
        <StatusPill status={row.match_status || "WAI"} />
      </div>
      <div className="flex flex-col gap-1 border-y border-slate-100 py-3 dark:border-slate-700/70">
        <div className="flex items-center justify-between gap-2">
          <span className={cx("truncate font-semibold", ui.text)}>{row.team_name || "—"}</span>
          <TypePill type={row.match_type} />
        </div>
        <div className={cx("text-sm", ui.muted)}>
          {athletes.length > 0
            ? athletes.map((a) => a.athlete_name).filter(Boolean).join(", ")
            : t("competition_data_other.no_athletes")}
        </div>
        {row.match_status === "FIN" && row.scores?.total != null && row.scores?.total !== "" && (
          <div className={cx("mt-1 text-sm", ui.muted)}>
            {t("ui.matches.col_score", "Điểm")}: <b className={ui.text}>{row.scores.total}</b>
          </div>
        )}
      </div>
      <RowActions actions={actions} primaryKey={primaryKey} primaryVariant={primaryVariant} />
    </div>
  );
}
