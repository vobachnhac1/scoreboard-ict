import React from "react";
import { useTranslation } from "react-i18next";
import { SectionTitle, Stat, ui, cx } from "../../../components/ui";

/**
 * Section: Thông tin trận đấu (Hệ điểm, Số giám định, Tổng số hiệp) – chỉ đọc
 */
const MatchInfoSection = ({ matchInfo }) => {
  const { t } = useTranslation();
  const soHiep = matchInfo.so_hiep || 3;
  const soHiepPhu = matchInfo.so_hiep_phu || 0;

  return (
    <section className="flex flex-col gap-3">
      <SectionTitle
        title={t("scoreboard.doikhang.match_info_title")}
        description={t("scoreboard.doikhang.match_info_from_config")}
      />
      <div className={cx("grid grid-cols-3 gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700", "bg-slate-50 dark:bg-slate-900/40")}>
        <Stat
          label={t("scoreboard.doikhang.match_info_score_system")}
          value={`${t("scoreboard.doikhang.match_info_score_system")} ${matchInfo.he_diem || "2"}`}
        />
        <Stat
          label={t("scoreboard.doikhang.match_info_referees")}
          value={`${matchInfo.so_giam_dinh || "3"} ${t("scoreboard.doikhang.match_info_referees_short")}`}
        />
        <div className="min-w-[88px]">
          <div className={cx("text-2xl font-extrabold leading-tight", ui.text)}>
            {soHiep + soHiepPhu} {t("scoreboard.doikhang.match_info_rounds")}
          </div>
          <div className={cx("text-[13px]", ui.muted)}>
            {t("scoreboard.doikhang.match_info_total_rounds")} · {soHiep} {t("scoreboard.doikhang.match_info_main_rounds")} + {soHiepPhu}{" "}
            {t("scoreboard.doikhang.match_info_extra_rounds")}
          </div>
        </div>
      </div>
    </section>
  );
};

export default MatchInfoSection;
