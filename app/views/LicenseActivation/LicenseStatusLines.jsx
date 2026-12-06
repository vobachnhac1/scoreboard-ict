import React from "react";
import { CheckCircleIcon, ExclamationTriangleIcon, XCircleIcon } from "@heroicons/react/24/outline";
import { Btn, cx } from "../../components/ui";

/**
 * Chuẩn ERP / Figma M10 · S3c: dòng trạng thái bản quyền – mỗi vấn đề một dòng
 * "nguyên nhân · cần làm gì" + nút xử lý ngay. Không có vấn đề → không hiện.
 * Dải nhấn viền trái 4px → KHÔNG bo góc.
 *
 * line: { key, tone: 'danger'|'warning'|'success', title, hint?, actions?: [{ key, label, onClick, variant?, loading?, disabled? }] }
 */
const TONES = {
  danger: "border-l-status-danger bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-100",
  warning: "border-l-status-warning bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100",
  success: "border-l-status-success bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100",
};
const ICONS = { danger: XCircleIcon, warning: ExclamationTriangleIcon, success: CheckCircleIcon };

export default function LicenseStatusLines({ lines, className = "" }) {
  const list = (lines || []).filter(Boolean);
  if (!list.length) return null;
  return (
    <div className={cx("flex flex-col gap-2", className)} data-testid="license-status-lines">
      {list.map((l) => {
        const Icon = l.icon || ICONS[l.tone] || ExclamationTriangleIcon;
        return (
          <div
            key={l.key}
            role={l.tone === "danger" ? "alert" : "status"}
            className={cx("flex flex-wrap items-center gap-x-4 gap-y-2 border-l-4 px-4 py-2.5 text-sm", TONES[l.tone] || TONES.warning)}
          >
            <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="min-w-[240px] flex-1 break-words">
              <p className="font-semibold">{l.title}</p>
              {l.hint ? <p className="mt-0.5">{l.hint}</p> : null}
            </div>
            {l.actions?.length ? (
              <div className="flex shrink-0 flex-wrap gap-2">
                {l.actions.map((a) => (
                  <Btn key={a.key} size="sm" variant={a.variant || "secondary"} loading={a.loading} disabled={a.disabled} onClick={a.onClick}>
                    {a.label}
                  </Btn>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
