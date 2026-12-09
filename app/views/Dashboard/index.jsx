import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSelector } from "react-redux";
import { Link, useNavigate } from "react-router-dom";
import { useHotkeys } from "react-hotkeys-hook";
import { CheckCircleIcon, LockClosedIcon } from "@heroicons/react/24/outline";
import { usePackageAccess, PACKAGE_TIERS, getPackageTier } from "../../components/FeatureLock";
import { Btn, Kbd, PageHeader, StatCard, StatusChip, cx, ui } from "../../components/ui";
import { SUPPORT_PHONE, SUPPORT_PHONE_TEL } from "../../common/contact";
import LicenseActivationForm, { Notice } from "../LicenseActivation/LicenseActivationForm";
import LicenseStatusLines from "../LicenseActivation/LicenseStatusLines";
import { tierLabel } from "../LicenseActivation/licenseUtils";
import { IS_MAS } from '../../common/storeBuild';

const COMPETITION_PATH = "/management/general-setting/competition-management";
const API = "http://localhost:6789/api/overview";

/** Số liệu Tổng quan – hỏi lại mỗi 5 giây khi đang mở màn */
const useOverview = () => {
  const [data, setData] = useState(null);
  const load = useCallback(() => {
    fetch(API)
      .then((r) => r.json())
      .then((d) => d?.success && setData(d.data))
      .catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const id = setInterval(load, 5000);
    window.addEventListener("focus", load);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", load);
    };
  }, [load]);
  return data;
};

/** Thẻ khung trắng có tiêu đề (Figma: Quy trình tổ chức giải / Mở bảng điểm) */
const Panel = ({ title, actions, className = "", children, ...rest }) => (
  <section className={cx(ui.card, "flex flex-col px-6 py-5", className)} {...rest}>
    <div className="flex items-center gap-3 pb-3">
      <h2 className="min-w-0 flex-1 text-base font-semibold leading-6 text-ws-text">{title}</h2>
      {actions}
    </div>
    {children}
  </section>
);

/** Một dòng trong "Quy trình tổ chức giải" */
const StepRow = ({ no, title, desc, status, to, locked, first }) => {
  const body = (
    <>
      <span className="w-4 shrink-0 tabular-nums text-sm font-medium text-ws-muted">{no}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm leading-5">
        <span className="truncate font-medium text-ws-text">{title}</span>
        {desc && <span className="truncate text-ws-muted">{desc}</span>}
      </span>
      {locked ? <LockClosedIcon className="h-5 w-5 shrink-0 text-ws-muted" aria-label="Đã khoá" /> : status}
    </>
  );
  const cls = cx("flex items-center gap-4 py-3.5", !first && "border-t border-ws-line", locked && "opacity-55");
  if (locked || !to) return <li className={cls}>{body}</li>;
  return (
    <li className={cx(!first && "border-t border-ws-line")}>
      <Link to={to} className="-mx-2 flex items-center gap-4 rounded-lg px-2 py-3.5 hover:bg-ws-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary">
        {body}
      </Link>
    </li>
  );
};

const daysLeft = (d) => {
  if (!d) return null;
  const ms = new Date(d).getTime() - Date.now();
  return Number.isNaN(ms) ? null : Math.max(0, Math.ceil(ms / 86400000));
};

/**
 * Tổng quan (Figma M1 / M1b).
 * Trên cùng là trận đang thi để vào lại ngay; hàng số liệu; năm bước tổ chức giải có trạng thái;
 * bốn lối vào bảng điểm mở thẳng đúng danh sách. Chưa kích hoạt: ô nhập mã ngay trên màn, các bước sau khoá.
 */
