import React from "react";
import { useTranslation } from "react-i18next";
import {
  ScoreboardFrame,
  ScoreboardHeader,
  courtShort,
  formatDivisionPart,
  joinStrap,
  FitText,
  getScoreboardBackground,
} from "../../components/scoreboard";
import { formatTenths } from "../BangDiemDoiKhang/components/DoiKhangBoard";
import { formatMatchName } from "../../utils/nameFormatter";
import { getFlagImage, getDefaultFlag } from "../../utils/flagManager";
import DoiKhangHistoryView from "./DoiKhangHistoryView";
import DoiKhangBracketView from "./DoiKhangBracketView";

const cx = (...c) => c.filter(Boolean).join(" ");

/**
 * Figma A7 (A7a–A7i): màu đèn giám định theo số điểm – vàng 1 điểm, xanh lá 2 điểm, cam 3 điểm (không ghi số).
 * Hệ 2 bỏ đèn cam, hệ 1 chỉ còn đèn vàng.
 */
const LIGHT_ON = ["bg-amber-400", "bg-green-500", "bg-orange-500"];
// Figma A7h/A7i: đèn to hơn khi ít cột (hệ 1: 72 px, hệ 2: 60 px, hệ 3: 52 px)
const LIGHT_SIZE = { 1: "h-[72px] w-[72px]", 2: "h-[60px] w-[60px]", 3: "h-[52px] w-[52px]" };

/**
 * Figma A7: đèn giám định đặt cạnh bảng của từng bên (khán giả biết đèn sáng cho bên nào).
 * Mỗi hàng = 1 giám định (GĐ1–GĐ5), mỗi cột = 1 mức điểm. Đèn 1 điểm (hay sáng nhất) nằm gần giữa màn,
 * đèn 3 điểm ra phía ngoài → bên Đỏ xếp [3][2][1] GĐn, bên Xanh GĐn [1][2][3].
 * Nhãn GĐn sáng nền vàng khi giám định đó vừa bấm (giữ class bg-amber-200 – e2e đọc ô GĐ đang nháy).
 */
const JudgeLights = ({ side, judges = 3, levels = 2, flashing = {} }) => {
  const isRed = side === "red";
  const lv = Math.min(3, Math.max(1, Number(levels) || 2));
  const order = Array.from({ length: lv }, (_, i) => i); // 0 = 1 điểm
  if (isRed) order.reverse();
  return (
    <div className="flex shrink-0 flex-col justify-center gap-2" aria-label={`Đèn giám định ${isRed ? "Đỏ" : "Xanh"}`}>
      {Array.from({ length: judges }, (_, refIndex) => {
        const litLevel = flashing[refIndex];
        const lit = litLevel !== undefined && litLevel !== null && litLevel >= 0;
        const label = (
          <span
            className={cx(
              "w-[60px] shrink-0 rounded-md py-0.5 text-center text-xl font-bold",
              lit ? "bg-amber-200 text-amber-950" : "text-slate-400"
            )}
          >
            GĐ{refIndex + 1}
          </span>
        );
        return (
          <div key={refIndex} className="flex items-center gap-3 py-2">
            {!isRed && label}
            {order.map((level) => (
              <span
                key={level}
                aria-hidden="true"
                className={cx(
                  "shrink-0 rounded-full",
                  LIGHT_SIZE[lv],
                  litLevel === level ? LIGHT_ON[level] : "bg-[#1c2740] ring-1 ring-white/10"
                )}
              />
            ))}
            {isRed && label}
          </div>
        );
      })}
    </div>
  );
};

