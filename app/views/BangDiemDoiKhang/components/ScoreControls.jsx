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
 * Cụm điều khiển giữa.
 * items: [{ key, label, hint, onClick, show?, disabled?, active?, variant? }]
 * primary: { label, hint, onClick, disabled, variant }
 */
export const CenterControls = ({ primary, items = [] }) => {
  const { t } = useTranslation();
  const visible = items.filter((it) => it.show !== false);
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
        {visible.map((it) => (
          <PadButton
            key={it.key}
            size="sm"
            label={it.label}
            hint={it.hint}
            stacked
            variant={it.variant || "default"}
            active={it.active}
            disabled={it.disabled}
            title={it.disabled && it.disabledHint ? it.disabledHint : undefined}
            onClick={it.onClick}
            className="h-12"
          />
        ))}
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
