/**
 * Phần dùng chung cho màn danh sách trận (Đối kháng & Quyền/Võ nhạc):
 * nhãn trạng thái, Pill trạng thái, thanh lọc (chip trạng thái + tìm kiếm),
 * công tắc chế độ xem, ghi nhớ tab đang mở.
 */
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { cx, FilterChips, MATCH_STATUS_TONE, Pill, ui } from "../../../../../../components/ui";

export const STATUS_KEYS = ["WAI", "IN", "FIN", "CAN"];

export const useStatusLabels = () => {
  const { t } = useTranslation();
  return {
    WAI: t("ui.matches.status.WAI", "Chờ"),
    IN: t("ui.matches.status.IN", "Đang đấu"),
    FIN: t("ui.matches.status.FIN", "Kết thúc"),
    CAN: t("ui.matches.status.CAN", "Huỷ"),
  };
};

export const StatusPill = ({ status }) => {
  const labels = useStatusLabels();
  const s = labels[status] ? status : "WAI";
  return (
    <Pill tone={MATCH_STATUS_TONE[s]} dot>
      {labels[s]}
    </Pill>
  );
};

/** Ghi nhớ tab theo id nội dung (sessionStorage) – quay lại từ bảng điểm vẫn mở đúng tab */
export const useRememberedTab = (scope, id, fallback) => {
  const storageKey = `matches.tab.${scope}.${id}`;
  const [tab, setTabState] = useState(() => {
    try {
      return window.sessionStorage.getItem(storageKey) || fallback;
    } catch (e) {
      return fallback;
    }
  });
  const setTab = (next) => {
    setTabState(next);
    try {
      window.sessionStorage.setItem(storageKey, next);
    } catch (e) {
      /* bỏ qua */
    }
  };
  return [tab, setTab];
};

/**
 * Thanh lọc: chip trạng thái (kèm số đếm) + ô tìm kiếm + phần phụ (select loại, chế độ xem…).
 * rows: danh sách đầy đủ để đếm (mỗi phần tử có match_status).
 */
export const MatchFilterBar = ({ rows, status, onStatus, search, onSearch, searchPlaceholder, extra }) => {
  const { t } = useTranslation();
  const labels = useStatusLabels();
  const count = (s) => rows.filter((r) => (r.match_status || "WAI") === s).length;
  const items = [
    { key: "ALL", label: t("ui.matches.status.ALL", "Tất cả"), count: rows.length },
    ...STATUS_KEYS.map((s) => ({ key: s, label: labels[s], count: count(s) })),
  ];

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <FilterChips items={items} value={status} onChange={onStatus} />
      <span className="flex-1" />
      {extra}
      <div className="relative w-full sm:w-72">
        <label htmlFor="matches-search" className="sr-only">
          {t("ui.matches.search_label", "Tìm trận")}
        </label>
        <MagnifyingGlassIcon className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input
          id="matches-search"
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={searchPlaceholder}
          className={cx(ui.input, "pl-8")}
        />
      </div>
    </div>
  );
};

/** Công tắc chế độ xem dạng nhóm nút nhỏ */
export const ViewToggle = ({ items, value, onChange, label }) => (
  <div role="group" aria-label={label} className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 dark:border-slate-600 dark:bg-slate-800">
    {items.map((it) => {
      const active = it.key === value;
      return (
        <button
          key={it.key}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(it.key)}
          className={cx(
            "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-semibold transition-colors",
            active
              ? "bg-blue-600 text-white"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
          )}
        >
          {it.icon && <it.icon className="h-4 w-4" aria-hidden="true" />}
          {it.label}
        </button>
      );
    })}
  </div>
);
