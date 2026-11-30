import React from "react";
import { useTranslation } from "react-i18next";
import { ChevronDownIcon, XMarkIcon, ArrowsRightLeftIcon } from "@heroicons/react/24/outline";
import { Btn, IconBtn, Pill, Card, cx, ui } from "../../../../components/ui";

const CompetitionDKMultiView = ({
  tableRecords,
  selectedDataRows,
  setSelectedDataRows,
  selectedCompDKRecords,
  setSelectedCompDKRecords,
  isRecordSelectorExpanded,
  setIsRecordSelectorExpanded,
  expandedCards,
  setExpandedCards,
  isManualConnected,
  syncing,
  handleSyncSelectedDataRows,
  toggleCompDKRecord,
  toggleCompDKMultiView,
}) => {
  const totalSelectedRows = Object.values(selectedDataRows || {}).reduce((sum, arr) => sum + (arr?.length || 0), 0);
  const { t } = useTranslation();

  return (
    <div className="mt-4 space-y-3">
      {/* ===== Thanh công cụ (dính trên) ===== */}
      <Card className="sticky top-0 z-30 flex flex-wrap items-center gap-3">
        <div className="min-w-[200px] flex-1">
          <div className={cx("text-sm", ui.muted)}>{t("data_sync.merged_view_mode")}</div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className={cx("text-base font-semibold", ui.text)}>{t("data_sync.advanced_management")}</h3>
            {totalSelectedRows > 0 ? (
              <Pill tone="green" dot>{t("data_sync.selected_count", { count: totalSelectedRows })}</Pill>
            ) : (
              <span className={cx("text-sm", ui.muted)}>{t("data_sync.no_content_selected")}</span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {totalSelectedRows > 0 && (
            <Btn size="sm" variant="danger-outline" icon={XMarkIcon} onClick={() => setSelectedDataRows({})}>
              {t("data_sync.deselect_all")}
            </Btn>
          )}
          <Btn
            size="sm"
            variant="success"
            icon={ArrowsRightLeftIcon}
            loading={syncing}
            disabled={!isManualConnected || totalSelectedRows === 0 || syncing}
            onClick={handleSyncSelectedDataRows}
          >
            {syncing ? t("data_sync.sending") : <>{t("data_sync.send_sync")} {totalSelectedRows > 0 && `(+${totalSelectedRows})`}</>}
          </Btn>
        </div>
      </Card>

      {/* ===== DATA TABLE CARDS ===== */}
      {
        selectedCompDKRecords.length > 0 && (
          <div className="grid grid-cols-1 gap-3">
            {tableRecords
              .filter((r) => selectedCompDKRecords.includes(r.id))
              .map((record) => {
                let parsedData;
                try { parsedData = typeof record.data === "string" ? JSON.parse(record.data) : record.data; } catch { parsedData = null; }
                const headers = Array.isArray(parsedData) && parsedData.length > 0 ? parsedData[0] : [];
                const rows = Array.isArray(parsedData) && parsedData.length > 1 ? parsedData.slice(1) : [];
                const recordId = record.id;
                const selectedRows = selectedDataRows[recordId] || [];
                const isCardExpanded = expandedCards[recordId] ?? false;

                const toggleRow = (rowIndex) => {
                  setSelectedDataRows((prev) => {
                    const current = (prev || {})[recordId] || [];
                    const isSelected = current?.includes(rowIndex);
                    if (!current) return prev || {};

                    if (rowIndex % 2 === 0 && ['SOL', 'TUV']?.includes(rows[rowIndex]?.[1])) {
                      return { ...prev, [recordId]: isSelected ? current.filter((i) => i !== rowIndex && i != rowIndex + 1) : [...current, rowIndex, rowIndex + 1] };
                    }
                    if (rowIndex % 4 === 0 && ['DAL']?.includes(rows[rowIndex]?.[1])) {
                      return { ...prev, [recordId]: isSelected ? current.filter((i) => i !== rowIndex && i != rowIndex + 1 && i != rowIndex + 2 && i != rowIndex + 3) : [...current, rowIndex, rowIndex + 1, rowIndex + 2, rowIndex + 3] };
                    }
                    if (rows[rowIndex]?.[1] === 'VON') {
                      const count = rows[rowIndex][5];
                      const countArray = Array.from({ length: count }, (_, i) => i + rowIndex);
                      return { ...prev, [recordId]: isSelected ? current.filter((i) => !countArray.includes(i)) : [...current, ...countArray] };
                    }
                    if (rows[rowIndex]?.[1] === 'DOL' || rows[rowIndex]?.[0] != null) {
                      return { ...(prev || {}), [recordId]: isSelected ? current.filter((i) => i !== rowIndex) : [...current, rowIndex] };
                    }
                    return { ...prev };
                  });
                };

                const toggleAll = (checked) => {
                  setSelectedDataRows((prev) => ({ ...prev, [recordId]: checked ? rows.map((_, i) => i) : [] }));
                };

                const toggleCard = () => {
                  setExpandedCards((prev) => ({ ...prev, [recordId]: !prev[recordId] }));
                };

                return (
                  <div key={recordId} className={cx(ui.card, "overflow-hidden")}>
                    {/* Đầu thẻ */}
                    <div className={cx("flex flex-wrap items-center gap-3 px-4 py-3", isCardExpanded && "border-b border-slate-200 dark:border-slate-700")}>
                      <button
                        type="button"
                        onClick={toggleCard}
                        aria-expanded={isCardExpanded}
                        className="flex min-w-[200px] flex-1 items-center gap-3 text-left"
                      >
                        <ChevronDownIcon className={cx("h-5 w-5 shrink-0 text-slate-500 transition-transform", isCardExpanded && "rotate-180")} aria-hidden="true" />
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className={cx("font-semibold", ui.text)}>{record.file_name || t("data_sync.data_record_label", { id: recordId })}</span>
                            {record.sheet_name && <Pill tone="blue">{record.sheet_name}</Pill>}
                          </span>
                          <span className={cx("mt-0.5 flex flex-wrap items-center gap-2 text-sm", ui.muted)}>
                            {t("data_sync.rows_count", { count: rows.length })}
                            {selectedRows.length > 0 && (
                              <Pill tone="green">{t("data_sync.selected_count", { count: selectedRows.length })}</Pill>
                            )}
                          </span>
                        </span>
                      </button>

                      <div className="flex items-center gap-2">
                        <Btn
                          size="sm"
                          variant="secondary"
                          onClick={(e) => { e.stopPropagation(); toggleAll(selectedRows.length < rows.length); }}
                        >
                          {selectedRows.length === rows.length && rows.length > 0 ? t("data_sync.deselect_all") : t("data_sync.select_all")}
                        </Btn>
                        <IconBtn
                          size="sm"
                          variant="ghost"
                          icon={XMarkIcon}
                          label={t("data_sync.hide_this_record")}
                          onClick={(e) => { e.stopPropagation(); toggleCompDKRecord(recordId); }}
                        />
                      </div>
                    </div>

                    {/* Card Content - Table */}
                    {isCardExpanded && (
                      <div className="p-4">
                        {headers.length === 0 ? (
                          <p className={cx("py-10 text-center text-sm", ui.muted)}>{t("data_sync.invalid_record_data")}</p>
                        ) : (
                          <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                            <div className="overflow-x-auto custom-scrollbar">
                              <div className="max-h-[400px] overflow-y-auto custom-scrollbar">
                                <table className={ui.table}>
                                  <thead className="sticky top-0 z-20">
                                    <tr>
                                      <th scope="col" className={cx(ui.th, "w-12 text-center")}>
                                        <div className="flex items-center justify-center">
                                          <input
                                            type="checkbox"
                                            checked={selectedRows.length === rows.length && rows.length > 0}
                                            onChange={(e) => toggleAll(e.target.checked)}
                                            aria-label={t("data_sync.select_all")}
                                            className="h-4 w-4"
                                          />
                                        </div>
                                      </th>
                                      <th scope="col" className={cx(ui.th, "w-12 text-center")}>#</th>
                                      {headers.map((h, i) => (
                                        <th key={i} scope="col" className={cx(ui.th, "whitespace-nowrap")}>
                                          {h}
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {
                                      (() => {
                                        const formatTableData = () => {
                                          const type = headers[0];
                                          const formatted = [];
                                          if (type === "DK" || type === "DOL" || (!['TUV', 'SOL', 'DAL', 'VON'].includes(type) && !['TUV', 'SOL', 'DAL', 'VON'].includes(rows[0]?.[1]))) return rows;
                                          const checkType = ['TUV', 'SOL', 'DAL', 'VON'].includes(type) ? type : rows[0]?.[1];
                                          if (checkType === "TUV" || checkType === "SOL") {
                                            for (let i = 0; i < rows.length; i += 2) formatted.push([rows[i], rows[i + 1]]);
                                          } else if (checkType === "DAL") {
                                            for (let i = 0; i < rows.length; i += 4) formatted.push([rows[i], rows[i + 1], rows[i + 2], rows[i + 3]]);
                                          } else if (checkType === "VON") {
                                            let offset = 0;
                                            while (offset < rows.length) {
                                              let count = 1;
                                              if (rows[offset][1] == "VON" && rows[offset][5] != null) count = Math.max(1, Number(rows[offset][5]));
                                              formatted.push(rows.slice(offset, offset + count));
                                              offset += count;
                                            }
                                          } else return rows;
                                          return formatted;
                                        };

                                        let cumulativeIdx = 0;
                                        return formatTableData().map((item, groupIdx) => {
                                          const isGrouped = Array.isArray(item) && item.length > 0 && Array.isArray(item[0]);
                                          const displayRow = isGrouped ? item[0] : item;
                                          const rowIdx = cumulativeIdx;
                                          cumulativeIdx += isGrouped ? item.length : 1;

                                          const isRowSelected = selectedRows.includes(rowIdx);
                                          let isHeader = false;
                                          if (!isGrouped) {
                                            if (rowIdx % 2 == 0 && ['SOL', 'TUV']?.includes(item[1])) isHeader = true;
                                            else if (rowIdx % 4 == 0 && ['DAL']?.includes(item[1])) isHeader = true;
                                            else if (['VON']?.includes(item[1]) && item[5] != null) isHeader = true;
                                            else if (item[0] != null) isHeader = true;
                                          } else isHeader = true;

                                          return (
                                            <tr key={groupIdx} onClick={() => toggleRow(rowIdx)} className={cx(ui.tr, "cursor-pointer", isRowSelected ? "bg-blue-50 dark:bg-blue-950/40" : "hover:bg-slate-50 dark:hover:bg-slate-700/40")}>
                                              <td className={cx(ui.td, "text-center")} onClick={(e) => e.stopPropagation()}>
                                                <div className="flex items-center justify-center">
                                                  <input
                                                    disabled={!isHeader}
                                                    type="checkbox"
                                                    checked={isRowSelected}
                                                    onChange={() => toggleRow(rowIdx)}
                                                    aria-label={`#${groupIdx + 1}`}
                                                    className="h-4 w-4 disabled:opacity-0"
                                                  />
                                                </div>
                                              </td>
                                              <td className={cx(ui.td, "text-center text-xs tabular-nums", ui.muted)}>{groupIdx + 1}</td>
                                              {headers.map((headerStr, cellIdx) => {
                                                if (!isGrouped) {
                                                  const cell = displayRow[cellIdx];
                                                  return (
                                                    <td key={cellIdx} className={ui.td}>
                                                      <div className="max-w-[200px] truncate" title={String(cell ?? "")}>{cell ?? <span className="text-slate-400">-</span>}</div>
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
                                                    <td key={cellIdx} className={cx(ui.td, "w-[200px] max-w-[250px] bg-slate-50 dark:bg-slate-900/30")}>
                                                      <div className="flex flex-col gap-1.5 py-1">
                                                        {item.map((r, subIdx) => (
                                                          <React.Fragment key={subIdx}>
                                                            <div className="flex items-center gap-2 group/item">
                                                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-200 text-xs font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">{subIdx + 1}</span>
                                                              <div className={cx("truncate font-semibold", ui.text)} title={String(r[cellIdx] ?? "")}>
                                                                {r[cellIdx] !== null && r[cellIdx] !== undefined ? String(r[cellIdx]) : <span className="text-slate-400">-</span>}
                                                              </div>
                                                            </div>
                                                            {subIdx < item.length - 1 && <div className="h-px w-full bg-slate-200 dark:bg-slate-700"></div>}
                                                          </React.Fragment>
                                                        ))}
                                                      </div>
                                                    </td>
                                                  );
                                                }

                                                let isStaticCol = cellIdx === 0 || cellIdx === 1 || cellIdx === 3 || cellIdx === 4;
                                                if (headers[0] == "VON") isStaticCol = cellIdx === 0 || cellIdx === 1 || cellIdx === 2 || cellIdx === 4 || cellIdx === 5;

                                                if (isStaticCol) {
                                                  return (
                                                    <td key={cellIdx} className={ui.td}>
                                                      <div className={cx("max-w-[180px] truncate font-semibold", ui.text)} title={String(val1 ?? "")}>{val1 ?? "-"}</div>
                                                    </td>
                                                  );
                                                }

                                                const allSame = item.every((r) => r && String(r[cellIdx] || "") === String(val1 || ""));
                                                if (allSame) {
                                                  return (
                                                    <td key={cellIdx} className={ui.td}>
                                                      <div className={cx("max-w-[180px] truncate", ui.muted)} title={String(val1 ?? "")}>{val1 ?? "-"}</div>
                                                    </td>
                                                  );
                                                }

                                                return (
                                                  <td key={cellIdx} className={ui.td}>
                                                    <div className="flex flex-col gap-1.5 py-1">
                                                      {item.map((r, subIdx) => (
                                                        <React.Fragment key={subIdx}>
                                                          <div className="max-w-[180px] truncate" title={String(r?.[cellIdx] ?? "")}>
                                                            {r?.[cellIdx] ?? <span className="text-slate-400">-</span>}
                                                          </div>
                                                          {subIdx < item.length - 1 && <div className="h-px w-full bg-slate-200 dark:bg-slate-700"></div>}
                                                        </React.Fragment>
                                                      ))}
                                                    </div>
                                                  </td>
                                                );
                                              })}
                                            </tr>
                                          );
                                        });
                                      })()
                                    }
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        )
      }
    </div>
  );
};

export default CompetitionDKMultiView;

