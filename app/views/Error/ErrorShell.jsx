import React from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRightIcon } from "@heroicons/react/24/outline";
import { cx, ui, ErpScope } from "../../components/ui";

/**
 * Khung trang lỗi – tự vẽ nền (có thể render ngoài AdminLayout), hỗ trợ sáng/tối,
 * kèm lối tắt tới các màn hay dùng.
 */
export default function ErrorShell({ code, title, description, actions, children }) {
  const { t } = useTranslation();
  const shortcuts = [
    { to: "/management/general-setting/competition-management", label: t("ui.error.link_competition", "Giải & nội dung") },
    { to: "/management/connect", label: t("ui.error.link_connect", "Kết nối giám định") },
    { to: "/user-guide", label: t("ui.error.link_guide", "Hướng dẫn") },
  ];

  // Chuẩn ERP: trang lỗi có thể nằm ngoài AdminLayout → tự bật phạm vi ERP
  return (
    <ErpScope>
    <main className="flex min-h-screen items-center justify-center bg-surface p-4 font-sans text-slate-900 dark:bg-slate-900 dark:text-slate-100">
      <div className={cx(ui.card, "w-full max-w-lg p-6 sm:p-8")}>
        {code && (
          <span className="inline-flex rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
            {code}
          </span>
        )}
        <h1 className={cx("mt-3 text-[20px] font-bold leading-[26px]", ui.text)}>{title}</h1>
        {description && <p className={cx("mt-2 text-sm", ui.muted)}>{description}</p>}
        {children}
        {actions && <div className="mt-5 flex flex-wrap gap-2">{actions}</div>}
        <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-700">
          <p className={cx("mb-2 text-xs font-semibold uppercase tracking-wide", ui.muted)}>{t("ui.error.shortcuts", "Lối tắt")}</p>
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {shortcuts.map((s) => (
              <li key={s.to}>
                <Link to={s.to} className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline dark:text-blue-400">
                  {s.label}
                  <ArrowRightIcon className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </main>
    </ErpScope>
  );
}
