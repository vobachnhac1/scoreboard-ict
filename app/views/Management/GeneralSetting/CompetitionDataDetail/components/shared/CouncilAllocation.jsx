/**
 * "Hội đồng chấm cho nội dung" – dùng chung cho Đối kháng & Quyền/Võ nhạc.
 * Mỗi vị trí GĐ1..n là 1 select, sau đó TT máy, TT sân. Ghế trống báo đỏ.
 * Dữ liệu lưu giữ nguyên định dạng cũ: [{ role, referee_id, full_name }],
 * "Dùng hội đồng mặc định" ⇒ lưu mảng rỗng (như công tắc "Mặc định" trước đây).
 */
import React from "react";
import { useTranslation } from "react-i18next";
import { Btn, Card, cx, Kbd, ui } from "../../../../../../components/ui";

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
      label: t("ui.matches.alloc.machine_long", "Trọng tài máy"),
      options: availableReferees.filter((r) => r.is_ref_machine === 1),
      divider: true,
    },
    {
      role: "court",
      label: t("ui.matches.alloc.court_long", "Trọng tài sân"),
      options: availableReferees.filter((r) => r.is_ref_court === 1),
    },
  ];

  const isEmpty = (role) => selected[role] === "" || selected[role] == null;
  const emptySeats = seats.filter((s) => isEmpty(s.role)).map((s) => s.label);

  // Ctrl/⌘+S = Lưu phân bổ (Figma M5b)
  const saveRef = React.useRef(save);
  saveRef.current = save;
  React.useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const renderSeat = (s) => {
    const value = selected[s.role] ?? "";
    const empty = value === "" && !useDefault;
    const id = `council-${s.role}`;
    return (
      <div key={s.role} className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor={id} className={cx("text-sm font-medium", ui.text)}>
          {s.label}
          {s.hint && <span className={cx("ml-1 text-xs font-normal", ui.muted)}>· {s.hint}</span>}
        </label>
        <select
          id={id}
          value={value}
          onChange={(e) => change(s.role, e.target.value)}
          aria-invalid={empty || undefined}
          aria-describedby={empty ? `${id}-err` : undefined}
          className={cx(ui.select, empty && "!border-status-danger")}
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
        {empty && (
          <p id={`${id}-err`} className="text-xs text-status-danger">
            {t("ui.matches.alloc.seat_empty", "Ghế này chưa có người")}
          </p>
        )}
      </div>
    );
  };

  const judgeSeats = seats.filter((s) => !["machine", "court"].includes(s.role));
  const opSeats = seats.filter((s) => ["machine", "court"].includes(s.role));
  const lcFirst = (str) => (str ? str.charAt(0).toLowerCase() + str.slice(1) : "");

  return (
    <Card className="max-w-[916px] !p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className={cx("text-base font-semibold", ui.text)}>{t("ui.matches.alloc.title", "Hội đồng chấm cho nội dung")}</h3>
          {subtitle && <p className={cx("mt-0.5 text-xs", ui.muted)}>{subtitle}</p>}
        </div>
        <Btn size="sm" variant="ghost" onClick={clearAll} disabled={useDefault}>
          {t("competition_detail.referee_allocation.clear_all")}
        </Btn>
      </div>

      <div className="mt-5 flex items-center gap-3">
        <button
          type="button"
          role="switch"
          id="council-use-default"
          aria-checked={useDefault}
          onClick={() => setUseDefault((v) => !v)}
          className={cx(
            "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary focus-visible:ring-offset-2",
            useDefault ? "bg-ws-primary" : "bg-ws-control"
          )}
        >
          <span className={cx("inline-block h-5 w-5 rounded-full bg-white shadow transition-transform", useDefault ? "translate-x-[22px]" : "translate-x-0.5")} />
        </button>
        <label htmlFor="council-use-default" className={cx("cursor-pointer text-sm", ui.text)}>
          {t("ui.matches.alloc.use_default_long", "Dùng hội đồng mặc định của giải")}
        </label>
      </div>

      <fieldset disabled={useDefault} className={cx("mt-5", useDefault && "opacity-50")}>
        <legend className="sr-only">{t("ui.matches.alloc.judges", "Giám định")}</legend>
        <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">{judgeSeats.map(renderSeat)}</div>
      </fieldset>

      <fieldset disabled={useDefault} className={cx("mt-6 border-t border-ws-line pt-5", useDefault && "opacity-50")}>
        <legend className={cx("float-left mb-3 w-full text-sm font-semibold", ui.text)}>{t("ui.matches.alloc.operational_title", "Trọng tài điều hành")}</legend>
        <div className="clear-both grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">{opSeats.map(renderSeat)}</div>
      </fieldset>

      {useDefault && (
        <p className={cx("mt-5 text-sm", ui.muted)}>
          {t("ui.matches.alloc.default_note", "Đang dùng hội đồng mặc định: khi lưu, nội dung này sẽ không giữ phân bổ riêng.")}
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-end gap-4 border-t border-ws-line pt-5">
        <p
          data-testid="alloc-scope"
          className={cx("min-w-0 flex-1 text-sm", !useDefault && emptySeats.length ? "text-status-danger" : ui.muted)}
        >
          {!useDefault && emptySeats.length
            ? [t("ui.matches.alloc.empty_seats_short", "{{seats}} chưa có người", { seats: emptySeats.join(", ") }), lcFirst(scopeText)].filter(Boolean).join(" · ")
            : scopeText}
        </p>
        <Btn variant="primary" onClick={save}>
          {t("ui.matches.alloc.save", "Lưu phân bổ")}
          <Kbd className="border-ws-on-primary text-ws-on-primary">Ctrl S</Kbd>
        </Btn>
      </div>
    </Card>
  );
}
