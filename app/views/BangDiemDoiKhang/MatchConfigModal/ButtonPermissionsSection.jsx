import React from "react";
import { useTranslation } from "react-i18next";
import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { SectionTitle, ui, cx } from "../../../components/ui";

import { CONFIG_PRESETS } from "../keyboardConfig";

/** Ô bật/tắt dạng chip (checkbox thật bên trong để giữ hành vi & khả năng truy cập) */
const ToggleChip = ({ id, label, checked, disabled, onChange }) => (
  <label
    htmlFor={id}
    className={cx(
      "flex min-h-[36px] items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
      checked
        ? "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-700 dark:bg-blue-950/50 dark:text-blue-200"
        : "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
      disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:border-blue-400 dark:hover:border-blue-500"
    )}
  >
    <input
      id={id}
      type="checkbox"
      disabled={disabled}
      checked={!!checked}
      onChange={onChange}
      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-700"
    />
    <span>{label}</span>
  </label>
);

/**
 * Section: Quyền hiển thị buttons
 * Quản lý permissions cho tất cả các buttons trong scoreboard
 */
const ButtonPermissionsSection = ({
  buttonPermissions,
  setButtonPermissions,
  disableRedButtons,
  setDisableRedButtons,
  disableBlueButtons,
  setDisableBlueButtons,
  keyboardMode,
}) => {
  const { t } = useTranslation();
  const currentModeConfig = CONFIG_PRESETS[keyboardMode] || CONFIG_PRESETS.vovinam;
  const hiddenFields = currentModeConfig.hiddenFields || [];
  const disabledFields = currentModeConfig.disabledFields || [];

  const groups = [
    {
      key: "score",
      title: t("scoreboard.doikhang.button_permissions_score"),
      cols: "grid-cols-2 sm:grid-cols-5",
      items: [
        { key: "hien_thi_button_diem_1", label: t("scoreboard.doikhang.button_score_1") },
        { key: "hien_thi_button_diem_2", label: t("scoreboard.doikhang.button_score_2") },
        { key: "hien_thi_button_diem_3", label: t("scoreboard.doikhang.button_score_3") },
        { key: "hien_thi_button_diem_5", label: t("scoreboard.doikhang.button_score_5") },
        { key: "hien_thi_button_diem_10", label: t("scoreboard.doikhang.button_score_10") },
      ],
    },
    {
      key: "action",
      title: t("scoreboard.doikhang.button_permissions_action"),
      cols: "grid-cols-2 sm:grid-cols-4",
      items: [
        { key: "hien_thi_button_nhac_nho", label: t("scoreboard.doikhang.button_remind") },
        { key: "hien_thi_button_canh_cao", label: t("scoreboard.doikhang.button_warn") },
        { key: "hien_thi_button_don_chan", label: t("scoreboard.doikhang.button_kick") },
        { key: "hien_thi_button_bien", label: t("scoreboard.doikhang.button_edge") },
        { key: "hien_thi_button_nga", label: t("scoreboard.doikhang.button_fall") },
        { key: "hien_thi_button_y_te", label: t("scoreboard.doikhang.button_medical") },
        { key: "hien_thi_button_thang", label: t("scoreboard.doikhang.button_winner") },
      ],
    },
    {
      key: "control",
      title: t("scoreboard.doikhang.button_permissions_control"),
      cols: "grid-cols-2 sm:grid-cols-4",
      items: [
        { key: "hien_thi_button_quay_lai", label: t("scoreboard.doikhang.button_exit") },
        { key: "hien_thi_button_reset", label: t("scoreboard.doikhang.button_reset") },
        { key: "hien_thi_button_lich_su", label: t("scoreboard.doikhang.button_history") },
        { key: "hien_thi_button_cau_hinh", label: t("scoreboard.doikhang.button_config") },
        { key: "hien_thi_button_ket_thuc", label: t("scoreboard.doikhang.button_finish") },
        { key: "hien_thi_button_tran_tiep_theo", label: t("scoreboard.doikhang.button_next_match") },
        { key: "hien_thi_button_tran_truoc", label: t("scoreboard.doikhang.button_prev_match") },
        { key: "hien_thi_button_hiep_phu", label: t("scoreboard.doikhang.button_extra_round") },
      ],
    },
  ];

  return (
    <section className="flex flex-col gap-5">
      <SectionTitle title={t("scoreboard.doikhang.button_permissions_title")} />

      {groups.map((g) => {
        const items = g.items.filter((item) => !hiddenFields.includes(item.key));
        if (items.length === 0) return null;
        return (
          <fieldset key={g.key} className="m-0 border-0 p-0">
            <legend className={cx("mb-2 text-sm font-semibold", ui.text)}>{g.title}</legend>
            <div className={cx("grid gap-2", g.cols)}>
              {items.map((item) => (
                <ToggleChip
                  key={item.key}
                  id={`dk-perm-${item.key}`}
                  label={item.label}
                  checked={buttonPermissions[item.key]}
                  disabled={disabledFields.includes(item.key)}
                  onChange={(e) => setButtonPermissions({ ...buttonPermissions, [item.key]: e.target.checked })}
                />
              ))}
            </div>
          </fieldset>
        );
      })}

      <fieldset className="m-0 border-0 p-0">
        <legend className={cx("mb-2 text-sm font-semibold", ui.text)}>{t("scoreboard.doikhang.button_permissions_disable")}</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label
            htmlFor="dk-disable-red"
            className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-semibold text-red-700 dark:border-red-900 dark:bg-slate-800 dark:text-red-300"
          >
            {t("scoreboard.doikhang.button_permissions_disable_red")}
            <input
              id="dk-disable-red"
              type="checkbox"
              checked={disableRedButtons}
              onChange={(e) => setDisableRedButtons(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500 dark:border-slate-600 dark:bg-slate-700"
            />
          </label>
          <label
            htmlFor="dk-disable-blue"
            className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-700 dark:border-blue-900 dark:bg-slate-800 dark:text-blue-300"
          >
            {t("scoreboard.doikhang.button_permissions_disable_blue")}
            <input
              id="dk-disable-blue"
              type="checkbox"
              checked={disableBlueButtons}
              onChange={(e) => setDisableBlueButtons(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-700"
            />
          </label>
        </div>
        <p className={cx("mt-2 flex items-center gap-1.5 text-xs", ui.muted)}>
          <ExclamationTriangleIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t("scoreboard.doikhang.button_permissions_disable_note")}
        </p>
      </fieldset>
    </section>
  );
};

export default ButtonPermissionsSection;
