import React from "react";
import { cx } from "../../../components/ui";
import { shortUnit, unitKey } from "./drawUtils";

/**
 * Sơ đồ nhánh (Figma D3 · D6): cột theo vòng, thẻ trận 2 dòng (vạch đỏ / xanh), ô miễn đấu vòng 1 viền đứt,
 * đường nối giữa các vòng, cột "Vô địch" và chú giải.
 * tree: kết quả bracketTree() (server/shared/draw.js); lots: { [chỉ số VĐV]: số thăm }.
 */
const CARD_W = 222;
const ROW_H = 32;
const SLOT_H = 86;
const COL_GAP = 42;
const HEAD_H = 40;

const colX = (r) => r * (CARD_W + COL_GAP);
// Chuẩn ERP: màn Bốc thăm vẽ hàng tên vòng riêng (dính đầu khung cuộn) → cần vị trí cột và chiều cao hàng đầu
export const bracketColX = colX;
export const BRACKET_HEAD_H = HEAD_H;
const centerY = (r, j) => HEAD_H + (j + 0.5) * SLOT_H * 2 ** r;

/** Kích thước thật của sơ đồ (để thu nhỏ vừa khung / trang in mà không cần đo DOM) */
export const bracketGeometry = (tree, legendCount = 0) => {
  const R = tree.rounds.length;
  if (!R) return { width: 0, height: 0, champY: 0, legendTop: 0 };
  const S = tree.rounds[0].slots.length * 2;
  const treeH = HEAD_H + (S / 2) * SLOT_H;
  const champY = centerY(R - 1, 0);
  const legendTop = champY + 60;
  // chú giải: dòng tiêu đề + mỗi mục tối đa 2 dòng
  const height = Math.max(treeH, legendCount ? legendTop + 22 + legendCount * 40 : 0) + 8;
  return { width: colX(R) + CARD_W + 2, height, champY, legendTop };
};

