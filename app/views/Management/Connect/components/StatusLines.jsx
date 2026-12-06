import React from "react";
import { ExclamationTriangleIcon, XCircleIcon } from "@heroicons/react/24/outline";
import { Btn, cx } from "../../../../components/ui";

/**
 * Dòng trạng thái lỗi của màn Kết nối giám định (Figma M8 / S7).
 * Mỗi vấn đề một dòng: việc đang hỏng · cần làm gì + nút xử lý ngay.
 * Không có vấn đề → không hiện gì.
 * Chuẩn ERP: dải nhấn viền trái 4px → KHÔNG bo góc.
 */
const TONES = {
  danger: "border-l-status-danger bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-100",
  warning: "border-l-status-warning bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100",
};

/**
 * @param {{ lines: Array<{ key: string, tone: 'danger'|'warning', title: string, hint?: string,
 *   actions?: Array<{ key: string, label: string, onClick: () => void, variant?: string, disabled?: boolean, title?: string }> }> }} props
 */
export default function StatusLines({ lines }) {
  if (!lines?.length) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="connect-status-lines">
      {lines.map((l) => {
        const Icon = l.tone === "danger" ? XCircleIcon : ExclamationTriangleIcon;
        return (
          <div
            key={l.key}
            role={l.tone === "danger" ? "alert" : "status"}
            className={cx("flex flex-wrap items-center gap-x-4 gap-y-2 border-l-4 px-4 py-2.5 text-sm", TONES[l.tone] || TONES.warning)}
          >
            <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
            <p className="min-w-[240px] flex-1 break-words">
              <span className="font-semibold">{l.title}</span>
              {l.hint ? <span> · {l.hint}</span> : null}
            </p>
            {l.actions?.length ? (
              <div className="flex shrink-0 flex-wrap gap-2">
                {l.actions.map((a) => (
                  <Btn key={a.key} size="sm" variant={a.variant || "secondary"} disabled={a.disabled} title={a.title} onClick={a.onClick}>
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
