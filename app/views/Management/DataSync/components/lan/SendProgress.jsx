import React, { useEffect, useState } from "react";
import { Btn, ProgressBar, cx, ui } from "../../../../../components/ui";
import { SEND_GROUPS, groupOfTable } from "./lanUtils";

/**
 * Figma S1c "Đang gửi sang {máy}" · S1d "Mất kết nối với {máy}" – bảng nổi góc dưới phải.
 * Tiến độ theo nhóm dữ liệu, lô i/n, thời gian còn lại; lỗi giữ lô đang dở để gửi tiếp.
 */
export default function SendProgress({ t, job, onStop, onResume, onDismiss }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (job?.status !== "sending") return undefined;
    const id = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, [job?.status]);
  if (!job) return null;

  const n = job.batches.length;
  const next = job.next || 0;
  const sentRows = job.batches.slice(0, next).reduce((a, b) => a + b.rows.length, 0);

  const groups = [];
  job.batches.forEach((b, i) => {
    const key = groupOfTable(b.table);
    let g = groups.find((x) => x.key === key);
    if (!g) {
      const def = SEND_GROUPS.find((x) => x.key === key);
      g = { key, label: def ? t(`ui.lan.g_${key}`, def.label) : t("ui.lan.g_other", "Dữ liệu khác"), total: 0, sent: 0 };
      groups.push(g);
    }
    g.total += b.rows.length;
    if (i < next) g.sent += b.rows.length;
  });

  const failed = job.status === "failed";
  const stopped = job.status === "stopped";
  const done = job.status === "done";
  const sentSince = job.batches.slice(job.resumedFrom || 0, next).reduce((a, b) => a + b.rows.length, 0);
  const elapsed = (Date.now() - (job.resumedAt || Date.now())) / 1000;
  const left = sentSince > 0 && elapsed > 0 ? Math.round(((job.total - sentRows) / sentSince) * elapsed) : null;
  const current = groups.find((g) => g.sent < g.total);

  return (
    <section
      role="status"
      aria-live="polite"
      data-testid="lan-send-progress"
      className={cx(
        "fixed bottom-6 right-6 z-[70] w-[min(400px,calc(100vw-3rem))] rounded-lg border bg-ws-surface p-4 shadow-xl",
        failed ? "border-status-danger" : "border-ws-line"
      )}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className={cx("min-w-0 break-words text-sm font-semibold", failed ? "text-status-danger" : ui.text)}>
          {failed
            ? t("ui.lan.lost_title", { name: job.target, defaultValue: "Mất kết nối với {{name}}" })
            : stopped
              ? t("ui.lan.stopped_title", { name: job.target, defaultValue: "Đã dừng gửi sang {{name}}" })
              : done
                ? t("ui.lan.done_title", { name: job.target, defaultValue: "Đã gửi xong sang {{name}}" })
                : t("ui.lan.sending_title", { name: job.target, defaultValue: "Đang gửi sang {{name}}" })}
        </h2>
        <span className={cx("shrink-0 font-mono text-xs", ui.muted)}>
          {failed || stopped
            ? t("ui.lan.stuck_at", { i: next + 1, n, defaultValue: "dừng ở lô {{i}}/{{n}}" })
            : t("ui.lan.batch", { i: Math.min(next + (done ? 0 : 1), n), n, defaultValue: "lô {{i}}/{{n}}" })}
        </span>
      </div>

      {(failed || stopped) && (
        <p className={cx("mt-2 text-sm", ui.muted)}>
          {t("ui.lan.partial_sent", {
            sent: sentRows.toLocaleString("vi-VN"),
            total: job.total.toLocaleString("vi-VN"),
            name: job.target,
            defaultValue: "Đã gửi {{sent}}/{{total}} bản ghi. Phần đã gửi đang chờ duyệt bên {{name}}.",
          })}{" "}
          {failed && t("ui.lan.check_other", "Kiểm tra máy đó còn mở và cùng mạng, rồi gửi tiếp.")}
        </p>
      )}
      {/* Chuẩn ERP: lý do lỗi đọc được (trước: chữ đều nhỏ ở góc dưới) */}
      {failed && job.error ? (
        <p className="mt-2 break-words text-sm text-status-danger">
          {t("ui.lan.fail_reason", { reason: job.error, defaultValue: "Lý do: {{reason}}" })}
        </p>
      ) : null}

      <div className="mt-3 flex flex-col gap-3">
        {(failed || stopped ? (current ? [current] : []) : groups).map((g) => {
          const pct = g.total ? Math.round((g.sent / g.total) * 100) : 100;
          const complete = g.sent >= g.total;
          return (
            <div key={g.key} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className={cx("truncate", ui.text)}>{g.label}</span>
                {complete ? (
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-sm text-ws-text">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-success" />
                    {t("ui.lan.group_done", "Xong")}
                  </span>
                ) : (
                  <span className={cx("shrink-0 text-xs tabular-nums", ui.muted)}>
                    {g.sent}/{g.total}
                    {!failed && !stopped && ` · ${pct}%`}
                  </span>
                )}
              </div>
              <ProgressBar
                value={pct}
                label={g.label}
                barClassName={failed ? "bg-status-danger" : complete ? "bg-status-success" : "bg-ws-primary"}
              />
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span className={cx("text-xs", ui.muted)}>
          {job.status === "sending" && left != null ? t("ui.lan.time_left", { s: left, defaultValue: "Còn khoảng {{s}} giây" }) : ""}
        </span>
        <div className="flex shrink-0 gap-2">
          {job.status === "sending" && (
            <Btn size="sm" onClick={onStop}>
              {t("ui.lan.stop", "Dừng gửi")}
            </Btn>
          )}
          {(failed || stopped || done) && (
            <Btn size="sm" variant="ghost" onClick={onDismiss}>
              {t("ui.lan.close", "Đóng")}
            </Btn>
          )}
          {(failed || stopped) && (
            <Btn size="sm" variant="primary" onClick={onResume} data-testid="lan-send-resume">
              {t("ui.lan.resume_from", { i: next + 1, defaultValue: "Gửi tiếp từ lô {{i}}" })}
            </Btn>
          )}
        </div>
      </div>
    </section>
  );
}
