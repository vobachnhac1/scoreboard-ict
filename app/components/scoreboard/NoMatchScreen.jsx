import React, { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

/** Figma C1 – Chưa chọn trận đấu */
export default function NoMatchScreen({ t, onOpenList, onBack, labels = {} }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "F6") {
        e.preventDefault();
        onOpenList();
      } else if (e.key === "Escape") onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpenList, onBack]);
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-gray-900 text-white p-6 text-center">
      <p className="text-lg font-semibold" data-testid="scoreboard-no-match">{labels.title ? t(...labels.title) : t("scoreboard.doikhang.no_match_selected")}</p>
      <p className="max-w-md text-sm text-white/70">
        {labels.hint ? t(...labels.hint) : t("scoreboard.no_match_hint", "Bảng điểm cần mở từ Danh sách trận để biết trận, vận động viên và cấu hình. Chọn trận rồi bảng điểm sẽ mở lại.")}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" className="px-4 py-2 rounded bg-blue-600 hover:bg-blue-700" onClick={onOpenList}>
          {labels.open ? t(...labels.open) : t("scoreboard.open_match_list", "Mở danh sách trận")} <kbd className="ml-1 rounded bg-white/15 px-1.5 text-xs">F6</kbd>
        </button>
        <button type="button" className="px-4 py-2 rounded border border-white/30 hover:bg-white/10" onClick={onBack}>
          {t("scoreboard.back_to_management", "Về màn quản lý")} <kbd className="ml-1 rounded bg-white/15 px-1.5 text-xs">Esc</kbd>
        </button>
      </div>
    </div>
  );
}

/**
 * Figma C1 cho cả 3 môn: bảng điểm chỉ chạy khi mở từ Danh sách trận / lượt (location.state.matchData).
 * listUrl: nơi mở lại danh sách khi không có returnUrl.
 */
export function withMatchGuard(Board, listUrl, labels = {}) {
  return function MatchGuard(props) {
    const location = useLocation();
    const navigate = useNavigate();
    const { t } = useTranslation();
    if (!location.state?.matchData) {
      return (
        <NoMatchScreen
          t={t}
          labels={labels}
          onOpenList={() => navigate(location.state?.returnUrl || listUrl)}
          onBack={() => navigate("/")}
        />
      );
    }
    return <Board {...props} />;
  };
}
