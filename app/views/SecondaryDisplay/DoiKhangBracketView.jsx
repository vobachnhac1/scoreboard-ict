import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScoreboardHeader } from "../../components/scoreboard";
import { layoutBracket, CARD_W, ROW_H, LABEL_H, COL_GAP, HEAD_H } from "../Management/Results/ResultBracket";

const cx = (...c) => c.filter(Boolean).join(" ");
const API = "http://localhost:6789/api";
const MEDAL_DOT = { gold: "bg-amber-400", silver: "bg-slate-300", bronze: "bg-orange-700" };

/**
 * Figma A7j / A7k – Màn hình phụ · Sơ đồ nhánh (⇧F2 lần 2 trên bảng thư ký).
 * Dữ liệu: GET /api/results/ranking/:dkId (buildBracket – cùng nguồn với R3 trong Quản lý giải),
 * bố cục: layoutBracket() của ResultBracket, phóng to cho vừa TV.
 * Trận đã xong: người thắng đậm kèm tỉ số, người thua mờ. Trận đang đấu viền vàng có nhãn và hiệp; trận tiếp theo viền đứt.
 * A7k: khi chung kết xong, ô Vô địch tô vàng và danh sách huy chương bên dưới.
 * Chưa có: chữ "miễn đấu" (dữ liệu nhánh chưa đánh dấu VĐV miễn đấu) và dải nhà tài trợ.
 */
