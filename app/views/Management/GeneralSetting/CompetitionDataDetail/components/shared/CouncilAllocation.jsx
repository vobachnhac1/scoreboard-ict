/**
 * "Hội đồng chấm cho nội dung" – dùng chung cho Đối kháng & Quyền/Võ nhạc.
 * Mỗi vị trí GĐ1..n là 1 select, sau đó TT máy, TT sân. Ghế trống báo đỏ.
 * Dữ liệu lưu giữ nguyên định dạng cũ: [{ role, referee_id, full_name }],
 * "Dùng hội đồng mặc định" ⇒ lưu mảng rỗng (như công tắc "Mặc định" trước đây).
 */
import React from "react";
import { useTranslation } from "react-i18next";
import { Btn, Card, cx, ui } from "../../../../../../components/ui";

const ROLES = ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "machine", "court"];

export default function CouncilAllocation({
  availableReferees = [],
  initialReferrers,
  onSave,
  maxReferees,
  subtitle,
  seatHint, // (idx) => string | null : mô tả phụ cho GĐ idx (vd. Võ nhạc)
  refereeFilter, // (ref, role) => bool : ai được chọn cho GĐ role
  scopeText, // Figma M5b: "Áp dụng cho N trận của nội dung này"
}) {
  const { t } = useTranslation();

  const [selected, setSelected] = React.useState(() => {
    const initial = {};
    ROLES.forEach((role) => {
      const existing = (initialReferrers || []).find((ref) => ref.role === role);
      initial[role] = existing ? existing.referee_id : "";
    });
    return initial;
  });
  const [useDefault, setUseDefault] = React.useState(false);

  const change = (role, id) => setSelected((prev) => ({ ...prev, [role]: id }));

  const clearAll = () => {
    const cleared = {};
    Object.keys(selected).forEach((k) => (cleared[k] = ""));
    setSelected(cleared);
  };

  const save = () => {
    if (useDefault) {
      onSave([]);
      return;
    }
    const referrers = Object.entries(selected)
      .filter(([role, id]) => {
        if (role.startsWith("r")) {
          const idx = parseInt(role.substring(1));
          if (idx > maxReferees) return false;
        }
        return id !== "";
      })
      .map(([role, id]) => {
        const refObj = availableReferees.find((r) => r.id === parseInt(id));
        return { role, referee_id: parseInt(id), full_name: refObj?.full_name || "" };
      });
    onSave(referrers);
  };

  const usedIds = Object.values(selected)
    .filter((id) => id !== "")
    .map((id) => parseInt(id));

  const judgeRoles = Array.from({ length: maxReferees }, (_, i) => `r${i + 1}`);
  const seats = [
    ...judgeRoles.map((role, idx) => ({
      role,
      label: `${t("ui.matches.alloc.judge_short", "GĐ")}${idx + 1}`,
      hint: seatHint ? seatHint(idx) : null,
      options: availableReferees.filter((ref) => refereeFilter(ref, role)),
    })),
    {
      role: "machine",
      label: t("ui.matches.alloc.machine", "TT máy"),
      options: availableReferees.filter((r) => r.is_ref_machine === 1),
      divider: true,
    },
    {
      role: "court",
      label: t("ui.matches.alloc.court", "TT sân"),
      options: availableReferees.filter((r) => r.is_ref_court === 1),
    },
  ];

  const emptySeats = seats.filter((s) => selected[s.role] === "" || selected[s.role] == null).map((s) => s.label);

  return (
    <Card className="max-w-3xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className={cx("text-[15px] font-semibold", ui.text)}>
            {t("ui.matches.alloc.title", "Hội đồng chấm cho nội dung")}
          </h2>
          {subtitle && <p className={cx("mt-0.5 text-sm", ui.muted)}>{subtitle}</p>}
        </div>
        <Btn size="sm" variant="ghost" onClick={clearAll} disabled={useDefault}>
          {t("competition_detail.referee_allocation.clear_all")}
        </Btn>
      </div>

      <fieldset disabled={useDefault} className={cx("mt-4 flex flex-col gap-2", useDefault && "opacity-50")}>
        {seats.map((s) => {
          const value = selected[s.role] ?? "";
          const empty = value === "";
          const id = `council-${s.role}`;
          return (
            <React.Fragment key={s.role}>
              {s.divider && (
                <div className={cx("mt-2 border-t border-slate-200 pt-3 text-xs font-semibold uppercase tracking-wide dark:border-slate-700", ui.muted)}>
                  {t("ui.matches.alloc.operational", "Trọng tài điều hành")}
                </div>
              )}
              <div className="grid grid-cols-[112px_1fr] items-center gap-3">
                <label htmlFor={id} className={cx("text-sm font-bold", ui.text)}>
                  {s.label}
                  {s.hint && <span className={cx("block text-xs font-normal", ui.muted)}>{s.hint}</span>}
                </label>
                <select
                  id={id}
                  value={value}
                  onChange={(e) => change(s.role, e.target.value)}
                  className={cx(
                    ui.select,
                    empty && !useDefault && "border-red-300 text-red-700 dark:border-red-800 dark:text-red-300"
                  )}
                >
                  <option value="">{t("ui.matches.alloc.choose", "— Chọn trọng tài —")}</option>
                  {s.options.map((ref) => {
                    const isUsed = usedIds.includes(ref.id) && String(value) !== String(ref.id);
                    return (
                      <option key={ref.id} value={ref.id} disabled={isUsed}>
                        {ref.full_name}
                        {isUsed ? ` (${t("competition_detail.referee_allocation.already_selected")})` : ""}
                      </option>
                    );
                  })}
                </select>
              </div>
            </React.Fragment>
          );
        })}
      </fieldset>

      {useDefault ? (
        <p className="mt-4 rounded-lg bg-blue-50 px-3 py-2.5 text-sm text-blue-800 dark:bg-blue-950/50 dark:text-blue-300">
          {t(
            "ui.matches.alloc.default_note",
            "Đang dùng hội đồng mặc định: khi lưu, nội dung này sẽ không giữ phân bổ riêng."
          )}
        </p>
      ) : (
        emptySeats.length > 0 && (
          <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
            {t("ui.matches.alloc.empty_seats", "{{seats}} chưa chọn người.", { seats: emptySeats.join(", ") })}
          </p>
        )
      )}

      <p className={cx("mt-3 text-xs", ui.muted)}>{t("competition_detail.referee_allocation.priority_note")}</p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Btn variant={useDefault ? "soft" : "secondary"} aria-pressed={useDefault} onClick={() => setUseDefault((v) => !v)}>
          {t("ui.matches.alloc.use_default", "Dùng hội đồng mặc định")}
        </Btn>
        <span className="flex-1" />
        {scopeText ? <span className={cx("text-xs", ui.muted)} data-testid="alloc-scope">{scopeText}</span> : null}
        <Btn variant="primary" onClick={save}>
          {t("ui.matches.alloc.save", "Lưu phân bổ")}
        </Btn>
      </div>
    </Card>
  );
}
