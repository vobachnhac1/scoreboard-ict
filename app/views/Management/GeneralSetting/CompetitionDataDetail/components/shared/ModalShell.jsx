/**
 * Vỏ modal thống nhất cho màn Danh sách trận (Đối kháng & Quyền/Võ nhạc):
 * tiêu đề + nút đóng, vùng nội dung cuộn, chân chứa hành động.
 */
import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { XMarkIcon } from "@heroicons/react/24/outline";
import { cx, IconBtn, ui } from "../../../../../../components/ui";

const SIZES = {
  sm: "max-w-md",
  md: "max-w-2xl",
  lg: "max-w-4xl",
  xl: "max-w-5xl",
  "2xl": "max-w-6xl",
  full: "max-w-7xl",
};

export default function ModalShell({
  open = true,
  title,
  subtitle,
  onClose,
  size = "md",
  headerActions,
  footer,
  bodyClassName = "",
  closeOnBackdrop = true,
  children,
}) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/60" aria-hidden="true" onClick={closeOnBackdrop ? onClose : undefined} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="matches-modal-title"
        className={cx(
          "relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-800",
          SIZES[size] || SIZES.md
        )}
      >
        <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
          <div className="min-w-0 flex-1">
            <h2 id="matches-modal-title" className={cx("truncate text-lg font-bold", ui.text)}>
              {title}
            </h2>
            {subtitle && <p className={cx("mt-0.5 truncate text-sm", ui.muted)}>{subtitle}</p>}
          </div>
          {headerActions && <div className="flex items-center gap-2">{headerActions}</div>}
          <IconBtn icon={XMarkIcon} label={t("ui.matches.close", "Đóng")} onClick={onClose} />
        </div>
        <div className={cx("min-h-0 flex-1 overflow-y-auto p-5", bodyClassName)}>{children}</div>
        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-700 dark:bg-slate-900/40">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
