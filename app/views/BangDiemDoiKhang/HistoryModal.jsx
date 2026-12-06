import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUturnLeftIcon, ArrowUturnRightIcon, ClockIcon } from "@heroicons/react/24/outline";
import { Btn, Pill, FilterChips, EmptyState, Kbd, ui, cx } from "../../components/ui";
import { getActionTypeLabel } from "../../helpers/actionType";
import { getRoundLabel, getRoundChipLabel } from "./components/DoiKhangBoard";
import { withBodyPortal } from "../../components/scoreboard";

const TYPE_TONE = {
  score: "green",
  remind: "blue",
  warn: "amber",
  kick: "red",
  medical: "purple",
  winner: "purple",
  timer: "slate",
};

// Figma B1b: chỉ thao tác điểm/lỗi được hoàn tác; đồng hồ, y tế, tín hiệu GĐ… chỉ ghi để tra
export const UNDOABLE_TYPES = ["score", "remind", "warn", "kick"];

/** Thao tác điểm/lỗi mới nhất chưa hoàn tác (vào sau, ra trước) */
export const findUndoTarget = (list = []) =>
  list.find((a) => a && UNDOABLE_TYPES.includes(a.actionType) && !a.undone) || null;

/** Thao tác vừa gỡ gần nhất còn "Làm lại" được (mất khi có thao tác điểm/lỗi mới) */
export const findRedoTarget = (list = []) =>
  list.reduce(
    (best, a) => (a && a.undone && a.redoable && (!best || (a.undoSeq || 0) > (best.undoSeq || 0)) ? a : best),
    null
  );

const pad2 = (n) => String(n).padStart(2, "0");
/** Giờ thực "10:51:58" từ ISO timestamp */
const clockOf = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
};
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const pair = (a, b) => `${a ?? 0} / ${b ?? 0}`;

const SideCell = ({ team, t }) => {
  // Figma B1: vạch màu bên trái + tên bên (vạch trái không bo góc)
  if (team === "red")
    return (
      <span className="border-l-[3px] border-red-600 pl-2 font-medium text-ws-text">{t("scoreboard.doikhang.history_red")}</span>
    );
  if (team === "blue")
    return (
      <span className="border-l-[3px] border-blue-600 pl-2 font-medium text-ws-text">{t("scoreboard.doikhang.history_blue")}</span>
    );
  return <span className={ui.muted}>—</span>;
};

/**
 * Figma B1 / B1b – Lịch sử thao tác (F4): tóm tắt theo hiệp (trên) + nhật ký thao tác (dưới).
 * Hoàn tác (Ctrl Z) nằm ở thao tác điểm/lỗi mới nhất; Làm lại (Ctrl Y) ở thao tác vừa gỡ.
 */
