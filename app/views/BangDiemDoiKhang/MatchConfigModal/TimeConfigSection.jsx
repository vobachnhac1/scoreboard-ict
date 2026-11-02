import React from "react";
import { useTranslation } from "react-i18next";
import { Field, SectionTitle, ui, cx } from "../../../components/ui";

const FIELDS = [
  { key: "thoi_gian_thi_dau", label: "scoreboard.doikhang.time_config_match_time" },
  { key: "thoi_gian_nghi", label: "scoreboard.doikhang.time_config_break_time" },
  { key: "thoi_gian_hiep_phu", label: "scoreboard.doikhang.time_config_extra_time" },
  { key: "thoi_gian_y_te", label: "scoreboard.doikhang.time_config_medical_time" },
];

/**
 * Section: Cấu hình thời gian (thi đấu, nghỉ, hiệp phụ, y tế) – đơn vị giây
 */
const TimeConfigSection = ({ matchInfo, setMatchInfo }) => {
  const { t } = useTranslation();

  return (
    <section className="flex flex-col gap-3">
      <SectionTitle title={t("scoreboard.doikhang.time_config_title")} />
      <div className="grid grid-cols-2 gap-4">
        {FIELDS.map((f) => (
          <Field key={f.key} label={t(f.label)} htmlFor={`dk-cfg-${f.key}`}>
            <input
              id={`dk-cfg-${f.key}`}
              type="number"
              value={matchInfo[f.key]}
              onChange={(e) =>
                setMatchInfo({
                  ...matchInfo,
                  [f.key]: parseInt(e.target.value),
                })
              }
              className={cx(ui.input, "font-semibold tabular-nums")}
            />
          </Field>
        ))}
      </div>
    </section>
  );
};

export default TimeConfigSection;
