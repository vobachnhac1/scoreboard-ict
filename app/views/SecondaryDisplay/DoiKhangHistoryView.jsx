import React from "react";
import { useTranslation } from "react-i18next";
import { FitText } from "../../components/scoreboard";

const cx = (...c) => c.filter(Boolean).join(" ");

/** Bỏ phần thập phân của đồng hồ "01:24.3" → "01:24" */
const clock = (s) => String(s || "").split(".")[0];

/**
 * Figma A7g – Màn hình phụ · Lịch sử trận (⇧F2 trên bảng thư ký).
 * Trái: điểm và lỗi theo từng hiệp (mỗi ô ghi Đỏ – Xanh; hiệp chưa đấu mờ). Phải: diễn biến theo giờ trận, mới nhất ở trên.
 * Không có nút (hiện trên TV). Hoàn tác làm ở bảng thư ký; bảng thư ký hiện gỡ hẳn thao tác đã hoàn tác khỏi lịch sử
 * nên chưa có dòng gạch ngang "Đã hoàn tác" như Figma (cần lưu lại mục đã hoàn tác thay vì xoá).
 */
export default function DoiKhangHistoryView({
  redName,
  blueName,
  redScore = 0,
  blueScore = 0,
  currentRound = 1,
  soHiep = 3,
  actionHistory = [],
  roundHistory = [],
  penaltyValues = {},
  buttonPermissions = {},
}) {
  const { t } = useTranslation();
  const actions = (Array.isArray(actionHistory) ? actionHistory : []).filter(
    (a) => a && a.actionType !== "score-ref" && a.actionType !== "score-miss"
  );
  const rounds = Array.isArray(roundHistory) ? roundHistory : [];

  // Điểm cộng dồn cuối mỗi hiệp (lấy bản lưu cuối cùng của hiệp đó); hiệp đang đấu dùng điểm hiện tại
  const cumAt = (r, side) => {
    if (r <= 0) return 0;
    const saved = [...rounds].reverse().find((x) => Number(x?.round) === r);
    if (saved) return Number(saved?.[side]?.round?.score) || 0;
    if (r === currentRound) return side === "red" ? redScore : blueScore;
    return null;
  };
  const sumOf = (r, type, side) =>
    actions
      .filter((a) => Number(a.round) === r && a.actionType === type && a.team === side)
      .reduce((n, a) => n + (type === "medical" ? 1 : Number(a.value) || 0), 0);

  // Cùng cờ hiển thị lỗi như màn trực tiếp; chưa nhận được cờ thì hiện đủ 4 loại
  const show = (k) => Object.keys(buttonPermissions || {}).length === 0 || !!buttonPermissions[k];
  const fouls = [
    show("hien_thi_thong_tin_nhac_nho") && { key: "remind", label: t("scoreboard.doikhang.button_remind"), total: ["remindRed", "remindBlue"] },
    show("hien_thi_thong_tin_canh_cao") && { key: "warn", label: t("scoreboard.doikhang.warning"), total: ["warnRed", "warnBlue"] },
    show("hien_thi_thong_tin_don_chan") && { key: "kick", label: t("scoreboard.doikhang.kick"), total: ["kickRed", "kickBlue"] },
    show("hien_thi_thong_tin_y_te") && { key: "medical", label: t("scoreboard.doikhang.medical"), total: ["medicalRed", "medicalBlue"] },
  ].filter(Boolean);

  const maxRound = Math.max(soHiep, currentRound, ...rounds.map((x) => Number(x?.round) || 0));
  const roundRows = Array.from({ length: maxRound }, (_, i) => {
    const r = i + 1;
    const cr = cumAt(r, "red");
    const cb = cumAt(r, "blue");
    const started = r <= currentRound && cr !== null && cb !== null;
    const pr = cumAt(r - 1, "red") ?? 0;
    const pb = cumAt(r - 1, "blue") ?? 0;
    return {
      r,
      label:
        r > soHiep
          ? t("ui.secondary.extra_round", { n: r - soHiep, defaultValue: "Hiệp phụ {{n}}" })
          : t("ui.secondary.round_n", { n: r, defaultValue: "Hiệp {{n}}" }),
      started,
      points: started ? [cr - pr, cb - pb] : null,
      fouls: fouls.map((f) => (started ? [sumOf(r, f.key, "red"), sumOf(r, f.key, "blue")] : null)),
    };
  });

  const sideWord = (side) => (side === "red" ? t("ui.secondary.red", "Đỏ") : side === "blue" ? t("ui.secondary.blue", "Xanh") : "");
  const describe = (a) => {
    const v = Number(a.value) || 0;
    switch (a.actionType) {
      case "score":
        return v ? `${v > 0 ? "+" : "−"}${Math.abs(v)} ${t("ui.secondary.points", "điểm")}` : String(a.description || "").replace(/^\[[A-Z]+\]\s*/, "");
      case "remind":
      case "warn":
      case "kick": {
        const f = fouls.find((x) => x.key === a.actionType);
        const label = f ? f.label : a.actionType;
        return v < 0 ? `${t("ui.secondary.remove", "Bỏ")} ${label.toLowerCase()}` : label;
      }
      case "medical":
        return t("scoreboard.doikhang.medical");
      case "winner":
      case "finish":
        return t("ui.secondary.wins", "Thắng");
      default:
        return null;
    }
  };
  const events = actions
    .map((a) => ({ a, text: describe(a) }))
    .filter((x) => x.text)
    .slice(0, 12);

  const pair = (p, big = false) =>
    p ? (
      <span className={cx("font-score font-bold tabular-nums", big ? "text-[52px]" : "text-[40px]")}>
        {p[0]} – {p[1]}
      </span>
    ) : (
      <span className="text-[40px] text-slate-600">—</span>
    );

  return (
    <main className="flex min-h-0 flex-1 gap-6">
      <section aria-label={t("ui.secondary.by_round", "Điểm theo hiệp")} className="flex min-w-0 flex-[1.55] flex-col rounded-lg bg-arena-panel/90 px-8 py-7">
        <div className="flex items-center gap-6">
          <span aria-hidden="true" className="h-12 w-2 shrink-0 bg-side-red" />
          {/* Tên đầy đủ: tự co / 2 dòng thay vì cắt "…" */}
          <FitText className="flex-1 font-bold text-white" text={redName} max={40} min={22} lines={2} />
          <span className="shrink-0 font-score text-[96px] font-bold leading-none text-arena-accent tabular-nums">
            {redScore} – {blueScore}
          </span>
          <FitText className="flex-1 text-right font-bold text-white" text={blueName} max={40} min={22} lines={2} />
          <span aria-hidden="true" className="h-12 w-2 shrink-0 bg-side-blue" />
        </div>

        <table className="mt-6 w-full overflow-hidden rounded-md border border-arena-line text-center text-white">
          <thead className="bg-white/5 text-xl text-slate-400">
            <tr>
              <th className="px-5 py-3 text-left font-medium">{t("ui.secondary.round_col", "Hiệp")}</th>
              <th className="py-3 font-medium">{t("ui.secondary.points_col", "Điểm")}</th>
              {fouls.map((f) => (
                <th key={f.key} className="py-3 font-medium">
                  {f.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {roundRows.map((row) => (
              <tr key={row.r} className={cx("border-t border-arena-line", !row.started && "text-slate-500")}>
                <td className="px-5 py-4 text-left text-[28px] font-semibold">{row.label}</td>
                <td>{pair(row.points, true)}</td>
                {row.fouls.map((p, i) => (
                  <td key={fouls[i].key}>{pair(p)}</td>
                ))}
              </tr>
            ))}
            <tr className="border-t border-arena-line bg-white/5">
              <td className="px-5 py-4 text-left text-[28px] font-bold">{t("ui.secondary.total", "Tổng")}</td>
              <td className="text-arena-accent">{pair([redScore, blueScore], true)}</td>
              {fouls.map((f) => (
                <td key={f.key}>{pair([penaltyValues[f.total[0]] || 0, penaltyValues[f.total[1]] || 0])}</td>
              ))}
            </tr>
          </tbody>
        </table>
        <p className="mt-4 text-lg text-slate-400">
          {t("ui.secondary.history_note", "Mỗi ô ghi Đỏ – Xanh · hiệp mờ là hiệp chưa đấu")}
        </p>
      </section>

      <section aria-label={t("ui.secondary.timeline", "Diễn biến")} className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg bg-arena-panel/90 px-8 py-7">
        <h2 className="text-[32px] font-bold text-white">{t("ui.secondary.timeline", "Diễn biến")}</h2>
        {events.length === 0 ? (
          <p className="mt-6 text-2xl text-slate-400">{t("ui.secondary.no_events", "Chưa có diễn biến")}</p>
        ) : (
          <ol className="mt-3 min-h-0 flex-1 overflow-hidden">
            {events.map(({ a, text }) => (
              <li key={a.id || a.timestamp} className="flex items-center gap-5 border-b border-white/10 py-4 last:border-b-0">
                <span className="w-[150px] shrink-0 font-mono text-xl text-slate-400">
                  H{a.round} · {clock(a.time)}
                </span>
                <span
                  aria-hidden="true"
                  className={cx("h-8 w-1.5 shrink-0", a.team === "red" ? "bg-side-red" : a.team === "blue" ? "bg-side-blue" : "bg-slate-500")}
                />
                <span className="min-w-0 flex-1 truncate text-[28px] font-semibold text-white">
                  {[sideWord(a.team), text].filter(Boolean).join(" · ")}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
