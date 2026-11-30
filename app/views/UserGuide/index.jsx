import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRightIcon, ChevronDownIcon } from "@heroicons/react/24/outline";
import { Card, SectionTitle, Tabs, cx, ui } from "../../components/ui";
import ShortcutTable from "./components/ShortcutTable";

const COMPETITION_PATH = "/management/general-setting/competition-management";

/** Mục gập/mở (accordion) dùng <details> gốc – bàn phím & trình đọc màn hình hỗ trợ sẵn */
const Accordion = ({ title, children }) => (
  <details className="group rounded-lg border border-slate-200 open:bg-slate-50/60 dark:border-slate-700 dark:open:bg-slate-900/30">
    <summary className={cx("flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden", ui.text)}>
      <span>{title}</span>
      <ChevronDownIcon className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true" />
    </summary>
    <div className="px-4 pb-4 text-sm">{children}</div>
  </details>
);

const GuideSection = ({ section }) => (
  <Accordion title={section.title}>
    {section.content && <p className={cx("mb-2", ui.muted)}>{section.content}</p>}
    {Array.isArray(section.steps) && section.steps.length > 0 && (
      <ol className={cx("flex list-decimal flex-col gap-1.5 pl-5", ui.text)}>
        {section.steps.map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
    )}
    {section.image && (
      <img src={section.image} alt={section.title} className="mt-3 h-auto max-w-full rounded-lg border border-slate-200 dark:border-slate-700" />
    )}
  </Accordion>
);

export default function UserGuide() {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState("overview");

  const guides = t("user_guide.guides", { returnObjects: true }) || {};
  const tabLabels = t("user_guide.tabs", { returnObjects: true }) || {};

  // Bỏ "Báo cáo" (tính năng đang tắt); "Sự cố" hiển thị riêng ở khối Xử lý sự cố
  const guideTabs = ["overview", "setup", "competition", "scoring", "connection"].filter((k) => guides[k]);
  const current = guides[activeTab];

  const steps = [
    { title: t("ui.guide.step_license", "Kích hoạt license"), desc: t("ui.guide.step_license_desc", "Nhập key, kiểm tra gói đang dùng."), to: "/license-activation", link: t("ui.guide.link_license", "License") },
    { title: t("ui.guide.step_config", "Cấu hình thi đấu"), desc: t("ui.guide.step_config_desc", "Thông tin giải, logo, hệ điểm, số giám định."), to: "/management/general-setting/config-system", link: t("ui.guide.link_config", "Cấu hình") },
    { title: t("ui.guide.step_competition", "Giải & nội dung"), desc: t("ui.guide.step_competition_desc", "Nhập danh sách từ Excel, kiểm tra rồi lưu; phân trọng tài."), to: COMPETITION_PATH, link: t("ui.guide.link_competition", "Nhập Excel") },
    { title: t("ui.guide.step_connect", "Kết nối giám định"), desc: t("ui.guide.step_connect_desc", "Giám định quét QR, duyệt và xếp vị trí."), to: "/management/connect", link: t("ui.guide.link_connect", "Kết nối") },
    { title: t("ui.guide.step_match", "Vào trận"), desc: t("ui.guide.step_match_desc", "Chọn nội dung, mở danh sách trận, bấm vào trận."), to: COMPETITION_PATH, link: t("ui.guide.link_match", "Trận đấu") },
  ];

  const troubleshooting = guides.troubleshooting && Array.isArray(guides.troubleshooting.sections) ? guides.troubleshooting.sections : [];
  const faq = [
    { title: t("ui.guide.faq_qr_q", "Giám định không quét được mã QR"), content: t("ui.guide.faq_qr_a", "Kiểm tra điện thoại và máy chủ cùng một mạng Wi-Fi; xem địa chỉ máy chủ ở màn Kết nối giám định.") },
    { title: t("ui.guide.faq_score_q", "Điểm không lên bảng"), content: t("ui.guide.faq_score_a", "Kiểm tra giám định đã được duyệt và đã xếp vị trí ở màn Kết nối giám định.") },
    { title: t("ui.guide.faq_secondary_q", "Màn hình phụ không hiện"), content: t("ui.guide.faq_secondary_a", "Cắm màn hình thứ hai trước, rồi bấm F2 trong bảng điểm. Màn hình phụ cần gói Nâng cao.") },
    { title: t("ui.guide.faq_locked_q", "Tính năng bị khoá"), content: t("ui.guide.faq_locked_a", "Xem gói đang dùng và bảng tính năng theo gói ở màn License & gói.") },
  ];

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4">
      {/* Quy trình */}
      <Card padded={false} className="p-5" aria-labelledby="guide-flow">
        <SectionTitle title={<span id="guide-flow">{t("ui.guide.flow_title", "Quy trình tổ chức 1 giải")}</span>} description={t("user_guide.description")} className="mb-4" />
        <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {steps.map((s, i) => (
            <li key={i} className="flex flex-col gap-1.5 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <span className="flex items-center gap-2">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                  {i + 1}
                </span>
                <b className={cx("text-sm", ui.text)}>{s.title}</b>
              </span>
              <span className={cx("text-[13px]", ui.muted)}>{s.desc}</span>
              <Link to={s.to} className="mt-auto inline-flex items-center gap-1 text-sm font-semibold text-blue-600 hover:underline dark:text-blue-400">
                {s.link}
                <ArrowRightIcon className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ol>
      </Card>

      {/* Phím tắt */}
      <Card padded={false} className="p-5" aria-labelledby="guide-keys">
        <SectionTitle title={<span id="guide-keys">{t("ui.guide.keys_title", "Phím tắt bảng điểm")}</span>} className="mb-3" />
        <ShortcutTable />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Hướng dẫn chi tiết */}
        <Card padded={false} className="p-5" aria-labelledby="guide-detail">
          <SectionTitle title={<span id="guide-detail">{t("ui.guide.detail_title", "Hướng dẫn chi tiết")}</span>} className="mb-2" />
          <Tabs items={guideTabs.map((k) => ({ key: k, label: tabLabels[k] || k }))} value={activeTab} onChange={setActiveTab} className="mb-3" />
          {current && Array.isArray(current.sections) && (
            <div className="flex flex-col gap-2">
              {current.sections.map((section, index) => (
                <GuideSection key={`${activeTab}-${index}`} section={section} />
              ))}
            </div>
          )}
        </Card>

        {/* Xử lý sự cố */}
        <Card padded={false} className="p-5" aria-labelledby="guide-faq">
          <SectionTitle title={<span id="guide-faq">{t("ui.guide.faq_title", "Xử lý sự cố")}</span>} className="mb-3" />
          <div className="flex flex-col gap-2">
            {faq.map((f, i) => (
              <GuideSection key={`faq-${i}`} section={f} />
            ))}
            {troubleshooting.map((section, i) => (
              <GuideSection key={`ts-${i}`} section={section} />
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
