import React from "react";
import { Dialog, DialogPanel, DialogTitle } from "@headlessui/react";
import { XMarkIcon } from "@heroicons/react/24/outline";
import { Btn, Kbd, cx, ui } from "../../../../components/ui";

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
  <Dialog open={!!open} onClose={drawer && onClose ? onClose : () => {}} className="relative z-[100]">
    <div className="fixed inset-0 bg-slate-900/50" aria-hidden="true" />
    <div className={cx("fixed inset-0 flex", drawer ? "justify-end" : "items-center justify-center p-4")}>
      <DialogPanel
        className={cx(
          "flex w-full flex-col overflow-hidden border-ws-line bg-ws-surface shadow-xl",
          drawer ? "h-full border-l" : "max-h-[90vh] rounded-xl border",
          SIZES[size] || SIZES.md
        )}
      >
        <div className={cx("flex items-start gap-3", drawer ? "px-6 pb-2 pt-6" : "border-b border-ws-line px-5 py-4")}>
          <div className="min-w-0 flex-1">
            <DialogTitle as="h2" className={cx(drawer ? "text-[22px] font-semibold leading-7" : "text-base font-semibold", ui.text)}>
              {title}
            </DialogTitle>
            {description && <p className={cx("mt-0.5 text-sm", ui.muted)}>{description}</p>}
          </div>
          {!hideClose && onClose && drawer && (
            <Btn size="sm" variant="ghost" onClick={onClose}>
              {closeLabel}
              <span aria-hidden="true">
                <Kbd>Esc</Kbd>
              </span>
            </Btn>
          )}
          {!hideClose && onClose && !drawer && (
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              title={closeLabel}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ws-muted hover:bg-ws-subtle hover:text-ws-text"
            >
              <XMarkIcon className="h-5 w-5" />
            </button>
          )}
        </div>
        <div className={cx("flex-1 overflow-y-auto px-5 py-4", bodyClassName)}>{children}</div>
        {footer && (
          <div className={cx("flex flex-wrap items-center justify-end gap-2 border-t border-ws-line", drawer ? "mx-6 py-4" : "bg-ws-subtle px-5 py-3")}>
            {footer}
          </div>
        )}
      </DialogPanel>
    </div>
  </Dialog>
);

export default PanelModal;
