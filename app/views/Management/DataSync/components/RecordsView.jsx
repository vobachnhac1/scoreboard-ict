import React from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeftIcon, PaperAirplaneIcon, XMarkIcon, TableCellsIcon } from "@heroicons/react/24/outline";
import CompetitionDKMultiView from "./CompetitionDKMultiView";
import { Btn, IconBtn, Pill, Card, EmptyState, cx, ui } from "../../../../components/ui";
import { cleanObject } from "../utils/dataUtils";
import { getTableLabel } from "../constants";

/**
 * Render giá trị cell với logic đặc biệt cho từng bảng/cột
 */
export const renderCellValue = (record, col, tableName, selectedDataRows, setSelectedDataRows, t) => {
  const value = record[col];

  // Cột 'data' của competition_dk -> Render table preview
  if (tableName === "competition_dk" && col === "data") {
    if (!value) return <span className="text-slate-400">{t("data_sync.no_data")}</span>;

    let parsedData;
    try {
      parsedData = typeof value === "string" ? JSON.parse(value) : value;
    } catch (e) {
      return <span className="text-red-500">{t("data_sync.invalid_data")}</span>;
    }

    if (!Array.isArray(parsedData) || parsedData.length === 0) {
      return <span className="text-slate-400">{t("data_sync.empty_data")}</span>;
    }

    const headers = parsedData[0] || [];
    const rows = parsedData.slice(1);
    const recordId = record.id;
    const selectedRows = (selectedDataRows || {})[recordId] || [];

    const toggleDataRow = (rowIndex) => {
      setSelectedDataRows((prev) => {
        const current = (prev || {})[recordId] || [];
        const isSelected = current.includes(rowIndex);
        return {
          ...(prev || {}),
          [recordId]: isSelected ? current.filter((i) => i !== rowIndex) : [...current, rowIndex],
        };
      });
    };

    const toggleAllDataRows = (checked) => {
      setSelectedDataRows((prev) => ({
        ...(prev || {}),
        [recordId]: checked ? rows.map((_, idx) => idx) : [],
      }));
    };

    return (
      <div className="max-w-full">
        <div className="mb-2 flex items-center gap-2">
          <span className="text-xs font-semibold text-gray-600 dark:text-gray-400">{t("data_sync.data_rows_count", { count: rows.length })}</span>
          {selectedRows.length > 0 && (
            <span className="text-xs bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded">
              {t("data_sync.selected_count", { count: selectedRows.length })}
            </span>
          )}
          <button
            onClick={() => toggleAllDataRows(selectedRows.length === 0)}
            className="ml-auto text-xs px-2 py-0.5 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300 rounded"
          >
            {selectedRows.length === rows.length && rows.length > 0 ? t("data_sync.deselect_all") : t("data_sync.select_all")}
          </button>
        </div>
        <div className="overflow-x-auto border border-gray-200 dark:border-gray-600 rounded">
          <div className="max-h-[400px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-gray-50 dark:bg-gray-700 sticky top-0 z-10">
                <tr>
                  <th className="px-2 py-1 text-center w-8 border-r border-gray-200 dark:border-gray-600">
                    <input type="checkbox" checked={selectedRows.length === rows.length && rows.length > 0} onChange={(e) => toggleAllDataRows(e.target.checked)} className="w-3 h-3" />
                  </th>
                  {headers.map((header, idx) => (
                    <th key={idx} className="px-2 py-1 text-left font-semibold text-gray-700 dark:text-gray-300 border-r border-gray-200 dark:border-gray-600 whitespace-nowrap">{header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rowIdx) => (
                  <tr key={rowIdx} className={`border-t border-gray-100 dark:border-gray-700 cursor-pointer ${selectedRows.includes(rowIdx) ? "bg-blue-50 dark:bg-blue-900/20" : "hover:bg-gray-50 dark:hover:bg-gray-800"}`} onClick={() => toggleDataRow(rowIdx)}>
                    <td className="px-2 py-1 text-center border-r border-gray-100 dark:border-gray-700" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={selectedRows.includes(rowIdx)} onChange={() => toggleDataRow(rowIdx)} className="w-3 h-3" />
                    </td>
                    {row.map((cell, cellIdx) => (
                      <td key={cellIdx} className="px-2 py-1 text-gray-800 dark:text-gray-300 border-r border-gray-100 dark:border-gray-700">
                        <div className="max-w-[150px] truncate" title={String(cell)}>{cell || "-"}</div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // Cột JSON object khác
  let parsedJsonValue = value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed !== null && typeof parsed === 'object') {
        parsedJsonValue = parsed;
      }
    } catch (e) { }
  }

  if (parsedJsonValue !== null && parsedJsonValue !== undefined && typeof parsedJsonValue === "object") {
    if (Array.isArray(parsedJsonValue) && parsedJsonValue.length > 0 && Array.isArray(parsedJsonValue[0])) {
      const headers = Math.max(...parsedJsonValue.map(row => row.length));
      return (
        <div className="max-w-[300px] max-h-[150px] overflow-auto border border-gray-200 dark:border-gray-700 rounded text-xs bg-white dark:bg-gray-800">
          <table className="w-full text-left border-collapse">
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {parsedJsonValue.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-2 py-1 border-r border-gray-100 dark:border-gray-700 max-w-[100px] truncate" title={String(cell ?? "")}>
                      {String(cell ?? "")}
                    </td>
                  ))}
                  {/* Fill empty cells if row is shorter than max width */}
                  {Array.from({ length: headers - row.length }).map((_, i) => (
                    <td key={`empty-${i}`} className="px-2 py-1 border-r border-gray-100 dark:border-gray-700"></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    return <div className="max-w-xs truncate font-mono text-xs text-gray-600 dark:text-gray-400">{JSON.stringify(cleanObject(parsedJsonValue))}</div>;
  }

  // Giá trị bình thường
  if (value !== null && value !== undefined) {
    return <div className="max-w-xs truncate" title={String(value)}>{String(value)}</div>;
  }

  return <span className="text-gray-400">-</span>;
};

const RecordsView = ({
  availableTables = [],
  selectedTableForRecords,
  tableRecords,
  loadingRecords,
  selectedRecords,
  tableColumns,
  columnConfig,
  selectedDataRows,
  showCompDKMultiView,
  selectedCompDKRecords,
  isManualConnected,
  syncing,
  isRecordSelectorExpanded,
  expandedCards,
  handleBackToTableView,
  setColumnConfig,
  setTableColumns,
  handleSelectAllRecords,
  handleDeselectAllRecords,
  handleDeleteSelectedRecords,
  handleSyncSelectedDataRows,
  setSelectedDataRows,
  toggleCompDKMultiView,
  handleRecordToggle,
  setSelectedCompDKRecords,
  toggleCompDKRecord,
  setIsRecordSelectorExpanded,
  setExpandedCards,
  handleShowRecordDetail,
  handleDeleteRecord,
  handleSendToManualServer
}) => {
  const { t } = useTranslation();
  const totalSelectedRows = Object.values(selectedDataRows || {}).reduce((sum, arr) => sum + (arr?.length || 0), 0);
  const selectedForTable = selectedRecords[selectedTableForRecords] || [];
  const tableLabel = getTableLabel(t, selectedTableForRecords, availableTables.find((tb) => tb.name === selectedTableForRecords)?.label);
  const allChecked = selectedForTable.length === tableRecords.length && tableRecords.length > 0;

  return (
    <div className="space-y-3">
      {/* ===== Đầu mục ===== */}
      <Card className="flex flex-wrap items-center gap-3">
        <Btn size="sm" variant="secondary" icon={ArrowLeftIcon} onClick={handleBackToTableView}>
          {t("data_sync.back_to_list")}
        </Btn>
        <div className="min-w-[200px] flex-1">
          <div className={cx("text-sm", ui.muted)}>{t("data_sync.system_data")}</div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className={cx("text-base font-semibold", ui.text)}>{tableLabel}</h2>
            {tableLabel !== selectedTableForRecords && (
              <span className={cx("font-mono text-xs", ui.muted)}>{selectedTableForRecords}</span>
            )}
            <Pill tone="slate">{t("common.total")}: {tableRecords.length}</Pill>
            {selectedForTable.length > 0 && (
              <Pill tone="blue">{t("common.selected")}: {selectedForTable.length}</Pill>
            )}
          </div>
        </div>
      </Card>

      {loadingRecords ? (
        <Card padded={false}>
          <EmptyState icon={TableCellsIcon} title={t("data_sync.extracting_data")} />
        </Card>
      ) : (
        <div className="space-y-3">
          {/* ===== Thanh thao tác ===== */}
          <div className="flex flex-wrap items-center gap-2">
            <Btn size="sm" variant="secondary" onClick={() => handleSelectAllRecords(selectedTableForRecords)}>
              {t("data_sync.select_all")}
            </Btn>
            <Btn size="sm" variant="ghost" onClick={() => handleDeselectAllRecords(selectedTableForRecords)}>
              {t("data_sync.deselect_all")}
            </Btn>
            <span className="mx-1 h-6 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
            <Btn
              size="sm"
              variant="danger-outline"
              disabled={selectedForTable.length === 0}
              onClick={handleDeleteSelectedRecords}
            >
              {t("data_sync.delete_selected_count", { count: selectedForTable.length })}
            </Btn>
            <Btn
              size="sm"
              variant="primary"
              icon={PaperAirplaneIcon}
              disabled={selectedForTable.length === 0}
              onClick={handleSendToManualServer}
            >
              {t("data_sync.send_to_target")}
            </Btn>

            {selectedTableForRecords === "competition_dk" && (
              <div className="ml-auto flex items-center gap-2">
                <Btn
                  size="sm"
                  variant="success"
                  loading={syncing}
                  disabled={!isManualConnected || totalSelectedRows === 0 || syncing}
                  onClick={handleSyncSelectedDataRows}
                >
                  {syncing ? t("data_sync.sending") : t("data_sync.ready_to_sync")}
                  {!syncing && totalSelectedRows > 0 && (
                    <span className="rounded-full bg-white/25 px-1.5 text-xs tabular-nums">{totalSelectedRows}</span>
                  )}
                </Btn>
                {totalSelectedRows > 0 && (
                  <IconBtn
                    size="sm"
                    variant="ghost"
                    icon={XMarkIcon}
                    label={t("data_sync.deselect_all_rows")}
                    onClick={() => setSelectedDataRows({})}
                  />
                )}
              </div>
            )}
          </div>

          {/* ===== Bảng bản ghi ===== */}
          <div className={ui.tableWrap}>
            <div className="max-h-[500px] overflow-y-auto">
              <table className={ui.table}>
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th scope="col" className={cx(ui.th, "w-12")}>
                      <input
                        type="checkbox"
                        aria-label={t("data_sync.select_all")}
                        checked={allChecked}
                        onChange={(e) => {
                          if (e.target.checked) handleSelectAllRecords(selectedTableForRecords);
                          else handleDeselectAllRecords(selectedTableForRecords);
                        }}
                        className="h-4 w-4"
                      />
                    </th>
                    {tableColumns.map((col) => (
                      <th key={col} scope="col" className={cx(ui.th, "whitespace-nowrap")}>
                        {columnConfig[col]?.displayName || col}
                      </th>
                    ))}
                    <th scope="col" className={cx(ui.th, "sticky right-0 w-40 text-center")}>{t("data_sync.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {tableRecords.map((record) => (
                    <tr key={record.id} className={cx(ui.tr, "hover:bg-slate-50 dark:hover:bg-slate-700/40")}>
                      <td className={cx(ui.td, "align-top")}>
                        <input
                          type="checkbox"
                          aria-label={`ID ${record.id}`}
                          checked={selectedForTable.includes(record.id) || false}
                          onChange={() => handleRecordToggle(selectedTableForRecords, record.id)}
                          className="h-4 w-4"
                        />
                      </td>
                      {tableColumns.map((col) => (
                        <td key={col} className={cx(ui.td, "align-top")}>
                          {showCompDKMultiView && selectedTableForRecords === "competition_dk" && col === "data" ? (() => {
                            let rowCount = 0;
                            try { const d = typeof record[col] === "string" ? JSON.parse(record[col]) : record[col]; if (Array.isArray(d)) rowCount = Math.max(0, d.length - 1); } catch { }
                            const isInMultiView = selectedCompDKRecords.includes(record.id);
                            return (
                              <Btn
                                size="xs"
                                variant={isInMultiView ? "primary" : "secondary"}
                                aria-pressed={isInMultiView}
                                className="w-40 justify-between"
                                onClick={() => { if (!isInMultiView) setSelectedCompDKRecords((prev) => [...prev, record.id]); else toggleCompDKRecord(record.id); }}
                              >
                                {isInMultiView ? t("data_sync.viewing") : t("data_sync.view")}
                                <span className={cx("rounded px-1.5 text-xs font-medium", isInMultiView ? "bg-white/25" : "bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300")}>
                                  {t("data_sync.rows_count", { count: rowCount })}
                                </span>
                              </Btn>
                            );
                          })() : renderCellValue(record, col, selectedTableForRecords, selectedDataRows, setSelectedDataRows, t)}
                        </td>
                      ))}
                      <td className={cx(ui.td, "sticky right-0 bg-white text-center dark:bg-slate-800")}>
                        <div className="flex justify-center gap-1">
                          <Btn size="xs" variant="secondary" onClick={() => handleShowRecordDetail(record)}>{t("data_sync.detail")}</Btn>
                          <Btn size="xs" variant="danger-outline" onClick={() => handleDeleteRecord(selectedTableForRecords, record.id)}>{t("data_sync.delete")}</Btn>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Xem nhiều bản ghi danh sách tổng */}
          {selectedTableForRecords === "competition_dk" && showCompDKMultiView && !loadingRecords && (
            <CompetitionDKMultiView
              tableRecords={tableRecords}
              selectedDataRows={selectedDataRows}
              setSelectedDataRows={setSelectedDataRows}
              selectedCompDKRecords={selectedCompDKRecords}
              setSelectedCompDKRecords={setSelectedCompDKRecords}
              isRecordSelectorExpanded={isRecordSelectorExpanded}
              setIsRecordSelectorExpanded={setIsRecordSelectorExpanded}
              expandedCards={expandedCards}
              setExpandedCards={setExpandedCards}
              isManualConnected={isManualConnected}
              syncing={syncing}
              handleSyncSelectedDataRows={handleSyncSelectedDataRows}
              toggleCompDKRecord={toggleCompDKRecord}
              toggleCompDKMultiView={toggleCompDKMultiView}
            />
          )}
        </div>
      )}
    </div>
  );
};

export default RecordsView;
