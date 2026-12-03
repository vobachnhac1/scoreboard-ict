import React from "react";
import { useTranslation } from "react-i18next";
import { ArrowPathIcon, ClipboardDocumentIcon, ComputerDesktopIcon } from "@heroicons/react/24/outline";
import IpMasker from "../../../../common/IpMasker";
import { Btn, EmptyState, Field, IconBtn, cx, ui } from "../../../../components/ui";

/**
 * Nội dung hộp thoại "Kết nối tới máy khác" (mạng LAN):
 * mã máy này để chia sẻ, nhập mã/IP máy đích, danh sách máy tìm thấy khi quét mạng.
 */
const NetworkConnection = ({
  localIP,
  iplocalRef,
  manualServerIP,
  setManualServerIP,
  isScanning,
  scannedServers,
  scanDone,
  loading,
  handleManualConnect,
  handleScanNetwork,
  handleConnectScanned,
  showAlert,
  connectError,
  setConnectError,
  scanError,
}) => {
  const { t } = useTranslation();
  const machineCode = IpMasker?.mask(localIP, "hash", null, "sync")?.display;

  return (
    <div className="flex flex-col gap-5">
      {/* Mã máy này */}
      <div className="flex flex-wrap items-center gap-4 rounded-lg bg-slate-50 p-3 dark:bg-slate-900/40">
        <div className="min-w-0 flex-1">
          <div className={cx("text-[13px]", ui.muted)}>{t("data_sync.your_machine_id")}</div>
          <div className="flex items-center gap-2">
            <span className={cx("font-mono text-lg font-bold", ui.text)}>{machineCode ?? "…"}</span>
            {localIP && (
              <IconBtn
                size="sm"
                variant="ghost"
                icon={ClipboardDocumentIcon}
                label={t("data_sync.copy_code")}
                onClick={() => {
                  navigator.clipboard.writeText(iplocalRef.current);
                  showAlert(t("data_sync.copied_connection_code"));
                }}
              />
            )}
          </div>
        </div>
        <div className="text-right">
          <div className={cx("text-[13px]", ui.muted)}>{t("data_sync.real_ip_address")}</div>
          <div className={cx("font-mono font-semibold", ui.text)}>{localIP || "N/A"}</div>
        </div>
        <p
          className={cx("w-full text-[13px]", ui.muted)}
          dangerouslySetInnerHTML={{ __html: t("data_sync.connection_guide") }}
        />
      </div>

      {/* Nhập mã / IP */}
      <form
        className="flex flex-wrap items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!loading && manualServerIP.trim()) handleManualConnect();
        }}
      >
        <Field label={t("data_sync.enter_hash_or_ip")} htmlFor="sync-target-ip" className="min-w-[240px] flex-1" error={connectError}>
          <input
            id="sync-target-ip"
            type="text"
            value={manualServerIP}
            onChange={(e) => {
              setManualServerIP(e.target.value);
              setConnectError?.(null);
            }}
            aria-invalid={connectError ? true : undefined}
            placeholder={t("data_sync.paste_hash_or_ip_placeholder")}
            disabled={loading}
            className={ui.input}
          />
        </Field>
        <Btn type="submit" variant="primary" className="mt-6" loading={loading} disabled={!manualServerIP.trim()}>
          {loading ? t("data_sync.connecting") : t("ui.sync.connect", { defaultValue: "Kết nối" })}
        </Btn>
      </form>

      {/* Máy tìm thấy trong mạng */}
      <section aria-labelledby="sync-scan-title" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 id="sync-scan-title" className={cx("text-sm font-semibold", ui.text)}>
            {t("data_sync.servers_found_in_network")}
          </h3>
          <Btn size="sm" icon={ArrowPathIcon} onClick={handleScanNetwork} loading={isScanning}>
            {isScanning ? t("data_sync.scanning") : t("data_sync.scan_network")}
          </Btn>
        </div>
        {scanError && !isScanning ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300" data-testid="sync-scan-error">
            <span>{scanError}</span>
            <Btn size="sm" icon={ArrowPathIcon} onClick={handleScanNetwork}>
              {t("data_sync.rescan", "Quét lại")}
            </Btn>
          </div>
        ) : !scanDone && !isScanning ? null : scannedServers.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-600">
            <EmptyState
              icon={ComputerDesktopIcon}
              title={isScanning ? t("data_sync.scanning") : t("data_sync.no_online_machines")}
              className="py-6"
            />
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
            {scannedServers.map((server, idx) => (
              <li key={idx} className="flex items-center gap-3 px-3 py-2">
                <ComputerDesktopIcon className="h-5 w-5 text-slate-400" aria-hidden="true" />
                <span className={cx("flex-1 truncate font-mono text-sm", ui.text)}>{server.ip}</span>
                <Btn size="sm" onClick={() => handleConnectScanned(server)} disabled={loading || isScanning}>
                  {t("data_sync.connect_now")}
                </Btn>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export default NetworkConnection;
