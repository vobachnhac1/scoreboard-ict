import React from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeftIcon,
  ArrowPathIcon,
  TrashIcon,
  InboxIcon,
  CheckIcon,
  ExclamationTriangleIcon,
  PencilSquareIcon,
} from "@heroicons/react/24/outline";
import IpMasker from "../../../../common/IpMasker";
import { HIDDEN_DETAIL_KEYS } from "../constants";
import { Btn, IconBtn, Pill, Card, FilterChips, EmptyState, SectionTitle, cx, ui } from "../../../../components/ui";

const StagingSection = ({
  stagingSessions,
  stagingView,
  activeSession,
  stagingData,
  stagingMappings,
  stagingTableFilter,
  setStagingTableFilter,
  localRecords,
  loadingStaging,
  applyingStaging,
  localIP,
  stagingDetailRecord,
  setStagingDetailRecord,
  loadStagingSessions,
  handleOpenSession,
  handleDeleteSession,
  handleApplyStaging,
  handleUpdateMapping,
  handleCloseReview,
  setEditingMappingRecord,

  //
  setStagingMappings
}) => {
  const { t, i18n } = useTranslation();

  const TAB_NAME = {
    competition_dk: t("data_sync.total_list"),
    competition_match: t("data_sync.combat"),
    competition_match_team: t("data_sync.quyen")
  };
  const hasCriticalMismatch = stagingData.some((staging) => {
    const mapping = stagingMappings[staging.id] || { action: "insert", mapping_to_id: null };
    if (mapping.action !== "update") return false;
    const localList = localRecords[staging.table_name] || [];
    const matchedLocal = mapping.mapping_to_id ? localList.find((r) => r.id === mapping.mapping_to_id) : null;
    if (!matchedLocal) return false;
    const incomingData = staging.record_data;
    const p1 = String(incomingData.sheet_name || "").substring(0, 3).toUpperCase();
    const p2 = String(matchedLocal.sheet_name || "").substring(0, 3).toUpperCase();
    return p1 && p2 && p1 !== p2;
  });

  const fieldLabel = (k) =>
    t(`data_sync.meta_labels.${k}`, { defaultValue: k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, " ") });

  const tableNames = [...new Set(stagingData.map((r) => r.table_name))];
  const FILTER_ALL = "__all__";

  return (
    <div className="space-y-4">
      {/* ===== Đầu mục ===== */}
      <SectionTitle
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            {t("data_sync.data_review_area")}
            {stagingSessions.length > 0 && (
              <Pill tone="amber">{t("data_sync.new_sessions_count", { count: stagingSessions.length })}</Pill>
            )}
          </span>
        }
        description={t("data_sync.temporary_database")}
        actions={
          <>
            {stagingView === "review" && (
              <Btn size="sm" variant="secondary" icon={ArrowLeftIcon} onClick={handleCloseReview}>
                {t("data_sync.back_to_list")}
              </Btn>
            )}
            <Btn size="sm" variant="secondary" icon={ArrowPathIcon} onClick={loadStagingSessions}>
              {t("data_sync.reload")}
            </Btn>
          </>
        }
      />

      {/* ===== Danh sách phiên nhận ===== */}
      {stagingView === "sessions" && (
        stagingSessions.length === 0 ? (
          <Card padded={false}>
            <EmptyState icon={InboxIcon} title={t("data_sync.no_data_packages")} />
          </Card>
        ) : (
          <ul className="space-y-2">
            {stagingSessions.map((session) => (
              <li key={session.session_id}>
                <Card className="flex flex-wrap items-center gap-4">
                  <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-700">
                    <span className={cx("text-xs", ui.muted)}>{t("data_sync.table")}</span>
                    <span className={cx("text-base font-bold leading-none tabular-nums", ui.text)}>{session.total_tables}</span>
                  </div>

                  <div className="min-w-[200px] flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cx("font-semibold", ui.text)}>
                        {t("data_sync.host_identifier")}: <span className="font-mono">{IpMasker?.mask(session.source_ip, "hash", null, "sync")?.display}</span>
                      </span>
                      {session.pending_count > 0 && (
                        <Pill tone="amber">{t("data_sync.records_pending", { count: session.pending_count })}</Pill>
                      )}
                      {session.meta_sample?.type === "partial_rows" && (
                        <Pill tone="blue">{t("data_sync.partial_sync")}</Pill>
                      )}
                    </div>
                    <div className={cx("mt-0.5 text-sm", ui.muted)}>
                      {new Date(session.received_at).toLocaleString(i18n.language === "vi" ? "vi-VN" : "en-US")}
                      {" · "}
                      <span className="font-mono">{IpMasker?.mask(localIP, "hash", null, "sync")?.display ?? session.session_id}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Btn size="sm" variant="primary" onClick={() => handleOpenSession(session)}>
                      {t("data_sync.view_details")}
                    </Btn>
                    <IconBtn
                      size="sm"
                      variant="danger-outline"
                      icon={TrashIcon}
                      label={t("data_sync.clear_session")}
                      onClick={() => handleDeleteSession(session.session_id)}
                    />
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )
      )}

      {/* ===== So sánh & áp dụng ===== */}
      {stagingView === "review" && activeSession && (
        loadingStaging ? (
          <Card padded={false}>
            <EmptyState icon={ArrowPathIcon} title={t("data_sync.loading_data_structure")} />
          </Card>
        ) : (
          <div className="space-y-3">
            <Card className="flex flex-wrap items-center gap-3">
              <div className="min-w-[180px] flex-1">
                <div className={cx("text-sm", ui.muted)}>{t("data_sync.session_statistics")}</div>
                <div className={cx("font-semibold", ui.text)}>
                  {t("data_sync.records_and_modules", { records: stagingData.length, modules: tableNames.length })}
                </div>
              </div>

              <FilterChips
                value={stagingTableFilter || FILTER_ALL}
                onChange={(key) => setStagingTableFilter(key === FILTER_ALL ? null : key)}
                items={[
                  { key: FILTER_ALL, label: t("data_sync.all") },
                  ...tableNames.map((name) => ({
                    key: name,
                    label: TAB_NAME[name] || name,
                    count: stagingData.filter((r) => r.table_name === name).length,
                  })),
                ]}
              />

              <Btn
                variant={hasCriticalMismatch ? "danger-outline" : "success"}
                icon={hasCriticalMismatch ? ExclamationTriangleIcon : CheckIcon}
                loading={applyingStaging}
                disabled={applyingStaging || hasCriticalMismatch}
                onClick={handleApplyStaging}
              >
                {applyingStaging
                  ? t("data_sync.processing")
                  : hasCriticalMismatch
                    ? t("data_sync.type_mismatch_error")
                    : t("data_sync.apply_to_system")}
              </Btn>
            </Card>

            <div className={ui.tableWrap}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th scope="col" className={cx(ui.th, "w-40")}>{t("data_sync.module")}</th>
                    <th scope="col" className={cx(ui.th, "w-[38%]")}>{t("data_sync.source_machine_data")}</th>
                    <th scope="col" className={cx(ui.th, "w-[38%]")}>{t("data_sync.target_machine_data")}</th>
                    <th scope="col" className={cx(ui.th, "text-center")}>{t("data_sync.processing_flow")}</th>
                  </tr>
                </thead>
                <tbody>
                  {stagingData
                    .filter((r) => !stagingTableFilter || r.table_name === stagingTableFilter)
                    .map((staging) => {
                      const mapping = stagingMappings[staging.id] || { action: "insert", mapping_to_id: null };
                      const localList = localRecords[staging.table_name] || [];
                      const incomingData = staging.record_data;
                      const matchedLocal = mapping.mapping_to_id ? localList.find((r) => r.id === mapping.mapping_to_id) : null;
                      const keys = Object.keys(incomingData).filter(
                        (k) => !HIDDEN_DETAIL_KEYS.includes(k) && k !== "id" && k !== "data" && k !== "items" && k !== "lkey"
                      );

                      return (
                        <tr key={staging.id} className={cx(ui.tr, mapping.action === "skip" && "opacity-50")}>
                          {/* Mô-đun */}
                          <td className={cx(ui.td, "align-top")}>
                            <div className="space-y-2">
                              <Pill tone="blue">{TAB_NAME[staging.table_name] || staging.table_name}</Pill>
                              {staging.meta?.type === "partial_rows" && (
                                <div className="space-y-0.5 rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-900/40">
                                  <div className="font-semibold text-blue-700 dark:text-blue-300">{t("data_sync.partial_sync")}</div>
                                  {staging.meta.file_name && <div className={cx("truncate", ui.muted)} title={staging.meta.file_name}>{staging.meta.file_name}</div>}
                                  {staging.meta.selected_rows && (
                                    <div className={ui.muted}>{t("data_sync.items_selected", { count: staging.meta.selected_rows.length })}</div>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>

                          {/* Dữ liệu máy nguồn */}
                          <td className={cx(ui.td, "align-top")}>
                            <dl className="space-y-1.5">
                              {keys.map((k) => (
                                <div key={k} className="flex gap-3">
                                  <dt className={cx("w-28 shrink-0 text-xs", ui.muted)}>{fieldLabel(k)}</dt>
                                  <dd className={cx("line-clamp-2 break-words text-sm", ui.text)} title={String(incomingData[k] ?? "")}>
                                    {String(incomingData[k] ?? "—")}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                            <Btn
                              size="xs"
                              variant="ghost"
                              className="mt-2 text-blue-700 dark:text-blue-300"
                              onClick={() => setStagingDetailRecord({ type: "incoming", data: incomingData })}
                            >
                              {t("data_sync.source_machine_detail_arrow")}
                            </Btn>
                          </td>

                          {/* Dữ liệu máy đích */}
                          <td className={cx(ui.td, "align-top")}>
                            {mapping.action === "insert" ? (
                              <div className={cx("flex h-20 items-center justify-center rounded-lg border border-dashed border-slate-300 text-sm dark:border-slate-600", ui.muted)}>
                                {t("data_sync.add_new_data")}
                              </div>
                            ) : mapping.action === "skip" ? (
                              <div className="flex h-20 items-center justify-center text-sm font-semibold text-red-700 dark:text-red-300">
                                {t("data_sync.skipped")}
                              </div>
                            ) : matchedLocal ? (
                              <div>
                                <p role="alert" className="mb-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-xs font-semibold text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                                  <ExclamationTriangleIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  {t("ui.sync.update_overwrite_warning", {
                                    id: matchedLocal.id,
                                    defaultValue: "Bản ghi ID {{id}} trên máy này sẽ bị THAY bằng dữ liệu nhận (kể cả danh sách trận/đội). Thay đổi chưa gửi đi của máy này sẽ mất.",
                                  })}
                                </p>
                                <dl className="space-y-1.5">
                                  {keys.map((k) => {
                                    const isDiff = String(matchedLocal[k] ?? "") !== String(incomingData[k] ?? "");
                                    let isPrefixMismatch = false;
                                    if (k === "sheet_name") {
                                      const p1 = String(incomingData[k] || "").substring(0, 3).toUpperCase();
                                      const p2 = String(matchedLocal[k] || "").substring(0, 3).toUpperCase();
                                      if (p1 && p2 && p1 !== p2) isPrefixMismatch = true;
                                    }

                                    return (
                                      <div
                                        key={k}
                                        className={cx(
                                          "-mx-1.5 flex gap-3 rounded px-1.5",
                                          isPrefixMismatch ? "bg-red-50 dark:bg-red-950/40" : isDiff ? "bg-amber-50 dark:bg-amber-950/30" : ""
                                        )}
                                      >
                                        <dt className={cx("w-28 shrink-0 text-xs", ui.muted)}>{fieldLabel(k)}</dt>
                                        <dd className="min-w-0 flex-1">
                                          <div
                                            className={cx(
                                              "line-clamp-2 break-words text-sm",
                                              isPrefixMismatch
                                                ? "text-red-700 dark:text-red-300"
                                                : isDiff
                                                  ? "text-amber-800 dark:text-amber-300"
                                                  : "text-emerald-700 dark:text-emerald-300"
                                            )}
                                          >
                                            {String(matchedLocal[k] ?? "—")}
                                          </div>
                                          {isPrefixMismatch ? (
                                            <span className="text-xs font-semibold text-red-700 dark:text-red-300">{t("data_sync.type_mismatch_error")}</span>
                                          ) : isDiff && (
                                            <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">{t("data_sync.data_mismatch")}</span>
                                          )}
                                        </dd>
                                      </div>
                                    );
                                  })}
                                </dl>
                                <Btn
                                  size="xs"
                                  variant="ghost"
                                  className="mt-2 text-emerald-700 dark:text-emerald-300"
                                  onClick={() => setStagingDetailRecord({ type: "local", data: matchedLocal })}
                                >
                                  {t("data_sync.target_machine_detail")} →
                                </Btn>
                              </div>
                            ) : (
                              <div className="flex h-20 items-center justify-center gap-1.5 rounded-lg border border-dashed border-red-300 text-sm font-semibold text-red-700 dark:border-red-900 dark:text-red-300">
                                <ExclamationTriangleIcon className="h-4 w-4" aria-hidden="true" />
                                {t("data_sync.not_identified")}
                              </div>
                            )}
                          </td>

                          {/* Cách xử lý */}
                          <td className={cx(ui.td, "align-top")}>
                            <div className="flex flex-col items-center gap-1.5">
                              <Btn
                                size="sm"
                                icon={PencilSquareIcon}
                                variant={mapping.action === "skip" ? "danger-outline" : mapping.action === "update" ? "warning" : "soft"}
                                onClick={() => setEditingMappingRecord(staging)}
                              >
                                {mapping.action === "skip" ? t("data_sync.ignore") : mapping.action === "update" ? t("data_sync.update") : t("data_sync.insert")}
                              </Btn>
                              {mapping.action === "update" && mapping.mapping_to_id && (
                                <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                                  {t("data_sync.target")}: ID {mapping.mapping_to_id}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}
    </div>
  );
};

export default StagingSection;
