import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { emitSocketEvent } from "../../../../config/hooks/useSocketEvents";
import { Btn, cx, ui } from "../../../../components/ui";

export default function DisconnectForm({ data, onAgree, onGoBack, onBeforeSubmit }) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const handleSubmit = () => {

    // Gửi socket event DISCONNECT_CLIENT.
    // Chỉ cần socket_id: điện thoại mới kết nối, chưa đăng ký thì chưa có room_id (máy chủ tự lấy phòng của bảng điểm).
    // Bản trước đòi cả room_id nên với máy chưa đăng ký nút "Xác nhận ngắt" không làm gì.
    if (data?.socket_id) {
      setError("");
      setLoading(true);
      // Ngắt chủ động → màn Kết nối không báo "mất kết nối" cho ghế này
      onBeforeSubmit?.(data);

      emitSocketEvent("DISCONNECT_CLIENT", {
        socket_id: data.socket_id,
        room_id: data.room_id ?? null,
      });

      // Đợi một chút để server xử lý
      setTimeout(() => {
        setLoading(false);
        onAgree({});
      }, 1000);
    } else {
      console.error("Thiếu socket_id của thiết bị cần ngắt");
      setError(t("ui.connect.dis_missing", "Không xác định được thiết bị. Bấm Làm mới rồi thử lại."));
    }
  };


  return (
    <div className="flex flex-col gap-4">
      {/* Figma M8: chỉ giữ hành động thật – máy chủ chỉ có lệnh ngắt kết nối (bản cũ có 4 ô chọn nhưng đều bị bỏ qua) */}
      <p className={cx("text-sm", ui.text)}>
        {t("ui.connect.dis_body", {
          name: data?.device_name || data?.name || data?.device_id || "",
          defaultValue: "Điện thoại {{name}} sẽ bị ngắt khỏi phòng chấm điểm.",
        })}
      </p>
      <p className={cx("text-sm", ui.muted)}>
        {t("ui.connect.dis_note", "Muốn chấm tiếp, giám định mở lại ứng dụng, bấm Đăng ký và được duyệt lại vào vị trí.")}
      </p>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {/* Chuẩn ERP: chân hộp thoại nền kem, vạch ngăn */}
      <div className="-mx-5 -mb-4 mt-2 flex flex-wrap justify-end gap-2 border-t border-ws-line bg-[var(--erp-footer-bg)] px-5 py-3">
        <Btn disabled={loading} onClick={() => onGoBack()}>
          {t("common.cancel")}
        </Btn>
        <Btn variant="danger" loading={loading} onClick={handleSubmit}>
          {t("ui.connect.confirm_disconnect", { defaultValue: "Xác nhận ngắt" })}
        </Btn>
      </div>
    </div>
  );
}
