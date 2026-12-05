import React, { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { ExclamationTriangleIcon, XCircleIcon, KeyIcon } from "@heroicons/react/24/outline";
import { activateLicense, clearErrors } from "../../config/redux/controller/licenseSlice";
import { Btn, Field, Kbd, cx, ui } from "../../components/ui";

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
 * Figma S3a: tự viết hoa, bỏ dấu cách, tự chèn gạch khi dán mã liền (LIC + 24 ký tự).
 * Mã thật do máy chủ cấp có dạng LIC-XXXXXXXX-XXXXXXXX-XXXXXXXX.
 */
export const normalizeLicenseKey = (value) => {
  const v = String(value || "").toUpperCase().replace(/\s+/g, "");
  const compact = v.replace(/-/g, "");
  const m = compact.match(/^LIC([0-9A-F]{24})$/);
  if (m) return `LIC-${m[1].slice(0, 8)}-${m[1].slice(8, 16)}-${m[1].slice(16, 24)}`;
  return v;
};

/**
 * Figma S3a "Câu báo lỗi theo từng trường hợp": giữ câu tiếng Việt của máy chủ,
 * thêm một câu gợi ý cách xử lý theo loại lỗi.
 */
export const activationHint = (t, msg, code) => {
  const m = String(msg || "");
  const c = String(code || "");
  if (/NETWORK|kết nối tới máy chủ|internet/i.test(m + c))
    return t("ui.license.hint_network", "Không kết nối được máy chủ bản quyền. Kiểm tra internet rồi thử lại.");
  if (/429/.test(c) || /quá nhiều/i.test(m)) return t("ui.license.hint_rate", "Đợi 1 phút rồi thử lại.");
  if (/hết số máy|tối đa \d+ máy|đủ .*máy/i.test(m))
    return t("ui.license.hint_seats", "Gỡ một máy cũ trên cổng khách hàng rồi kích hoạt lại.");
  if (/hết hạn|thu hồi/i.test(m))
    return t("ui.license.hint_expired", "Gia hạn trên cổng khách hàng hoặc liên hệ 0815 192 759.");
  if (/không tồn tại|không tìm thấy|không đúng|không hợp lệ/i.test(m) || /404/.test(c))
    return t("ui.license.hint_not_found", "Kiểm tra lại từng ký tự, dễ nhầm 0 và O, 1 và I.");
  return null;
};

/**
 * Form nhập & kích hoạt license – dùng chung cho Dashboard và màn License.
 * Giữ nguyên luồng cũ: clearErrors → activateLicense(key) → nếu fulfilled thì xoá ô nhập và báo onSuccess.
 */
export default function LicenseActivationForm({ id = "license-key", onSuccess, onCancel, disabled = false, autoFocus = false, layout = "inline", extraActions = null }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const { activating, activationError, revoked } = useSelector((state) => state.license);
  const [licenseKey, setLicenseKey] = useState("");
  // Figma S3a: kiểm tra ký tự ngay khi gõ (mã chỉ gồm chữ, số và dấu gạch ngang)
  const formatError = licenseKey.trim() && !/^[A-Za-z0-9-]+$/.test(licenseKey.trim())
    ? t("license_activation.format_error", "Mã chỉ gồm chữ, số và dấu gạch ngang, không có dấu cách")
    : null;
  // Tách "(Mã lỗi: N)" khỏi câu chính – mã lỗi để ở dòng phụ cho bộ phận hỗ trợ
  const rawError = activationError ? (typeof activationError === "string" ? activationError : String(activationError?.error || activationError)) : "";
  const codeMatch = rawError.match(/\s*\((Mã lỗi:\s*[^)]+)\)\s*$/);
  const errorMain = codeMatch ? rawError.slice(0, codeMatch.index).trim() : rawError;
  const errorCode = codeMatch ? codeMatch[1] : null;
  const hint = activationError ? activationHint(t, errorMain, errorCode) : null;

  const handleActivate = async () => {
    const key = normalizeLicenseKey(licenseKey);
    if (!key || formatError) return;
    dispatch(clearErrors());
    const result = await dispatch(activateLicense(key));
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
  const stacked = layout === "stacked";
  const errorId = `${id}-error`;
  const hasServerError = !!activationError && !revoked;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3" noValidate>
      {revoked && (
        <Notice tone="danger" icon={ExclamationTriangleIcon} title={t("license_activation.license_revoked")}>
          {t("license_activation.license_revoked_message")}
        </Notice>
      )}

      <Field label={t("ui.license.key_label", "Mã bản quyền")} htmlFor={id} error={formatError}>
        <div className={cx("flex flex-col gap-2", !stacked && "sm:flex-row")}>
          <div className="relative flex-1">
            <KeyIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ws-muted" aria-hidden="true" />
            <input
              id={id}
              type="text"
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="characters"
              autoFocus={autoFocus}
              value={licenseKey}
              onChange={(e) => {
                setLicenseKey(normalizeLicenseKey(e.target.value));
                if (activationError) dispatch(clearErrors());
              }}
              aria-invalid={formatError || hasServerError ? true : undefined}
              aria-describedby={hasServerError ? errorId : undefined}
              placeholder="LIC-XXXXXXXX-XXXXXXXX-XXXXXXXX"
              className={cx(ui.input, "h-10 pl-9 font-mono tracking-wide", hasServerError && "!border-status-danger")}
              disabled={busy}
            />
          </div>
          {!stacked && (
            <div className="flex gap-2">
              <Btn type="submit" variant="primary" className="min-w-[128px]" loading={activating} disabled={busy || !licenseKey.trim() || !!formatError}>
                {activating ? t("license_activation.activating") : t("license_activation.activate")}
                {!activating && <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>}
              </Btn>
              {onCancel && (
                <Btn onClick={onCancel} disabled={activating}>
                  {t("dashboard.cancel_button")}
                </Btn>
              )}
            </div>
          )}
        </div>
      </Field>

      {/* Figma S3a: lỗi nằm ngay dưới ô nhập, chữ đỏ + một câu gợi ý cách xử lý */}
      {hasServerError && (
        <div id={errorId} role="alert" className="flex items-start gap-2 text-sm">
          <XCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-status-danger" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-medium text-status-danger">{errorMain}</p>
            {hint && <p className={cx("mt-0.5", ui.muted)}>{hint}</p>}
            {errorCode ? <p className={cx("mt-0.5 font-mono text-xs", ui.muted)}>{errorCode}</p> : null}
          </div>
        </div>
      )}

      {stacked && (
        <div className="flex flex-wrap gap-2">
          <Btn type="submit" variant="primary" className="min-w-[128px]" loading={activating} disabled={busy || !licenseKey.trim() || !!formatError}>
            {activating ? t("license_activation.activating") : t("license_activation.activate")}
            {!activating && (
              <span aria-hidden="true">
                <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>
              </span>
            )}
          </Btn>
          {extraActions}
          {onCancel && (
            <Btn onClick={onCancel} disabled={activating}>
              {t("dashboard.cancel_button")}
            </Btn>
          )}
        </div>
      )}
    </form>
  );
}
