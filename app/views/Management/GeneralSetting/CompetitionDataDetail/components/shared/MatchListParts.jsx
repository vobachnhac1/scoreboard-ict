/**
 * Phần dùng chung cho màn danh sách trận (Đối kháng & Quyền/Võ nhạc):
 * nhãn trạng thái, Pill trạng thái, thanh lọc (chip trạng thái + tìm kiếm),
 * công tắc chế độ xem, ghi nhớ tab đang mở.
 */
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { cx, FilterChips, SearchField, StatusChip } from "../../../../../../components/ui";

export const STATUS_KEYS = ["WAI", "IN", "FIN", "CAN"];

/** kind "dk" = trận đối kháng ("Đang đấu"), "turn" = lượt Quyền/Võ nhạc ("Đang thi") – Figma M5/M6 */
export const useStatusLabels = (kind = "dk") => {
  const { t } = useTranslation();
  return {
    WAI: t("ui.matches.status.WAI", "Chờ"),
    IN: kind === "turn" ? t("ui.matches.status.IN_turn", "Đang thi") : t("ui.matches.status.IN", "Đang đấu"),
    FIN: t("ui.matches.status.FIN", "Kết thúc"),
    CAN: t("ui.matches.status.CAN", "Huỷ"),
  };
};

const STATUS_CHIP_TONE = { WAI: "warning", IN: "info", FIN: "success", CAN: "neutral" };

/** Trạng thái trận = chấm màu + chữ (Figma StatusChip) */
export const StatusPill = ({ status, kind, suffix }) => {
  const labels = useStatusLabels(kind);
  const s = labels[status] ? status : "WAI";
  return (
    <StatusChip tone={STATUS_CHIP_TONE[s]}>
      {labels[s]}
      {suffix ? ` · ${suffix}` : ""}
    </StatusChip>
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
export const MatchFilterBar = ({ rows, status, onStatus, search, onSearch, searchPlaceholder, extra, kind, statuses = STATUS_KEYS }) => {
  const { t } = useTranslation();
  const labels = useStatusLabels(kind);
  const count = (s) => rows.filter((r) => (r.match_status || "WAI") === s).length;
  const items = [
    { key: "ALL", label: t("ui.matches.status.ALL", "Tất cả"), count: rows.length },
    ...statuses.map((s) => ({ key: s, label: labels[s], count: count(s) })),
  ];

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <FilterChips items={items} value={status} onChange={onStatus} label={t("ui.matches.filter_status", "Lọc theo trạng thái")} />
      <span className="flex-1" />
      {extra}
      <SearchField
        id="matches-search"
        value={search}
        onChange={onSearch}
        placeholder={searchPlaceholder}
        label={t("ui.matches.search_label", "Tìm trận")}
        className="w-full sm:w-[360px]"
      />
    </div>
  );
};

/** Công tắc chế độ xem – cùng kiểu nhóm phân đoạn với bộ lọc (Figma SegmentedItem) */
export const ViewToggle = ({ items, value, onChange, label }) => (
  <div role="group" aria-label={label} className="inline-flex rounded-lg bg-ws-subtle p-1">
    {items.map((it) => {
      const active = it.key === value;
      return (
        <button
          key={it.key}
          type="button"
          aria-pressed={active}
          title={it.label}
          onClick={() => onChange(it.key)}
          className={cx(
            "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm transition-colors",
            active ? "bg-ws-surface font-medium text-ws-text shadow-[0_1px_1px_rgba(0,0,0,0.08)]" : "text-ws-muted hover:text-ws-text"
          )}
        >
          {it.icon && <it.icon className="h-4 w-4" aria-hidden="true" />}
          {it.label}
        </button>
      );
    })}
  </div>
);
