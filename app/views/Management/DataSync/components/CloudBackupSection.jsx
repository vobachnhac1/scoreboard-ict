import React from "react";
import {
  ArrowPathIcon,
  ArrowUturnLeftIcon,
  CloudArrowUpIcon,
  CloudIcon,
  ExclamationTriangleIcon,
} from "@heroicons/react/24/outline";
import { Btn, Card, EmptyState, Pill, ProgressBar, SectionTitle, cx, ui } from "../../../../components/ui";
import { fmtBytes, fmtDateTime } from "../../../../common/cloudApi";

const KIND_TONE = { MANUAL: "blue", SCHEDULED: "slate", PRE_RESTORE: "amber", TOURNAMENT_END: "green" };

export const cloudKindLabel = (t, kind) =>
  ({
    MANUAL: t("ui.cloud.kind_manual", { defaultValue: "Thủ công" }),
    SCHEDULED: t("ui.cloud.kind_scheduled", { defaultValue: "Tự động" }),
    PRE_RESTORE: t("ui.cloud.kind_pre_restore", { defaultValue: "Trước khôi phục" }),
    TOURNAMENT_END: t("ui.cloud.kind_tournament_end", { defaultValue: "Kết thúc giải" }),
  }[kind] || kind || "—");

const Banner = ({ tone = "amber", children, action }) => (
  <div
    role="status"
    className={cx(
      "flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm",
      tone === "red"
        ? "border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200"
        : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
    )}
  >
    <ExclamationTriangleIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
    <span className="min-w-[220px] flex-1 font-medium">{children}</span>
    {action}
  </div>
);

