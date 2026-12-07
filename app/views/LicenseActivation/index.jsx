import React, { useState, useEffect, useRef, useCallback } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { WifiIcon, ShieldExclamationIcon } from "@heroicons/react/24/outline";
import {
  checkLicenseStatus,
  setLicenseStatus,
  clearErrors,
  revokeDeviceLicense,
} from "../../config/redux/controller/licenseSlice";
import { getPackageTier } from "../../components/FeatureLock";
import { Btn, Card, InfoList, Kbd, PageHeader, ProgressBar, StatusChip, WithReason, WsDialog, cx, ui } from "../../components/ui";
import { PORTAL_LOGIN_URL, SUPPORT_PHONE, SUPPORT_PHONE_TEL, WEBSITE_URL } from "../../common/contact";
import MachineInfoCard from "./MachineInfoCard";
import LicenseActivationForm from "./LicenseActivationForm";
import LicenseStatusLines from "./LicenseStatusLines";
import { PLAN_TIERS, fmtDate, getPlanFeatures, maskKey, remainingPercent, tierLabel } from "./licenseUtils";
import { cloudApi, fmtDateTime, openCustomerPortal } from "../../common/cloudApi";
import { IS_MAS } from '../../common/storeBuild';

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
    const result = await dispatch(revokeDeviceLicense());
    setConfirmRevoke(false);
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
  // Figma S3b "Đã mở khoá": phần gói hiện tại thêm so với gói Cơ bản (gói Cơ bản → liệt kê tính năng cơ bản)
  const tierIdx = currentTier ? PLAN_TIERS.indexOf(currentTier) : -1;
  const unlocked = planFeatures.filter((f) => {
    const i = PLAN_TIERS.indexOf(f.tier);
    return tierIdx === 0 ? i === 0 : i > 0 && i <= tierIdx;
  });

  const phonesOnline = (cloud?.phones || []).filter((p) => p.connected).length;
  const nearExpiry = daysRemaining != null && daysRemaining <= 30;

  // Chuẩn ERP / Figma M10 · S3c: mỗi sự cố một dòng "nguyên nhân · cần làm gì" + nút xử lý
  const focusKeyInput = () => {
    const el = document.getElementById("license-page-key");
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.focus();
  };
  const offlineDays = cloud?.offline && !cloud.offline.requireOnline ? cloud.offline.daysLeft : null;
  const serverDown = isActivated && !requireOnline && !deviceRemoved && cloud?.license && (!cloud.connected || !!cloud.lastHeartbeatError);
  const statusLines = [
    lockedFrom && !isActivated && !showSuccess && {
      key: "locked",
      tone: "warning",
      title: t("ui.license.locked_from", { name: lockedFrom, defaultValue: "Cần kích hoạt để dùng {{name}}" }),
      hint: t("ui.license.locked_from_desc", "Nhập mã bản quyền bên dưới. Mục này mở ngay sau khi kích hoạt xong."),
      actions: [{ key: "focus", label: t("ui.license.enter_key", "Nhập mã"), onClick: focusKeyInput }],
    },
    revokeMsg && {
      key: "revoke",
      tone: revokeMsg.success ? "success" : "danger",
      title: String(revokeMsg.text),
      hint: revokeMsg.success ? t("ui.license.revoked_hint", "Lượt máy đã được trả lại. Nhập mã để kích hoạt lại khi cần.") : t("ui.license.revoke_fail_hint", "Kiểm tra internet rồi thử lại."),
    },
    requireOnline && {
      key: "online",
      tone: "danger",
      icon: WifiIcon,
      title: t("ui.cloud.require_online", "Cần kết nối internet để xác thực bản quyền"),
      hint:
        cloud?.offline?.reason === "CLOCK_ROLLBACK"
          ? t("ui.license.require_online_clock", "Đồng hồ máy bị chỉnh lùi. Chỉnh lại ngày giờ, kết nối internet rồi bấm Kiểm tra lại.")
          : t("ui.cloud.require_online_desc", "Máy đã dùng ngoại tuyến quá lâu hoặc đồng hồ máy bị chỉnh lùi. Hãy kết nối internet rồi bấm Kiểm tra lại."),
      // Một nút chính cho trạng thái "cần xác thực lại"
      actions: [{ key: "recheck", label: t("ui.cloud.recheck", "Kiểm tra lại"), variant: "primary", loading: rechecking, onClick: handleRecheckOnline }],
    },
    deviceRemoved && {
      key: "removed",
      tone: "danger",
      icon: ShieldExclamationIcon,
      title: t("ui.cloud.device_removed_title", "Máy này đã bị gỡ khỏi bản quyền"),
      hint: t("ui.cloud.device_removed_desc", "Bản quyền trên máy chủ không còn gắn với máy này. Dữ liệu giải đấu vẫn được giữ nguyên – vui lòng nhập lại mã để kích hoạt."),
      actions: [{ key: "focus", label: t("ui.license.reenter_key", "Nhập lại mã"), onClick: focusKeyInput }],
    },
    serverDown && {
      key: "server",
      tone: "warning",
      icon: WifiIcon,
      title: !cloud.connected
        ? t("ui.license.server_not_connected", "Chưa kết nối máy chủ bản quyền")
        : t("ui.license.server_unreachable", "Không liên lạc được máy chủ bản quyền"),
      hint: [
        offlineDays != null ? t("ui.license.offline_days", { days: offlineDays, defaultValue: "Vẫn dùng ngoại tuyến được thêm {{days}} ngày." }) : null,
        t("ui.license.server_hint", "Kiểm tra internet rồi bấm Xác thực lại. Cổng khách hàng và sao lưu đám mây tạm khoá."),
      ]
        .filter(Boolean)
        .join(" "),
      actions: [{ key: "verify", label: t("ui.license.verify_again", "Xác thực lại"), variant: "primary", loading: rechecking || loading, onClick: handleRecheckOnline }],
    },
    isActivated && nearExpiry && daysRemaining > 0 && {
      key: "expiry",
      tone: daysRemaining <= 7 ? "danger" : "warning",
      title: t("ui.license.expiry_soon", { days: daysRemaining, date: fmtDate(expirationDate), defaultValue: "Bản quyền chỉ còn {{days}} ngày (đến {{date}})" }),
      hint: IS_MAS
        ? t("ui.license.expiry_hint_mas", "Liên hệ quản trị viên đơn vị trước ngày hết hạn để không bị khoá giữa giải.")
        : t("ui.license.expiry_hint", { phone: SUPPORT_PHONE, defaultValue: "Gia hạn trước khi hết hạn để không bị khoá giữa giải. Gọi {{phone}} hoặc liên hệ đại lý." }),
      actions: IS_MAS ? [] : [{ key: "renew", label: t("ui.license.contact_renew", "Liên hệ gia hạn"), onClick: () => navigate("/about-us") }],
    },
    portalError && {
      key: "portal",
      tone: "danger",
      title: portalError,
      hint: t("ui.license.portal_hint", "Kiểm tra internet rồi thử lại."),
      actions: [{ key: "retry", label: t("ui.license.retry", "Thử lại"), loading: portalLoading, onClick: handleOpenPortal }],
    },
  ].filter(Boolean);
  // Một nút chính mỗi trạng thái: có sự cố mang nút chính → nút "Cổng khách hàng" trên đầu trang là nút phụ
  const lineHasPrimary = statusLines.some((l) => l.actions?.some((a) => a.variant === "primary"));
  const portalPrimary = isActivated && cloud?.connected && !lineHasPrimary && !showActivationForm;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        className="!mb-0"
        eyebrow={t("ui.nav.group_prepare", "Chuẩn bị giải")}
        title={t("ui.license.page_title", "License & gói")}
        actions={
          <>
            {cloud?.license && (
              // Chuẩn ERP: nút khoá có lý do (tooltip)
              <WithReason reason={!cloud.connected ? t("ui.cloud.portal_need_online", "Cần internet và bản quyền đã kích hoạt") : null}>
                <Btn
                  variant={portalPrimary ? "primary" : "secondary"}
                  onClick={handleOpenPortal}
                  loading={portalLoading}
                  disabled={!cloud.connected}
                  className={!cloud.connected ? "pointer-events-none" : ""}
                >
                  {t("ui.cloud.portal", "Cổng khách hàng")}
                </Btn>
              </WithReason>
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
      <LicenseStatusLines lines={statusLines} />
      {/* Figma M10: Gói đang dùng · Tài khoản khách hàng (2 cột) */}
      {((isActivated && currentLicenseKey) || cloud?.license) && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {isActivated && currentLicenseKey && (
            <Card aria-labelledby="lic-current" className="!p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h2 id="lic-current" className={cx("text-base font-semibold", ui.text)}>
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
              <InfoList
                className="mt-3"
                rows={[
                  { key: "key", label: t("license_status.license_key"), value: maskKey(currentLicenseKey), mono: true, title: t("ui.license.key_masked", "Mã đã được che bớt") },
                  cloud?.maxComputers != null && {
                    key: "pc",
                    label: t("ui.license.computers", "Số máy được dùng"),
                    value: t("ui.license.max_n", "tối đa {{n}}", { n: cloud.maxComputers }),
                  },
                  cloud?.maxPhones != null && {
                    key: "ph",
                    label: t("ui.cloud.phones", "Điện thoại giám định"),
                    value: t("ui.license.max_n", "tối đa {{n}}", { n: cloud.maxPhones }),
                  },
                  activationDate && { key: "act", label: t("license_status.activation_date"), value: fmtDate(activationDate) },
                  online !== undefined && {
                    key: "chk",
                    label: t("license_status.check_status"),
                    value: online ? t("license_status.checked_online") : t("license_status.checked_offline"),
                  },
                ]}
              />
              <div className="mt-4 flex flex-wrap gap-2">
                {/* Chuẩn ERP: một nút chính mỗi trạng thái – gia hạn là nút phụ (nút chính: Cổng khách hàng / xử lý sự cố) */}
                {!IS_MAS && (
                  <Btn onClick={() => navigate("/about-us")} title={t("ui.license.renew_hint", { phone: SUPPORT_PHONE, defaultValue: "Liên hệ nhà cung cấp hoặc gọi {{phone}} để gia hạn, nâng gói" })}>
                    {t("ui.license.renew", "Gia hạn / nâng gói")}
                  </Btn>
                )}
                <Btn variant="ghost" onClick={handleChangeKey} disabled={showActivationForm}>
                  {t("ui.license.change_key", "Nhập key khác")}
                </Btn>
              </div>
            </Card>
          )}

          {cloud?.license && (
            <Card aria-labelledby="lic-cloud" className="!p-5">
              <h2 id="lic-cloud" className={cx("text-base font-semibold", ui.text)}>
                {t("ui.cloud.account_title", "Tài khoản khách hàng")}
              </h2>
              <p className={cx("mt-1 text-sm", ui.muted)}>
                {t("ui.cloud.account_desc", "Quản lý máy, điện thoại giám định và bản sao lưu trên cổng khách hàng.")}
              </p>
              <InfoList
                className="mt-3"
                rows={[
                  { key: "cus", label: t("ui.cloud.customer", "Khách hàng"), value: <span className="break-words">{cloud.customer?.name || "—"}</span> },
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

      {/* Form kích hoạt (chưa có license / đổi key) – Figma S3a */}
      {showActivationForm && (
        <Card className="!p-6" aria-labelledby="lic-activate-title">
          {!isActivated && (
            <span className={cx("inline-flex items-center gap-1.5 text-sm", ui.text)}>
              <span className="h-2 w-2 rounded-full bg-status-warning" aria-hidden="true" />
              {t("ui.about.not_activated", "Chưa kích hoạt")}
            </span>
          )}
          <h2 id="lic-activate-title" className={cx("mt-2 text-base font-semibold", ui.text)}>
            {isActivated ? t("license_activation.change_license_key") : t("ui.license.activate_title", "Kích hoạt DigiSports trên máy này")}
          </h2>
          <p className={cx("mb-4 mt-2 text-sm", ui.muted)}>
            {isActivated
              ? t("dashboard.update_package_desc")
              : t("ui.license.activate_desc", "Mã bản quyền có trong email xác nhận đơn hàng và trên cổng khách hàng › Bản quyền.")}
          </p>
          <LicenseActivationForm
            id="license-page-key"
            layout="stacked"
            autoFocus
            disabled={showSuccess}
            onSuccess={handleActivated}
            onCancel={isActivated ? handleCancelChange : undefined}
            extraActions={
              !isActivated && (
                <Btn
                  type="button"
                  onClick={() => (window.electron?.openExternal ? window.electron.openExternal(PORTAL_LOGIN_URL) : window.open(PORTAL_LOGIN_URL, "_blank", "noopener,noreferrer"))}
                >
                  {t("ui.license.open_portal", "Mở cổng khách hàng")}
                </Btn>
              )
            }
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
        <h2 className={cx("text-base font-semibold", ui.text)}>{t("ui.license.plans_title", "Tính năng theo gói")}</h2>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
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
                  {/* Tính năng có / không: gói cao hơn gói đang dùng ghi rõ cần nâng gói */}
                  {currentTier && idx > tierIdx && <StatusChip tone="neutral">{t("ui.license.need_upgrade", "Cần nâng gói")}</StatusChip>}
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
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-danger bg-ws-surface px-5 py-4"
        >
          <div className="min-w-[240px] flex-1">
            <h2 id="lic-danger" className={cx("text-sm font-medium", ui.text)}>
              {t("ui.license.danger_title", "Huỷ kích hoạt trên máy này")}
            </h2>
            <p className={cx("mt-0.5 text-sm", ui.muted)}>
              {t("ui.license.danger_desc", "Giải phóng license để dùng trên máy khác. Các chức năng quản lý sẽ bị khoá cho tới khi kích hoạt lại.")}
            </p>
          </div>
          <WithReason reason={activating ? t("ui.license.busy", "Đang xử lý bản quyền – đợi xong rồi thử lại") : null}>
            <Btn variant="danger-outline" onClick={() => setConfirmRevoke(true)} disabled={activating} className={activating ? "pointer-events-none" : ""}>
              {t("ui.license.revoke", "Huỷ kích hoạt…")}
            </Btn>
          </WithReason>
        </section>
      )}

      {/* Figma S3a: mã máy · phiên bản · hệ điều hành để gửi bộ phận hỗ trợ */}
      <MachineInfoCard />

      {/* Figma S3d: hỏi lại trước khi huỷ kích hoạt – nút an toàn "Giữ kích hoạt" là nút chính */}
      <WsDialog
        open={confirmRevoke}
        onClose={closeConfirm}
        width={500}
        title={<span className="text-status-danger">{t("dashboard.confirm_revoke_title", "Huỷ kích hoạt trên máy này?")}</span>}
        description={t("ui.license.revoke_desc", {
          key: maskKey(currentLicenseKey) || "—",
          defaultValue: "Mã {{key}} sẽ được trả lại 1 lượt máy để dùng trên máy khác.",
        })}
        footer={
          <>
            <span className="mr-auto">
              <WithReason reason={cloud && cloud.connected === false ? t("ui.license.revoke_need_online", "Cần internet để trả lượt máy về máy chủ bản quyền") : null}>
                <Btn
                  variant="danger-outline"
                  onClick={handleRevokeKey}
                  loading={activating}
                  disabled={cloud && cloud.connected === false}
                  className={cloud && cloud.connected === false ? "pointer-events-none" : ""}
                  data-testid="revoke-confirm"
                >
                  {t("dashboard.confirm_revoke_yes", "Huỷ kích hoạt")}
                </Btn>
              </WithReason>
            </span>
            <Btn variant="primary" onClick={closeConfirm} autoFocus>
              {t("dashboard.confirm_revoke_no", "Giữ kích hoạt")}
              <span aria-hidden="true">
                <Kbd className="border-ws-on-primary text-ws-on-primary">Esc</Kbd>
              </span>
            </Btn>
          </>
        }
      >
        <ul className={cx("flex flex-col gap-2 text-sm", ui.text)}>
          <li>· {t("ui.license.revoke_keep", "Dữ liệu giải, trọng tài và cấu hình vẫn giữ trên máy này")}</li>
          <li>· {t("ui.license.revoke_lock", "Bảng điểm, kết nối giám định và sao lưu đám mây khoá cho đến khi kích hoạt lại")}</li>
          <li>· {t("ui.license.revoke_phones", "Điện thoại giám định đang kết nối sẽ bị ngắt")}</li>
          <li>· {t("ui.license.revoke_slot", "Mã bản quyền được trả 1 lượt máy – kích hoạt lại trên máy này cũng tốn 1 lượt")}</li>
        </ul>
        {cloud && cloud.connected === false && (
          <p className="mt-3 border-l-4 border-l-status-danger bg-red-50 px-3 py-2 text-sm text-red-900 dark:bg-red-950/40 dark:text-red-100" role="note">
            {t("ui.license.revoke_need_online_long", "Máy đang không kết nối máy chủ bản quyền. Kết nối internet rồi thử lại để lượt máy được trả về.")}
          </p>
        )}
      </WsDialog>

      {/* Figma S3b: kích hoạt xong – không tự chuyển trang, người dùng đọc rồi tự chọn */}
      <WsDialog
        open={showSuccess && isActivated}
        onClose={() => setShowSuccess(false)}
        width={468}
        title={t("ui.license.activated_title", { name: tierLabel(t, currentTier), defaultValue: "Đã kích hoạt gói {{name}}" })}
        description={t("ui.license.activated_until", {
          date: expirationDate ? fmtDate(expirationDate) : "—",
          defaultValue: "Bản quyền có hiệu lực đến {{date}} trên máy này.",
        })}
        footer={
          <>
            <Btn onClick={() => setShowSuccess(false)}>{t("ui.license.view_license", "Xem License & gói")}</Btn>
            <Btn variant="primary" onClick={() => navigate(lockedPath || "/")} data-testid="license-go-home" autoFocus>
              {t("ui.license.go_home", "Về Tổng quan")}
              <span aria-hidden="true">
                <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>
              </span>
            </Btn>
          </>
        }
      >
        <div className="rounded-lg bg-ws-subtle px-3.5 py-1">
          <InfoList
            rows={[
              cloud?.customer?.name && { key: "cus", label: t("ui.cloud.customer", "Khách hàng"), value: cloud.customer.name },
              { key: "key", label: t("ui.license.key_label", "Mã bản quyền"), value: maskKey(currentLicenseKey) || "—", mono: true },
              cloud?.maxComputers != null && {
                key: "pc",
                label: t("ui.license.computers", "Số máy được dùng"),
                value: t("ui.license.max_n", "tối đa {{n}}", { n: cloud.maxComputers }),
              },
              cloud?.maxPhones != null && {
                key: "ph",
                label: t("ui.cloud.phones", "Điện thoại giám định"),
                value: t("ui.license.max_n", "tối đa {{n}}", { n: cloud.maxPhones }),
              },
            ]}
          />
        </div>
        {unlocked.length > 0 && (
          <div className="mt-4">
            <p className={cx("text-sm font-medium", ui.text)}>{t("ui.license.unlocked", "Đã mở khoá")}</p>
            <ul className={cx("mt-2 flex flex-col gap-1.5 text-sm", ui.text)}>
              {unlocked.map((f) => (
                <li key={f.key}>· {f.label}</li>
              ))}
            </ul>
          </div>
        )}
      </WsDialog>
    </div>
  );
}
