// @ts-nocheck
import React from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { LIST_APPROVAL_STATUS, LIST_JUDGE_PRORMISSION, LIST_STATUS } from "../../../../common/Constants";
import { Btn, Field, cx, ui } from "../../../../components/ui";

export default function UpdateForm({ data, onAgree, onGoBack }) {
  const { t } = useTranslation();
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm({
    defaultValues: { ...data, judge_permission: data?.referrer ?? 1 } || null,
  });

  const acceptedValue = watch("accepted");

  const onSubmit = (formData) => {
    console.log("Dữ liệu gửi đi:", formData);
    onAgree(formData);
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t("ui.connect.seat_col", { defaultValue: "Vị trí" })} htmlFor="judge_permission" required>
          <select
            id="judge_permission"
            {...register("judge_permission", { required: true })}
            className={ui.select}
          >
            {LIST_JUDGE_PRORMISSION.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("connection.connection_status")} htmlFor="status" required>
          <select id="status" {...register("status", { required: true })} className={ui.select}>
            {LIST_STATUS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field
        label={t("connection.device_name")}
        htmlFor="device_name"
        required
        error={errors.device_name && t("ui.connect.device_name_required", { defaultValue: "Tên thiết bị là bắt buộc" })}
      >
        <input
          id="device_name"
          {...register("device_name", { required: true })}
          type="text"
          className={ui.input}
          placeholder={t("ui.connect.device_name_ph", { defaultValue: "Nhập tên thiết bị" })}
        />
      </Field>

      <Field
        label={t("ui.connect.ip_address", { defaultValue: "Địa chỉ IP" })}
        htmlFor="device_ip"
        required
        error={errors.device_ip && t("ui.connect.ip_required", { defaultValue: "IP là bắt buộc" })}
      >
        <input
          id="device_ip"
          {...register("device_ip", { required: true })}
          type="text"
          className={cx(ui.input, "font-mono")}
        />
      </Field>

      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm font-semibold text-slate-700 dark:text-slate-300">
          {t("connection.approval_status")}
        </legend>
        <div className="flex flex-wrap gap-2">
          {LIST_APPROVAL_STATUS.map((item) => {
            const active = acceptedValue === item.key;
            return (
              <label
                key={item.key}
                className={cx(
                  "inline-flex h-9 min-w-[110px] flex-1 cursor-pointer items-center justify-center rounded-lg border px-3 text-sm font-semibold transition-colors",
                  active
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                )}
              >
                <input type="radio" value={item.key} {...register("accepted")} className="sr-only" />
                {item.label}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="-mx-5 -mb-4 mt-2 flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-700 dark:bg-slate-900/40">
        <Btn onClick={onGoBack}>{t("common.cancel")}</Btn>
        <Btn type="submit" variant="primary">
          {t("ui.connect.save_changes", { defaultValue: "Lưu thay đổi" })}
        </Btn>
      </div>
    </form>
  );
}
