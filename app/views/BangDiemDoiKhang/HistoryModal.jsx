import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { XMarkIcon, ArrowUturnLeftIcon, ClockIcon } from "@heroicons/react/24/outline";
import { Btn, IconBtn, Pill, FilterChips, EmptyState, ui, cx } from "../../components/ui";
import { getActionTypeLabel } from "../../helpers/actionType";
import { getRoundLabel } from "./components/DoiKhangBoard";

const TYPE_TONE = {
  score: "green",
  remind: "blue",
  warn: "amber",
  kick: "red",
  medical: "purple",
  winner: "purple",
};

const SideCell = ({ team, t }) => {
  if (team === "red") return <Pill tone="red">{t("scoreboard.doikhang.history_red")}</Pill>;
  if (team === "blue") return <Pill tone="blue">{t("scoreboard.doikhang.history_blue")}</Pill>;
  return <Pill tone="slate">{t("ui.doikhang.system", "Hệ thống")}</Pill>;
};

const pair = (a, b) => `${a ?? 0} – ${b ?? 0}`;

/**
 * Lịch sử trận: tóm tắt theo hiệp (trên) + nhật ký thao tác (dưới), hoàn tác thao tác gần nhất.
 */
const HistoryModal = ({
  showHistoryModal,
  setShowHistoryModal,
  actionHistory = [],
  undoLastAction,
  matchInfo = {},
  redScore = 0,
  blueScore = 0,
  currentRound = 1,
  roundHistory = [],
  current = {},
}) => {
  const { t } = useTranslation();
  const [roundFilter, setRoundFilter] = useState("all");

  useEffect(() => {
    if (showHistoryModal) setRoundFilter("all");
  }, [showHistoryModal]);

  const soHiep = matchInfo.so_hiep || 3;

  const roundsInLog = useMemo(
    () => Array.from(new Set(actionHistory.map((a) => a.round))).filter((r) => r != null).sort((a, b) => a - b),
    [actionHistory]
  );

  if (!showHistoryModal) return null;

  const close = () => setShowHistoryModal(false);

  // Tóm tắt: các hiệp đã kết thúc (roundHistory – số liệu cộng dồn cuối hiệp) + hiệp đang đấu
  const summaryRows = roundHistory.map((r, i) => ({
    key: `r-${i}`,
    name: getRoundLabel(t, r.round, soHiep),
    red: r.red?.round?.score,
    blue: r.blue?.round?.score,
    remind: pair(r.red?.round?.remind, r.blue?.round?.remind),
    warn: pair(r.red?.round?.warn, r.blue?.round?.warn),
    kick: "—",
  }));
  if (!roundHistory.some((r) => r.round === currentRound)) {
    summaryRows.push({
      key: "current",
      name: `${getRoundLabel(t, currentRound, soHiep)} (${t("ui.doikhang.in_progress", "đang đấu")})`,
      red: redScore,
      blue: blueScore,
      remind: pair(current.remindRed, current.remindBlue),
      warn: pair(current.warnRed, current.warnBlue),
      kick: pair(current.kickRed, current.kickBlue),
      live: true,
    });
  }

  const filtered = roundFilter === "all" ? actionHistory : actionHistory.filter((a) => String(a.round) === roundFilter);

  const filterItems = [
    { key: "all", label: t("ui.doikhang.all", "Tất cả"), count: actionHistory.length },
    ...roundsInLog.map((r) => ({ key: String(r), label: getRoundLabel(t, r, soHiep) })),
  ];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dk-history-title"
        className={cx("flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl shadow-2xl", ui.card)}
      >
        {/* Đầu hộp thoại */}
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
          <h2 id="dk-history-title" className={cx("min-w-0 flex-1 truncate text-lg font-bold", ui.text)}>
            {t("scoreboard.doikhang.history_modal_title")}
            {matchInfo.match_no ? ` · ${t("scoreboard.doikhang.match_no")} ${matchInfo.match_no}` : ""}
            {" · "}
            {matchInfo.red?.name || t("scoreboard.doikhang.red_default")}{" "}
            <span className="text-red-700 dark:text-red-400">{redScore}</span> –{" "}
            <span className="text-blue-700 dark:text-blue-400">{blueScore}</span>{" "}
            {matchInfo.blue?.name || t("scoreboard.doikhang.blue_default")}
          </h2>
          <IconBtn icon={XMarkIcon} label={t("scoreboard.doikhang.history_close")} onClick={close} />
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          {/* Tóm tắt theo hiệp */}
          <section aria-labelledby="dk-history-summary">
            <div className="mb-2 flex flex-wrap items-baseline gap-2">
              <h3 id="dk-history-summary" className={cx("text-[15px] font-semibold", ui.text)}>
                {t("ui.doikhang.round_summary", "Tóm tắt theo hiệp")}
              </h3>
              <span className={cx("text-xs", ui.muted)}>
                {t("ui.doikhang.round_summary_hint", "Số liệu cộng dồn đến cuối mỗi hiệp")}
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
                    <th scope="col" className={cx(ui.th, "text-center")}>{t("scoreboard.doikhang.history_remind")}</th>
                    <th scope="col" className={cx(ui.th, "text-center")}>{t("scoreboard.doikhang.history_warn")}</th>
                    <th scope="col" className={cx(ui.th, "text-center")}>{t("scoreboard.doikhang.history_kick")}</th>
                  </tr>
                </thead>
                <tbody>
                  {summaryRows.map((r) => (
                    <tr key={r.key} className={ui.tr}>
                      <th scope="row" className={cx(ui.td, "text-left font-semibold", r.live && "text-blue-700 dark:text-blue-300")}>
                        {r.name}
                      </th>
                      <td className={cx(ui.td, "text-center font-bold !text-red-700 dark:!text-red-400")}>{r.red ?? 0}</td>
                      <td className={cx(ui.td, "text-center font-bold !text-blue-700 dark:!text-blue-400")}>{r.blue ?? 0}</td>
                      <td className={cx(ui.td, "text-center tabular-nums")}>{r.remind}</td>
                      <td className={cx(ui.td, "text-center tabular-nums")}>{r.warn}</td>
                      <td className={cx(ui.td, "text-center tabular-nums")}>{r.kick}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Nhật ký thao tác */}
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
                      <th scope="col" className={cx(ui.th, "w-14 text-center")}>{t("scoreboard.doikhang.history_stt")}</th>
                      <th scope="col" className={ui.th}>{t("ui.doikhang.moment", "Thời điểm")}</th>
                      <th scope="col" className={ui.th}>{t("ui.doikhang.side", "Bên")}</th>
                      <th scope="col" className={ui.th}>{t("scoreboard.doikhang.history_type")}</th>
                      <th scope="col" className={ui.th}>{t("scoreboard.doikhang.history_description")}</th>
                      <th scope="col" className={cx(ui.th, "text-center")}>{t("ui.doikhang.score_at", "Tỉ số lúc ghi")}</th>
                      <th scope="col" className={cx(ui.th, "text-right")}>
                        <span className="sr-only">{t("scoreboard.doikhang.history_action")}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((action) => {
                      const index = actionHistory.indexOf(action);
                      return (
                        <tr key={action.id ?? index} className={ui.tr}>
                          <td className={cx(ui.td, "text-center tabular-nums", ui.muted)}>{actionHistory.length - index}</td>
                          <td className={cx(ui.td, "whitespace-nowrap tabular-nums", ui.muted)}>
                            {getRoundLabel(t, action.round, soHiep)} · {action.time}
                          </td>
                          <td className={ui.td}>
                            <SideCell team={action.team} t={t} />
                          </td>
                          <td className={ui.td}>
                            <Pill tone={TYPE_TONE[action.actionType] || "slate"}>{getActionTypeLabel(action.actionType || "", t)}</Pill>
                          </td>
                          <td className={cx(ui.td, "min-w-[220px] font-medium")}>{action.description}</td>
                          <td className={cx(ui.td, "whitespace-nowrap text-center tabular-nums")}>
                            <span className="font-semibold text-red-700 dark:text-red-400">{action.redScore}</span> –{" "}
                            <span className="font-semibold text-blue-700 dark:text-blue-400">{action.blueScore}</span>
                          </td>
                          <td className={cx(ui.td, "text-right")}>
                            {index === 0 && (
                              <Btn size="xs" icon={ArrowUturnLeftIcon} onClick={undoLastAction}>
                                {t("scoreboard.doikhang.history_undo")}
                              </Btn>
                            )}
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

        <div className="flex justify-end border-t border-slate-200 px-5 py-3 dark:border-slate-700">
          <Btn variant="primary" onClick={close}>
            {t("scoreboard.doikhang.history_close")}
          </Btn>
        </div>
      </div>
    </div>
  );
};

export default HistoryModal;
