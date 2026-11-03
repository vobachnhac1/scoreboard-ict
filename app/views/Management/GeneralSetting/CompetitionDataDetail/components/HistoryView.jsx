import React from "react";
import axios from "axios";
import * as XLSX from "xlsx";
import { useTranslation } from "react-i18next";
import { ClockIcon } from "@heroicons/react/24/outline";
import { getActionTypeColorClassWithBorder, getActionTypeLabel } from "../../../../../helpers/actionType";
import { cx, EmptyState, FilterChips, Pill, SectionTitle, ui } from "../../../../../components/ui";
import { StatusPill } from "./shared/MatchListParts";

/**
 * Lịch sử trận Đối kháng: tóm tắt tỉ số, bảng kết quả theo hiệp, nhật ký thao tác (lọc theo hiệp).
 * Hàm xuất Excel được gán vào exportToExcelRef để nút "Xuất Excel" ở chân modal gọi.
 */
export default function HistoryView({ row, exportToExcelRef, showError }) {
  const [history, setHistory] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [matchInfo, setMatchInfo] = React.useState(null);
  const [roundFilter, setRoundFilter] = React.useState("ALL");
  const { t } = useTranslation();

  // Hàm xuất Excel
  const exportToExcel = () => {
    try {
      const latestHistoryItem = history.length > 0 ? history[history.length - 1] : null;
      const allLogs = latestHistoryItem?.logs || [];
      const roundHistory = latestHistoryItem?.round_history || [];

      const redName = row.data[3] || "VĐV ĐỎ";
      const redUnit = row.data[4] || "";
      const blueName = row.data[6] || "VĐV XANH";
      const blueUnit = row.data[7] || "";
      const redScore = latestHistoryItem?.red_score || 0;
      const blueScore = latestHistoryItem?.blue_score || 0;
      // Người thắng lưu chữ thường ("red"/"blue") → so sánh không phân biệt hoa thường
      const winner = String(matchInfo?.winner || row.winner || "").toUpperCase();

      const wb = XLSX.utils.book_new();

      // Sheet 1: Thông tin tổng quan
      const summaryData = [
        [t("competition_detail.modals.total_result")],
        [],
        [t("competition_detail.modals.info_column"), t("competition_detail.modals.value_column")],
        [t("competition_detail.round_history.red"), redName],
        [t("competition_detail.data_form.unit_label"), redUnit],
        [t("competition_detail.result_form.score_label"), redScore],
        [],
        [t("competition_detail.round_history.blue"), blueName],
        [t("competition_detail.data_form.unit_label"), blueUnit],
        [t("competition_detail.result_form.score_label"), blueScore],
        [],
        [
          t("competition_detail.data_form.winner_label"),
          winner === "RED" ? redName : winner === "BLUE" ? blueName : t("competition_detail.modals.draw"),
        ],
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryData), "Tổng quan");

      // Sheet 2: Kết quả từng hiệp
      if (roundHistory.length > 0) {
        const roundData = [
          [t("competition_detail.modals.round_results_title")],
          [],
          [
            t("competition_detail.round_history.round"),
            t("competition_detail.modals.round_config"),
            t("competition_detail.result_form.score_label") + " (" + t("competition_detail.round_history.red") + ")",
            t("competition_detail.result_form.score_label") + " (" + t("competition_detail.round_history.blue") + ")",
            t("competition_detail.modals.victory"),
            t("competition_detail.modals.fall"),
            t("competition_detail.modals.out") || "Biên",
            t("competition_detail.modals.penalty_short"),
            t("competition_detail.modals.penalty"),
          ],
        ];
        roundHistory.forEach((round) => {
          roundData.push([
            round.round,
            round.roundType === "EXTRA" ? t("competition_detail.modals.extra_rounds_label") : t("competition_detail.round_history.round"),
            round.red?.match?.score || 0,
            round.blue?.match?.score || 0,
            round.red?.match?.win || 0,
            round.red?.match?.fall || 0,
            round.red?.match?.out || 0,
            round.red?.match?.warning || 0,
            round.red?.match?.penalty || 0,
          ]);
        });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(roundData), "Kết quả hiệp");
      }

      // Sheet 3: Lịch sử chi tiết
      if (allLogs.length > 0) {
        const logData = [
          [t("competition_detail.modals.detailed_action_history")],
          [],
          [
            t("competition_detail.modals.number_column"),
            t("competition_detail.round_history.time"),
            t("competition_detail.round_history.round"),
            t("competition_detail.modals.action_type"),
            t("competition_detail.round_history.team"),
            t("competition_detail.result_form.score_label"),
            t("competition_detail.round_history.description"),
          ],
        ];
        allLogs.forEach((log, index) => {
          // Nhật ký do bảng điểm ghi: { time, round, actionType, team: 'red'|'blue', description, redScore, blueScore }
          // (bản cũ: action / side) – đọc cả hai để không lỗi khi xuất.
          const type = String(log.actionType || log.action || "");
          const side = String(log.team || log.side || "").toUpperCase();
          logData.push([
            index + 1,
            log.time || log.timestamp || "",
            log.round || "",
            type ? getActionTypeLabel(type.toLowerCase(), t) : "",
            side === "RED" ? t("competition_detail.round_history.red") : side === "BLUE" ? t("competition_detail.round_history.blue") : "",
            `${log.redScore || 0} - ${log.blueScore || 0}`,
            log.description || "",
          ]);
        });
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(logData), "Lịch sử chi tiết");
      }

      const fileName = `Ket_qua_tran_dau_${redName}_vs_${blueName}_${new Date().toISOString().slice(0, 10)}.xlsx`;
      XLSX.writeFile(wb, fileName);
    } catch (error) {
      console.error("Lỗi khi xuất Excel:", error);
      showError?.("Có lỗi xảy ra khi xuất file Excel!");
    }
  };

  // Luôn gán bản mới nhất (đã có dữ liệu) để nút ở chân modal xuất đúng dữ liệu
  if (exportToExcelRef) exportToExcelRef.current = exportToExcel;

  React.useEffect(() => {
    const fetchHistory = async () => {
      try {
        setLoading(true);
        if (row.match_id) {
          const response = await axios.get(`http://localhost:6789/api/competition-match/${row.match_id}/history`);
          if (response?.data?.success) setHistory(response.data.data || []);

          const matchResponse = await axios.get(`http://localhost:6789/api/competition-match/${row.match_id}`);
          if (matchResponse?.data?.success) setMatchInfo(matchResponse.data.data);
        }
      } catch (error) {
        console.error("Error fetching history:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchHistory();
  }, [row]);

  if (loading) {
    return <div className={cx("py-12 text-center text-sm", ui.muted)}>{t("competition_detail.messages.loading")}</div>;
  }

  const latest = history.length > 0 ? history[history.length - 1] : null;
  const redScore = latest?.red_score || 0;
  const blueScore = latest?.blue_score || 0;
  const winner = (matchInfo?.winner || row.winner || "").toUpperCase();
  const roundHistory = latest?.round_history || [];
  const allLogs = latest?.logs || [];
  const logs = roundFilter === "ALL" ? allLogs : allLogs.filter((l) => String(l.round) === roundFilter);

  const redName = row.data[3] || "VĐV ĐỎ";
  const blueName = row.data[6] || "VĐV XANH";

  const sideBlock = (side) => {
    const red = side === "red";
    const isWinner = winner === (red ? "RED" : "BLUE");
    return (
      <div className={cx("flex flex-1 flex-col gap-1", red ? "items-start" : "items-end text-right")}>
        <span className={cx("text-xs font-semibold", red ? "text-red-700 dark:text-red-400" : "text-blue-700 dark:text-blue-400")}>
          {t(red ? "competition_detail.round_history.red_team" : "competition_detail.round_history.blue_team")}
        </span>
        <span className={cx("text-lg font-bold", ui.text)}>{red ? redName : blueName}</span>
        <span className={cx("text-sm", ui.muted)}>{(red ? row.data[4] : row.data[7]) || "—"}</span>
        {isWinner && <Pill tone="green">{t("competition_detail.modals.victory")}</Pill>}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {/* 1. Kết quả tổng */}
      <div className={cx(ui.card, "flex flex-wrap items-center gap-4 p-4")}>
        {sideBlock("red")}
        <div className="flex flex-col items-center gap-2">
          <div className="font-score text-5xl font-bold tabular-nums leading-none">
            <span className="text-red-600 dark:text-red-400">{redScore}</span>
            <span className={cx("mx-2", ui.muted)}>–</span>
            <span className="text-blue-600 dark:text-blue-400">{blueScore}</span>
          </div>
          <StatusPill status={row.match_status} />
        </div>
        {sideBlock("blue")}
      </div>

      {/* 2. Kết quả từng hiệp */}
      {roundHistory.length > 0 && (
        <section className="flex flex-col gap-2">
          <SectionTitle title={`${t("competition_detail.modals.round_results_title")} (${roundHistory.length})`} />
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th scope="col" className={ui.th}>{t("competition_detail.round_history.round")}</th>
                  <th scope="col" className={cx(ui.th, "text-center text-red-700 dark:text-red-400")}>{t("ui.matches.history.red_score", "Điểm đỏ")}</th>
                  <th scope="col" className={cx(ui.th, "text-center text-blue-700 dark:text-blue-400")}>{t("ui.matches.history.blue_score", "Điểm xanh")}</th>
                  <th scope="col" className={cx(ui.th, "text-center")}>{t("competition_detail.round_history.fall")}</th>
                  <th scope="col" className={cx(ui.th, "text-center")}>{t("competition_detail.round_history.remind")}</th>
                  <th scope="col" className={cx(ui.th, "text-center")}>{t("competition_detail.round_history.warn")}</th>
                </tr>
              </thead>
              <tbody>
                {roundHistory.map((round) => (
                  <tr key={`round-${round.round}-${round.roundType || "NORMAL"}`} className={ui.tr}>
                    <th scope="row" className={cx(ui.td, "text-left font-semibold")}>
                      {t("competition_detail.round_history.round")} {round.round}
                      {round.roundType && round.roundType !== "NORMAL" && (
                        <Pill tone="purple" className="ml-2">
                          {round.roundType === "EXTRA" ? t("competition_detail.round_history.extra_round") : round.roundType}
                        </Pill>
                      )}
                    </th>
                    <td className={cx(ui.td, "text-center font-bold text-red-700 dark:text-red-400")}>{round.red?.match?.score || 0}</td>
                    <td className={cx(ui.td, "text-center font-bold text-blue-700 dark:text-blue-400")}>{round.blue?.match?.score || 0}</td>
                    <td className={cx(ui.td, "text-center tabular-nums")}>{round.red?.match?.fall || 0} – {round.blue?.match?.fall || 0}</td>
                    <td className={cx(ui.td, "text-center tabular-nums")}>{round.red?.match?.remind || 0} – {round.blue?.match?.remind || 0}</td>
                    <td className={cx(ui.td, "text-center tabular-nums")}>{round.red?.match?.warn || 0} – {round.blue?.match?.warn || 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 3. Nhật ký thao tác */}
      <section className="flex flex-col gap-2">
        <SectionTitle
          title={`${t("competition_detail.modals.detailed_action_history")} (${allLogs.length})`}
          actions={
            roundHistory.length > 1 && (
              <FilterChips
                value={roundFilter}
                onChange={setRoundFilter}
                items={[
                  { key: "ALL", label: t("ui.matches.status.ALL", "Tất cả") },
                  ...roundHistory.map((r) => ({ key: String(r.round), label: `${t("competition_detail.round_history.round")} ${r.round}` })),
                ]}
              />
            )
          }
        />
        {logs.length === 0 ? (
          <div className={ui.card}>
            <EmptyState icon={ClockIcon} title={t("competition_detail.modals.no_action_history")} />
          </div>
        ) : (
          <div className={cx(ui.tableWrap, "max-h-[480px] overflow-y-auto")}>
            <table className={ui.table}>
              <thead className="sticky top-0 z-10">
                <tr>
                  <th scope="col" className={cx(ui.th, "w-12 text-center")}>{t("competition_detail.modals.number_column")}</th>
                  <th scope="col" className={ui.th}>{t("competition_detail.round_history.time")}</th>
                  <th scope="col" className={cx(ui.th, "text-center")}>{t("competition_detail.round_history.round")}</th>
                  <th scope="col" className={ui.th}>{t("competition_detail.modals.action_type")}</th>
                  <th scope="col" className={cx(ui.th, "text-center")}>{t("competition_detail.round_history.team")}</th>
                  <th scope="col" className={ui.th}>{t("competition_detail.round_history.description")}</th>
                  <th scope="col" className={cx(ui.th, "text-center")}>{t("competition_detail.modals.score_column")}</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log, idx) => (
                  <tr key={`log-${log.round}-${log.time}-${log.actionType}-${idx}`} className={ui.tr}>
                    <td className={cx(ui.td, "text-center text-xs", ui.muted)}>{idx + 1}</td>
                    <td className={ui.td}>{log.time || "—"}</td>
                    <td className={cx(ui.td, "text-center")}>{log.round || "—"}</td>
                    <td className={ui.td}>
                      <span className={cx("inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold", getActionTypeColorClassWithBorder(log.actionType))}>
                        {getActionTypeLabel(log.actionType)}
                      </span>
                    </td>
                    <td className={cx(ui.td, "text-center")}>
                      {log.team === "red" ? (
                        <Pill tone="red">{t("competition_detail.round_history.red")}</Pill>
                      ) : log.team === "blue" ? (
                        <Pill tone="blue">{t("competition_detail.round_history.blue")}</Pill>
                      ) : (
                        <span className={ui.muted}>—</span>
                      )}
                    </td>
                    <td className={ui.td}>{log.description || "—"}</td>
                    <td className={cx(ui.td, "text-center font-semibold tabular-nums")}>
                      <span className="text-red-700 dark:text-red-400">{log.redScore || 0}</span>
                      {" – "}
                      <span className="text-blue-700 dark:text-blue-400">{log.blueScore || 0}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
