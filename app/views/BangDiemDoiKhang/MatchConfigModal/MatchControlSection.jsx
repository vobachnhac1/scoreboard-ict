import React from "react";
import { useTranslation } from "react-i18next";
import { Btn, Field, SectionTitle, ui, cx } from "../../../components/ui";

/**
 * Section: Điều khiển trận đấu – chỉnh hiệp hiện tại, thời gian còn lại, nhảy nhanh
 */
const MatchControlSection = ({
  currentRound,
  setCurrentRound,
  timeLeft,
  setTimeLeft,
  totalRounds,
  roundDuration,
}) => {
  const { t } = useTranslation();

  const jumpToStart = () => {
    setTimeLeft(roundDuration * 10);
  };

  const jumpToMiddle = () => {
    setTimeLeft(Math.floor((roundDuration * 10) / 2));
  };

  const jumpToEnd = () => {
    setTimeLeft(10);
  };

  const pauseTimer = () => {
    // Giữ nguyên thời gian hiện tại
    setTimeLeft(timeLeft);
  };

  return (
    <section className="flex flex-col gap-3">
      <SectionTitle title={t("scoreboard.doikhang.match_control_title")} />
      <div className="grid grid-cols-2 gap-4">
        <Field label={t("scoreboard.doikhang.match_control_current_round")} htmlFor="dk-cfg-current-round" hint={`1 – ${totalRounds}`}>
          <input
            id="dk-cfg-current-round"
            type="number"
            min="1"
            max={totalRounds}
            value={currentRound}
            onChange={(e) => setCurrentRound(parseInt(e.target.value) || 1)}
            className={cx(ui.input, "font-semibold tabular-nums")}
          />
        </Field>
        <Field label={t("scoreboard.doikhang.match_control_time_left")} htmlFor="dk-cfg-time-left" hint={`0 – ${roundDuration}`}>
          <input
            id="dk-cfg-time-left"
            type="number"
            min="0"
            max={roundDuration}
            value={timeLeft / 10}
            onChange={(e) => setTimeLeft(parseInt(e.target.value * 10) || 0)}
            className={cx(ui.input, "font-semibold tabular-nums")}
          />
        </Field>
      </div>
      <div>
        <p className={cx("mb-2 text-sm font-semibold", ui.muted)}>{t("scoreboard.doikhang.match_control_quick_adjust")}</p>
        <div className="grid grid-cols-4 gap-2">
          <Btn size="sm" onClick={jumpToStart}>
            {t("scoreboard.doikhang.match_control_start_round")}
          </Btn>
          <Btn size="sm" onClick={jumpToMiddle}>
            {t("scoreboard.doikhang.match_control_mid_round")}
          </Btn>
          <Btn size="sm" onClick={jumpToEnd}>
            {t("scoreboard.doikhang.match_control_end_round")}
          </Btn>
          <Btn size="sm" onClick={pauseTimer}>
            {t("scoreboard.doikhang.match_control_pause")}
          </Btn>
        </div>
      </div>
    </section>
  );
};

export default MatchControlSection;
