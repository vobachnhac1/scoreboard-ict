import React from "react";
import { Dialog, DialogPanel, DialogTitle } from "@headlessui/react";
import { XMarkIcon } from "@heroicons/react/24/outline";
import { cx, ui } from "../../../../components/ui";

/**
 * Khung hộp thoại thống nhất cho màn Kết nối giám định & Đồng bộ dữ liệu.
 * - Tiêu đề + mô tả + nút đóng (có aria-label)
 * - Thân cuộn được, chân (footer) tuỳ chọn
 * - Chỉ đóng bằng nút đóng / hành động trong footer (không đóng khi bấm nền hay Esc)
 *   để không đóng nhầm khi có hộp xác nhận chồng lên.
 */
const SIZES = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
  "2xl": "max-w-6xl",
};

const PanelModal = ({
  open,
  onClose,
  title,
  description,
  size = "md",
  footer,
  children,
  closeLabel = "Đóng",
  hideClose = false,
  bodyClassName = "",
  drawer = false, // Figma M15: ngăn kéo bên phải, giữ danh sách phía sau trong tầm mắt
}) => (
  <Dialog open={!!open} onClose={() => {}} className="relative z-[100]">
    <div className="fixed inset-0 bg-slate-900/50" aria-hidden="true" />
    <div className={cx("fixed inset-0 flex", drawer ? "justify-end" : "items-center justify-center p-4")}>
      <DialogPanel
        className={cx(
          "flex w-full flex-col overflow-hidden border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800",
          drawer ? "h-full border-l" : "max-h-[90vh] rounded-xl border",
          SIZES[size] || SIZES.md
        )}
      >
        <div className="flex items-start gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
          <div className="min-w-0 flex-1">
            <DialogTitle as="h2" className={cx("text-base font-semibold", ui.text)}>
              {title}
            </DialogTitle>
            {description && <p className={cx("mt-0.5 text-sm", ui.muted)}>{description}</p>}
          </div>
          {!hideClose && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              title={closeLabel}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
            >
              <XMarkIcon className="h-5 w-5" />
            </button>
          )}
        </div>
        <div className={cx("flex-1 overflow-y-auto px-5 py-4", bodyClassName)}>{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-700 dark:bg-slate-900/40">
            {footer}
          </div>
        )}
      </DialogPanel>
    </div>
  </Dialog>
);

export default PanelModal;
