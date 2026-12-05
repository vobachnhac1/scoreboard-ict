import React, { Fragment } from "react";
import { Dialog, Transition, DialogPanel, DialogTitle, TransitionChild } from "@headlessui/react";
import { XMarkIcon } from "@heroicons/react/24/outline";
import {
  ExclamationTriangleIcon,
  CheckCircleIcon,
  XCircleIcon,
  QuestionMarkCircleIcon,
  InformationCircleIcon,
} from "@heroicons/react/24/solid";

/**
 * Hộp thoại xác nhận / thông báo dùng chung.
 * Props giữ nguyên như cũ: isOpen, title, message, type (confirm|warning|error|success|info),
 * confirmText, cancelText, onConfirm, onCancel, showCancel.
 * type="danger": hộp Nguy hiểm chuẩn (Figma D18) – nút xác nhận đỏ, nút an toàn (Huỷ) được focus sẵn; `note` là dòng phụ.
 */
const ICONS = {
  confirm: { Icon: QuestionMarkCircleIcon, cls: "text-blue-600 bg-blue-50 dark:bg-blue-950 dark:text-blue-300" },
  warning: { Icon: ExclamationTriangleIcon, cls: "text-amber-600 bg-amber-50 dark:bg-amber-950 dark:text-amber-300" },
  error: { Icon: XCircleIcon, cls: "text-red-600 bg-red-50 dark:bg-red-950 dark:text-red-300" },
  danger: { Icon: ExclamationTriangleIcon, cls: "text-red-600 bg-red-50 dark:bg-red-950 dark:text-red-300" },
  success: { Icon: CheckCircleIcon, cls: "text-emerald-600 bg-emerald-50 dark:bg-emerald-950 dark:text-emerald-300" },
  info: { Icon: InformationCircleIcon, cls: "text-slate-600 bg-slate-100 dark:bg-slate-700 dark:text-slate-200" },
};

const CONFIRM_BTN = {
  warning: "bg-amber-500 text-amber-950 hover:bg-amber-400",
  error: "bg-red-600 text-white hover:bg-red-700",
  danger: "bg-red-600 text-white hover:bg-red-700",
  success: "bg-emerald-600 text-white hover:bg-emerald-700",
  confirm: "bg-blue-600 text-white hover:bg-blue-700",
  info: "bg-blue-600 text-white hover:bg-blue-700",
};

const ConfirmModal = ({
  isOpen,
  title,
  message,
  type = "confirm",
  confirmText = "OK",
  cancelText = "Hủy",
  onConfirm,
  onCancel,
  showCancel = type === "confirm" || type === "danger",
  note,
}) => {
  const danger = type === "danger";
  const { Icon, cls } = ICONS[type] || ICONS.info;
  const confirmCls = CONFIRM_BTN[type] || CONFIRM_BTN.confirm;

  return (
    <Transition show={!!isOpen} as={Fragment}>
      <Dialog onClose={onCancel} className="relative z-[9999]">
        <TransitionChild
          as={Fragment}
          enter="ease-out duration-200"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-150"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-slate-950/60" />
        </TransitionChild>

        <div className="fixed inset-0 flex items-center justify-center p-4">
          <TransitionChild
            as={Fragment}
            enter="ease-out duration-200"
            enterFrom="opacity-0 scale-95"
            enterTo="opacity-100 scale-100"
            leave="ease-in duration-150"
            leaveFrom="opacity-100 scale-100"
            leaveTo="opacity-0 scale-95"
          >
            <DialogPanel className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white font-sans shadow-2xl dark:border-slate-700 dark:bg-slate-800">
              <div className="flex items-start gap-4 p-5">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${cls}`}>
                  <Icon className="h-6 w-6" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <DialogTitle className="m-0 text-base font-bold text-slate-900 dark:text-slate-100">
                    {title || "Thông báo"}
                  </DialogTitle>
                  <div className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {message}
                  </div>
                  {note ? <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{note}</p> : null}
                </div>
                <button
                  type="button"
                  onClick={onCancel}
                  aria-label="Đóng"
                  className="-mr-1 -mt-1 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                >
                  <XMarkIcon className="h-5 w-5" />
                </button>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3 dark:border-slate-700 dark:bg-slate-900/40">
                {showCancel && (
                  <button
                    type="button"
                    onClick={onCancel}
                    {...(danger ? { "data-autofocus": true } : {})}
                    className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {cancelText}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onConfirm}
                  {...(danger ? {} : { "data-autofocus": true })}
                  className={`h-9 rounded-lg px-4 text-sm font-semibold ${confirmCls}`}
                >
                  {confirmText}
                </button>
              </div>
            </DialogPanel>
          </TransitionChild>
        </div>
      </Dialog>
    </Transition>
  );
};

export default ConfirmModal;
