import React from "react";
import { useTranslation } from "react-i18next";
import { Btn, Pill, StatusChip, cx, ui } from "../../../../components/ui";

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
};

/** Thẻ 1 ghế giám định (Figma M8): GĐn + trạng thái, tên máy, mã máy, Đổi ghế · Ngắt */
const SeatCard = ({ seat, device, maskedId, onMove, onDisconnect }) => {
  const { t } = useTranslation();
  const state = getSeatState(device);
  return (
    <div className={cx(ui.card, "flex min-h-[148px] flex-col gap-1 p-4", state === "offline" && "border-status-danger")}>
      <div className="flex items-center justify-between gap-2">
        <span className={cx("text-base font-semibold", ui.text)}>
          {t("ui.connect.seat_short", { n: seat, defaultValue: "GĐ{{n}}" })}
        </span>
        {state === "online" && <StatusChip tone="success">{t("connection.online")}</StatusChip>}
        {state === "offline" && <StatusChip tone="danger">{t("ui.connect.lost", { defaultValue: "Mất kết nối" })}</StatusChip>}
        {state === "empty" && <StatusChip tone="neutral">{t("ui.connect.empty", { defaultValue: "Trống" })}</StatusChip>}
      </div>

      {device ? (
        <>
          <div className={cx("mt-2 truncate text-sm font-medium", ui.text)} title={device.device_name}>
            {device.device_name || t("connection.device_unnamed")}
          </div>
          <div className={cx("truncate font-mono text-xs", ui.muted)}>
            <span title={maskedId?.tooltip}>{maskedId?.display}</span>
            {APPROVAL_TEXT[device.accepted] ? ` · ${t(APPROVAL_TEXT[device.accepted])}` : ""}
          </div>
          <div className="mt-auto flex flex-wrap gap-1 pt-2">
            <Btn size="sm" variant="ghost" className="-ml-3" onClick={() => onMove(device)}>
              {t("ui.connect.move_seat2", { defaultValue: "Đổi ghế" })}
            </Btn>
            <Btn size="sm" variant="ghost" className="text-status-danger" onClick={() => onDisconnect(device)}>
              {t("ui.connect.disconnect_short", { defaultValue: "Ngắt" })}
            </Btn>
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
