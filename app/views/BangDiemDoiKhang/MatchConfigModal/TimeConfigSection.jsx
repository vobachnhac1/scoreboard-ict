import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDownIcon, MinusIcon, PlusIcon } from "@heroicons/react/24/outline";
import { Field, IconBtn, SectionTitle, ui, cx } from "../../../components/ui";

// rare: hiệp phụ & y tế ít khi đổi giữa trận → thu gọn mặc định (vẫn hiện giá trị trên nút mở)
const FIELDS = [
  { key: "thoi_gian_thi_dau", label: "scoreboard.doikhang.time_config_match_time" },
  { key: "thoi_gian_nghi", label: "scoreboard.doikhang.time_config_break_time" },
  { key: "thoi_gian_hiep_phu", label: "scoreboard.doikhang.time_config_extra_time", rare: true },
  { key: "thoi_gian_y_te", label: "scoreboard.doikhang.time_config_medical_time", rare: true },
];
export const TIME_KEYS = FIELDS.map((f) => f.key);

export const secToMinSec = (v) => {
  const n = Number(v);
  if (v === "" || v == null || !Number.isFinite(n) || n < 0) return "";
  const s = Math.round(n);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/** "3:00" → 180; "90" → 90 giây; sai → NaN */
export const parseMinSec = (raw) => {
  const v = String(raw ?? "").trim();
  if (/^\d+$/.test(v)) return Number(v);
  const m = /^(\d+):([0-5]\d)$/.exec(v);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

/**
 * Figma B2: 4 mốc thời gian nhập phút:giây hoặc nút − / + (bước 10 giây).
 * draft: { key: "m:ss" } – chỉ áp dụng vào trận khi bấm Lưu ở hộp cha.
 */
const TimeConfigSection = ({ draft, setDraft }) => {
  const { t } = useTranslation();
  const bump = (key, delta) => {
    const cur = parseMinSec(draft[key]);
    setDraft({ ...draft, [key]: secToMinSec(Math.max(0, (Number.isFinite(cur) ? cur : 0) + delta)) });
  };
  // nhãn i18n cũ có sẵn "(giây)" – bỏ đi vì ô nhập là phút:giây
  const baseLabel = (f) => t(f.label).replace(/\s*\(giây\)\s*$/i, "");
  const shortLabel = (f) => {
    const b = baseLabel(f).replace(/^Thời gian\s+/i, "");
    return b.charAt(0).toUpperCase() + b.slice(1);
  };
  const invalidOf = (key) => !Number.isFinite(parseMinSec(draft[key]));
  const rare = FIELDS.filter((f) => f.rare);
  const rareInvalid = rare.some((f) => invalidOf(f.key));
  const [showRare, setShowRare] = useState(false);
  const rareOpen = showRare || rareInvalid; // ô ẩn mà sai thì tự mở để thấy lỗi
  const renderField = (f) => {
    const invalid = invalidOf(f.key);
    return (
      <Field
        key={f.key}
        label={`${baseLabel(f)} (${t("ui.config.unit_minsec", "phút:giây")})`}
        htmlFor={`dk-cfg-${f.key}`}
        error={invalid ? t("ui.doikhang.cfg_minsec_invalid", "Nhập phút:giây, ví dụ 2:00") : undefined}
      >
        <div className="flex items-center gap-2">
          <IconBtn icon={MinusIcon} size="sm" label={t("ui.doikhang.cfg_minus10", "Bớt 10 giây")} onClick={() => bump(f.key, -10)} />
          <input
            id={`dk-cfg-${f.key}`}
            type="text"
            inputMode="numeric"
            placeholder="3:00"
            aria-invalid={invalid || undefined}
            value={draft[f.key] ?? ""}
            onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
            className={cx(ui.input, "min-w-0 flex-1 text-center font-semibold tabular-nums")}
          />
          <IconBtn icon={PlusIcon} size="sm" label={t("ui.doikhang.cfg_plus10", "Thêm 10 giây")} onClick={() => bump(f.key, 10)} />
        </div>
      </Field>
    );
  };
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle title={t("scoreboard.doikhang.time_config_title")} />
      <div className="grid grid-cols-2 gap-4">{FIELDS.filter((f) => !f.rare).map(renderField)}</div>
      {/* Mục ít dùng: thu gọn, nút ghi sẵn giá trị hiện tại */}
      <button
        type="button"
        aria-expanded={rareOpen}
        aria-controls="dk-cfg-rare-times"
        disabled={rareInvalid}
        onClick={() => setShowRare((v) => !v)}
        className={cx(
          "flex items-center gap-2 self-start rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-ws-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary/50 disabled:cursor-default",
          ui.text
        )}
      >
        <ChevronDownIcon aria-hidden="true" className={cx("h-4 w-4 transition-transform", rareOpen ? "rotate-180" : "")} />
        {t("ui.doikhang.cfg_rare_times", "Hiệp phụ và y tế")}
        <span className={cx("font-normal", ui.muted)}>
          {rare.map((f) => `${shortLabel(f)} ${draft[f.key] || "–"}`).join(" · ")}
        </span>
      </button>
      {rareOpen && (
        <div id="dk-cfg-rare-times" className="grid grid-cols-2 gap-4">
          {rare.map(renderField)}
        </div>
      )}
    </section>
  );
};

export default TimeConfigSection;
