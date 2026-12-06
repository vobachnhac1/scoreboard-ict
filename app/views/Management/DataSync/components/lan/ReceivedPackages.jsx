import React from "react";
import { Btn, Card, EmptyState, cx, ui } from "../../../../../components/ui";
import { SEND_GROUPS, groupOfTable } from "./lanUtils";

const parseAt = (v) => (v ? new Date(String(v).includes("T") ? v : String(v).replace(" ", "T") + "Z") : null);

export const sessionSource = (t, s) =>
  s?.meta_sample?.source_name || t("ui.lan.machine_ip", { ip: s?.source_ip || "?", defaultValue: "máy {{ip}}" });

export const receivedAt = (t, v) => {
  const d = parseAt(v);
  if (!d || Number.isNaN(d.getTime())) return "";
  const hm = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  const today = new Date().toDateString() === d.toDateString();
  return today ? t("ui.lan.at_today", { time: hm, defaultValue: "{{time}} hôm nay" }) : `${hm} ${d.toLocaleDateString("vi-VN")}`;
};

const Dot = ({ tone, children }) => (
  <span className="inline-flex items-center gap-1.5 text-sm text-ws-text">
    <span aria-hidden="true" className={cx("h-2 w-2 rounded-full", tone)} />
    {children}
  </span>
);

/** Figma S1e · Máy nhận: danh sách gói chờ duyệt */
export default function ReceivedPackages({ t, sessions, onOpen, onDelete }) {
  if (!sessions.length) {
    return (
      <Card padded={false}>
        <EmptyState title={t("data_sync.no_data_packages")} description={t("ui.lan.empty_hint", "Gói do máy khác gửi qua mạng nội bộ sẽ hiện ở đây để duyệt.")} />
      </Card>
    );
  }
  return (
    <div className="flex flex-col gap-3" data-testid="lan-packages">
      {sessions.map((s) => {
        const partial = s.meta_sample?.type === "partial_rows" || s.meta_sample?.scope === "partial";
        const pending = s.pending_count == null || s.pending_count > 0;
        const groups = [...new Set(String(s.table_names || "").split(",").filter(Boolean).map(groupOfTable))];
        const what = groups
          .map((k) => {
            const g = SEND_GROUPS.find((x) => x.key === k);
            return g ? t(`ui.lan.g_${k}`, g.label) : t("ui.lan.g_other", "Dữ liệu khác");
          })
          .join(" · ");
        const sheet = s.meta_sample?.sheet_name;
        return (
          <Card key={s.session_id} className="flex flex-wrap items-center gap-4">
            <div className="min-w-[240px] flex-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className={cx("break-words text-base font-semibold", ui.text)}>
                  {t("ui.lan.from", { name: sessionSource(t, s), defaultValue: "Từ {{name}}" })}
                </h3>
                {s.meta_sample?.source_name && <span className={cx("font-mono text-sm", ui.muted)}>{s.source_ip}</span>}
                {partial ? (
                  <Dot tone="bg-status-warning">{t("ui.lan.partial", "Gửi một phần")}</Dot>
                ) : (
                  <Dot tone="bg-ws-primary">{t("ui.lan.full", "Đầy đủ")}</Dot>
                )}
                {pending ? (
                  <Dot tone="bg-status-warning">{t("ui.lan.pending", "Chờ duyệt")}</Dot>
                ) : (
                  <Dot tone="bg-status-success">{t("ui.lan.applied", "Đã áp dụng")}</Dot>
                )}
              </div>
              <p className={cx("mt-1 text-sm", ui.muted)}>{partial && sheet ? sheet : what}</p>
            </div>
            <div className="text-right">
              <div className={cx(" text-base font-medium tabular-nums", ui.text)}>
                {t("ui.lan.n_records", { count: Number(s.total_records || 0).toLocaleString("vi-VN"), defaultValue: "{{count}} bản ghi" })}
              </div>
              <div className={cx("text-xs", ui.muted)}>
                {t("ui.lan.received", { at: receivedAt(t, s.received_at), defaultValue: "Nhận {{at}}" })}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* Chuẩn ERP: Từ chối gói = nguy hiểm, có hộp xác nhận (useDataSync.handleDeleteSession) */}
              <Btn variant="danger-outline" onClick={() => onDelete(s.session_id)}>
                {t("ui.lan.reject_pkg", "Từ chối gói")}
              </Btn>
              <Btn variant="primary" onClick={() => onOpen(s)}>
                {t("ui.lan.review", "Xem và duyệt")}
              </Btn>
            </div>
          </Card>
        );
      })}
      <p className={cx("text-xs", ui.muted)}>
        {t("ui.lan.list_note", "Gói đã duyệt hoặc xoá sẽ rời danh sách này. Lịch sử áp dụng xem ở nhật ký của từng nội dung.")}
      </p>
    </div>
  );
}
