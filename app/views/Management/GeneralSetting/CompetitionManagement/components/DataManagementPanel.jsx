import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import {
  ArrowPathIcon,
  ExclamationTriangleIcon,
  ArrowUpTrayIcon,
  EllipsisHorizontalIcon,
  ListBulletIcon,
  MagnifyingGlassIcon,
  RectangleStackIcon,
  Squares2X2Icon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import { Btn, Card, EmptyState, EVENT_TYPE_TONE, FilterChips, IconBtn, Pill, cx, ui } from "../../../../../components/ui";
import { getEventKind, getEventKindLabel, getHeaderCode, isAutoSheet } from "./eventKind";

const rowCount = (item) => (Array.isArray(item?.data) && item.data.length > 0 ? item.data.length - 1 : 0);

const formatDate = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

/** Menu "⋯" của 1 nội dung */
const RowMenu = ({ onDelete, label }) => {
  const { t } = useTranslation();
  return (
    <Menu as="div" className="relative inline-block text-left">
      <MenuButton
        aria-label={label}
        title={label}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
      >
        <EllipsisHorizontalIcon className="h-4 w-4" />
      </MenuButton>
      <MenuItems
        anchor="bottom end"
        className="z-50 mt-1 w-44 rounded-lg border border-slate-200 bg-white p-1 shadow-lg focus:outline-none dark:border-slate-700 dark:bg-slate-800"
      >
        <MenuItem>
          <button
            type="button"
            onClick={onDelete}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium text-red-700 data-[focus]:bg-red-50 dark:text-red-300 dark:data-[focus]:bg-red-950/40"
          >
            <TrashIcon className="h-4 w-4" />
            {t("competition_management.delete")}
          </button>
        </MenuItem>
      </MenuItems>
    </Menu>
  );
};

export default function DataManagementPanel(props) {
  const { t } = useTranslation();
  const {
    viewMode,
    setViewMode,
    dataTypeFilter,
    setDataTypeFilter,
    savedData,
    loadingData,
    loadError,
    fetchSavedData,
    handleDelete,
    handleViewDetail,
    refereeCount,
    onOpenImport,
  } = props;

  // Figma M1: thẻ bảng điểm ở Tổng quan mở đúng môn (?loai=DK | QUYEN | VONHAC)
  const [params] = useSearchParams();
  const [kindFilter, setKindFilter] = useState(() => {
    const k = params.get("loai");
    return ["DK", "QUYEN", "VONHAC"].includes(k) ? k : "all";
  });
  const [query, setQuery] = useState("");

  // Gắn sẵn loại / nguồn / số dòng cho từng nội dung
  const items = useMemo(
    () =>
      (savedData || []).map((item) => ({
        item,
        kind: getEventKind(item.sheet_name || "", item.data),
        code: getHeaderCode(item.data),
        auto: isAutoSheet(item.sheet_name || ""),
        rows: rowCount(item),
      })),
    [savedData]
  );

  // Bộ lọc nguồn (Thủ công / Tự động) giữ như cũ
  const bySource = useMemo(() => {
    if (dataTypeFilter === "excel") return items.filter((x) => !x.auto);
    if (dataTypeFilter === "auto") return items.filter((x) => x.auto);
    return items;
  }, [items, dataTypeFilter]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bySource.filter((x) => {
      if (kindFilter !== "all" && x.kind !== kindFilter) return false;
      if (!q) return true;
      return `${x.item.sheet_name || ""} ${x.item.file_name || ""}`.toLowerCase().includes(q);
    });
  }, [bySource, kindFilter, query]);

  const countKind = (k) => bySource.filter((x) => x.kind === k).length;
  const kindChips = [
    { key: "all", label: t("competition_management.filter_all"), count: bySource.length },
    { key: "DK", label: getEventKindLabel("DK", t), count: countKind("DK") },
    { key: "QUYEN", label: getEventKindLabel("QUYEN", t), count: countKind("QUYEN") },
    { key: "VONHAC", label: getEventKindLabel("VONHAC", t), count: countKind("VONHAC") },
  ];
  const sourceOptions = [
    { key: "all", label: t("competition_management.filter_all") },
    { key: "excel", label: t("competition_management.filter_manual") },
    { key: "auto", label: t("competition_management.filter_auto") },
  ];

  const totalRows = items.reduce((s, x) => s + x.rows, 0);
  const sourceLabel = (auto) =>
    auto ? t("ui.competition.source_auto", "Sơ đồ tự động") : t("ui.competition.source_excel", "Nhập Excel");
  const unitLabel = (kind) =>
    kind === "DK" ? t("ui.competition.unit_matches", "trận") : t("ui.competition.unit_rows", "dòng");

  return (
    <div className="flex flex-col gap-4">
      {/* Dải tóm tắt – chỉ số thật */}
      {!loadingData && items.length > 0 && (
        <Card className="flex flex-wrap items-center gap-x-8 gap-y-3">
          <div className="min-w-[96px]">
            <div className={cx("text-2xl font-extrabold leading-tight", ui.text)}>{items.length}</div>
            <div className={cx("text-[13px]", ui.muted)}>{t("ui.competition.stat_events", "nội dung")}</div>
          </div>
          <div className="min-w-[96px]">
            <div className={cx("text-2xl font-extrabold leading-tight", ui.text)}>{totalRows}</div>
            <div className={cx("text-[13px]", ui.muted)}>{t("ui.competition.stat_rows", "dòng dữ liệu (trận / lượt)")}</div>
          </div>
          <div className="min-w-[96px]">
            <div className={cx("text-2xl font-extrabold leading-tight", ui.text)}>{items.filter((x) => x.auto).length}</div>
            <div className={cx("text-[13px]", ui.muted)}>{t("ui.competition.stat_auto", "sơ đồ tự động")}</div>
          </div>
          {refereeCount != null && (
            <div className="min-w-[96px]">
              <div className={cx("text-2xl font-extrabold leading-tight", ui.text)}>{refereeCount}</div>
              <div className={cx("text-[13px]", ui.muted)}>{t("ui.competition.stat_referees", "trọng tài")}</div>
            </div>
          )}
        </Card>
      )}

      {/* Bộ lọc */}
      <div className="flex flex-wrap items-center gap-2">
        <FilterChips items={kindChips} value={kindFilter} onChange={setKindFilter} />
        <span className="flex-1" />
        <label htmlFor="cm-source-filter" className="sr-only">
          {t("ui.competition.source", "Nguồn")}
        </label>
        <select
          id="cm-source-filter"
          value={dataTypeFilter}
          onChange={(e) => setDataTypeFilter(e.target.value)}
          className={cx(ui.select, "!w-auto")}
        >
          {sourceOptions.map((o) => (
            <option key={o.key} value={o.key}>
              {t("ui.competition.source", "Nguồn")}: {o.label}
            </option>
          ))}
        </select>
        <div className="relative w-64 max-w-full">
          <label htmlFor="cm-search" className="sr-only">
            {t("ui.competition.search_event", "Tìm nội dung")}
          </label>
          <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            id="cm-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("ui.competition.search_event_ph", "Tìm nội dung, tên file…")}
            className={cx(ui.input, "pl-9")}
          />
        </div>
        <div className="inline-flex rounded-lg border border-slate-300 p-0.5 dark:border-slate-600" role="group" aria-label={t("ui.competition.view_mode", "Kiểu hiển thị")}>
          <button
            type="button"
            aria-pressed={viewMode === "list"}
            title={t("competition_management.list_view")}
            aria-label={t("competition_management.list_view")}
            onClick={() => setViewMode("list")}
            className={cx(
              "inline-flex h-8 w-8 items-center justify-center rounded-md",
              viewMode === "list" ? "bg-blue-600 text-white" : "text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
            )}
          >
            <ListBulletIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "grid"}
            title={t("competition_management.grid_view")}
            aria-label={t("competition_management.grid_view")}
            onClick={() => setViewMode("grid")}
            className={cx(
              "inline-flex h-8 w-8 items-center justify-center rounded-md",
              viewMode === "grid" ? "bg-blue-600 text-white" : "text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
            )}
          >
            <Squares2X2Icon className="h-4 w-4" />
          </button>
        </div>
        <IconBtn
          icon={ArrowPathIcon}
          label={loadingData ? t("common.loading") : t("common.refresh")}
          onClick={fetchSavedData}
          disabled={loadingData}
          className={loadingData ? "[&>svg]:animate-spin" : ""}
        />
      </div>

      {/* Nội dung */}
      {loadingData ? (
        <Card>
          <div className={cx("flex items-center justify-center gap-2 py-10 text-sm", ui.muted)}>
            <ArrowPathIcon className="h-5 w-5 animate-spin" aria-hidden="true" />
            {t("competition_management.loading_data")}
          </div>
        </Card>
      ) : loadError ? (
        <Card padded={false}>
          <EmptyState
            icon={ExclamationTriangleIcon}
            title={t("ui.competition.load_error", "Không tải được danh sách nội dung")}
            description={String(loadError)}
            action={
              <Btn icon={ArrowPathIcon} onClick={fetchSavedData}>
                {t("common.retry", "Thử lại")}
              </Btn>
            }
          />
        </Card>
      ) : items.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={RectangleStackIcon}
            title={t("competition_management.no_data")}
            description={t("competition_management.no_data_desc")}
            action={
              onOpenImport && (
                <Btn variant="primary" icon={ArrowUpTrayIcon} onClick={onOpenImport}>
                  {t("ui.competition.import_excel", "Nhập từ Excel")}
                </Btn>
              )
            }
          />
        </Card>
      ) : visible.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={MagnifyingGlassIcon}
            title={t("ui.competition.no_match_title", "Không có nội dung phù hợp")}
            description={t("ui.competition.no_match_desc", "Thử đổi bộ lọc hoặc từ khoá tìm kiếm.")}
          />
        </Card>
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visible.map(({ item, kind, code, auto, rows }) => (
            <Card key={item.id} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className={cx("truncate font-semibold", ui.text)} title={item.sheet_name}>
                    {item.sheet_name}
                  </div>
                  <div className={cx("truncate text-xs", ui.muted)} title={item.file_name}>
                    {item.file_name || "—"}
                  </div>
                </div>
                <Pill tone={EVENT_TYPE_TONE[kind]}>{getEventKindLabel(kind, t)}</Pill>
              </div>
              <div className={cx("flex flex-wrap gap-x-4 gap-y-1 text-[13px]", ui.muted)}>
                <span>{sourceLabel(auto)}</span>
                <span>
                  <b className={ui.text}>{rows}</b> {unitLabel(kind)}
                </span>
                {code && <span>{code}</span>}
                <span>{formatDate(item.updated_at || item.created_at)}</span>
              </div>
              <div className="mt-auto flex items-center justify-end gap-1">
                <Btn variant="soft" size="sm" onClick={() => handleViewDetail(item)}>
                  {t("ui.competition.open_list", "Mở danh sách")}
                </Btn>
                <RowMenu label={t("ui.competition.more_actions", "Thao tác khác")} onDelete={() => handleDelete(item.id)} />
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <div className={ui.tableWrap}>
          <table className={cx(ui.table, "min-w-[760px]")}>
            <thead>
              <tr>
                <th scope="col" className={ui.th}>{t("ui.competition.col_event", "Nội dung")}</th>
                <th scope="col" className={ui.th}>{t("ui.competition.col_kind", "Loại")}</th>
                <th scope="col" className={ui.th}>{t("ui.competition.source", "Nguồn")}</th>
                <th scope="col" className={cx(ui.th, "text-right")}>{t("ui.competition.col_rows", "Số dòng")}</th>
                <th scope="col" className={ui.th}>{t("competition_management.updated_at")}</th>
                <th scope="col" className={cx(ui.th, "text-right")}>{t("competition_management.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(({ item, kind, code, auto, rows }) => (
                <tr key={item.id} className={cx(ui.tr, "hover:bg-slate-50 dark:hover:bg-slate-700/40")}>
                  <td className={ui.td}>
                    <button
                      type="button"
                      onClick={() => handleViewDetail(item)}
                      className={cx("text-left font-semibold hover:text-blue-700 dark:hover:text-blue-300", ui.text)}
                    >
                      {item.sheet_name}
                    </button>
                    <div className={cx("text-xs", ui.muted)}>
                      {item.file_name || "—"}
                      {code ? ` · ${code}` : ""}
                    </div>
                  </td>
                  <td className={ui.td}>
                    <Pill tone={EVENT_TYPE_TONE[kind]}>{getEventKindLabel(kind, t)}</Pill>
                  </td>
                  <td className={cx(ui.td, "whitespace-nowrap")}>{sourceLabel(auto)}</td>
                  <td className={cx(ui.td, "whitespace-nowrap text-right tabular-nums")}>
                    <b>{rows}</b> <span className={ui.muted}>{unitLabel(kind)}</span>
                  </td>
                  <td className={cx(ui.td, "whitespace-nowrap")}>{formatDate(item.updated_at || item.created_at)}</td>
                  <td className={cx(ui.td, "whitespace-nowrap text-right")}>
                    <div className="inline-flex items-center gap-1">
                      <Btn variant="soft" size="sm" onClick={() => handleViewDetail(item)}>
                        {t("ui.competition.open_list", "Mở danh sách")}
                      </Btn>
                      <RowMenu label={t("ui.competition.more_actions", "Thao tác khác")} onDelete={() => handleDelete(item.id)} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
