import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Btn, Card, EmptyState, FilterChips, Kbd, PageHeader, cx, ui } from "../../../components/ui";
import CourtGapBanner from "./CourtGapBanner";
import ResultStatus from "./ResultStatus";
import { MEDAL, RESULTS_PATH, api, disciplineLabel, errMsg, printPath } from "./resultsUtils";

/** Figma R5 · Tổng sắp huy chương: chỉ nội dung đã chốt, xếp Vàng → Bạc → Đồng (hoặc theo tổng – cấu hình) */
export default function MedalTally({ t }) {
  const navigate = useNavigate();
  const [disc, setDisc] = useState("all");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [order, setOrder] = useState(null);

  const load = async () => {
    try {
      setError(null);
      setData(await api.tally(disc));
    } catch (e) {
      setError(errMsg(e));
    }
  };
  useEffect(() => {
    load();
  }, [disc, order]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        navigate(printPath({ template: "tally", disc }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, disc]);

  const c = data?.counts || {};
  const notLocked = (data?.total || 0) - (c.locked || 0);
  const chips = [
    { key: "all", label: t("ui.results.all_disc", "Tất cả môn") },
    { key: "dk", label: disciplineLabel(t, "dk") },
    { key: "quyen", label: disciplineLabel(t, "quyen") },
    { key: "vonhac", label: disciplineLabel(t, "vonhac") },
  ];
  const changeOrder = async (v) => {
    await api.saveRules({ tallyOrder: v });
    setOrder(v);
  };

  return (
    <div>
      <PageHeader
        breadcrumb={[
          { label: t("ui.results.crumb", "Kết quả & In"), to: RESULTS_PATH },
          { label: data ? t("ui.results.n_locked_of", { a: c.locked || 0, b: data.total, defaultValue: "{{a}}/{{b}} nội dung đã chốt" }) : "" },
        ]}
        title={t("ui.results.tally", "Tổng sắp huy chương")}
        actions={
          <Btn variant="primary" disabled={!data?.rows?.length} title={!data?.rows?.length ? t("ui.results.tally_print_disabled", "Chưa có nội dung nào đã chốt để in") : undefined} onClick={() => navigate(printPath({ template: "tally", disc }))} data-testid="tally-print">
            {t("ui.results.print", "In / xuất")} <Kbd className="!border-white/60 !text-white">Ctrl P</Kbd>
          </Btn>
        }
      />
      {error && (
        <ResultStatus
          tone="danger"
          className="mb-4"
          title={t("ui.results.load_failed", "Không tải được kết quả")}
          hint={error}
          actions={[{ key: "retry", label: t("ui.common.retry", "Thử lại"), onClick: load }]}
        />
      )}
      <CourtGapBanner t={t} gaps={data?.courtGaps} className="mb-4" />
      {data && notLocked > 0 && (
        // Chuẩn ERP: "Tạm tính" nói rõ thiếu gì + nút tới nội dung cần chốt
        <ResultStatus
          tone="warning"
          className="mb-4"
          testid="tally-provisional"
          title={t("ui.results.tally_provisional_title", { a: c.locked || 0, b: data.total, defaultValue: "Tạm tính: {{a}}/{{b}} nội dung đã chốt" })}
          hint={t("ui.results.tally_provisional2", {
            c: c.complete || 0,
            d: (c.running || 0) + (c.pending || 0),
            defaultValue: "{{c}} nội dung đủ kết quả nhưng chưa chốt và {{d}} nội dung đang hoặc chưa thi chưa được tính. Chốt từng nội dung để có tổng sắp chính thức",
          })}
          actions={[
            (c.complete || 0) > 0 && {
              key: "go",
              label: t("ui.results.go_need_lock", "Xem nội dung chờ chốt"),
              onClick: () => navigate(`${RESULTS_PATH}?status=complete`),
            },
          ]}
        />
      )}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <FilterChips items={chips} value={disc} onChange={setDisc} label={t("ui.results.filter_disc", "Lọc theo môn")} />
        <label htmlFor="tally-order" className={cx("text-sm sm:ml-auto", ui.muted)}>
          {t("ui.results.tally_order", "Thứ tự xếp")}
        </label>
        <select id="tally-order" className={cx(ui.input, "!w-auto")} value={data?.order || "gold"} onChange={(e) => changeOrder(e.target.value)}>
          <option value="gold">{t("ui.results.order_gold", "Vàng → Bạc → Đồng")}</option>
          <option value="total">{t("ui.results.order_total", "Tổng số huy chương")}</option>
        </select>
      </div>

      {data && !data.rows.length ? (
        <Card padded={false}>
          <EmptyState
            title={t("ui.results.tally_empty", "Chưa có nội dung nào đã chốt")}
            description={t("ui.results.tally_empty_desc", "Chốt kết quả từng nội dung ở màn Xếp hạng, tổng sắp sẽ tự cập nhật.")}
          />
        </Card>
      ) : (
        <div className={ui.tableWrap}>
          <table className={cx(ui.table, "min-w-[720px]")} data-testid="tally-table">
            <thead>
              <tr>
                <th scope="col" className={cx(ui.th, "w-20")}>{t("ui.results.col_rank", "Hạng")}</th>
                <th scope="col" className={ui.th}>{t("ui.results.col_unit", "Đơn vị")}</th>
                {["gold", "silver", "bronze"].map((k) => (
                  <th key={k} scope="col" className={cx(ui.th, "w-36 text-right")}>
                    <span className="inline-flex items-center gap-2">
                      <span aria-hidden="true" className={cx("h-2.5 w-2.5 rounded-full", MEDAL[k].dot)} />
                      {t(MEDAL[k].key, MEDAL[k].label)}
                    </span>
                  </th>
                ))}
                <th scope="col" className={cx(ui.th, "w-36 text-right")}>{t("ui.results.col_sum", "Tổng")}</th>
              </tr>
            </thead>
            <tbody>
              {(data?.rows || []).map((r) => (
                <tr key={r.unit} className={ui.tr} data-testid="tally-row">
                  <td className={cx(ui.td, "font-score text-lg font-semibold tabular-nums")}>{r.rank}</td>
                  <td className={cx(ui.td, "max-w-[480px] break-words font-medium")}>{r.unit}</td>
                  {["gold", "silver", "bronze", "total"].map((k) => (
                    <td key={k} className={cx(ui.td, "text-right font-score text-lg font-semibold tabular-nums")}>
                      {r[k]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && (
        <p className={cx("mt-3 text-xs", ui.muted)} data-testid="tally-caption">
          {t("ui.results.tally_caption", {
            g: data.sum.gold,
            s: data.sum.silver,
            b: data.sum.bronze,
            defaultValue: "{{g}} Vàng · {{s}} Bạc · {{b}} Đồng đã trao (Đối kháng có 2 đồng hạng ba mỗi hạng cân)",
          })}
        </p>
      )}
    </div>
  );
}
