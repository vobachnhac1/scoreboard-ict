import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ControlButton } from "../../components/scoreboard";
import WinnerDialog from "./components/WinnerDialog";

const REASON_IDS = ["win_by_points", "win_absolute", "win_forfeit", "win_draw"];

/**
 * Bước 2 / nút THẮNG – công bố người thắng và chọn lý do.
 * "Quay lại" → btnReturnWinner, "Xác nhận & Kết thúc" → btnConfirmWinner(lý do).
 */
const WinnerAnnouncementModal = ({
  showWinnerAnnouncementModal,
  announcedWinner,
  btnReturnWinner,
  btnConfirmWinner,
  redScore = 0,
  blueScore = 0,
  matchInfo = {},
}) => {
  const { t } = useTranslation();
  const [winReason, setWinReason] = useState("win_by_points");

  useEffect(() => {
    if (showWinnerAnnouncementModal) {
      setWinReason("win_by_points");
    }
  }, [showWinnerAnnouncementModal]);

  if (!showWinnerAnnouncementModal || !announcedWinner) return null;

  const team = announcedWinner.team;
  const winnerUnit = announcedWinner.matchTeamName || announcedWinner.teamName;
  const reasons = REASON_IDS.map((id) => ({ id, label: t(`scoreboard.doikhang.${id}`) }));
  const meta = [
    matchInfo.match_no ? `${t("scoreboard.doikhang.match_no")} ${matchInfo.match_no}` : null,
    matchInfo.ten_mon_thi,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <WinnerDialog
      titleId="dk-winner-announce-title"
      title={t("scoreboard.doikhang.winner_announcement_title")}
      meta={meta}
      matchInfo={matchInfo}
      redScore={redScore}
      blueScore={blueScore}
      names={team === "red" ? { red: announcedWinner.name } : { blue: announcedWinner.name }}
      units={team === "red" ? { red: winnerUnit } : { blue: winnerUnit }}
      selectedTeam={team}
      reasons={reasons}
      reason={winReason}
      onReason={setWinReason}
      actions={
        <>
          <ControlButton size="lg" label={t("scoreboard.doikhang.winner_announcement_back")} onClick={btnReturnWinner} />
          <ControlButton
            size="lg"
            variant="primary"
            label={t("scoreboard.doikhang.winner_announcement_confirm")}
            onClick={() => btnConfirmWinner(winReason)}
          />
        </>
      }
    />
  );
};

export default WinnerAnnouncementModal;
