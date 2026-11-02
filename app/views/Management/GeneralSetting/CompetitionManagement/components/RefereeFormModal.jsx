import React from "react";
import { useTranslation } from "react-i18next";
import Modal from "../../../../../components/Modal";
import { Btn, Field, cx, ui } from "../../../../../components/ui";

const SEATS = [1, 2, 3, 4, 5, 6, 7];

const CheckTile = ({ id, checked, onChange, title, description }) => (
  <label
    htmlFor={id}
    className={cx(
      "flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors",
      checked
        ? "border-blue-300 bg-blue-50 dark:border-blue-700 dark:bg-blue-950/40"
        : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700/50"
    )}
  >
    <input
      id={id}
      type="checkbox"
      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
      checked={!!checked}
      onChange={(e) => onChange(e.target.checked)}
    />
    <span className="flex flex-col">
      <span className={cx("text-sm font-semibold", ui.text)}>{title}</span>
      {description && <span className={cx("text-xs", ui.muted)}>{description}</span>}
    </span>
  </label>
);

/** Modal thêm / sửa trọng tài – giữ đủ các trường cũ */
export default function RefereeFormModal({ isOpen, onClose, mode, value, onChange, onSubmit }) {
  const { t } = useTranslation();
  const set = (patch) => onChange({ ...value, ...patch });

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={mode === "add" ? t("competition_management.modal_add_referee") : t("competition_management.modal_edit_referee")}
      size="large"
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label={t("competition_management.referee_name")} htmlFor="ref-full-name" required className="md:col-span-2">
            <input
              id="ref-full-name"
              type="text"
              required
              className={ui.input}
              value={value.full_name || ""}
              onChange={(e) => set({ full_name: e.target.value })}
            />
          </Field>
          <Field label={t("competition_management.unit")} htmlFor="ref-unit">
            <input id="ref-unit" type="text" className={ui.input} value={value.unit || ""} onChange={(e) => set({ unit: e.target.value })} />
          </Field>
          <Field label={t("competition_management.country")} htmlFor="ref-country">
            <input
              id="ref-country"
              type="text"
              className={cx(ui.input, "uppercase")}
              value={value.country || ""}
              onChange={(e) => set({ country: e.target.value })}
            />
          </Field>
        </div>

        <fieldset className="flex flex-col gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">
          <legend className="sr-only">{t("competition_management.referee_group")}</legend>
          <span className="text-sm font-semibold text-slate-700 dark:text-slate-300" aria-hidden="true">
            {t("competition_management.referee_group")}
          </span>
          <div className="flex flex-wrap gap-2">
            {SEATS.map((num) => (
              <CheckTile
                key={num}
                id={`ref-seat-${num}`}
                checked={value[`r${num}`]}
                onChange={(checked) => set({ [`r${num}`]: checked })}
                title={t("ui.competition.seat_n", "Vị trí giám định {{n}}", { n: num })}
              />
            ))}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">{t("competition_management.special_referee_permissions")}</legend>
          <span className="text-sm font-semibold text-slate-700 dark:text-slate-300" aria-hidden="true">
            {t("competition_management.special_referee_permissions")}
          </span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <CheckTile
              id="ref-machine"
              checked={value.is_ref_machine}
              onChange={(checked) => set({ is_ref_machine: checked })}
              title={t("competition_management.machine_referee_label")}
              description={t("competition_management.machine_referee_desc")}
            />
            <CheckTile
              id="ref-court"
              checked={value.is_ref_court}
              onChange={(checked) => set({ is_ref_court: checked })}
              title={t("competition_management.court_referee_label")}
              description={t("competition_management.court_referee_desc")}
            />
          </div>
        </fieldset>

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">
          <Btn onClick={onClose}>{t("competition_management.cancel")}</Btn>
          <Btn type="submit" variant="primary">
            {mode === "add" ? t("competition_management.button_add") : t("competition_management.button_save")}
          </Btn>
        </div>
      </form>
    </Modal>
  );
}
