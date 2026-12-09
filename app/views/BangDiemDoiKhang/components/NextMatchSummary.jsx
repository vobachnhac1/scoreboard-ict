import React from "react";
import { useTranslation } from "react-i18next";
import { formatMatchName } from "../../../utils/nameFormatter";

const two = (n) => String(n).padStart(2, "0");
export const formatClock = (d) => (d ? `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}` : "");

/**
 * Figma A6 "Chuyển sang trận sau" (58:722): nội dung hộp xác nhận mở trận kế tiếp.
 * Tóm tắt kết quả trận hiện tại (đã lưu lúc … / chưa lưu) và trận kế tiếp (hoặc "Đây là trận cuối").
 * Dùng làm `message` của hộp xác nhận chung (useConfirmModal → ConfirmModal).
 */
const NextMatchSummary = ({ matchNo, winner, reasonLabel, red, blue, redScore, blueScore, saved, savedAt, next }) => {
  const { t } = useTranslation();
  const winText = winner === "red" ? t("ui.matchlist.red_won", "Đỏ thắng") : t("ui.matchlist.blue_won", "Xanh thắng");
  const head = [`${t("scoreboard.doikhang.match_no", "Trận")} ${matchNo}`, winText, reasonLabel].filter(Boolean).join(" · ");
  const savedText = saved
    ? savedAt
      ? t("ui.doikhang.next_saved_at", { time: formatClock(savedAt), defaultValue: "Đã lưu lúc {{time}}" })
      : t("ui.doikhang.next_saved", "Đã lưu")
    : t("ui.doikhang.next_not_saved", "Chưa lưu kết quả");

  return (
    <div className="flex flex-col gap-3 whitespace-normal">
      <div className="rounded-lg bg-slate-100 px-4 py-3 dark:bg-slate-700/60">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="min-w-0 flex-1 truncate">{head}</span>
          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono">
            <span className={`h-2 w-2 rounded-full ${saved ? "bg-emerald-500" : "bg-amber-500"}`} aria-hidden="true" />
            {savedText}
          </span>
        </div>
        <div className="mt-2 flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <div className="mb-1 h-1 w-8 bg-red-600" />
            <div className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">{red?.name || "-"}</div>
            <div className="truncate text-xs text-slate-500 dark:text-slate-400">{red?.unit || ""}</div>
          </div>
          <div className="shrink-0 text-3xl font-bold tabular-nums text-amber-500">
            {redScore} – {blueScore}
          </div>
          <div className="flex min-w-0 flex-1 flex-col items-end text-right">
            <div className="mb-1 h-1 w-8 bg-blue-600" />
            <div className="w-full truncate text-base font-semibold text-slate-900 dark:text-slate-100">{blue?.name || "-"}</div>
            <div className="w-full truncate text-xs text-slate-500 dark:text-slate-400">{blue?.unit || ""}</div>
          </div>
        </div>
      </div>
      {next ? (
        <div className="flex flex-wrap items-baseline gap-x-3 text-sm">
          <span className="text-slate-500 dark:text-slate-400">{t("ui.doikhang.next_label", "Tiếp theo")}</span>
          <span className="text-slate-900 dark:text-slate-100">
            {`${t("scoreboard.doikhang.match_no", "Trận")} ${next.no} · ${formatMatchName(next.red, t) || "-"}${next.redUnit ? ` (${next.redUnit})` : ""} – ${formatMatchName(next.blue, t) || "-"}${next.blueUnit ? ` (${next.blueUnit})` : ""}`}
          </span>
        </div>
      ) : (
        <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
          {t("ui.doikhang.last_match_notice", "Đây là trận cuối của nội dung này.")}
        </div>
      )}
    </div>
  );
};

export default NextMatchSummary;
