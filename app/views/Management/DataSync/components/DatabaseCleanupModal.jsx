import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowPathIcon, LockClosedIcon } from "@heroicons/react/24/outline";
import { Btn, Checkbox, Kbd, WsDialog, cx, ui } from "../../../../components/ui";

const CONFIRM_WORD = "XOÁ";
// Chấp nhận cả "XÓA" (dấu đặt kiểu cũ) và gõ thường
const isConfirmed = (v) => ["XOÁ", "XÓA"].includes(String(v || "").trim().toUpperCase().normalize("NFC"));

// Nhóm dữ liệu dễ hiểu thay cho tên bảng SQL. Bảng cấu hình chỉ để ở dòng "được bảo vệ" (không cho chọn),
// đúng lời hứa "không ảnh hưởng bản quyền và cấu hình".
const GROUPS = [
  { key: "dk", label: "Trận Đối kháng", unit: "trận", tables: ["competition_match", "competition_match_history"], countTable: "competition_match" },
  { key: "team", label: "Lượt thi Quyền / Võ nhạc", unit: "lượt", tables: ["competition_match_team_athlete", "competition_match_team_history"], countTable: "competition_match_team_athlete" },
  { key: "staging", label: "Gói dữ liệu nhận chờ duyệt", unit: "bản ghi", tables: ["sync_staging", "sync_staging_sessions"] },
  { key: "referees", label: "Trọng tài", unit: "người", tables: ["referees"] },
  { key: "online", label: "Liên kết giải trực tuyến", unit: "dòng", tables: ["online_link", "online_link_rows"] },
  { key: "courtsync", label: "Hàng đợi gửi dữ liệu giữa các sân", unit: "mục", tables: ["court_sync_conflict", "court_sync_outbox", "court_sync_state", "court_transfer_outbox"] },
  { key: "logos", label: "Logo giải", unit: "ảnh", tables: ["logos"] },
];
const CONFIG_TABLES = ["config_values", "initconfig", "license_activation", "license_child", "commons"];

/**
 * Figma S2f: "Dọn dữ liệu trên máy này" – hộp Nguy hiểm.
 * Mỗi dòng là một nhóm dữ liệu (bảng) kèm số dòng; nhóm bản quyền/cấu hình được bảo vệ, không chọn được.
 * Nút xoá chỉ bật khi đã chọn ít nhất 1 nhóm và gõ đúng XOÁ.
 */