export default function BracketTree({ t, tree, lots = {}, legend = [], className = "", hideHeads = false }) {
  const R = tree.rounds.length;
  if (!R) return null;
  const { width, height, champY, legendTop } = bracketGeometry(tree, legend.length);

  const lines = [];
  for (let r = 1; r < R; r++) {
    tree.rounds[r].slots.forEach((s, j) => {
      if (s.kind !== "match") return;
      const cy = centerY(r, j);
      [
        [2 * j, cy - ROW_H / 2],
        [2 * j + 1, cy + ROW_H / 2],
      ].forEach(([cj, ty]) => {
        const child = tree.rounds[r - 1].slots[cj];
        if (!child || child.kind === "empty") return;
        const sx = colX(r - 1) + CARD_W;
        const sy = centerY(r - 1, cj);
        const mx = sx + COL_GAP / 2;
        lines.push(`M${sx} ${sy} H${mx} V${ty} H${colX(r)}`);
      });
    });
  }
  lines.push(`M${colX(R - 1) + CARD_W} ${champY} H${colX(R)}`);

  const Side = ({ side, color, dashed }) => {
    const a = side?.athlete;
    const hg = a ? a.hg ?? a.seed : null;
    const tag = a ? (hg ? `HG${hg}` : lots[a._idx] ?? "") : "";
    return (
      <div className={cx("flex h-8 items-center gap-2 pr-2 text-[13px]", !dashed && "bg-ws-subtle/60")}>
        <span aria-hidden="true" className={cx("ml-2 h-5 w-[3px] shrink-0 rounded-full", color === "red" ? "bg-red-600" : "bg-blue-600")} />
        {a ? (
          <>
            <span className="min-w-0 flex-1 truncate font-medium text-ws-text" title={a.name}>{a.name}</span>
            <span className="max-w-[80px] shrink-0 truncate text-[11px] text-ws-muted" title={a.unit || undefined}>{shortUnit(a.unit)}</span>
            {hg ? (
              <span className="shrink-0 rounded bg-slate-900 px-1.5 py-px font-mono text-[10px] font-semibold text-white">{tag}</span>
            ) : (
              <span className="w-4 shrink-0 text-right tabular-nums text-[11px] text-ws-muted">{tag}</span>
            )}
          </>
        ) : (
          <span className="truncate text-ws-muted">{t("ui.draw.winner_of", { n: side?.win, defaultValue: "Thắng trận {{n}}" })}</span>
        )}
      </div>
    );
  };

  return (
    <div className={cx("relative", className)} style={{ width, height }} data-testid="draw-bracket">
      <svg className="pointer-events-none absolute inset-0 text-ws-control" width={width} height={height} aria-hidden="true">
        {lines.map((d, i) => (
          <path key={i} d={d} fill="none" stroke="currentColor" strokeWidth="1" />
        ))}
      </svg>
      {tree.rounds.map((round, r) => (
        <div key={round.index}>
          {!hideHeads && (
            <div className="absolute text-xs font-medium text-ws-text" style={{ left: colX(r), top: 8 }}>
              {round.name}
            </div>
          )}
          {round.slots.map((s, j) => {
            const cy = centerY(r, j);
            if (s.kind === "match")
              return (
                <div key={j} className="absolute" style={{ left: colX(r), top: cy - ROW_H - 16, width: CARD_W }}>
                  <div className="h-4 tabular-nums text-[10px] leading-4 text-ws-muted">{t("ui.draw.match_n", { n: s.no, defaultValue: "Trận {{n}}" })}</div>
                  <div className="overflow-hidden rounded-md border border-ws-line bg-ws-surface">
                    <Side side={s.red} color="red" />
                    <div className="border-t border-ws-line" />
                    <Side side={s.blue} color="blue" />
                  </div>
                </div>
              );
            if (s.kind === "bye")
              return (
                <div key={j} className="absolute" style={{ left: colX(r), top: cy - ROW_H / 2 - 16, width: CARD_W }}>
                  <div className="h-4 text-[10px] leading-4 text-ws-muted">{t("ui.draw.bye_round", { r: round.index, defaultValue: "Miễn đấu vòng {{r}}" })}</div>
                  <div className="overflow-hidden rounded-md border border-dashed border-ws-control/60 bg-ws-surface">
                    <Side side={s.side} color="red" dashed />
                  </div>
                </div>
              );
            return null;
          })}
        </div>
      ))}
      {!hideHeads && (
        <div className="absolute text-xs font-medium text-ws-text" style={{ left: colX(R), top: 8 }}>
          {t("ui.draw.champion", "Vô địch")}
        </div>
      )}
      <div
        className="absolute flex items-center rounded-md border border-dashed border-amber-500 px-3 text-[13px] text-ws-muted"
        style={{ left: colX(R), top: champY - ROW_H / 2, width: CARD_W, height: ROW_H }}
      >
        {tree.champion?.athlete ? tree.champion.athlete.name : t("ui.draw.winner_of", { n: tree.matches, defaultValue: "Thắng trận {{n}}" })}
      </div>
      {legend.length > 0 && (
        <div className="absolute text-xs leading-[22px] text-ws-text" style={{ left: colX(R), top: legendTop, width: CARD_W }}>
          <div className="text-ws-muted">{t("ui.draw.legend", "Chú giải")}</div>
          {legend.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Chú giải dưới cột "Vô địch" (Figma D3 / D6) */
export const bracketLegend = (t, c, tree) => {
  const out = [];
  const k = c.draw?.seeds?.length || 0;
  const m = c.entries.length - k;
  if (k) out.push(t("ui.draw.lg_seed", { list: Array.from({ length: Math.min(k, 2) }, (_, i) => `HG${i + 1}`).join(", ") + (k > 2 ? "…" : ""), defaultValue: "{{list}}: hạt giống" }));
  if (m > 0) out.push(t("ui.draw.lg_lot", { n: m, defaultValue: "Số 1–{{n}}: số thăm" }));
  if (tree.rounds[0]?.slots.some((s) => s.kind === "bye")) out.push(t("ui.draw.lg_bye", "Ô viền đứt: miễn đấu vòng 1, vào thẳng vòng 2"));
  out.push(t("ui.draw.lg_color", "Vạch đỏ / xanh: giáp đỏ / giáp xanh"));
  if (c.draw?.separateUnits && c.draw?.method === "random") {
    if (c.draw.conflicts) out.push(t("ui.draw.lg_conflict", { n: c.draw.conflicts, defaultValue: "Còn {{n}} cặp cùng đơn vị ở vòng đầu (không tách được)" }));
    else {
      const groups = new Map();
      c.entries.forEach((e) => {
        const key = unitKey(e.unit);
        if (!key) return;
        const g = groups.get(key) || { unit: e.unit, n: 0 };
        g.n += 1;
        groups.set(key, g);
      });
      const big = [...groups.values()].filter((g) => g.n > 1).sort((a, b) => b.n - a.n);
      if (big.length)
        out.push(
          big.length === 1
            ? t("ui.draw.lg_sep_one", { n: big[0].n, unit: big[0].unit, defaultValue: "{{n}} VĐV cùng {{unit}} không gặp nhau ở vòng đầu" })
            : t("ui.draw.lg_sep_many", "VĐV cùng đơn vị không gặp nhau ở vòng đầu")
        );
    }
  }
  return out;
};
