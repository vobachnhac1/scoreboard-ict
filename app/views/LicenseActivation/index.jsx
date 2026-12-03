import React, { useState, useEffect, useRef, useCallback } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowPathIcon,
  CheckCircleIcon,
  ArrowTopRightOnSquareIcon,
  CheckIcon,
  CloudIcon,
  ExclamationTriangleIcon,
  WifiIcon,
  KeyIcon,
  MinusIcon,
  ShieldExclamationIcon,
  TrashIcon,
  XCircleIcon,
} from "@heroicons/react/24/outline";
import {
  checkLicenseStatus,
  setLicenseStatus,
  clearErrors,
  revokeDeviceLicense,
} from "../../config/redux/controller/licenseSlice";
import { getPackageTier } from "../../components/FeatureLock";
import { Btn, Card, Pill, ProgressBar, SectionTitle, cx, ui } from "../../components/ui";
import { SUPPORT_PHONE, SUPPORT_PHONE_TEL, WEBSITE_URL } from "../../common/contact";
import LicenseActivationForm, { Notice } from "./LicenseActivationForm";
import ConfirmDialog from "./ConfirmDialog";
import { PLAN_TIERS, fmtDate, getPlanFeatures, maskKey, remainingPercent, tierLabel } from "./licenseUtils";
import { cloudApi, fmtDateTime, openCustomerPortal } from "../../common/cloudApi";

