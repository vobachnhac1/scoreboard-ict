import React from "react";
import { useTranslation } from "react-i18next";
import { ArrowsRightLeftIcon, CheckCircleIcon, PauseCircleIcon, XCircleIcon } from "@heroicons/react/24/outline";
import { Pill, RowActions, StatusChip, cx, ui } from "../../../../components/ui";

/** Trạng thái của một vị trí giám định: online | offline | empty */
export const getSeatState = (device) => {
  if (!device) return "empty";
  return device.status === "active" ? "online" : "offline";
};

export const ApprovalPill = ({ accepted }) => {
  const { t } = useTranslation();
  const map = {
    approved: { tone: "green", label: t("connection.approved") },
    pending: { tone: "amber", label: t("connection.pending") },
    rejected: { tone: "red", label: t("connection.rejected") },
    unregistered: { tone: "slate", label: t("ui.connect.unregistered", { defaultValue: "Chưa đăng ký" }) },
    admin: { tone: "purple", label: t("ui.connect.admin_device", { defaultValue: "Máy quản trị" }) },
  };
  const st = map[accepted] || map.rejected;
  return <Pill tone={st.tone}>{st.label}</Pill>;
};

export const ConnectionPill = ({ status }) => {
  const { t } = useTranslation();
  return status === "active" ? (
    <Pill tone="green" dot>
      {t("connection.online")}
    </Pill>
  ) : (
    <Pill tone="red" dot>
      {t("ui.connect.lost", { defaultValue: "Mất kết nối" })}
    </Pill>
  );
};

const APPROVAL_TEXT = {
  approved: "connection.approved",
  pending: "connection.pending",
  rejected: "connection.rejected",
  unregistered: "ui.connect.unregistered",
};

/** "2 phút" / "40 giây" kể từ mốc `at` */
export const sinceText = (t, at, now = Date.now()) => {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 10) return t("ui.connect.since_now", { defaultValue: "vừa xong" });
  if (s < 60) return t("ui.connect.since_s", { n: s, defaultValue: "{{n}} giây" });
  const m = Math.floor(s / 60);
  if (m < 60) return t("ui.connect.since_m", { n: m, defaultValue: "{{n}} phút" });
  return t("ui.connect.since_h", { n: Math.floor(m / 60), defaultValue: "{{n}} giờ" });
};

/**
 * Thẻ 1 ghế giám định (Figma M8): GĐn + trạng thái, tên máy, trạng thái duyệt + thao tác có nhãn.
 * Chuẩn ERP / S7: bỏ mã máy khỏi thẻ (chi tiết kỹ thuật nằm trong bảng "Tất cả thiết bị" → Chi tiết);
 * ghế vừa mất điện thoại hiện "Mất kết nối · N phút" thay vì "Trống" để thấy ngay ghế nào cần xử lý.
 * Trạng thái: online | offline | suspended (đã từ chối – tạm ngưng chấm) | lost (vừa rớt) | empty
 */
const SeatCard = ({ seat, device, lost, now, onMove, onDisconnect, onSuspend, onResume }) => {
  const { t } = useTranslation();
  let state = getSeatState(device);
  if (device && device.accepted === "rejected") state = "suspended";
  if (!device && lost) state = "lost";
  const name = device?.device_name || lost?.device_name || "";
  const danger = state === "offline" || state === "lost";

  const actions = !device
    ? []
    : state === "suspended"
      ? [
          { key: "resume", label: t("ui.connect.resume", { defaultValue: "Duyệt lại" }), icon: CheckCircleIcon, onClick: () => onResume(device) },
          { key: "move", label: t("ui.connect.move_seat2", { defaultValue: "Đổi ghế" }), icon: ArrowsRightLeftIcon, onClick: () => onMove(device) },
          { key: "disconnect", label: t("ui.connect.disconnect_short", { defaultValue: "Ngắt" }), icon: XCircleIcon, danger: true, onClick: () => onDisconnect(device) },
        ]
      : [
          { key: "move", label: t("ui.connect.move_seat2", { defaultValue: "Đổi ghế" }), icon: ArrowsRightLeftIcon, onClick: () => onMove(device) },
          // Tạm ngưng = bỏ quyền chấm nhưng giữ kết nối + ghế (duyệt lại là chấm tiếp)
          device.accepted === "approved" && {
            key: "suspend",
            label: t("ui.connect.suspend", { defaultValue: "Tạm ngưng" }),
            icon: PauseCircleIcon,
            onClick: () => onSuspend(device),
          },
          { key: "disconnect", label: t("ui.connect.disconnect_short", { defaultValue: "Ngắt" }), icon: XCircleIcon, danger: true, onClick: () => onDisconnect(device) },
        ];

  return (
    <div className={cx(ui.card, "flex min-h-[148px] min-w-0 flex-col gap-1 p-4", danger && "border-status-danger", state === "suspended" && "border-status-warning")}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className={cx("text-base font-semibold", ui.text)}>
          {t("ui.connect.seat_short", { n: seat, defaultValue: "GĐ{{n}}" })}
        </span>
        {state === "online" && <StatusChip tone="success">{t("connection.online")}</StatusChip>}
        {state === "offline" && <StatusChip tone="danger">{t("ui.connect.lost", { defaultValue: "Mất kết nối" })}</StatusChip>}
        {state === "lost" && (
          <StatusChip tone="danger">
            {t("ui.connect.lost", { defaultValue: "Mất kết nối" })} · {sinceText(t, lost.at, now)}
          </StatusChip>
        )}
        {state === "suspended" && <StatusChip tone="warning">{t("ui.connect.suspended", { defaultValue: "Tạm ngưng" })}</StatusChip>}
        {state === "empty" && <StatusChip tone="neutral">{t("ui.connect.empty", { defaultValue: "Trống" })}</StatusChip>}
      </div>

      {device ? (
        <>
          <div className={cx("mt-2 break-words text-sm font-medium line-clamp-2", ui.text)} title={name}>
            {name || t("connection.device_unnamed")}
          </div>
          <div className={cx("text-xs", ui.muted)}>
            {APPROVAL_TEXT[device.accepted] ? t(APPROVAL_TEXT[device.accepted]) : ""}
            {state === "suspended" ? ` · ${t("ui.connect.suspended_hint", { defaultValue: "không chấm được" })}` : ""}
          </div>
          <RowActions max={3} className="-ml-1.5 mt-auto !flex-wrap !justify-start pt-2" actions={actions} />
        </>
      ) : state === "lost" ? (
        <>
          <div className={cx("mt-2 break-words text-sm font-medium line-clamp-2", ui.text)} title={name}>
            {name || t("connection.device_unnamed")}
          </div>
          <div className="text-xs text-status-danger">
            {t("ui.connect.lost_hint", { defaultValue: "Kiểm tra wifi điện thoại, mở lại ứng dụng giám định" })}
          </div>
        </>
      ) : (
        <>
          <div className={cx("mt-2 text-sm", ui.muted)}>{t("ui.connect.no_device", { defaultValue: "Chưa có thiết bị" })}</div>
          <div className={cx("text-xs", ui.muted)}>{t("ui.connect.empty_hint", { defaultValue: "Chọn thiết bị ở hàng chờ duyệt" })}</div>
        </>
      )}
    </div>
  );
};

export default SeatCard;
