import React, { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { ExclamationTriangleIcon, XCircleIcon, KeyIcon } from "@heroicons/react/24/outline";
import { activateLicense, clearErrors } from "../../config/redux/controller/licenseSlice";
import { Btn, Field, cx, ui } from "../../components/ui";

/** Hộp thông báo nhỏ dùng trong các màn license */
export const Notice = ({ tone = "info", icon: Icon, title, children, className = "" }) => {
  const tones = {
    info: "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200",
    success: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
    warning: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
    danger: "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200",
  };
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cx("flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm", tones[tone], className)}>
      {Icon && <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? "mt-0.5" : ""}>{children}</div>}
      </div>
    </div>
  );
};

/**
 * Form nhập & kích hoạt license – dùng chung cho Dashboard và màn License.
 * Giữ nguyên luồng cũ: clearErrors → activateLicense(key) → nếu fulfilled thì xoá ô nhập và báo onSuccess.
 */
export default function LicenseActivationForm({ id = "license-key", onSuccess, onCancel, disabled = false, autoFocus = false }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const { activating, activationError, revoked } = useSelector((state) => state.license);
  const [licenseKey, setLicenseKey] = useState("");

  const handleActivate = async () => {
    if (!licenseKey.trim()) return;
    dispatch(clearErrors());
    const result = await dispatch(activateLicense(licenseKey));
    if (result.type === "license/activate/fulfilled") {
      setLicenseKey("");
      if (onSuccess) onSuccess(result);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    handleActivate();
  };

  const busy = activating || disabled;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3" noValidate>
      {revoked && (
        <Notice tone="danger" icon={ExclamationTriangleIcon} title={t("license_activation.license_revoked")}>
          {t("license_activation.license_revoked_message")}
        </Notice>
      )}
      {activationError && !revoked && (
        <Notice tone="danger" icon={XCircleIcon}>
          {typeof activationError === "string" ? activationError : String(activationError?.error || activationError)}
        </Notice>
      )}

      <Field label={t("license_activation.enter_license_code")} htmlFor={id}>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <KeyIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              id={id}
              type="text"
              autoComplete="off"
              spellCheck={false}
              autoFocus={autoFocus}
              value={licenseKey}
              onChange={(e) => setLicenseKey(e.target.value)}
              placeholder={t("dashboard.enter_activation_code_placeholder")}
              className={cx(ui.input, "h-10 pl-9 font-mono")}
              disabled={busy}
            />
          </div>
          <div className="flex gap-2">
            <Btn type="submit" variant="primary" size="lg" className="h-10 min-w-[128px]" loading={activating} disabled={busy || !licenseKey.trim()}>
              {activating ? t("license_activation.activating") : t("license_activation.activate")}
            </Btn>
            {onCancel && (
              <Btn size="lg" className="h-10" onClick={onCancel} disabled={activating}>
                {t("dashboard.cancel_button")}
              </Btn>
            )}
          </div>
        </div>
      </Field>
    </form>
  );
}
