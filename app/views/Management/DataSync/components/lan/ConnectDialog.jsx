import React from "react";
import { Btn, Kbd, WsDialog, cx, ui } from "../../../../../components/ui";

/**
 * Figma S1a · "Kết nối tới máy khác": mã máy này + IP (sao chép), ô "Mã máy hoặc địa chỉ IP"
 * báo lỗi ngay dưới ô, danh sách máy tìm thấy trong mạng (Quét lại), Huỷ / Kết nối.
 */
export default function ConnectDialog({
  t,
  open,
  onClose,
  localIP,
  localCode,
  value,
  setValue,
  error,
  setError,
  loading,
  onConnect,
  scanning,
  servers,
  scanDone,
  scanError,
  onScan,
  onConnectServer,
  onCopied,
}) {
  const copy = async () => {
    const text = `${localCode || ""}${localIP ? ` · ${localIP}` : ""}`;
    try {
      await navigator.clipboard.writeText(text);
      onCopied?.();
    } catch (e) {
      /* trình duyệt chặn clipboard – bỏ qua */
    }
  };

  return (
    <WsDialog
      open={open}
      onClose={onClose}
      width={600}
      title={t("ui.sync.connect_title", { defaultValue: "Kết nối tới máy khác" })}
      description={t(
        "ui.lan.connect_desc",
        "Hai máy cần cùng mạng LAN và đang mở DigiSports. Kết nối chỉ để gửi dữ liệu, không thay đổi gì trên máy kia cho đến khi máy đó duyệt."
      )}
      footer={
        <>
          <Btn onClick={onClose}>
            {t("ui.lan.cancel", "Huỷ")}
            <span aria-hidden="true">
              <Kbd className="ml-2">Esc</Kbd>
            </span>
          </Btn>
          <Btn variant="primary" type="submit" form="lan-connect-form" loading={loading} disabled={loading}>
            {loading ? t("data_sync.connecting") : t("ui.sync.connect", { defaultValue: "Kết nối" })}
            <span aria-hidden="true">
              <Kbd className="ml-2 border-ws-on-primary text-ws-on-primary">Enter</Kbd>
            </span>
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-6 rounded-lg bg-ws-subtle px-4 py-3">
          <div>
            <div className={cx("text-xs", ui.muted)}>{t("ui.lan.this_code", "Mã máy này")}</div>
            <div className={cx("font-mono text-sm font-medium", ui.text)}>{localCode || "—"}</div>
          </div>
          <div>
            <div className={cx("text-xs", ui.muted)}>{t("ui.lan.ip", "Địa chỉ IP")}</div>
            <div className={cx("font-mono text-sm font-medium", ui.text)}>{localIP || "—"}</div>
          </div>
          <Btn size="sm" className="ml-auto" onClick={copy}>
            {t("ui.lan.copy", "Sao chép")}
          </Btn>
        </div>

        <form
          id="lan-connect-form"
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            onConnect();
          }}
        >
          <label htmlFor="sync-target-ip" className={cx("text-sm font-medium", ui.text)}>
            {t("ui.lan.target_label", "Mã máy hoặc địa chỉ IP")}
          </label>
          <input
            id="sync-target-ip"
            value={value}
            autoComplete="off"
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError(null);
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "sync-target-err" : undefined}
            placeholder={t("ui.lan.target_ph", "VD: 192.168.1.24 hoặc mã máy")}
            className={cx(
              "h-10 rounded-lg border bg-ws-surface px-3 font-mono text-sm text-ws-text focus:outline-none focus:ring-1",
              error ? "border-status-danger focus:ring-status-danger" : "border-ws-control focus:border-ws-primary focus:ring-ws-primary"
            )}
          />
          {error && (
            <p id="sync-target-err" role="alert" className="text-xs text-status-danger">
              {error}
            </p>
          )}
        </form>

        <section aria-labelledby="lan-found-title" className="flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-2">
            <h3 id="lan-found-title" className={cx("text-sm font-medium", ui.text)}>
              {t("ui.lan.found_title", { count: servers.length, defaultValue: "Máy tìm thấy trong mạng · {{count}}" })}
            </h3>
            <Btn size="sm" variant="ghost" onClick={onScan} loading={scanning} disabled={scanning}>
              {scanning ? t("data_sync.scanning") : t("data_sync.rescan", "Quét lại")}
            </Btn>
          </div>
          {scanError && (
            <p role="alert" data-testid="sync-scan-error" className="pb-2 text-xs text-status-danger">
              {scanError}
            </p>
          )}
          {servers.length === 0 ? (
            <p className={cx("border-t border-ws-line py-4 text-center text-sm", ui.muted)}>
              {scanning ? t("data_sync.scanning") : scanDone ? t("data_sync.no_online_machines") : t("ui.lan.not_scanned", "Bấm Quét lại để tìm máy trong mạng.")}
            </p>
          ) : (
            <ul className="flex max-h-56 flex-col overflow-y-auto">
              {servers.map((s) => (
                <li key={s.url || s.ip} className="flex items-center gap-3 border-t border-ws-line py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className={cx("truncate text-sm font-medium", ui.text)} title={s.name || s.ip}>{s.name || s.ip}</div>
                    {s.name && <div className={cx("text-xs", ui.muted)}>{s.remoteIP && s.remoteIP !== s.ip ? s.remoteIP : t("ui.lan.online", "Đang mở DigiSports")}</div>}
                  </div>
                  <span className={cx("font-mono text-sm", ui.muted)}>{s.ip}</span>
                  <Btn size="sm" onClick={() => onConnectServer(s)} aria-label={t("ui.lan.connect_to", { name: s.name || s.ip, defaultValue: "Kết nối tới {{name}}" })}>
                    {t("ui.sync.connect", { defaultValue: "Kết nối" })}
                  </Btn>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </WsDialog>
  );
}
