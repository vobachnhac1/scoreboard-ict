import React from "react";
import { useTranslation } from "react-i18next";
import { ControlButton } from "../../components/scoreboard";
import WinnerDialog from "./components/WinnerDialog";

/**
 * Bước 1 – Hoà điểm khi "Kết thúc": chọn bên thắng.
 * Bấm thẻ ĐỎ/XANH → handleWinner(team, true) như trước.
 */
const WinnerSelectionModal = ({
  showWinnerModal,
  setShowWinnerModal,
  redScore,
  blueScore,
  matchInfo,
  handleWinner,
  setIsFinishingMatch,
}) => {
  const { t } = useTranslation();

  if (!showWinnerModal) return null;

  return (
    <WinnerDialog
      titleId="dk-winner-select-title"
      title={t("scoreboard.doikhang.winner_modal_title")}
      meta={`${t("scoreboard.doikhang.winner_modal_score")}: ${redScore} – ${blueScore}`}
      description={t("scoreboard.doikhang.winner_modal_select")}
      matchInfo={matchInfo}
      redScore={redScore}
      blueScore={blueScore}
      onSelectTeam={(team) => handleWinner(team, true)}
      actions={
        <ControlButton
          size="lg"
          label={t("scoreboard.doikhang.winner_modal_cancel")}
          onClick={() => {
            setShowWinnerModal(false);
            setIsFinishingMatch(false); // Reset state khi hủy
          }}
        />
      }
    />
  );
};

export default WinnerSelectionModal;
