import React, { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { CheckIcon, ClipboardDocumentIcon, EnvelopeIcon, GlobeAltIcon, PhoneIcon } from "@heroicons/react/24/outline";
import { Btn, Card, Pill, SectionTitle, cx, ui } from "../../components/ui";
import logoLight from "../../assets/logo_nhacvb_light.png";
import logoDark from "../../assets/logo_nhacvb_dark.png";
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

const linkCls = "font-semibold text-blue-600 hover:underline dark:text-blue-400";

const QrCard = ({ img, alt, title, desc, children }) => (
  <Card padded={false} className="flex flex-col items-center gap-2 p-5 text-center">
    <div className="rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-600">
      <img src={img} alt={alt} className="h-36 w-36 object-contain" />
    </div>
    <b className={cx("mt-1 text-[15px]", ui.text)}>{title}</b>
    <span className={cx("text-sm", ui.muted)}>{desc}</span>
    <div className="mt-auto pt-1 text-sm">{children}</div>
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
      value: connected ? t("ui.about.server_online", "Đang kết nối") : t("ui.about.server_offline", "Mất kết nối"),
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
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      {/* Sản phẩm */}
      <Card padded={false} className="flex flex-wrap items-center gap-4 p-5" aria-label={t("ui.about.product", "Sản phẩm")}>
        <img src={logoLight} alt="" className="h-12 w-auto dark:hidden" />
        <img src={logoDark} alt="" className="hidden h-12 w-auto dark:block" />
        <div className="min-w-[240px] flex-1">
          <h2 className={cx("text-lg font-bold", ui.text)}>DigiSports</h2>
          <p className={cx("mt-0.5 text-sm", ui.muted)}>{t("about_us.about_description")}</p>
        </div>
        {version && <Pill tone="blue">{t("ui.about.version", "Phiên bản {{version}}", { version })}</Pill>}
      </Card>

      {/* Mã QR */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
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

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Liên hệ */}
        <Card padded={false} className="p-5" aria-labelledby="about-contact">
          <SectionTitle title={<span id="about-contact">{t("ui.about.contact_title", "Liên hệ hỗ trợ")}</span>} className="mb-3" />
          <dl className="flex flex-col gap-3 text-sm">
            <div className="flex items-center gap-3">
              <PhoneIcon className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
              <dt className={cx("w-28 shrink-0", ui.muted)}>{t("about_us.phone_contact")}</dt>
              <dd>
                <a href={SUPPORT_PHONE_TEL} className={linkCls}>
                  {SUPPORT_PHONE}
                </a>
              </dd>
            </div>
            <div className="flex items-center gap-3">
              <EnvelopeIcon className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
              <dt className={cx("w-28 shrink-0", ui.muted)}>{t("about_us.email_contact")}</dt>
              <dd className="min-w-0 break-all">
                <a href={`mailto:${SUPPORT_EMAIL}`} className={linkCls}>
                  {SUPPORT_EMAIL}
                </a>
              </dd>
            </div>
            <div className="flex items-center gap-3">
              <GlobeAltIcon className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
              <dt className={cx("w-28 shrink-0", ui.muted)}>{t("about_us.website")}</dt>
              <dd>
                <a href={WEBSITE_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
                  {WEBSITE_LABEL}
                </a>
              </dd>
            </div>
          </dl>
        </Card>

        {/* Thông tin gửi kèm khi cần hỗ trợ */}
        <Card padded={false} className="p-5" aria-labelledby="about-sys">
          <SectionTitle
            title={<span id="about-sys">{t("ui.about.support_info_title", "Thông tin gửi kèm khi cần hỗ trợ")}</span>}
            actions={
              <Btn size="sm" icon={copied ? CheckIcon : ClipboardDocumentIcon} onClick={handleCopy}>
                {copied ? t("ui.about.copied", "Đã sao chép") : t("ui.about.copy", "Sao chép")}
              </Btn>
            }
            className="mb-3"
          />
          <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1.5 text-sm">
            {supportInfo.map((r) => (
              <React.Fragment key={r.label}>
                <dt className={ui.muted}>{r.label}</dt>
                <dd className={cx("font-medium", ui.text)}>{r.value}</dd>
              </React.Fragment>
            ))}
          </dl>
          <span className="sr-only" aria-live="polite">
            {copied ? t("ui.about.copied", "Đã sao chép") : ""}
          </span>
        </Card>
      </div>
    </div>
  );
}
