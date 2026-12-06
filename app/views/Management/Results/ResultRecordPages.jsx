import React from "react";
import { cx } from "../../../components/ui";
import { MEDAL, disciplineLabel, fmtClock, fmtDate, fmtScore, fmtSec, pad2 } from "./resultsUtils";
import { A4, Footer, Header, Info, Page, Signers, Watermark, statusLine, td, th, useQr } from "./ResultPrintPages";

/**
 * Biên bản trận / lượt và Giấy chứng nhận (Figma R8 · R9 · R11 · R12) – giấy trắng mực đen.
 *   R8  Biên bản trận Đối kháng (A4 dọc, mỗi trận một trang)
 *   R11 Biên bản lượt thi Quyền · R12 Biên bản lượt thi Võ nhạc (A4 dọc, mỗi lượt một trang)
 *   R9  Giấy chứng nhận huy chương (A4 ngang): viền và dấu huy chương đổi màu theo Vàng / Bạc / Đồng
 * Dữ liệu biên bản: GET /api/results/records/:dkId (server/services/results/records.js)
 */
export const A4_LANDSCAPE = { w: A4.h, h: A4.w };

const sideLabel = (t, k) => (k === "red" ? t("ui.results.pr_red_side", "Giáp đỏ") : t("ui.results.pr_blue_side", "Giáp xanh"));
const pair = (a, b) => `${a ?? 0} – ${b ?? 0}`;
const dash = (a, b) => (a || b ? pair(a, b) : "0 – 0");

/** Người ký biên bản: Thư ký (máy) · Tổng trọng tài · vai trò thứ ba theo môn */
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

const Box = ({ title, children, testid }) => (
  <div className="rounded-[2px] border border-slate-300 px-3.5 py-3" data-testid={testid}>
    <div className="mb-1 text-[10px] text-slate-500">{title}</div>
    {children}
  </div>
);

/* ------------------------------------------------------------------ */
/* R8 · Biên bản trận Đối kháng                                         */
/* ------------------------------------------------------------------ */

