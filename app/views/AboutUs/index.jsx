import React, { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { Btn, Card, InfoList, PageHeader, StatusChip, cx, ui } from "../../components/ui";
import { BrandMark, BrandWordmark } from "../../components/Layout/Sidebar";
import qrZalo from "../../assets/zalo.png";
import qrAndroidApp from "../../assets/android_app.png";
import qrWebsite from "../../assets/trangchu.png";
import {
  ANDROID_APK_URL,
  SUPPORT_EMAIL,
  SUPPORT_PHONE,
  SUPPORT_PHONE_TEL,
  WEBSITE_LABEL,
  WEBSITE_URL,
  ZALO_PHONE,
  ZALO_URL,
} from "../../common/contact";
import { maskKey } from "../LicenseActivation/licenseUtils";

const linkCls = "font-medium text-ws-primary hover:underline";

/** Figma M12: mã QR nhỏ bên trái, tiêu đề · mô tả · liên kết bên phải */
const QrCard = ({ img, alt, title, desc, children }) => (
  <Card className="flex items-center gap-3 !p-5">
    <div className="shrink-0 rounded-lg border border-ws-line bg-white p-1.5">
      <img src={img} alt={alt} className="h-[68px] w-[68px] object-contain" />
    </div>
    <div className="min-w-0 flex-1">
      <div className={cx("text-sm font-medium", ui.text)}>{title}</div>
      <div className={cx("mt-0.5 text-sm", ui.muted)}>{desc}</div>
      <div className="mt-1 text-sm">{children}</div>
    </div>
  </Card>
);

export default function AboutUs() {
  const { t } = useTranslation();
  const [version, setVersion] = useState(null);
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef(null);

  const { valid, revoked, packageName, licenseKey } = useSelector((state) => state.license);
  const connected = useSelector((state) => state.socket?.connected);
  const isActivated = valid && !revoked;

  useEffect(() => {
    if (window.electron && window.electron.getCurrentVersion) {
      window.electron
        .getCurrentVersion()
        .then((v) => setVersion(v))
        .catch(() => {});
    }
    return () => clearTimeout(copyTimer.current);
  }, []);

  const supportInfo = [
    { label: t("ui.about.info_version", "Phiên bản"), value: version || "—" },
    { label: t("ui.about.info_os", "Hệ điều hành"), value: navigator.platform || "—" },
    {
      label: t("ui.about.info_license", "Gói"),
      value: isActivated
        ? [packageName || t("ui.about.activated", "Đã kích hoạt"), maskKey(licenseKey)].filter(Boolean).join(" · ")
        : t("ui.about.not_activated", "Chưa kích hoạt"),
    },
    {
      label: t("ui.about.info_server", "Máy chủ"),
      value: connected ? t("ui.about.server_online", "Trực tuyến") : t("ui.about.server_offline", "Mất kết nối"),
    },
  ];

  const handleCopy = async () => {
    const text = supportInfo.map((r) => `${r.label}: ${r.value}`).join("\n");
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (e) {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch (e) {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader className="!mb-0" eyebrow={t("ui.nav.group_system", "Hệ thống")} title={t("ui.about.page_title", "Giới thiệu & liên hệ")} />

      {/* Sản phẩm */}
      <Card className="!px-7 !py-6" aria-label={t("ui.about.product", "Sản phẩm")}>
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-2">
            <BrandMark className="h-9 w-9" />
            <BrandWordmark className="h-[25px] w-[122px]" />
          </span>
          {version && <StatusChip tone="neutral">{t("ui.about.version", "Phiên bản {{version}}", { version })}</StatusChip>}
        </div>
        <p className={cx("mt-3 text-base", ui.text)}>{t("about_us.about_description")}</p>
      </Card>

      {/* Mã QR */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <QrCard img={qrWebsite} alt={t("ui.about.qr_website_alt", "Mã QR website DigiSports")} title={t("dashboard.features.contact_app.product_homepage")} desc={t("dashboard.features.contact_app.homepage_desc")}>
          <a href={WEBSITE_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
            {WEBSITE_LABEL}
          </a>
        </QrCard>
        <QrCard img={qrZalo} alt={t("ui.about.qr_zalo_alt", "Mã QR Zalo hỗ trợ")} title={t("dashboard.features.contact_app.contact_zalo")} desc={t("dashboard.features.contact_app.zalo_desc")}>
          <a href={ZALO_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
            {t("ui.about.zalo_label", "Zalo {{phone}}", { phone: ZALO_PHONE })}
          </a>
        </QrCard>
        <QrCard img={qrAndroidApp} alt={t("ui.about.qr_app_alt", "Mã QR tải app giám định Android")} title={t("dashboard.features.contact_app.download_app")} desc={t("dashboard.features.contact_app.app_desc")}>
          {ANDROID_APK_URL ? (
            <a href={ANDROID_APK_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
              {t("ui.about.download_apk", "Tải file APK")}
            </a>
          ) : (
            <span className={ui.muted}>{t("ui.about.scan_to_download", "Quét mã bằng điện thoại để tải")}</span>
          )}
        </QrCard>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {/* Liên hệ */}
        <Card className="!px-5 !pb-3 !pt-5" aria-labelledby="about-contact">
          <h2 id="about-contact" className={cx("mb-2 text-base font-semibold", ui.text)}>
            {t("ui.about.contact_title", "Liên hệ hỗ trợ")}
          </h2>
          <InfoList
            rows={[
              { key: "ph", label: t("about_us.phone_contact"), value: <a href={SUPPORT_PHONE_TEL} className="hover:underline">{SUPPORT_PHONE}</a> },
              { key: "em", label: t("about_us.email_contact"), value: <a href={`mailto:${SUPPORT_EMAIL}`} className="break-all hover:underline">{SUPPORT_EMAIL}</a> },
              {
                key: "web",
                label: t("about_us.website"),
                value: (
                  <a href={WEBSITE_URL} target="_blank" rel="noopener noreferrer" className="hover:underline">
                    {WEBSITE_LABEL}
                  </a>
                ),
              },
            ]}
          />
        </Card>

        {/* Thông tin gửi kèm khi cần hỗ trợ */}
        <Card className="!px-5 !pb-3 !pt-5" aria-labelledby="about-sys">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 id="about-sys" className={cx("text-base font-semibold", ui.text)}>
              {t("ui.about.support_info_title", "Thông tin gửi kèm khi cần hỗ trợ")}
            </h2>
            <Btn size="sm" onClick={handleCopy}>
              {copied ? t("ui.about.copied", "Đã sao chép") : t("ui.about.copy", "Sao chép")}
            </Btn>
          </div>
          <InfoList rows={supportInfo.map((r, i) => ({ key: String(i), label: r.label, value: r.value, mono: i === 0 }))} />
          <span className="sr-only" aria-live="polite">
            {copied ? t("ui.about.copied", "Đã sao chép") : ""}
          </span>
        </Card>
      </div>
    </div>
  );
}