/** Sao lưu đám mây: dung lượng, sao lưu ngay, danh sách bản sao lưu, khôi phục */
const CloudBackupSection = ({ t, cloud, showConfirm, showDanger, showAlert, showSuccess, showError, onOpenLicense }) => {
  const { status, backups, quota, loading, listError, busy, latest, refresh, backupNow, restore } = cloud;

  const quotaBytes = quota?.quotaBytes || status?.quota?.quotaBytes || 314572800;
  const usedBytes = quota?.usedBytes ?? status?.quota?.usedBytes ?? 0;
  const pct = quotaBytes ? (usedBytes / quotaBytes) * 100 : 0;
  const connected = !!status?.connected && status?.backupEnabled !== false;
  const lastBackupAt = latest?.createdAt || status?.lastBackupAt;

  const handleBackupNow = async () => {
    try {
      await backupNow();
      showSuccess(t("ui.cloud.backup_done", { defaultValue: "Đã sao lưu dữ liệu lên đám mây." }));
    } catch (e) {
      showError(t("ui.cloud.backup_failed", { defaultValue: "Sao lưu thất bại" }) + ": " + e.message);
    }
  };

  const handleRestore = async (b) => {
    // Figma S2c: hộp Nguy hiểm chuẩn; dòng phụ nói rõ phần mềm tự sao lưu trước
    const ok = await (showDanger || showConfirm)(
      t("ui.cloud.restore_danger_body", {
        date: fmtDateTime(b.createdAt),
        defaultValue: "Dữ liệu giải đấu trên máy này sẽ được thay thế bằng bản sao lưu lúc {{date}}. Thông tin bản quyền được giữ nguyên.",
      }),
      {
        note: t("ui.cloud.restore_danger_note", { defaultValue: "Phần mềm tự sao lưu dữ liệu hiện tại lên đám mây trước khi khôi phục." }),
        title: t("ui.cloud.restore_title", { defaultValue: "Khôi phục dữ liệu" }),
        confirmText: t("ui.cloud.restore", { defaultValue: "Khôi phục" }),
      }
    );
    if (!ok) return;
    try {
      await restore(b.id);
      await showAlert(
        t("ui.cloud.restore_done", { defaultValue: "Khôi phục thành công. Màn hình sẽ được tải lại để cập nhật dữ liệu." }),
        { title: t("ui.cloud.restore_title", { defaultValue: "Khôi phục dữ liệu" }) }
      );
      window.location.reload();
    } catch (e) {
      showError(t("ui.cloud.restore_failed", { defaultValue: "Khôi phục thất bại" }) + ": " + e.message);
    }
  };

  return (
    <section aria-labelledby="cloud-backups-title" className="flex flex-col gap-3">
      <SectionTitle
        title={<span id="cloud-backups-title">{t("ui.cloud.title", { defaultValue: "Sao lưu đám mây" })}</span>}
        description={t("ui.cloud.desc", {
          defaultValue: "Bản sao lưu được lưu trên máy chủ DigiSports, dùng chung dung lượng cho mọi máy của đơn vị.",
        })}
        actions={
          <>
            <Btn size="sm" icon={ArrowPathIcon} onClick={refresh} loading={loading} disabled={!!busy}>
              {t("data_sync.refresh_list")}
            </Btn>
            <Btn
              size="sm"
              variant="primary"
              icon={CloudArrowUpIcon}
              onClick={handleBackupNow}
              loading={busy === "backup"}
              disabled={!connected || !!busy}
            >
              {busy === "backup"
                ? t("ui.cloud.backing_up", { defaultValue: "Đang sao lưu…" })
                : t("ui.cloud.backup_now", { defaultValue: "Sao lưu ngay" })}
            </Btn>
          </>
        }
      />

      {status?.needReactivation ? (
        <Banner
          tone="red"
          action={
            onOpenLicense && (
              <Btn size="sm" variant="danger-outline" onClick={onOpenLicense}>
                {t("ui.cloud.go_license", { defaultValue: "Tới màn bản quyền" })}
              </Btn>
            )
          }
        >
          {t("ui.cloud.need_reactivation", {
            defaultValue: "Máy này đã bị gỡ khỏi bản quyền trên máy chủ. Vui lòng kích hoạt lại để dùng sao lưu đám mây.",
          })}
        </Banner>
      ) : status?.backupEnabled === false ? (
        <Banner>{t("ui.cloud.disabled", { defaultValue: "Máy chủ chưa bật tính năng sao lưu đám mây." })}</Banner>
      ) : status && !connected ? (
        <Banner>
          {status.license
            ? t("ui.cloud.not_connected", {
                defaultValue: "Máy chưa kết nối được máy chủ đám mây. Hãy kiểm tra internet rồi bấm Làm mới.",
              })
            : t("ui.cloud.no_license", { defaultValue: "Cần kích hoạt bản quyền để dùng sao lưu đám mây." })}
        </Banner>
      ) : null}
      {status?.offline?.requireOnline && (
        <Banner tone="red">{t("ui.cloud.require_online", { defaultValue: "Cần kết nối internet để xác thực bản quyền" })}</Banner>
      )}
      {listError && connected && <Banner>{listError}</Banner>}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
        <Card>
          <div className={cx("text-sm font-semibold", ui.muted)}>{t("ui.cloud.storage", { defaultValue: "Dung lượng đã dùng" })}</div>
          <div className={cx("mt-1 text-lg font-bold tabular-nums", ui.text)}>
            {fmtBytes(usedBytes)} <span className={cx("text-sm font-medium", ui.muted)}>/ {fmtBytes(quotaBytes)}</span>
          </div>
          <ProgressBar value={pct} className="mt-2" label={t("ui.cloud.storage", { defaultValue: "Dung lượng đã dùng" })} />
          <p className={cx("mt-2 text-xs", ui.muted)}>
            {t("ui.cloud.storage_hint", { defaultValue: "Khi đầy, các bản cũ nhất không ghim sẽ tự được xoá." })}
          </p>
        </Card>
        <Card>
          <div className={cx("text-sm font-semibold", ui.muted)}>{t("ui.cloud.last_backup", { defaultValue: "Lần sao lưu cuối" })}</div>
          <div className={cx("mt-1 text-lg font-bold", ui.text)}>{fmtDateTime(lastBackupAt)}</div>
          <p className={cx("mt-2 text-xs", ui.muted)}>
            {status?.autoBackup?.enabled !== false
              ? t("ui.cloud.auto_every", {
                  hours: status?.autoBackup?.intervalHours || 24,
                  defaultValue: "Tự động sao lưu mỗi {{hours}} giờ khi có internet",
                })
              : t("ui.cloud.auto_off", { defaultValue: "Tự động sao lưu đang tắt" })}
          </p>
        </Card>
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className={cx("text-sm font-semibold", ui.muted)}>{t("ui.cloud.customer", { defaultValue: "Khách hàng" })}</div>
            {status &&
              (connected ? (
                <Pill tone="green" dot>{t("ui.cloud.connected", { defaultValue: "Đã kết nối" })}</Pill>
              ) : (
                <Pill tone="amber" dot>{t("ui.cloud.not_connected_short", { defaultValue: "Chưa kết nối máy chủ" })}</Pill>
              ))}
          </div>
          <div className={cx("mt-1 truncate text-lg font-bold", ui.text)}>{status?.customer?.name || "—"}</div>
          <p className={cx("mt-2 text-xs", ui.muted)}>
            {t("ui.cloud.last_online", { defaultValue: "Xác thực online lần cuối" })}: {fmtDateTime(status?.lastOnlineAt)}
          </p>
        </Card>
      </div>

      {backups.length > 0 ? (
        <div className={ui.tableWrap}>
          <table className={cx(ui.table, "min-w-[720px]")}>
            <thead>
              <tr>
                <th scope="col" className={ui.th}>{t("ui.cloud.col_time", { defaultValue: "Thời gian" })}</th>
                <th scope="col" className={ui.th}>{t("ui.cloud.col_device", { defaultValue: "Máy" })}</th>
                <th scope="col" className={ui.th}>{t("ui.cloud.col_kind", { defaultValue: "Loại" })}</th>
                <th scope="col" className={ui.th}>{t("ui.cloud.col_size", { defaultValue: "Kích thước" })}</th>
                <th scope="col" className={ui.th}>{t("ui.cloud.col_note", { defaultValue: "Ghi chú" })}</th>
                <th scope="col" className={cx(ui.th, "text-right")}>
                  <span className="sr-only">{t("ui.cloud.restore", { defaultValue: "Khôi phục" })}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {backups.map((b) => (
                <tr key={b.id} className={ui.tr}>
                  <td className={cx(ui.td, "whitespace-nowrap tabular-nums")}>{fmtDateTime(b.createdAt)}</td>
                  <td className={ui.td}>{b.device?.name || b.device?.deviceId || "—"}</td>
                  <td className={ui.td}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Pill tone={KIND_TONE[b.kind] || "slate"}>{cloudKindLabel(t, b.kind)}</Pill>
                      {b.pinned && <Pill tone="purple">{t("ui.cloud.pinned", { defaultValue: "Đã ghim" })}</Pill>}
                    </div>
                  </td>
                  <td className={cx(ui.td, "whitespace-nowrap tabular-nums")}>{fmtBytes(b.sizeBytes)}</td>
                  <td className={cx(ui.td, "max-w-[260px] truncate")} title={b.note || b.meta?.label || ""}>
                    {b.note || b.meta?.label || "—"}
                  </td>
                  <td className={cx(ui.td, "text-right")}>
                    <Btn
                      size="sm"
                      variant="ghost"
                      icon={ArrowUturnLeftIcon}
                      onClick={() => handleRestore(b)}
                      disabled={!!busy}
                      loading={busy === "restore"}
                    >
                      {t("ui.cloud.restore", { defaultValue: "Khôi phục" })}
                    </Btn>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Card padded={false}>
          <EmptyState
            icon={CloudIcon}
            title={loading ? t("ui.cloud.loading", { defaultValue: "Đang tải…" }) : t("ui.cloud.empty", { defaultValue: "Chưa có bản sao lưu đám mây" })}
            description={
              connected
                ? t("ui.cloud.empty_desc", { defaultValue: "Bấm “Sao lưu ngay” để tạo bản sao lưu đầu tiên." })
                : undefined
            }
          />
        </Card>
      )}
    </section>
  );
};

export default CloudBackupSection;
