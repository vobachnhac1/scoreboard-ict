import React from "react";
import { cx } from "../../../../components/ui";
import { BrandMark, BrandWordmark } from "../../../../components/Layout/Sidebar";

/**
 * Figma S2b (toàn màn hình, có logo) / S2d (hộp thoại): các bước khôi phục.
 * steps: [{ key, label, note? }] theo đúng thứ tự máy chạy (note: dòng phụ khi bước đang chạy, vd dung lượng đã tải);
 * current: key bước đang chạy; doneAll: đã xong hết.
 */
export default function RestoreProgress({ t, title, description, steps, current, doneAll = false, overlay = false }) {
  const idx = doneAll ? steps.length : Math.max(0, steps.findIndex((s) => s.key === current));
  const pct = Math.round(((doneAll ? steps.length : idx + 0.5) / steps.length) * 100);
  const stateOf = (i) => (i < idx ? "done" : i === idx && !doneAll ? "now" : doneAll ? "done" : "todo");
  const label = {
    done: t("ui.restore.st_done", "xong"),
    now: t("ui.restore.st_now", "đang làm"),
    todo: t("ui.restore.st_todo", "chờ"),
  };

  const card = (
    <div
      className={cx("w-full max-w-[500px] rounded-lg border border-ws-line bg-ws-surface px-8 py-7", !overlay && "shadow-2xl")}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="restore-progress-title"
      aria-describedby="restore-progress-desc"
      data-testid="restore-progress"
    >
      {overlay && (
        <span className="mb-5 flex items-center gap-2">
          <BrandMark className="h-6 w-6" />
          <BrandWordmark className="h-[18px] w-[86px]" />
        </span>
      )}
      <h2 id="restore-progress-title" className="text-base font-semibold leading-6 text-ws-text">
        {title}
      </h2>
      <p id="restore-progress-desc" className="mt-2 text-sm text-ws-muted">
        {description}
      </p>
      <ol className="mt-4 flex flex-col gap-3" aria-live="polite">
        {steps.map((s, i) => {
          const st = stateOf(i);
          return (
            <li key={s.key} className="flex items-start gap-3" aria-current={st === "now" ? "step" : undefined}>
              <span
                aria-hidden="true"
                className={cx(
                  "mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full",
                  st === "done" ? "bg-status-success" : st === "now" ? "animate-pulse bg-ws-primary" : "bg-ws-control"
                )}
              />
              <span className={cx("min-w-0 flex-1 text-sm", st === "todo" ? "text-ws-muted" : "font-medium text-ws-text")}>
                {s.label}
                {st === "now" && s.note && (
                  <span className="mt-0.5 block font-mono text-xs font-normal text-ws-muted" data-testid="restore-step-note">{s.note}</span>
                )}
              </span>
              <span className={cx("text-xs", st === "now" ? "text-ws-primary" : "text-ws-muted")}>{label[st]}</span>
            </li>
          );
        })}
      </ol>
      <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-ws-subtle" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-ws-primary transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );

  return (
    <div className={cx("fixed inset-0 z-[10000] flex items-center justify-center p-6", overlay ? "bg-ws-bg" : "bg-slate-900/40")}>{card}</div>
  );
}
