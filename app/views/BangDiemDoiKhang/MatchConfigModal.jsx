import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { XMarkIcon } from "@heroicons/react/24/outline";
import { Btn, IconBtn, Tabs, ui, cx } from "../../components/ui";
import MatchInfoSection from "./MatchConfigModal/MatchInfoSection";
import MatchControlSection from "./MatchConfigModal/MatchControlSection";
import TimeConfigSection from "./MatchConfigModal/TimeConfigSection";
import ButtonPermissionsSection from "./MatchConfigModal/ButtonPermissionsSection";

/**
 * Modal Cấu hình trận đấu – 3 tab: Thông tin & thời gian · Điều khiển trận · Nút hiển thị.
 * "Lưu thay đổi" gọi saveButtonPermissions() như trước.
 */
const MatchConfigModal = ({
  showConfigModal,
  setShowConfigModal,
  matchInfo,
  setMatchInfo,
  buttonPermissions,
  setButtonPermissions,
  disableRedButtons,
  setDisableRedButtons,
  disableBlueButtons,
  setDisableBlueButtons,
  saveButtonPermissions,
  currentRound,
  setCurrentRound,
  timeLeft,
  setTimeLeft,
  totalRounds,
  roundDuration,
  keyboardMode,
}) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState("info");
  if (!showConfigModal) return null;

  const tabs = [
    { key: "info", label: t("ui.doikhang.cfg_tab_info", "Thông tin & thời gian") },
    { key: "control", label: t("scoreboard.doikhang.match_control") },
    { key: "buttons", label: t("scoreboard.doikhang.button_permissions") },
  ];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-4 sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dk-config-title"
        className={cx("flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl shadow-2xl", ui.card)}
      >
        <div className="flex items-start gap-3 px-6 pt-5">
          <div className="min-w-0 flex-1">
            <h2 id="dk-config-title" className={cx("text-lg font-bold", ui.text)}>
              {t("scoreboard.doikhang.match_config")}
            </h2>
            <p className={cx("mt-0.5 text-sm", ui.muted)}>{t("scoreboard.doikhang.setup_parameters")}</p>
          </div>
          <IconBtn icon={XMarkIcon} label={t("scoreboard.doikhang.modal_cancel")} onClick={() => setShowConfigModal(false)} />
        </div>

        <Tabs items={tabs} value={tab} onChange={setTab} className="mt-3 px-6" />

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {tab === "info" && (
            <div className="flex flex-col gap-6">
              <MatchInfoSection matchInfo={matchInfo} />
              <TimeConfigSection matchInfo={matchInfo} setMatchInfo={setMatchInfo} />
            </div>
          )}
          {tab === "control" && (
            <MatchControlSection
              currentRound={currentRound}
              setCurrentRound={setCurrentRound}
              timeLeft={timeLeft}
              setTimeLeft={setTimeLeft}
              totalRounds={totalRounds}
              roundDuration={roundDuration}
            />
          )}
          {tab === "buttons" && (
            <ButtonPermissionsSection
              buttonPermissions={buttonPermissions}
              setButtonPermissions={setButtonPermissions}
              disableRedButtons={disableRedButtons}
              setDisableRedButtons={setDisableRedButtons}
              disableBlueButtons={disableBlueButtons}
              setDisableBlueButtons={setDisableBlueButtons}
              keyboardMode={keyboardMode}
            />
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-6 py-4 dark:border-slate-700">
          <Btn onClick={() => setShowConfigModal(false)}>{t("scoreboard.doikhang.modal_cancel")}</Btn>
          <Btn
            variant="primary"
            onClick={async () => {
              const saved = await saveButtonPermissions();
              if (saved) setShowConfigModal(false);
            }}
          >
            {t("scoreboard.doikhang.modal_save_changes")}
          </Btn>
        </div>
      </div>
    </div>
  );
};

export default MatchConfigModal;
