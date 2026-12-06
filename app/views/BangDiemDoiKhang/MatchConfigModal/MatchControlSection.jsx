import React from "react";
import { useTranslation } from "react-i18next";
import { MinusIcon, PlusIcon } from "@heroicons/react/24/outline";
import { Btn, IconBtn, ui, cx } from "../../../components/ui";
import { secToMinSec, parseMinSec } from "./TimeConfigSection";

/** Số giây của 1 hiệp theo số hiệp (hiệp phụ dùng thoi_gian_hiep_phu) */
export const roundSeconds = (matchInfo, round, fallback = 180) => {
  const soHiep = Number(matchInfo?.so_hiep) || 3;
  const v = round > soHiep ? Number(matchInfo?.thoi_gian_hiep_phu) || 60 : Number(matchInfo?.thoi_gian_thi_dau) || fallback;
  return v;
};

/** Hiển thị mm:ss (02:00) như Figma */
const mmss = (sec) => {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Section: Điều khiển trận đấu.
 * Figma B3: chọn hiệp bằng nút (Hiệp 1..n, Hiệp phụ), thời gian còn lại nhập phút:giây + nút − / +,
 * nút nhanh Đầu hiệp / Giữa hiệp / 10 giây cuối. Bỏ nút "Tạm dừng" (đã có Space, đồng hồ luôn dừng khi mở hộp này).
 * draft: { round: number, time: "m:ss" } – chỉ áp dụng khi bấm Lưu ở hộp cha.
 */
const MatchControlSection = ({ draft, setDraft, matchInfo, roundDuration, timeInvalid }) => {
  const { t } = useTranslation();
  const soHiep = Number(matchInfo?.so_hiep) || 3;
  const soHiepPhu = Number(matchInfo?.so_hiep_phu) || 0;
  const rounds = Array.from({ length: soHiep + soHiepPhu }, (_, i) => i + 1);
  const duration = roundSeconds(matchInfo, draft.round, roundDuration);
  const roundLabel = (r) =>
    r > soHiep
      ? `${t("ui.doikhang.cfg_extra_round", "Hiệp phụ")}${soHiepPhu > 1 ? ` ${r - soHiep}` : ""}`
      : `${t("ui.doikhang.cfg_round", "Hiệp")} ${r}`;

  const setTime = (sec) => setDraft({ ...draft, time: secToMinSec(Math.min(duration, Math.max(0, sec))) });
  const bump = (delta) => {
    const cur = parseMinSec(draft.time);
    setTime((Number.isFinite(cur) ? cur : 0) + delta);
  };
  const pickRound = (r) => {
    // Figma B3: đổi hiệp không xoá điểm; nếu thời gian đang nháp dài hơn hiệp mới thì kẹp về độ dài hiệp mới
    const max = roundSeconds(matchInfo, r, roundDuration);
    const cur = parseMinSec(draft.time);
    setDraft({ ...draft, round: r, time: Number.isFinite(cur) && cur > max ? secToMinSec(max) : draft.time });
  };

  const quick = [
    { key: "start", label: `${t("scoreboard.doikhang.match_control_start_round")} · ${mmss(duration)}`, sec: duration },
    { key: "mid", label: `${t("scoreboard.doikhang.match_control_mid_round")} · ${mmss(Math.floor(duration / 2))}`, sec: Math.floor(duration / 2) },
    { key: "end", label: t("ui.doikhang.cfg_last_10s", "10 giây cuối"), sec: Math.min(10, duration) },
  ];

  return (
    <section className="flex flex-col gap-6">
      {/* Figma B3: Hiệp hiện tại – nhóm nút chọn */}
      <div className="flex flex-col gap-3">
        <h3 id="dk-cfg-current-round-label" className={cx("text-base font-semibold", ui.text)}>
          {t("scoreboard.doikhang.match_control_current_round")}
        </h3>
        <div id="dk-cfg-current-round" role="radiogroup" aria-labelledby="dk-cfg-current-round-label" className="flex flex-wrap gap-2">
          {rounds.map((r) => {
            const active = r === draft.round;
            return (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => pickRound(r)}
                className={cx(
                  "h-12 rounded-lg px-4 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary/50",
                  active ? "bg-ws-primary text-ws-on-primary" : "border border-ws-control bg-ws-surface text-ws-text hover:bg-ws-subtle"
                )}
              >
                {roundLabel(r)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Figma B3: Thời gian còn lại (phút:giây) + nút nhanh */}
      <div className="flex flex-col gap-3">
        <div className="flex items-baseline gap-3">
          <h3 className={cx("text-base font-semibold", ui.text)}>{t("ui.doikhang.cfg_time_left", "Thời gian còn lại")}</h3>
          <span className={cx("text-sm", ui.muted)}>
            {t("ui.doikhang.cfg_round_length", { defaultValue: "{{round}} dài {{time}}", round: roundLabel(draft.round), time: mmss(duration) })}
          </span>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="dk-cfg-time-left" className={cx("text-sm font-medium", ui.muted)}>
              {t("ui.doikhang.cfg_remaining", "Còn lại")} ({t("ui.config.unit_minsec", "phút:giây")})
            </label>
            <div className="flex items-center gap-2">
              <IconBtn icon={MinusIcon} label={t("ui.doikhang.cfg_minus1", "Bớt 1 giây")} onClick={() => bump(-1)} />
              <input
                id="dk-cfg-time-left"
                type="text"
                inputMode="numeric"
                placeholder="1:30"
                aria-invalid={timeInvalid || undefined}
                aria-describedby={timeInvalid ? "dk-cfg-time-left-error" : undefined}
                value={draft.time ?? ""}
                onChange={(e) => setDraft({ ...draft, time: e.target.value })}
                className={cx(ui.input, "h-12 w-36 text-center text-2xl font-semibold tabular-nums")}
              />
              <IconBtn icon={PlusIcon} label={t("ui.doikhang.cfg_plus1", "Thêm 1 giây")} onClick={() => bump(1)} />
            </div>
          </div>
          {quick.map((q) => (
            <Btn key={q.key} size="lg" className="h-12" onClick={() => setTime(q.sec)}>
              {q.label}
            </Btn>
          ))}
        </div>
        {timeInvalid && (
          <span id="dk-cfg-time-left-error" role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
            {t("ui.doikhang.cfg_time_left_invalid", { defaultValue: "Nhập phút:giây từ 0:00 đến {{max}}", max: secToMinSec(duration) })}
          </span>
        )}
      </div>

      {/* Figma B3: ghi chú – đổi hiệp không xoá điểm */}
      <p className={cx("flex items-center gap-2.5 rounded-lg bg-ws-subtle px-4 py-3 text-sm", ui.text)}>
        <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-ws-primary" />
        {t("ui.doikhang.cfg_round_keeps_score", "Đổi sang hiệp khác không xoá điểm. Điểm theo hiệp vẫn giữ trong Lịch sử")}
      </p>
    </section>
  );
};

export default MatchControlSection;
