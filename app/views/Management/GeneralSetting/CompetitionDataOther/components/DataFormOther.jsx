import React from "react";
import { useTranslation } from "react-i18next";
import { cx, Field, SectionTitle, ui } from "../../../../../components/ui";

/**
 * Form cập nhật 1 lượt thi Quyền/Võ nhạc (thông tin, điểm giám định, VĐV).
 * Nút gửi nằm ở chân modal (form={formId}).
 */
export default function DataFormOther({
  formId,
  row = null,
  onSubmit,
  isCreate = false,
  sheetData,
  showAlert,
  soGiamDinh = 5,
  referrers = [],
}) {
  const { t } = useTranslation();

  // match_type
  const match_type = sheetData?.data?.[0]?.[0] || "DOL";

  const getNumAthletesByType = (type) => {
    if (type === "DOL") return 1;
    if (type === "SOL" || type === "TUV") return 2;
    if (type === "DAL") return 4;
    return 1;
  };

  const initialMatchType = row?.match_type ?? match_type ?? "DOL";
  const initialNumAthletes = row?.athletes?.length ?? getNumAthletesByType(initialMatchType);

  const [formData, setFormData] = React.useState({
    match_no: row?.match_no ?? sheetData?.match_no ?? "",
    match_name: row?.match_name ?? sheetData?.match_name ?? "",
    match_type: initialMatchType,
    match_status: row?.match_status || "WAI",
    team_name: row?.team_name ?? sheetData?.match_no ?? "",
    scores: row?.scores || {},
    athletes:
      row?.athletes ||
      Array(initialNumAthletes)
        .fill(null)
        .map(() => ({ athlete_name: "", athlete_unit: "" })),
  });

  const handleAthleteChange = (index, field, value) => {
    const newAthletes = [...formData.athletes];
    newAthletes[index] = { ...newAthletes[index], [field]: value };
    setFormData({ ...formData, athletes: newAthletes });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!formData.match_no) {
      showAlert(t("competition_data_other.please_enter_match_no"));
      return;
    }
    const hasAthlete = formData.athletes.some((a) => a.athlete_name && a.athlete_name.trim());
    if (!hasAthlete) {
      showAlert(t("competition_data_other.please_enter_at_least_one_athlete"));
      return;
    }
    onSubmit(formData);
  };

  const isVon = formData.match_type === "VON";
  const totalJudges = isVon ? 7 : soGiamDinh;

  const handleJudgeScore = (i, raw) => {
    const val = raw === "" ? "" : Number(raw);
    const newScores = { ...formData.scores, [`judge${i + 1}`]: val };
    const judgeScores = [];
    let hasInput = false;
    for (let j = 1; j <= totalJudges; j++) {
      const jScore = newScores[`judge${j}`];
      if (jScore !== undefined && jScore !== "") hasInput = true;
      judgeScores.push(Number(jScore || 0));
    }
    if (hasInput) {
      let total = 0;
      if (isVon) {
        const cm = (judgeScores[0] + judgeScores[1]) / 2;
        const nt = (judgeScores[2] + judgeScores[3]) / 2;
        const th = (judgeScores[4] + judgeScores[5]) / 2;
        total = cm * 0.3 + nt * 0.3 + th * 0.3 + judgeScores[6] * 0.1;
      } else if (soGiamDinh === 5) {
        total = judgeScores.reduce((a, b) => a + b, 0) - Math.min(...judgeScores) - Math.max(...judgeScores);
      } else {
        total = judgeScores.reduce((a, b) => a + b, 0);
      }
      newScores.total = Number(total.toFixed(2));
    }
    setFormData({ ...formData, scores: newScores });
  };

  const vonGroup = (i) => (i <= 1 ? "CM" : i <= 3 ? "NT" : i <= 5 ? "TH" : "TTT");

  const roleLabel = (role) => {
    if (role.startsWith("r")) return `${t("competition_data_other.judge_role")} ${role.substring(1)}`;
    if (role === "machine") return t("competition_data_other.machine_referee");
    if (role === "court") return t("competition_data_other.court_referee");
    return role;
  };

  return (
    <form id={formId} onSubmit={handleSubmit} className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      <div className="flex flex-col gap-6 xl:col-span-7">
        <section className="flex flex-col gap-3">
          <SectionTitle title={t("competition_data_other.form_match_profile")} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label={t("competition_data_other.form_match_no")} htmlFor="other-match-no" required>
              <input
                id="other-match-no"
                readOnly={!isCreate}
                type="text"
                value={formData.match_no}
                onChange={(e) => setFormData({ ...formData, match_no: e.target.value })}
                className={cx(ui.input, !isCreate && "opacity-60")}
                placeholder={t("competition_data_other.form_match_no_placeholder")}
              />
            </Field>
            <Field label={t("competition_data_other.form_current_status")} htmlFor="other-status">
              <select
                id="other-status"
                value={formData.match_status}
                onChange={(e) => setFormData({ ...formData, match_status: e.target.value })}
                className={ui.select}
              >
                <option value="WAI">{t("competition_data_other.form_status_waiting")}</option>
                <option value="IN">{t("competition_data_other.form_status_in_progress")}</option>
                <option value="FIN">{t("competition_data_other.form_status_finished")}</option>
                <option value="CAN">{t("competition_data_other.form_status_cancelled")}</option>
              </select>
            </Field>
            <Field label={t("competition_data_other.form_match_content")} htmlFor="other-match-name" className="md:col-span-2">
              <input
                id="other-match-name"
                readOnly={!isCreate}
                type="text"
                value={formData.match_name || ""}
                onChange={(e) => setFormData({ ...formData, match_name: e.target.value })}
                className={cx(ui.input, !isCreate && "opacity-60")}
                placeholder={t("competition_data_other.form_match_content_placeholder")}
              />
            </Field>
            <Field label={t("competition_data_other.form_unit_name")} htmlFor="other-team" className="md:col-span-2">
              <input
                id="other-team"
                type="text"
                value={formData.team_name}
                onChange={(e) => {
                  const newAthletes = formData.athletes.map((a) => ({ ...a, athlete_unit: e.target.value }));
                  setFormData({ ...formData, athletes: newAthletes, team_name: e.target.value });
                }}
                className={ui.input}
                placeholder={t("competition_data_other.form_unit_name_placeholder")}
              />
            </Field>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <SectionTitle title={t("competition_data_other.form_score_system")} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: totalJudges }).map((_, i) => (
              <Field
                key={`judge-input-${i}`}
                htmlFor={`other-judge-${i}`}
                label={`${t("ui.matches.alloc.judge_short", "GĐ")}${i + 1}${isVon ? ` · ${vonGroup(i)}` : ""}`}
              >
                <input
                  id={`other-judge-${i}`}
                  type="number"
                  step="0.01"
                  value={formData.scores?.[`judge${i + 1}`] ?? ""}
                  onChange={(e) => handleJudgeScore(i, e.target.value)}
                  className={cx(ui.input, "tabular-nums")}
                  placeholder="0.0"
                />
              </Field>
            ))}
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 dark:border-blue-900 dark:bg-blue-950/40">
            <label htmlFor="other-total">
              <span className="block text-sm font-semibold text-blue-800 dark:text-blue-300">{t("competition_data_other.form_final_score")}</span>
              <span className={cx("block text-xs", ui.muted)}>{t("competition_data_other.form_auto_calculated")}</span>
            </label>
            <input
              id="other-total"
              type="number"
              step="0.01"
              value={formData.scores?.total ?? ""}
              onChange={(e) =>
                setFormData({ ...formData, scores: { ...formData.scores, total: e.target.value === "" ? "" : Number(e.target.value) } })
              }
              className={cx(ui.input, "!w-36 text-right text-lg font-bold tabular-nums")}
              placeholder="0.0"
            />
          </div>
        </section>
      </div>

      <div className="flex flex-col gap-6 xl:col-span-5">
        <section className="flex flex-col gap-3">
          <SectionTitle title={t("competition_data_other.form_competing_members")} />
          <div className="flex flex-col gap-2">
            {formData.athletes.map((athlete, idx) => (
              <Field
                key={`athlete-item-${idx}`}
                htmlFor={`other-athlete-${idx}`}
                label={`${t("competition_data_other.form_athlete_name")} ${idx + 1}`}
              >
                <input
                  id={`other-athlete-${idx}`}
                  type="text"
                  value={athlete.athlete_name}
                  onChange={(e) => handleAthleteChange(idx, "athlete_name", e.target.value)}
                  className={ui.input}
                  placeholder={t("competition_data_other.form_athlete_name_placeholder")}
                />
              </Field>
            ))}
          </div>
        </section>

        {referrers && referrers.length > 0 && (
          <section className="flex flex-col gap-3">
            <SectionTitle title={t("competition_data_other.form_referee_council")} />
            <ul className="flex flex-col divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
              {referrers.map((ref, idx) => (
                <li key={`ref-${idx}`} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span className={ui.muted}>{roleLabel(ref.role)}</span>
                  <span className={cx("truncate font-semibold", ui.text)}>{ref.full_name}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </form>
  );
}
