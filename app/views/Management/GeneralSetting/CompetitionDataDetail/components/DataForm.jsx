import React from "react";
import { useTranslation } from "react-i18next";
import { cx, Field, ui } from "../../../../../components/ui";

/**
 * Form cập nhật 1 trận Đối kháng. Nút gửi nằm ở chân modal (form={formId}).
 */
export default function DataForm({
  formId,
  headers,
  data = null,
  row = null,
  onSubmit,
  showAlert,
}) {
  const { t } = useTranslation();

  // Loại bỏ cột VĐV thắng (cột cuối cùng) khỏi form
  const editableHeaders = headers.slice(0, -1);

  const [formData, setFormData] = React.useState(() => {
    const initialData = {};
    editableHeaders.forEach((_, index) => {
      initialData[`col_${index}`] = data ? data[index] || "" : "";
    });
    initialData.match_status = row?.match_status || "WAI";

    // Khởi tạo winner
    const existingWinner = data ? data[data.length - 1] : "";
    const redName = data ? data[3] : "";
    const blueName = data ? data[6] : "";

    let initialWinner = "";
    if (existingWinner && existingWinner !== "-") {
      if (redName && existingWinner.includes(redName)) initialWinner = "red";
      else if (blueName && existingWinner.includes(blueName)) initialWinner = "blue";
    }
    initialData.winner = initialWinner;

    return initialData;
  });

  const set = (field) => (e) => setFormData({ ...formData, [field]: e.target.value });

  const handleSubmit = (e) => {
    e.preventDefault();

    // Validation
    const requiredFields = ["col_0", "col_1", "col_2", "col_3", "col_6"]; // STT, Nội dung, Hạng cân, VĐV đỏ, VĐV xanh
    const missingFields = requiredFields.filter((field) => {
      const value = formData[field];
      return !value || (typeof value === "string" && value.trim() === "");
    });

    if (missingFields.length > 0) {
      showAlert(t("competition_detail.data_form.required_fields_error"));
      return;
    }

    onSubmit(formData);
  };

  const sideBox = (side) => {
    const red = side === "red";
    const nameCol = red ? "col_3" : "col_6";
    const unitCol = red ? "col_4" : "col_7";
    return (
      <fieldset
        className={cx(
          "rounded-xl border p-4",
          red
            ? "border-red-200 bg-red-50/60 dark:border-red-900/60 dark:bg-red-950/20"
            : "border-blue-200 bg-blue-50/60 dark:border-blue-900/60 dark:bg-blue-950/20"
        )}
      >
        <legend className={cx("px-1 text-sm font-bold", red ? "text-red-700 dark:text-red-400" : "text-blue-700 dark:text-blue-400")}>
          {t(red ? "competition_detail.data_form.red_corner_label" : "competition_detail.data_form.blue_corner_label")}
        </legend>
        <div className="flex flex-col gap-3">
          <Field label={t("competition_detail.data_form.name_label")} htmlFor={`dk-${nameCol}`} required>
            <input
              id={`dk-${nameCol}`}
              type="text"
              value={formData[nameCol] || ""}
              onChange={set(nameCol)}
              className={ui.input}
              placeholder={t(red ? "competition_detail.data_form.red_athlete_name_placeholder" : "competition_detail.data_form.blue_athlete_name_placeholder")}
            />
          </Field>
          <Field label={t("competition_detail.data_form.unit_label")} htmlFor={`dk-${unitCol}`}>
            <input
              id={`dk-${unitCol}`}
              type="text"
              value={formData[unitCol] || ""}
              onChange={set(unitCol)}
              className={ui.input}
              placeholder={t("competition_detail.data_form.unit_placeholder")}
            />
          </Field>
        </div>
      </fieldset>
    );
  };

  const winnerBtn = (value, label, activeCls) => {
    const active = formData.winner === value;
    return (
      <button
        type="button"
        aria-pressed={active}
        onClick={() => setFormData({ ...formData, winner: value })}
        className={cx(
          "h-10 flex-1 rounded-lg border text-sm font-semibold transition-colors",
          active
            ? activeCls
            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        )}
      >
        {label}
      </button>
    );
  };

  return (
    <form id={formId} onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Field label={editableHeaders[0] || t("competition_detail.data_form.stt_label")} htmlFor="dk-col_0" required>
          <input id="dk-col_0" disabled type="text" value={formData.col_0 || ""} className={cx(ui.input, "opacity-60")} />
        </Field>
        <Field label={t("competition_detail.data_form.status_label")} htmlFor="dk-status" className="md:col-span-2">
          <select id="dk-status" value={formData.match_status} onChange={set("match_status")} className={ui.select}>
            <option value="WAI">{t("competition_detail.data_form.status_waiting")}</option>
            <option value="IN">{t("competition_detail.data_form.status_ongoing")}</option>
            <option value="FIN">{t("competition_detail.data_form.status_finished")}</option>
            <option value="CAN">{t("competition_detail.data_form.status_cancelled")}</option>
          </select>
        </Field>
        <Field label={editableHeaders[1] || t("competition_detail.data_form.content_label")} htmlFor="dk-col_1" required className="md:col-span-2">
          <input
            id="dk-col_1"
            type="text"
            value={formData.col_1 || ""}
            onChange={set("col_1")}
            className={ui.input}
            placeholder={t("competition_detail.data_form.content_placeholder")}
          />
        </Field>
        <Field label={editableHeaders[2] || t("competition_detail.data_form.weight_label")} htmlFor="dk-col_2" required>
          <input
            id="dk-col_2"
            type="text"
            value={formData.col_2 || ""}
            onChange={set("col_2")}
            className={ui.input}
            placeholder={t("competition_detail.data_form.weight_placeholder")}
          />
        </Field>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {sideBox("red")}
        {sideBox("blue")}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            {t("competition_detail.data_form.winner_label")}
          </span>
          {formData.winner && (
            <button
              type="button"
              onClick={() => setFormData({ ...formData, winner: "" })}
              className="text-sm font-semibold text-slate-500 hover:text-red-600 dark:text-slate-400"
            >
              {t("competition_detail.data_form.clear_winner")}
            </button>
          )}
        </div>
        <div className="flex gap-3">
          {winnerBtn("red", t("ui.matches.red_wins", "Đỏ thắng"), "border-red-600 bg-red-600 text-white")}
          {winnerBtn("blue", t("ui.matches.blue_wins", "Xanh thắng"), "border-blue-600 bg-blue-600 text-white")}
        </div>
      </div>
    </form>
  );
}
