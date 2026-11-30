import React from "react";
import { useTranslation } from "react-i18next";
import { cx, Pill, SectionTitle, ui } from "../../../../../components/ui";

/** Danh sách hội đồng đã chấm (dùng chung cho kết quả Quyền & Võ nhạc) */
export const RefereeList = ({ referrers }) => {
  const { t } = useTranslation();
  if (!referrers || referrers.length === 0) return null;
  const label = (role) => {
    if (role.startsWith("r")) return `${t("ui.matches.alloc.judge_short", "GĐ")}${role.substring(1)}`;
    if (role === "machine") return t("ui.matches.alloc.machine", "TT máy");
    if (role === "court") return t("ui.matches.alloc.court", "TT sân");
    return role;
  };
  return (
    <section className="flex flex-col gap-2">
      <SectionTitle title={t("competition_data_other.form_referee_council")} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {referrers.map((ref, idx) => (
          <div key={`ref-${idx}`} className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700">
            <div className={cx("text-xs", ui.muted)}>{label(ref.role)}</div>
            <div className={cx("truncate text-sm font-semibold", ui.text)}>{ref.full_name}</div>
          </div>
        ))}
      </div>
    </section>
  );
};

/** Bảng điểm chi tiết của 1 lượt Quyền (chỉ xem). */
export default function ResultForm({ row, soGiamDinh = 5, referrers = [] }) {
  const { t } = useTranslation();

  const scores = row?.scores || {};
  const currentTotalJudges = soGiamDinh || 5;
  const judgeScores = [];
  for (let j = 1; j <= currentTotalJudges; j++) {
    judgeScores.push(Number(scores[`judge${j}`] || 0));
  }

  const minScore = Math.min(...judgeScores);
  const maxScore = Math.max(...judgeScores);
  const totalCalc = judgeScores.reduce((a, b) => a + b, 0) - (currentTotalJudges === 5 ? minScore + maxScore : 0);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        <div>
          <div className={cx("text-xs", ui.muted)}>{t("competition_data_other.match_code")}</div>
          <div className={cx("text-lg font-bold", ui.text)}>{row?.match_no}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className={cx("text-xs", ui.muted)}>{t("competition_data_other.referee_team")}</div>
          <div className={cx("font-semibold", ui.text)}>
            {t("competition_data_other.score_determination")} ({currentTotalJudges} {t("competition_data_other.form_judge")})
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-12">
        <div className="flex flex-col gap-2 md:col-span-7">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {judgeScores.map((score, i) => {
              let isExcluded = false;
              if (currentTotalJudges === 5) {
                if (score === minScore && !judgeScores.slice(0, i).includes(minScore)) isExcluded = true;
                else if (score === maxScore && !judgeScores.slice(0, i).includes(maxScore)) isExcluded = true;
              }
              return (
                <div
                  key={i}
                  className={cx(
                    "rounded-lg border px-3 py-2",
                    isExcluded
                      ? "border-dashed border-slate-300 bg-slate-50 dark:border-slate-600 dark:bg-slate-900/40"
                      : "border-slate-200 dark:border-slate-700"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={cx("text-xs", ui.muted)}>{t("ui.matches.alloc.judge_short", "GĐ")}{i + 1}</span>
                    {isExcluded && <Pill tone="slate">{t("competition_data_other.excluded")}</Pill>}
                  </div>
                  <div className={cx("text-lg font-bold tabular-nums", isExcluded ? "text-slate-400 line-through" : ui.text)}>
                    {score.toFixed(2)}
                  </div>
                </div>
              );
            })}
          </div>
          {currentTotalJudges === 5 && <p className={cx("text-xs", ui.muted)}>* {t("competition_data_other.auto_exclude_note")}</p>}
        </div>

        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-900 dark:bg-blue-950/40 md:col-span-5">
          <div className="text-sm font-semibold text-blue-800 dark:text-blue-300">{t("competition_data_other.total_score")}</div>
          <div className="font-score text-5xl font-bold tabular-nums text-blue-700 dark:text-blue-300">
            {Number(scores.total ?? totalCalc).toFixed(2)}
          </div>
        </div>
      </div>

      <RefereeList referrers={referrers} />
    </div>
  );
}
