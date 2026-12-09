import React from "react";
import { useTranslation } from "react-i18next";
import { cx, ui } from "../../../../../components/ui";
import { RefereeList } from "./ResultForm";

/** Bảng điểm chi tiết của 1 lượt Võ nhạc (7 GĐ: CM 30%, NT 30%, TH 30%, TTT 10%) – chỉ xem. */
export default function VonResultForm({ row, referrers = [] }) {
  const { t } = useTranslation();

  const scores = row?.scores || {};
  const j = (n) => Number(scores[`judge${n}`] || 0);
  const [j1, j2, j3, j4, j5, j6, j7] = [1, 2, 3, 4, 5, 6, 7].map(j);

  const avgCM = (j1 + j2) / 2;
  const avgNT = (j3 + j4) / 2;
  const avgTH = (j5 + j6) / 2;
  const totalCalc = avgCM * 0.3 + avgNT * 0.3 + avgTH * 0.3 + j7 * 0.1;
  const short = t("ui.matches.alloc.judge_short", "GĐ");

  const sections = [
    { label: t("competition_data_other.von_expertise"), weight: "30%", judges: [[1, j1], [2, j2]], avg: avgCM },
    { label: t("competition_data_other.von_artistry"), weight: "30%", judges: [[3, j3], [4, j4]], avg: avgNT },
    { label: t("competition_data_other.von_execution"), weight: "30%", judges: [[5, j5], [6, j6]], avg: avgTH },
    { label: t("competition_data_other.chief_referee"), weight: "10%", judges: [[7, j7]], avg: null },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        <div>
          <div className={cx("text-xs", ui.muted)}>{t("competition_data_other.match_code")}</div>
          <div className={cx("text-lg font-bold", ui.text)}>{row?.match_no}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className={cx("text-xs", ui.muted)}>{t("competition_data_other.match_content")}</div>
          <div className={cx("font-semibold", ui.text)}>{row?.match_name}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {sections.map((sec) => (
          <div key={sec.label} className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <div className="flex items-center justify-between gap-2">
              <span className={cx("text-sm font-semibold", ui.text)}>{sec.label}</span>
              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                {sec.weight}
              </span>
            </div>
            {sec.judges.map(([n, s]) => (
              <div key={n} className="flex items-center justify-between text-sm">
                <span className={ui.muted}>{short}{n}</span>
                <span className={cx("font-semibold tabular-nums", ui.text)}>{s.toFixed(2)}</span>
              </div>
            ))}
            {sec.avg != null && (
              <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-sm dark:border-slate-700">
                <span className={ui.muted}>{t("competition_data_other.average")}</span>
                <span className="font-bold tabular-nums text-blue-700 dark:text-blue-300">{sec.avg.toFixed(2)}</span>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-900 dark:bg-blue-950/40">
        <span className="text-sm font-semibold text-blue-800 dark:text-blue-300">{t("competition_data_other.official_final_result")}</span>
        <span className="font-score text-5xl font-bold tabular-nums text-blue-700 dark:text-blue-300">
          {Number(scores.total || totalCalc).toFixed(2)}
        </span>
      </div>

      <RefereeList referrers={referrers} />
    </div>
  );
}
