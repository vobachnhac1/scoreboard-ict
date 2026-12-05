import React from "react";
import { Btn, Kbd, WsDialog, cx, ui } from "../../../../../components/ui";
import { describe } from "./lanUtils";

/**
 * Figma S1h · "Đã áp dụng ok / n mục": số liệu Thêm mới / Cập nhật / Bỏ qua / Lỗi và từng mục lỗi.
 * Gói vẫn giữ các mục lỗi để áp dụng lại sau khi sửa.
 */
export default function ApplyResultDialog({ t, result, stagingData, onClose }) {
  const open = !!result;
  const errors = result?.errors || [];
  const ok = (result?.inserted || 0) + (result?.updated || 0);
  const total = result?.total || ok + errors.length;

  const items = errors.map((e, i) => {
    const sid = typeof e === "object" ? e?.staging_id : null;
    const st = sid != null ? stagingData.find((s) => s.id === sid) : null;
    const name = st ? describe(t, st.table_name, st.record_data).name : t("ui.lan.err_item", { n: i + 1, defaultValue: "Mục {{n}}" });
    const msg = typeof e === "string" ? e : e?.error || e?.message || JSON.stringify(e);
    return { key: `${sid ?? "x"}-${i}`, name, msg };
  });

  const exportErrors = () => {
    const text = items.map((x) => `${x.name}\t${x.msg}`).join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `DigiSports_loi_ap_dung_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const Stat = ({ label, value, danger }) => (
    <div className="rounded-lg bg-ws-subtle px-3 py-2">
      <div className={cx("text-xs", ui.muted)}>{label}</div>
      <div className={cx("font-score text-2xl font-semibold tabular-nums", danger ? "text-status-danger" : ui.text)}>{value}</div>
    </div>
  );

  return (
    <WsDialog
      open={open}
      onClose={onClose}
      width={580}
      title={t("ui.lan.applied_title", { ok, total, defaultValue: "Đã áp dụng {{ok}} / {{total}} mục" })}
      description={t("ui.lan.applied_desc", {
        count: errors.length,
        defaultValue: "{{count}} mục chưa vào được máy này. Gói vẫn giữ các mục đó để áp dụng lại sau khi sửa.",
      })}
      footer={
        <>
          <Btn onClick={exportErrors} disabled={!items.length}>
            {t("ui.lan.export_errors", "Xuất danh sách lỗi")}
          </Btn>
          <Btn variant="primary" onClick={onClose} data-testid="lan-result-close">
            {t("ui.lan.close", "Đóng")}
            <span aria-hidden="true">
              <Kbd className="ml-2 border-ws-on-primary text-ws-on-primary">Enter</Kbd>
            </span>
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-4" data-testid="lan-apply-result">
        <div className="grid grid-cols-4 gap-2">
          <Stat label={t("ui.lan.st_insert", "Thêm mới")} value={result?.inserted || 0} />
          <Stat label={t("ui.lan.st_update", "Cập nhật")} value={result?.updated || 0} />
          <Stat label={t("ui.lan.st_skip", "Bỏ qua")} value={result?.skipped || 0} />
          <Stat label={t("ui.lan.st_error", "Lỗi")} value={errors.length} danger />
        </div>
        {items.length > 0 && (
          <div>
            <h3 className={cx("pb-2 text-sm font-medium", ui.text)}>{t("ui.lan.err_title", "Mục lỗi")}</h3>
            <ul className="flex flex-col">
              {items.slice(0, 50).map((x) => (
                <li key={x.key} className="border-t border-ws-line py-2.5">
                  <div className="text-sm font-medium text-status-danger">{x.name}</div>
                  <div className={cx("text-sm", ui.muted)}>{x.msg}</div>
                </li>
              ))}
            </ul>
            {items.length > 50 && (
              <p className={cx("pt-2 text-xs", ui.muted)}>
                {t("ui.lan.more_errors", { n: items.length - 50, defaultValue: "… và {{n}} lỗi khác (xem trong tệp xuất)" })}
              </p>
            )}
          </div>
        )}
      </div>
    </WsDialog>
  );
}
