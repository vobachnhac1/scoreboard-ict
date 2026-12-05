import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Btn, Card, PageHeader, Tabs, cx, ui } from "../../components/ui";
import { SUPPORT_EMAIL, SUPPORT_PHONE } from "../../common/contact";
import ShortcutTable from "./components/ShortcutTable";

const COMPETITION_PATH = "/management/general-setting/competition-management";

/** Mục gập/mở (Figma M14: dòng kẻ, dấu + / − bên phải) – dùng <details> gốc cho bàn phím & trình đọc màn hình */
const Accordion = ({ title, children, defaultOpen }) => (
  <details className="group border-t border-ws-line first:border-t-0" open={defaultOpen}>
    <summary className={cx("flex cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden", ui.text)}>
      <span>{title}</span>
      <span aria-hidden="true" className={cx("w-4 text-center text-base leading-none", ui.muted)}>
        <span className="group-open:hidden">+</span>
        <span className="hidden group-open:inline">−</span>
      </span>
    </summary>
    <div className="pb-3 text-sm">{children}</div>
  </details>
);

const GuideSection = ({ section, defaultOpen }) => (
  <Accordion title={section.title} defaultOpen={defaultOpen}>
    {section.content && <p className={ui.muted}>{section.content}</p>}
    {Array.isArray(section.steps) && section.steps.length > 0 && (
      <ol className={cx("mt-2 flex list-decimal flex-col gap-1.5 pl-5", ui.text)}>
        {section.steps.map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
    )}
    {section.image && <img src={section.image} alt={section.title} className="mt-3 h-auto max-w-full rounded-lg border border-ws-line" />}
  </Accordion>
);

const SectionCard = ({ id, title, actions, children }) => (
  <Card padded={false} id={id} aria-labelledby={`${id}-title`} className="scroll-mt-4 px-5 pb-5 pt-6">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h2 id={`${id}-title`} className={cx("text-[20px] font-semibold leading-7", ui.text)}>
        {title}
      </h2>
      {actions}
    </div>
    {children}
  </Card>
);

/** Figma M14 – Hướng dẫn sử dụng: nội dung giữ như code (ui.guide.*), bố cục thẻ chung + mục lục bên phải */
export default function UserGuide() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState("overview");
  const [activeToc, setActiveToc] = useState("guide-flow");

  const guides = t("user_guide.guides", { returnObjects: true }) || {};
  const tabLabels = t("user_guide.tabs", { returnObjects: true }) || {};

  // Bỏ "Báo cáo" (tính năng đang tắt); "Sự cố" hiển thị riêng ở khối Xử lý sự cố
  const guideTabs = ["overview", "setup", "competition", "scoring", "connection"].filter((k) => guides[k]);
  const current = guides[activeTab];

  const steps = [
    { title: t("ui.guide.step_license", "Kích hoạt license"), desc: t("ui.guide.step_license_desc", "Nhập key, kiểm tra gói đang dùng."), to: "/license-activation", link: t("ui.guide.open_license", "Mở License") },
    { title: t("ui.guide.step_config", "Cấu hình thi đấu"), desc: t("ui.guide.step_config_desc", "Thông tin giải, logo, hệ điểm, số giám định."), to: "/management/general-setting/config-system", link: t("ui.guide.open_config", "Mở Cấu hình") },
    { title: t("ui.guide.step_competition", "Giải & nội dung"), desc: t("ui.guide.step_competition_desc", "Nhập danh sách từ Excel, kiểm tra rồi lưu; phân trọng tài."), to: COMPETITION_PATH, link: t("ui.guide.open_competition", "Mở Nhập Excel") },
    { title: t("ui.guide.step_connect", "Kết nối giám định"), desc: t("ui.guide.step_connect_desc", "Giám định quét QR, duyệt và xếp vị trí."), to: "/management/connect", link: t("ui.guide.open_connect", "Mở Kết nối") },
    { title: t("ui.guide.step_match", "Vào trận"), desc: t("ui.guide.step_match_desc", "Chọn nội dung, mở danh sách trận, bấm vào trận."), to: COMPETITION_PATH, link: t("ui.guide.open_match", "Mở Trận đấu") },
  ];

  const troubleshooting = guides.troubleshooting && Array.isArray(guides.troubleshooting.sections) ? guides.troubleshooting.sections : [];
  const faq = [
    { title: t("ui.guide.faq_qr_q", "Giám định không quét được mã QR"), content: t("ui.guide.faq_qr_a", "Kiểm tra điện thoại và máy chủ cùng một mạng Wi-Fi; xem địa chỉ máy chủ ở màn Kết nối giám định.") },
    { title: t("ui.guide.faq_score_q", "Điểm không lên bảng"), content: t("ui.guide.faq_score_a", "Kiểm tra giám định đã được duyệt và đã xếp vị trí ở màn Kết nối giám định.") },
    { title: t("ui.guide.faq_secondary_q", "Màn hình phụ không hiện"), content: t("ui.guide.faq_secondary_a", "Cắm màn hình thứ hai trước, rồi bấm F2 trong bảng điểm. Màn hình phụ cần gói Nâng cao.") },
    { title: t("ui.guide.faq_locked_q", "Tính năng bị khoá"), content: t("ui.guide.faq_locked_a", "Xem gói đang dùng và bảng tính năng theo gói ở màn License & gói.") },
    {
      title: t("ui.guide.faq_courts_q", "Chạy một danh sách trên nhiều sân"),
      content: t("ui.guide.faq_courts_a", "Chia sân rồi tạo Nhóm sân ở Đồng bộ & sao lưu; các máy cùng mạng LAN tự đồng bộ kết quả."),
    },
  ];

  const toc = [
    { id: "guide-flow", label: t("ui.guide.flow_title", "Quy trình tổ chức một giải") },
    { id: "guide-keys", label: t("ui.guide.keys_title", "Phím tắt bảng điểm") },
    { id: "guide-faq", label: t("ui.guide.faq_title", "Xử lý sự cố") },
    { id: "guide-courts", label: t("ui.guide.toc_courts", "Chạy nhiều sân") },
    { id: "guide-detail", label: t("ui.guide.detail_title", "Hướng dẫn chi tiết") },
  ];

  const goTo = (id) => {
    setActiveToc(id);
    // "Chạy nhiều sân" là một mục của Xử lý sự cố: mở mục đó rồi cuộn tới
    const el = document.getElementById(id);
    if (el && el.tagName === "DETAILS") el.open = true;
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        className="!mb-0"
        eyebrow={t("ui.nav.group_system", "Hệ thống")}
        title={t("ui.guide.page_title", "Hướng dẫn sử dụng")}
        actions={<Btn onClick={() => window.dispatchEvent(new Event("shortcuts:open"))}>{t("ui.guide.open_shortcuts", "Bảng phím tắt (?)")}</Btn>}
      />

      <div className="flex flex-col-reverse gap-4 xl:flex-row xl:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {/* Quy trình */}
          <SectionCard id="guide-flow" title={t("ui.guide.flow_title", "Quy trình tổ chức một giải")}>
            <ol className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {steps.map((s, i) => (
                <li key={i} className="flex flex-col gap-1.5">
                  <span className="flex items-center gap-2.5">
                    <span className={cx("inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ws-subtle text-[11px]", ui.text)}>{i + 1}</span>
                    <span className={cx("text-sm", ui.text)}>{s.title}</span>
                  </span>
                  <span className={cx("text-xs", ui.muted)}>{s.desc}</span>
                  <Btn size="sm" variant="ghost" className="mt-auto self-start" onClick={() => navigate(s.to)}>
                    {s.link}
                  </Btn>
                </li>
              ))}
            </ol>
          </SectionCard>

          {/* Phím tắt */}
          <ShortcutTable Section={SectionCard} />

          {/* Xử lý sự cố */}
          <SectionCard id="guide-faq" title={t("ui.guide.faq_title", "Xử lý sự cố")}>
            <div className="flex flex-col">
              {faq.map((f, i) => (
                <div key={`faq-${i}`}>
                  {i === faq.length - 1 ? (
                    <details id="guide-courts" className="group scroll-mt-4 border-t border-ws-line">
                      <summary className={cx("flex cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden", ui.text)}>
                        <span>{f.title}</span>
                        <span aria-hidden="true" className={cx("w-4 text-center text-base leading-none", ui.muted)}>
                          <span className="group-open:hidden">+</span>
                          <span className="hidden group-open:inline">−</span>
                        </span>
                      </summary>
                      <div className="pb-3 text-sm">
                        <p className={ui.muted}>{f.content}</p>
                        <Btn size="sm" variant="ghost" className="mt-1 -ml-3" onClick={() => navigate("/management/court-group")}>
                          {t("ui.guide.open_court_group", "Mở Nhóm sân")}
                        </Btn>
                      </div>
                    </details>
                  ) : (
                    <GuideSection section={f} defaultOpen={i === 0} />
                  )}
                </div>
              ))}
              {troubleshooting.map((section, i) => (
                <GuideSection key={`ts-${i}`} section={section} />
              ))}
            </div>
          </SectionCard>

          {/* Hướng dẫn chi tiết (nội dung user_guide.guides) */}
          <SectionCard id="guide-detail" title={t("ui.guide.detail_title", "Hướng dẫn chi tiết")}>
            <Tabs items={guideTabs.map((k) => ({ key: k, label: tabLabels[k] || k }))} value={activeTab} onChange={setActiveTab} className="mb-2" />
            {current && Array.isArray(current.sections) && (
              <div className="flex flex-col">
                {current.sections.map((section, index) => (
                  <GuideSection key={`${activeTab}-${index}`} section={section} />
                ))}
              </div>
            )}
          </SectionCard>
        </div>

        {/* Mục lục */}
        <aside className="xl:sticky xl:top-0 xl:w-[234px] xl:shrink-0">
          <Card padded={false} className="px-5 py-5">
            <nav aria-label={t("ui.guide.toc", "Trên trang này")}>
              <div className={cx("text-sm font-medium", ui.text)}>{t("ui.guide.toc", "Trên trang này")}</div>
              <ul className="mt-2 flex flex-col">
                {toc.map((it) => (
                  <li key={it.id}>
                    <button
                      type="button"
                      onClick={() => goTo(it.id)}
                      aria-current={activeToc === it.id ? "true" : undefined}
                      className={cx("w-full py-1 text-left text-sm hover:underline", activeToc === it.id ? "text-ws-primary" : ui.muted)}
                    >
                      {it.label}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="mt-3 border-t border-ws-line pt-3">
              <div className={cx("text-sm font-medium", ui.text)}>{t("ui.guide.need_help", "Cần hỗ trợ")}</div>
              <p className={cx("mt-1 break-words text-xs", ui.muted)}>
                {SUPPORT_PHONE} · Zalo · {SUPPORT_EMAIL}
              </p>
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
