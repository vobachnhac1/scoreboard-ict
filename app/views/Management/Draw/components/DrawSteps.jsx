import React from "react";
import { Link } from "react-router-dom";
import { CheckIcon } from "@heroicons/react/20/solid";
import { cx } from "../../../../components/ui";
import { DRAW_PATH } from "../drawUtils";

/**
 * Các bước của một nội dung (Figma D1–D7): Danh sách → Thiết lập → Bốc → Kiểm tra sơ đồ → Tạo trận → In.
 * Chuẩn ERP: chỉ để người điều hành thấy mình đang ở bước nào và bước kế tiếp là gì.
 * stage: 'setup' | 'review' | 'print'
 */
export default function DrawSteps({ t, stage, isDk }) {
  const steps = [
    { k: "setup", label: t("ui.draw.step_setup", "Thiết lập") },
    { k: "draw", label: t("ui.draw.step_draw", "Bốc") },
    { k: "review", label: isDk ? t("ui.draw.step_review", "Kiểm tra sơ đồ") : t("ui.draw.step_review_team", "Kiểm tra thứ tự") },
    { k: "create", label: isDk ? t("ui.draw.step_create", "Tạo trận") : t("ui.draw.step_create_team", "Tạo lượt") },
    { k: "print", label: t("ui.draw.step_print", "In") },
  ];
  const cur = stage === "setup" ? 0 : stage === "review" ? 2 : 4;
  return (
    <nav aria-label={t("ui.draw.steps", "Các bước bốc thăm")} className="mb-4">
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-1 text-[13px]">
        <li className="flex items-center gap-1">
          <Link to={DRAW_PATH} className="rounded px-1.5 py-0.5 text-ws-muted hover:text-ws-primary">
            {t("ui.draw.step_list", "Danh sách")}
          </Link>
        </li>
        {steps.map((s, i) => {
          const done = i < cur;
          const now = i === cur;
          return (
            <li key={s.k} className="flex items-center gap-1">
              <span aria-hidden="true" className="text-ws-muted">
                ›
              </span>
              <span
                aria-current={now ? "step" : undefined}
                className={cx(
                  "inline-flex items-center gap-1 rounded px-1.5 py-0.5",
                  now ? "bg-ws-subtle font-semibold text-ws-text" : done ? "text-ws-text" : "text-ws-muted"
                )}
              >
                {done && <CheckIcon className="h-3.5 w-3.5 text-status-success" aria-hidden="true" />}
                {s.label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
