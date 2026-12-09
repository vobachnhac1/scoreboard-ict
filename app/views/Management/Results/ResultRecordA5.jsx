import React from "react";
import { cx } from "../../../components/ui";
import { MEDAL, fmtClock, fmtDate, fmtScore, fmtSec, pad2 } from "./resultsUtils";
import { statusLine } from "./ResultPrintPages";
import { A5Footer, A5Header, A5Page, A5Signers, A5_W, CLOSING, a5Body, a5HeaderH, a5Info, a5SignersH, flow, headH, lines, rowH, td5, th5 } from "./PrintA5";

/**
 * Biên bản trận / lượt khổ A5 dọc (R8 · R11 · R12) – bố cục riêng cho A5, không thu nhỏ từ A4.
 * Một trận / lượt thường vừa một trang; nội dung dài (5–7 giám định, hiệp phụ, đội Võ nhạc đông) chuyển sang trang A5 tiếp theo,
 * đầu trang lặp lại kèm "(tiếp theo)". Khối Kết quả + ghi chú + chữ ký luôn đi cùng nhau.
 * Giữ nguyên data-testid của mẫu A4 (results-record-*, results-print-*) cho e2e.
 */

const pair = (a, b) => `${a ?? 0} – ${b ?? 0}`;
const dash = (a, b) => (a || b ? pair(a, b) : "0 – 0");
const sideLabel = (t, k) => (k === "red" ? t("ui.results.pr_red_side", "Giáp đỏ") : t("ui.results.pr_blue_side", "Giáp xanh"));
const recordSigners = (t, ctx, d, rec, third) => [
  { role: t("ui.results.pr_secretary", "Thư ký"), name: rec.panel?.machine || ctx.rules?.signers?.secretary },
  { role: t("ui.results.pr_referee", "Tổng trọng tài"), name: d?.lock?.confirmer || ctx.rules?.signers?.referee },
  third,
];
function editLine(t, d) {
  const n = d.unlocks?.length || 0;
  if (!d.locked) return n ? t("ui.results.rec_reopened", { n, defaultValue: "Đã mở khoá {{n}} lần, nội dung chưa chốt lại." }) : t("ui.results.rec_not_locked", "Nội dung chưa chốt kết quả.");
  return n ? t("ui.results.rec_edited", { n, defaultValue: "Đã sửa sau khi chốt ({{n}} lần mở khoá)." }) : t("ui.results.rec_no_edit", "Không có lần sửa sau khi chốt.");
}

/* Ô Kết quả (+ ô Nhật ký lượt cạnh bên ở Quyền / Võ nhạc) */
const BOX_W = (A5_W - 12) / 2 - 2 - 20;
const BOX_W_FULL = A5_W - 2 - 20;
const Box = ({ title, children, testid }) => (
  <div className="min-w-0 border border-black px-2.5 py-2" data-testid={testid}>
    <div className="text-[11px] leading-[15px] text-black/70">{title}</div>
    {children}
  </div>
);
const boxH = (inner) => 15 + inner + 16 + 2;

/** Khối cuối: ô kết quả (1 hoặc 2 ô) + ghi chú + chữ ký – không tách, luôn cùng một trang */
function closing({ t, opts, left, right, note, signers }) {
  // Câu kết thể thức ("lập thành 02 bản…") nối vào cuối ghi chú – không tốn thêm một dòng riêng
  const text = opts.signers ? `${note} ${t("ui.results.office_closing", CLOSING)}` : note;
  const noteH = lines(text, A5_W, 11.5) * 16;
  const sigH = opts.signers ? 10 + a5SignersH(signers, false) : 0;
  return {
    h: 10 + Math.max(boxH(left.h), right ? boxH(right.h) : 0) + 6 + noteH + sigH,
    node: (
      <div key="closing" className="mt-2.5">
        <div className={cx("grid gap-3", right && "grid-cols-2")}>
          {left.node}
          {right?.node}
        </div>
        <p className="mt-1.5 text-[11.5px] leading-4" data-testid="results-print-note">
          {text}
        </p>
        {opts.signers && (
          <div className="mt-2.5">
            <A5Signers t={t} list={signers} closing={false} />
          </div>
        )}
      </div>
    ),
  };
}

