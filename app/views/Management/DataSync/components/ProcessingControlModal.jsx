import React from "react";
import { useTranslation } from "react-i18next";
import { PlusIcon, ArrowPathIcon, XMarkIcon, MagnifyingGlassIcon, ChevronRightIcon, CheckIcon } from "@heroicons/react/24/outline";
import { Btn, cx, ui, EmptyState } from "../../../../components/ui";
import PanelModal from "./PanelModal";

const ProcessingControlModal = ({
  show,
  onClose,
  staging,
  mapping,
  localList,
  handleUpdateMapping,
  tableName,
  t_name
}) => {
  const { t } = useTranslation();
  const [showTargetPicker, setShowTargetPicker] = React.useState(false);
  const [searchTerm, setSearchTerm] = React.useState("");

  if (!show || !staging) return null;

  const isPartialRows = staging.meta?.type === "partial_rows";

  const filteredLocalList = localList.filter((r) => {
    if (!searchTerm) return true;
    const searchString = Object.values(r).join(" ").toLowerCase();
    return searchString.includes(searchTerm.toLowerCase());
  });

  const selectedLocal = localList.find((r) => r.id === mapping?.mapping_to_id);

  const ACTIVE_TONE = {
    blue: "border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-200",
    amber: "border-amber-500 bg-amber-50 text-amber-900 dark:border-amber-500 dark:bg-amber-950/40 dark:text-amber-200",
    rose: "border-red-500 bg-red-50 text-red-800 dark:border-red-500 dark:bg-red-950/40 dark:text-red-200",
  };

  const options = [
    { value: "insert", label: t("data_sync.insert"), color: "blue", Icon: PlusIcon },
    { value: "update", label: t("data_sync.update"), color: "amber", Icon: ArrowPathIcon },
    { value: "skip", label: t("data_sync.skip"), color: "rose", Icon: XMarkIcon },
  ].filter((opt) => !(isPartialRows && opt.value === "insert"));

  return (
    <PanelModal
      open={show}
      onClose={onClose}
      size="lg"
      title={t_name || tableName}
      description={t("data_sync.processing_flow")}
      closeLabel={t("data_sync.close")}
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{t("data_sync.close")}</Btn>
          <Btn variant="primary" onClick={onClose}>{t("data_sync.confirm")}</Btn>
        </>
      }
    >
      <div className="space-y-5">
        {/* Chọn hành động */}
        <fieldset className="space-y-2">
          <legend className={cx("mb-2 text-sm font-semibold", ui.text)}>{t("data_sync.select_action")}</legend>
          <div className="grid grid-cols-3 gap-2">
            {options.map(({ value, label, color, Icon }) => {
              const active = mapping?.action === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleUpdateMapping(staging.id, value, mapping?.mapping_to_id)}
                  className={cx(
                    "flex flex-col items-center justify-center gap-1.5 rounded-lg border px-2 py-3 text-sm font-semibold transition-colors",
                    active
                      ? ACTIVE_TONE[color]
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  )}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Bản ghi đích (chỉ khi Cập nhật) */}
        {mapping?.action === "update" && (
          <div className="space-y-2">
            <div className={cx("text-sm font-semibold", ui.text)}>{t("data_sync.link_source_data")}</div>
            <button
              type="button"
              onClick={() => setShowTargetPicker(true)}
              className="flex w-full items-center gap-3 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-left hover:border-blue-500 dark:border-slate-600 dark:bg-slate-900"
            >
              <MagnifyingGlassIcon className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                {selectedLocal ? (
                  <>
                    <div className={cx("text-xs", ui.muted)}>{t("data_sync.target_linked")}</div>
                    <div className={cx("truncate text-sm font-semibold", ui.text)}>
                      ID {selectedLocal.id}: {Object.values(selectedLocal).slice(1, 4).filter(v => v !== null && v !== "").join(" | ")}
                    </div>
                  </>
                ) : (
                  <>
                    <div className={cx("text-sm font-semibold", ui.text)}>{t("data_sync.select_target_record")}</div>
                    <div className={cx("text-xs", ui.muted)}>{t("data_sync.click_to_browse_list")}</div>
                  </>
                )}
              </div>
              <ChevronRightIcon className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Đồng bộ một phần */}
        {isPartialRows && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm font-semibold text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
            {t("data_sync.partial_sync_mode")}
          </div>
        )}
      </div>

      {/* Hộp chọn bản ghi đích (lồng trong hộp thoại cha) */}
      <PanelModal
        open={showTargetPicker}
        onClose={() => setShowTargetPicker(false)}
        size="lg"
        title={t("data_sync.select_target_record")}
        description={`${t("data_sync.module")}: ${t_name || tableName}`}
        closeLabel={t("data_sync.close")}
        footer={
          <span className={cx("mr-auto text-sm", ui.muted)}>
            {t("data_sync.total_records_available", { count: localList.length })}
          </span>
        }
      >
        <div className="space-y-3">
          <div className="relative">
            <label htmlFor="pcm-search" className="sr-only">{t("data_sync.search_records")}</label>
            <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              id="pcm-search"
              autoFocus
              type="text"
              placeholder={t("data_sync.search_records")}
              className={cx(ui.input, "pl-9")}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          {filteredLocalList.length === 0 ? (
            <EmptyState icon={MagnifyingGlassIcon} title={t("data_sync.no_matching_records")} />
          ) : (
            <ul className="space-y-1.5">
              {filteredLocalList.map((r) => {
                const active = mapping?.mapping_to_id === r.id;
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => {
                        handleUpdateMapping(staging.id, "update", r.id);
                        setShowTargetPicker(false);
                      }}
                      className={cx(
                        "flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors",
                        active
                          ? "border-blue-600 bg-blue-50 dark:border-blue-500 dark:bg-blue-950/50"
                          : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700"
                      )}
                    >
                      <span className="inline-flex min-w-[3rem] shrink-0 justify-center rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold tabular-nums text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                        ID {r.id}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cx("block truncate text-sm font-semibold", ui.text)}>
                          {Object.values(r).slice(1, 2).filter(v => v !== null && v !== "").join(" | ") || "—"}
                        </span>
                        <span className={cx("block truncate text-xs", ui.muted)}>
                          {Object.keys(r).slice(1, 2).join(" / ")}
                        </span>
                      </span>
                      {active && <CheckIcon className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </PanelModal>
    </PanelModal>
  );
};

export default ProcessingControlModal;
