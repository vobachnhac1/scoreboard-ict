import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Btn, Field, cx, ui } from "../../../../components/ui";

export default function NotificationForm({ data, onAgree, onGoBack }) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    message: "",
    remind: false,
    warning: false,
  });

  const handleChange = (e) => {
    const { name, checked } = e.target;
    setFormData((prev) => ({ ...prev, [name]: checked }));
  };

  const handleSubmit = () => {
    console.log("Dữ liệu gửi đi:", formData, "Với thiết bị:", data);
    // TODO: xử lý formData ở đây
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      onAgree(formData);
    }, 1500);
  };

  const checkboxCls =
    "h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-900";

  return (
    <div className="flex flex-col gap-4">
      <Field
        label={t("ui.connect.msg_content", { defaultValue: "Nội dung thông báo" })}
        htmlFor="message"
        required
        hint={`${formData.message.length}/250`}
      >
        <textarea
          id="message"
          name="message"
          value={formData.message}
          maxLength={250}
          onChange={(e) => setFormData((prev) => ({ ...prev, message: e.target.value }))}
          rows={4}
          className={cx(ui.input, "h-auto py-2")}
          placeholder={t("ui.connect.msg_placeholder", { defaultValue: "Nhập nội dung cần gửi đến giám định…" })}
        />
      </Field>

      <fieldset className="flex flex-col gap-2">
        <legend className={cx("mb-1 text-sm font-semibold", ui.muted)}>
          {t("ui.connect.msg_type", { defaultValue: "Phân loại thông báo" })}
        </legend>
        <div className="flex flex-wrap gap-6">
          <label htmlFor="remind" className={cx("flex cursor-pointer items-center gap-2 text-sm", ui.text)}>
            <input id="remind" disabled={loading} name="remind" type="checkbox" checked={formData.remind} onChange={handleChange} className={checkboxCls} />
            {t("ui.connect.msg_remind", { defaultValue: "Nhắc nhở" })}
          </label>
          <label htmlFor="warning" className={cx("flex cursor-pointer items-center gap-2 text-sm", ui.text)}>
            <input id="warning" disabled={loading} name="warning" type="checkbox" checked={formData.warning} onChange={handleChange} className={checkboxCls} />
            {t("ui.connect.msg_warning", { defaultValue: "Cảnh cáo" })}
          </label>
        </div>
      </fieldset>

      <div className="-mx-5 -mb-4 mt-2 flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-700 dark:bg-slate-900/40">
        <Btn disabled={loading} onClick={() => onGoBack()}>
          {t("common.cancel")}
        </Btn>
        <Btn variant="primary" loading={loading} onClick={handleSubmit}>
          {t("connection.send_notification")}
        </Btn>
      </div>
    </div>
  );
}