/* ------------------------------------------------------------------ */
/* R8 · Đối kháng                                                       */
/* ------------------------------------------------------------------ */

function dkSheet({ t, d, rec, ctx, opts }) {
  const sys = rec.system || {};
  const date = fmtDate(rec.endAt || rec.startAt);
  const span = [fmtClock(rec.startAt).slice(0, 5), fmtClock(rec.endAt).slice(0, 5)].filter(Boolean).join("–");
  const judges = rec.panel?.judges || [];
  const info = a5Info([
    [t("ui.results.pr_col_match", "Trận"), [rec.no, rec.court && t("ui.results.rec_court", { c: rec.court, defaultValue: "Sân {{c}}" })].filter(Boolean).join(" · ")],
    [t("ui.results.rec_date", "Ngày"), [date, span].filter(Boolean).join(" · ") || "—"],
    [t("ui.results.rec_points", "Hệ điểm"), [sys.points ? t("ui.results.rec_n_points", { n: sys.points, defaultValue: "{{n}} điểm" }) : "", sys.judges ? t("ui.results.pr_n_judges", { n: sys.judges, defaultValue: "{{n}} giám định" }) : ""].filter(Boolean).join(" · ") || "—"],
    [t("ui.results.rec_rounds", "Số hiệp"), sys.rounds ? `${sys.rounds} × ${fmtSec(sys.roundSec)}${sys.restSec ? ` · ${t("ui.results.rec_rest", "nghỉ")} ${fmtSec(sys.restSec)}` : ""}` : "—"],
    [t("ui.results.pr_status", "Trạng thái"), statusLine(t, d), true],
    // Giám định gộp vào lưới thông tin (thư ký / trọng tài chính đã có ở khối chữ ký)
    [
      t("ui.results.rec_panel", "Giám định"),
      [...judges.map((j) => `GĐ${j.seat} ${j.name}`), !opts.signers && rec.panel?.machine && `${t("ui.results.pr_secretary", "Thư ký")} ${rec.panel.machine}`].filter(Boolean).join(" · ") ||
        t("ui.results.rec_no_panel", "Chưa phân bổ giám định cho trận này"),
      true,
    ],
  ]);

  // Hai giáp + tỷ số
  const SCORE_W = 124;
  const sideW = (A5_W - SCORE_W) / 2 - 13;
  const sideH = (k) => 15 + lines(rec[k].name || "—", sideW, 14, 600) * 18 + (rec[k].unit ? lines(rec[k].unit, sideW, 11.5) * 16 : 0) + 4;
  const parties = {
    h: 12 + Math.max(46, sideH("red"), sideH("blue")),
    node: (
      <div key="parties" className="mt-3 flex items-stretch">
        {["red", "blue"].map((k, i) => (
          <React.Fragment key={k}>
            {i === 1 && (
              <div className="flex shrink-0 items-center justify-center whitespace-nowrap text-center text-[30px] font-bold leading-9 tabular-nums" style={{ width: SCORE_W }} data-testid="results-record-score">
                {pair(rec.total.red, rec.total.blue)}
              </div>
            )}
            <div className={cx("min-w-0 flex-1 py-0.5", k === "red" ? "border-l-[3px] border-red-600 pl-2.5" : "border-r-[3px] border-blue-700 pr-2.5 text-right")}>
              <div className="text-[11px] leading-[15px] text-black/70">{sideLabel(t, k)}</div>
              <div className={cx("break-words text-[14px] leading-[18px]", rec.winner === k ? "font-semibold" : "font-medium text-black")}>{rec[k].name || "—"}</div>
              {rec[k].unit && <div className="text-[11.5px] leading-4 text-black">{rec[k].unit}</div>}
            </div>
          </React.Fragment>
        ))}
      </div>
    ),
  };

  // Bảng theo hiệp (hiệp phụ, ghi chú y tế xuống dòng)
  const hasNote = rec.rounds.some((r) => r.note);
  const cols = [
    ["score", t("ui.results.rec_col_score", "Điểm Đỏ – Xanh")],
    ["remind", t("ui.results.rec_col_remind", "Nhắc nhở")],
    ["warn", t("ui.results.rec_col_warn", "Cảnh cáo")],
    ["kick", t("ui.results.rec_col_kick", "Đòn chân")],
    ["medical", t("ui.results.rec_col_medical", "Y tế")],
  ];
  const W_ROUND = 78;
  const W_NOTE = hasNote ? 108 : 0;
  const wCol = (A5_W - W_ROUND - W_NOTE) / cols.length;
  const roundLabel = (r) => (r.type && r.type !== "NORMAL" ? t("ui.results.rec_extra", { n: r.round, defaultValue: "Hiệp phụ {{n}}" }) : t("ui.results.rec_round_n", { n: r.round, defaultValue: "Hiệp {{n}}" }));
  const hH = headH(Math.max(...cols.map(([, l]) => lines(l, wCol - 12, 11.5, 600)), hasNote ? lines(t("ui.results.rec_note", "Ghi chú"), W_NOTE - 12, 11.5, 600) : 1));
  const rows = [
    ...rec.rounds.map((r) => ({
      h: rowH(Math.max(lines(roundLabel(r), W_ROUND - 12, 11.5), hasNote ? lines(r.note, W_NOTE - 12, 11.5) : 1)),
      node: (
        <tr key={r.round}>
          <td className={td5}>{roundLabel(r)}</td>
          {cols.map(([k]) => (
            <td key={k} className={cx(td5, "text-center tabular-nums")}>
              {dash(r.red[k], r.blue[k])}
            </td>
          ))}
          {hasNote && <td className={td5}>{r.note}</td>}
        </tr>
      ),
    })),
    {
      h: rowH(1) + 1,
      node: (
        <tr key="total" className="font-semibold">
          <td className={cx(td5, "border-t-slate-900 text-[12.5px]")}>{t("ui.results.col_total", "Tổng")}</td>
          {cols.map(([k]) => (
            <td key={k} className={cx(td5, "border-t-slate-900 text-center text-[12.5px] tabular-nums")}>
              {dash(rec.totals.red[k], rec.totals.blue[k])}
            </td>
          ))}
          {hasNote && <td className={cx(td5, "border-t-slate-900")} />}
        </tr>
      ),
    },
  ];
  const table = {
    headH: hH,
    gap: 12,
    minFirst: 2,
    keepTail: 2,
    rows,
    render: (part, i) => (
      <table key={`rounds-${i}`} className="mt-3 w-full table-fixed border-collapse" data-testid={i === 0 ? "results-record-rounds" : undefined}>
        <colgroup>
          <col style={{ width: W_ROUND }} />
          {cols.map(([k]) => (
            <col key={k} />
          ))}
          {hasNote && <col style={{ width: W_NOTE }} />}
        </colgroup>
        <thead>
          <tr>
            <th className={th5}>{t("ui.results.rec_round", "Hiệp")}</th>
            {cols.map(([k, label]) => (
              <th key={k} className={cx(th5, "text-center")}>
                {label}
              </th>
            ))}
            {hasNote && <th className={th5}>{t("ui.results.rec_note", "Ghi chú")}</th>}
          </tr>
        </thead>
        <tbody>{part.map((r) => r.node)}</tbody>
      </table>
    ),
  };

  const winnerLine = rec.winner
    ? `${t(rec.winner === "red" ? "ui.results.rec_red_win" : "ui.results.rec_blue_win", rec.winner === "red" ? "Giáp đỏ thắng" : "Giáp xanh thắng")} · ${rec[rec.winner].name}`
    : "—";
  const detail = [rec.reason && t("ui.results.rec_reason", { r: rec.reason, defaultValue: "Lý do: {{r}}" }), rec.endAt && t("ui.results.rec_confirmed_at", { at: fmtClock(rec.endAt), defaultValue: "Xác nhận lúc {{at}}" })]
    .filter(Boolean)
    .join(" · ");
  const left = {
    h: lines(winnerLine, BOX_W_FULL, 14, 600) * 20 + (detail ? 2 + lines(detail, BOX_W_FULL, 12) * 16 : 0),
    node: (
      <Box key="result" title={t("ui.results.rec_result", "Kết quả")} testid="results-record-result">
        <div className="text-[14px] font-semibold leading-5">{winnerLine}</div>
        {detail && <div className="mt-0.5 text-[12px] leading-4">{detail}</div>}
      </Box>
    ),
  };
  const note = `${
    rec.logCount
      ? t("ui.results.rec_dk_source", { n: rec.logCount, defaultValue: "Điểm theo hiệp lấy từ nhật ký thao tác ({{n}} thao tác)." })
      : t("ui.results.rec_dk_source_none", "Trận không có nhật ký thao tác, chỉ có tỷ số cuối.")
  } ${editLine(t, d)}`;
  const third = { role: t("ui.results.pr_court", "Trọng tài chính"), name: rec.panel?.court || "" };
  return {
    no: t("ui.results.a5_no_match", { n: pad2(rec.no), defaultValue: "{{n}}/BB-ĐK" }),
    date: rec.endAt || rec.startAt,
    title: t("ui.results.rec_dk_title", "Biên bản trận đấu · Đối kháng"),
    sub: [d.name, rec.roundName].filter(Boolean).join(" · "),
    qrText: `DigiSports|${rec.code}|${d.name}|T${rec.no}`,
    items: [info, parties, table, closing({ t, opts, left, note, signers: recordSigners(t, ctx, d, rec, third) })],
  };
}

