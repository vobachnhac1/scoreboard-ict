/**
 * Các khối hiển thị dùng chung cho bảng điểm Đối kháng:
 * màn hình điều hành (BangDiemDoiKhang) và màn hình phụ (SecondaryDisplay/DoiKhangDisplay).
 * Chỉ hiển thị – không chứa logic tính điểm / đồng hồ.
 */
import React from "react";
import { useTranslation } from "react-i18next";
import { StatPairRow, StatusBanner, FitText } from "../../../components/scoreboard";
import { getFlagImage, getDefaultFlag } from "../../../utils/flagManager";

const cx = (...c) => c.filter(Boolean).join(" ");

/** Định dạng thời gian lưu theo 0.1s → { main: "mm:ss", decimal: ".d" } */
export const formatTenths = (timeInTenths = 0) => {
  const safe = Math.max(0, Number(timeInTenths) || 0);
  const totalSeconds = Math.floor(safe / 10);
  const tenths = safe % 10;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return {
    main: `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`,
    decimal: `.${tenths}`,
  };
};

/** "HIỆP 2" hoặc "HIỆP PHỤ 1" */
export const getRoundLabel = (t, round, soHiep = 3) =>
  round > soHiep
    ? `${t("scoreboard.doikhang.extra_round_label")} ${round - soHiep}`
    : `${t("scoreboard.doikhang.round")} ${round}`;

/** Chip góc phải đầu bảng: "HIỆP 2/3" hoặc "HIỆP PHỤ 1" */
export const getRoundChipLabel = (t, round, soHiep = 3) =>
  round > soHiep
    ? `${t("scoreboard.doikhang.extra_round_label")} ${round - soHiep}`
    : `${t("scoreboard.doikhang.round")} ${round}/${soHiep}`;

const SIDE_STYLE = {
  red: {
    panel: "bg-side-red",
    head: "bg-side-red-deep",
    unit: "text-rose-200",
    cellOff: "bg-side-red-dark text-rose-300",
    rowLabel: "text-rose-200",
  },
  blue: {
    panel: "bg-side-blue",
    head: "bg-side-blue-deep",
    unit: "text-blue-200",
    cellOff: "bg-side-blue-dark text-blue-300",
    rowLabel: "text-blue-200",
  },
};

/**
 * Lưới giám định: hàng = hệ điểm (1 điểm, 2 điểm…), cột = số giám định.
 * flashing: { [refIndex]: rowIndex | -1 } – ô sáng khi giám định vừa bấm.
 */
export const JudgeGrid = ({ side = "red", rows = 2, cols = 3, flashing = {}, size = "md" }) => {
  const { t } = useTranslation();
  const s = SIDE_STYLE[side];
  const isBlue = side === "blue";
  const refName = t("scoreboard.doikhang.referrer_name");
  return (
    <div className={cx("flex flex-col gap-2 px-6 pb-5 pt-4", s.head)}>
      {Array.from({ length: rows }, (_, rowIndex) => {
        const label = (
          <span className={cx("w-[76px] shrink-0 text-lg font-bold", s.rowLabel, isBlue && "text-right")}>
            {t("ui.doikhang.points_row", { n: rowIndex + 1, defaultValue: "{{n}} điểm" })}
          </span>
        );
        return (
          <div key={rowIndex} className="flex items-center gap-2">
            {!isBlue && label}
            {Array.from({ length: cols }, (_, refIndex) => {
              const on = flashing[refIndex] === rowIndex;
              return (
                <span
                  key={refIndex}
                  className={cx(
                    "flex min-w-0 flex-1 items-center justify-center rounded-lg text-lg",
                    size === "lg" ? "h-12" : "h-11",
                    on ? "bg-amber-200 font-extrabold text-amber-950" : cx("font-semibold", s.cellOff)
                  )}
                >
                  {refName}
                  {refIndex + 1}
                </span>
              );
            })}
            {isBlue && label}
          </div>
        );
      })}
    </div>
  );
};

/**
 * Panel 1 giáp: cờ + tên + đơn vị, điểm rất lớn, lưới GĐ phía dưới.
 */
