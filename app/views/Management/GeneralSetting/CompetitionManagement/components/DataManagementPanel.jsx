import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import {
  ArrowPathIcon,
  ExclamationTriangleIcon,
  ArrowUpTrayIcon,
  ListBulletIcon,
  MagnifyingGlassIcon,
  RectangleStackIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import { Btn, Card, EmptyState, FilterChips, MoreButton, Pagination, SearchField, cx, ui } from "../../../../../components/ui";
import { getEventKind, getEventKindLabel, getHeaderCode, isAutoSheet } from "./eventKind";

const rowCount = (item) => (Array.isArray(item?.data) && item.data.length > 0 ? item.data.length - 1 : 0);

const pad = (n) => String(n).padStart(2, "0");
/** Figma M2: "09:52 30/11" (thêm năm nếu khác năm nay) */
const formatDate = (value) => {
  if (!value) return "—";
  const d = new Date(String(value).includes("T") || String(value).endsWith("Z") ? value : String(value).replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return String(value);
  const day = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  const year = d.getFullYear() !== new Date().getFullYear() ? `/${d.getFullYear()}` : "";
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${day}${year}`;
};
const shortDate = (value) => {
  const f = formatDate(value);
  return f.includes(" ") ? f.split(" ")[1] : f;
};
const PAGE_SIZE = 20;

/** Menu "Thêm" của 1 nội dung – chuẩn ERP: nút có nhãn chữ (tên truy cập vẫn là "Thao tác khác") */
const RowMenu = ({ onDelete, label }) => {
  const { t } = useTranslation();
  return (
    <Menu as="div" className="relative inline-block text-left">
      <MenuButton as={MoreButton} ariaLabel={label} label={t("ui.common.more", "Thêm")} />
      <MenuItems
        anchor="bottom end"
        className="z-50 mt-1 w-44 rounded-md border border-ws-line bg-ws-surface p-1 shadow-lg focus:outline-none"
      >
        <MenuItem>
          <button
            type="button"
            onClick={onDelete}
            className="flex w-full items-center gap-2 rounded px-3 py-1.5 text-left text-sm font-medium text-status-danger data-[focus]:bg-ws-subtle"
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
  const { savedData, loadingData, loadError, fetchSavedData, handleDelete, handleViewDetail, refereeCount, onOpenImport } = props;

  // Figma M1: thẻ bảng điểm ở Tổng quan mở đúng môn (?loai=DK | QUYEN | VONHAC)
  const [params] = useSearchParams();
  const [kindFilter, setKindFilter] = useState(() => {
    const k = params.get("loai");
    return ["DK", "QUYEN", "VONHAC"].includes(k) ? k : "all";
  });
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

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

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((x) => {
      if (kindFilter !== "all" && x.kind !== kindFilter) return false;
      if (!q) return true;
      return `${x.item.sheet_name || ""} ${x.item.file_name || ""}`.toLowerCase().includes(q);
    });
  }, [items, kindFilter, query]);

  useEffect(() => setPage(1), [kindFilter, query]);
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const curPage = Math.min(page, pages);
  const pageItems = visible.slice((curPage - 1) * PAGE_SIZE, curPage * PAGE_SIZE);

  const countKind = (k) => items.filter((x) => x.kind === k).length;
  const kindChips = [
    { key: "all", label: t("competition_management.filter_all"), count: items.length },
    { key: "DK", label: getEventKindLabel("DK", t), count: countKind("DK") },
    { key: "QUYEN", label: getEventKindLabel("QUYEN", t), count: countKind("QUYEN") },
    { key: "VONHAC", label: getEventKindLabel("VONHAC", t), count: countKind("VONHAC") },
  ];

  const totalRows = items.reduce((s, x) => s + x.rows, 0);
  const autoCount = items.filter((x) => x.auto).length;
  const sourceLabel = (auto) =>
    auto ? t("ui.competition.source_auto", "Bốc thăm") : t("ui.competition.source_excel", "Nhập Excel");
  const unitLabel = (kind) =>
    kind === "DK" ? t("ui.competition.unit_matches", "trận") : t("ui.competition.unit_rows", "dòng");
  const caption = ({ item, code, auto }) =>
    auto
      ? [code, `${t("ui.competition.from_draw", "từ bốc thăm")} ${shortDate(item.created_at)}`].filter(Boolean).join(" · ")
      : [item.file_name, code].filter(Boolean).join(" · ") || "—";

  const summary = [
    `${items.length} ${t("ui.competition.stat_events", "nội dung")}`,
    `${totalRows} ${t("ui.competition.stat_rows_short", "trận và lượt")}`,
    `${autoCount} ${t("ui.competition.stat_auto_short", "từ bốc thăm")}`,
    refereeCount != null ? `${refereeCount} ${t("ui.competition.stat_referees", "trọng tài")}` : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-6">
      {!loadingData && items.length > 0 && <p className="text-sm text-ws-muted" data-testid="cm-summary">{summary.join(" · ")}</p>}

      {/* Lọc nhanh theo môn + tìm */}
      <div className="flex flex-wrap items-center gap-3">
        <FilterChips items={kindChips} value={kindFilter} onChange={setKindFilter} label={t("ui.competition.col_kind", "Loại")} />
        <span className="flex-1" />
        <SearchField
          id="cm-search"
          value={query}
          onChange={setQuery}
          label={t("ui.competition.search_event", "Tìm nội dung")}
          placeholder={t("ui.competition.search_event_ph", "Tìm nội dung, tên file")}
        />
      </div>

      {loadingData && items.length === 0 ? (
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
      ) : (
        <div>
          <div className={ui.tableWrap}>
            <table className={cx(ui.table, "min-w-[860px]")}>
              <thead>
                <tr>
                  {/* Chuẩn ERP: cột STT đánh số nối tiếp qua các trang */}
                  <th scope="col" className={cx(ui.th, "w-[52px] text-center")}>{t("ui.common.row_index", "STT")}</th>
                  <th scope="col" className={ui.th}>{t("ui.competition.col_event", "Nội dung")}</th>
                  <th scope="col" className={cx(ui.th, "w-[140px]")}>{t("ui.competition.col_kind", "Loại")}</th>
                  <th scope="col" className={cx(ui.th, "w-[160px]")}>{t("ui.competition.source", "Nguồn")}</th>
                  <th scope="col" className={cx(ui.th, "w-[120px]")}>{t("ui.competition.col_rows", "Số dòng")}</th>
                  <th scope="col" className={cx(ui.th, "w-[150px]")}>{t("ui.competition.col_updated", "Cập nhật")}</th>
                  <th scope="col" className={cx(ui.th, "w-[1%] text-right")}>
                    {t("competition_management.actions")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((x, idx) => {
                  const { item, kind, auto, rows } = x;
                  return (
                    <tr key={item.id} className={cx(ui.tr, "hover:bg-ws-subtle")}>
                      <td className={cx(ui.td, "text-center text-ws-muted tabular-nums")}>{(curPage - 1) * PAGE_SIZE + idx + 1}</td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => handleViewDetail(item)}
                          className="block text-left text-sm font-medium leading-5 text-ws-primary hover:underline"
                        >
                          {item.sheet_name}
                        </button>
                        <div className="mt-0.5 truncate text-xs font-medium leading-4 text-ws-muted">{caption(x)}</div>
                      </td>
                      <td className={cx(ui.td, "whitespace-nowrap")}>{getEventKindLabel(kind, t)}</td>
                      <td className={cx(ui.td, "whitespace-nowrap text-ws-muted")}>{sourceLabel(auto)}</td>
                      <td className={cx(ui.td, "whitespace-nowrap tabular-nums")}>
                        {rows} {unitLabel(kind)}
                      </td>
                      <td className={cx(ui.td, "whitespace-nowrap text-ws-muted tabular-nums")}>{formatDate(item.updated_at || item.created_at)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {/* Chuẩn ERP: thao tác trên dòng = nhãn chữ + icon */}
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => handleViewDetail(item)}
                            className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[13px] font-medium text-ws-primary hover:bg-ws-subtle"
                          >
                            <ListBulletIcon className="h-4 w-4" aria-hidden="true" />
                            {t("ui.competition.open_list", "Mở danh sách")}
                          </button>
                          <RowMenu label={t("ui.competition.more_actions", "Thao tác khác")} onDelete={() => handleDelete(item.id)} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {visible.length > PAGE_SIZE && <Pagination page={curPage} pageSize={PAGE_SIZE} total={visible.length} onPage={setPage} />}
        </div>
      )}
    </div>
  );
}
