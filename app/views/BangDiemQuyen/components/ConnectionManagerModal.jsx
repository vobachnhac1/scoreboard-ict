import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowPathIcon,
  PowerIcon,
  XMarkIcon,
  ClockIcon,
  QrCodeIcon,
  ServerIcon,
} from "@heroicons/react/24/outline";
import IpMasker from "../../../common/IpMasker";
import { Btn, Pill, EmptyState, cx, ui } from "../../../components/ui";
import { withBodyPortal } from "../../../components/scoreboard";

/**
 * ConnectionManagerModal Component
 * Modal quản lý kết nối giám định khi nhấn F1
 * Thiết kế giống ManagementConnectionSocket với table layout
 * @param {boolean} isOpen - Show/hide modal
 * @param {function} onClose - Close handler
 * @param {Array} devices - Array of device objects [{referrer, device_name, device_code, device_ip, connected}, ...]
 * @param {function} onReconnect - Reconnect handler (device) => {}
 * @param {function} onDisconnect - Disconnect handler (device) => {}
 * @param {function} onRefresh - Refresh handler () => {}
 * @param {function} onInitSocket - Khởi tại lại socket () => {}
 * @param {function} onGenegrateQR - Tạo QR kết nối () => {}
 * @param {function} onSetPermissionRef - Chọn quyền giám định () => {}
 */
