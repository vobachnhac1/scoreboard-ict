import React from "react";
import { ExclamationTriangleIcon, InformationCircleIcon, XCircleIcon } from "@heroicons/react/24/outline";
import { Btn, cx } from "../../../components/ui";

/**
 * Chuẩn ERP – dòng trạng thái nổi bật của khu Kết quả & In (Figma R1–R12):
 * "việc gì đang chặn · cần làm gì" + nút xử lý. Thay cho chữ đỏ / xám cỡ nhỏ.
 * Dải nhấn viền trái 4px → KHÔNG bo góc.
 * actions: [{ key, label, onClick, variant, disabled, testid }]
 */
const TONES = {
  danger: { box: "border-l-status-danger bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-100", icon: XCircleIcon },
  warning: { box: "border-l-status-warning bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100", icon: ExclamationTriangleIcon },
  info: { box: "border-l-status-info bg-blue-50 text-blue-900 dark:bg-blue-950/40 dark:text-blue-100", icon: InformationCircleIcon },
};

export default function ResultStatus({ tone = "warning", title, hint, actions, className = "", testid, children }) {
  const st = TONES[tone] || TONES.warning;
  const Icon = st.icon;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cx("flex flex-wrap items-center gap-x-4 gap-y-2 border-l-4 px-4 py-2.5 text-sm", st.box, className)}
      data-testid={testid}
    >
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="min-w-[220px] flex-1 break-words">
        {title && <span className="font-semibold">{title}</span>}
        {title && hint ? <span> · </span> : null}
        {hint && <span>{hint}</span>}
        {children}
      </div>
      {actions?.filter(Boolean).length ? (
        <div className="flex shrink-0 flex-wrap gap-2">
          {actions.filter(Boolean).map((a) => (
            <Btn key={a.key} size="sm" variant={a.variant || "secondary"} disabled={a.disabled} onClick={a.onClick} data-testid={a.testid}>
              {a.label}
            </Btn>
          ))}
        </div>
      ) : null}
    </div>
  );
}