const DatabaseCleanupModal = ({
  show,
  allDatabaseTables,
  selectedTablesToDelete,
  loadingCleanup,
  handleTableDeleteToggle,
  handleDeleteTables,
  onClose,
}) => {
  const { t } = useTranslation();
  const [typed, setTyped] = useState("");
  useEffect(() => {
    if (!show) setTyped("");
  }, [show]);

  const byName = Object.fromEntries(allDatabaseTables.map((tb) => [tb.name, tb]));
  const known = new Set([...GROUPS.flatMap((g) => g.tables), ...CONFIG_TABLES]);
  const groups = GROUPS.map((g) => ({ ...g, present: g.tables.filter((n) => byName[n] && !byName[n].isSyncable) }))
    .filter((g) => g.present.length);
  const others = allDatabaseTables.filter((tb) => !tb.isSyncable && !known.has(tb.name)).map((tb) => tb.name);
  if (others.length) groups.push({ key: "other", label: t("ui.cleanup.g_other", "Dữ liệu khác"), unit: "dòng", present: others, hint: others.join(", ") });

  const sel = new Set(selectedTablesToDelete);
  const isOn = (g) => g.present.every((n) => sel.has(n));
  const toggleGroup = (g) => {
    const on = isOn(g);
    g.present.forEach((n) => {
      if (sel.has(n) === on) handleTableDeleteToggle(n);
    });
  };
  const count = groups.filter(isOn).length;
  const canDelete = count > 0 && isConfirmed(typed) && !loadingCleanup;
  const groupMeta = (g) => {
    const n = g.countTable && byName[g.countTable] ? byName[g.countTable].rows : g.present.reduce((a, x) => a + (byName[x]?.rows || 0), 0);
    return n == null ? "" : `${n.toLocaleString("vi-VN")} ${t(`ui.cleanup.unit_${g.key}`, g.unit)}`;
  };

  const submit = async () => {
    if (!canDelete) return;
    await handleDeleteTables();
    setTyped("");
  };

  return (
    <WsDialog
      open={show}
      onClose={onClose}
      width={560}
      title={<span className="text-status-danger">{t("ui.cleanup.title", "Dọn dữ liệu trên máy này")}</span>}
      description={t(
        "ui.cleanup.desc",
        "Xoá vĩnh viễn các nhóm dữ liệu đã chọn. Nên sao lưu trước. Không ảnh hưởng bản quyền và cấu hình."
      )}
      footer={
        <>
          <Btn variant="danger-outline" className="mr-auto" disabled={!canDelete} loading={loadingCleanup} onClick={submit} data-testid="cleanup-confirm">
            {t("ui.cleanup.ok", { count, defaultValue: "Xoá {{count}} nhóm" })}
          </Btn>
          <Btn variant="primary" onClick={onClose}>
            {t("ui.cleanup.cancel", "Huỷ")}
            <span aria-hidden="true">
              <Kbd className="ml-2 border-ws-on-primary text-ws-on-primary">Esc</Kbd>
            </span>
          </Btn>
        </>
      }
    >
      {loadingCleanup && allDatabaseTables.length === 0 ? (
        <div className={cx("flex items-center justify-center gap-2 py-12 text-sm", ui.muted)}>
          <ArrowPathIcon className="h-4 w-4 animate-spin" aria-hidden="true" />
          {t("data_sync.loading_data_structure")}
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <ul className="flex flex-col rounded-lg border border-ws-line" data-testid="cleanup-groups">
            {groups.map((g) => {
              const id = `cleanup-g-${g.key}`;
              return (
                <li key={g.key} className="flex items-center justify-between gap-3 border-b border-ws-line px-4 py-3 last:border-b-0">
                  <Checkbox
                    id={id}
                    checked={isOn(g)}
                    onChange={() => toggleGroup(g)}
                    label={
                      <span className="min-w-0">
                        <span className="font-medium">{g.key === "other" ? g.label : t(`ui.cleanup.g_${g.key}`, g.label)}</span>
                        {g.hint && <span className={cx("block truncate font-mono text-xs", ui.muted)}>{g.hint}</span>}
                      </span>
                    }
                  />
                  <span className={cx("shrink-0 text-sm tabular-nums", ui.muted)}>{groupMeta(g)}</span>
                </li>
              );
            })}
            <li className="flex items-center justify-between gap-3 bg-ws-subtle px-4 py-3">
                <Checkbox
                  id="cleanup-protected"
                  checked
                  disabled
                  onChange={() => {}}
                  className="cursor-not-allowed opacity-70"
                  label={<span className="font-medium">{t("ui.cleanup.protected", "Bản quyền, cấu hình và danh sách nội dung")}</span>}
                />
                <span className={cx("inline-flex shrink-0 items-center gap-1 text-sm", ui.muted)}>
                  <LockClosedIcon className="h-4 w-4" aria-hidden="true" />
                  {t("ui.cleanup.protected_note", "Được bảo vệ")}
                </span>
              </li>
          </ul>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="cleanup-confirm-input" className={cx("text-sm font-medium", ui.text)}>
              {t("ui.cleanup.type_label", { word: CONFIRM_WORD, defaultValue: "Gõ {{word}} để xác nhận" })}
            </label>
            <input
              id="cleanup-confirm-input"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              placeholder={CONFIRM_WORD}
              className="h-10 rounded-lg border border-ws-control bg-ws-surface px-3 font-mono text-sm text-ws-text focus:border-status-danger focus:outline-none focus:ring-1 focus:ring-status-danger"
            />
          </div>
        </form>
      )}
    </WsDialog>
  );
};

export default DatabaseCleanupModal;
