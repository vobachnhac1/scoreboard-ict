/**
 * Thanh điều khiển bảng điểm Đối kháng (chỉ máy điều hành):
 *   [nút giáp ĐỎ] | [BẮT ĐẦU/TẠM DỪNG + điều khiển chung] | [nút giáp XANH]
 * Chỉ dựng giao diện – mọi hành động gọi handler do BangDiemDoiKhang truyền vào.
 */
import React from "react";
import { useTranslation } from "react-i18next";
import { ControlBar, ControlButton } from "../../../components/scoreboard";
import { formatKeyHint } from "../keyboardConfig";

const cx = (...c) => c.filter(Boolean).join(" ");

/** Nút có nhãn dài: nhãn + phím xếp 2 dòng để vừa ô lưới */
const STACKED = "flex-col !gap-0 px-1 leading-tight";

const PadButton = ({ label, hint, stacked, className = "", ...rest }) => (
  <ControlButton
    label={label}
    hint={hint || undefined}
    className={cx("w-full min-w-0", stacked && STACKED, className)}
    {...rest}
  />
);

/**
 * Nút chấm điểm 1 giáp. Bố cục giống bản cũ: mỗi cột = nút "+" trên, nút "−" dưới.
 * perms: buttonPermissions; keymap: keymap đang dùng; actions: handler theo giáp.
 */
export const SideButtons = ({ side, perms = {}, disabled = false, keymap = {}, actions }) => {
  const { t } = useTranslation();
  const isRed = side === "red";
  const P = isRed ? "RED" : "BLUE";
  const v = isRed ? { plus: "red", minus: "redSoft", act: "redDark" } : { plus: "blue", minus: "blueSoft", act: "blueDark" };
  const k = (action) => formatKeyHint(keymap[`${P}_${action}`]);

  const scoreCols = [1, 2, 3, 5, 10]
    .filter((n) => perms[`hien_thi_button_diem_${n}`])
    .map((n) => ({
      key: `s${n}`,
      top: { label: `+${n}`, hint: k(`SCORE_PLUS_${n}`), variant: v.plus, onClick: () => actions.score(n) },
      bottom: { label: `−${n}`, hint: k(`SCORE_MINUS_${n}`), variant: v.minus, onClick: () => actions.score(-n) },
    }));

  const actionCols = [
    perms.hien_thi_button_nhac_nho && {
      key: "remind",
      top: { label: t("scoreboard.doikhang.remind_plus"), hint: k("REMIND_PLUS"), onClick: () => actions.remind(1) },
      bottom: { label: t("scoreboard.doikhang.remind_minus"), hint: k("REMIND_MINUS"), onClick: () => actions.remind(-1) },
    },
    perms.hien_thi_button_canh_cao && {
      key: "warn",
      top: { label: t("scoreboard.doikhang.warn_plus"), hint: k("WARN_PLUS"), onClick: () => actions.warn(1) },
      bottom: { label: t("scoreboard.doikhang.warn_minus"), hint: k("WARN_MINUS"), onClick: () => actions.warn(-1) },
    },
    perms.hien_thi_button_don_chan && {
      key: "kick",
      top: { label: t("scoreboard.doikhang.kick_plus"), hint: k("KICK"), onClick: () => actions.kick(1) },
      bottom: { label: t("scoreboard.doikhang.kick_minus"), hint: k("KICK_MINUS"), onClick: () => actions.kick(-1) },
    },
    (perms.hien_thi_button_bien || perms.hien_thi_button_nga) && {
      key: "edge",
      top: perms.hien_thi_button_bien && { label: t("scoreboard.doikhang.edge"), onClick: actions.bien },
      bottom: perms.hien_thi_button_nga && { label: t("scoreboard.doikhang.fall"), onClick: actions.nga },
    },
    (perms.hien_thi_button_y_te || perms.hien_thi_button_thang) && {
      key: "med",
      top: perms.hien_thi_button_y_te && {
        label: t("scoreboard.doikhang.medical"),
        hint: k("MEDICAL"),
        onClick: actions.medical,
      },
      bottom: perms.hien_thi_button_thang && {
        label: t("scoreboard.doikhang.button_winner").toUpperCase(),
        hint: k("WINNER"),
        variant: "win",
        onClick: actions.winner,
      },
    },
  ].filter(Boolean);

  const renderCol = (col, defaultVariant, stacked) => (
    <div key={col.key} className="flex min-w-0 flex-col gap-1.5">
      {[col.top, col.bottom].map((b, i) =>
        b ? (
          <PadButton
            key={i}
            label={b.label}
            hint={b.hint}
            stacked={stacked || (b.label.length > 4 && !!b.hint)}
            variant={b.variant || defaultVariant}
            disabled={disabled}
            onClick={b.onClick}
          />
        ) : (
          <span key={i} className="h-[52px]" aria-hidden="true" />
        )
      )}
    </div>
  );

  return (
    <div
      role="group"
      aria-label={isRed ? t("ui.doikhang.side_red", "Giáp đỏ") : t("ui.doikhang.side_blue", "Giáp xanh")}
      className="flex min-w-0 flex-col gap-1.5"
    >
      {scoreCols.length > 0 && <div className="grid grid-cols-5 gap-1.5">{scoreCols.map((c) => renderCol(c, v.plus, false))}</div>}
      {actionCols.length > 0 && <div className="grid grid-cols-5 gap-1.5">{actionCols.map((c) => renderCol(c, v.act, false))}</div>}
    </div>
  );
};

