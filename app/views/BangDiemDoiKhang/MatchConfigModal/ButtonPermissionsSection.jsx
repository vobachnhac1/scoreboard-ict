import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDownIcon } from "@heroicons/react/24/outline";
import { Kbd, ui, cx } from "../../../components/ui";

import { CONFIG_PRESETS, KEYBOARD_MODES } from "../keyboardConfig";

/** Công tắc bật/tắt (role="switch") – Figma B4: nằm bên phải mỗi hàng */
const Switch = ({ id, checked, disabled, onChange, labelledBy, describedBy }) => (
  <button
    id={id}
    type="button"
    role="switch"
    aria-checked={!!checked}
    aria-labelledby={labelledBy}
    aria-describedby={describedBy}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={cx(
      "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary/50 disabled:cursor-not-allowed disabled:opacity-50",
      checked ? "bg-ws-primary" : "bg-ws-control"
    )}
  >
    <span
      aria-hidden="true"
      className={cx("inline-block h-5 w-5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-[22px]" : "translate-x-0.5")}
    />
  </button>
);

/** Hàng: nhãn (+ lý do khoá) bên trái, công tắc bên phải */
const PermRow = ({ id, label, reason, checked, disabled, onChange }) => (
  <div className="flex min-h-[48px] items-center gap-3 border-t border-ws-line py-2">
    <div className="min-w-0 flex-1">
      <span id={`${id}-label`} className={cx("block text-sm", disabled ? ui.muted : ui.text)}>
        {label}
      </span>
      {reason && (
        <span id={`${id}-reason`} className={cx("block text-xs", ui.muted)}>
          {reason}
        </span>
      )}
    </div>
    <Switch
      id={id}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
      labelledBy={`${id}-label`}
      describedBy={reason ? `${id}-reason` : undefined}
    />
  </div>
);

/**
 * Section: Quyền dùng nút.
 * Figma B4: gộp 3 nhóm (Nút điểm · Hành động · Điều khiển) dạng thẻ có công tắc rõ ràng;
 * nút không dùng được với hệ điểm hiện tại (+3 ở hệ 2) bị khoá kèm lý do, thay vì vẫn bật được.
 * Hàng trên: bộ phím hiện tại (đổi bằng F8) và 2 công tắc khoá toàn bộ nút Đỏ / Xanh.
 */