function DkRecordPage({ t, d, rec, ctx, opts, printedAt, page, pages, draft }) {
  const sys = rec.system || {};
  const date = fmtDate(rec.endAt || rec.startAt);
  const span = [fmtClock(rec.startAt).slice(0, 5), fmtClock(rec.endAt).slice(0, 5)].filter(Boolean).join("–");
  const judges = rec.panel?.judges || [];
  const cols = [
    ["score", t("ui.results.rec_col_score", "Điểm Đỏ – Xanh")],
    ["remind", t("ui.results.rec_col_remind", "Nhắc nhở")],
    ["warn", t("ui.results.rec_col_warn", "Cảnh cáo")],
    ["kick", t("ui.results.rec_col_kick", "Đòn chân")],
    ["medical", t("ui.results.rec_col_medical", "Y tế")],
  ];
  const roundRows = rec.rounds.length ? rec.rounds : [];
  const winnerName = rec.winner ? rec[rec.winner].name : "";
  const third = { role: t("ui.results.pr_court", "Trọng tài chính"), name: rec.panel?.court || "" };
  return (
    <Page draft={draft} testid="results-print-page">
      <Header t={t} ctx={ctx} opts={opts} />
      <h1 className="mt-5 text-center text-[22px] font-semibold">{t("ui.results.rec_dk_title", "Biên bản trận đấu · Đối kháng")}</h1>
      <Info
        rows={[
          [t("ui.results.pr_content", "Nội dung"), [d.name, rec.roundName].filter(Boolean).join(" · ")],
          [t("ui.results.rec_points", "Hệ điểm"), [sys.points ? t("ui.results.rec_n_points", { n: sys.points, defaultValue: "{{n}} điểm" }) : "", sys.judges ? t("ui.results.pr_n_judges", { n: sys.judges, defaultValue: "{{n}} giám định" }) : ""].filter(Boolean).join(" · ") || "—"],
          [t("ui.results.pr_col_match", "Trận"), [rec.no, rec.court && t("ui.results.rec_court", { c: rec.court, defaultValue: "Sân {{c}}" })].filter(Boolean).join(" · ")],
          [t("ui.results.rec_rounds", "Số hiệp"), sys.rounds ? `${sys.rounds} × ${fmtSec(sys.roundSec)}${sys.restSec ? ` · ${t("ui.results.rec_rest", "nghỉ")} ${fmtSec(sys.restSec)}` : ""}` : "—"],
          [t("ui.results.rec_date", "Ngày"), [date, span].filter(Boolean).join(" · ") || "—"],
          [t("ui.results.pr_status", "Trạng thái"), statusLine(t, d)],
        ]}
      />
      <div className="mt-5 flex items-center">
        {["red", "blue"].map((k, i) => (
          <React.Fragment key={k}>
            {i === 1 && (
              <div className="w-40 shrink-0 text-center font-score text-[34px] font-semibold tabular-nums" data-testid="results-record-score">
                {pair(rec.total.red, rec.total.blue)}
              </div>
            )}
            <div className={cx("min-w-0 flex-1 py-1", k === "red" ? "border-l-4 border-red-600 pl-4" : "border-r-4 border-blue-700 pr-4 text-right")}>
              <div className="text-[10px] text-slate-500">{sideLabel(t, k)}</div>
              <div className={cx("text-[17px] leading-6", rec.winner === k ? "font-semibold" : "font-medium text-slate-700")}>{rec[k].name || "—"}</div>
              <div className="text-[11px] text-slate-600">{rec[k].unit}</div>
            </div>
          </React.Fragment>
        ))}
      </div>
      <table className="mt-5 w-full border-collapse" data-testid="results-record-rounds">
        <thead>
          <tr>
            <th className={cx(th, "w-20")}>{t("ui.results.rec_round", "Hiệp")}</th>
            {cols.map(([k, label]) => (
              <th key={k} className={cx(th, "text-center")}>
                {label}
              </th>
            ))}
            <th className={cx(th, "w-28 text-center")}>{t("ui.results.rec_note", "Ghi chú")}</th>
          </tr>
        </thead>
        <tbody>
          {roundRows.map((r) => (
            <tr key={r.round}>
              <td className={td}>{r.type && r.type !== "NORMAL" ? t("ui.results.rec_extra", { n: r.round, defaultValue: "Hiệp phụ {{n}}" }) : t("ui.results.rec_round_n", { n: r.round, defaultValue: "Hiệp {{n}}" })}</td>
              {cols.map(([k]) => (
                <td key={k} className={cx(td, "text-center tabular-nums")}>
                  {dash(r.red[k], r.blue[k])}
                </td>
              ))}
              <td className={cx(td, "text-center")}>{r.note}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className={td}>{t("ui.results.col_total", "Tổng")}</td>
            {cols.map(([k]) => (
              <td key={k} className={cx(td, "text-center tabular-nums")}>
                {dash(rec.totals.red[k], rec.totals.blue[k])}
              </td>
            ))}
            <td className={td} />
          </tr>
        </tbody>
      </table>
      <div className="mt-5 grid grid-cols-2 gap-4">
        <Box title={t("ui.results.rec_result", "Kết quả")} testid="results-record-result">
          <div className="text-[14px] font-semibold">
            {rec.winner ? `${t(rec.winner === "red" ? "ui.results.rec_red_win" : "ui.results.rec_blue_win", rec.winner === "red" ? "Giáp đỏ thắng" : "Giáp xanh thắng")} · ${winnerName}` : "—"}
          </div>
          {rec.reason && <div className="mt-1 text-[11px]">{t("ui.results.rec_reason", { r: rec.reason, defaultValue: "Lý do: {{r}}" })}</div>}
          {rec.endAt && <div className="mt-1 text-[11px]">{t("ui.results.rec_confirmed_at", { at: fmtClock(rec.endAt), defaultValue: "Xác nhận lúc {{at}}" })}</div>}
        </Box>
        <Box title={t("ui.results.rec_panel", "Giám định")} testid="results-record-panel">
          {judges.length || rec.panel?.machine ? (
            <div className="text-[11px] leading-5">
              {[...judges.map((j) => `GĐ${j.seat} ${j.name}`), rec.panel?.machine && `${t("ui.results.pr_secretary", "Thư ký")} ${rec.panel.machine}`]
                .filter(Boolean)
                .reduce((rows, x, i) => (i % 2 ? rows[rows.length - 1].push(x) : rows.push([x])) && rows, [])
                .map((row, i) => (
                  <div key={i}>{row.join(" · ")}</div>
                ))}
            </div>
          ) : (
            <div className="text-[11px] text-slate-500">{t("ui.results.rec_no_panel", "Chưa phân bổ giám định cho trận này")}</div>
          )}
        </Box>
      </div>
      <p className="mt-3 text-[10.5px] text-slate-700" data-testid="results-print-note">
        {rec.logCount
          ? t("ui.results.rec_dk_source", { n: rec.logCount, defaultValue: "Điểm theo hiệp lấy từ nhật ký thao tác ({{n}} thao tác)." })
          : t("ui.results.rec_dk_source_none", "Trận không có nhật ký thao tác, chỉ có tỷ số cuối.")}{" "}
        {editLine(t, d)}
      </p>
      {opts.signers && <Signers t={t} list={recordSigners(t, ctx, d, rec, third)} />}
      <Footer t={t} opts={opts} code={rec.code} qrText={`DigiSports|${rec.code}|${d.name}|T${rec.no}`} page={page} pages={pages} printedAt={printedAt} />
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* R11 · R12 · Biên bản lượt thi Quyền / Võ nhạc                        */
/* ------------------------------------------------------------------ */

const dropLabel = (t, x) => (x === "high" ? t("ui.results.rec_drop_high", "Loại · cao nhất") : x === "low" ? t("ui.results.rec_drop_low", "Loại · thấp nhất") : t("ui.results.rec_counted", "Có"));
const medalLine = (t, rec, d) => (rec.medal ? `${t(MEDAL[rec.medal].key, MEDAL[rec.medal].label)} · ${d.name}` : d.name);

/** R11 – giờ nhận và nguồn của một điểm giám định (điện thoại / thư ký nhập tay) */
const RecvCells = ({ t, j }) => (
  <>
    <td className={cx(td, "text-center tabular-nums")} data-testid="results-record-recv-at">{j?.at ? fmtClock(j.at) : "—"}</td>
    <td className={td} data-testid="results-record-source">
      {j?.src === "phone" ? t("ui.results.src_phone", "Điện thoại") : j?.src === "manual" ? t("ui.results.src_manual", "Nhập tay") : "—"}
    </td>
  </>
);

function TurnRecordPage({ t, d, rec, ctx, opts, printedAt, page, pages, draft }) {
  const von = rec.kind === "vonhac";
  const n = rec.nJudges;
  const counted = rec.judges.filter((j) => !j.dropped && j.score !== null);
  const scoring = von
    ? t("ui.results.rec_scoring_von", { n, defaultValue: "{{n}} giám định · 4 nhóm" })
    : t("ui.results.pr_n_judges", { n, defaultValue: "{{n}} giám định" });
  const who = von ? rec.team || rec.athletes.map((a) => a.name).join(", ") : rec.athletes.map((a) => a.name).join(", ") || rec.team;
  const sub = von
    ? [rec.athletes[0]?.unit && rec.athletes[0].unit !== rec.team ? rec.athletes[0].unit : "", rec.athletes.length ? `${rec.athletes.length} VĐV: ${rec.athletes.map((a) => a.name).join(", ")}` : ""].filter(Boolean).join(" · ")
    : rec.team || rec.athletes[0]?.unit || "";
  const third = von ? { role: t("ui.results.pr_unit_rep", "Đại diện đơn vị"), name: "" } : { role: t("ui.results.pr_coach", "Huấn luyện viên đơn vị"), name: "" };
  const totalLabel = von
    ? "30% × (CM + NT + TH) + 10% × TTT"
    : n === 5
    ? t("ui.results.rec_total_q5", { s: counted.map((j) => fmtScore(j.score)).join(" + "), defaultValue: "Tổng · cộng 3 điểm giữa ({{s}})" })
    : t("ui.results.rec_total_q3", { s: counted.map((j) => fmtScore(j.score)).join(" + "), defaultValue: "Tổng · cộng {{s}}" });
  const log = [
    rec.timeResult && t("ui.results.rec_time", { v: rec.timeResult, defaultValue: "Thời gian bài {{v}}" }),
    ...rec.history.slice(-3).map((h) => [fmtClock(h.at), h.notes || h.action].filter(Boolean).join(" · ")),
    ...rec.judges
      .filter((j) => j.src === "manual")
      .map((j) => [fmtClock(j.at), t("ui.results.rec_manual_line", { seat: j.seat, score: fmtScore(j.score), defaultValue: "GĐ{{seat}} nhập tay {{score}}" })].filter(Boolean).join(" · ")),
  ].filter(Boolean);
  const hasMeta = rec.judges.some((j) => j.src);
  return (
    <Page draft={draft} testid="results-print-page">
      <Header t={t} ctx={ctx} opts={opts} />
      <h1 className="mt-5 text-center text-[22px] font-semibold">
        {von ? t("ui.results.rec_von_title", "Biên bản lượt thi · Võ nhạc") : t("ui.results.rec_quyen_title", "Biên bản lượt thi · Quyền")}
      </h1>
      <Info
        rows={[
          [t("ui.results.pr_content", "Nội dung"), d.name],
          [t("ui.results.pr_scoring", "Chấm điểm"), scoring],
          [t("ui.results.col_turn", "Lượt"), pad2(rec.turn)],
          [t("ui.results.rec_time_label", "Thời gian bài"), rec.timeResult || "—"],
          [t("ui.results.rec_date", "Ngày"), [fmtDate(rec.savedAt), fmtClock(rec.savedAt).slice(0, 5)].filter(Boolean).join(" · ") || "—"],
          [t("ui.results.pr_status", "Trạng thái"), statusLine(t, d)],
        ]}
      />
      <div className="mt-5 border-l-4 border-slate-900 py-1 pl-4">
        <div className="text-[10px] text-slate-500">{von ? t("ui.results.rec_team", "Đơn vị biểu diễn") : t("ui.results.rec_athlete", "Vận động viên")}</div>
        <div className="text-[17px] font-semibold leading-6">{who || "—"}</div>
        {sub && <div className="text-[11px] text-slate-600">{sub}</div>}
      </div>
      <table className="mt-5 w-full border-collapse" data-testid="results-record-judges">
        <thead>
          <tr>
            {von && <th className={cx(th, "w-28")}>{t("ui.results.rec_group", "Nhóm")}</th>}
            <th className={cx(th, "w-10 text-center")}>GĐ</th>
            <th className={th}>{t("ui.results.rec_judge", "Giám định")}</th>
            <th className={cx(th, "w-16 text-center")}>{t("ui.results.rec_score", "Điểm")}</th>
            {von ? (
              <>
                <th className={cx(th, "w-20 text-center")}>{t("ui.results.rec_avg", "Trung bình")}</th>
                <th className={cx(th, "w-16 text-center")}>{t("ui.results.rec_weight", "Trọng số")}</th>
                <th className={cx(th, "w-20 text-center")}>{t("ui.results.rec_group_score", "Điểm nhóm")}</th>
              </>
            ) : (
              <th className={cx(th, "w-28")}>{t("ui.results.rec_in_total", "Tính tổng")}</th>
            )}
            <th className={cx(th, "w-16 text-center")}>{t("ui.results.rec_recv_at", "Giờ nhận")}</th>
            <th className={cx(th, "w-20")}>{t("ui.results.rec_source", "Nguồn")}</th>
          </tr>
        </thead>
        <tbody>
          {von
            ? rec.groups.flatMap((g) =>
                g.seats.map((seat, i) => {
                  const j = rec.judges[seat - 1];
                  return (
                    <tr key={seat}>
                      <td className={td}>{i === 0 ? g.label : ""}</td>
                      <td className={cx(td, "text-center")}>{seat}</td>
                      <td className={td}>{j?.name || ""}</td>
                      <td className={cx(td, "text-center tabular-nums")}>{j?.score !== null && j?.score !== undefined ? Number(j.score).toFixed(2) : "—"}</td>
                      <td className={cx(td, "text-center tabular-nums")}>{i === 0 && g.avg !== null ? g.avg.toFixed(2) : ""}</td>
                      <td className={cx(td, "text-center")}>{i === 0 ? `${Math.round(g.weight * 100)}%` : ""}</td>
                      <td className={cx(td, "text-center tabular-nums")}>{i === 0 && g.weighted !== null ? g.weighted.toFixed(3) : ""}</td>
                      <RecvCells t={t} j={j} />
                    </tr>
                  );
                })
              )
            : rec.judges.map((j) => (
                <tr key={j.seat}>
                  <td className={cx(td, "text-center")}>{j.seat}</td>
                  <td className={td}>{j.name}</td>
                  <td className={cx(td, "text-center tabular-nums font-semibold", j.dropped && "font-normal text-slate-500 line-through")}>{fmtScore(j.score)}</td>
                  <td className={cx(td, j.dropped && "text-slate-500")}>{dropLabel(t, j.dropped)}</td>
                  <RecvCells t={t} j={j} />
                </tr>
              ))}
          <tr className="font-semibold">
            {von && <td className={td}>{t("ui.results.col_total", "Tổng")}</td>}
            <td className={td} />
            <td className={td}>{totalLabel}</td>
            {von ? (
              <>
                <td className={td} />
                <td className={td} />
                <td className={td} />
                <td className={cx(td, "text-center tabular-nums")}>{rec.total !== null ? Number(rec.total).toFixed(2) : "—"}</td>
              </>
            ) : (
              <>
                <td className={cx(td, "text-center tabular-nums")}>{fmtScore(rec.total)}</td>
                <td className={td} />
              </>
            )}
            <td className={td} />
            <td className={td} />
          </tr>
        </tbody>
      </table>
      <div className="mt-5 grid grid-cols-2 gap-4">
        <Box title={t("ui.results.rec_result", "Kết quả")} testid="results-record-result">
          <div className="text-[14px] font-semibold">
            {t("ui.results.rec_points_rank", { s: von && rec.total !== null ? Number(rec.total).toFixed(2) : fmtScore(rec.total), defaultValue: "{{s}} điểm" })}
            {rec.rank ? ` · ${t("ui.results.rec_rank", { r: rec.rank, n: rec.rankCount, defaultValue: "Hạng {{r}}/{{n}}" })}` : ""}
          </div>
          <div className="mt-1 text-[11px]">{medalLine(t, rec, d)}</div>
          {rec.savedAt && <div className="mt-1 text-[11px]">{t("ui.results.rec_saved_at", { at: fmtClock(rec.savedAt), defaultValue: "Lưu lúc {{at}}" })}</div>}
        </Box>
        <Box title={t("ui.results.rec_log", "Nhật ký lượt")}>
          <div className="text-[11px] leading-5">
            {log.length ? log.map((x, i) => <div key={i}>{x}</div>) : <span className="text-slate-500">{hasMeta ? t("ui.results.rec_log_phone", "Mọi điểm nhận từ điện thoại giám định") : t("ui.results.rec_log_none", "Máy chỉ lưu điểm cuối của lượt")}</span>}
          </div>
        </Box>
      </div>
      <p className="mt-3 text-[10.5px] text-slate-700" data-testid="results-print-note">
        {editLine(t, d)}
      </p>
      {opts.signers && <Signers t={t} list={recordSigners(t, ctx, d, rec, third)} />}
      <Footer t={t} opts={opts} code={rec.code} qrText={`DigiSports|${rec.code}|${d.name}|L${rec.turn}`} page={page} pages={pages} printedAt={printedAt} />
    </Page>
  );
}

/** Trang biên bản của một nội dung (records: kết quả API /records) */
export function recordPages({ t, d, records, ctx, opts, printedAt }) {
  const draft = d.locked ? null : t("ui.results.pr_draft", "Bản nháp · chưa chốt");
  return records.map((rec, i) => {
    const P = rec.kind === "dk" ? DkRecordPage : TurnRecordPage;
    return <P key={`rec-${d.dk_id}-${d.content ?? ""}-${rec.id}`} t={t} d={d} rec={rec} ctx={ctx} opts={opts} printedAt={printedAt} page={i + 1} pages={records.length} draft={draft} />;
  });
}

/* ------------------------------------------------------------------ */
/* R9 · Giấy chứng nhận                                                 */
/* ------------------------------------------------------------------ */

const CERT_TONE = {
  gold: { border: "#F5B700", dot: "#FBBF24" },
  silver: { border: "#9AA4B2", dot: "#B8C0CC" },
  bronze: { border: "#B87333", dot: "#C98A4B" },
};
const RANK_WORD = { 1: "Hạng nhất", 2: "Hạng nhì", 3: "Hạng ba" };
/** 2 ký tự ổn định theo tên nội dung (một sheet Quyền có thể có nhiều nội dung) */
const tag2 = (s) => {
  let h = 0;
  for (const ch of String(s || "")) h = (h * 31 + ch.charCodeAt(0)) % 1296;
  return h.toString(36).toUpperCase().padStart(2, "0");
};

/** Danh sách người / đơn vị nhận giấy chứng nhận của các nội dung */
export function certEntries(t, contents) {
  const year = new Date().getFullYear();
  const out = [];
  for (const d of contents) {
    const base = d.discipline === "dk" ? d.medals.map((m) => ({ medal: m.medal, name: m.name, unit: m.unit, rank: m.medal === "gold" ? 1 : m.medal === "silver" ? 2 : 3, total: null })) : d.rows.filter((r) => r.medal).map((r) => ({ medal: r.medal, name: d.discipline === "vonhac" ? r.medalUnit || r.name : r.name, unit: d.discipline === "vonhac" ? (r.name !== (r.medalUnit || r.name) ? r.name : "") : r.medalUnit || r.unit, rank: r.rank, total: r.total }));
    const order = { gold: 0, silver: 1, bronze: 2 };
    base
      .sort((a, b) => order[a.medal] - order[b.medal])
      .forEach((x, i) =>
        out.push({ ...x, d, no: `GCN-${year}-${String(d.dk_id).padStart(3, "0")}${d.content ? tag2(d.content) : ""}-${String(i + 1).padStart(2, "0")}`, unitCert: d.discipline === "vonhac" })
      );
  }
  return out;
}

function CertPage({ t, e, ctx, opts, printedAt }) {
  const tone = CERT_TONE[e.medal];
  const tn = ctx.tournament;
  const qr = useQr(`DigiSports|${e.no}|${e.name}|${e.d.name}|${e.medal}`);
  const at = e.d.lock?.at ? new Date(e.d.lock.at) : new Date();
  const dateLine = `${tn?.venue ? `${tn.venue}, ` : ""}${t("ui.results.cert_date", { d: at.getDate(), m: at.getMonth() + 1, y: at.getFullYear(), defaultValue: "ngày {{d}} tháng {{m}} năm {{y}}" })}`;
  const detail = [e.rank ? t(`ui.results.cert_rank_${e.rank}`, RANK_WORD[e.rank] || `Hạng ${e.rank}`) : "", e.total !== null && e.total !== undefined ? t("ui.results.cert_points", { s: fmtScore(e.total), defaultValue: "{{s}} điểm" }) : "", disciplineLabel(t, e.d.discipline)].filter(Boolean).join(" · ");
  return (
    <section className="ds-print-page ds-print-landscape relative bg-white text-slate-900" style={{ width: A4_LANDSCAPE.w, height: A4_LANDSCAPE.h, padding: 28 }} data-testid="results-cert-page">
      {!e.d.locked && <Watermark text={t("ui.results.pr_draft", "Bản nháp · chưa chốt")} />}
      <div className="flex h-full flex-col p-[6px]" style={{ border: `3px solid ${tone.border}` }}>
        <div className="flex h-full flex-col border border-slate-300 px-12 py-8">
          <div className="flex items-start justify-between gap-6">
            <div className="h-16 w-16 shrink-0">{opts.logos && ctx.logos[0] && <img src={ctx.logos[0]} alt="" className="h-16 w-16 object-contain" data-testid="results-print-logo" />}</div>
            <div className="min-w-0 text-center">
              <div className="text-[13px] text-slate-600">{t("ui.results.pr_org", "Ban tổ chức")}</div>
              <div className="text-[15px] font-semibold">{tn?.name || t("ui.results.pr_no_name", "Giải đấu")}</div>
            </div>
            <div className="h-16 w-16 shrink-0">{opts.logos && ctx.logos[1] && <img src={ctx.logos[1]} alt="" className="h-16 w-16 object-contain" data-testid="results-print-logo" />}</div>
          </div>
          <div className="mt-6 text-center">
            <div className="text-[52px] font-semibold leading-[60px]">{t("ui.results.cert_title", "Giấy chứng nhận")}</div>
            <div className="mt-2 text-[17px] text-slate-600">{e.unitCert ? t("ui.results.cert_unit", "Chứng nhận đơn vị") : t("ui.results.cert_athlete", "Chứng nhận vận động viên")}</div>
            <div className="mt-1 text-[40px] font-semibold leading-[48px]" data-testid="results-cert-name">
              {e.name}
            </div>
            {e.unit && <div className="mt-1 text-[16px] text-slate-600">{e.unit}</div>}
            <div className="mt-6 flex items-center justify-center gap-4">
              <span aria-hidden="true" className="h-14 w-14 rounded-full" style={{ background: tone.dot }} />
              <span className="text-[34px] font-semibold" data-testid="results-cert-medal">
                {t(`ui.results.cert_medal_${e.medal}`, `Huy chương ${MEDAL[e.medal].label}`)}
              </span>
            </div>
            <div className="mt-5 text-[18px]">{t("ui.results.cert_content", { c: e.d.name, defaultValue: "Nội dung {{c}}" })}</div>
            <div className="text-[13px] text-slate-600">{detail}</div>
          </div>
          <div className="mt-auto flex items-end justify-between gap-6">
            <div className="flex items-center gap-3">
              {opts.qr && qr && <img src={qr} alt="" className="h-16 w-16" />}
              <div>
                <div className="font-mono text-[11px]" data-testid="results-print-code">
                  {t("ui.results.cert_no", { no: e.no, defaultValue: "Số {{no}}" })}
                </div>
                <div className="text-[10px] text-slate-600">{t("ui.results.cert_check", "Quét mã để kiểm tra trên hệ thống")}</div>
              </div>
            </div>
            <div className="text-center">
              <div className="text-[13px] text-slate-600">{dateLine}</div>
              <div className="text-[14px] font-semibold">{t("ui.results.pr_head", "Trưởng ban tổ chức")}</div>
              <div className="text-[10px] text-slate-500">{t("ui.results.cert_sign", "(Ký tên, đóng dấu)")}</div>
              <div className="h-12" />
              <div className="min-h-5 text-[14px] font-medium">{opts.signers ? ctx.rules?.signers?.head || "" : ""}</div>
            </div>
          </div>
        </div>
      </div>
      <span className="sr-only">{printedAt}</span>
    </section>
  );
}

export function certPages({ t, contents, ctx, opts, printedAt }) {
  return certEntries(t, contents).map((e) => <CertPage key={`cert-${e.no}-${e.name}`} t={t} e={e} ctx={ctx} opts={opts} printedAt={printedAt} />);
}