/**
 * Cụm điều khiển giữa (Figma B1 – cân bằng, bớt rối):
 *   [ BẮT ĐẦU / TẠM DỪNG ]                       ← một nút chính
 *   [Trận trước][Trận sau][Hiệp phụ][Kết thúc]    ← hàng 1: diễn tiến trận
 *   [Hoàn tác][Lịch sử][Danh sách trận][Thêm ▾]   ← hàng 2: công cụ
 * Mọi ô cùng cỡ, nhãn 1 dòng, phím tắt luôn ở dòng dưới (ô không có phím vẫn giữ chỗ → thẳng hàng).
 * Mục ít dùng (more: true – Cấu hình, Màn hình phụ, Âm thanh, Reset, Thoát) gom vào menu "Thêm";
 * phím tắt của chúng vẫn hoạt động như cũ. Khi quyền nút ẩn bớt ô, mục "more" được kéo lên lấp chỗ trống
 * để lưới luôn đủ hàng.
 * items: [{ key, label, hint, onClick, show?, disabled?, disabledHint?, active?, variant?, more? }]
 * primary: { label, hint, onClick, disabled, variant, icon }
 */
const COLS = 4;

const CenterKey = ({ label, hint, variant = "default", active, disabled, title, onClick, ariaHaspopup, ariaExpanded, children }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={title || (hint ? `${label} (${hint})` : label)}
    aria-haspopup={ariaHaspopup}
    aria-expanded={ariaExpanded}
    className={cx(
      "flex h-14 w-full min-w-0 select-none flex-col items-center justify-center gap-0.5 rounded-lg border px-2 font-bold transition-[filter,background-color]",
      "focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-35",
      variant === "danger"
        ? "border-red-900 bg-red-950/60 text-red-200 hover:bg-red-900/70"
        : "border-white/10 bg-[#16213d] text-slate-100 hover:brightness-125",
      active && "ring-2 ring-amber-300"
    )}
  >
    <span className="flex w-full min-w-0 items-center justify-center gap-1 truncate whitespace-nowrap text-[15px] leading-5">
      {label}
      {children}
    </span>
    {/* Dòng phím: luôn chiếm chỗ để các ô thẳng hàng */}
    <span className="h-4 text-[11px] font-semibold leading-4 text-slate-400">{hint || "\u00a0"}</span>
  </button>
);