export default function DoiKhangBracketView({ matchInfo = {}, lsLogo = [], currentRound = 1, announcedWinner, config = {} }) {
  const { t } = useTranslation();
  const dkId = matchInfo.competition_dk_id;
  const currentNo = Number(matchInfo.match_no) || null;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  // Tải lại khi đổi trận / công bố thắng, và mỗi 15 giây khi đang hiện
  useEffect(() => {
    if (!dkId) return undefined;
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch(`${API}/results/ranking/${dkId}`);
        const json = await res.json();
        if (!alive) return;
        if (json?.success && json.data) {
          setData(json.data);
          setError(null);
        } else setError(json?.message || "error");
      } catch (e) {
        if (alive) setError(e.message || "error");
      }
    };
    load();
    const timer = setInterval(load, 15000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [dkId, currentNo, announcedWinner?.team]);

  const hasData = !!(data?.matches || []).length;
  const boxRef = useRef(null);
  const [avail, setAvail] = useState({ w: 1840, h: 860 });
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([entry]) => setAvail({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasData]);

  const matches = data?.matches || [];
  const champion = data?.champion || null;
  const total = data?.total || matches.length;

  const title = `${t("ui.secondary.bracket", "Sơ đồ thi đấu")}${data?.name ? ` · ${data.name}` : ""}`;
  const subtitle = [matchInfo.ten_giai_dau, total ? t("ui.secondary.match_count", { n: total, defaultValue: "{{n}} trận" }) : null]
    .filter(Boolean)
    .join(" · ");
  const right = (
    <span className="whitespace-nowrap font-score text-[60px] font-bold leading-none text-slate-300">
      {champion
        ? t("ui.secondary.ended", "Kết thúc")
        : currentNo
          ? t("ui.secondary.match_of", { n: currentNo, total, defaultValue: "Trận {{n}}/{{total}}" })
          : null}
    </span>
  );

  const header = (
    <ScoreboardHeader
      size="lg"
      logos={lsLogo}
      title={title}
      subtitle={subtitle}
      titleColor={config.header_title_color_doikhang || "#FBBF24"}
      subtitleColor={config.header_desc_color_doikhang || undefined}
      right={right}
    />
  );

  if (!dkId || error || !matches.length) {
    return (
      <>
        {header}
        <div className="flex flex-1 items-center justify-center text-[32px] text-slate-400">
          {!dkId || !error ? t("ui.secondary.no_bracket", "Chưa có sơ đồ nhánh cho nội dung này") : t("ui.secondary.bracket_error", "Không tải được sơ đồ nhánh")}
        </div>
      </>
    );
  }

  const { byNo, box, width: bw, height: bh, cols } = layoutBracket(data);
  const finalM = data.finalNo != null ? byNo.get(data.finalNo) : null;
  // Cột "Vô địch" sau chung kết
  const champX = cols * (CARD_W + COL_GAP);
  const finalBox = finalM && finalM.round ? box(finalM) : null;
  const champY = finalBox ? finalBox.y + LABEL_H + ROW_H / 2 : HEAD_H;
  const medals = data.medals || [];
  const sideH = champion ? 110 + medals.length * 56 : 190;
  const width = champX + CARD_W + 2;
  const height = Math.max(bh, champY + ROW_H * 1.5 + 24 + sideH);
  // Sơ đồ lớn (16–32 VĐV) co hết cỡ để không mất vòng nào (yêu cầu không tràn layout)
  const scale = Math.max(0.1, Math.min(avail.w / width, avail.h / height, 2.6));

  // Trận đang đấu = trận đang mở trên bảng thư ký (hoặc trạng thái IN); trận tiếp theo = trận chưa xong gần nhất sau đó
  const isCurrent = (m) => !m.done && (currentNo ? m.no === currentNo : m.status === "IN");
  const pending = matches.filter((m) => !m.done && !isCurrent(m)).sort((a, b) => a.no - b.no);
  const nextM = pending.find((m) => !currentNo || m.no > currentNo) || pending[0] || null;

  const lines = [];
  matches.forEach((m) => {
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
      lines.push({ d: `M${sx} ${sy} H${mx} V${ty} H${b.x}`, lit: c.done });
    });
  });
  if (finalBox) {
    const sy = finalBox.y + LABEL_H + ROW_H;
    lines.push({ d: `M${finalBox.x + CARD_W} ${sy} H${champX}`, lit: !!champion });
  }

  const Side = ({ m, k }) => {
    const s = m[k];
    const win = m.winner === k;
    const lose = m.winner && !win;
    return (
      <div className={cx("flex items-center gap-2 pr-3", k === "blue" && "border-t border-white/10")} style={{ height: ROW_H }}>
        <span aria-hidden="true" className={cx("ml-2.5 h-5 w-[3px] shrink-0", k === "red" ? "bg-side-red" : "bg-side-blue")} />
        <span className={cx("min-w-0 flex-1 truncate text-[14px]", win ? "font-bold text-white" : lose ? "text-slate-500" : "text-slate-200", !s.name && "italic text-slate-400")}>
          {s.name || (s.ref != null ? t("ui.results.winner_of", { n: s.ref, defaultValue: "Thắng trận {{n}}" }) : "—")}
        </span>
        <span className={cx("font-score text-[18px] tabular-nums", win ? "font-bold text-white" : "text-slate-500")}>{s.score ?? ""}</span>
      </div>
    );
  };

  return (
    <>
      {header}
      <div ref={boxRef} className="relative min-h-0 flex-1 overflow-hidden">
        <div className="absolute left-0 top-0 origin-top-left" style={{ width, height, transform: `scale(${scale})` }}>
          {Array.from({ length: cols }, (_, r) => (
            <div key={r} className="absolute text-[15px] font-semibold text-slate-300" style={{ left: r * (CARD_W + COL_GAP), top: 0 }}>
              {data.roundNames?.[r] || ""}
            </div>
          ))}
          <div className="absolute text-[15px] font-semibold text-slate-300" style={{ left: champX, top: 0 }}>
            {t("ui.secondary.champion", "Vô địch")}
          </div>

          <svg className="pointer-events-none absolute inset-0" width={width} height={height} aria-hidden="true">
            {lines.map((l, i) => (
              <path key={i} d={l.d} fill="none" stroke={l.lit ? "#94a3b8" : "#334155"} strokeWidth={l.lit ? 2 : 1.5} />
            ))}
          </svg>

          {matches.map((m) => {
            const b = box(m);
            const cur = isCurrent(m);
            const next = nextM && m.no === nextM.no;
            return (
              <div key={m.no} className="absolute" style={{ left: b.x, top: b.y, width: CARD_W }}>
                <div className="flex items-center gap-2 text-[12px] text-slate-400" style={{ height: LABEL_H }}>
                  {t("ui.results.match_no", { n: m.no, defaultValue: "Trận {{n}}" })}
                  {cur && (
                    <span className="rounded-full bg-arena-accent px-2 text-[11px] font-bold text-amber-950">
                      {t("ui.secondary.playing_round", { n: currentRound, defaultValue: "Đang đấu · hiệp {{n}}" })}
                    </span>
                  )}
                  {next && (
                    <span className="rounded-full border border-slate-400 px-2 text-[11px] font-semibold text-slate-200">
                      {t("ui.secondary.next", "Tiếp theo")}
                    </span>
                  )}
                </div>
                <div
                  className={cx(
                    "overflow-hidden rounded-lg bg-[#1a2540]",
                    cur ? "ring-2 ring-arena-accent" : next ? "border border-dashed border-slate-400" : "border border-white/10"
                  )}
                >
                  <Side m={m} k="red" />
                  <Side m={m} k="blue" />
                </div>
              </div>
            );
          })}

          {/* Ô Vô địch: viền đứt khi chưa có, tô vàng khi chung kết xong (A7k) */}
          <div className="absolute" style={{ left: champX, top: champY - ROW_H / 2, width: CARD_W }}>
            {champion ? (
              <div className="rounded-lg bg-arena-accent px-3 py-2 text-amber-950">
                <div className="text-[11px] font-semibold">{t("ui.secondary.champion", "Vô địch")}</div>
                <div className="truncate text-[20px] font-extrabold leading-tight">{champion}</div>
                {medals.find((x) => x.medal === "gold")?.unit && (
                  <div className="truncate text-[11px]">{medals.find((x) => x.medal === "gold").unit}</div>
                )}
              </div>
            ) : (
              <div className="flex items-center rounded-lg border border-dashed border-arena-accent/70 px-3 text-[14px] text-slate-300" style={{ height: ROW_H }}>
                {finalM ? t("ui.results.winner_of", { n: finalM.no, defaultValue: "Thắng trận {{n}}" }) : "—"}
              </div>
            )}

            {champion ? (
              <div className="mt-6">
                <div className="text-[13px] font-semibold text-slate-300">{t("ui.secondary.medals", "Huy chương")}</div>
                <ul className="mt-2">
                  {medals.map((md, i) => (
                    <li key={i} className="flex items-start gap-2 py-1.5">
                      <span aria-hidden="true" className={cx("mt-1 h-3 w-3 shrink-0 rounded-full", MEDAL_DOT[md.medal])} />
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] font-semibold text-white">{md.name}</span>
                        <span className="block truncate text-[11px] text-slate-400">
                          {[
                            md.medal === "gold"
                              ? t("ui.secondary.gold", "Vàng")
                              : md.medal === "silver"
                                ? t("ui.secondary.silver", "Bạc")
                                : t("ui.secondary.bronze", "Đồng"),
                            md.unit,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="mt-10 text-[12px] text-slate-300">
                <div className="mb-2 text-[13px] font-semibold">{t("ui.secondary.legend_title", "Chú giải")}</div>
                <div className="flex items-center gap-2 py-0.5">
                  <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-sm bg-arena-accent" />
                  {t("ui.secondary.legend_current", "Viền vàng: đang đấu")}
                </div>
                <div className="flex items-center gap-2 py-0.5">
                  <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-sm border border-dashed border-slate-400" />
                  {t("ui.secondary.legend_next", "Viền đứt: trận tiếp theo")}
                </div>
                <div className="flex items-center gap-2 py-0.5">
                  <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-sm bg-white" />
                  {t("ui.secondary.legend_winner", "Chữ đậm: người thắng")}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
