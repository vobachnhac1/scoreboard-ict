import React, { useState } from "react";
import { cleanObject } from "../utils/dataUtils";
import { useTranslation } from "react-i18next";
import { MagnifyingGlassIcon, XMarkIcon, ArrowDownTrayIcon } from "@heroicons/react/24/outline";
import { Btn, Pill, Tabs, cx, ui } from "../../../../components/ui";
import PanelModal from "./PanelModal";

// Parse data field của competition_dk
const parseCompDKData = (value) => {
  if (!value) return null;
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return cleanObject(parsed);
  } catch {
    return null;
  }
};


// Render field data của competition_dk dạng bảng đẹp với export CSV
const CompDKDataTable = ({ value, fileName }) => {
  const { t } = useTranslation();

  const [search, setSearch] = useState("");
  const [sortCol, setSortCol] = useState(null);
  const [sortAsc, setSortAsc] = useState(true);

  const parsed = parseCompDKData(value);
  if (!parsed) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900/40">
        <span className={cx("text-sm", ui.muted)}>
          {value ? t("data_sync.invalid_data") : t("data_sync.no_data")}
        </span>
      </div>
    );
  }

  const headers = parsed[0] || [];
  let rows = parsed.slice(1);
  const originalCount = rows.length;

  // Filter
  const q = search.trim().toLowerCase();
  if (q) {
    rows = rows.filter((row) =>
      row.some((cell) => String(cell ?? "").toLowerCase().includes(q))
    );
  }

  // Sort
  if (sortCol !== null) {
    rows = [...rows].sort((a, b) => {
      const av = a[sortCol] ?? "";
      const bv = b[sortCol] ?? "";
      const n = Number(av) - Number(bv);
      if (!isNaN(n) && av !== "" && bv !== "") return sortAsc ? n : -n;
      return sortAsc
        ? String(av).localeCompare(String(bv), "vi")
        : String(bv).localeCompare(String(av), "vi");
    });
  }

  const toggleSort = (idx) => {
    if (sortCol === idx) setSortAsc((v) => !v);
    else { setSortCol(idx); setSortAsc(true); }
  };

  const exportCSV = () => {
    const csvContent = [
      headers.join(","),
      ...rows.map((row) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
    ].join("\n");

    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${fileName || "data"}_export.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // tạo format dữ liệu lại trước khi data theo dạng DK, DOL thì không cần dổi | TUV, SOL thì cần dổi 2 row thì 1 | DAL thì cần đổi 4 row thành 1
  const formatData = () => {
    const type = headers[0];
    const formatted = [];
    if (type === "DK" || type === "DOL") return rows;
    if (type === "TUV" || type === "SOL") {
      for (let i = 0; i < rows.length; i += 2) {
        const row1 = rows[i];
        const row2 = rows[i + 1];
        formatted.push([row1, row2]);
      }
    }
    if (type === "DAL") {
      for (let i = 0; i < rows.length; i += 4) {
        const row1 = rows[i];
        const row2 = rows[i + 1];
        const row3 = rows[i + 2];
        const row4 = rows[i + 3];
        formatted.push([row1, row2, row3, row4]);
      }
    }
    if (type == "VON") {
      for (let i = 0; i < rows.length;) {
        let count = 1;
        if (rows[i] && rows[i][1] == "VON" && rows[i][5] != null) {
          const val = Number(rows[i][5]);
          count = !isNaN(val) && val > 1 ? val : 1;
        }
        let arrRow = [];
        for (let j = 0; j < count; j++) {
          if (rows[i + j]) arrRow.push(rows[i + j]);
        }
        formatted.push(arrRow);
        i += count;
      }
    }
    return formatted;
  };

  const dash = <span className="text-slate-400">—</span>;
  const show = (v) => (v !== null && v !== undefined ? String(v) : dash);

  return (
    <div className="space-y-3">
      {/* Tìm kiếm & xuất CSV */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <label htmlFor="rdm-search" className="sr-only">{t("data_sync.search_record_data")}</label>
          <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            id="rdm-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("data_sync.search_record_data")}
            className={cx(ui.input, "pl-9 pr-9")}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label={t("ui.sync.detail_clear_search", "Xoá tìm kiếm")}
              className="absolute right-2 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <XMarkIcon className="h-4 w-4" />
            </button>
          )}
        </div>
        <span className={cx("text-sm tabular-nums", ui.muted)}>
          {rows.length} / {originalCount} {t("data_sync.records")}
        </span>
        {q && <Pill tone="blue">{t("data_sync.filtering")}</Pill>}
        <Btn size="sm" variant="secondary" icon={ArrowDownTrayIcon} onClick={exportCSV} title={t("data_sync.export_csv")}>
          {t("data_sync.export_csv_label")}
        </Btn>
      </div>

      {/* Bảng dữ liệu */}
      <div className={ui.tableWrap}>
        <div className="max-h-[500px] overflow-y-auto">
          <table className={ui.table}>
            <thead className="sticky top-0 z-20">
              <tr>
                <th scope="col" className={cx(ui.th, "w-14 text-center")}>#</th>
                {headers.map((header, idx) => (
                  <th
                    key={idx}
                    scope="col"
                    aria-sort={sortCol === idx ? (sortAsc ? "ascending" : "descending") : "none"}
                    className={cx(ui.th, "whitespace-nowrap !p-0")}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(idx)}
                      className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left uppercase hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      <span>{header}</span>
                      <span aria-hidden="true" className={sortCol === idx ? "text-blue-600 dark:text-blue-400" : "text-slate-300 dark:text-slate-600"}>
                        {sortCol === idx ? (sortAsc ? "▲" : "▼") : "▲"}
                      </span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr className={ui.tr}>
                  <td colSpan={headers.length + 1} className={cx(ui.td, "py-10 text-center", ui.muted)}>
                    {q ? t("data_sync.no_matching_results") : t("data_sync.empty_record")}
                  </td>
                </tr>
              ) : (
                formatData().map((item, rowIdx) => {
                  const isGrouped = Array.isArray(item) && item.length > 0 && Array.isArray(item[0]);
                  const displayRow = isGrouped ? item[0] : item;
                  return (
                    <tr key={rowIdx} className={cx(ui.tr, "hover:bg-slate-50 dark:hover:bg-slate-700/40")}>
                      <td className={cx(ui.td, "text-center text-xs tabular-nums", ui.muted)}>{rowIdx + 1}</td>
                      {headers.map((headerStr, cellIdx) => {
                        if (!isGrouped) {
                          const val = displayRow[cellIdx];
                          return (
                            <td key={cellIdx} className={ui.td}>
                              <div className="max-w-[300px] truncate" title={String(val ?? "")}>{show(val)}</div>
                            </td>
                          );
                        }

                        const val1 = displayRow[cellIdx];
                        const headerLower = String(headerStr).toLowerCase();
                        const nameVariants = t("data_sync.name_column_variants").split(",").map(v => v.trim().toLowerCase());
                        let isNameCol = nameVariants.some(v => headerLower.includes(v)) || cellIdx === 2;
                        if (headers[0] == 'VON') isNameCol = nameVariants.some(v => headerLower.includes(v)) || cellIdx === 3;

                        if (isNameCol) {
                          return (
                            <td key={cellIdx} className={cx(ui.td, "bg-slate-50 dark:bg-slate-900/30")}>
                              <div className="flex flex-col gap-1">
                                {item.map((r, subIdx) => (
                                  <div key={subIdx} className={cx("flex max-w-[300px] items-center gap-2 truncate font-semibold", ui.text)} title={String(r[cellIdx] ?? "")}>
                                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-200 text-xs font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">{subIdx + 1}</span>
                                    {show(r[cellIdx])}
                                  </div>
                                ))}
                              </div>
                            </td>
                          );
                        }

                        let isStaticCol = cellIdx === 0 || cellIdx === 1 || cellIdx === 3 || cellIdx === 4;
                        if (headers[0] == "VON") isStaticCol = cellIdx === 0 || cellIdx === 1 || cellIdx === 2 || cellIdx === 4 || cellIdx === 5;

                        const allSame = !isStaticCol && item.every((r) => r && String(r[cellIdx] || "") === String(val1 || ""));
                        if (isStaticCol || allSame) {
                          return (
                            <td key={cellIdx} className={ui.td}>
                              <div className="max-w-[250px] truncate" title={String(val1 ?? "")}>{show(val1)}</div>
                            </td>
                          );
                        }
                        return (
                          <td key={cellIdx} className={ui.td}>
                            <div className="flex flex-col gap-1">
                              {item.map((r, subIdx) => (
                                <div key={subIdx} className="max-w-[250px] truncate border-b border-slate-100 pb-1 last:border-0 last:pb-0 dark:border-slate-700" title={String(r?.[cellIdx] ?? "")}>
                                  {show(r?.[cellIdx])}
                                </div>
                              ))}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className={cx("flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3.5 py-2 text-sm dark:border-slate-700", ui.muted)}>
          <span>
            {headers.length} {t("data_sync.columns")} · {rows.length} {t("data_sync.rows")}
          </span>
          {sortCol !== null && (
            <Btn size="xs" variant="ghost" icon={XMarkIcon} onClick={() => { setSortCol(null); setSortAsc(true); }}>
              {t("data_sync.clear_sort")}
            </Btn>
          )}
        </div>
      </div>
    </div>
  );
};

// Field hiển thị ở tab riêng (không nằm trong cột thông tin)
const DATA_FIELDS = ["data", "config_system", "scores", "referrers"];

// Danh sách giám định
const ReferrersTable = ({ value }) => {
  const { t } = useTranslation();
  if (!value) return null;
  let valueParse;
  try {
    valueParse = typeof value === "string" ? JSON.parse(value) : value;
  } catch (e) {
    return <div className="p-4 text-sm text-red-700 dark:text-red-300">{t("data_sync.invalid_data")}</div>;
  }
  const refData = Array.isArray(valueParse) ? valueParse : Object.values(valueParse || {});
  if (refData.length === 0) return <div className={cx("p-4 text-sm", ui.muted)}>{t("data_sync.no_data")}</div>;

  return (
    <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
      {refData.map((row, idx) => {
        const role = row.role || "";
        const isCenter = role.toLowerCase().includes('center');
        const isTechnical = role.toLowerCase().includes('technical') || role.toLowerCase().includes('operator');

        return (
          <li key={idx} className={cx(ui.card, "flex items-center gap-3 p-3")}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-sm font-semibold tabular-nums text-slate-700 dark:bg-slate-700 dark:text-slate-200">
              {idx + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className={cx("truncate font-semibold", ui.text)}>{row.full_name || row.fullname || row.name || "—"}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <Pill tone={isCenter ? "amber" : isTechnical ? "purple" : "blue"}>
                  {t(`data_sync.role_labels.${role}`, { defaultValue: role })}
                </Pill>
                <span className={cx("font-mono text-xs", ui.muted)}>{role}</span>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
};

// Dạng khoá – giá trị cho cấu hình & điểm
const KVObjectDisplay = ({ data, type = "blue" }) => {
  const { t } = useTranslation();
  if (!data || typeof data !== 'object') return null;

  const entries = Object.entries(data).filter(([k]) => k !== 'lkey');
  if (entries.length === 0) return <div className={cx("p-4 text-sm", ui.muted)}>{t("data_sync.no_data")}</div>;

  return (
    <dl className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
      {entries.map(([key, value]) => (
        <div key={key} className={cx(ui.card, "p-3")}>
          <dt className="flex flex-wrap items-baseline gap-2">
            <span className={cx("text-sm font-semibold", ui.text)}>
              {t(`data_sync.meta_labels.${key}`, { defaultValue: key.replace(/_/g, ' ') })}
            </span>
            <span className={cx("font-mono text-xs", ui.muted)}>{key}</span>
          </dt>
          <dd className="mt-1 break-all text-sm text-slate-700 dark:text-slate-200">
            {value && typeof value === 'object' ? (
              <pre className="mt-1 overflow-x-auto whitespace-pre-wrap rounded bg-slate-50 p-2 text-xs dark:bg-slate-900">
                {JSON.stringify(cleanObject(value), null, 2)}
              </pre>
            ) : String(value ?? "—")}
          </dd>
        </div>
      ))}
    </dl>
  );
};

const RecordDetailModal = ({ show, record, onClose }) => {
  const { t, i18n } = useTranslation();

  const [activeTab, setActiveTab] = useState("table"); // "table" | "json" | "config" | "scores" | "referrers"

  if (!show || !record) return null;

  const hasData = "data" in record;
  const hasConfig = "config_system" in record && record.config_system;
  const hasScores = "scores" in record && record.scores;
  const hasReferrers = "referrers" in record && record.referrers;

  // Loại bỏ tất cả DATA_FIELDS khỏi cột thông tin
  const metaEntries = Object.entries(record).filter(([k]) => !DATA_FIELDS.includes(k));

  const tryParse = (val) => {
    if (typeof val !== 'string') return val;
    try { return JSON.parse(val); } catch (e) { return val; }
  };

  const dataValue = record.data;
  const configValue = tryParse(record.config_system);
  const scoresValue = tryParse(record.scores);
  const referrersValue = record.referrers;

  const renderMetaValue = (key, value) => {
    if (value === null || value === undefined)
      return <span className={cx("text-xs", ui.muted)}>null</span>;
    if (typeof value === "object")
      return (
        <pre className="max-h-20 overflow-y-auto rounded bg-slate-100 p-1.5 font-mono text-xs text-slate-700 dark:bg-slate-900 dark:text-slate-300">
          {JSON.stringify(cleanObject(value), null, 2)}
        </pre>
      );
    const str = String(value);
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
      const d = new Date(str);
      return (
        <span className="text-sm text-slate-700 dark:text-slate-300">
          {isNaN(d) ? str : d.toLocaleString(i18n.language === "vi" ? "vi-VN" : "en-US")}
        </span>
      );
    }
    return <span className={cx("break-all text-sm font-semibold", ui.text)}>{str}</span>;
  };

  // Figma M15: tab nghiệp vụ trước, Dữ liệu gốc (JSON, cho kỹ thuật) để cuối
  const tabItems = [
    hasData && { key: "table", label: t("data_sync.data") },
    hasScores && { key: "scores", label: t("data_sync.scores") },
    hasReferrers && { key: "referrers", label: t("data_sync.referees") },
    hasConfig && { key: "config", label: t("data_sync.config_tab", "Cấu hình") },
    { key: "json", label: t("data_sync.raw_json_tab", "Dữ liệu gốc (JSON)") },
  ].filter(Boolean);
  const currentTab = tabItems.some((x) => x.key === activeTab) ? activeTab : tabItems[0].key;

  return (
    <PanelModal
      open={show}
      onClose={onClose}
      drawer
      size="xl"
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          {t("data_sync.system_record_detail")}
          <Pill tone="slate">ID #{record.id}</Pill>
        </span>
      }
      description={t("data_sync.check_data_properties")}
      closeLabel={t("data_sync.close_details")}
      bodyClassName="!px-0 !py-0 flex min-h-0 !overflow-hidden"
      footer={
        <>
          <div className={cx("mr-auto flex flex-wrap items-center gap-2 text-sm", ui.muted)}>
            <span>{Object.keys(record).length} {t("data_sync.fields_detected")}</span>
            {hasData && <Pill tone="blue">{t("data_sync.data")}</Pill>}
            {hasScores && <Pill tone="blue">{t("data_sync.scores")}</Pill>}
            {hasReferrers && <Pill tone="blue">{t("data_sync.referees")}</Pill>}
          </div>
          <Btn variant="secondary" onClick={onClose}>{t("data_sync.close_details")}</Btn>
        </>
      }
    >
      {/* Cột thông tin */}
      <aside className="flex w-64 shrink-0 flex-col overflow-hidden border-r border-slate-200 dark:border-slate-700">
        <div className={cx("border-b border-slate-200 px-4 py-2.5 text-sm font-semibold dark:border-slate-700", ui.text)}>
          {t("data_sync.metadata")}
        </div>
        <dl className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {metaEntries.map(([key, value]) => (
            <div key={key}>
              <dt className={cx("text-xs", ui.muted)}>
                {t(`data_sync.meta_labels.${key}`, { defaultValue: key.replace(/_/g, ' ') })}
              </dt>
              <dd className="mt-0.5">{renderMetaValue(key, value)}</dd>
            </div>
          ))}
        </dl>
      </aside>

      {/* Nội dung chính */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {(hasData || hasConfig || hasScores || hasReferrers) ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-2">
              {tabItems.length > 0 && <Tabs items={tabItems} value={currentTab} onChange={setActiveTab} className="flex-1" />}
              {record.file_name && (
                <span className={cx("text-sm", ui.muted)}>
                  <b className={ui.text}>{record.file_name}</b> · {record.sheet_name || t("data_sync.master_sheet")}
                </span>
              )}
            </div>

            <div className="flex-1 overflow-auto p-4">
              {currentTab === "table" && hasData ? (
                <CompDKDataTable value={dataValue} fileName={record.file_name} />
              ) : currentTab === "config" && hasConfig ? (
                <KVObjectDisplay data={configValue} type="blue" />
              ) : currentTab === "scores" && hasScores ? (
                <KVObjectDisplay data={scoresValue} type="blue" />
              ) : currentTab === "referrers" && hasReferrers ? (
                <ReferrersTable value={referrersValue} />
              ) : currentTab === "json" ? (
                <pre className="h-full overflow-auto rounded-lg bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
                  {JSON.stringify(record, null, 2)}
                </pre>
              ) : null}
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden p-4">
            <h3 className={cx("mb-2 text-sm font-semibold", ui.text)}>{t("data_sync.json_data_structure")}</h3>
            <pre className="flex-1 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
              {JSON.stringify(record, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </PanelModal>
  );
};

export default RecordDetailModal;