export default function LicenseActivation() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const {
    valid,
    activating,
    loading,
    daysRemaining,
    expirationDate,
    packageName,
    revoked,
    licenseKey: currentLicenseKey,
    activationDate,
    online,
    requireOnline,
    deviceRemoved,
  } = useSelector((state) => state.license);

  const isActivated = valid && !revoked;

  const [showSuccess, setShowSuccess] = useState(false);
  const [showActivationForm, setShowActivationForm] = useState(!valid);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [revokeMsg, setRevokeMsg] = useState(null); // { success, text }
  const timers = useRef([]);

  // Thông tin đám mây: khách hàng, lần xác thực online cuối, điện thoại giám định dùng chung
  const [cloud, setCloud] = useState(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const [portalError, setPortalError] = useState(null);
  const [rechecking, setRechecking] = useState(false);
  const location = useLocation();
  const lockedFrom = location.state?.lockedFrom || null;
  const lockedPath = null; // về Tổng quan; mục bị khoá mở được từ thanh bên sau khi kích hoạt
  const loadCloud = useCallback(() => {
    cloudApi.status().then(setCloud).catch(() => setCloud(null));
  }, []);
  useEffect(() => {
    loadCloud();
  }, [loadCloud, valid]);

  const handleOpenPortal = async () => {
    setPortalLoading(true);
    setPortalError(null);
    try {
      await openCustomerPortal();
    } catch (e) {
      setPortalError(e.message);
    } finally {
      setPortalLoading(false);
    }
  };

  // Kiểm tra lại online (heartbeat + kiểm tra bản quyền)
  const handleRecheckOnline = async () => {
    setRechecking(true);
    try {
      await cloudApi.heartbeat().catch(() => null);
      await dispatch(checkLicenseStatus());
      loadCloud();
      // Thông báo / lệnh vừa nhận qua heartbeat → CloudNotifier hỏi lại ngay
      window.dispatchEvent(new Event("cloud:refresh"));
    } finally {
      setRechecking(false);
    }
  };

  // Listen to license status from Electron (+ kiểm tra lại khi đã có license – trước đây do LicenseStatus làm)
  useEffect(() => {
    if (window.electron && window.electron.onLicenseStatus) {
      window.electron.onLicenseStatus((data) => {
        console.log("License status from Electron:", data);
        dispatch(setLicenseStatus(data));
      });
    }
    if (valid) dispatch(checkLicenseStatus());

    return () => {
      if (window.electron && window.electron.removeLicenseListeners) {
        window.electron.removeLicenseListeners();
      }
      timers.current.forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  // Update form visibility based on license status
  useEffect(() => {
    setShowActivationForm(!valid || revoked);
  }, [valid, revoked]);

  // Figma S3b: không tự chuyển trang – người dùng đọc xong rồi tự bấm "Về Tổng quan"
  const handleActivated = () => {
    setShowSuccess(true);
    setShowActivationForm(false);
  };

  const handleChangeKey = () => {
    setShowActivationForm(true);
    setShowSuccess(false);
    dispatch(clearErrors());
  };

  const handleCancelChange = () => {
    setShowActivationForm(false);
    dispatch(clearErrors());
  };

  const closeConfirm = useCallback(() => setConfirmRevoke(false), []);

  const handleRevokeKey = async () => {
    setConfirmRevoke(false);
    const result = await dispatch(revokeDeviceLicense());
    if (result.type === "license/revokeDevice/fulfilled") {
      setRevokeMsg({ success: true, text: t("dashboard.revoke_success") });
    } else {
      setRevokeMsg({ success: false, text: result.payload || t("dashboard.revoke_error_default") });
    }
    // Figma S3d: kết quả ở lại trên màn (bản cũ tự mất sau 5 giây)
  };

  const currentTier = isActivated ? getPackageTier(packageName) : null;
  const pct = remainingPercent(activationDate, expirationDate);
  const planFeatures = getPlanFeatures(t);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      {/* Figma M1b / M10: đến từ mục bị khoá → nói rõ vì sao */}
      {lockedFrom && !isActivated && !showSuccess && (
        <Notice tone="warning" icon={ExclamationTriangleIcon} title={t("ui.license.locked_from", { name: lockedFrom, defaultValue: "Cần kích hoạt để dùng {{name}}" })}>
          {t("ui.license.locked_from_desc", "Nhập mã bản quyền bên dưới. Mục này mở ngay sau khi kích hoạt xong.")}
        </Notice>
      )}
      {revokeMsg && (
        <Notice tone={revokeMsg.success ? "success" : "danger"} icon={revokeMsg.success ? CheckCircleIcon : XCircleIcon}>
          {String(revokeMsg.text)}
        </Notice>
      )}
      {requireOnline && (
        <Notice
          tone="warning"
          icon={WifiIcon}
          title={t("ui.cloud.require_online", "Cần kết nối internet để xác thực bản quyền")}
        >
          <p>
            {t(
              "ui.cloud.require_online_desc",
              "Máy đã dùng ngoại tuyến quá lâu hoặc đồng hồ máy bị chỉnh lùi. Hãy kết nối internet rồi bấm Kiểm tra lại."
            )}
          </p>
          <Btn size="sm" className="mt-2" icon={ArrowPathIcon} onClick={handleRecheckOnline} loading={rechecking}>
            {t("ui.cloud.recheck", "Kiểm tra lại")}
          </Btn>
        </Notice>
      )}
      {deviceRemoved && (
        <Notice tone="danger" icon={ShieldExclamationIcon} title={t("ui.cloud.device_removed_title", "Máy này đã bị gỡ khỏi bản quyền")}>
          {t("ui.cloud.device_removed_desc", "Bản quyền trên máy chủ không còn gắn với máy này. Dữ liệu giải đấu vẫn được giữ nguyên – vui lòng nhập lại mã để kích hoạt.")}
        </Notice>
      )}
      {showSuccess && (
        <Notice tone="success" icon={CheckCircleIcon} title={t("license_activation.activation_success")}>
          <p>
            {t("ui.license.activated_desc", {
              plan: packageName || "",
              date: expirationDate ? fmtDate(expirationDate) : "—",
              defaultValue: "Đã kích hoạt gói {{plan}}. Bản quyền có hiệu lực đến {{date}} trên máy này.",
            })}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Btn size="sm" variant="primary" onClick={() => navigate(lockedPath || "/")} data-testid="license-go-home">
              {t("ui.license.go_home", "Về Tổng quan")}
            </Btn>
          </div>
        </Notice>
      )}

      {/* Gói đang dùng */}
      {isActivated && currentLicenseKey && (
        <Card padded={false} aria-labelledby="lic-current" className="p-5">
          <div className="flex flex-wrap items-start gap-6">
            <div className="min-w-[240px] flex-1">
              <h2 id="lic-current" className={cx("text-xs font-semibold uppercase tracking-wide", ui.muted)}>
                {t("ui.license.current_plan", "Gói đang dùng")}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className={cx("text-2xl font-bold", ui.text)}>{packageName || tierLabel(t, currentTier)}</span>
                <Pill tone="green" dot>
                  {t("ui.license.activated", "Đã kích hoạt")}
                </Pill>
              </div>
              {expirationDate && (
                <p className={cx("mt-2 text-sm", ui.muted)}>
                  {t("ui.license.expires_on", "Hết hạn")} <b className={ui.text}>{fmtDate(expirationDate)}</b>
                  {" · "}
                  {t("ui.license.days_left", "còn {{days}} ngày", { days: daysRemaining })}
                </p>
              )}
              {pct != null && <ProgressBar value={pct} className="mt-2 max-w-sm" label={t("ui.license.time_left", "Thời hạn còn lại")} />}
            </div>

            <dl className="grid min-w-[240px] flex-1 grid-cols-[auto,1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className={ui.muted}>{t("license_status.license_key")}</dt>
              <dd className={cx("font-mono", ui.text)} title={t("ui.license.key_masked", "Mã đã được che bớt")}>
                {maskKey(currentLicenseKey)}
              </dd>
              {activationDate && (
                <>
                  <dt className={ui.muted}>{t("license_status.activation_date")}</dt>
                  <dd className={ui.text}>{fmtDate(activationDate)}</dd>
                </>
              )}
              {online !== undefined && (
                <>
                  <dt className={ui.muted}>{t("license_status.check_status")}</dt>
                  <dd className={ui.text}>{online ? t("license_status.checked_online") : t("license_status.checked_offline")}</dd>
                </>
              )}
            </dl>
          </div>

          {daysRemaining <= 30 && daysRemaining > 0 && (
            <Notice tone="warning" icon={ExclamationTriangleIcon} title={t("license_status.license_expiring_soon")} className="mt-4">
              {t("license_status.please_renew_license")}
            </Notice>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Btn variant="primary" onClick={() => navigate("/about-us")} title={t("ui.license.renew_hint", { phone: SUPPORT_PHONE, defaultValue: "Liên hệ nhà cung cấp hoặc gọi {{phone}} để gia hạn, nâng gói" })}>
              {t("ui.license.renew", "Gia hạn / nâng gói")}
            </Btn>
            <Btn icon={KeyIcon} onClick={handleChangeKey} disabled={showActivationForm}>
              {t("ui.license.change_key", "Nhập key khác")}
            </Btn>
            {/* Làm mới = gửi heartbeat (nhận lệnh/thông báo, phát hiện bị thu hồi/gỡ máy) + kiểm tra lại bản quyền */}
            <Btn variant="ghost" icon={ArrowPathIcon} onClick={handleRecheckOnline} loading={loading || rechecking}>
              {loading || rechecking ? t("license_status.checking") : t("license_status.refresh")}
            </Btn>
          </div>
        </Card>
      )}

      {/* Tài khoản khách hàng & kết nối đám mây */}
      {cloud?.license && (
        <Card padded={false} aria-labelledby="lic-cloud" className="p-5">
          <SectionTitle
            title={
              <span id="lic-cloud" className="inline-flex items-center gap-2">
                <CloudIcon className="h-5 w-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                {t("ui.cloud.account_title", "Tài khoản khách hàng")}
              </span>
            }
            description={t("ui.cloud.account_desc", "Quản lý máy, điện thoại giám định và bản sao lưu trên cổng khách hàng.")}
            actions={
              <Btn
                variant="primary"
                icon={ArrowTopRightOnSquareIcon}
                onClick={handleOpenPortal}
                loading={portalLoading}
                disabled={!cloud.connected}
                title={!cloud.connected ? t("ui.cloud.portal_need_online", "Cần internet và bản quyền đã kích hoạt") : undefined}
              >
                {t("ui.cloud.portal", "Cổng khách hàng")}
              </Btn>
            }
            className="mb-4"
          />
          {portalError && (
            <Notice tone="danger" icon={XCircleIcon} className="mb-3">
              {portalError}
            </Notice>
          )}
          <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[auto,1fr,auto,1fr]">
            <dt className={ui.muted}>{t("ui.cloud.customer", "Khách hàng")}</dt>
            <dd className={cx("font-semibold", ui.text)}>{cloud.customer?.name || "—"}</dd>
            <dt className={ui.muted}>{t("ui.cloud.last_online", "Xác thực online lần cuối")}</dt>
            <dd className={ui.text}>
              {fmtDateTime(cloud.lastOnlineAt)}
              {cloud.offline && !cloud.offline.requireOnline && cloud.offline.daysLeft != null && (
                <span className={cx("ml-1", ui.muted)}>
                  ({t("ui.cloud.offline_days_left", "còn dùng ngoại tuyến {{days}} ngày", { days: cloud.offline.daysLeft })})
                </span>
              )}
            </dd>
            <dt className={ui.muted}>{t("ui.cloud.phones", "Điện thoại giám định")}</dt>
            <dd className={ui.text}>
              {t("ui.cloud.phones_value", "{{connected}} đang kết nối · tối đa {{max}} máy dùng chung", {
                connected: (cloud.phones || []).filter((p) => p.connected).length,
                max: cloud.maxPhones ?? "—",
              })}
            </dd>
            <dt className={ui.muted}>{t("ui.cloud.server_link", "Kết nối máy chủ")}</dt>
            <dd>
              {cloud.connected ? (
                <Pill tone="green" dot>{t("ui.cloud.connected", "Đã kết nối")}</Pill>
              ) : (
                <Pill tone="amber" dot>{t("ui.cloud.not_connected_short", "Chưa kết nối máy chủ")}</Pill>
              )}
            </dd>
          </dl>
        </Card>
      )}

      {/* Form kích hoạt (chưa có license / đổi key) */}
      {showActivationForm && (
        <Card padded={false} className="p-5">
          <div className="mb-4 flex items-start gap-3">
            <div
              className={cx(
                "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
                isActivated ? "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300" : "bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-300"
              )}
            >
              {isActivated ? <KeyIcon className="h-5 w-5" aria-hidden="true" /> : <ShieldExclamationIcon className="h-5 w-5" aria-hidden="true" />}
            </div>
            <div>
              <h2 className={cx("text-base font-semibold", ui.text)}>
                {isActivated ? t("license_activation.change_license_key") : t("license_activation.title")}
              </h2>
              <p className={cx("text-sm", ui.muted)}>
                {isActivated ? t("dashboard.update_package_desc") : t("license_activation.enter_license_key")}
              </p>
            </div>
          </div>
          <LicenseActivationForm
            id="license-page-key"
            autoFocus
            disabled={showSuccess}
            onSuccess={handleActivated}
            onCancel={isActivated ? handleCancelChange : undefined}
          />
          <p className={cx("mt-4 text-sm", ui.muted)}>
            {t("license_activation.no_license_key")}{" "}
            <a href={SUPPORT_PHONE_TEL} className="font-semibold text-blue-600 hover:underline dark:text-blue-400">
              {SUPPORT_PHONE}
            </a>
            {" · "}
            <a href={WEBSITE_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-blue-600 hover:underline dark:text-blue-400">
              {t("license_activation.contact_purchase_license")}
            </a>
          </p>
        </Card>
      )}

      {/* Tính năng theo gói */}
      <Card padded={false} className="p-5">
        <SectionTitle
          title={t("ui.license.plans_title", "Tính năng theo gói")}
          description={t("ui.license.plans_desc", "Tính năng bị khoá sẽ mở khi nâng lên gói tương ứng.")}
          className="mb-4"
        />
        <div className="grid gap-3 md:grid-cols-3">
          {PLAN_TIERS.map((tier) => {
            const isCurrent = currentTier === tier;
            return (
              <div
                key={tier}
                className={cx(
                  "rounded-lg border p-4",
                  isCurrent ? "border-blue-500 ring-1 ring-blue-500 dark:border-blue-400 dark:ring-blue-400" : "border-slate-200 dark:border-slate-700"
                )}
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <b className={ui.text}>{tierLabel(t, tier)}</b>
                  {isCurrent && <Pill tone="blue">{t("ui.license.in_use", "Đang dùng")}</Pill>}
                </div>
                <ul className="flex flex-col gap-1.5 text-sm">
                  {planFeatures.map((f) => {
                    const has = tier >= f.tier;
                    return (
                      <li key={f.key} className={cx("flex items-start gap-2", has ? ui.text : "text-slate-400 dark:text-slate-500")}>
                        {has ? (
                          <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        ) : (
                          <MinusIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {f.label}
                          {!has && <span className="sr-only"> ({t("ui.license.not_included", "không có")})</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Vùng nguy hiểm */}
      {isActivated && (
        <section
          aria-labelledby="lic-danger"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-white p-5 dark:border-red-900 dark:bg-slate-800"
        >
          <div className="min-w-[240px] flex-1">
            <h2 id="lic-danger" className="text-[15px] font-semibold text-red-700 dark:text-red-300">
              {t("ui.license.danger_title", "Huỷ kích hoạt trên máy này")}
            </h2>
            <p className={cx("mt-0.5 text-sm", ui.muted)}>
              {t("ui.license.danger_desc", "Giải phóng license để dùng trên máy khác. Các chức năng quản lý sẽ bị khoá cho tới khi kích hoạt lại.")}
            </p>
          </div>
          <Btn variant="danger-outline" icon={TrashIcon} onClick={() => setConfirmRevoke(true)} disabled={activating}>
            {t("ui.license.revoke", "Huỷ kích hoạt…")}
          </Btn>
        </section>
      )}

      <ConfirmDialog
        open={confirmRevoke}
        title={t("dashboard.confirm_revoke_title")}
        description={t("dashboard.confirm_revoke_desc")}
        note={t("dashboard.confirm_revoke_note")}
        cancelLabel={t("dashboard.confirm_revoke_no")}
        confirmLabel={t("dashboard.confirm_revoke_yes")}
        onCancel={closeConfirm}
        onConfirm={handleRevokeKey}
        loading={activating}
      />
    </div>
  );
}
