import React from "react";
import { cx } from "../../../components/ui";

/**
 * Figma R3 · Nhánh đấu vẽ từ kết quả các trận đã lưu: cột theo vòng, thẻ trận 2 dòng (vạch đỏ / xanh),
 * người thắng in đậm, người thua mờ, trận còn thiếu kết quả viền đứt. Đường nối từ trận con sang dòng của trận cha.
 * data: kết quả buildBracket() (server/shared/bracket-result.js) + roundNames.
 */
export const CARD_W = 250;
export const ROW_H = 38;
export const LABEL_H = 20;
const CARD_H = LABEL_H + ROW_H * 2;
const UNIT = 52; // chiều cao một "suất" VĐV ở vòng đầu
export const COL_GAP = 68;
export const HEAD_H = 32;

export function layoutBracket(data) {
  const byNo = new Map(data.matches.map((m) => [m.no, m]));
  const pos = new Map();
  let leaf = 0;
  const place = (no, depth = 0) => {
    const m = byNo.get(no);
    if (!m || depth > 30) return leaf++ * UNIT;
    const ys = ["red", "blue"].map((k) => (m[k].ref != null && byNo.has(m[k].ref) && byNo.get(m[k].ref).round ? place(m[k].ref, depth + 1) : leaf++ * UNIT));
    const y = (ys[0] + ys[1]) / 2;
    pos.set(no, y);
    return y;
  };
  if (data.finalNo != null) place(data.finalNo);
  // Trận không nối tới chung kết: xếp thêm phía dưới cột đầu
  data.matches.filter((m) => !pos.has(m.no)).forEach((m) => pos.set(m.no, leaf++ * UNIT + UNIT / 2));
  const colOf = (m) => (m.round ? m.round - 1 : 0);
  const cols = Math.max(1, data.rounds);
  const height = HEAD_H + Math.max(leaf * UNIT, CARD_H) + 8;
  const width = cols * CARD_W + (cols - 1) * COL_GAP + 2;
  const box = (m) => {
    const cy = HEAD_H + (pos.get(m.no) ?? 0) + UNIT / 2;
    return { x: colOf(m) * (CARD_W + COL_GAP), y: cy - LABEL_H - ROW_H };
  };
  return { byNo, box, width, height, cols };
}

export default function ResultBracket({ t, data, onOpen, heads = true }) {
  if (!data.matches.length) return null;
  const { byNo, box, width, height, cols } = layoutBracket(data);

  const lines = [];
  data.matches.forEach((m) => {
    if (!m.round) return;
    const b = box(m);
    ["red", "blue"].forEach((k, i) => {
      const c = m[k].ref != null ? byNo.get(m[k].ref) : null;
      if (!c || !c.round) return;
      const cb = box(c);
      const sx = cb.x + CARD_W;
      const sy = cb.y + LABEL_H + ROW_H;
      const ty = b.y + LABEL_H + ROW_H * i + ROW_H / 2;
      const mx = sx + COL_GAP / 2;
      lines.push(`M${sx} ${sy} H${mx} V${ty} H${b.x}`);
    });
  });

  const Side = ({ m, k }) => {
    const s = m[k];
    const win = m.winner === k;
    const lose = m.winner && !win;
    return (
      <div className={cx("flex items-center gap-2 pr-3", k === "blue" && "border-t border-ws-line")} style={{ height: ROW_H }}>
        <span aria-hidden="true" className={cx("ml-2.5 h-5 w-[3px] shrink-0 rounded", k === "red" ? "bg-red-600" : "bg-blue-600")} />
        <span className={cx("min-w-0 flex-1 truncate text-[13px]", win ? "font-semibold text-ws-text" : lose ? "text-ws-muted" : "text-ws-text", !s.name && "italic text-ws-muted")} title={s.unit || undefined}>
          {s.name || (s.ref != null ? t("ui.results.winner_of", { n: s.ref, defaultValue: "Thắng trận {{n}}" }) : "—")}
        </span>
        <span className={cx(" text-[13px] tabular-nums", win ? "font-semibold text-ws-text" : "text-ws-muted")}>{s.score ?? ""}</span>
      </div>
    );
  };

  return (
    <div className="relative" style={{ width, height }} data-testid="result-bracket">
      {heads && Array.from({ length: cols }, (_, r) => (
        <div key={r} className="absolute text-[13px] font-medium text-ws-muted" style={{ left: r * (CARD_W + COL_GAP), top: 0 }}>
          {data.roundNames?.[r] || ""}
        </div>
      ))}
      <svg className="pointer-events-none absolute inset-0" width={width} height={height} aria-hidden="true">
        {lines.map((d, i) => (
          <path key={i} d={d} fill="none" className="stroke-ws-line" strokeWidth="1.5" />
        ))}
      </svg>
      {data.matches.map((m) => {
        const b = box(m);
        const label = t("ui.results.match_no", { n: m.no, defaultValue: "Trận {{n}}" });
        const winnerName = m.winner ? m[m.winner].name : null;
        return (
          <div key={m.no} className="absolute" style={{ left: b.x, top: b.y, width: CARD_W }} data-testid="result-bracket-match">
            <div className="tabular-nums text-[11px] text-ws-muted" style={{ height: LABEL_H }}>
              {label}
              {m.status === "IN" && <span className="ml-2 font-sans text-status-info">· {t("ui.results.st_running", "Đang thi")}</span>}
            </div>
            <button
              type="button"
              onClick={() => onOpen && onOpen(m)}
              aria-label={`${label}: ${m.red.name || "—"} – ${m.blue.name || "—"}${winnerName ? `, ${t("ui.results.winner", "thắng")} ${winnerName}` : `, ${t("ui.results.no_result", "chưa có kết quả")}`}`}
              className={cx(
                "block w-full overflow-hidden rounded-lg bg-ws-surface text-left transition-colors hover:border-ws-primary",
                m.done ? "border border-ws-line" : "border border-dashed border-ws-control"
              )}
            >
              <Side m={m} k="red" />
              <Side m={m} k="blue" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
