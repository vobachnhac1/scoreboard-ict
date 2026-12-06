import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Btn, Card, EmptyState, FilterChips, Kbd, PageHeader, SearchField, StatusChip, cx, ui } from "../../../components/ui";
import CourtGapBanner from "./CourtGapBanner";
import ResultStatus from "./ResultStatus";
import { RESULTS_PATH, api, detailPath, disciplineLabel, errMsg, printPath, progressLabel, statusOf } from "./resultsUtils";

/** Figma R1 · Kết quả theo nội dung */
export default function ResultList({ t }) {
  const navigate = useNavigate();
  // ?status=complete: mở sẵn bộ lọc (từ dòng "Tạm tính" của Tổng sắp / In)
  const initStatus = new URLSearchParams(useLocation().search).get("status");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [q, setQ] = useState("");
  const [disc, setDisc] = useState("all");
  const [status, setStatus] = useState(["locked", "complete", "running", "pending"].includes(initStatus) ? initStatus : null);

  const load = async () => {
    try {
      setError(null);
      setData(await api.list());
    } catch (e) {
      setError(errMsg(e));
    }
  };
  useEffect(() => {
    load();
  }, []);

  const rows = data?.rows || [];
  const stats = data?.stats || {};
  const shown = useMemo(() => {
    const key = q.trim().toLowerCase();
    return rows.filter(
      (r) => (disc === "all" || r.discipline === disc) && (!status || r.status === status) && (!key || r.name.toLowerCase().includes(key))
    );
  }, [rows, q, disc, status]);

  const open = (r) => navigate(detailPath(r.dk_id, r.content));

  const cards = [
    { key: "locked", tone: "success", label: t("ui.results.stat_locked", "Đã chốt"), n: stats.locked || 0 },
    { key: "complete", tone: "warning", label: t("ui.results.stat_complete", "Đủ kết quả, chờ chốt"), n: stats.complete || 0 },
    { key: "running", tone: "info", label: t("ui.results.stat_running", "Đang thi"), n: stats.running || 0 },
    { key: "pending", tone: "neutral", label: t("ui.results.stat_pending", "Chưa thi"), n: stats.pending || 0 },
  ];
  const chips = [
    { key: "all", label: t("ui.results.all_disc", "Tất cả môn") },
    { key: "dk", label: disciplineLabel(t, "dk") },
    { key: "quyen", label: disciplineLabel(t, "quyen") },
    { key: "vonhac", label: disciplineLabel(t, "vonhac") },
  ];

  return (
    <div>
      <PageHeader
        breadcrumb={[
          {
            label: [data?.tournament, t("ui.results.n_contents", { n: rows.length, defaultValue: "{{n}} nội dung" })].filter(Boolean).join(" · "),
          },
        ]}
        title={t("ui.results.title", "Kết quả theo nội dung")}
        actions={
          <>
            <Btn onClick={() => navigate(`${RESULTS_PATH}/tally`)} data-testid="results-open-tally">
              {t("ui.results.tally", "Tổng sắp huy chương")}
            </Btn>
            <Btn onClick={() => navigate(printPath({ scope: "locked" }))} data-testid="results-open-print">
              {t("ui.results.print", "In / xuất")} <Kbd>Ctrl P</Kbd>
            </Btn>
          </>
        }
      />
      <CourtGapBanner t={t} gaps={data?.courtGaps} className="mb-4" />
      {/* Chuẩn ERP: lỗi tải = dòng trạng thái nổi bật + nút Thử lại */}
      {error && (
        <ResultStatus
          tone="danger"
          className="mb-4"
          title={t("ui.results.load_failed", "Không tải được kết quả")}
          hint={error}
          actions={[{ key: "retry", label: t("ui.common.retry", "Thử lại"), onClick: load }]}
        />
      )}
      {/* Bước tiếp theo của người vận hành: xem xếp hạng → chốt → tổng sắp → in */}
      {(stats.complete || 0) > 0 && status !== "complete" && (
        <ResultStatus
          tone="warning"
          className="mb-4"
          testid="results-need-lock"
          title={t("ui.results.need_lock", { n: stats.complete, defaultValue: "{{n}} nội dung đủ kết quả, chưa chốt" })}
          hint={t("ui.results.need_lock_hint", "Mở từng nội dung, đối chiếu rồi bấm Chốt kết quả – chỉ nội dung đã chốt được tính vào tổng sắp và in bản chính thức")}
          actions={[{ key: "filter", label: t("ui.results.filter_need_lock", "Lọc nội dung chờ chốt"), onClick: () => setStatus("complete") }]}
        />
      )}

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4" role="group" aria-label={t("ui.results.filter_status", "Lọc theo trạng thái")}>
        {cards.map((c) => (
          <button
            key={c.key}
            type="button"
            aria-pressed={status === c.key}
            onClick={() => setStatus((s) => (s === c.key ? null : c.key))}
            className={cx(
              ui.card,
              "flex min-w-0 flex-col gap-1 px-5 py-4 text-left transition-colors hover:bg-ws-subtle/50",
              status === c.key && "ring-2 ring-ws-primary"
            )}
            data-testid={`results-stat-${c.key}`}
          >
            <StatusChip tone={c.tone}>{c.label}</StatusChip>
            {/* Chuẩn ERP: số ô thống kê 32px */}
            <span className="font-score text-[32px] font-semibold leading-10 text-ws-text tabular-nums">{c.n}</span>
          </button>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchField
          id="results-search"
          value={q}
          onChange={setQ}
          placeholder={t("ui.results.search", "Tìm nội dung")}
          label={t("ui.results.search", "Tìm nội dung")}
          className="w-full sm:w-[420px]"
        />
        <FilterChips items={chips} value={disc} onChange={setDisc} label={t("ui.results.filter_disc", "Lọc theo môn")} />
      </div>

      {data && !rows.length ? (
        <Card padded={false}>
          <EmptyState
            title={t("ui.results.empty_title", "Chưa có nội dung thi")}
            description={t("ui.results.empty_desc", "Nhập danh sách hoặc bốc thăm để tạo trận / lượt, kết quả sẽ hiện ở đây khi thi đấu.")}
          />
        </Card>
      ) : (
        <div className={ui.tableWrap}>
          <table className={cx(ui.table, "min-w-[980px]")} data-testid="results-list">
            <thead>
              <tr>
                <th scope="col" className={ui.th}>{t("ui.results.col_content", "Nội dung")}</th>
                <th scope="col" className={cx(ui.th, "w-[140px]")}>{t("ui.results.col_disc", "Môn")}</th>
                <th scope="col" className={cx(ui.th, "w-[160px]")}>{t("ui.results.col_progress", "Tiến độ")}</th>
                {/* Chuẩn ERP: cột tự co theo nội dung (không ép bề rộng) để tên nội dung không bị xuống 3 dòng */}
                <th scope="col" className={ui.th}>{t("ui.results.col_status", "Trạng thái")}</th>
                <th scope="col" className={ui.th}>{t("ui.results.col_first", "Nhất")}</th>
                <th scope="col" className={cx(ui.th, "w-[1%] text-right")}>
                  {t("ui.results.col_action", "Thao tác")}
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const st = statusOf(t, r);
                const pending = r.status === "pending";
                const rankable = r.status === "complete";
                const label = r.status === "pending" ? t("ui.results.view", "Xem") : r.status === "locked" ? t("ui.results.view", "Xem") : t("ui.results.rank", "Xếp hạng");
                return (
                  <tr
                    key={r.key}
                    className={cx(ui.tr, rankable && "border-l-4 border-l-status-warning bg-ws-bg", pending && "opacity-60")}
                    data-testid="results-row"
                  >
                    <td className={cx(ui.td, "min-w-[180px] max-w-[420px] break-words font-medium 2xl:max-w-[640px]")}>{r.name}</td>
                    <td className={cx(ui.td, ui.muted)}>{disciplineLabel(t, r.discipline)}</td>
                    <td className={cx(ui.td, "tabular-nums")}>{progressLabel(t, r)}</td>
                    <td className={ui.td}>
                      <StatusChip tone={st.tone}>{st.text}</StatusChip>
                      {r.changed && <div className="mt-0.5 text-xs font-medium text-status-danger">{t("ui.results.changed_after_lock", "Điểm đổi sau khi chốt")}</div>}
                    </td>
                    <td className={cx(ui.td, "max-w-[260px] break-words 2xl:max-w-[360px]")}>{r.first || "—"}</td>
                    <td className={cx(ui.td, "text-right")}>
                      <Btn
                        size="sm"
                        className="min-w-[96px]"
                        variant={rankable ? "primary" : "secondary"}
                        onClick={() => open(r)}
                        aria-label={`${label}: ${r.name}`}
                      >
                        {label}
                      </Btn>
                    </td>
                  </tr>
                );
              })}
              {!shown.length && rows.length > 0 && (
                <tr>
                  <td colSpan={6} className={cx(ui.td, "py-8 text-center", ui.muted)}>
                    {t("ui.results.no_match", "Không có nội dung khớp bộ lọc")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <p className={cx("mt-3 text-xs", ui.muted)}>
        {t(
          "ui.results.list_note",
          "Xếp hạng tự tính từ điểm và kết quả trận đã lưu. Chỉ nội dung đã chốt được tính vào tổng sắp và in bản chính thức."
        )}
      </p>
    </div>
  );
}
