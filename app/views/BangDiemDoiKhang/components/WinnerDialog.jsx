/**
 * Khung hộp thoại người thắng (theo Winner.dc.html) – dùng chung cho
 * bước "Chọn người thắng" (hoà điểm) và "Công bố người thắng + lý do".
 * Chỉ giao diện; hành động do modal cha truyền vào.
 */
import React from "react";
import { useTranslation } from "react-i18next";
import { formatMatchName } from "../../../utils/nameFormatter";
import { withBodyPortal } from "../../../components/scoreboard";

const cx = (...c) => c.filter(Boolean).join(" ");

const SideCard = ({ side, score, name, unit, selected, dimmed, onSelect }) => {
  const { t } = useTranslation();
  const isRed = side === "red";
  const Tag = onSelect ? "button" : "div";
  return (
    <Tag
      {...(onSelect ? { type: "button", onClick: onSelect, "aria-pressed": !!selected } : {})}
      className={cx(
        "flex min-w-0 items-center gap-6 rounded-lg border-4 p-7 text-left text-white transition-[opacity,border-color]",
        isRed ? "bg-side-red" : "bg-side-blue-deep",
        selected ? "border-arena-accent" : "border-transparent",
        dimmed && "opacity-60",
        onSelect && "hover:border-white/40 focus:outline-none focus-visible:ring-4 focus-visible:ring-amber-300"
      )}
    >
      <span className="font-score text-[120px] font-bold leading-none tabular-nums">{score}</span>
      <span className="flex min-w-0 flex-col gap-1.5">
        <span className={cx("text-lg font-extrabold", selected ? "text-amber-200" : isRed ? "text-rose-200" : "text-blue-200")}>
          {selected
            ? `✓ ${t("scoreboard.doikhang.button_winner").toUpperCase()}`
            : isRed
              ? t("ui.doikhang.side_red", "Giáp đỏ").toUpperCase()
              : t("ui.doikhang.side_blue", "Giáp xanh").toUpperCase()}
        </span>
        <span className="truncate text-[34px] font-extrabold uppercase leading-tight">{name}</span>
        <span className={cx("truncate text-xl", isRed ? "text-rose-100" : "text-blue-100")}>{unit || " "}</span>
      </span>
    </Tag>
  );
};

/**
 * selectedTeam: 'red' | 'blue' | null
 * onSelectTeam: (team) => void – bỏ qua để thẻ không bấm được
 * reasons: [{ id, label }] | null; reason; onReason
 * actions: nút cuối hộp thoại
 */
const WinnerDialog = ({
  titleId = "dk-winner-title",
  title,
  meta,
  description,
  matchInfo = {},
  redScore = 0,
  blueScore = 0,
  names = {},
  units = {},
  selectedTeam = null,
  onSelectTeam,
  reasons,
  reason,
  onReason,
  actions,
}) => {
  const { t } = useTranslation();
  const redName = names.red || formatMatchName(matchInfo.red?.name, t) || t("scoreboard.doikhang.red_default");
  const blueName = names.blue || formatMatchName(matchInfo.blue?.name, t) || t("scoreboard.doikhang.blue_default");

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[95vh] w-full max-w-[1240px] flex-col gap-7 overflow-y-auto rounded-xl border border-arena-line bg-slate-900 p-10 text-slate-100 shadow-2xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id={titleId} className="text-4xl font-extrabold uppercase">
            {title}
          </h2>
          {meta && <span className="text-[22px] text-arena-muted">{meta}</span>}
        </div>
        {description && <p className="-mt-3 text-xl text-slate-300">{description}</p>}

        <fieldset className="m-0 grid grid-cols-2 gap-5 border-0 p-0">
          <legend className="mb-3 text-lg font-bold uppercase text-arena-muted">
            {t("ui.doikhang.choose_winner", "Chọn người thắng")}
          </legend>
          <SideCard
            side="red"
            score={redScore}
            name={redName}
            unit={units.red ?? matchInfo.red?.unit}
            selected={selectedTeam === "red"}
            dimmed={selectedTeam === "blue"}
            onSelect={onSelectTeam ? () => onSelectTeam("red") : undefined}
          />
          <SideCard
            side="blue"
            score={blueScore}
            name={blueName}
            unit={units.blue ?? matchInfo.blue?.unit}
            selected={selectedTeam === "blue"}
            dimmed={selectedTeam === "red"}
            onSelect={onSelectTeam ? () => onSelectTeam("blue") : undefined}
          />
        </fieldset>

        {reasons && (
          <fieldset className="m-0 flex flex-wrap items-center gap-3 border-0 p-0">
            <legend className="mb-3 text-lg font-bold uppercase text-arena-muted">
              {t("scoreboard.doikhang.winner_announcement_reason")}
            </legend>
            {reasons.map((r) => {
              const on = reason === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onReason(r.id)}
                  className={cx(
                    "h-14 rounded-full border-2 px-6 text-xl transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-amber-300",
                    on
                      ? "border-arena-accent bg-arena-accent font-extrabold text-amber-950"
                      : "border-arena-line bg-transparent font-semibold text-slate-200 hover:bg-white/5"
                  )}
                >
                  {r.label}
                </button>
              );
            })}
          </fieldset>
        )}

        <div className="flex flex-wrap justify-end gap-3 border-t border-white/10 pt-6">{actions}</div>
      </div>
    </div>
  );
};

// Render vào <body>: không co theo khung bảng điểm (yêu cầu không tràn layout)
export default withBodyPortal(WinnerDialog);
