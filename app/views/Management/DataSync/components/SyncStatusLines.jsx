import React from "react";
import { CheckCircleIcon, ExclamationTriangleIcon, XCircleIcon } from "@heroicons/react/24/outline";
import { Btn, cx } from "../../../../components/ui";

/**
 * Dòng trạng thái của màn Đồng bộ & sao lưu (Figma S1d / S2e).
 * Mỗi vấn đề một dòng: nguyên nhân (đậm) · cần làm gì + nút xử lý ngay. Không có vấn đề → không hiện.
 * Chuẩn ERP: dải nhấn viền trái 4px → KHÔNG bo góc.
 */
const TONES = {
  danger: "border-l-status-danger bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-100",
  warning: "border-l-status-warning bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100",
  success: "border-l-status-success bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100",
};
const ICONS = { danger: XCircleIcon, warning: ExclamationTriangleIcon, success: CheckCircleIcon };

/**
 * @param {{ lines: Array<{ key: string, tone: 'danger'|'warning'|'success', title: React.ReactNode, hint?: React.ReactNode,
 *   testId?: string, actions?: Array<{ key: string, label: string, onClick: () => void, variant?: string, loading?: boolean, disabled?: boolean }> }> }} props
 */
export default function SyncStatusLines({ lines, className = "" }) {
  const list = (lines || []).filter(Boolean);
  if (!list.length) return null;
  return (
    <div className={cx("flex flex-col gap-2", className)}>
      {list.map((l) => {
        const Icon = ICONS[l.tone] || ICONS.warning;
        return (
          <div
            key={l.key}
            role={l.tone === "danger" ? "alert" : "status"}
            data-testid={l.testId}
            className={cx("flex flex-wrap items-center gap-x-4 gap-y-2 border-l-4 px-4 py-2.5 text-sm", TONES[l.tone] || TONES.warning)}
          >
            <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
            <p className="min-w-[220px] flex-1 break-words">
              <span className="font-semibold">{l.title}</span>
              {l.hint ? <span> · {l.hint}</span> : null}
            </p>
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