/* ------------------------------------------------------------------ */
/* R11 · R12 · Quyền / Võ nhạc                                          */
/* ------------------------------------------------------------------ */

const dropLabel = (t, x) => (x === "high" ? t("ui.results.rec_drop_high", "Loại · cao nhất") : x === "low" ? t("ui.results.rec_drop_low", "Loại · thấp nhất") : t("ui.results.rec_counted", "Có"));
const srcLabel = (t, j) => (j?.src === "phone" ? t("ui.results.src_phone", "Điện thoại") : j?.src === "manual" ? t("ui.results.src_manual", "Nhập tay") : "—");
const RecvCells = ({ t, j }) => (
  <>
    <td className={cx(td5, "text-center tabular-nums")} data-testid="results-record-recv-at">
      {j?.at ? fmtClock(j.at) : "—"}
    </td>
    <td className={td5} data-testid="results-record-source">
      {srcLabel(t, j)}
    </td>
  </>
);

function turnSheet({ t, d, rec, ctx, opts }) {
  const von = rec.kind === "vonhac";
  const n = rec.nJudges;
  const counted = rec.judges.filter((j) => !j.dropped && j.score !== null);
  const scoring = von ? t("ui.results.rec_scoring_von", { n, defaultValue: "{{n}} giám định · 4 nhóm" }) : t("ui.results.pr_n_judges", { n, defaultValue: "{{n}} giám định" });
  const names = rec.athletes.map((a) => a.name).join(", ");
  const who = von ? rec.team || names : names || rec.team;
  const sub = von
    ? [rec.athletes[0]?.unit && rec.athletes[0].unit !== rec.team ? rec.athletes[0].unit : "", rec.athletes.length ? `${rec.athletes.length} VĐV: ${names}` : ""].filter(Boolean).join(" · ")
    : rec.team || rec.athletes[0]?.unit || "";
  const info = a5Info([
    [t("ui.results.col_turn", "Lượt"), pad2(rec.turn)],
    [t("ui.results.pr_scoring", "Chấm điểm"), scoring],
    [t("ui.results.rec_time_label", "Thời gian bài"), rec.timeResult || "—"],
    [t("ui.results.rec_date", "Ngày"), [fmtDate(rec.savedAt), fmtClock(rec.savedAt).slice(0, 5)].filter(Boolean).join(" · ") || "—"],
    [t("ui.results.pr_status", "Trạng thái"), statusLine(t, d), true],
  ]);
  const whoW = A5_W - 13;
  const athlete = {
    h: 12 + 4 + 15 + lines(who || "—", whoW, 14, 600) * 18 + (sub ? lines(sub, whoW, 11.5) * 16 : 0),
    node: (
      <div key="athlete" className="mt-3 border-l-[3px] border-black py-0.5 pl-2.5">
        <div className="text-[11px] leading-[15px] text-black/70">{von ? t("ui.results.rec_team", "Đơn vị biểu diễn") : t("ui.results.rec_athlete", "Vận động viên")}</div>
        <div className="break-words text-[14px] font-semibold leading-[18px]">{who || "—"}</div>
        {sub && <div className="break-words text-[11.5px] leading-4 text-black">{sub}</div>}
      </div>
    ),
  };

  // Bảng giám định. Võ nhạc: mỗi nhóm một dòng tiêu đề (trọng số, trung bình, điểm nhóm) thay cho 3 cột → vừa bề ngang A5
  const W = { seat: 32, score: 52, drop: 106, at: 66, src: 76 };
  const nameW = A5_W - W.seat - W.score - W.at - W.src - (von ? 0 : W.drop);
  const ncol = von ? 5 : 6;
  const heads = [
    ["GĐ", W.seat, "text-center"],
    [t("ui.results.rec_judge", "Giám định"), nameW, ""],
    [t("ui.results.rec_score", "Điểm"), W.score, "text-center"],
    !von && [t("ui.results.rec_in_total", "Tính tổng"), W.drop, ""],
    [t("ui.results.rec_recv_at", "Giờ nhận"), W.at, "text-center"],
    [t("ui.results.rec_source", "Nguồn"), W.src, ""],
  ].filter(Boolean);
  const hH = headH(Math.max(...heads.map(([l, w]) => lines(l, w - 12, 11.5, 600))));
  const scoreOf = (j) => (j?.score !== null && j?.score !== undefined ? (von ? Number(j.score).toFixed(2) : fmtScore(j.score)) : "—");
  const judgeRow = (j, seat) => ({
    h: rowH(Math.max(lines(j?.name || "", nameW - 12, 11.5), von ? 1 : lines(dropLabel(t, j?.dropped), W.drop - 12, 11.5), lines(srcLabel(t, j), W.src - 12, 11.5))),
    node: (
      <tr key={`j${seat}`}>
        <td className={cx(td5, "text-center")}>{seat}</td>
        <td className={cx(td5, "break-words")}>{j?.name || ""}</td>
        <td className={cx(td5, "text-center font-semibold tabular-nums", j?.dropped && "font-normal text-black/70 line-through")}>{scoreOf(j)}</td>
        {!von && <td className={cx(td5, j?.dropped && "text-black/70")}>{dropLabel(t, j?.dropped)}</td>}
        <RecvCells t={t} j={j} />
      </tr>
    ),
  });
  const rows = [];
  if (von) {
    for (const g of rec.groups || []) {
      const label = [
        g.label,
        t("ui.results.a5_weight", { w: Math.round(g.weight * 100), defaultValue: "trọng số {{w}}%" }),
        g.avg !== null ? t("ui.results.a5_avg", { v: g.avg.toFixed(2), defaultValue: "TB {{v}}" }) : "",
        g.weighted !== null ? t("ui.results.a5_group_score", { v: g.weighted.toFixed(3), defaultValue: "điểm nhóm {{v}}" }) : "",
      ]
        .filter(Boolean)
        .join(" · ");
      rows.push({
        h: rowH(lines(label, A5_W - 12, 11.5, 600)),
        node: (
          <tr key={`g-${g.key}`}>
            <td colSpan={ncol} className={cx(td5, "border-t-slate-700 font-semibold")}>
              {label}
            </td>
          </tr>
        ),
      });
      g.seats.forEach((seat) => rows.push(judgeRow(rec.judges[seat - 1], seat)));
    }
  } else rec.judges.forEach((j) => rows.push(judgeRow(j, j.seat)));
  const totalLabel = von
    ? `${t("ui.results.col_total", "Tổng")} · 30% × (CM + NT + TH) + 10% × TTT`
    : n === 5
    ? t("ui.results.rec_total_q5", { s: counted.map((j) => fmtScore(j.score)).join(" + "), defaultValue: "Tổng · cộng 3 điểm giữa ({{s}})" })
    : t("ui.results.rec_total_q3", { s: counted.map((j) => fmtScore(j.score)).join(" + "), defaultValue: "Tổng · cộng {{s}}" });
  const totalText = von ? (rec.total !== null ? Number(rec.total).toFixed(2) : "—") : fmtScore(rec.total);
  rows.push({
    h: Math.max(rowH(lines(totalLabel, nameW - 12, 12, 600)), 26) + 1,
    node: (
      <tr key="total" className="font-semibold">
        <td className={cx(td5, "border-t-slate-900")} />
        <td className={cx(td5, "border-t-slate-900 text-[12px]")}>{totalLabel}</td>
        <td className={cx(td5, "border-t-slate-900 text-center text-[13px] tabular-nums")}>{totalText}</td>
        {!von && <td className={cx(td5, "border-t-slate-900")} />}
        <td className={cx(td5, "border-t-slate-900")} />
        <td className={cx(td5, "border-t-slate-900")} />
      </tr>
    ),
  });
  const table = {
    headH: hH,
    gap: 12,
    minFirst: 3,
    keepTail: 2,
    rows,
    render: (part, i) => (
      <table key={`judges-${i}`} className="mt-3 w-full table-fixed border-collapse" data-testid={i === 0 ? "results-record-judges" : undefined}>
        <colgroup>
          {heads.map(([l, w], k) => (
            <col key={k} style={k === 1 ? undefined : { width: w }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {heads.map(([l, , cls], k) => (
              <th key={k} className={cx(th5, cls)}>
                {l}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{part.map((r) => r.node)}</tbody>
      </table>
    ),
  };

  const resultLine = `${t("ui.results.rec_points_rank", { s: totalText, defaultValue: "{{s}} điểm" })}${rec.rank ? ` · ${t("ui.results.rec_rank", { r: rec.rank, n: rec.rankCount, defaultValue: "Hạng {{r}}/{{n}}" })}` : ""}`;
  const medal = rec.medal ? `${t(MEDAL[rec.medal].key, MEDAL[rec.medal].label)} · ${d.name}` : d.name;
  const saved = rec.savedAt ? t("ui.results.rec_saved_at", { at: fmtClock(rec.savedAt), defaultValue: "Lưu lúc {{at}}" }) : "";
  const left = {
    h: lines(resultLine, BOX_W, 18, 600) * 24 + 2 + lines(medal, BOX_W, 12) * 16 + (saved ? 2 + 16 : 0),
    node: (
      <Box key="result" title={t("ui.results.rec_result", "Kết quả")} testid="results-record-result">
        <div className="text-[18px] font-semibold leading-6 tabular-nums">{resultLine}</div>
        <div className="mt-0.5 text-[12px] leading-4">{medal}</div>
        {saved && <div className="mt-0.5 text-[12px] leading-4">{saved}</div>}
      </Box>
    ),
  };
  const log = [
    rec.timeResult && t("ui.results.rec_time", { v: rec.timeResult, defaultValue: "Thời gian bài {{v}}" }),
    ...rec.history.slice(-3).map((h) => [fmtClock(h.at), h.notes || h.action].filter(Boolean).join(" · ")),
    ...rec.judges
      .filter((j) => j.src === "manual")
      .map((j) => [fmtClock(j.at), t("ui.results.rec_manual_line", { seat: j.seat, score: fmtScore(j.score), defaultValue: "GĐ{{seat}} nhập tay {{score}}" })].filter(Boolean).join(" · ")),
  ].filter(Boolean);
  const empty = rec.judges.some((j) => j.src) ? t("ui.results.rec_log_phone", "Mọi điểm nhận từ điện thoại giám định") : t("ui.results.rec_log_none", "Máy chỉ lưu điểm cuối của lượt");
  const right = {
    h: log.length ? log.reduce((a, x) => a + lines(x, BOX_W, 12) * 16, 0) : lines(empty, BOX_W, 12) * 16,
    node: (
      <Box key="log" title={t("ui.results.rec_log", "Nhật ký lượt")}>
        <div className="text-[12px] leading-4">{log.length ? log.map((x, i) => <div key={i}>{x}</div>) : <span className="text-black/70">{empty}</span>}</div>
      </Box>
    ),
  };
  const third = von ? { role: t("ui.results.pr_unit_rep", "Đại diện đơn vị"), name: "" } : { role: t("ui.results.pr_coach", "Huấn luyện viên đơn vị"), name: "" };
  return {
    no: von
      ? t("ui.results.a5_no_turn_von", { n: pad2(rec.turn), defaultValue: "{{n}}/BB-VN" })
      : t("ui.results.a5_no_turn", { n: pad2(rec.turn), defaultValue: "{{n}}/BB-Q" }),
    date: rec.savedAt,
    title: von ? t("ui.results.rec_von_title", "Biên bản lượt thi · Võ nhạc") : t("ui.results.rec_quyen_title", "Biên bản lượt thi · Quyền"),
    sub: d.name,
    qrText: `DigiSports|${rec.code}|${d.name}|L${rec.turn}`,
    items: [info, athlete, table, closing({ t, opts, left, right, note: editLine(t, d), signers: recordSigners(t, ctx, d, rec, third) })],
  };
}

/** Trang biên bản A5 của một nội dung. Đánh số trang theo trang giấy thật trong nội dung. */
export function recordPagesA5({ t, d, records, ctx, opts, printedAt }) {
  const draft = d.locked ? null : t("ui.results.pr_draft", "Bản nháp · chưa chốt");
  const logos = opts.logos ? ctx.logos || [] : [];
  const sheets = [];
  for (const rec of records) {
    const s = rec.kind === "dk" ? dkSheet({ t, d, rec, ctx, opts }) : turnSheet({ t, d, rec, ctx, opts });
    const head = { tournament: ctx.tournament, logos, no: s.no, date: s.date, title: s.title, sub: s.sub };
    const h0 = a5HeaderH(head);
    const h1 = a5HeaderH({ ...head, cont: true });
    flow(s.items, (i) => a5Body(i ? h1 : h0)).forEach((nodes, i) => sheets.push({ rec, s, head, nodes, i }));
  }
  return sheets.map(({ rec, s, head, nodes, i }, k) => (
    <A5Page key={`rec5-${d.dk_id}-${d.content ?? ""}-${rec.id}-${i}`} draft={draft} testid="results-print-page">
      <A5Header t={t} {...head} cont={i > 0} />
      <div className="flex min-h-0 flex-col">{nodes}</div>
      <A5Footer t={t} opts={opts} code={rec.code} qrText={s.qrText} page={k + 1} pages={sheets.length} printedAt={printedAt} />
    </A5Page>
  ));
}
