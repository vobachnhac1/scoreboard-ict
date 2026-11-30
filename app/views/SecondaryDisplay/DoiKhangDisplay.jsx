import React from "react";
import { useTranslation } from "react-i18next";
import {
  ScoreboardFrame,
  ScoreboardHeader,
  HeaderChip,
  TimerDisplay,
  getScoreboardBackground,
} from "../../components/scoreboard";
import {
  SidePanel,
  PenaltyPanel,
  DoiKhangStatusBanner,
  formatTenths,
  getRoundChipLabel,
} from "../BangDiemDoiKhang/components/DoiKhangBoard";
import { formatMatchName } from "../../utils/nameFormatter";

const cx = (...c) => c.filter(Boolean).join(" ");

/**
 * DoiKhangDisplay – màn hình phụ (máy chiếu) Đối kháng, 1920×1080.
 * Cùng khung với bảng điểm chính nhưng chữ/số to hơn, không có thanh điều khiển / dải trạng thái.
 * Khi có băng thông báo (nghỉ / y tế / tạm dừng) khu vực điểm mờ phía sau.
 */
export default function DoiKhangDisplay({
  matchInfo,
  redScore,
  blueScore,
  timeLeft,
  currentRound,
  isRunning,
  isBreakTime,
  breakTimeLeft,
  isMedicalTime,
  medicalTimeLeft = 0,
  medicalTeam = null,
  ready = true,
  pauseMatch = false,
  lsLogo = [],
  flashingRefs = { red: {}, blue: {} },
  remindRed = 0,
  remindBlue = 0,
  warnRed = 0,
  warnBlue = 0,
  kickRed = 0,
  kickBlue = 0,
  medicalRed = 0,
  medicalBlue = 0,
  buttonPermissions = {},
  configSystem,
  announcedWinner = null,
}) {
  const { t } = useTranslation();
  const currentConfig = configSystem || matchInfo?.config_system || {};
  const soHiep = matchInfo?.so_hiep || 3;
  const round = currentRound || 1;

  // Giữ điều kiện hiển thị cũ của màn hình phụ (y tế ưu tiên)
  const bannerMode = isMedicalTime
    ? "medical"
    : isBreakTime
      ? "break"
      : !pauseMatch && !isRunning && !ready
        ? "paused"
        : null;

  const shownTime = formatTenths(isBreakTime ? breakTimeLeft : timeLeft);
  const redName = formatMatchName(matchInfo?.red?.name, t) || t("doikhang_display.red_athlete");
  const blueName = formatMatchName(matchInfo?.blue?.name, t) || t("doikhang_display.blue_athlete");
  const subtitle = [
    matchInfo?.ten_mon_thi,
    matchInfo?.match_type,
    matchInfo?.match_weight,
    matchInfo?.match_no ? `${t("scoreboard.doikhang.match_no")} ${matchInfo.match_no}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const grid = (side) => ({
    rows: matchInfo?.he_diem || 2,
    cols: matchInfo?.so_giam_dinh || 3,
    flashing: (flashingRefs && flashingRefs[side]) || {},
  });

  return (
    <div className="fixed inset-0 z-0">
      <ScoreboardFrame className="gap-5 px-10 pb-10 pt-6" style={getScoreboardBackground(currentConfig, "doikhang")}>
        <ScoreboardHeader
          size="lg"
          logos={lsLogo}
          title={matchInfo?.ten_giai_dau}
          subtitle={subtitle}
          titleColor={currentConfig.header_title_color_doikhang || "#FBBF24"}
          subtitleColor={currentConfig.header_desc_color_doikhang || undefined}
          right={
            <HeaderChip accent className="px-5 py-3">
              {getRoundChipLabel(t, round, soHiep)}
            </HeaderChip>
          }
        />

        <main className={cx("flex min-h-0 flex-1 gap-6 transition-opacity", bannerMode && "opacity-[0.35]")}>
          <SidePanel
            size="lg"
            side="red"
            name={redName}
            unit={matchInfo?.red?.unit || ""}
            country={matchInfo?.red?.country}
            score={redScore}
            isWinner={announcedWinner?.team === "red"}
            grid={grid("red")}
          />

          <section aria-label={t("ui.doikhang.time_and_fouls", "Thời gian và lỗi")} className="flex w-[420px] shrink-0 flex-col gap-4">
            <TimerDisplay
              className="rounded-3xl"
              label={
                isBreakTime
                  ? t("scoreboard.doikhang.break_time_banner")
                  : t("ui.doikhang.time", "Thời gian").toUpperCase()
              }
              main={shownTime.main}
              decimal={shownTime.decimal}
            />
            <PenaltyPanel
              className="rounded-3xl"
              buttonPermissions={buttonPermissions}
              values={{ remindRed, remindBlue, warnRed, warnBlue, kickRed, kickBlue, medicalRed, medicalBlue }}
            />
          </section>

          <SidePanel
            size="lg"
            side="blue"
            name={blueName}
            unit={matchInfo?.blue?.unit || ""}
            country={matchInfo?.blue?.country}
            score={blueScore}
            isWinner={announcedWinner?.team === "blue"}
            grid={grid("blue")}
          />
        </main>

        <DoiKhangStatusBanner
          mode={bannerMode}
          currentRound={round}
          soHiep={soHiep}
          breakTimeLeft={breakTimeLeft}
          medicalTimeLeft={medicalTimeLeft}
          timeLeft={timeLeft}
          medicalTeam={medicalTeam}
          medicalName={medicalTeam === "red" ? redName : blueName}
        />
      </ScoreboardFrame>
    </div>
  );
}
