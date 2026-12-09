import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSelector } from "react-redux";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRightIcon,
  CheckCircleIcon,
  CheckIcon,
  ComputerDesktopIcon,
  LockClosedIcon,
  MusicalNoteIcon,
  ShieldCheckIcon,
  ShieldExclamationIcon,
  SparklesIcon,
  BoltIcon,
} from "@heroicons/react/24/outline";
import { usePackageAccess, PACKAGE_TIERS } from "../../components/FeatureLock";
import { Card, Pill, SectionTitle, cx, ui } from "../../components/ui";
import { SUPPORT_PHONE, SUPPORT_PHONE_TEL } from "../../common/contact";
import LicenseActivationForm, { Notice } from "../LicenseActivation/LicenseActivationForm";
import { fmtDate, tierLabel } from "../LicenseActivation/licenseUtils";

const COMPETITION_PATH = "/management/general-setting/competition-management";

/**
 * Bàn điều khiển: mở bảng điểm, quy trình tổ chức giải, trạng thái license.
 * Lưu ý: các route /bang-diem/* cần matchData trong location.state → không điều hướng thẳng,
 * mà dẫn tới "Giải & nội dung" để chọn trận rồi bấm vào trận.
 */
export default function Dashboard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { hasAccess } = usePackageAccess();
  const [successMsg, setSuccessMsg] = useState(false);
  const successTimer = useRef(null);

  const { valid, revoked, daysRemaining, expirationDate, packageName } = useSelector((state) => state.license);
  const isActivated = valid && !revoked;

  useEffect(() => () => clearTimeout(successTimer.current), []);

  const handleActivated = () => {
    setSuccessMsg(true);
    clearTimeout(successTimer.current);
    successTimer.current = setTimeout(() => setSuccessMsg(false), 3000);
  };

  /* ---------------- Mở bảng điểm ---------------- */
  const launchers = [
    {
      key: "doikhang",
      title: t("dashboard.features.doikhang_board.title"),
      desc: t("ui.dashboard.launch_doikhang_desc", "Chấm điểm 2 giáp, hiệp, nhắc nhở, cảnh cáo"),
      icon: BoltIcon,
      tone: "text-red-600 bg-red-50 dark:text-red-300 dark:bg-red-950/50",
      requiredTier: PACKAGE_TIERS.BASIC,
      featureKey: "/bang-diem/doi-khang",
    },
    {
      key: "quyen",
      title: t("dashboard.features.quyen_board.title"),
      desc: t("ui.dashboard.launch_quyen_desc", "Đơn / song / tự vệ / đa luyện"),
      icon: SparklesIcon,
      tone: "text-amber-700 bg-amber-50 dark:text-amber-300 dark:bg-amber-950/50",
      requiredTier: PACKAGE_TIERS.BASIC,
      featureKey: "/bang-diem/quyen",
    },
    {
      key: "vonhac",
      title: t("dashboard.features.vonhac_board.title"),
      desc: t("ui.dashboard.launch_vonhac_desc", "Chấm theo nhóm tiêu chí, có trọng số"),
      icon: MusicalNoteIcon,
      tone: "text-violet-700 bg-violet-50 dark:text-violet-300 dark:bg-violet-950/50",
      requiredTier: PACKAGE_TIERS.ADVANCED,
      featureKey: "/bang-diem/vo-nhac",
    },
    {
      key: "secondary",
      title: t("dashboard.features.secondary_display.title"),
      desc: t("ui.dashboard.launch_secondary_desc", "Chiếu lên TV / máy chiếu – mở bằng F2 trong bảng điểm"),
      icon: ComputerDesktopIcon,
      tone: "text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/50",
      requiredTier: PACKAGE_TIERS.ADVANCED,
      featureKey: "/secondary-display",
    },
  ];

  /* ---------------- Quy trình tổ chức giải ---------------- */
  const steps = [
    {
      key: "license",
      title: t("ui.dashboard.step_license", "Kích hoạt license"),
      desc: t("ui.dashboard.step_license_desc", "Nhập key, kiểm tra gói đang dùng."),
      to: "/license-activation",
      done: isActivated,
    },
    {
      key: "config",
      title: t("ui.dashboard.step_config", "Cấu hình thi đấu"),
      desc: t("ui.dashboard.step_config_desc", "Thông tin giải, logo, hệ điểm, số giám định."),
      to: "/management/general-setting/config-system",
    },
    {
      key: "competition",
      title: t("ui.dashboard.step_competition", "Giải & nội dung"),
      desc: t("ui.dashboard.step_competition_desc", "Nhập danh sách từ Excel, phân trọng tài."),
      to: COMPETITION_PATH,
    },
    {
      key: "connect",
      title: t("ui.dashboard.step_connect", "Kết nối giám định"),
      desc: t("ui.dashboard.step_connect_desc", "Giám định quét QR, duyệt và xếp vị trí."),
      to: "/management/connect",
    },
    {
      key: "match",
      title: t("ui.dashboard.step_match", "Vào trận"),
      desc: t("ui.dashboard.step_match_desc", "Chọn nội dung, mở danh sách trận, bấm vào trận."),
      to: COMPETITION_PATH,
    },
  ];

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      {/* Kích hoạt license */}
      {successMsg && (
        <Notice tone="success" icon={CheckCircleIcon}>
          {t("dashboard.activation_success_msg")}
        </Notice>
      )}

      {isActivated ? (
        <div className={cx(ui.card, "flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm")}>
          <span className="inline-flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
            <ShieldCheckIcon className="h-5 w-5" aria-hidden="true" />
            {t("dashboard.system_activated")}
          </span>
          <span className={ui.muted}>
            {t("dashboard.package")}: <b className={ui.text}>{packageName || "—"}</b>
          </span>
          {expirationDate && (
            <span className={ui.muted}>
              {t("dashboard.expired_on")}: <b className={ui.text}>{fmtDate(expirationDate)}</b> {t("dashboard.days_remaining_info", { days: daysRemaining })}
            </span>
          )}
          <Link to="/license-activation" className="ml-auto inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline dark:text-blue-400">
            {t("ui.dashboard.manage_license", "Quản lý license")}
            <ArrowRightIcon className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <Card padded={false} className="p-5" aria-labelledby="dash-activate">
          <div className="mb-4 flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-300">
              <ShieldExclamationIcon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="dash-activate" className={cx("text-base font-semibold", ui.text)}>
                {t("ui.dashboard.activate_title", "Kích hoạt license để bắt đầu")}
              </h2>
              <p className={cx("text-sm", ui.muted)}>{t("dashboard.unlock_features_desc")}</p>
            </div>
          </div>
          <LicenseActivationForm id="dashboard-license-key" onSuccess={handleActivated} />
          <p className={cx("mt-4 text-sm", ui.muted)}>
            {t("dashboard.no_code_contact_support")}
            <a href={SUPPORT_PHONE_TEL} className="font-semibold text-blue-600 hover:underline dark:text-blue-400">
              {SUPPORT_PHONE}
            </a>
          </p>
        </Card>
      )}

      {/* Mở bảng điểm */}
      <section aria-labelledby="dash-launch">
        <SectionTitle
          title={<span id="dash-launch">{t("ui.dashboard.launch_title", "Mở bảng điểm")}</span>}
          description={t("ui.dashboard.launch_desc", "Chọn nội dung và trận trong “Giải & nội dung”, rồi bấm vào trận để mở bảng điểm.")}
          className="mb-3"
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {launchers.map((l) => {
            const tierLocked = !hasAccess(l.requiredTier, l.featureKey);
            const locked = !isActivated || tierLocked;
            const lockText = !isActivated
              ? t("ui.dashboard.need_activation", "Cần kích hoạt")
              : `${t("dashboard.package")} ${tierLabel(t, l.requiredTier)}`;
            const Icon = l.icon;
            return (
              <button
                key={l.key}
                type="button"
                onClick={() => navigate(locked ? "/license-activation" : COMPETITION_PATH)}
                className={cx(
                  ui.card,
                  "group flex flex-col gap-2 p-4 text-left transition-colors hover:border-blue-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 dark:hover:border-blue-500"
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className={cx("inline-flex h-9 w-9 items-center justify-center rounded-lg", locked ? "bg-slate-100 text-slate-400 dark:bg-slate-700 dark:text-slate-400" : l.tone)}>
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  {locked && (
                    <Pill tone={tierLocked && isActivated ? "purple" : "slate"}>
                      <LockClosedIcon className="h-3.5 w-3.5" aria-hidden="true" />
                      {lockText}
                    </Pill>
                  )}
                </span>
                <b className={cx("text-base", locked ? ui.muted : ui.text)}>{l.title}</b>
                <span className={cx("text-sm", ui.muted)}>{l.desc}</span>
                <span className="mt-auto inline-flex items-center gap-1 text-sm font-semibold text-blue-600 dark:text-blue-400">
                  {locked
                    ? !isActivated
                      ? t("ui.dashboard.go_activate", "Kích hoạt")
                      : t("ui.dashboard.see_plans", "Xem gói")
                    : t("ui.dashboard.choose_match", "Chọn trận")}
                  <ArrowRightIcon className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Quy trình tổ chức giải */}
      <Card padded={false} className="p-5" aria-labelledby="dash-flow">
        <SectionTitle
          title={<span id="dash-flow">{t("ui.dashboard.flow_title", "Quy trình tổ chức giải")}</span>}
          actions={
            <Link to="/user-guide" className="text-sm font-semibold text-blue-600 hover:underline dark:text-blue-400">
              {t("ui.dashboard.see_guide", "Xem hướng dẫn")}
            </Link>
          }
          className="mb-4"
        />
        <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {steps.map((s, i) => (
            <li key={s.key}>
              <Link
                to={s.to}
                className={cx(
                  "flex h-full flex-col gap-1.5 rounded-lg border p-3 transition-colors hover:border-blue-400 dark:hover:border-blue-500",
                  s.done ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/30" : "border-slate-200 dark:border-slate-700"
                )}
              >
                <span className="flex items-center gap-2">
                  <span
                    className={cx(
                      "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                      s.done ? "bg-emerald-600 text-white" : "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                    )}
                  >
                    {s.done ? <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
                  </span>
                  <b className={cx("text-sm", ui.text)}>{s.title}</b>
                </span>
                <span className={cx("text-[13px]", ui.muted)}>{s.desc}</span>
                {s.done && <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{t("ui.dashboard.step_done", "Đã xong")}</span>}
              </Link>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
