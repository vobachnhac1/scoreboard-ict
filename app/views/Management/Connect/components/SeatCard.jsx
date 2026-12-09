import React from "react";
import { useTranslation } from "react-i18next";
import { Btn, Pill, cx, ui } from "../../../../components/ui";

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

const SeatCard = ({ seat, device, maskedId, onMove, onMessage, onDisconnect }) => {
  const { t } = useTranslation();
  const state = getSeatState(device);
  return (
    <div
      className={cx(
        ui.card,
        "flex flex-col gap-2 p-3.5",
        state === "offline" && "border-red-200 dark:border-red-900"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={cx("text-lg font-bold", ui.text)}>
          {t("ui.connect.seat_short", { n: seat, defaultValue: "GĐ{{n}}" })}
        </span>
        {state === "online" && (
          <Pill tone="green" dot>
            {t("connection.online")}
          </Pill>
        )}
        {state === "offline" && (
          <Pill tone="red" dot>
            {t("ui.connect.lost", { defaultValue: "Mất kết nối" })}
          </Pill>
        )}
        {state === "empty" && <Pill tone="slate">{t("ui.connect.empty", { defaultValue: "Trống" })}</Pill>}
      </div>

      {device ? (
        <>
          <div className={cx("truncate font-semibold", ui.text)} title={device.device_name}>
            {device.device_name || t("connection.device_unnamed")}
          </div>
          <div className={cx("flex flex-wrap items-center gap-2 text-[13px]", ui.muted)}>
            <span className="font-mono" title={maskedId?.tooltip}>
              {maskedId?.display}
            </span>
            <ApprovalPill accepted={device.accepted} />
          </div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <Btn size="xs" onClick={() => onMove(device)}>
              {t("ui.connect.move_seat", { defaultValue: "Đổi vị trí" })}
            </Btn>
            <Btn size="xs" onClick={() => onMessage(device)}>
              {t("ui.connect.send_msg", { defaultValue: "Gửi tin" })}
            </Btn>
            <Btn size="xs" variant="danger-outline" onClick={() => onDisconnect(device)}>
              {t("ui.connect.disconnect_short", { defaultValue: "Ngắt" })}
            </Btn>
          </div>
        </>
      ) : (
        <>
          <div className={cx("font-semibold", ui.muted)}>
            {t("ui.connect.no_device", { defaultValue: "Chưa có thiết bị" })}
          </div>
          <div className={cx("text-[13px]", ui.muted)}>
            {t("ui.connect.empty_hint", { defaultValue: "Chọn thiết bị ở hàng chờ duyệt" })}
          </div>
        </>
      )}
    </div>
  );
};

export default SeatCard;
