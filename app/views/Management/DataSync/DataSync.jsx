import React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  PaperAirplaneIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import { useDataSync } from "./hooks/useDataSync";
import NetworkConnection from "./components/NetworkConnection";
import RecordsView from "./components/RecordsView";
import StagingSection from "./components/StagingSection";
import DatabaseCleanupModal from "./components/DatabaseCleanupModal";
import RecordDetailModal from "./components/RecordDetailModal";
import CloudBackupSection from "./components/CloudBackupSection";
import { useCloudBackup } from "./hooks/useCloudBackup";
import { cloudApi, fmtBytes, fmtDateTime } from "../../../common/cloudApi";
import RestoreFileDialog from "./components/RestoreFileDialog";
import RestoreProgress from "./components/RestoreProgress";
import ProcessingControlModal from "./components/ProcessingControlModal";
import StagingDetailModal from "./components/StagingDetailModal";
import PanelModal from "./components/PanelModal";
import ConfirmModal from "../../../components/ConfirmModal";
import { WebUploadDialog, LinkWebDialog } from "../CourtGroup/CourtResults";
import { getTableLabel } from "./constants";
import { Btn, Card, EmptyState, PageHeader, Pill, ProgressBar, Tabs, cx, ui } from "../../../components/ui";

const API_BASE = "http://localhost:6789/api/sync";

/** Thẻ trạng thái nhỏ ở đầu trang */
const StatusCard = ({ id, title, status, detail, actions }) => (
  <section aria-labelledby={id} className={cx(ui.card, "flex flex-col px-5 pb-4 pt-5")}>
    <h2 id={id} className={cx("text-lg font-semibold", ui.text)}>
      {title}
    </h2>
    <div className={cx("mt-1.5 text-sm", ui.text)}>{status}</div>
    {detail && <div className={cx("mt-1.5 text-sm", ui.muted)}>{detail}</div>}
    <div className="mt-2.5 flex flex-wrap gap-2">{actions}</div>
  </section>
);

const Dot = ({ tone }) => (
  <span
    aria-hidden="true"
    className={cx(
      "mr-1.5 inline-block h-2 w-2 rounded-full align-middle",
      tone === "green" ? "bg-status-success" : tone === "red" ? "bg-status-danger" : tone === "amber" ? "bg-status-warning" : "bg-ws-muted"
    )}
  />
);

