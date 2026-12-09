import React, { useEffect, useMemo, useState } from "react";
import { Btn, Kbd, StatCard, Tabs, WithReason, cx, ui } from "../../../../../components/ui";
import SyncStatusLines from "../SyncStatusLines";
import { STATE_TONE, contentKind, describe, diffRowCount, kindLabel, rowState, stateLabel } from "./lanUtils";
import { receivedAt, sessionSource } from "./ReceivedPackages";

/**
 * Figma S1f · "Gói từ {máy} · {giờ}": 4 thẻ số liệu, lọc theo nhóm, bảng so sánh từng nội dung
 * (Trên máy gửi / Trên máy này / Khác biệt / Cách xử lý). Còn mục "Cần chọn lại" thì chưa cho áp dụng.
 */
export default function PackageReview({
  t,
  session,
  stagingData,
  mappings,
  localRecords,
  loading,
  applying,
  onBack,
  onDelete,
  onApply,
  onEdit,
  onShowDetail,
}) {
  const [tab, setTab] = useState("all");

  const rows = useMemo(
    () =>
      stagingData.map((s) => {
        const m = mappings[s.id] || { action: "insert", mapping_to_id: null };
        const localList = localRecords[s.table_name] || [];
        const state = rowState(s, m, localList);
        const target = m.mapping_to_id ? localList.find((r) => r.id === m.mapping_to_id) : null;
        const kind = s.table_name === "competition_dk" ? contentKind(s.record_data) : null;
        const group = s.table_name === "competition_match_team" ? "team" : kind === "DK" ? "dk" : kind ? "qv" : "other";
        return { s, m, state, target, kind, group };
      }),
    [stagingData, mappings, localRecords]
  );

  const counts = rows.reduce((a, r) => ({ ...a, [r.state]: (a[r.state] || 0) + 1 }), {});
  const byGroup = rows.reduce((a, r) => ({ ...a, [r.group]: (a[r.group] || 0) + 1 }), {});
  const nChoose = counts.choose || 0;
  const nApply = rows.filter((r) => r.state !== "skip").length;
  const canApply = !applying && !loading && nChoose === 0 && nApply > 0;
  // Chuẩn ERP: nút Áp dụng khoá thì nói lý do
  const applyReason = loading
    ? t("ui.lan.reason_loading", "Đang tải gói…")
    : nChoose > 0
      ? t("ui.lan.need_choose", { count: nChoose, defaultValue: "Còn {{count}} mục cần chọn lại trước khi áp dụng" })
      : nApply === 0
        ? t("ui.lan.reason_nothing", "Mọi mục đang để Bỏ qua – không có gì để áp dụng")
        : null;

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (canApply) onApply();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canApply, onApply]);

  const tabs = [
    { key: "all", label: t("ui.lan.tab_all", "Tất cả"), count: rows.length },
    ...(nChoose ? [{ key: "choose", label: t("ui.lan.tab_choose", "Cần chọn lại"), count: nChoose }] : []),
    ...(byGroup.dk ? [{ key: "dk", label: t("ui.lan.kind_dk", "Đối kháng"), count: byGroup.dk }] : []),
    ...(byGroup.qv ? [{ key: "qv", label: t("ui.lan.tab_qv", "Quyền / Võ nhạc"), count: byGroup.qv }] : []),
    ...(byGroup.team ? [{ key: "team", label: t("ui.lan.tab_team", "Lượt thi"), count: byGroup.team }] : []),
    ...(byGroup.other ? [{ key: "other", label: t("ui.lan.g_other", "Dữ liệu khác"), count: byGroup.other }] : []),
  ];
  const shown = rows.filter((r) => (tab === "all" ? true : tab === "choose" ? r.state === "choose" : r.group === tab));

  const diffText = (r) => {
    if (r.state === "choose") {
      if (!r.target) return { text: t("ui.lan.no_target", "Chưa chọn nội dung đích"), tone: "text-status-danger" };
      return {
        text: t("ui.lan.kind_clash", {
          a: kindLabel(t, r.kind),
          b: kindLabel(t, contentKind(r.target)),
          defaultValue: "Khác loại nội dung: {{a}} gặp {{b}}",
        }),
        tone: "text-status-danger",
      };
    }
    if (r.s.table_name === "competition_match_team") return { text: t("ui.lan.team_result", "Kết quả lượt thi"), tone: ui.muted };
    if (r.s.meta?.type === "partial_rows") {
      const n = Array.isArray(r.s.record_data?.items) ? r.s.record_data.items.length : null;
      return { text: n != null ? t("ui.lan.n_rows_sent", { n, defaultValue: "{{n}} dòng được gửi" }) : "—", tone: "text-amber-700 dark:text-amber-300" };
    }
    if (!r.target) return { text: "—", tone: ui.muted };
    const d = diffRowCount(r.s.record_data, r.target);
    if (d === 0) return { text: t("ui.lan.same", "Giống nhau"), tone: ui.muted };
    if (d == null) return { text: t("ui.lan.differs", "Có khác biệt"), tone: "text-amber-700 dark:text-amber-300" };
    return { text: t("ui.lan.n_rows_diff", { n: d, defaultValue: "Khác {{n}} dòng" }), tone: "text-amber-700 dark:text-amber-300" };
  };

  return (
    <div className="flex flex-col gap-4" data-testid="lan-review">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <nav aria-label={t("ui.lan.breadcrumb", "Đường dẫn")} className={cx("text-xs", ui.muted)}>
            <button type="button" className="hover:text-ws-primary" onClick={onBack}>
              {t("ui.sync.title", "Đồng bộ & sao lưu")}
            </button>
            {" › "}
            <button type="button" className="hover:text-ws-primary" onClick={onBack}>
              {t("ui.sync.tab_receive", "Dữ liệu nhận")}
            </button>
          </nav>
          <h1 className={cx("mt-1 break-words text-[20px] font-bold leading-[26px] tracking-[-0.01em]", ui.text)}>
            {t("ui.lan.pkg_title", {
              name: sessionSource(t, session),
              at: receivedAt(t, session?.received_at).replace(/ hôm nay$/, ""),
              defaultValue: "Gói từ {{name}} · {{at}}",
            })}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Chuẩn ERP: Từ chối gói = nguy hiểm (viền đỏ, có hộp xác nhận); Áp dụng = nút chính duy nhất */}
          <Btn variant="danger-outline" onClick={() => onDelete(session.session_id)}>
            {t("ui.lan.reject_pkg", "Từ chối gói")}
          </Btn>
          <WithReason reason={!applying ? applyReason : null}>
            <Btn variant="primary" onClick={onApply} disabled={!canApply} loading={applying} data-testid="lan-apply">
              {t("ui.lan.apply_n", { count: nApply, defaultValue: "Áp dụng {{count}} mục" })}
              <span aria-hidden="true">
                <Kbd className="ml-2 border-ws-on-primary text-ws-on-primary">Ctrl+S</Kbd>
              </span>
            </Btn>
          </WithReason>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="lan-review-stats">
        <StatCard label={t("ui.lan.st_insert", "Thêm mới")} value={counts.insert || 0} />
        <StatCard label={t("ui.lan.st_update", "Cập nhật")} value={counts.update || 0} />
        <StatCard label={t("ui.lan.st_skip", "Bỏ qua")} value={counts.skip || 0} />
        <StatCard label={t("ui.lan.st_choose", "Cần chọn lại")} value={nChoose} tone={nChoose > 0 ? "danger" : undefined} />
      </div>

      {/* Figma S1f/S1g: mục xung đột → một dòng nổi bật kèm nút lọc ra các mục đó */}
      <SyncStatusLines
        lines={[
          nChoose > 0 && {
            key: "choose",
            tone: "danger",
            title: t("ui.lan.need_choose", { count: nChoose, defaultValue: "Còn {{count}} mục cần chọn lại trước khi áp dụng" }),
            hint: t("ui.lan.need_choose_hint", "Nội dung nhận khác loại hoặc chưa có nội dung đích. Bấm Chọn ở từng dòng để quyết định Thêm mới, Cập nhật hay Bỏ qua"),
            actions: tab !== "choose" ? [{ key: "show", label: t("ui.lan.show_choose", "Xem các mục cần chọn"), onClick: () => setTab("choose") }] : [],
          },
        ]}
      />

      <Tabs value={tab} onChange={setTab} items={tabs} />

      {loading ? (
        <p className={cx("py-10 text-center text-sm", ui.muted)}>{t("data_sync.loading_data_structure")}</p>
      ) : (
        <div className={ui.tableWrap}>
          <table className={cx(ui.table, "min-w-[900px]")}>
            <thead>
              <tr>
                <th scope="col" className={ui.th}>{t("ui.lan.col_content", "Nội dung")}</th>
                <th scope="col" className={ui.th}>{t("ui.lan.col_sender", "Trên máy gửi")}</th>
                <th scope="col" className={ui.th}>{t("ui.lan.col_here", "Trên máy này")}</th>
                <th scope="col" className={ui.th}>{t("ui.lan.col_diff", "Khác biệt")}</th>
                <th scope="col" className={ui.th}>{t("ui.lan.col_action", "Cách xử lý")}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const inc = describe(t, r.s.table_name, r.s.record_data);
                const loc = r.target ? describe(t, r.s.table_name, r.target) : null;
                const dt = diffText(r);
                return (
                  <tr
                    key={r.s.id}
                    className={cx(ui.tr, "cursor-pointer", r.state === "choose" && "bg-red-50/60 dark:bg-red-950/20", r.state === "skip" && "opacity-70")}
                    onClick={() => onShowDetail({ type: "incoming", data: r.s.record_data })}
                    data-testid="lan-review-row"
                  >
                    <td className={cx(ui.td, "max-w-[280px] break-words font-medium 2xl:max-w-[420px]", ui.text)}>{inc.name}</td>
                    <td className={cx(ui.td, "max-w-[280px] break-words")}>
                      <div className={ui.text}>{inc.line || "—"}</div>
                      {inc.sub && <div className={cx("text-xs", ui.muted)}>{inc.sub}</div>}
                    </td>
                    <td className={cx(ui.td, "max-w-[280px] break-words")}>
                      {loc ? (
                        <>
                          <div className={ui.text}>{loc.line || loc.name}</div>
                          <div className={cx("text-xs", ui.muted)}>{loc.name !== inc.name ? loc.name : loc.sub}</div>
                        </>
                      ) : (
                        <span className={ui.muted}>
                          {r.state === "insert" ? t("ui.lan.not_here", "Chưa có trên máy này") : "—"}
                        </span>
                      )}
                    </td>
                    <td className={cx(ui.td, "text-sm")}><span className={dt.tone}>{dt.text}</span></td>
                    <td className={ui.td}>
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-ws-text">
                          <span aria-hidden="true" className={cx("h-2 w-2 rounded-full", STATE_TONE[r.state])} />
                          {stateLabel(t, r.state)}
                        </span>
                        <Btn
                          size="sm"
                          variant={r.state === "choose" ? "secondary" : "ghost"}
                          onClick={(e) => {
                            e.stopPropagation();
                            onEdit(r.s);
                          }}
                          aria-label={t("ui.lan.change_for", { name: inc.name, defaultValue: "Đổi cách xử lý: {{name}}" })}
                        >
                          {r.state === "choose" ? t("ui.lan.choose", "Chọn") : t("ui.lan.change", "Đổi")}
                        </Btn>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className={cx("border-t border-ws-line px-4 py-3 text-xs", ui.muted)}>
            {t("ui.lan.showing", {
              n: shown.length,
              total: rows.length,
              defaultValue: "Hiện {{n}} / {{total}} mục · Bấm vào một dòng để xem từng trường",
            })}
          </p>
        </div>
      )}
    </div>
  );
}