const HistoryModal = ({
  showHistoryModal,
  setShowHistoryModal,
  actionHistory = [],
  undoLastAction,
  redoLastAction,
  historyNotice = null,
  matchInfo = {},
  redScore = 0,
  blueScore = 0,
  currentRound = 1,
  roundHistory = [],
  current = {},
}) => {
  const { t } = useTranslation();
  const [roundFilter, setRoundFilter] = useState("all");
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    if (showHistoryModal) setRoundFilter("all");
  }, [showHistoryModal]);

  // Figma B1b: thông báo ngắn "Đã hoàn tác: … · tỉ số x – y"
  useEffect(() => {
    if (!historyNotice) return undefined;
    setNotice(historyNotice);
    const id = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(id);
  }, [historyNotice]);

  const soHiep = matchInfo.so_hiep || 3;

  const roundsInLog = useMemo(
    () => Array.from(new Set(actionHistory.map((a) => a.round))).filter((r) => r != null).sort((a, b) => a - b),
    [actionHistory]
  );

  if (!showHistoryModal) return null;

  const close = () => setShowHistoryModal(false);
  const undoTarget = findUndoTarget(actionHistory);
  const redoTarget = findRedoTarget(actionHistory);

  // Figma B1: tóm tắt từng hiệp (không cộng dồn) + dòng Tổng.
  // roundHistory lưu số cộng dồn đến cuối hiệp → lấy hiệu giữa các hiệp; đòn chân / y tế đếm từ nhật ký.
  const live = actionHistory.filter((a) => !a.undone);
  const logSum = (type, team, round) =>
    live
      .filter((a) => a.actionType === type && a.team === team && Number(a.round) === Number(round))
      .reduce((s, a) => s + (type === "medical" ? 1 : num(a.applied ?? a.value)), 0);
  const cumOf = (r) => ({
    red: num(r?.red?.round?.score),
    blue: num(r?.blue?.round?.score),
    remindRed: num(r?.red?.round?.remind),
    remindBlue: num(r?.blue?.round?.remind),
    warnRed: num(r?.red?.round?.warn),
    warnBlue: num(r?.blue?.round?.warn),
  });
  const ZERO = cumOf(null);
  const rowFor = (key, name, now, prev, round, isLive) => ({
    key,
    name,
    live: isLive,
    red: now.red - prev.red,
    blue: now.blue - prev.blue,
    remind: pair(now.remindRed - prev.remindRed, now.remindBlue - prev.remindBlue),
    warn: pair(now.warnRed - prev.warnRed, now.warnBlue - prev.warnBlue),
    kick: pair(logSum("kick", "red", round), logSum("kick", "blue", round)),
    medical: pair(logSum("medical", "red", round), logSum("medical", "blue", round)),
  });
  const summaryRows = roundHistory.map((r, i) =>
    rowFor(`r-${i}`, getRoundLabel(t, r.round, soHiep), cumOf(r), i > 0 ? cumOf(roundHistory[i - 1]) : ZERO, r.round, false)
  );
  if (!roundHistory.some((r) => r.round === currentRound)) {
    const nowCum = {
      red: num(redScore),
      blue: num(blueScore),
      remindRed: num(current.remindRed),
      remindBlue: num(current.remindBlue),
      warnRed: num(current.warnRed),
      warnBlue: num(current.warnBlue),
    };
    summaryRows.push(
      rowFor(
        "current",
        `${getRoundLabel(t, currentRound, soHiep)} · ${t("ui.doikhang.in_progress", "đang đấu")}`,
        nowCum,
        roundHistory.length ? cumOf(roundHistory[roundHistory.length - 1]) : ZERO,
        currentRound,
        true
      )
    );
  }
  const totalRow = {
    red: redScore,
    blue: blueScore,
    remind: pair(current.remindRed, current.remindBlue),
    warn: pair(current.warnRed, current.warnBlue),
    kick: pair(current.kickRed, current.kickBlue),
    medical: pair(current.medicalRed, current.medicalBlue),
  };

  const filtered = roundFilter === "all" ? actionHistory : actionHistory.filter((a) => String(a.round) === roundFilter);

  const filterItems = [
    { key: "all", label: t("ui.doikhang.all", "Tất cả"), count: actionHistory.length },
    ...roundsInLog.map((r) => ({ key: String(r), label: getRoundLabel(t, r, soHiep) })),
  ];

  const redName = matchInfo.red?.name || t("scoreboard.doikhang.red_default");
  const blueName = matchInfo.blue?.name || t("scoreboard.doikhang.blue_default");

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-4">
      {/* Figma B1b: thông báo sau Hoàn tác / Làm lại */}
      <div role="status" aria-live="polite" className="pointer-events-none fixed left-1/2 top-4 z-[110] -translate-x-1/2">
        {notice?.action && (
          <div className={cx("flex items-center gap-2 px-4 py-2 text-sm font-medium shadow-lg", ui.card, ui.text)}>
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
            {notice.kind === "redo" ? t("ui.doikhang.redone", "Đã làm lại") : t("ui.doikhang.undone", "Đã hoàn tác")}
            {": "}
            {notice.action.description} · {t("ui.doikhang.score_short", "tỉ số")} {redScore} – {blueScore}
          </div>
        )}
      </div>

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dk-history-title"
        className={cx("flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl shadow-2xl", ui.card)}
      >
        {/* Đầu hộp thoại – Figma B1: tiêu đề + dòng trận/tỉ số/hiệp, nút Đóng (F4) */}
        <div className="flex items-start gap-3 border-b border-ws-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 id="dk-history-title" className={cx("truncate text-lg font-bold", ui.text)}>
              {t("scoreboard.doikhang.history_modal_title")}
            </h2>
            <p className={cx("truncate text-sm", ui.muted)}>
              {matchInfo.match_no ? `${t("scoreboard.doikhang.match_no")} ${matchInfo.match_no} · ` : ""}
              {/* Figma 11:2: ghi vòng đấu cạnh số trận */}
              {matchInfo.round_info?.name ? `${matchInfo.round_info.name} · ` : ""}
              {redName} <span className="font-semibold text-red-700 dark:text-red-400">{redScore}</span> –{" "}
              <span className="font-semibold text-blue-700 dark:text-blue-400">{blueScore}</span> {blueName}
              {" · "}
              {t("ui.doikhang.now_at", "đang ở")} {getRoundChipLabel(t, currentRound, soHiep)}
            </p>
          </div>
          <Btn size="sm" onClick={close}>
            {t("scoreboard.doikhang.history_close")}
            <Kbd>F4</Kbd>
          </Btn>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          {/* Tóm tắt theo hiệp */}
          <section aria-labelledby="dk-history-summary">
            <div className="mb-2 flex flex-wrap items-baseline gap-2">
              <h3 id="dk-history-summary" className={cx("text-[15px] font-semibold", ui.text)}>
                {t("ui.doikhang.round_summary", "Tóm tắt theo hiệp")}
              </h3>
              <span className={cx("text-xs", ui.muted)}>
                {t("ui.doikhang.round_summary_hint_per_round", "Số liệu trong từng hiệp; dòng Tổng là cả trận")}
              </span>
            </div>
            <div className={ui.tableWrap}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th scope="col" className={ui.th}>{t("scoreboard.doikhang.history_round")}</th>
                    <th scope="col" className={cx(ui.th, "text-center !text-red-700 dark:!text-red-400")}>
                      {t("ui.doikhang.red_points", "Điểm đỏ")}
                    </th>
                    <th scope="col" className={cx(ui.th, "text-center !text-blue-700 dark:!text-blue-400")}>
                      {t("ui.doikhang.blue_points", "Điểm xanh")}
                    </th>
                    <th scope="col" className={cx(ui.th, "text-center")}>
                      {t("scoreboard.doikhang.history_remind")} ({t("scoreboard.doikhang.history_red")} / {t("scoreboard.doikhang.history_blue")})
                    </th>
                    <th scope="col" className={cx(ui.th, "text-center")}>{t("scoreboard.doikhang.history_warn")}</th>
                    <th scope="col" className={cx(ui.th, "text-center")}>{t("scoreboard.doikhang.history_kick")}</th>
                    <th scope="col" className={cx(ui.th, "text-center")}>{t("scoreboard.doikhang.medical", "Y tế")}</th>
                  </tr>
                </thead>
                <tbody>
                  {summaryRows.map((r) => (
                    <tr key={r.key} className={cx(ui.tr, r.live && "bg-ws-subtle/60")}>
                      <th scope="row" className={cx(ui.td, "text-left font-semibold")}>{r.name}</th>
                      <td className={cx(ui.td, "text-center font-bold tabular-nums !text-red-700 dark:!text-red-400")}>{r.red}</td>
                      <td className={cx(ui.td, "text-center font-bold tabular-nums !text-blue-700 dark:!text-blue-400")}>{r.blue}</td>
                      <td className={cx(ui.td, "text-center tabular-nums")}>{r.remind}</td>
                      <td className={cx(ui.td, "text-center tabular-nums")}>{r.warn}</td>
                      <td className={cx(ui.td, "text-center tabular-nums")}>{r.kick}</td>
                      <td className={cx(ui.td, "text-center tabular-nums")}>{r.medical}</td>
                    </tr>
                  ))}
                  {/* Figma B1: dòng Tổng cả trận */}
                  <tr className={ui.tr}>
                    <th scope="row" className={cx(ui.td, "text-left font-bold")}>{t("ui.doikhang.total", "Tổng")}</th>
                    <td className={cx(ui.td, "text-center font-bold tabular-nums !text-red-700 dark:!text-red-400")}>{totalRow.red}</td>
                    <td className={cx(ui.td, "text-center font-bold tabular-nums !text-blue-700 dark:!text-blue-400")}>{totalRow.blue}</td>
                    <td className={cx(ui.td, "text-center font-semibold tabular-nums")}>{totalRow.remind}</td>
                    <td className={cx(ui.td, "text-center font-semibold tabular-nums")}>{totalRow.warn}</td>
                    <td className={cx(ui.td, "text-center font-semibold tabular-nums")}>{totalRow.kick}</td>
                    <td className={cx(ui.td, "text-center font-semibold tabular-nums")}>{totalRow.medical}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Nhật ký thao tác – mới nhất ở trên, lọc theo hiệp */}
          <section aria-labelledby="dk-history-log" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 id="dk-history-log" className={cx("flex-1 text-[15px] font-semibold", ui.text)}>
                {t("ui.doikhang.action_log", "Nhật ký thao tác")}
              </h3>
              {actionHistory.length > 0 && <FilterChips items={filterItems} value={roundFilter} onChange={setRoundFilter} />}
            </div>

            {actionHistory.length === 0 ? (
              <EmptyState
                icon={ClockIcon}
                title={t("scoreboard.doikhang.history_no_actions")}
                description={t("scoreboard.doikhang.history_actions_desc")}
              />
            ) : (
              <div className={ui.tableWrap}>
                <table className={ui.table}>
                  <thead>
                    <tr>
                      <th scope="col" className={cx(ui.th, "w-14 text-center")}>#</th>
                      <th scope="col" className={ui.th}>{t("ui.doikhang.clock_time", "Giờ")}</th>
                      <th scope="col" className={ui.th}>{t("scoreboard.doikhang.history_round")}</th>
                      <th scope="col" className={ui.th}>{t("ui.doikhang.side", "Bên")}</th>
                      <th scope="col" className={ui.th}>{t("scoreboard.doikhang.history_action")}</th>
                      <th scope="col" className={cx(ui.th, "text-center")}>{t("ui.doikhang.score_after", "Tỉ số sau")}</th>
                      <th scope="col" className={cx(ui.th, "text-right")}>
                        <span className="sr-only">{t("ui.doikhang.undo_redo", "Hoàn tác / Làm lại")}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((action) => {
                      const index = actionHistory.indexOf(action);
                      const undone = !!action.undone;
                      const struck = undone ? "line-through opacity-60" : "";
                      return (
                        <tr key={`${action.id ?? "a"}-${index}`} className={ui.tr}>
                          <td className={cx(ui.td, "text-center font-mono tabular-nums", ui.muted, struck)}>{actionHistory.length - index}</td>
                          <td className={cx(ui.td, "whitespace-nowrap font-mono tabular-nums", ui.muted, struck)}>
                            {clockOf(action.timestamp)}
                          </td>
                          <td className={cx(ui.td, "whitespace-nowrap", struck)} title={action.time}>
                            H{action.round}
                            {action.time && <span className={cx("ml-1.5 font-mono text-xs tabular-nums", ui.muted)}>{action.time}</span>}
                          </td>
                          <td className={cx(ui.td, struck)}>
                            <SideCell team={action.team} t={t} />
                          </td>
                          <td className={cx(ui.td, "min-w-[260px]")}>
                            <span className={cx("flex flex-wrap items-center gap-2", struck)}>
                              <Pill tone={TYPE_TONE[action.actionType] || "slate"}>{getActionTypeLabel(action.actionType || "", t)}</Pill>
                              <span className="font-medium">{action.description}</span>
                            </span>
                          </td>
                          <td className={cx(ui.td, "whitespace-nowrap text-center tabular-nums", struck)}>
                            <span className="font-semibold text-red-700 dark:text-red-400">{action.redScoreAfter ?? action.redScore}</span> –{" "}
                            <span className="font-semibold text-blue-700 dark:text-blue-400">{action.blueScoreAfter ?? action.blueScore}</span>
                          </td>
                          <td className={cx(ui.td, "whitespace-nowrap text-right")}>
                            <span className="inline-flex items-center justify-end gap-3">
                              {undone && (
                                <span className={cx("text-xs", ui.muted)}>
                                  {t("ui.doikhang.undone_at", "Đã hoàn tác")} {clockOf(action.undoneAt)}
                                </span>
                              )}
                              {/* Figma B1b: Làm lại (Ctrl Y) khôi phục thao tác vừa gỡ */}
                              {action === redoTarget && redoLastAction && (
                                <Btn size="xs" icon={ArrowUturnRightIcon} onClick={redoLastAction}>
                                  {t("ui.doikhang.redo", "Làm lại")}
                                  <Kbd>Ctrl Y</Kbd>
                                </Btn>
                              )}
                              {/* Figma B1: Hoàn tác (Ctrl Z) chỉ ở thao tác điểm/lỗi mới nhất */}
                              {action === undoTarget && (
                                <Btn size="xs" icon={ArrowUturnLeftIcon} onClick={undoLastAction}>
                                  {t("scoreboard.doikhang.history_undo")}
                                  <Kbd>Ctrl Z</Kbd>
                                </Btn>
                              )}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        {/* Figma B1b: ghi chú quy tắc hoàn tác */}
        <p className={cx("border-t border-ws-line px-5 py-3 text-xs", ui.muted)}>
          {t(
            "ui.doikhang.undo_rules",
            "Hoàn tác theo thứ tự ngược (vào sau, ra trước): Hoàn tác hoặc Ctrl Z gỡ thao tác điểm/lỗi mới nhất; bấm tiếp để gỡ thao tác ngay trước đó. Làm lại (Ctrl Y) khôi phục thao tác vừa gỡ. Thao tác đồng hồ và y tế không hoàn tác, chỉ ghi để tra. Đóng: F4 hoặc Esc."
          )}
        </p>
      </div>
    </div>
  );
};

// Render vào <body>: không co theo khung bảng điểm (yêu cầu không tràn layout)
export default withBodyPortal(HistoryModal);
