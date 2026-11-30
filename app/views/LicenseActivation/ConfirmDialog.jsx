import React, { useEffect, useRef } from "react";
import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { Btn, cx, ui } from "../../components/ui";

/** Hộp xác nhận đơn giản (hành động nguy hiểm). Esc / bấm nền để đóng. */
export default function ConfirmDialog({ open, title, description, note, confirmLabel, cancelLabel, onConfirm, onCancel, loading = false }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    const first = dialogRef.current && dialogRef.current.querySelector("button");
    if (first) first.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/50" onClick={onCancel} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-desc"
        className={cx(ui.card, "relative z-10 w-full max-w-md p-5 shadow-lg")}
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-300">
            <ExclamationTriangleIcon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 id="confirm-dialog-title" className={cx("text-base font-semibold", ui.text)}>
              {title}
            </h2>
            <p id="confirm-dialog-desc" className={cx("mt-1 text-sm", ui.muted)}>
              {description}
            </p>
            {note && <p className={cx("mt-1 text-xs", ui.muted)}>{note}</p>}
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Btn onClick={onCancel}>
            {cancelLabel}
          </Btn>
          <Btn variant="danger" onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Btn>
        </div>
      </div>
    </div>
  );
}
