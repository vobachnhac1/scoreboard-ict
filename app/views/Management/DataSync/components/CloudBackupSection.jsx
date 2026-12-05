import React from "react";
import {
  ArrowPathIcon,
  CloudArrowUpIcon,
  CloudIcon,
  ExclamationTriangleIcon,
} from "@heroicons/react/24/outline";
import { Btn, Card, EmptyState, InfoList, Kbd, Pill, ProgressBar, SectionTitle, WsDialog, cx, ui } from "../../../../components/ui";
import { cloudApi, fmtBytes, fmtDateTime, openCustomerPortal } from "../../../../common/cloudApi";
import RestoreProgress from "./RestoreProgress";


export const cloudKindLabel = (t, kind) =>
  ({
    MANUAL: t("ui.cloud.kind_manual", { defaultValue: "Thủ công" }),
    SCHEDULED: t("ui.cloud.kind_scheduled", { defaultValue: "Tự động" }),
    PRE_RESTORE: t("ui.cloud.kind_pre_restore", { defaultValue: "Trước khôi phục" }),
    TOURNAMENT_END: t("ui.cloud.kind_tournament_end", { defaultValue: "Kết thúc giải" }),
  }[kind] || kind || "—");

/** Figma S2e: dải báo vạch màu bên trái (đỏ = không dùng được, vàng = cần chú ý) */
const Banner = ({ tone = "amber", children, action }) => (
  <div
    role={tone === "red" ? "alert" : "status"}
    className={cx(
      "flex flex-wrap items-center gap-3 rounded-lg border-l-4 bg-ws-surface px-4 py-2.5 text-sm text-ws-text",
      tone === "red" ? "border-status-danger" : "border-status-warning"
    )}
  >
    <span className="min-w-[220px] flex-1">{children}</span>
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

  // Figma S2c: hộp xác nhận có thông tin bản sao lưu · S2d: tiến độ 4 bước (lấy từ backupStage)
  const [confirmB, setConfirmB] = React.useState(null);
  const [progress, setProgress] = React.useState(null); // { b, stage, done }
  const [pinnedOnly, setPinnedOnly] = React.useState(false);

  const handleRestore = async (b) => {
    setConfirmB(null);
    setProgress({ b, stage: "download", done: false });
    const poll = setInterval(async () => {
      const st = await cloudApi.status().catch(() => null);
      if (st?.backupStage) setProgress((p) => (p && !p.done ? { ...p, stage: st.backupStage } : p));
    }, 500);
    try {
      await restore(b.id);
      clearInterval(poll);
      setProgress({ b, stage: "apply", done: true });
      // Dữ liệu đã ghi xong → tải lại màn hình để mọi phần nạp dữ liệu mới
      setTimeout(() => window.location.reload(), 900);
    } catch (e) {
      clearInterval(poll);
      setProgress(null);
      showError(t("ui.cloud.restore_failed", { defaultValue: "Khôi phục thất bại" }) + ": " + e.message);
    }
  };

  const nearFull = pct >= 90;
  const shownBackups = pinnedOnly ? backups.filter((b) => b.pinned) : backups;
  const openPortal = () => openCustomerPortal().catch((e) => showError(e.message));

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
              <Btn size="sm" onClick={onOpenLicense}>
                {t("ui.cloud.go_license2", { defaultValue: "Tới License & gói" })}
              </Btn>
            )
          }
        >
          {t("ui.cloud.need_reactivation2", {
            defaultValue: "Máy này đã bị gỡ khỏi bản quyền trên cổng khách hàng, nên không sao lưu hay khôi phục từ đám mây được. Kích hoạt lại để dùng tiếp.",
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
        <Banner tone="red">
          {t("ui.cloud.require_online_backup", {
            defaultValue: "Cần internet để xác thực bản quyền. Sao lưu đám mây tạm dừng, dữ liệu trên máy vẫn an toàn.",
          })}
        </Banner>
      )}
      {connected && nearFull && (
        <Banner
          action={
            <Btn size="sm" onClick={() => setPinnedOnly((v) => !v)} aria-pressed={pinnedOnly}>
              {pinnedOnly ? t("ui.cloud.show_all", { defaultValue: "Xem tất cả" }) : t("ui.cloud.show_pinned", { defaultValue: "Xem bản đã ghim" })}
            </Btn>
          }
        >
          {t("ui.cloud.quota_warn", {
            used: fmtBytes(usedBytes),
            total: fmtBytes(quotaBytes),
            defaultValue: "Dung lượng đã dùng {{used}} / {{total}}. Khi đầy, bản cũ nhất không ghim sẽ tự xoá. Ghim các bản cần giữ trên cổng khách hàng.",
          })}
        </Banner>
      )}
      {listError && connected && (
        <Banner
          action={
            <Btn size="sm" onClick={refresh} loading={loading}>
              {t("ui.cloud.retry", { defaultValue: "Thử lại" })}
            </Btn>
          }
        >
          {/503|502|504/.test(listError)
            ? t("ui.cloud.server_busy", { defaultValue: "Máy chủ tạm không phản hồi ({{err}}). Thử lại sau ít phút.", err: listError })
            : listError}
        </Banner>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
        <Card>
          <div className={cx("text-sm font-medium", ui.text)}>{t("ui.cloud.storage", { defaultValue: "Dung lượng đã dùng" })}</div>
          <div className={cx("mt-1.5 text-[30px] font-semibold leading-9 tabular-nums tracking-tight", ui.text)}>
            {fmtBytes(usedBytes)} / {fmtBytes(quotaBytes)}
          </div>
          <ProgressBar value={pct} className="mt-2" label={t("ui.cloud.storage", { defaultValue: "Dung lượng đã dùng" })} />
          <p className={cx("mt-1 text-xs", ui.muted)}>
            {t("ui.cloud.storage_hint", { defaultValue: "Khi đầy, các bản cũ nhất không ghim sẽ tự được xoá." })}{" "}
            {connected && (
              <button type="button" onClick={openPortal} className="font-medium text-ws-primary hover:underline">
                {t("ui.cloud.pin_on_portal", { defaultValue: "Ghim trên cổng khách hàng" })}
              </button>
            )}
          </p>
        </Card>
        <Card>
          <div className={cx("text-sm font-medium", ui.text)}>{t("ui.cloud.last_backup", { defaultValue: "Lần sao lưu cuối" })}</div>
          <div className={cx("mt-1.5 text-[30px] font-semibold leading-9 tabular-nums tracking-tight", ui.text)}>{fmtDateTime(lastBackupAt)}</div>
          <p className={cx("mt-1 text-xs", ui.muted)}>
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
            <div className={cx("text-sm font-medium", ui.text)}>{t("ui.cloud.customer", { defaultValue: "Khách hàng" })}</div>
            {status &&
              (connected ? (
                <Pill tone="green" dot>{t("ui.cloud.connected", { defaultValue: "Đã kết nối" })}</Pill>
              ) : (
                <Pill tone="amber" dot>{t("ui.cloud.not_connected_short", { defaultValue: "Chưa kết nối máy chủ" })}</Pill>
              ))}
          </div>
          <div className={cx("mt-1.5 truncate text-[30px] font-semibold leading-9 tracking-tight", ui.text)}>{status?.customer?.name || "—"}</div>
          <p className={cx("mt-1 text-xs", ui.muted)}>
            {t("ui.cloud.last_online", { defaultValue: "Xác thực online lần cuối" })}: {fmtDateTime(status?.lastOnlineAt)}
          </p>
        </Card>
      </div>

      {pinnedOnly && (
        <p className={cx("text-sm", ui.muted)}>
          {t("ui.cloud.pinned_filter", { defaultValue: "Đang xem {{n}} bản đã ghim.", n: shownBackups.length })}{" "}
          <button type="button" className="font-medium text-ws-primary hover:underline" onClick={() => setPinnedOnly(false)}>
            {t("ui.cloud.show_all", { defaultValue: "Xem tất cả" })}
          </button>
        </p>
      )}
      {shownBackups.length > 0 ? (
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
              {shownBackups.map((b) => (
                <tr key={b.id} className={ui.tr}>
                  <td className={cx(ui.td, "whitespace-nowrap font-mono")}>{fmtDateTime(b.createdAt)}</td>
                  <td className={ui.td}>{b.device?.name || b.device?.deviceId || "—"}</td>
                  <td className={ui.td}>
                    {cloudKindLabel(t, b.kind)}
                  </td>
                  <td className={cx(ui.td, "whitespace-nowrap font-mono")}>{fmtBytes(b.sizeBytes)}</td>
                  <td className={cx(ui.td, "max-w-[260px] truncate", ui.muted)} title={b.note || b.meta?.label || ""}>
                    {[b.pinned && t("ui.cloud.pinned", { defaultValue: "Đã ghim" }), b.note || b.meta?.label].filter(Boolean).join(" · ")}
                  </td>
                  <td className={cx(ui.td, "text-right")}>
                    <Btn
                      size="sm"
                      onClick={() => setConfirmB(b)}
                      disabled={!!busy || !connected}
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

      {/* Figma S2c */}
      <WsDialog
        open={!!confirmB}
        onClose={() => setConfirmB(null)}
        width={532}
        title={
          <span className="text-status-danger">
            {t("ui.cloud.restore_q", { date: fmtDateTime(confirmB?.createdAt), defaultValue: "Khôi phục bản {{date}}?" })}
          </span>
        }
        description={t("ui.cloud.restore_q_desc", {
          defaultValue:
            "Dữ liệu giải trên máy sẽ được thay bằng bản này. Trước khi khôi phục, máy tự sao lưu dữ liệu hiện tại lên đám mây. Thông tin bản quyền được giữ nguyên.",
        })}
        footer={
          <>
            <Btn variant="danger-outline" onClick={() => handleRestore(confirmB)}>
              {t("ui.cloud.restore_this", { defaultValue: "Khôi phục bản này" })}
            </Btn>
            <Btn variant="primary" autoFocus onClick={() => setConfirmB(null)}>
              {t("common.cancel_short", { defaultValue: "Huỷ" })}
              <span aria-hidden="true">
                <Kbd className="border-ws-on-primary text-ws-on-primary">Esc</Kbd>
              </span>
            </Btn>
          </>
        }
      >
        {confirmB && (
          <>
            <div className="rounded-lg bg-ws-subtle px-3.5 py-1">
              <InfoList
                rows={[
                  {
                    key: "at",
                    label: t("ui.cloud.backup_label", { defaultValue: "Bản sao lưu" }),
                    value: `${fmtDateTime(confirmB.createdAt)} · ${cloudKindLabel(t, confirmB.kind)}`,
                  },
                  { key: "dev", label: t("ui.cloud.made_by", { defaultValue: "Máy tạo" }), value: confirmB.device?.name || confirmB.device?.deviceId || "—" },
                  { key: "size", label: t("ui.cloud.col_size", { defaultValue: "Kích thước" }), value: fmtBytes(confirmB.sizeBytes), mono: true },
                  (confirmB.note || confirmB.meta?.label || confirmB.pinned) && {
                    key: "note",
                    label: t("ui.cloud.col_note", { defaultValue: "Ghi chú" }),
                    value: [confirmB.pinned && t("ui.cloud.pinned", { defaultValue: "Đã ghim" }), confirmB.note || confirmB.meta?.label].filter(Boolean).join(" · "),
                  },
                ]}
              />
            </div>
            <p className={cx("mt-3 text-sm", ui.muted)}>
              {t("ui.cloud.restore_after", {
                date: fmtDateTime(confirmB.createdAt),
                defaultValue: "Sau khi khôi phục, các thay đổi từ {{date}} đến giờ chỉ còn trong bản \"Trước khôi phục\".",
              })}
            </p>
          </>
        )}
      </WsDialog>

      {/* Figma S2d: các bước theo đúng thứ tự máy chạy */}
      {progress && (
        <RestoreProgress
          t={t}
          title={t("ui.cloud.restoring_title", { date: fmtDateTime(progress.b.createdAt), defaultValue: "Đang khôi phục bản {{date}}" })}
          description={t("ui.cloud.restoring_desc", { defaultValue: "Có thể mất vài phút. Không tắt máy." })}
          steps={[
            { key: "download", label: t("ui.cloud.step_download", { defaultValue: "Tải bản sao lưu" }) },
            { key: "verify", label: t("ui.cloud.step_verify", { defaultValue: "Kiểm tra toàn vẹn" }) },
            { key: "pre_backup", label: t("ui.cloud.step_pre_backup", { defaultValue: "Sao lưu dữ liệu hiện tại lên đám mây" }) },
            { key: "apply", label: t("ui.cloud.step_apply", { defaultValue: "Ghi vào máy và tải lại màn hình" }) },
          ]}
          current={progress.stage}
          doneAll={progress.done}
        />
      )}
    </section>
  );
};

export default CloudBackupSection;