function ConnectionManagerModal({
  isOpen = false,
  onClose,
  devices = [],
  onReconnect,
  onDisconnect,
  onInitSocket,
  onGenerateQR,
  onRefresh,
  onSetPermissionRef,
  configSystem,
  serverIpHash,
}) {
  const { t } = useTranslation();
  const so_giam_dinh = configSystem.so_giam_dinh || 3;
  const [qrCodeUrl, setQrCodeUrl] = useState("");
  const [isLoadingQR, setIsLoadingQR] = useState(false);
  // Chi tiết kỹ thuật (mã máy / IP) mặc định thu gọn – yêu cầu bớt thông tin thừa
  const [showTech, setShowTech] = useState(false);

  // Auto generate QR when modal opens
  useEffect(() => {
    if (isOpen && !qrCodeUrl) {
      handleGenerateQR();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleReconnect = async (device) => {
    if (onReconnect) {
      await onReconnect(device);
    }
  };

  const handleDisconnect = async (device) => {
    if (onSetPermissionRef) {
      const { socket_id, room_id } = device;
      onSetPermissionRef({ referrer: 0, socket_id, room_id });
    }
  };

  const handleReconnectAll = async () => {
    if (onReconnect) {
      for (const device of devices) {
        if (!device.connected) {
          await onReconnect(device);
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
    }
  };

  const handleRefresh = () => {
    if (onRefresh) {
      onRefresh();
    }
  };

  const handleGenerateQR = async () => {
    if (onGenerateQR) {
      setIsLoadingQR(true);
      try {
        const base64 = await onGenerateQR();
        if (base64) {
          setQrCodeUrl(base64);
        }
      } catch (error) {
        console.error("Error generating QR:", error);
      } finally {
        setIsLoadingQR(false);
      }
    }
  };

  const handleSetPermissionRef = (device, refNum) => {
    if (onSetPermissionRef) {
      const { socket_id, room_id } = device;
      // kiểm tra trong list có giám định 2 thì thông báo bỏ qua
      const check = devices.find(
        (ele) => ele.referrer == refNum && ele.socket_id != device.socket_id,
      );
      if (check) return; // Figma A1: ghế đã có máy thì nút bị khoá (không còn window.alert – BUG-22)
      onSetPermissionRef({ referrer: refNum, socket_id, room_id });
    }
  };

  // Calculate statistics
  const connectedCount = devices.filter((d) => d.connected).length;
  const disconnectedCount = devices.filter((d) => !d.connected).length;
  const setPermissionCount = devices.filter(
    (d) => d.referrer != 0 && d.connected,
  ).length;
  // Trạng thái từng ghế giám định + việc cần làm (yêu cầu "lỗi phải rõ", Figma A1)
  const waitingCount = devices.filter((d) => d.connected && !Number(d.referrer)).length;
  const seats = Array.from({ length: so_giam_dinh }, (_, i) => {
    const no = i + 1;
    const d = devices.find((x) => Number(x.referrer) === no);
    if (d && d.connected) return { no, tone: "ok", status: t("ui.conn.seat_ok", "đã kết nối"), todo: d.device_name || "" };
    if (d) return { no, tone: "lost", status: t("ui.conn.seat_lost", "mất kết nối"), todo: t("ui.conn.todo_lost", { n: no, defaultValue: "Mở lại app trên điện thoại GĐ{{n}}; khi máy hiện ở bảng dưới, bấm Cấp quyền" }) };
    return { no, tone: "empty", status: t("ui.conn.seat_empty", "chưa có điện thoại"), todo: t("ui.conn.todo_empty", { n: no, defaultValue: "Quét mã QR rồi bấm số {{n}} ở hàng máy đó" }) };
  });
  const SEAT_TONE = {
    ok: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-100",
    lost: "border-rose-400 bg-rose-50 text-rose-900 dark:border-rose-600 dark:bg-rose-950/50 dark:text-rose-100",
    empty: "border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-100",
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 font-sans"
      onMouseDown={(e) => e.target === e.currentTarget && onClose && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="conn-manager-title"
        className="flex max-h-[95vh] w-full max-w-[1280px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
      >
        {/* Đầu hộp thoại */}
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
          <div className="min-w-[220px] flex-1">
            <h2 id="conn-manager-title" className="text-lg font-bold">
              {t("scoreboard.connection_manager.title")}
            </h2>
            <p className={cx("text-sm", ui.muted)}>{t("scoreboard.connection_manager.subtitle")}</p>
          </div>
          {serverIpHash?.display && (
            <Pill tone="blue" className="!text-sm">
              <ServerIcon className="h-4 w-4" aria-hidden="true" />
              {t("scoreboard.connection_manager.server")}: {serverIpHash.display}
            </Pill>
          )}
          <Btn variant="danger-outline" icon={PowerIcon} onClick={onInitSocket}>
            {t("ui.quyen.conn_reset_socket", "Khởi động lại kết nối")}
          </Btn>
          <Btn variant="secondary" icon={ArrowPathIcon} onClick={handleRefresh}>
            {t("scoreboard.connection_manager.refresh")}
          </Btn>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("scoreboard.connection_manager.close_f1")}
            title={t("scoreboard.connection_manager.close_f1")}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-700"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 lg:grid-cols-[320px_minmax(0,1fr)]">
          {/* QR kết nối */}
          <section aria-labelledby="conn-qr-title" className={cx(ui.card, "flex flex-col items-center gap-3 self-start p-4")}>
            <div className="w-full">
              <h3 id="conn-qr-title" className="font-semibold">
                {t("scoreboard.connection_manager.connect_device")}
              </h3>
              <p className={cx("text-sm", ui.muted)}>{t("scoreboard.connection_manager.scan_qr")}</p>
            </div>

            <div className="flex h-[264px] w-[264px] items-center justify-center rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-600">
              {isLoadingQR ? (
                <div className="flex flex-col items-center gap-2 text-sm text-slate-500">
                  <ArrowPathIcon className="h-8 w-8 animate-spin" aria-hidden="true" />
                  {t("scoreboard.connection_manager.generating_qr")}
                </div>
              ) : qrCodeUrl ? (
                <img src={qrCodeUrl} alt={t("ui.quyen.conn_qr_alt", "Mã QR kết nối giám định")} className="h-full w-full object-contain" />
              ) : (
                <div className="flex flex-col items-center gap-2 text-sm text-slate-400">
                  <QrCodeIcon className="h-10 w-10" aria-hidden="true" />
                  {t("scoreboard.connection_manager.no_qr")}
                </div>
              )}
            </div>

            {qrCodeUrl && (
              <p className={cx("flex items-center gap-1 text-[13px]", ui.muted)}>
                <ClockIcon className="h-4 w-4" aria-hidden="true" />
                {t("scoreboard.connection_manager.qr_expires")}{" "}
                <b className="text-red-600 dark:text-red-400">5 {t("scoreboard.connection_manager.minutes")}</b>
              </p>
            )}

            <Btn className="w-full" variant="primary" icon={ArrowPathIcon} loading={isLoadingQR} onClick={handleGenerateQR}>
              {isLoadingQR ? t("scoreboard.connection_manager.generating") : t("scoreboard.connection_manager.regenerate_qr")}
            </Btn>

            <div className="w-full rounded-lg bg-slate-50 p-3 dark:bg-slate-900/50">
              <div className="mb-1 text-sm font-semibold">{t("scoreboard.connection_manager.instructions")}</div>
              <ol className={cx("list-inside list-decimal space-y-0.5 text-[13px]", ui.muted)}>
                <li>{t("scoreboard.connection_manager.step_1")}</li>
                <li>{t("scoreboard.connection_manager.step_2")}</li>
                <li>{t("scoreboard.connection_manager.step_3")}</li>
                <li>{t("scoreboard.connection_manager.step_4")}</li>
              </ol>
            </div>
          </section>

          {/* Thiết bị */}
          <section aria-label={t("scoreboard.connection_manager.title")} className="flex min-w-0 flex-col gap-3">
            <ul aria-label={t("ui.conn.seats", "Ghế giám định")} className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }} data-testid="conn-seat-status">
              {seats.map((st) => (
                <li key={st.no} className={cx("rounded-xl border px-3 py-2", SEAT_TONE[st.tone])}>
                  <div className="text-[15px] font-bold">
                    {t("ui.quyen.conn_judge_short", "GĐ{{number}}", { number: st.no })} · {st.status}
                  </div>
                  {st.todo && <div className="text-[13px] leading-snug opacity-90">{st.todo}</div>}
                </li>
              ))}
            </ul>
            {waitingCount > 0 && (
              <p className="text-sm font-semibold text-amber-700 dark:text-amber-300">
                {t("ui.conn.waiting", { n: waitingCount, defaultValue: "{{n}} máy đang chờ xếp ghế (hàng nền vàng) – bấm số ghế để duyệt" })}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <div>
                <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">{connectedCount}</div>
                <div className={cx("text-[13px]", ui.muted)}>{t("scoreboard.connection_manager.connected")}</div>
              </div>
              <div>
                <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400">{setPermissionCount}</div>
                <div className={cx("text-[13px]", ui.muted)}>{t("scoreboard.connection_manager.assigned")}</div>
              </div>
              <div>
                <div className="text-2xl font-extrabold">{devices.length}</div>
                <div className={cx("text-[13px]", ui.muted)}>{t("ui.quyen.conn_total_devices", "Tổng thiết bị")}</div>
              </div>
              <span className="flex-1" />
              <Btn variant="ghost" size="sm" aria-pressed={showTech} onClick={() => setShowTech((v) => !v)}>
                {showTech ? t("ui.conn.hide_tech", "Ẩn chi tiết kỹ thuật") : t("ui.conn.show_tech", "Chi tiết kỹ thuật")}
              </Btn>
              <Btn variant="soft" icon={ArrowPathIcon} disabled={disconnectedCount === 0} onClick={handleReconnectAll}>
                {t("ui.quyen.conn_reconnect_all", "Kết nối lại ({{count}})", { count: disconnectedCount })}
              </Btn>
            </div>

            <div className={ui.tableWrap}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th scope="col" className={ui.th}>{t("scoreboard.connection_manager.stt")}</th>
                    <th scope="col" className={ui.th}>{t("scoreboard.connection_manager.device_name")}</th>
                    <th scope="col" className={cx(ui.th, "text-center")}>{t("scoreboard.connection_manager.referee_short")}</th>
                    {showTech && <th scope="col" className={ui.th}>{t("scoreboard.connection_manager.device_code")}</th>}
                    <th scope="col" className={cx(ui.th, "text-center")}>{t("scoreboard.connection_manager.status")}</th>
                    <th scope="col" className={cx(ui.th, "text-center")}>{t("scoreboard.connection_manager.referee_permission")}</th>
                    <th scope="col" className={cx(ui.th, "text-center")}>{t("scoreboard.connection_manager.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.length === 0 ? (
                    <tr>
                      <td colSpan={showTech ? 7 : 6}>
                        <EmptyState
                          title={t("scoreboard.connection_manager.no_devices")}
                          description={t("scoreboard.connection_manager.scan_qr_left")}
                        />
                      </td>
                    </tr>
                  ) : (
                    // Figma A1: máy đã kết nối nhưng chưa xếp ghế nổi lên đầu bảng, nền vàng nhạt
                    [...devices]
                      .sort((a, b) => Number(!(b.connected && !Number(b.referrer))) - Number(!(a.connected && !Number(a.referrer))))
                      .map((device, index) => {
                      const maskedIp = IpMasker.mask(device.device_ip, "hash", index, device.device_name);
                      const waiting = device.connected && !Number(device.referrer);
                      return (
                        <tr
                          key={device.socket_id || index}
                          className={cx(ui.tr, waiting && "bg-amber-50 outline outline-1 -outline-offset-1 outline-amber-400 dark:bg-amber-950/30")}
                          data-testid={waiting ? "conn-waiting" : undefined}
                        >
                          <td className={cx(ui.td, "tabular-nums")}>{index + 1}</td>
                          <td className={cx(ui.td, "font-medium")}>{device.device_name}</td>
                          <td className={cx(ui.td, "text-center")}>
                            <span className="inline-flex h-8 min-w-[2rem] items-center justify-center rounded-full bg-blue-100 px-2 text-sm font-bold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                              {Number(device.referrer) ? t("ui.quyen.conn_judge_short", "GĐ{{number}}", { number: device.referrer }) : "—"}
                            </span>
                          </td>
                          {showTech && (
                            <td className={cx(ui.td, "font-mono text-xs")} title={maskedIp.tooltip}>
                              <span className="rounded bg-slate-100 px-2 py-1 font-semibold dark:bg-slate-700">{maskedIp.display}</span>
                            </td>
                          )}
                          <td className={cx(ui.td, "text-center")}>
                            {device.connected ? (
                              <Pill tone="green" dot>{t("scoreboard.connection_manager.online")}</Pill>
                            ) : (
                              <Pill tone="red" dot>{t("scoreboard.connection_manager.offline")}</Pill>
                            )}
                          </td>

                          {/* Phân vị trí giám định */}
                          <td className={cx(ui.td, "text-center")}>
                            <div className="inline-flex flex-wrap justify-center gap-1" role="group" aria-label={t("scoreboard.connection_manager.referee_permission")}>
                              {Array.from({ length: so_giam_dinh }, (_, i) => {
                                const refNum = i + 1;
                                const isActive = device.referrer != 0 && device.referrer == refNum;
                                const holder = devices.find((d) => d.referrer == refNum && d.socket_id != device.socket_id);
                                return (
                                  <button
                                    key={refNum}
                                    type="button"
                                    aria-pressed={isActive}
                                    disabled={!!holder}
                                    title={
                                      holder
                                        ? t("ui.quyen.conn_seat_taken", { defaultValue: "GĐ{{number}} đang do {{name}} giữ – thu hồi ghế ở máy đó trước", number: refNum, name: holder.device_name || "máy khác" })
                                        : t("ui.quyen.conn_assign_to", "Xếp vào GĐ{{number}}", { number: refNum })
                                    }
                                    onClick={() => handleSetPermissionRef(device, refNum)}
                                    className={cx(
                                      "h-8 min-w-[2rem] rounded-md px-2 text-sm font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                                      holder
                                        ? "cursor-not-allowed border border-dashed border-slate-300 bg-slate-100 text-slate-400 dark:border-slate-600 dark:bg-slate-800/40 dark:text-slate-500"
                                        : isActive
                                        ? "bg-blue-600 text-white"
                                        : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                                    )}
                                  >
                                    {refNum}
                                  </button>
                                );
                              })}
                            </div>
                          </td>

                          <td className={cx(ui.td, "text-center")}>
                            <div className="inline-flex gap-2">
                              {(!device.connected || device.referrer == 0) && (
                                <Btn size="sm" variant="warning" onClick={() => handleReconnect(device)}>
                                  {t("scoreboard.connection_manager.grant_permission")}
                                </Btn>
                              )}
                              {device.connected && device.referrer != 0 && (
                                <Btn size="sm" variant="danger-outline" onClick={() => handleDisconnect(device)}>
                                  {t("scoreboard.connection_manager.revoke_permission")}
                                </Btn>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Chân hộp thoại luôn thấy được – thân hộp thoại tự cuộn bên trong */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 dark:border-slate-700">
          <span className={cx("text-sm", ui.muted)}>
            {t("ui.conn.footer_hint", "Nhấn F1 để đóng hộp này")}
          </span>
          <Btn variant="secondary" onClick={onClose}>
            {t("ui.conn.close", "Đóng")} (F1)
          </Btn>
        </div>
      </div>
    </div>
  );
}

// Render vào <body>: không co theo khung bảng điểm (yêu cầu không tràn layout)
export default withBodyPortal(ConnectionManagerModal);
