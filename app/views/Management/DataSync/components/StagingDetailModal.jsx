import React from "react";
import { useTranslation } from "react-i18next";
import PanelModal from "./PanelModal";
import { HIDDEN_DETAIL_KEYS } from "../constants";
import { Btn, cx, ui } from "../../../../components/ui";

const innerTh = "whitespace-nowrap border-r border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300";
const innerTd = "border-r border-slate-100 px-3 py-1.5 text-xs text-slate-700 dark:border-slate-700/70 dark:text-slate-200";

const InnerTable = ({ head, rows }) => (
  <div className="max-h-[400px] overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
    <table className="w-full min-w-max border-collapse">
      <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900">
        <tr>
          <th scope="col" className={cx(innerTh, "w-10 text-center")}>#</th>
          {head}
        </tr>
      </thead>
      <tbody>{rows}</tbody>
    </table>
  </div>
);

/** Chi tiết một bản ghi trong phiên dữ liệu nhận (máy nguồn / máy đích) */
const StagingDetailModal = ({ record, onClose }) => {
  const { t } = useTranslation();

  const renderValue = (key, value) => {
    let isObject = value !== null && typeof value === "object";
    let parsedValue = value;
    let isArrayOfArrays = false;

    if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value);
        if (parsed !== null && typeof parsed === "object") {
          parsedValue = parsed;
          isObject = true;
        }
      } catch (e) { }
    }

    if (Array.isArray(parsedValue) && parsedValue.length > 0 && Array.isArray(parsedValue[0])) {
      isArrayOfArrays = true;
    }

    const displayValue = isObject ? JSON.stringify(parsedValue, null, 2) : String(parsedValue ?? "—");

    if (isArrayOfArrays) {
      return (
        <InnerTable
          head={parsedValue[0].map((h, i) => (
            <th key={i} scope="col" className={innerTh}>{String(h ?? "")}</th>
          ))}
          rows={parsedValue.slice(1).map((row, rowIdx) => (
            <tr key={rowIdx} className="border-t border-slate-100 dark:border-slate-700/70">
              <td className={cx(innerTd, "text-center tabular-nums text-slate-500")}>{rowIdx + 1}</td>
              {row.map((cell, cellIdx) => (
                <td key={cellIdx} className={innerTd}>
                  <div className="max-w-[250px] truncate" title={String(cell ?? "")}>{String(cell ?? "-")}</div>
                </td>
              ))}
            </tr>
          ))}
        />
      );
    }

    if (key === "referrers" && isObject) {
      const refData = Array.isArray(parsedValue) ? parsedValue : Object.values(parsedValue);
      if (refData.length === 0) return <span className={ui.muted}>{t("data_sync.no_data")}</span>;
      const cols = Object.keys(refData[0]).filter((c) => c?.toUpperCase() !== "REFEREE_ID");
      return (
        <InnerTable
          head={cols.map((col) => (
            <th key={col} scope="col" className={innerTh}>{t(`data_sync.meta_labels.${col}`, { defaultValue: col })}</th>
          ))}
          rows={refData.map((row, idx) => (
            <tr key={idx} className="border-t border-slate-100 dark:border-slate-700/70">
              <td className={cx(innerTd, "text-center tabular-nums text-slate-500")}>{idx + 1}</td>
              {cols.map((col) => (
                <td key={col} className={innerTd}>
                  <div className="max-w-[250px] truncate" title={String(row[col] ?? "")}>
                    {col === "role" ? t(`data_sync.role_labels.${row[col]}`, { defaultValue: row[col] }) : String(row[col] ?? "-")}
                  </div>
                </td>
              ))}
            </tr>
          ))}
        />
      );
    }

    if (isObject || displayValue.length > 50) {
      return (
        <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-700 dark:bg-slate-900/60 dark:text-slate-300">
          {displayValue}
        </pre>
      );
    }

    return <span className={cx("text-sm", value == null ? ui.muted : ui.text)}>{displayValue}</span>;
  };

  return (
    <PanelModal
      open={!!record}
      onClose={onClose}
      size="xl"
      title={record?.type === "incoming" ? t("data_sync.source_machine_data") : t("data_sync.target_machine_data")}
      description={t("data_sync.data_details_check")}
      closeLabel={t("common.close")}
      footer={<Btn onClick={onClose}>{t("data_sync.close_details")}</Btn>}
    >
      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th scope="col" className={cx(ui.th, "w-[180px]")}>{t("data_sync.data_field")}</th>
              <th scope="col" className={ui.th}>{t("data_sync.detail_value")}</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(record?.data || {}).map(([key, value]) => {
              if (HIDDEN_DETAIL_KEYS.includes(key)) return null;
              return (
                <tr key={key} className={ui.tr}>
                  <th scope="row" className={cx(ui.td, "align-top text-left font-semibold")}>
                    {t(`data_sync.meta_labels.${key}`, { defaultValue: key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " ") })}
                  </th>
                  <td className={cx(ui.td, "align-top")}>{renderValue(key, value)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </PanelModal>
  );
};

export default StagingDetailModal;