export default function Dashboard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { hasAccess } = usePackageAccess();
  const ov = useOverview();
  const [successMsg, setSuccessMsg] = useState(false);
  const successTimer = useRef(null);

  const { valid, revoked, packageName, expirationDate, daysRemaining, deviceRemoved, requireOnline } = useSelector((state) => state.license);
  const isActivated = valid && !revoked;

  useEffect(() => () => clearTimeout(successTimer.current), []);

  const handleActivated = () => {
    setSuccessMsg(true);
    window.dispatchEvent(new Event("overview:refresh"));
    clearTimeout(successTimer.current);
    successTimer.current = setTimeout(() => setSuccessMsg(false), 3000);
  };

  const resume = ov?.resume || null;
  const openResume = useCallback(() => {
    if (!resume) return;
    if (resume.discipline === "dk" && resume.match_data) {
      navigate("/bang-diem/doi-khang", {
        state: { matchData: resume.match_data, returnUrl: `/management/competition-data/${resume.competition_dk_id}` },
      });
    } else if (resume.discipline === "dk") {
      navigate(`/management/competition-data/${resume.competition_dk_id}`);
    } else {
      // Quyền / Võ nhạc: mở danh sách lượt của nội dung để vào lại lượt đang thi
      navigate(`/management/competition-data-other/${resume.competition_dk_id}`);
    }
  }, [resume, navigate]);

  const goMatchList = useCallback(() => navigate(`${COMPETITION_PATH}?loai=DK`), [navigate]);
  useHotkeys("f6", (e) => { e.preventDefault(); if (isActivated) goMatchList(); }, { enableOnFormTags: false }, [isActivated, goMatchList]);
  useHotkeys("enter", (e) => { if (isActivated && resume && (document.activeElement === document.body || !document.activeElement)) { e.preventDefault(); openResume(); } }, { enableOnFormTags: false }, [isActivated, resume, openResume]);

  /* ---------------- M1b: chưa kích hoạt ---------------- */
  if (!isActivated) {
    const lockedSteps = [
      t("ui.dashboard.step_config", "Cấu hình thi đấu"),
      t("ui.dashboard.step_competition", "Giải & nội dung"),
      t("ui.dashboard.step_connect", "Kết nối giám định"),
      t("ui.dashboard.step_match_print", "Vào trận và in kết quả"),
    ];
    // Chuẩn ERP / Figma M1b: nói rõ VÌ SAO chưa dùng được (bị gỡ máy / cần xác thực lại / hết hạn) + việc cần làm
    const expired = !!expirationDate && new Date(expirationDate).getTime() < Date.now();
    const goLicense = () => navigate("/license-activation");
    const causeLines = [
      deviceRemoved && {
        key: "removed",
        tone: "danger",
        title: t("ui.cloud.device_removed_title", "Máy này đã bị gỡ khỏi bản quyền"),
        hint: t("ui.dashboard.removed_hint", "Dữ liệu giải vẫn còn nguyên. Nhập lại mã bên dưới để kích hoạt lại."),
      },
      requireOnline && {
        key: "online",
        tone: "danger",
        title: t("ui.cloud.require_online", "Cần kết nối internet để xác thực bản quyền"),
        hint: t("ui.dashboard.online_hint", "Kết nối internet rồi mở License & gói để xác thực lại."),
        actions: [{ key: "lic", label: t("ui.dashboard.open_license", "Mở License & gói"), variant: "primary", onClick: goLicense }],
      },
      // Thu hồi đã có thông báo riêng trong form kích hoạt → ở đây chỉ báo hết hạn
      !deviceRemoved && !requireOnline && !revoked && expired && {
        key: "expired",
        tone: "danger",
        title: t("ui.dashboard.expired_title", "Bản quyền đã hết hạn"),
        hint: IS_MAS
          ? t("ui.dashboard.expired_hint_mas", "Liên hệ quản trị viên đơn vị để được cấp mã mới, rồi nhập mã vào ô dưới.")
          : t("ui.dashboard.expired_hint", { phone: SUPPORT_PHONE, defaultValue: "Gia hạn hoặc nhập mã mới. Gọi {{phone}} hoặc liên hệ đại lý." }),
        actions: IS_MAS ? [] : [{ key: "renew", label: t("ui.license.contact_renew", "Liên hệ gia hạn"), onClick: () => navigate("/about-us") }],
      },
    ];
    return (
      <div className="flex flex-col">
        <PageHeader eyebrow="DigiSports" title={t("ui.dashboard.activate_page_title", "Kích hoạt để bắt đầu")} />
        <div className="flex w-full max-w-[880px] flex-col gap-6">
          <LicenseStatusLines lines={causeLines} />
          <section className={cx(ui.card, "flex flex-col gap-4 px-5 py-6 sm:px-8 sm:py-7")} aria-labelledby="dash-activate">
            <h2 id="dash-activate" className="text-base font-semibold leading-6 text-ws-text">
              {t("ui.dashboard.activate_title2", "Nhập mã bản quyền")}
            </h2>
            <p className="text-sm leading-6 text-ws-muted">
              {/* Đúng dạng mã thật do máy chủ cấp (bản cũ ghi XXXX-XXXX-XXXX-XXXX) */}
              {t("ui.dashboard.activate_desc2", "Mã có dạng LIC-XXXXXXXX-XXXXXXXX-XXXXXXXX, gửi kèm khi mua gói. Dán vào ô dưới rồi bấm Enter. Cần internet ở lần kích hoạt đầu tiên.")}
            </p>
            <LicenseActivationForm id="dashboard-license-key" onSuccess={handleActivated} />
            <p className="text-sm text-ws-muted">
              {t("ui.dashboard.no_code", "Chưa có mã? Gọi")}{" "}
              <a href={SUPPORT_PHONE_TEL} className="font-medium text-ws-text hover:underline">
                {SUPPORT_PHONE}
              </a>{" "}
              {t("ui.dashboard.or_see", "hoặc xem")}{" "}
              <Link to="/about-us" className="font-medium text-ws-text hover:underline">
                {t("ui.nav.about", "Giới thiệu & liên hệ")}
              </Link>
            </p>
          </section>
          <section className={cx(ui.card, "px-6 py-5")} aria-label={t("ui.dashboard.flow_title", "Quy trình tổ chức giải")}>
            <ol>
              <StepRow first no={1} title={t("ui.nav.license", "License & gói")} status={<StatusChip tone="warning">{t("ui.dashboard.todo", "Cần làm")}</StatusChip>} />
              {lockedSteps.map((s, i) => (
                <StepRow key={s} no={i + 2} title={s} locked />
              ))}
            </ol>
            <p className="mt-2 text-xs font-medium text-ws-muted">{t("ui.dashboard.locked_hint", "Các bước sau mở khi kích hoạt xong bước 1.")}</p>
          </section>
        </div>
      </div>
    );
  }

  /* ---------------- M1: đã kích hoạt ---------------- */
  const c = ov?.contents;
  const m = ov?.matches;
  const ph = ov?.phones;
  const cfg = ov?.config;
  const waiting = ov?.waiting || {};
  const left = daysRemaining ?? daysLeft(expirationDate);
  const pkg = packageName ? `${t("ui.topbar.package", "Gói")} ${tierLabel(t, getPackageTier(packageName))}` : t("ui.topbar.activated", "Đã kích hoạt");
  const num = (v) => (v == null ? "–" : v);

  const kindSummary = c
    ? [
        c.dk ? `${c.dk} ${t("ui.kind.dk", "Đối kháng")}` : null,
        c.quyen ? `${c.quyen} ${t("ui.kind.quyen", "Quyền")}` : null,
        c.vonhac ? `${c.vonhac} ${t("ui.kind.vonhac", "Võ nhạc")}` : null,
      ].filter(Boolean).join(" · ") || t("ui.dashboard.no_contents", "chưa có nội dung")
    : "";

  const chip = (tone, text) => <StatusChip tone={tone}>{text}</StatusChip>;
  const DONE = t("ui.dashboard.done", "Xong");
  const steps = [
    {
      title: t("ui.nav.license", "License & gói"),
      desc: left != null ? `${pkg} · ${t("ui.dashboard.days_left", "còn {{n}} ngày", { n: left })}` : pkg,
      status: chip(left != null && left <= 7 ? "warning" : "success", left != null && left <= 7 ? t("ui.dashboard.expiring", "Sắp hết hạn") : DONE),
      to: "/license-activation",
    },
    {
      title: t("ui.dashboard.step_config", "Cấu hình thi đấu"),
      desc: cfg
        ? [cfg.he_diem && t("ui.dashboard.cfg_points", "Hệ {{n}} điểm", { n: cfg.he_diem }), cfg.so_hiep && t("ui.dashboard.cfg_rounds", "{{n}} hiệp", { n: cfg.so_hiep }), cfg.so_giam_dinh && t("ui.dashboard.cfg_judges", "{{n}} giám định", { n: cfg.so_giam_dinh })].filter(Boolean).join(" · ")
        : "",
      status: cfg?.configured ? chip("success", DONE) : chip("warning", t("ui.dashboard.todo", "Cần làm")),
      to: "/management/general-setting/config-system",
    },
    {
      title: t("ui.dashboard.step_competition", "Giải & nội dung"),
      desc: c ? t("ui.dashboard.contents_drawn", "{{total}} nội dung · {{drawn}} đã bốc thăm và tạo trận", { total: c.total, drawn: c.drawn }) : "",
      status: !c ? null : c.total === 0 ? chip("warning", t("ui.dashboard.todo", "Cần làm")) : c.drawn < c.total ? chip("warning", t("ui.dashboard.doing", "Đang làm")) : chip("success", DONE),
      to: COMPETITION_PATH,
    },
    {
      title: t("ui.dashboard.step_connect", "Kết nối giám định"),
      desc: ph ? t("ui.dashboard.phones_desc", "{{n}}{{max}} điện thoại", { n: ph.connected, max: ph.max != null ? `/${ph.max}` : "" }) : "",
      status: ph?.connected ? chip("info", t("ui.dashboard.in_use", "Đang dùng")) : chip("neutral", t("ui.dashboard.not_connected", "Chưa kết nối")),
      to: "/management/connect",
    },
    {
      title: t("ui.dashboard.step_match_print", "Vào trận và in kết quả"),
      desc: m && c ? t("ui.dashboard.matches_desc", "{{done}}/{{total}} trận và lượt · {{fin}} nội dung đã xong", { done: m.done, total: m.total, fin: c.finished }) : "",
      status: !m ? null : m.total > 0 && m.done === m.total ? chip("success", DONE) : m.done > 0 || resume ? chip("warning", t("ui.dashboard.doing", "Đang làm")) : chip("neutral", t("ui.dashboard.not_started", "Chưa bắt đầu")),
      to: `${COMPETITION_PATH}?loai=DK`,
    },
  ];

  const launchers = [
    {
      key: "dk",
      title: t("ui.kind.dk", "Đối kháng"),
      desc: t("ui.dashboard.waiting_matches", "{{n}} trận đang chờ", { n: waiting.dk || 0 }) + (ov?.court ? ` · ${ov.court}` : ""),
      action: t("ui.dashboard.match_list", "Danh sách trận"),
      tier: PACKAGE_TIERS.BASIC,
      feature: "/bang-diem/doi-khang",
      to: `${COMPETITION_PATH}?loai=DK`,
    },
    {
      key: "quyen",
      title: t("ui.kind.quyen", "Quyền"),
      desc: t("ui.dashboard.waiting_turns", "{{n}} lượt đang chờ", { n: waiting.quyen || 0 }),
      action: t("ui.dashboard.turn_list", "Danh sách lượt"),
      tier: PACKAGE_TIERS.BASIC,
      feature: "/bang-diem/quyen",
      to: `${COMPETITION_PATH}?loai=QUYEN`,
    },
    {
      key: "vonhac",
      title: t("ui.kind.vonhac", "Võ nhạc"),
      desc: t("ui.dashboard.waiting_turns", "{{n}} lượt đang chờ", { n: waiting.vonhac || 0 }),
      action: t("ui.dashboard.turn_list", "Danh sách lượt"),
      tier: PACKAGE_TIERS.ADVANCED,
      feature: "/bang-diem/vo-nhac",
      to: `${COMPETITION_PATH}?loai=VONHAC`,
    },
    {
      key: "secondary",
      title: t("ui.dashboard.secondary", "Màn hình phụ"),
      desc: t("ui.dashboard.secondary_desc", "Mở bằng F2 trong bảng điểm, chiếu lên TV"),
      action: t("ui.dashboard.how_to", "Xem cách dùng"),
      tier: PACKAGE_TIERS.ADVANCED,
      feature: "/secondary-display",
      to: "/user-guide",
    },
  ];

  const resumeTitle = resume
    ? [ov?.court, resume.discipline === "dk" ? t("ui.dashboard.match_no", "Trận {{no}}", { no: resume.match_no }) : t("ui.dashboard.turn_no", "Lượt {{no}}", { no: resume.match_no }), resume.content, resume.round].filter(Boolean).join(" · ")
    : "";
  const resumeSub = resume
    ? [
        resume.red && resume.blue
          ? `${resume.red.name}${resume.red.unit ? ` (${resume.red.unit})` : ""} – ${resume.blue.name}${resume.blue.unit ? ` (${resume.blue.unit})` : ""}`
          : resume.team_name,
        ph ? t("ui.dashboard.judges_connected", "{{n}} giám định đã kết nối", { n: ph.connected }) : null,
      ].filter(Boolean).join(" · ")
    : "";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        eyebrow="DigiSports"
        title={t("ui.nav.overview", "Tổng quan")}
        actions={
          <>
            <Btn onClick={() => navigate(`${COMPETITION_PATH}?view=import`)}>{t("ui.competition.import_excel", "Nhập từ Excel")}</Btn>
            <Btn variant="primary" onClick={goMatchList}>
              {t("ui.dashboard.match_list", "Danh sách trận")}
              <Kbd className="border-ws-on-primary text-ws-on-primary">F6</Kbd>
            </Btn>
          </>
        }
      />

      <div className="flex min-h-0 flex-1 flex-col gap-6">
        {successMsg && (
          <Notice tone="success" icon={CheckCircleIcon}>
            {t("dashboard.activation_success_msg")}
          </Notice>
        )}

        {resume && (
          <section className="flex items-center gap-6 border-l-4 border-ws-primary bg-ws-surface px-6 py-5" aria-label={t("ui.dashboard.live", "Đang thi")}>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <StatusChip tone="info">{t("ui.dashboard.live", "Đang thi")}</StatusChip>
              <p className="truncate text-[20px] font-semibold leading-7 text-ws-text">{resumeTitle}</p>
              {resumeSub && <p className="truncate text-sm text-ws-muted">{resumeSub}</p>}
            </div>
            <Btn variant="primary" onClick={openResume}>
              {t("ui.dashboard.resume", "Vào lại bảng điểm")}
              <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>
            </Btn>
          </section>
        )}

        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          <StatCard label={t("ui.dashboard.stat_contents", "Nội dung")} value={num(c?.total)} note={kindSummary} />
          <StatCard label={t("ui.dashboard.stat_matches", "Trận và lượt")} value={num(m?.total)} note={m ? t("ui.dashboard.stat_done", "{{n}} đã xong", { n: m.done }) : ""} />
          <StatCard
            tone="success"
            label={t("ui.dashboard.stat_finished", "Nội dung đã xong")}
            value={c ? `${c.finished} / ${c.total}` : "–"}
            note={c ? t("ui.dashboard.stat_in_progress", "{{n}} nội dung đang thi", { n: c.in_progress }) : ""}
          />
          <StatCard
            tone={ph?.connected ? "success" : undefined}
            label={t("ui.dashboard.stat_phones", "Điện thoại giám định")}
            value={ph ? (ph.max != null ? `${ph.connected} / ${ph.max}` : ph.connected) : "–"}
            note={ph?.max != null ? t("ui.dashboard.stat_phones_max", "tối đa {{n}} máy theo gói", { n: ph.max }) : ""}
          />
        </div>

        {/* Chuẩn ERP: màn 1366 chia đôi để danh sách quy trình không bị cắt chữ; từ 1536px giữ cột phải 620px (Figma) */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 xl:grid-cols-2 2xl:grid-cols-[minmax(0,1fr)_620px]">
          <Panel
            title={t("ui.dashboard.flow_title", "Quy trình tổ chức giải")}
            actions={
              <Btn size="sm" variant="ghost" onClick={() => navigate("/user-guide")}>
                {t("ui.dashboard.see_guide", "Xem hướng dẫn")}
              </Btn>
            }
          >
            <ol className="border-t border-ws-line">
              {steps.map((s, i) => (
                <StepRow key={s.title} first={i === 0} no={i + 1} {...s} />
              ))}
            </ol>
          </Panel>

          <Panel title={t("ui.dashboard.launch_title", "Mở bảng điểm")}>
            <ul className="flex flex-col gap-3">
              {launchers.map((l) => {
                const locked = !hasAccess(l.tier, l.feature);
                return (
                  <li key={l.key} data-testid={`launch-${l.key}`} className="flex items-center gap-3 rounded-[10px] border border-ws-line py-3 pl-4 pr-3">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm leading-5">
                      <span className={cx("font-medium", locked ? "text-ws-muted" : "text-ws-text")}>{l.title}</span>
                      <span className="truncate text-ws-muted">
                        {locked ? t("ui.dashboard.need_tier", "Cần gói {{tier}}", { tier: tierLabel(t, l.tier) }) : l.desc}
                      </span>
                    </span>
                    {locked ? (
                      <Btn size="sm" icon={LockClosedIcon} onClick={() => navigate("/license-activation", { state: { lockedFrom: l.title } })}>
                        {t("ui.dashboard.see_plans", "Xem gói")}
                      </Btn>
                    ) : (
                      <Btn size="sm" onClick={() => navigate(l.to)}>
                        {l.action}
                      </Btn>
                    )}
                  </li>
                );
              })}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
