import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { emitSocketEvent } from "../../../../config/hooks/useSocketEvents";
import { Btn, cx, ui } from "../../../../components/ui";

export default function DisconnectForm({ data, onAgree, onGoBack }) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    pauseScoring: false,
    removeInspectorRole: false,
    disconnectSystem: false,
    deactivateDevice: false,
  });

  const handleChange = (e) => {
    const { name, checked } = e.target;
    setFormData((prev) => ({ ...prev, [name]: checked }));
  };

  const handleSubmit = () => {
    console.log("Dữ liệu gửi đi:", formData, "Với thiết bị:", data);

    // Gửi socket event DISCONNECT_CLIENT
    if (data?.socket_id && data?.room_id) {
      setLoading(true);

      emitSocketEvent("DISCONNECT_CLIENT", {
        socket_id: data.socket_id,
        room_id: data.room_id,
      });

      // Đợi một chút để server xử lý
      setTimeout(() => {
        setLoading(false);
        onAgree(formData);
      }, 1000);
    } else {
      console.error("Thiếu thông tin socket_id hoặc room_id");
    }
  };

  const options = [
    { name: "pauseScoring", label: t("ui.connect.dis_pause", { defaultValue: "Tạm ngưng chấm điểm" }) },
    { name: "removeInspectorRole", label: t("ui.connect.dis_role", { defaultValue: "Ngắt quyền giám định" }) },
    { name: "disconnectSystem", label: t("ui.connect.dis_system", { defaultValue: "Ngắt kết nối hệ thống" }) },
    { name: "deactivateDevice", label: t("ui.connect.dis_deactivate", { defaultValue: "Huỷ kích hoạt thiết bị" }) },
  ];

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2.5">
        <legend className={cx("mb-1 text-sm font-semibold", ui.muted)}>
          {t("ui.connect.dis_options", { defaultValue: "Tuỳ chọn ngắt kết nối" })}
        </legend>
        {options.map((item, idx) => (
          <label key={item.name} htmlFor={`checkbox${idx + 1}`} className={cx("flex cursor-pointer items-center gap-3 text-sm", ui.text)}>
            <input
              id={`checkbox${idx + 1}`}
              disabled={loading}
              name={item.name}
              type="checkbox"
              checked={formData[item.name]}
              onChange={handleChange}
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-900"
            />
            {item.label}
          </label>
        ))}
      </fieldset>

      <div className="-mx-5 -mb-4 mt-2 flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-700 dark:bg-slate-900/40">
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
