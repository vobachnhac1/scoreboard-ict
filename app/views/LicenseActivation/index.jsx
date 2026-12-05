import React, { useState, useEffect, useRef, useCallback } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  CheckCircleIcon,
  ExclamationTriangleIcon,
  WifiIcon,
  KeyIcon,
  ShieldExclamationIcon,
  XCircleIcon,
} from "@heroicons/react/24/outline";
import {
  checkLicenseStatus,
  setLicenseStatus,
  clearErrors,
  revokeDeviceLicense,
} from "../../config/redux/controller/licenseSlice";
import { getPackageTier } from "../../components/FeatureLock";
import { Btn, Card, InfoList, PageHeader, ProgressBar, StatusChip, cx, ui } from "../../components/ui";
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

  const phonesOnline = (cloud?.phones || []).filter((p) => p.connected).length;
  const nearExpiry = daysRemaining != null && daysRemaining <= 30;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        className="!mb-0"
        eyebrow={t("ui.nav.group_prepare", "Chuẩn bị giải")}
        title={t("ui.license.page_title", "License & gói")}
        actions={
          <>
            {cloud?.license && (
              <Btn
                onClick={handleOpenPortal}
                loading={portalLoading}
                disabled={!cloud.connected}
                title={!cloud.connected ? t("ui.cloud.portal_need_online", "Cần internet và bản quyền đã kích hoạt") : undefined}
              >
                {t("ui.cloud.portal", "Cổng khách hàng")}
              </Btn>
            )}
            {isActivated && !requireOnline && (
              // Kiểm tra lại = gửi heartbeat (nhận lệnh/thông báo, phát hiện bị thu hồi/gỡ máy) + kiểm tra lại bản quyền
              <Btn onClick={handleRecheckOnline} loading={loading || rechecking}>
                {loading || rechecking ? t("license_status.checking") : t("ui.cloud.recheck", "Kiểm tra lại")}
              </Btn>
            )}
          </>
        }
      />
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
          <Btn size="sm" className="mt-2" onClick={handleRecheckOnline} loading={rechecking}>
            {t("ui.cloud.recheck", "Kiểm tra lại")}
          </Btn>
        </Notice>
      )}
      {deviceRemoved && (
        <Notice tone="danger" icon={ShieldExclamationIcon} title={t("ui.cloud.device_removed_title", "Máy này đã bị gỡ khỏi bản quyền")}>
          {t("ui.cloud.device_removed_desc", "Bản quyền trên máy chủ không còn gắn với máy này. Dữ liệu giải đấu vẫn được giữ nguyên – vui lòng nhập lại mã để kích hoạt.")}
        </Notice>
      )}
      {portalError && (
        <Notice tone="danger" icon={XCircleIcon}>
          {portalError}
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

      {/* Figma M10: Gói đang dùng · Tài khoản khách hàng (2 cột) */}
      {((isActivated && currentLicenseKey) || cloud?.license) && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {isActivated && currentLicenseKey && (
            <Card aria-labelledby="lic-current" className="!p-5">
              <div className="flex items-start justify-between gap-3">
                <h2 id="lic-current" className={cx("text-xl font-semibold", ui.text)}>
                  {t("ui.license.plan_name", { name: tierLabel(t, currentTier), defaultValue: "Gói {{name}}" })}
                </h2>
                <StatusChip tone="success">{t("ui.license.activated", "Đã kích hoạt")}</StatusChip>
              </div>
              {expirationDate && (
                <p className={cx("mt-1 text-sm", ui.text)}>
                  {t("ui.license.expires_on", "Hết hạn")} {fmtDate(expirationDate)}
                  {" · "}
                  {t("ui.license.days_left", "còn {{days}} ngày", { days: daysRemaining })}
                </p>
              )}
              {pct != null && (
                <ProgressBar
                  value={pct}
                  className="mt-2 max-w-sm"
                  barClassName={nearExpiry ? "bg-status-warning" : "bg-ws-primary"}
                  label={t("ui.license.time_left", "Thời hạn còn lại")}
                />
              )}
              {nearExpiry && daysRemaining > 0 && (
                <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                  {t("license_status.license_expiring_soon")} · {t("license_status.please_renew_license")}
                </p>
              )}
              <InfoList
                className="mt-3"
                rows={[
                  { key: "key", label: t("license_status.license_key"), value: maskKey(currentLicenseKey), mono: true, title: t("ui.license.key_masked", "Mã đã được che bớt") },
                  activationDate && { key: "act", label: t("license_status.activation_date"), value: fmtDate(activationDate) },
                  online !== undefined && {
                    key: "chk",
                    label: t("license_status.check_status"),
                    value: online ? t("license_status.checked_online") : t("license_status.checked_offline"),
                  },
                ]}
              />
              <div className="mt-4 flex flex-wrap gap-2">
                <Btn variant="primary" onClick={() => navigate("/about-us")} title={t("ui.license.renew_hint", { phone: SUPPORT_PHONE, defaultValue: "Liên hệ nhà cung cấp hoặc gọi {{phone}} để gia hạn, nâng gói" })}>
                  {t("ui.license.renew", "Gia hạn / nâng gói")}
                </Btn>
                <Btn onClick={handleChangeKey} disabled={showActivationForm}>
                  {t("ui.license.change_key", "Nhập key khác")}
                </Btn>
              </div>
            </Card>
          )}

          {cloud?.license && (
            <Card aria-labelledby="lic-cloud" className="!p-5">
              <h2 id="lic-cloud" className={cx("text-xl font-semibold", ui.text)}>
                {t("ui.cloud.account_title", "Tài khoản khách hàng")}
              </h2>
              <p className={cx("mt-1 text-sm", ui.muted)}>
                {t("ui.cloud.account_desc", "Quản lý máy, điện thoại giám định và bản sao lưu trên cổng khách hàng.")}
              </p>
              <InfoList
                className="mt-3"
                rows={[
                  { key: "cus", label: t("ui.cloud.customer", "Khách hàng"), value: cloud.customer?.name || "—" },
                  {
                    key: "ph",
                    label: t("ui.cloud.phones", "Điện thoại giám định"),
                    value: t("ui.cloud.phones_value2", "{{connected}} đang kết nối · tối đa {{max}}", { connected: phonesOnline, max: cloud.maxPhones ?? "—" }),
                  },
                  {
                    key: "last",
                    label: t("ui.cloud.last_online", "Xác thực online lần cuối"),
                    value: fmtDateTime(cloud.lastOnlineAt),
                  },
                  cloud.offline && !cloud.offline.requireOnline && cloud.offline.daysLeft != null && {
                    key: "off",
                    label: t("ui.cloud.offline_more", "Dùng ngoại tuyến được thêm"),
                    value: t("ui.cloud.days", "{{days}} ngày", { days: cloud.offline.daysLeft }),
                  },
                  {
                    key: "srv",
                    label: t("ui.cloud.server", "Máy chủ"),
                    value: cloud.connected ? (
                      <StatusChip tone="success">{t("ui.cloud.connected", "Đã kết nối")}</StatusChip>
                    ) : (
                      <StatusChip tone="warning">{t("ui.cloud.not_connected_short", "Chưa kết nối máy chủ")}</StatusChip>
                    ),
                  },
                ]}
              />
            </Card>
          )}
        </div>
      )}

      {/* Form kích hoạt (chưa có license / đổi key) */}
      {showActivationForm && (
        <Card className="!p-5">
          <div className="mb-4 flex items-start gap-3">
            <div
              className={cx(
                "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
                isActivated ? "bg-ws-subtle text-ws-primary" : "bg-ws-subtle text-status-danger"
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
            <a href={SUPPORT_PHONE_TEL} className="font-medium text-ws-primary hover:underline">
              {SUPPORT_PHONE}
            </a>
            {" · "}
            <a href={WEBSITE_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-ws-primary hover:underline">
              {t("license_activation.contact_purchase_license")}
            </a>
          </p>
        </Card>
      )}

      {/* Tính năng theo gói – mỗi gói liệt kê phần thêm so với gói dưới (Figma M10) */}
      <Card className="!p-5">
        <h2 className={cx("text-xl font-semibold", ui.text)}>{t("ui.license.plans_title", "Tính năng theo gói")}</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {PLAN_TIERS.map((tier, idx) => {
            const isCurrent = currentTier === tier;
            const own = planFeatures.filter((f) => f.tier === tier);
            const prev = idx > 0 ? PLAN_TIERS[idx - 1] : null;
            return (
              <div
                key={tier}
                className={cx("rounded-lg border p-4", isCurrent ? "border-2 border-ws-primary" : "border-ws-line")}
                aria-current={isCurrent ? "true" : undefined}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className={cx("text-sm font-medium", ui.text)}>{tierLabel(t, tier)}</span>
                  {isCurrent && <StatusChip tone="info">{t("ui.license.in_use", "Đang dùng")}</StatusChip>}
                </div>
                <ul className={cx("flex flex-col gap-1 text-sm", ui.muted)}>
                  {prev != null && (
                    <li>· {t("ui.license.all_of", { name: tierLabel(t, prev), defaultValue: "Mọi tính năng gói {{name}}" })}</li>
                  )}
                  {own.map((f) => (
                    <li key={f.key}>· {f.label}</li>
                  ))}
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
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-danger bg-ws-surface px-5 py-4"
        >
          <div className="min-w-[240px] flex-1">
            <h2 id="lic-danger" className={cx("text-sm font-medium", ui.text)}>
              {t("ui.license.danger_title", "Huỷ kích hoạt trên máy này")}
            </h2>
            <p className={cx("mt-0.5 text-sm", ui.muted)}>
              {t("ui.license.danger_desc", "Giải phóng license để dùng trên máy khác. Các chức năng quản lý sẽ bị khoá cho tới khi kích hoạt lại.")}
            </p>
          </div>
          <Btn variant="danger-outline" onClick={() => setConfirmRevoke(true)} disabled={activating}>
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
