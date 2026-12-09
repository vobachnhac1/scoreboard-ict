import React from "react";
import { ExclamationTriangleIcon, InformationCircleIcon, XCircleIcon } from "@heroicons/react/24/outline";
import { Btn, cx } from "../../../../components/ui";

/**
 * Dòng báo vấn đề của màn Bốc thăm (Figma D2–D5): "việc gì sai · cần làm gì" + nút xử lý.
 * Mỗi vấn đề một dòng; không có vấn đề thì không hiện gì.
 * Chuẩn ERP: dải nhấn viền trái 4px → KHÔNG bo góc.
 */
const TONES = {
  danger: "border-l-status-danger bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-100",
  warning: "border-l-status-warning bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100",
  info: "border-l-status-info bg-blue-50 text-blue-900 dark:bg-blue-950/40 dark:text-blue-100",
};
const ICONS = { danger: XCircleIcon, warning: ExclamationTriangleIcon, info: InformationCircleIcon };

/**
 * @param {{ items: Array<{ key: string, tone: 'danger'|'warning'|'info', title: string, hint?: string,
 *   actions?: Array<{ key: string, label: string, onClick: () => void, variant?: string }> }>, className?: string }} props
 */
export default function DrawIssues({ items, className = "" }) {
  const list = (items || []).filter(Boolean);
  if (!list.length) return null;
  return (
    <div className={cx("mb-4 flex flex-col gap-2", className)} data-testid="draw-issues">
      {list.map((l) => {
        const Icon = ICONS[l.tone] || ICONS.warning;
        return (
          <div
            key={l.key}
            role={l.tone === "danger" ? "alert" : "status"}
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
                  <Btn key={a.key} size="sm" variant={a.variant || "secondary"} onClick={a.onClick}>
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
