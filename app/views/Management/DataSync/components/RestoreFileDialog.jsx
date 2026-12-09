import React, { useEffect, useState } from "react";
import { Btn, Checkbox, InfoList, Kbd, WsDialog, cx, ui } from "../../../../components/ui";
import { fmtBytes, fmtDateTime } from "../../../../common/cloudApi";

/**
 * Figma S2a: "Khôi phục từ tệp này?" – xem trước nội dung tệp (máy chủ nội bộ đọc, chưa ghi gì),
 * tuỳ chọn tải bản sao lưu dữ liệu hiện tại về trước, nhắc khi đang có trận.
 */
export default function RestoreFileDialog({ t, state, onCancel, onConfirm }) {
  const [backupFirst, setBackupFirst] = useState(true);
  useEffect(() => {
    if (state) setBackupFirst(true);
  }, [state?.file]);
  const info = state?.info;
  const err = state?.error;
  const loading = !!state?.loading;

  const contents = info
    ? [
        info.dkContents ? t("ui.restore.n_dk", "{{n}} Đối kháng", { n: info.dkContents }) : null,
        info.teamContents ? t("ui.restore.n_team", "{{n}} Quyền / Võ nhạc", { n: info.teamContents }) : null,
      ]
        .filter(Boolean)
        .join(" · ") || t("ui.restore.n_contents", "{{n}} nội dung", { n: info.contents || 0 })
    : "";

  return (
    <WsDialog
      open={!!state}
      onClose={onCancel}
      width={540}
      title={<span className="text-status-danger">{t("ui.restore.file_title", "Khôi phục từ tệp này?")}</span>}
      description={t(
        "ui.restore.file_desc",
        "Toàn bộ dữ liệu giải trên máy sẽ được thay bằng dữ liệu trong tệp, sau đó phần mềm tự khởi động lại. Thông tin bản quyền giữ nguyên."
      )}
      footer={
        <>
          <Btn variant="danger-outline" className="mr-auto" disabled={!info || loading} onClick={() => onConfirm(backupFirst)} data-testid="restore-file-confirm">
            {t("ui.restore.file_ok", "Khôi phục và khởi động lại")}
          </Btn>
          <Btn variant="primary" onClick={onCancel} autoFocus>
            {t("common.cancel_short", "Huỷ")}
            <span aria-hidden="true">
              <Kbd className="border-ws-on-primary text-ws-on-primary">Esc</Kbd>
            </span>
          </Btn>
        </>
      }
    >
      <div className="rounded-lg bg-ws-subtle px-3.5 py-1">
        <div className="flex items-center justify-between gap-3 py-2.5 text-sm">
          <span className="min-w-0 truncate font-mono font-medium text-ws-text" title={state?.file?.name}>
            {state?.file?.name}
          </span>
          {loading ? (
            <span className={ui.muted}>{t("ui.restore.checking", "Đang kiểm tra…")}</span>
          ) : err ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 text-status-danger">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-danger" />
              {t("ui.restore.invalid", "Tệp không hợp lệ")}
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1.5 text-ws-text">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-status-success" />
              {t("ui.restore.valid", "Tệp hợp lệ")}
            </span>
          )}
        </div>
        {err && (
          <p role="alert" className="border-t border-ws-line py-2.5 text-sm text-status-danger">
            {err}
          </p>
        )}
        {info && (
          <InfoList
            rows={[
              { key: "name", label: t("ui.restore.tournament", "Giải trong tệp"), value: info.tournamentName || "—" },
              { key: "ct", label: t("ui.restore.contents", "Nội dung"), value: contents },
              (info.createdAt || info.latestChangeAt) && {
                key: "at",
                label: info.createdAt ? t("ui.restore.created", "Tạo lúc") : t("ui.restore.latest", "Dữ liệu mới nhất"),
                value: fmtDateTime(info.createdAt || info.latestChangeAt),
              },
              { key: "size", label: t("ui.restore.size", "Kích thước"), value: fmtBytes(info.sizeBytes), mono: true },
            ]}
          />
        )}
      </div>
      <div className="mt-3">
        <Checkbox
          id="restore-backup-first"
          checked={backupFirst}
          onChange={setBackupFirst}
          label={t("ui.restore.backup_first", "Tải bản sao lưu dữ liệu hiện tại về máy trước khi khôi phục")}
        />
        <p className={cx("mt-1 pl-8 text-xs", ui.muted)}>
          {t("ui.restore.safety_note", "Phần mềm cũng luôn giữ một bản sao trong thư mục dữ liệu (backups/pre-restore).")}
        </p>
      </div>
      {state?.matchLive && (
        <p className="mt-2 text-sm text-status-warning">{t("ui.restore.match_live", "Đang có trận thi, hãy khôi phục sau khi trận kết thúc.")}</p>
      )}
    </WsDialog>
  );
}