const MoreMenu = ({ items, label }) => {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef(null);
  React.useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    // Esc chỉ đóng menu – không lan tới phím hệ thống "Thoát" (bắt ở pha capture của document, trước window)
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  const anyActive = items.some((it) => it.active);
  return (
    <div ref={ref} className="relative min-w-0">
      <CenterKey label={label} hint={null} active={anyActive && !open} ariaHaspopup="menu" ariaExpanded={open} onClick={() => setOpen((v) => !v)}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={cx("transition-transform", open ? "" : "rotate-180")}>
          <path d="M6 15l6-6 6 6z" />
        </svg>
      </CenterKey>
      {open && (
        <div role="menu" className="absolute bottom-full right-0 z-50 mb-2 w-64 overflow-hidden rounded-lg border border-white/10 bg-[#0f1830] py-1 shadow-2xl">
          {items.map((it) => (
            <button
              key={it.key}
              type="button"
              role="menuitem"
              disabled={it.disabled}
              title={it.disabled && it.disabledHint ? it.disabledHint : undefined}
              onClick={() => { setOpen(false); it.onClick?.(); }}
              className={cx(
                "flex h-11 w-full items-center justify-between gap-3 px-4 text-left text-[15px] font-semibold",
                "hover:bg-white/5 focus:outline-none focus-visible:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35",
                it.variant === "danger" ? "border-t border-white/10 text-red-300" : "text-slate-100"
              )}
            >
              <span className="flex items-center gap-2">
                {it.label}
                {it.active && <span className="rounded bg-amber-300/15 px-1.5 text-[11px] font-bold text-amber-200">Đang mở</span>}
              </span>
              {it.hint && <kbd className="rounded bg-black/30 px-1.5 py-0.5 font-sans text-xs font-semibold text-slate-300">{it.hint}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const CenterControls = ({ primary, items = [] }) => {
  const { t } = useTranslation();
  const visible = items.filter((it) => it.show !== false);
  let main = visible.filter((it) => !it.more);
  let more = visible.filter((it) => it.more);
  // Lấp ô trống: (số ô chính + ô "Thêm") luôn chia hết cho số cột
  const fill = more.length ? (COLS - ((main.length + 1) % COLS)) % COLS : (COLS - (main.length % COLS)) % COLS;
  if (more.length) {
    const pull = more.filter((it) => it.variant !== "danger").slice(0, fill);
    main = [...main, ...pull];
    more = more.filter((it) => !pull.includes(it));
    if (more.length === 1) { main = [...main, more[0]]; more = []; }
  }
  return (
    <div role="group" aria-label={t("ui.doikhang.match_controls", "Điều khiển trận")} className="flex min-w-0 flex-col gap-2">
      <ControlButton
        size="lg"
        variant={primary.variant || "primary"}
        label={primary.label}
        hint={primary.hint || undefined}
        disabled={primary.disabled}
        onClick={primary.onClick}
        className="w-full text-2xl font-extrabold"
      >
        {primary.icon}
      </ControlButton>
      <div className="grid grid-cols-4 gap-1.5">
        {main.map((it) => (
          <CenterKey
            key={it.key}
            label={it.label}
            hint={it.hint}
            variant={it.variant}
            active={it.active}
            disabled={it.disabled}
            title={it.disabled && it.disabledHint ? it.disabledHint : undefined}
            onClick={it.onClick}
          />
        ))}
        {more.length > 0 && <MoreMenu items={more} label={t("ui.doikhang.more", "Thêm")} />}
      </div>
    </div>
  );
};

/** Bố cục 3 cột của thanh điều khiển */
export const DoiKhangControlBar = ({ left, center, right }) => (
  <ControlBar className="grid grid-cols-[minmax(0,1fr)_520px_minmax(0,1fr)] gap-5">
    {left}
    {center}
    {right}
  </ControlBar>
);