const ButtonPermissionsSection = ({
  buttonPermissions,
  setButtonPermissions,
  disableRedButtons,
  setDisableRedButtons,
  disableBlueButtons,
  setDisableBlueButtons,
  keyboardMode,
  heDiem,
}) => {
  const { t } = useTranslation();
  const currentModeConfig = CONFIG_PRESETS[keyboardMode] || CONFIG_PRESETS.vovinam;
  const hiddenFields = currentModeConfig.hiddenFields || [];
  const disabledFields = currentModeConfig.disabledFields || [];
  const modeLabel = KEYBOARD_MODES[keyboardMode]?.label || keyboardMode;
  const twoPointSystem = Number(heDiem || 2) === 2;

  // Mỗi hàng có thể gắn nhiều khoá (Figma: "+5, +10" chung 1 công tắc)
  const groups = [
    {
      key: "score",
      title: t("ui.doikhang.perm_group_score", "Nút điểm"),
      items: [
        { keys: ["hien_thi_button_diem_1"], label: "+1 / −1" },
        { keys: ["hien_thi_button_diem_2"], label: "+2 / −2" },
        {
          keys: ["hien_thi_button_diem_3"],
          label: "+3 / −3",
          lockReason: twoPointSystem ? t("ui.doikhang.perm_lock_3_in_2", "Không dùng ở hệ 2 điểm") : null,
        },
        { keys: ["hien_thi_button_diem_5", "hien_thi_button_diem_10"], label: "+5, +10" },
      ],
    },
    {
      key: "action",
      title: t("ui.doikhang.perm_group_action", "Hành động"),
      items: [
        { keys: ["hien_thi_button_nhac_nho"], label: t("scoreboard.doikhang.button_remind") },
        { keys: ["hien_thi_button_canh_cao"], label: t("scoreboard.doikhang.button_warn") },
        { keys: ["hien_thi_button_don_chan"], label: t("scoreboard.doikhang.button_kick") },
        { keys: ["hien_thi_button_bien"], label: t("scoreboard.doikhang.button_edge") },
        { keys: ["hien_thi_button_nga"], label: t("scoreboard.doikhang.button_fall") },
        { keys: ["hien_thi_button_y_te"], label: t("scoreboard.doikhang.button_medical") },
        { keys: ["hien_thi_button_thang"], label: t("scoreboard.doikhang.button_winner") },
      ],
    },
    {
      key: "control",
      rare: true, // ít đổi → thu gọn mặc định
      title: t("ui.doikhang.perm_group_control", "Điều khiển"),
      items: [
        { keys: ["hien_thi_button_hiep_phu"], label: t("scoreboard.doikhang.button_extra_round") },
        { keys: ["hien_thi_button_ket_thuc"], label: t("scoreboard.doikhang.button_finish") },
        { keys: ["hien_thi_button_tran_truoc"], label: t("scoreboard.doikhang.button_prev_match") },
        { keys: ["hien_thi_button_tran_tiep_theo"], label: t("scoreboard.doikhang.button_next_match") },
        { keys: ["hien_thi_button_quay_lai"], label: t("scoreboard.doikhang.button_exit") },
        { keys: ["hien_thi_button_reset"], label: t("scoreboard.doikhang.button_reset") },
        { keys: ["hien_thi_button_lich_su"], label: t("scoreboard.doikhang.button_history") },
        { keys: ["hien_thi_button_cau_hinh"], label: t("scoreboard.doikhang.button_config") },
      ],
    },
  ];

  const [showRare, setShowRare] = useState(false);
  const setKeys = (keys, value) =>
    setButtonPermissions({ ...buttonPermissions, ...Object.fromEntries(keys.map((k) => [k, value])) });

  return (
    <section className="flex flex-col gap-5" aria-label={t("ui.doikhang.cfg_tab_buttons", "Quyền dùng nút")}>
      {/* Figma B4: bộ phím (F8) + khoá toàn bộ nút từng giáp */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <p className={cx("flex items-center gap-2 text-base font-medium", ui.text)}>
          {t("ui.doikhang.perm_keyset", { defaultValue: "Bộ phím: {{mode}}", mode: modeLabel })}
          <Kbd>F8</Kbd>
        </p>
        <div className="ml-auto flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-2.5">
            <span id="dk-disable-red-label" className={cx("text-sm", ui.text)}>
              {t("ui.doikhang.perm_lock_red", "Khoá toàn bộ nút Đỏ")}
            </span>
            <Switch id="dk-disable-red" checked={disableRedButtons} onChange={setDisableRedButtons} labelledBy="dk-disable-red-label" />
          </div>
          <div className="flex items-center gap-2.5">
            <span id="dk-disable-blue-label" className={cx("text-sm", ui.text)}>
              {t("ui.doikhang.perm_lock_blue", "Khoá toàn bộ nút Xanh")}
            </span>
            <Switch id="dk-disable-blue" checked={disableBlueButtons} onChange={setDisableBlueButtons} labelledBy="dk-disable-blue-label" />
          </div>
        </div>
      </div>

      {/* Figma B4: nhóm thẻ – Nút điểm + Hành động luôn hiện; Điều khiển (ít dùng) thu gọn */}
      {(() => {
        const visible = groups
          .map((g) => ({ ...g, items: g.items.filter((item) => !item.keys.every((k) => hiddenFields.includes(k))) }))
          .filter((g) => g.items.length > 0);
        const isOn = (item) => !item.lockReason && item.keys.some((k) => buttonPermissions[k]);
        const rows = (g) =>
          g.items.map((item) => {
            const locked = !!item.lockReason;
            return (
              <PermRow
                key={item.keys[0]}
                id={`dk-perm-${item.keys[0]}`}
                label={item.label}
                reason={item.lockReason}
                checked={isOn(item)}
                disabled={locked || item.keys.every((k) => disabledFields.includes(k))}
                onChange={(v) => setKeys(item.keys, v)}
              />
            );
          });
        const common = visible.filter((g) => !g.rare);
        const rare = visible.filter((g) => g.rare);
        return (
          <>
            <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
              {common.map((g) => (
                <div key={g.key} role="group" aria-labelledby={`dk-perm-group-${g.key}`} className="rounded-xl border border-ws-line px-5 pb-1.5 pt-3.5">
                  <h3 id={`dk-perm-group-${g.key}`} className={cx("pb-1 text-base font-semibold", ui.text)}>
                    {g.title}
                  </h3>
                  {rows(g)}
                </div>
              ))}
            </div>
            {rare.map((g) => (
              <div key={g.key} role="group" aria-labelledby={`dk-perm-group-${g.key}`} className="rounded-xl border border-ws-line px-5 py-1.5">
                <button
                  type="button"
                  aria-expanded={showRare}
                  aria-controls={`dk-perm-body-${g.key}`}
                  onClick={() => setShowRare((v) => !v)}
                  className="flex min-h-[44px] w-full items-center gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary/50"
                >
                  <ChevronDownIcon aria-hidden="true" className={cx("h-4 w-4 shrink-0 transition-transform", ui.text, showRare ? "rotate-180" : "")} />
                  <span id={`dk-perm-group-${g.key}`} className={cx("text-base font-semibold", ui.text)}>
                    {g.title}
                  </span>
                  <span className={cx("text-sm", ui.muted)}>
                    {t("ui.doikhang.perm_on_count", {
                      defaultValue: "{{on}}/{{total}} nút đang bật · ít khi cần đổi",
                      on: g.items.filter(isOn).length,
                      total: g.items.length,
                    })}
                  </span>
                </button>
                {showRare && (
                  <div id={`dk-perm-body-${g.key}`} className="grid grid-cols-1 gap-x-8 pb-1 md:grid-cols-2">
                    {rows(g)}
                  </div>
                )}
              </div>
            ))}
          </>
        );
      })()}
    </section>
  );
};

export default ButtonPermissionsSection;