export const SidePanel = ({
  side = "red",
  name,
  unit,
  country,
  score,
  isWinner = false,
  grid, // { rows, cols, flashing } – bỏ qua để ẩn lưới
  size = "md",
}) => {
  const { t } = useTranslation();
  const s = SIDE_STYLE[side];
  const isBlue = side === "blue";
  const lg = size === "lg";

  const flag = (
    <img
      src={getFlagImage(country)}
      alt={country || "Vietnam"}
      className={cx("shrink-0 rounded-md bg-slate-100 object-cover", lg ? "h-14 w-[84px]" : "h-12 w-[72px]")}
      onError={(e) => {
        e.currentTarget.src = getDefaultFlag();
      }}
    />
  );

  const winnerChip = isWinner && (
    <span className="shrink-0 rounded-full bg-arena-accent px-4 py-1 text-xl font-extrabold text-amber-950">
      ✓ {t("scoreboard.doikhang.button_winner").toUpperCase()}
    </span>
  );

  return (
    <section
      aria-label={isBlue ? t("ui.doikhang.side_blue", "Giáp xanh") : t("ui.doikhang.side_red", "Giáp đỏ")}
      className={cx(
        "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden text-white",
        "rounded-lg",
        s.panel,
        isWinner && "ring-[6px] ring-arena-accent"
      )}
    >
      <div className={cx("flex shrink-0 items-center", lg ? "gap-5 px-7 py-6" : "gap-[18px] px-6 py-5", s.head, isBlue && "flex-row-reverse text-right")}>
        {flag}
        <div className="min-w-0 flex-1">
          {/* Tên VĐV đầy đủ: tự co, xuống 2 dòng trước khi phải cắt "…" (yêu cầu không tràn layout) */}
          <FitText className="font-extrabold uppercase" text={name} max={lg ? 52 : 44} min={lg ? 30 : 26} lines={2} lineHeight={1.08} />
          <FitText className={cx("font-medium", s.unit)} text={unit || "\u00a0"} max={lg ? 28 : 24} min={16} lines={1} lineHeight={1.25} />
        </div>
        {winnerChip}
      </div>
      <div
        className={cx(
          "flex min-h-0 flex-1 items-center justify-center font-score font-bold leading-none tabular-nums",
          lg ? "text-[380px]" : "text-[300px]"
        )}
      >
        {score}
      </div>
      {grid && <JudgeGrid side={side} rows={grid.rows} cols={grid.cols} flashing={grid.flashing} size={size} />}
    </section>
  );
};

/**
 * Bảng lỗi đối xứng ĐỎ | nhãn | XANH – theo cờ buttonPermissions.hien_thi_thong_tin_*
 */
export const PenaltyPanel = ({ buttonPermissions = {}, values, className = "" }) => {
  const { t } = useTranslation();
  const rows = [
    buttonPermissions.hien_thi_thong_tin_nhac_nho && {
      key: "remind",
      label: t("scoreboard.doikhang.button_remind"),
      red: values.remindRed,
      blue: values.remindBlue,
    },
    buttonPermissions.hien_thi_thong_tin_canh_cao && {
      key: "warn",
      label: t("scoreboard.doikhang.warning"),
      red: values.warnRed,
      blue: values.warnBlue,
    },
    buttonPermissions.hien_thi_thong_tin_don_chan && {
      key: "kick",
      label: t("scoreboard.doikhang.kick"),
      red: values.kickRed,
      blue: values.kickBlue,
    },
    buttonPermissions.hien_thi_thong_tin_y_te && {
      key: "medical",
      label: t("scoreboard.doikhang.medical"),
      red: values.medicalRed,
      blue: values.medicalBlue,
    },
  ].filter(Boolean);

  if (rows.length === 0) return <div className={cx("flex-1", className)} aria-hidden="true" />;

  return (
    <div className={cx("flex min-h-0 flex-1 flex-col justify-around rounded-lg border border-arena-line bg-arena-panel/90 px-5 py-2", className)}>
      {rows.map((r) => (
        <StatPairRow key={r.key} label={r.label} red={r.red} blue={r.blue} />
      ))}
    </div>
  );
};

/**
 * Băng thông báo thống nhất (vàng) cho nghỉ giữa hiệp / y tế / tạm dừng.
 * mode: 'break' | 'medical' | 'paused' | null
 */
export const DoiKhangStatusBanner = ({
  mode,
  currentRound,
  soHiep = 3,
  breakTimeLeft = 0,
  medicalTimeLeft = 0,
  timeLeft = 0,
  medicalTeam,
  medicalName,
}) => {
  const { t } = useTranslation();
  if (!mode) return null;
  const fmt = (v) => {
    const x = formatTenths(v);
    return `${x.main}${x.decimal}`;
  };

  if (mode === "break") {
    return (
      <StatusBanner
        title={t("scoreboard.doikhang.break_time_banner")}
        subtitle={t("ui.doikhang.next_round", {
          round: getRoundLabel(t, currentRound + 1, soHiep),
          defaultValue: "Tiếp theo: {{round}}",
        })}
        time={fmt(breakTimeLeft)}
      />
    );
  }

  if (mode === "medical") {
    const isRed = medicalTeam === "red";
    return (
      <StatusBanner title={t("scoreboard.doikhang.medical_time")} subtitle={getRoundLabel(t, currentRound, soHiep)} time={fmt(medicalTimeLeft)}>
        <div
          className={cx(
            "flex max-w-[640px] flex-col items-center rounded-lg px-8 py-3 text-white",
            isRed ? "bg-side-red" : "bg-side-blue"
          )}
        >
          <span className="text-xl font-bold opacity-90">
            {isRed ? t("ui.doikhang.side_red", "Giáp đỏ") : t("ui.doikhang.side_blue", "Giáp xanh")}
          </span>
          <span className="max-w-full truncate text-[40px] font-extrabold leading-tight">{medicalName}</span>
        </div>
      </StatusBanner>
    );
  }

  // paused
  return <StatusBanner title={t("scoreboard.doikhang.paused")} subtitle={getRoundLabel(t, currentRound, soHiep)} time={fmt(timeLeft)} />;
};