const DataSync = () => {
  const { t } = useTranslation();
  const {
    iplocalRef,
    availableTables, selectedTables, metadata, syncing, syncProgress,
    incomingRequest, isRefreshing, loading,
    viewMode, selectedTableForRecords, tableRecords, selectedRecords,
    loadingRecords, tableColumns, setTableColumns, columnConfig, setColumnConfig,
    showRecordDetail, detailRecord,
    selectedDataRows, setSelectedDataRows,
    selectedCompDKRecords, setSelectedCompDKRecords,
    showCompDKMultiView, isRecordSelectorExpanded, setIsRecordSelectorExpanded,
    expandedCards, setExpandedCards,
    localIP, manualServerIP, setManualServerIP,
    isManualConnected, manualServerInfo,
    isScanning, scannedServers, scanDone,
    stagingSessions, activeSession, stagingData, localRecords,
    stagingTableFilter, setStagingTableFilter,
    stagingView, loadingStaging, applyingStaging,
    stagingMappings, setStagingMappings,
    stagingDetailRecord, setStagingDetailRecord,
    editingMappingRecord, setEditingMappingRecord,
    allDatabaseTables, selectedTablesToDelete,
    showCleanupModal, setShowCleanupModal, loadingCleanup,
    handleRefreshAll, handleTableToggle, handleRecordToggle,
    handleSelectAllRecords, handleDeselectAllRecords,
    handleBackToTableView, handleShowRecordDetail, handleCloseRecordDetail,
    handleDeleteRecord, handleDeleteSelectedRecords,
    toggleCompDKMultiView, toggleCompDKRecord,
    handleManualConnect, handleManualDisconnect, handleScanNetwork, handleConnectScanned,
    handleSendToManualServer, handleSyncSelectedDataRows, handleQuickSyncAll,
    handleAcceptRequest, handleRejectRequest,
    loadTableRecords, loadStagingSessions,
    handleOpenSession, handleCloseReview, handleDeleteSession, handleApplyStaging,
    handleUpdateMapping,
    handleOpenCleanupModal, handleTableDeleteToggle, handleDeleteTables,
    connectError, setConnectError, scanError,
    modalProps, showAlert, showConfirm, showDanger, showError, showSuccess
  } = useDataSync();

  const navigate = useNavigate();
  // Sao lưu đám mây (qua máy chủ DigiSports) là mặc định. SFTP/Google Drive dùng chung tài khoản đã ẩn khỏi giao diện.
  const [activeTab, setActiveTab] = React.useState("cloud"); // cloud | local | receive
  const [webDialog, setWebDialog] = React.useState(null); // Figma N10 · N13
  const [showConnectDialog, setShowConnectDialog] = React.useState(false);
  const [isExporting, setIsExporting] = React.useState(false);
  // Figma S2a/S2b: khôi phục từ tệp – hộp xác nhận và màn tiến độ
  const [restoreFile, setRestoreFile] = React.useState(null); // { file, loading, info, error, matchLive }
  const [restoring, setRestoring] = React.useState(null); // { stage: safety|apply|restart }
  const restoreInputRef = React.useRef(null);
  const cloud = useCloudBackup();
  const cloudEnabled = cloud.status?.backupEnabled !== false;

  // Máy chủ chưa bật sao lưu đám mây → ẩn tab đám mây
  React.useEffect(() => {
    if (!cloudEnabled && activeTab === "cloud") setActiveTab("local");
  }, [cloudEnabled, activeTab]);

  const handleCloudBackupNow = async () => {
    try {
      await cloud.backupNow();
      showSuccess(t("ui.cloud.backup_done", { defaultValue: "Đã sao lưu dữ liệu lên đám mây." }));
    } catch (err) {
      showError(t("ui.cloud.backup_failed", { defaultValue: "Sao lưu thất bại" }) + ": " + err.message);
    }
  };

  // ----- Sao lưu trên máy -----
  const handleLocalBackup = () => {
    const link = document.createElement("a");
    link.href = `${API_BASE}/backup`;
    link.download = "";
    link.click();
  };

  // Figma S2a: chọn tệp → máy chủ nội bộ đọc thử (chưa ghi gì) → hộp xác nhận có thông tin tệp
  const handleLocalRestore = async (e) => {
    const input = e.target;
    const file = input.files[0];
    input.value = null;
    if (!file) return;
    setRestoreFile({ file, loading: true, info: null, error: null, matchLive: false });
    const fd = new FormData();
    fd.append("db_file", file);
    const [inspect, ov] = await Promise.all([
      fetch(`${API_BASE}/restore/inspect`, { method: "POST", body: fd })
        .then((r) => r.json())
        .catch((err) => ({ success: false, message: err.message })),
      fetch("http://localhost:6789/api/overview")
        .then((r) => r.json())
        .catch(() => null),
    ]);
    setRestoreFile((cur) =>
      cur && cur.file === file
        ? {
            ...cur,
            loading: false,
            info: inspect?.success ? inspect.data : null,
            error: inspect?.success ? null : inspect?.message || t("ui.restore.invalid", "Tệp không hợp lệ"),
            matchLive: !!ov?.data?.resume,
          }
        : cur
    );
  };

  // Figma S2b: màn chờ 3 bước – bước lấy từ /api/cloud/status (backupStage) trong lúc máy chủ chạy
  const confirmLocalRestore = async (backupFirst) => {
    const file = restoreFile?.file;
    if (!file) return;
    setRestoreFile(null);
    setRestoring({ stage: "safety", done: false });
    if (backupFirst) handleLocalBackup();
    const poll = setInterval(async () => {
      const st = await cloudApi.status().catch(() => null);
      if (st?.backupStage) setRestoring((r) => (r && !r.done ? { ...r, stage: st.backupStage } : r));
    }, 400);
    const formData = new FormData();
    formData.append("db_file", file);
    try {
      const res = await fetch(`${API_BASE}/restore`, { method: "POST", body: formData });
      const data = await res.json();
      clearInterval(poll);
      if (data.success) {
        // Máy chủ tự khởi động lại phần mềm sau ~2 giây
        setRestoring({ stage: "restart", done: false });
      } else {
        setRestoring(null);
        showError(t("common.error", "Lỗi") + ": " + data.message);
      }
    } catch (err) {
      clearInterval(poll);
      setRestoring(null);
      showError(t("common.error", "Lỗi") + ": " + err.message);
    }
  };

  // ----- Xuất file dữ liệu các bảng đã chọn (JSON) -----
  const handleExportFile = async () => {
    if (selectedTables.length === 0) {
      showAlert(t("data_sync.select_at_least_one_table"), { title: t("data_sync.no_table_selected") });
      return;
    }
    setIsExporting(true);
    try {
      const res = await fetch(`${API_BASE}/export?tables=${selectedTables.join(",")}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.message || "Export failed");
      const blob = new Blob([JSON.stringify(json.data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `DigiSports_Data_${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      showError(t("common.error", "Lỗi") + ": " + err.message);
    } finally {
      setIsExporting(false);
    }
  };

  // Đóng hộp thoại kết nối khi đã nối thành công
  React.useEffect(() => {
    if (isManualConnected) setShowConnectDialog(false);
  }, [isManualConnected]);

  // ----- Dữ liệu suy ra -----
  const sortedTables = React.useMemo(
    () => [...availableTables].sort((a, b) => b.priority - a.priority),
    [availableTables]
  );
  const allSelected = sortedTables.length > 0 && sortedTables.every((tb) => selectedTables.includes(tb.name));
  const toggleAllTables = () => {
    if (allSelected) sortedTables.forEach((tb) => handleTableToggle(tb.name));
    else sortedTables.filter((tb) => !selectedTables.includes(tb.name)).forEach((tb) => handleTableToggle(tb.name));
  };

  const waitingSessions = stagingSessions.filter((s) => s.pending_count == null || s.pending_count > 0);
  const targetName = manualServerInfo?.ip || "";
  const cloudQuota = cloud.quota || cloud.status?.quota;
  const cloudLastAt = cloud.latest?.createdAt || cloud.status?.lastBackupAt;

  const openReceive = () => {
    setActiveTab("receive");
    if (stagingView !== "review" && waitingSessions.length === 1) handleOpenSession(waitingSessions[0]);
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        className="!mb-0"
        eyebrow={t("ui.nav.group_after", { defaultValue: "Sau giải" })}
        title={t("ui.sync.title", { defaultValue: "Đồng bộ & sao lưu" })}
        actions={
          <>
            {/* Figma N2 / N3: ghép máy theo nhóm sân thay cho gửi tay */}
            <Btn variant="ghost" onClick={() => navigate("/management/court-group")}>
              {t("ui.group.title_short", { defaultValue: "Nhóm sân" })}
            </Btn>
            <Btn variant="ghost" onClick={() => setWebDialog("web")}>{t("ui.web.title", { defaultValue: "Đưa kết quả lên web" })}</Btn>
            <Btn onClick={handleRefreshAll} loading={isRefreshing || isScanning}>
              {(isRefreshing || isScanning) ? t("data_sync.scanning") : t("ui.sync.refresh", { defaultValue: "Làm mới" })}
            </Btn>
          </>
        }
      />

      {webDialog === "web" ? <WebUploadDialog onClose={() => setWebDialog(null)} onLink={() => setWebDialog("link")} /> : null}
      {webDialog === "link" ? <LinkWebDialog onClose={() => setWebDialog(null)} onLinked={() => setWebDialog("web")} /> : null}

      {/* Phiên dữ liệu nhận đang chờ */}
      {waitingSessions.length > 0 && !(activeTab === "receive") && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <span className="min-w-[240px] flex-1 font-semibold">
            {t("ui.sync.pending_banner", {
              count: waitingSessions.length,
              defaultValue: "Có {{count}} phiên dữ liệu nhận đang chờ áp dụng",
            })}
          </span>
          <Btn size="sm" variant="warning" onClick={openReceive}>
            {t("ui.sync.review_apply", { defaultValue: "Xem & áp dụng" })}
          </Btn>
        </div>
      )}

      {/* 3 thẻ trạng thái */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-3">
        <StatusCard
          id="sync-card-lan"
          title={t("ui.sync.lan_title", { defaultValue: "Mạng nội bộ" })}
          status={
            isManualConnected && manualServerInfo ? (
              <><Dot tone="green" />{t("ui.sync.lan_connected", { name: targetName, defaultValue: "Đã nối với {{name}}" })}</>
            ) : (
              <><Dot tone="slate" />{t("data_sync.not_connected")}</>
            )
          }
          detail={
            <>
              {t("ui.sync.this_machine", { ip: localIP || "N/A", defaultValue: "Máy này: {{ip}}" })}
              {!isManualConnected && scanDone && (
                <> · {t("ui.sync.found_n", { count: scannedServers.length, defaultValue: "tìm thấy {{count}} máy trong mạng" })}</>
              )}
            </>
          }
          actions={
            isManualConnected ? (
              <>
                <Btn size="sm" onClick={handleQuickSyncAll} loading={syncing}>
                  {syncing ? t("data_sync.processing") : t("ui.sync.quick_sync_all", { defaultValue: "Gửi toàn bộ dữ liệu" })}
                </Btn>
                <Btn size="sm" variant="ghost" onClick={handleManualDisconnect}>
                  {t("ui.sync.disconnect_short", { defaultValue: "Ngắt" })}
                </Btn>
              </>
            ) : (
              <>
                <Btn
                  size="sm"
                  loading={isScanning}
                  onClick={() => {
                    setShowConnectDialog(true);
                    handleScanNetwork();
                  }}
                >
                  {isScanning ? t("data_sync.scanning") : t("data_sync.scan_network")}
                </Btn>
                <Btn size="sm" variant="ghost" onClick={() => setShowConnectDialog(true)}>
                  {t("ui.sync.connect_ellipsis", { defaultValue: "Kết nối…" })}
                </Btn>
              </>
            )
          }
        />

        <StatusCard
          id="sync-card-local"
          title={t("ui.sync.local_title", { defaultValue: "Sao lưu trên máy" })}
          status={<><Dot tone="slate" />{t("ui.sync.local_status_file", { defaultValue: "Tệp .sqlite" })}</>}
          detail={t("ui.sync.local_detail", { defaultValue: "Tải bản sao về máy hoặc khôi phục từ tệp có sẵn" })}
          actions={
            <>
              <Btn size="sm" onClick={handleLocalBackup}>
                {t("ui.sync.backup_now", { defaultValue: "Sao lưu ngay" })}
              </Btn>
              <Btn size="sm" variant="ghost" onClick={() => restoreInputRef.current?.click()}>
                {t("ui.sync.restore_from_file", { defaultValue: "Khôi phục từ tệp" })}
              </Btn>
              <input
                ref={restoreInputRef}
                type="file"
                accept=".sqlite"
                className="hidden"
                aria-label={t("ui.sync.restore_file", { defaultValue: "Khôi phục từ file…" })}
                onChange={handleLocalRestore}
              />
            </>
          }
        />

        {cloudEnabled && (
          <StatusCard
            id="sync-card-cloud"
            title={t("ui.cloud.title", { defaultValue: "Sao lưu đám mây" })}
            status={
              !cloud.status ? (
                <><Dot tone="slate" />{t("ui.cloud.checking", { defaultValue: "Đang kiểm tra…" })}</>
              ) : cloud.status.connected ? (
                <><Dot tone="green" />{cloud.status.customer?.name || t("ui.cloud.connected", { defaultValue: "Đã kết nối" })}</>
              ) : (
                <><Dot tone="red" />{t("ui.cloud.not_connected_short", { defaultValue: "Chưa kết nối máy chủ" })}</>
              )
            }
            detail={
              cloudQuota
                ? t("ui.cloud.card_detail", {
                    used: fmtBytes(cloudQuota.usedBytes),
                    quota: fmtBytes(cloudQuota.quotaBytes),
                    date: fmtDateTime(cloudLastAt),
                    defaultValue: "{{used}} / {{quota}} · lần cuối {{date}}",
                  })
                : null
            }
            actions={
              <>
                <Btn
                  size="sm"
                  onClick={handleCloudBackupNow}
                  loading={cloud.busy === "backup"}
                  disabled={!cloud.status?.connected || !!cloud.busy}
                >
                  {t("ui.cloud.backup_now", { defaultValue: "Sao lưu ngay" })}
                </Btn>
                <Btn size="sm" variant="ghost" onClick={() => setActiveTab("cloud")}>
                  {t("ui.cloud.view_backups", { defaultValue: "Xem bản sao lưu" })}
                </Btn>
              </>
            }
          />
        )}
      </div>

      <Tabs
        value={activeTab}
        onChange={setActiveTab}
        items={[
          ...(cloudEnabled
            ? [{ key: "cloud", label: t("ui.cloud.title", { defaultValue: "Sao lưu đám mây" }), count: cloud.backups.length || null }]
            : []),
          { key: "local", label: t("ui.sync.tab_local", { defaultValue: "Dữ liệu trên máy này" }) },
          { key: "receive", label: t("ui.sync.tab_receive", { defaultValue: "Dữ liệu nhận" }), count: stagingSessions.length },
        ]}
      />

      {/* ===== DỮ LIỆU TRÊN MÁY NÀY ===== */}
      {activeTab === "local" && viewMode === "table" && (
        <section aria-labelledby="sync-local-title" className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="sync-local-title" className={cx("min-w-[200px] flex-1 text-[15px] font-semibold", ui.text)}>
              {t("ui.sync.tab_local", { defaultValue: "Dữ liệu trên máy này" })}
              {selectedTables.length > 0 && (
                <span className={cx("font-normal", ui.muted)}>
                  {" · "}
                  {t("ui.sync.selected_tables", { count: selectedTables.length, defaultValue: "đã chọn {{count}} bảng" })}
                </span>
              )}
            </h2>
            {isManualConnected && (
              <Btn
                variant="primary"
                icon={PaperAirplaneIcon}
                onClick={handleSendToManualServer}
                loading={syncing}
                disabled={selectedTables.length === 0}
              >
                {syncing
                  ? t("data_sync.processing")
                  : t("ui.sync.send_to", { name: targetName, defaultValue: "Gửi sang {{name}}" })}
              </Btn>
            )}
            <Btn icon={ArrowDownTrayIcon} onClick={handleExportFile} loading={isExporting} disabled={selectedTables.length === 0}>
              {t("ui.sync.export_file", { defaultValue: "Xuất file" })}
            </Btn>
            <Btn variant="danger-outline" icon={TrashIcon} onClick={handleOpenCleanupModal}>
              {t("ui.sync.cleanup", { defaultValue: "Dọn dẹp…" })}
            </Btn>
          </div>

          {sortedTables.length === 0 ? (
            <Card padded={false}>
              <EmptyState
                title={loading ? t("data_sync.extracting_data") : t("data_sync.no_data")}
              />
            </Card>
          ) : (
            <div className={ui.tableWrap}>
              <table className={cx(ui.table, "min-w-[640px]")}>
                <thead>
                  <tr>
                    <th scope="col" className={cx(ui.th, "w-10")}>
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleAllTables}
                        aria-label={t("data_sync.select_all")}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-900"
                      />
                    </th>
                    <th scope="col" className={ui.th}>{t("ui.sync.col_data", { defaultValue: "Dữ liệu" })}</th>
                    <th scope="col" className={ui.th}>{t("ui.sync.col_records", { defaultValue: "Số bản ghi" })}</th>
                    <th scope="col" className={cx(ui.th, "text-right")}>{t("data_sync.detail")}</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedTables.map((table) => {
                    const id = `sync-table-${table.name}`;
                    const label = getTableLabel(t, table.name, table.label);
                    const checked = selectedTables.includes(table.name);
                    const pickedRecords = selectedRecords[table.name]?.length || 0;
                    return (
                      <tr key={table.name} className={cx(ui.tr, checked && "bg-blue-50/60 dark:bg-blue-950/20")}>
                        <td className={ui.td}>
                          <input
                            id={id}
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleTableToggle(table.name)}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-900"
                          />
                        </td>
                        <td className={ui.td}>
                          <label htmlFor={id} className="block cursor-pointer">
                            <span className={cx("font-semibold", ui.text)}>{label}</span>
                            {label !== table.name && (
                              <span className={cx("block font-mono text-xs", ui.muted)}>{table.name}</span>
                            )}
                          </label>
                        </td>
                        <td className={cx(ui.td, "tabular-nums")}>
                          {metadata[table.name] ? metadata[table.name].count : "—"}
                          {pickedRecords > 0 && (
                            <Pill tone="blue" className="ml-2">
                              {t("data_sync.items_selected", { count: pickedRecords })}
                            </Pill>
                          )}
                        </td>
                        <td className={cx(ui.td, "text-right")}>
                          <Btn size="sm" variant="ghost" onClick={() => loadTableRecords(table.name)} disabled={syncing}>
                            {t("ui.sync.view_records", { defaultValue: "Xem bản ghi" })}
                          </Btn>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {activeTab === "local" && viewMode !== "table" && (
        <RecordsView
          availableTables={availableTables}
          selectedTableForRecords={selectedTableForRecords}
          tableRecords={tableRecords}
          loadingRecords={loadingRecords}
          selectedRecords={selectedRecords}
          tableColumns={tableColumns}
          columnConfig={columnConfig}
          setTableColumns={setTableColumns}
          setColumnConfig={setColumnConfig}
          selectedDataRows={selectedDataRows}
          setSelectedDataRows={setSelectedDataRows}
          selectedCompDKRecords={selectedCompDKRecords}
          setSelectedCompDKRecords={setSelectedCompDKRecords}
          showCompDKMultiView={showCompDKMultiView}
          expandedCards={expandedCards}
          setExpandedCards={setExpandedCards}
          isManualConnected={isManualConnected}
          syncing={syncing}
          isRecordSelectorExpanded={isRecordSelectorExpanded}
          setIsRecordSelectorExpanded={setIsRecordSelectorExpanded}
          handleRecordToggle={handleRecordToggle}
          handleSelectAllRecords={handleSelectAllRecords}
          handleDeselectAllRecords={handleDeselectAllRecords}
          handleDeleteSelectedRecords={handleDeleteSelectedRecords}
          handleSyncSelectedDataRows={handleSyncSelectedDataRows}
          handleShowRecordDetail={handleShowRecordDetail}
          handleDeleteRecord={handleDeleteRecord}
          handleBackToTableView={handleBackToTableView}
          toggleCompDKMultiView={toggleCompDKMultiView}
          toggleCompDKRecord={toggleCompDKRecord}
          handleSendToManualServer={handleSendToManualServer}
        />
      )}

      {/* ===== DỮ LIỆU NHẬN ===== */}
      {activeTab === "receive" && (
        <StagingSection
          stagingSessions={stagingSessions}
          stagingView={stagingView}
          activeSession={activeSession}
          stagingData={stagingData}
          stagingMappings={stagingMappings}
          setStagingMappings={setStagingMappings}
          stagingTableFilter={stagingTableFilter}
          setStagingTableFilter={setStagingTableFilter}
          localRecords={localRecords}
          loadingStaging={loadingStaging}
          applyingStaging={applyingStaging}
          localIP={localIP}
          stagingDetailRecord={stagingDetailRecord}
          setStagingDetailRecord={setStagingDetailRecord}
          loadStagingSessions={loadStagingSessions}
          handleOpenSession={handleOpenSession}
          handleCloseReview={handleCloseReview}
          handleDeleteSession={handleDeleteSession}
          handleApplyStaging={handleApplyStaging}
          handleUpdateMapping={handleUpdateMapping}
          setEditingMappingRecord={setEditingMappingRecord}
        />
      )}

      {/* ===== SAO LƯU ĐÁM MÂY ===== */}
      {activeTab === "cloud" && cloudEnabled && (
        <CloudBackupSection
          t={t}
          cloud={cloud}
          showConfirm={showConfirm}
          showDanger={showDanger}
          showAlert={showAlert}
          showSuccess={showSuccess}
          showError={showError}
          onOpenLicense={() => navigate("/license-activation")}
        />
      )}

      {/* ===== TIẾN ĐỘ ĐỒNG BỘ ===== */}
      {syncing && Object.keys(syncProgress).length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className={cx(ui.card, "fixed bottom-6 right-6 z-[70] w-80 p-4 shadow-lg")}
        >
          <div className="mb-3 flex items-center gap-2">
            <ArrowPathIcon className="h-4 w-4 animate-spin text-blue-600" aria-hidden="true" />
            <h2 className={cx("text-sm font-semibold", ui.text)}>
              {t("ui.sync.progress_title", { defaultValue: "Đang truyền dữ liệu" })}
            </h2>
          </div>
          <div className="flex max-h-[300px] flex-col gap-3 overflow-y-auto pr-1">
            {Object.entries(syncProgress).map(([table, progress]) => {
              const label = getTableLabel(t, table, availableTables.find((tb) => tb.name === table)?.label);
              return (
                <div key={table} className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className={cx("truncate font-semibold", ui.text)}>{label}</span>
                    <span className={cx("shrink-0 tabular-nums", ui.muted)}>
                      {progress.current}/{progress.total} · {progress.percentage}%
                    </span>
                  </div>
                  <ProgressBar value={progress.percentage} label={label} />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ===== KẾT NỐI TỚI MÁY KHÁC ===== */}
      <PanelModal
        open={showConnectDialog && !isManualConnected}
        onClose={() => setShowConnectDialog(false)}
        size="lg"
        title={t("ui.sync.connect_title", { defaultValue: "Kết nối tới máy khác" })}
        description={t("ui.sync.connect_desc", { defaultValue: "Hai máy cần cùng mạng LAN và đang mở phần mềm" })}
        closeLabel={t("common.close")}
      >
        <NetworkConnection
          localIP={localIP}
          iplocalRef={iplocalRef}
          manualServerIP={manualServerIP}
          setManualServerIP={setManualServerIP}
          isScanning={isScanning}
          scannedServers={scannedServers}
          scanDone={scanDone}
          loading={loading}
          handleManualConnect={handleManualConnect}
          handleScanNetwork={handleScanNetwork}
          handleConnectScanned={handleConnectScanned}
          showAlert={showAlert}
          connectError={connectError}
          setConnectError={setConnectError}
          scanError={scanError}
        />
      </PanelModal>

      {/* ===== CHI TIẾT BẢN GHI DỮ LIỆU NHẬN ===== */}
      <StagingDetailModal record={stagingDetailRecord} onClose={() => setStagingDetailRecord(null)} />

      {/* ===== YÊU CẦU ĐỒNG BỘ ĐẾN ===== */}
      <PanelModal
        open={!!incomingRequest}
        hideClose
        size="md"
        title={t("data_sync.sync_request")}
        description={
          incomingRequest
            ? t("ui.sync.incoming_from", { device: incomingRequest.source_device, defaultValue: "Máy {{device}} đang gửi dữ liệu đến máy này" })
            : undefined
        }
        footer={
          <>
            <Btn variant="danger-outline" onClick={handleRejectRequest}>
              {t("data_sync.reject")}
            </Btn>
            <Btn variant="primary" onClick={handleAcceptRequest}>
              {t("data_sync.accept_sync")}
            </Btn>
          </>
        }
      >
        {incomingRequest && (
          <div className="flex flex-col gap-3">
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
              {incomingRequest.tables.map((table) => (
                <li key={table} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span className={cx("font-semibold", ui.text)}>
                    {getTableLabel(t, table, incomingRequest.metadata[table]?.label)}
                  </span>
                  <Pill tone="blue">{t("data_sync.records_count", { count: incomingRequest.metadata[table]?.count || 0 })}</Pill>
                </li>
              ))}
            </ul>
            <p
              role="alert"
              className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
            >
              {t("data_sync.overwrite_warning")}
            </p>
          </div>
        )}
      </PanelModal>

      {/* ===== CHI TIẾT BẢN GHI ===== */}
      <RecordDetailModal
        show={showRecordDetail}
        record={detailRecord}
        onClose={handleCloseRecordDetail}
        onDelete={
          selectedTableForRecords
            ? async (rec) => {
                handleCloseRecordDetail();
                await handleDeleteRecord(selectedTableForRecords, rec.id);
              }
            : undefined
        }
      />

      {/* ===== DỌN DẸP CSDL ===== */}
      <DatabaseCleanupModal
        show={showCleanupModal}
        allDatabaseTables={allDatabaseTables}
        selectedTablesToDelete={selectedTablesToDelete}
        loadingCleanup={loadingCleanup}
        handleTableDeleteToggle={handleTableDeleteToggle}
        handleDeleteTables={handleDeleteTables}
        onClose={() => setShowCleanupModal(false)}
      />

      {/* ===== XỬ LÝ ÁNH XẠ BẢN GHI NHẬN ===== */}
      <ProcessingControlModal
        show={!!editingMappingRecord}
        staging={editingMappingRecord}
        mapping={editingMappingRecord ? stagingMappings[editingMappingRecord.id] : null}
        localList={editingMappingRecord ? localRecords[editingMappingRecord.table_name] || [] : []}
        handleUpdateMapping={handleUpdateMapping}
        tableName={editingMappingRecord?.table_name}
        t_name={editingMappingRecord ? (editingMappingRecord.table_name === 'competition_dk' ? t("data_sync.total_list") : editingMappingRecord.table_name === 'competition_match' ? t("data_sync.combat") : editingMappingRecord.table_name === 'competition_match_team' ? t("data_sync.quyen") : editingMappingRecord.table_name) : ""}
        onClose={() => setEditingMappingRecord(null)}
      />

      {/* ===== XÁC NHẬN / THÔNG BÁO ===== */}
      <ConfirmModal {...modalProps} />
      <RestoreFileDialog t={t} state={restoreFile} onCancel={() => setRestoreFile(null)} onConfirm={confirmLocalRestore} />
      {restoring && (
        <div data-testid="restore-restarting">
          <RestoreProgress
            t={t}
            overlay
            title={t("ui.restore.overlay_title", "Đang khôi phục dữ liệu")}
            description={t("ui.restore.overlay_desc", "Không tắt máy hoặc đóng cửa sổ. Thường mất dưới một phút.")}
            steps={[
              { key: "safety", label: t("ui.restore.step_safety", "Sao lưu dữ liệu hiện tại") },
              { key: "apply", label: t("ui.restore.step_apply_file", "Ghi dữ liệu từ tệp") },
              { key: "restart", label: t("ui.restore.step_restart", "Khởi động lại phần mềm") },
            ]}
            current={restoring.stage}
          />
        </div>
      )}
    </div>
  );
};

export default DataSync;