/** Figma A7: 4 ô lỗi (Nhắc nhở, Cảnh cáo, Đòn chân, Y tế) nằm trong bảng của từng bên */
const usePenaltyRows = (buttonPermissions, values) => {
  const { t } = useTranslation();
  return [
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
};

/**
 * Bảng 1 giáp trên màn hình phụ: cờ (thay logo đơn vị) + tên + đơn vị, điểm rất lớn, 4 ô lỗi phía dưới.
 * Figma A7f: bên thắng viền vàng + nhãn "Thắng", điểm bên thua mờ. Figma A7d: bên đang y tế viền vàng.
 */
const DisplayPanel = ({ side, name, unit, country, score, penalties, isWinner, isLoser, highlight }) => {
  const { t } = useTranslation();
  const isRed = side === "red";
  return (
    <div
      className={cx(
        "relative flex min-h-0 min-w-0 flex-1 flex-col rounded-md px-6 pb-6 pt-7 text-white",
        isRed ? "bg-side-red" : "bg-side-blue",
        isWinner ? "ring-[6px] ring-arena-accent" : highlight && "ring-4 ring-arena-accent"
      )}
    >
      <div className="flex shrink-0 items-center gap-5">
        <img
          src={getFlagImage(country)}
          alt={country || "Vietnam"}
          className="h-[72px] w-[96px] shrink-0 rounded bg-slate-100 object-cover"
          onError={(e) => {
            e.currentTarget.src = getDefaultFlag();
          }}
        />
        <div className="min-w-0 flex-1">
          {/* e2e đọc tên qua phần tử .uppercase đầu tiên trong section – giữ chữ in hoa */}
          <FitText className="font-extrabold uppercase" text={name} max={52} min={30} lines={2} lineHeight={1.08} />
          <FitText className={cx("font-medium", isRed ? "text-rose-200" : "text-blue-200")} text={unit || "\u00a0"} max={28} min={18} lines={1} lineHeight={1.25} />
        </div>
      </div>
      <div
        className={cx(
          "flex min-h-0 flex-1 items-center justify-center font-score text-[400px] font-bold leading-none tabular-nums transition-opacity",
          isLoser && "opacity-50"
        )}
      >
        {score}
      </div>
      {penalties.length > 0 && (
        <div className="grid shrink-0 gap-3" style={{ gridTemplateColumns: `repeat(${penalties.length}, minmax(0, 1fr))` }}>
          {penalties.map((p) => (
            <div key={p.key} className={cx("flex flex-col items-center rounded py-3", isRed ? "bg-side-red-deep" : "bg-side-blue-deep")}>
              <span className="font-score text-[64px] font-bold leading-none tabular-nums">{isRed ? p.red : p.blue}</span>
              <span className={cx("mt-1 max-w-full truncate px-1 text-lg font-semibold", isRed ? "text-rose-100" : "text-blue-100")}>{p.label}</span>
            </div>
          ))}
        </div>
      )}
      {isWinner && (
        <span className="absolute -top-6 left-8 rounded-full bg-arena-accent px-6 py-1 text-[28px] font-extrabold text-amber-950">
          ✓ {t("scoreboard.doikhang.button_winner")}
        </span>
      )}
    </div>
  );
};

/**
 * Figma A7c/A7d/A7e: băng thông báo ngang màn, nền tối, viền vàng trên/dưới, tiêu đề vàng,
 * dòng phụ và đồng hồ đếm ngược trắng. Y tế ghi rõ bên nào (vạch màu + tên).
 */
const DisplayBanner = ({ title, subtitle, time, sideBar }) => (
  <div className="pointer-events-none absolute inset-0 z-40 flex items-center">
    <div role="status" className="flex w-full flex-col items-center gap-2 border-y-4 border-arena-accent bg-[#0d1528]/95 px-10 py-8 shadow-2xl">
      <span className="text-[64px] font-extrabold leading-tight text-arena-accent">{title}</span>
      {subtitle && (
        <span className="flex items-center gap-3 text-[30px] font-semibold text-slate-200">
          {sideBar && <span aria-hidden="true" className={cx("h-9 w-2", sideBar === "red" ? "bg-side-red" : "bg-side-blue")} />}
          {subtitle}
        </span>
      )}
      {time != null && <span className="font-score text-[160px] font-bold leading-none text-white tabular-nums">{time}</span>}
    </div>
  </div>
);

/**
 * DoiKhangDisplay – màn hình phụ (TV cho khán giả) Đối kháng, 1920×1080, không có nút bấm.
 * view (⇧F2 trên bảng thư ký xoay vòng): 'live' (A7a–A7f, A7h, A7i) → 'history' (A7g) → 'bracket' (A7j/A7k).
 */
export default function DoiKhangDisplay({
  matchInfo,
  redScore,
  blueScore,
  timeLeft,
  currentRound,
  isRunning,
  isBreakTime,
  breakTimeLeft,
  isMedicalTime,
  medicalTimeLeft = 0,
  medicalTeam = null,
  ready = true,
  pauseMatch = false,
  lsLogo = [],
  flashingRefs = { red: {}, blue: {} },
  remindRed = 0,
  remindBlue = 0,
  warnRed = 0,
  warnBlue = 0,
  kickRed = 0,
  kickBlue = 0,
  medicalRed = 0,
  medicalBlue = 0,
  buttonPermissions = {},
  configSystem,
  announcedWinner = null,
  view = "live",
  actionHistory = [],
  roundHistory = [],
}) {
  const { t } = useTranslation();
  const info = matchInfo || {};
  const currentConfig = configSystem || info.config_system || {};
  const soHiep = info.so_hiep || 3;
  const round = currentRound || 1;
  const penaltyValues = { remindRed, remindBlue, warnRed, warnBlue, kickRed, kickBlue, medicalRed, medicalBlue };
  const penalties = usePenaltyRows(buttonPermissions || {}, penaltyValues);

  const redName = formatMatchName(info.red?.name, t) || t("doikhang_display.red_athlete");
  const blueName = formatMatchName(info.blue?.name, t) || t("doikhang_display.blue_athlete");
  const sideWord = (side) => (side === "red" ? t("ui.secondary.red", "Đỏ") : t("ui.secondary.blue", "Xanh"));
  const heDiem = info.he_diem || 2;

  // Figma A7 + 11:2: đầu trang ghi "Sân · môn · hạng cân · vòng"; số trận để riêng góc phải.
  // round_info / court_label do bảng thư ký gửi kèm (app/utils/matchRound.js); thiếu thì giữ dòng cũ.
  const roundInfo = info.round_info || null;
  const subtitle = roundInfo
    ? joinStrap(
        info.court_label,
        info.ten_mon_thi,
        roundInfo.division || info.match_weight,
        roundInfo.medal ? null : roundInfo.name,
        heDiem === 1 ? t("ui.secondary.system_1", "Hệ 1 điểm") : null,
      )
    : joinStrap(
        info.court_label,
        info.ten_mon_thi,
        info.match_type,
        info.match_weight,
        heDiem === 1 ? t("ui.secondary.system_1", "Hệ 1 điểm") : null,
      );
  // Header đầy đủ (đã chọn: "Tên giải giữa + dải thông tin"): logo | tên giải + [Môn|Hình thức|Hạng cân|Vòng] | SÂN · TRẬN
  const headerInfo = [
    { key: "mon", value: info.ten_mon_thi },
    { key: "hinhthuc", value: t("ui.secondary.format_dk", "Đối kháng") },
    { key: "hang", value: formatDivisionPart(roundInfo?.division || info.match_weight) },
    { key: "vong", value: roundInfo?.medal || roundInfo?.name, accent: !!roundInfo?.medal },
    heDiem === 1 ? { key: "he", value: t("ui.secondary.system_1", "Hệ 1 điểm") } : null,
  ];
  const header = (
    <ScoreboardHeader
      size="lg"
      logos={lsLogo}
      title={info.ten_giai_dau}
      subtitle={subtitle}
      info={headerInfo}
      stats={[
        { label: t("ui.secondary.court", "Sân"), value: courtShort(info.court_label) },
        { label: t("ui.secondary.match", "Trận"), value: info.match_no },
      ]}
      titleColor={currentConfig.header_title_color_doikhang || "#FBBF24"}
      subtitleColor={currentConfig.header_desc_color_doikhang || undefined}
    />
  );
  const frameStyle = getScoreboardBackground(currentConfig, "doikhang");

  // Figma A7g: Lịch sử trận (⇧F2)
  if (view === "history") {
    return (
      <div className="fixed inset-0 z-0">
        <ScoreboardFrame className="gap-6 px-10 pb-10 pt-6" style={frameStyle}>
          {header}
          <DoiKhangHistoryView
            redName={redName}
            blueName={blueName}
            redScore={redScore}
            blueScore={blueScore}
            currentRound={round}
            soHiep={soHiep}
            actionHistory={actionHistory}
            roundHistory={roundHistory}
            penaltyValues={penaltyValues}
            buttonPermissions={buttonPermissions || {}}
          />
        </ScoreboardFrame>
      </div>
    );
  }

  // Figma A7j/A7k: Sơ đồ nhánh (⇧F2 lần 2)
  if (view === "bracket") {
    return (
      <div className="fixed inset-0 z-0">
        <ScoreboardFrame className="gap-5 px-10 pb-8 pt-6" style={frameStyle}>
          <DoiKhangBracketView matchInfo={info} lsLogo={lsLogo} currentRound={round} announcedWinner={announcedWinner} config={currentConfig} />
        </ScoreboardFrame>
      </div>
    );
  }

  // ---------------- Trực tiếp ----------------
  const winnerTeam = announcedWinner?.team === "red" || announcedWinner?.team === "blue" ? announcedWinner.team : null;
  // Giữ điều kiện hiển thị băng cũ (y tế ưu tiên); không hiện băng khi đã công bố thắng
  const bannerMode = winnerTeam
    ? null
    : isMedicalTime
      ? "medical"
      : isBreakTime
        ? "break"
        : !pauseMatch && !isRunning && !ready
          ? "paused"
          : null;

  const fullTime = (round > soHiep ? info.thoi_gian_hiep_phu || 60 : info.thoi_gian_thi_dau || 90) * 10;
  const phase = winnerTeam
    ? "ended"
    : bannerMode || (isRunning ? "running" : round === 1 && !redScore && !blueScore && timeLeft >= fullTime ? "waiting" : "idle");

  const roundText =
    round > soHiep
      ? t("ui.secondary.extra_round", { n: round - soHiep, defaultValue: "Hiệp phụ {{n}}" })
      : t("ui.secondary.round_of", { r: round, n: soHiep, defaultValue: "Hiệp {{r}}/{{n}}" });

  const reasonLabel = announcedWinner?.reason ? t(`scoreboard.doikhang.${announcedWinner.reason}`, announcedWinner.reason) : null;
  const STATUS = {
    waiting: { pill: "bg-slate-800 text-slate-200", dot: "bg-slate-400", text: t("ui.secondary.waiting", "Chờ bắt đầu") },
    running: { pill: "bg-emerald-950 text-emerald-200", dot: "bg-green-500", text: t("ui.secondary.running", "Đang thi đấu") },
    paused: { pill: "bg-amber-950 text-amber-200", dot: "bg-amber-400", text: t("ui.secondary.paused", "Tạm ngừng") },
    medical: { pill: "bg-amber-950 text-amber-200", dot: "bg-amber-400", text: t("ui.secondary.medical", "Thời gian y tế") },
    break: { pill: "bg-amber-950 text-amber-200", dot: "bg-amber-400", text: t("ui.secondary.break", "Nghỉ giải lao") },
    idle: { pill: "bg-slate-800 text-slate-200", dot: "bg-slate-400", text: t("ui.secondary.idle", "Chờ tiếp tục") },
    ended: {
      pill: "bg-amber-950 text-amber-200",
      dot: "bg-arena-accent",
      text: t("ui.secondary.winner_side", { side: winnerTeam ? sideWord(winnerTeam) : "", defaultValue: "{{side}} thắng" }),
    },
  };
  const status = STATUS[phase];
  // Bỏ dòng "Mỗi hiệp 0:10 · nghỉ 0:05" khi chờ (yêu cầu bớt chữ); chỉ giữ lý do + tỉ số khi kết thúc
  const statusNote = phase === "ended" ? [reasonLabel, `${redScore} – ${blueScore}`].filter(Boolean).join(" · ") : null;

  const shownTime = formatTenths(isBreakTime ? breakTimeLeft : timeLeft);
  // Figma A7c/A7e/A7f: đèn giám định tắt khi tạm ngừng, nghỉ, y tế, đã công bố thắng
  const lightsOff = !!bannerMode || !!winnerTeam;
  const lightsFor = (side) => (lightsOff ? {} : (flashingRefs && flashingRefs[side]) || {});
  const judges = Number(info.so_giam_dinh) || 3;
  const lv = Math.min(3, Math.max(1, Number(heDiem) || 2));

  const fmtBanner = (v) => {
    const x = formatTenths(v);
    return x.main;
  };

  return (
    <div className="fixed inset-0 z-0">
      <ScoreboardFrame className="gap-6 px-10 pb-10 pt-6" style={frameStyle}>
        {header}

        <main className={cx("flex min-h-0 flex-1 gap-6 pt-2 transition-opacity", bannerMode && "opacity-[0.35]")}>
          <section aria-label={t("ui.doikhang.side_red", "Giáp đỏ")} className="flex min-w-0 flex-1 gap-6">
            <DisplayPanel
              side="red"
              name={redName}
              unit={info.red?.unit || ""}
              country={info.red?.country}
              score={redScore}
              penalties={penalties}
              isWinner={winnerTeam === "red"}
              isLoser={winnerTeam === "blue"}
              highlight={isMedicalTime && medicalTeam === "red"}
            />
            <JudgeLights side="red" judges={judges} levels={lv} flashing={lightsFor("red")} />
          </section>

          <section
            aria-label={t("ui.doikhang.time_and_fouls", "Thời gian và lỗi")}
            className="flex w-[380px] shrink-0 flex-col items-center justify-start text-center"
          >
            {/* "HIỆP N" · đồng hồ · trạng thái ở đầu cột giữa, không nền card (theo yêu cầu), đỉnh thẳng hàng với 2 bảng điểm. Trạng thái là nhãn tròn. */}
            <div className="flex w-full flex-col items-center gap-2 pt-2">
              <span className="text-[40px] font-extrabold uppercase leading-tight tracking-wide text-slate-100">
                {round > soHiep
                  ? t("ui.secondary.extra_round", { n: round - soHiep, defaultValue: "Hiệp phụ {{n}}" })
                  : t("ui.secondary.round_n", { n: round, defaultValue: "Hiệp {{n}}" })}
              </span>
              <div className={cx("flex items-baseline font-score font-bold leading-none tabular-nums", phase === "ended" ? "text-slate-400" : "text-arena-accent")}>
                <span className="text-[140px]">{shownTime.main}</span>
                <span className="text-[56px] text-amber-300">{shownTime.decimal}</span>
              </div>
              <span className={cx("flex items-center gap-2.5 rounded-full px-5 py-1.5 text-[26px] font-bold", status.pill)}>
                <span aria-hidden="true" className={cx("h-3.5 w-3.5 rounded-full", status.dot)} />
                {status.text}
              </span>
              {statusNote && <span className="text-2xl font-semibold text-slate-300">{statusNote}</span>}
            </div>
            {/* Bỏ chú thích "Đèn giám định ● 1đ ● 2đ ● 3đ" – màn TV giữ gọn (yêu cầu bớt thông tin thừa, Figma A7) */}
            {/* Bảng lỗi dạng đọc được cho trình đọc màn hình (và e2e dkPenalties đọc cặp ĐỎ|nhãn|XANH ở cột giữa);
                trên TV lỗi hiện trong bảng từng bên (Figma A7). Phải là phần tử con cuối của cột giữa. */}
            <div className="sr-only">
              {penalties.map((p) => (
                <div key={p.key}>
                  <span>{p.red}</span>
                  <span>{p.label}</span>
                  <span>{p.blue}</span>
                </div>
              ))}
            </div>
          </section>

          <section aria-label={t("ui.doikhang.side_blue", "Giáp xanh")} className="flex min-w-0 flex-1 gap-6">
            <JudgeLights side="blue" judges={judges} levels={lv} flashing={lightsFor("blue")} />
            <DisplayPanel
              side="blue"
              name={blueName}
              unit={info.blue?.unit || ""}
              country={info.blue?.country}
              score={blueScore}
              penalties={penalties}
              isWinner={winnerTeam === "blue"}
              isLoser={winnerTeam === "red"}
              highlight={isMedicalTime && medicalTeam === "blue"}
            />
          </section>
        </main>

        {bannerMode === "medical" && (
          <DisplayBanner
            title={t("scoreboard.doikhang.medical_time")}
            subtitle={`${sideWord(medicalTeam)} · ${medicalTeam === "red" ? redName : blueName}`}
            sideBar={medicalTeam === "red" ? "red" : "blue"}
            time={fmtBanner(medicalTimeLeft)}
          />
        )}
        {bannerMode === "break" && (
          <DisplayBanner
            title={t("scoreboard.doikhang.break_time_banner")}
            subtitle={t("ui.secondary.next_round", {
              round:
                round + 1 > soHiep
                  ? t("ui.secondary.extra_round", { n: round + 1 - soHiep, defaultValue: "Hiệp phụ {{n}}" })
                  : t("ui.secondary.round_n", { n: round + 1, defaultValue: "Hiệp {{n}}" }),
              defaultValue: "Tiếp theo: {{round}}",
            })}
            time={fmtBanner(breakTimeLeft)}
          />
        )}
        {bannerMode === "paused" && (
          <DisplayBanner
            title={t("scoreboard.doikhang.paused")}
            subtitle={t("ui.secondary.paused_left", { round: round > soHiep ? roundText : t("ui.secondary.round_n", { n: round, defaultValue: "Hiệp {{n}}" }), defaultValue: "{{round}} · còn lại" })}
            time={fmtBanner(timeLeft)}
          />
        )}
      </ScoreboardFrame>
    </div>
  );
}
