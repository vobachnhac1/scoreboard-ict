import React from "react";
import { useTranslation } from "react-i18next";
import { ArrowPathIcon, ExclamationTriangleIcon, LockClosedIcon } from "@heroicons/react/24/outline";
import PanelModal from "./PanelModal";
import { Btn, Pill, Stat, cx, ui } from "../../../../components/ui";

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

  const protectedCount = allDatabaseTables.filter((tb) => tb.isSyncable).length;

  return (
    <PanelModal
      open={show}
      onClose={onClose}
      size="xl"
      title={t("ui.sync.cleanup_title", { defaultValue: "Dọn dẹp bảng dữ liệu" })}
      description={t("data_sync.maintenance_desc")}
      closeLabel={t("common.close")}
      footer={
        <>
          <Btn onClick={onClose}>{t("common.cancel")}</Btn>
          <Btn
            variant="danger"
            onClick={handleDeleteTables}
            disabled={selectedTablesToDelete.length === 0 || loadingCleanup}
            loading={loadingCleanup}
          >
            {loadingCleanup
              ? t("data_sync.processing")
              : t("ui.sync.cleanup_confirm", {
                  count: selectedTablesToDelete.length,
                  defaultValue: "Xoá {{count}} bảng",
                })}
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
        >
          <ExclamationTriangleIcon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p dangerouslySetInnerHTML={{ __html: t("data_sync.cleanup_warning_desc") }} />
        </div>

        {loadingCleanup ? (
          <div className={cx("flex items-center justify-center gap-2 py-12 text-sm", ui.muted)}>
            <ArrowPathIcon className="h-4 w-4 animate-spin" aria-hidden="true" />
            {t("data_sync.loading_data_structure")}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-6">
              <Stat label={t("ui.sync.stat_total_tables", { defaultValue: "Tổng số bảng" })} value={allDatabaseTables.length} />
              <Stat label={t("ui.sync.stat_protected", { defaultValue: "Được bảo vệ" })} value={protectedCount} />
              <Stat label={t("ui.sync.stat_cleanable", { defaultValue: "Có thể dọn" })} value={allDatabaseTables.length - protectedCount} />
              <Stat label={t("ui.sync.stat_selected", { defaultValue: "Đã chọn xoá" })} value={selectedTablesToDelete.length} />
            </div>

            <div className={ui.tableWrap}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th scope="col" className={cx(ui.th, "w-12")}>
                      <span className="sr-only">{t("ui.sync.select", { defaultValue: "Chọn" })}</span>
                    </th>
                    <th scope="col" className={ui.th}>
                      {t("ui.sync.col_table", { defaultValue: "Bảng dữ liệu" })}
                    </th>
                    <th scope="col" className={cx(ui.th, "text-right")}>
                      {t("ui.sync.col_class", { defaultValue: "Phân loại" })}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {allDatabaseTables.map((table) => {
                    const id = `cleanup-${table.name}`;
                    const checked = selectedTablesToDelete.includes(table.name);
                    return (
                      <tr key={table.name} className={cx(ui.tr, checked && "bg-red-50/60 dark:bg-red-950/20")}>
                        <td className={ui.td}>
                          {table.isSyncable ? (
                            <LockClosedIcon
                              className="h-4 w-4 text-slate-400"
                              aria-label={t("ui.sync.protected_table", { defaultValue: "Bảng được bảo vệ" })}
                            />
                          ) : (
                            <input
                              id={id}
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleTableDeleteToggle(table.name)}
                              className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500 dark:border-slate-600 dark:bg-slate-900"
                            />
                          )}
                        </td>
                        <td className={ui.td}>
                          <label htmlFor={table.isSyncable ? undefined : id} className={cx("block", !table.isSyncable && "cursor-pointer")}>
                            <span className={cx("font-semibold", ui.text)}>{table.label}</span>
                            {table.label !== table.name && (
                              <span className={cx("block font-mono text-xs", ui.muted)}>{table.name}</span>
                            )}
                          </label>
                        </td>
                        <td className={cx(ui.td, "text-right")}>
                          {table.isSyncable ? (
                            <Pill tone="green">{t("ui.sync.fixed_system", { defaultValue: "Bảng hệ thống" })}</Pill>
                          ) : (
                            <Pill tone="amber">{t("ui.sync.can_clean", { defaultValue: "Có thể xoá" })}</Pill>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </PanelModal>
  );
};

export default DatabaseCleanupModal;
