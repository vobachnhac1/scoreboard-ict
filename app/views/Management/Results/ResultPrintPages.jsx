import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { cx } from "../../../components/ui";
import { courtPendingNote } from "./CourtGapBanner";
import { MEDAL, disciplineLabel, fmtDate, fmtDateTime, fmtLockTime, fmtScore, formulaNote, pad2, ruleShort } from "./resultsUtils";

/**
 * Mẫu in Kết quả & In – giấy trắng mực đen, không phụ thuộc chế độ sáng / tối của app.
 *   R7  · Kết quả nội dung (A4 dọc): Quyền / Võ nhạc – bảng xếp hạng đủ điểm từng giám định; Đối kháng – huy chương + kết quả từng trận
 *   R10 · Tổng sắp huy chương (A4 dọc), R10b · bản tạm tính khi còn nội dung chưa chốt (dấu chìm, không chữ ký)
 * Nội dung chưa chốt in kèm dấu chìm "Bản nháp · chưa chốt" chéo trang.
 * opts: { signers, qr, logos, judges, copies }  ·  ctx: { tournament, logos[], rules }
 */
export const A4 = { w: 794, h: 1123 };

export function useQr(text) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(text, { margin: 0, width: 160 })
      .then((u) => alive && setSrc(u))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [text]);
  return src;
}

export const tournamentDates = (tn) => {
  const f = (v) => {
    if (!v) return "";
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("vi-VN");
  };
  const a = f(tn?.starts_at);
  const b = f(tn?.ends_at);
  return a && b && a !== b ? `${a} – ${b}` : a || b;
};

export function Header({ t, ctx, opts }) {
  const tn = ctx.tournament;
  return (
    <div className="flex items-center gap-3">
      {opts.logos &&
        ctx.logos.map((src, i) => <img key={i} src={src} alt="" className="h-[56px] w-[56px] shrink-0 object-contain" data-testid="results-print-logo" />)}
      <div className="min-w-0">
        <div className="text-[11px] leading-4 text-slate-600">{t("ui.results.pr_org", "Ban tổ chức")}</div>
        <div className="text-[15px] font-semibold leading-5 text-slate-900">{tn?.name || t("ui.results.pr_no_name", "Giải đấu")}</div>
        {(tn?.venue || tournamentDates(tn)) && <div className="text-[11px] leading-4 text-slate-600">{[tn?.venue, tournamentDates(tn)].filter(Boolean).join(" · ")}</div>}
      </div>
    </div>
  );
}

export function Signers({ t, list }) {
  return (
    <div className="mt-6 grid grid-cols-3 gap-6 text-center" data-testid="results-print-signers">
      {list.map((s) => (
        <div key={s.role} className="flex flex-col items-center">
          <div className="text-[12px] font-semibold text-slate-900">{s.role}</div>
          <div className="text-[10px] text-slate-500">{t("ui.results.pr_sign", "(Ký, ghi rõ họ tên)")}</div>
          <div className="h-14" />
          <div className="min-h-4 text-[12px] font-medium text-slate-900">{s.name || ""}</div>
        </div>
      ))}
    </div>
  );
}

export function Footer({ t, opts, code, qrText, page, pages, printedAt }) {
  const qr = useQr(qrText);
  return (
    <div className="mt-auto flex items-end gap-4 border-t border-slate-300 pt-3">
      {opts.qr && (
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {qr && <img src={qr} alt="" className="h-[56px] w-[56px] shrink-0" />}
          <div className="min-w-0">
            <div className="font-mono text-[10px] text-slate-900" data-testid="results-print-code">
              {t("ui.results.pr_verify", { code, defaultValue: "Mã xác thực {{code}}" })}
            </div>
            <div className="text-[9px] text-slate-600">
              {t("ui.results.pr_from", { at: printedAt, defaultValue: "In lúc {{at}} từ DigiSports · quét mã để đối chiếu với dữ liệu trên máy chấm điểm" })}
            </div>
          </div>
        </div>
      )}
      <div className="ml-auto shrink-0 text-[10px] text-slate-600">{t("ui.results.pr_page", { a: page, b: pages, defaultValue: "Trang {{a}}/{{b}}" })}</div>
    </div>
  );
}

export function Watermark({ text }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden" data-testid="results-print-draft">
      <div className="-rotate-[35deg] whitespace-nowrap text-[64px] font-bold uppercase tracking-wider text-slate-900/[0.08]">{text}</div>
    </div>
  );
}

export const Page = ({ children, draft, testid }) => (
  <section className="ds-print-page relative flex flex-col bg-white px-[72px] py-[56px] text-slate-900" style={{ width: A4.w, height: A4.h }} data-testid={testid}>
    {draft && <Watermark text={draft} />}
    {children}
  </section>
);

export const Info = ({ rows }) => (
  <div className="mt-4 grid grid-cols-2 gap-x-10 gap-y-1 text-[12px]">
    {rows.map(([k, v]) => (
      <div key={k} className="flex gap-3">
        <span className="w-24 shrink-0 text-slate-500">{k}</span>
        <span className="min-w-0 font-medium text-slate-900">{v}</span>
      </div>
    ))}
  </div>
);

export const th = "border border-slate-400 bg-slate-100 px-2 py-1.5 text-left text-[10.5px] font-semibold";
export const td = "border border-slate-300 px-2 py-1.5 text-[11px]";

const chunk = (arr, first, rest) => {
  const out = [arr.slice(0, first)];
  for (let i = first; i < arr.length; i += rest) out.push(arr.slice(i, i + rest));
  return out;
};

const medalText = (t, m) => (m ? t(MEDAL[m].key, MEDAL[m].label) : "");

/** Người ký: Thư ký · Tổng trọng tài (người xác nhận khi chốt) · Trưởng ban tổ chức */
export const signerList = (t, ctx, d) => [
  { role: t("ui.results.pr_secretary", "Thư ký"), name: ctx.rules?.signers?.secretary },
  { role: t("ui.results.pr_referee", "Tổng trọng tài"), name: d?.lock?.confirmer || ctx.rules?.signers?.referee },
  { role: t("ui.results.pr_head", "Trưởng ban tổ chức"), name: ctx.rules?.signers?.head },
];

export function statusLine(t, d) {
  if (d.courtPending?.length) return courtPendingNote(t, d.courtPending);
  if (!d.locked) return t("ui.results.pr_draft_status", "Bản nháp, chưa chốt");
  const s = t("ui.results.pr_locked", { at: fmtLockTime(d.lock.at), by: d.lock.confirmer, defaultValue: "Đã chốt {{at}} · {{by}}" });
  return d.editedAfterLock ? `${s} · ${t("ui.results.pr_edited", { n: d.unlocks.length, defaultValue: "Đã sửa sau khi chốt ({{n}} lần mở khoá)" })}` : s;
}

/** R7 · Kết quả nội dung – trả về mảng trang */
export function contentPages({ t, d, ctx, opts, printedAt }) {
  // R6b: còn kết quả chưa về từ sân khác → "Tạm tính", không khối chữ ký
  const pendingCourt = d.courtPending?.length > 0;
  const draft = pendingCourt ? t("ui.results.pr_court_draft", "Tạm tính") : d.locked ? null : t("ui.results.pr_draft", "Bản nháp · chưa chốt");
  const kind = d.discipline;
  const code = d.code;
  const qrText = `DigiSports|${code}|${d.name}|${d.locked ? d.lock.at : "draft"}`;
  const title = t("ui.results.pr_title", { kind: disciplineLabel(t, kind), defaultValue: "Kết quả nội dung thi · {{kind}}" });
  const signers = opts.signers && !pendingCourt ? <Signers t={t} list={signerList(t, ctx, d)} /> : null;

  if (kind === "dk") {
    const order = { gold: 0, silver: 1, bronze: 2 };
    const medals = d.medals.slice().sort((a, b) => order[a.medal] - order[b.medal]);
    const groups = chunk(d.matches, 16, 30);
    return groups.map((ms, gi) => (
      <Page key={`${d.dk_id}-${gi}`} draft={draft} testid="results-print-page">
        <Header t={t} ctx={ctx} opts={opts} />
        {gi === 0 && (
          <>
            <h1 className="mt-5 text-center text-[22px] font-semibold">{title}</h1>
            <Info
              rows={[
                [t("ui.results.pr_content", "Nội dung"), d.name],
                [t("ui.results.pr_matches", "Số trận"), `${d.done}/${d.total}`],
                [t("ui.results.pr_date", "Ngày thi"), fmtDate(d.lastAt) || "—"],
                [t("ui.results.pr_status", "Trạng thái"), statusLine(t, d)],
              ]}
            />
            <h2 className="mb-1.5 mt-5 text-[13px] font-semibold">{t("ui.results.pr_medals", "Huy chương")}</h2>
            <table className="w-full border-collapse" data-testid="results-print-medals">
              <thead>
                <tr>
                  <th className={cx(th, "w-24")}>{t("ui.results.pr_col_medal", "Huy chương")}</th>
                  <th className={th}>{t("ui.results.pr_col_name", "Họ và tên")}</th>
                  <th className={th}>{t("ui.results.pr_col_unit", "Đơn vị")}</th>
                </tr>
              </thead>
              <tbody>
                {medals.map((m) => (
                  <tr key={`${m.medal}-${m.name}`}>
                    <td className={td}>{medalText(t, m.medal)}</td>
                    <td className={cx(td, "font-medium")}>{m.name}</td>
                    <td className={td}>{m.unit}</td>
                  </tr>
                ))}
                {!medals.length && (
                  <tr>
                    <td className={td} colSpan={3}>
                      —
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </>
        )}
        <h2 className="mb-1.5 mt-5 text-[13px] font-semibold">{t("ui.results.pr_match_results", "Kết quả các trận")}</h2>
        <table className="w-full border-collapse" data-testid="results-print-table">
          <thead>
            <tr>
              <th className={cx(th, "w-12")}>{t("ui.results.pr_col_match", "Trận")}</th>
              <th className={cx(th, "w-20")}>{t("ui.results.pr_col_round", "Vòng")}</th>
              <th className={th}>{t("ui.results.pr_col_red", "Giáp đỏ")}</th>
              <th className={th}>{t("ui.results.pr_col_blue", "Giáp xanh")}</th>
              <th className={cx(th, "w-16 text-center")}>{t("ui.results.pr_col_score", "Tỷ số")}</th>
              <th className={cx(th, "w-14")}>{t("ui.results.pr_col_winner", "Thắng")}</th>
            </tr>
          </thead>
          <tbody>
            {ms.map((m) => (
              <tr key={m.no}>
                <td className={cx(td, "tabular-nums")}>{m.no}</td>
                <td className={td}>{m.round ? d.roundNames[m.round - 1] : ""}</td>
                <td className={cx(td, m.winner === "red" && "font-semibold")}>
                  {m.red.name || "—"}
                  {m.red.unit && <span className="font-normal text-slate-500"> · {m.red.unit}</span>}
                </td>
                <td className={cx(td, m.winner === "blue" && "font-semibold")}>
                  {m.blue.name || "—"}
                  {m.blue.unit && <span className="font-normal text-slate-500"> · {m.blue.unit}</span>}
                </td>
                <td className={cx(td, "text-center tabular-nums")}>{m.red.score != null || m.blue.score != null ? `${m.red.score ?? 0} – ${m.blue.score ?? 0}` : ""}</td>
                <td className={td}>{m.winner === "red" ? t("ui.results.pr_red", "Đỏ") : m.winner === "blue" ? t("ui.results.pr_blue", "Xanh") : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {gi === groups.length - 1 && (
          <>
            <p className="mt-3 text-[11px] text-slate-700">{d.bronze?.count === 1
                ? d.bronze.by === "match"
                  ? t("ui.results.pr_dk_note_third", { n: d.bronze.thirdNo, defaultValue: "Ghi chú: Vàng – thắng chung kết; Bạc – thua chung kết; Đồng – thắng trận tranh hạng ba (trận {{n}}). Giải trao 1 HCĐ." })
                  : t("ui.results.pr_dk_note_one", "Ghi chú: Vàng – thắng chung kết; Bạc – thua chung kết; Đồng – Tổng trọng tài chọn một trong hai VĐV thua bán kết. Giải trao 1 HCĐ.")
                : t("ui.results.pr_dk_note", "Ghi chú: Vàng – thắng chung kết; Bạc – thua chung kết; Đồng – hai VĐV thua bán kết (đồng hạng ba).")}</p>
            {signers}
          </>
        )}
        <Footer t={t} opts={opts} code={code} qrText={qrText} page={gi + 1} pages={groups.length} printedAt={printedAt} />
      </Page>
    ));
  }

  const n = d.nJudges;
  const judges = opts.judges ? Array.from({ length: n }, (_, i) => i) : [];
  const groups = chunk(d.rows, 18, 30);
  const tieNotes = d.ties
    .filter((x) => x.resolved)
    .map((x) =>
      t("ui.results.pr_tie", {
        turns: x.turns.map(pad2).join(` ${t("ui.results.and", "và")} `),
        total: fmtScore(x.total),
        rule: x.rule === "referee" ? t("ui.results.rs_referee", "Tổng trọng tài quyết") : `${t("ui.results.pr_rule_n", { idx: (d.rules || []).indexOf(x.rule) + 2, defaultValue: "quy tắc phụ {{idx}}" })} (${ruleShort(t, kind, x.rule, n)}${x.values ? `: ${x.values.map(fmtScore).join(" > ")}` : ""})`,
        defaultValue: "Lượt {{turns}} cùng {{total}} điểm, xếp theo {{rule}}.",
      })
    );
  return groups.map((rows, gi) => (
    <Page key={`${d.dk_id}-${d.content}-${gi}`} draft={draft} testid="results-print-page">
      <Header t={t} ctx={ctx} opts={opts} />
      {gi === 0 && (
        <>
          <h1 className="mt-5 text-center text-[22px] font-semibold">{title}</h1>
          <Info
            rows={[
              [t("ui.results.pr_content", "Nội dung"), d.name],
              [t("ui.results.pr_scoring", "Chấm điểm"), t("ui.results.pr_n_judges", { n, defaultValue: "{{n}} giám định" })],
              [t("ui.results.pr_date", "Ngày thi"), fmtDate(d.lastAt) || "—"],
              [t("ui.results.pr_formula", "Cách tính"), kind === "vonhac" ? t("ui.results.pr_formula_von", "Trọng số 30/30/30/10") : n === 3 ? t("ui.results.pr_formula_q3", "Cộng 3 điểm") : t("ui.results.pr_formula_q5", "Cộng 3 điểm giữa")],
              [t("ui.results.pr_turns", "Số lượt"), `${d.finished}/${d.total}`],
              [t("ui.results.pr_status", "Trạng thái"), statusLine(t, d)],
            ]}
          />
        </>
      )}
      <table className="mt-5 w-full border-collapse" data-testid="results-print-table">
        <thead>
          <tr>
            <th className={cx(th, "w-11 text-center")}>{t("ui.results.col_rank", "Hạng")}</th>
            <th className={cx(th, "w-11 text-center")}>{t("ui.results.col_turn", "Lượt")}</th>
            <th className={th}>{kind === "vonhac" ? t("ui.results.col_team", "Đội / bài") : t("ui.results.pr_col_name", "Họ và tên")}</th>
            <th className={th}>{t("ui.results.pr_col_unit", "Đơn vị")}</th>
            {judges.map((i) => (
              <th key={i} className={cx(th, "w-10 text-center")}>
                {kind === "vonhac" && i === 6 ? "TTT" : `GĐ${i + 1}`}
              </th>
            ))}
            <th className={cx(th, "w-12 text-center")}>{t("ui.results.col_total", "Tổng")}</th>
            <th className={cx(th, "w-12")}>HC</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className={cx(td, "text-center")}>{r.rank ?? ""}</td>
              <td className={cx(td, "text-center tabular-nums")}>{pad2(r.turn)}</td>
              <td className={td}>{r.name}</td>
              <td className={td}>{r.unit}</td>
              {judges.map((i) => (
                <td key={i} className={cx(td, "text-center tabular-nums")}>
                  {r.finished ? fmtScore(r.judges[i]) : ""}
                </td>
              ))}
              <td className={cx(td, "text-center font-semibold")}>{r.total != null ? fmtScore(r.total) : ""}</td>
              <td className={td}>{medalText(t, r.medal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {gi === groups.length - 1 && (
        <>
          <p className="mt-3 text-[11px] leading-4 text-slate-700" data-testid="results-print-note">
            {t("ui.results.pr_note", "Ghi chú:")} {formulaNote(t, kind, n)}. {tieNotes.join(" ")}
          </p>
          {signers}
        </>
      )}
      <Footer t={t} opts={opts} code={code} qrText={qrText} page={gi + 1} pages={groups.length} printedAt={printedAt} />
    </Page>
  ));
}

/** R10 / R10b · Tổng sắp huy chương */
export function tallyPages({ t, tally, ctx, opts, printedAt }) {
  const draft = tally.courtGaps?.courts?.length
    ? t("ui.results.pr_court_draft", "Tạm tính")
    : tally.final
    ? null
    : t("ui.results.pr_provisional", "Bản nháp · tạm tính");
  const groups = chunk(tally.rows, 22, 34);
  const discNames = { dk: t("ui.competition.kind_dk", "Đối kháng"), quyen: t("ui.results.pr_quyen", "Quyền thuật"), vonhac: t("ui.competition.kind_vonhac", "Võ nhạc") };
  const qrText = `DigiSports|${tally.code}|${tally.counts.locked}/${tally.total}`;
  return groups.map((rows, gi) => (
    <Page key={`tally-${gi}`} draft={draft} testid="results-print-page">
      <Header t={t} ctx={ctx} opts={opts} />
      {gi === 0 && (
        <>
          <h1 className="mt-5 text-center text-[22px] font-semibold">
            {t("ui.results.pr_tally_title", "Tổng sắp huy chương toàn đoàn")}
            {!tally.final && ` (${t("ui.results.pr_tally_temp", "tạm tính")})`}
          </h1>
          <p className="mt-1 text-center text-[12px] text-slate-600">
            {t("ui.results.pr_tally_sub", {
              at: printedAt,
              a: tally.counts.locked,
              b: tally.total,
              defaultValue: "Tính đến {{at}} · {{a}}/{{b}} nội dung đã chốt",
            })}
          </p>
        </>
      )}
      <table className="mt-5 w-full border-collapse" data-testid="results-print-table">
        <thead>
          <tr>
            <th className={cx(th, "w-12 text-center")}>{t("ui.results.col_rank", "Hạng")}</th>
            <th className={th}>{t("ui.results.pr_col_unit", "Đơn vị")}</th>
            {["gold", "silver", "bronze"].map((k) => (
              <th key={k} className={cx(th, "w-20 text-center")}>
                {t(MEDAL[k].key, MEDAL[k].label)}
              </th>
            ))}
            <th className={cx(th, "w-20 text-center")}>{t("ui.results.col_sum", "Tổng")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.unit}>
              <td className={cx(td, "text-center")}>{r.rank}</td>
              <td className={td}>{r.unit}</td>
              <td className={cx(td, "text-center")}>{r.gold}</td>
              <td className={cx(td, "text-center")}>{r.silver}</td>
              <td className={cx(td, "text-center")}>{r.bronze}</td>
              <td className={cx(td, "text-center font-semibold")}>{r.total}</td>
            </tr>
          ))}
          {gi === groups.length - 1 && (
            <tr>
              <td className={td} />
              <td className={cx(td, "font-semibold")}>{t("ui.results.pr_sum_units", { n: tally.rows.length, defaultValue: "Tổng cộng {{n}} đơn vị" })}</td>
              <td className={cx(td, "text-center font-semibold")}>{tally.sum.gold}</td>
              <td className={cx(td, "text-center font-semibold")}>{tally.sum.silver}</td>
              <td className={cx(td, "text-center font-semibold")}>{tally.sum.bronze}</td>
              <td className={cx(td, "text-center font-semibold")}>{tally.sum.total}</td>
            </tr>
          )}
        </tbody>
      </table>
      {gi === groups.length - 1 && (
        <>
          <h2 className="mb-1.5 mt-6 text-[13px] font-semibold">{t("ui.results.pr_by_disc", "Phân bổ theo môn")}</h2>
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>{t("ui.results.col_disc", "Môn")}</th>
                <th className={cx(th, "w-20 text-center")}>{t("ui.results.pr_contents", "Nội dung")}</th>
                {["gold", "silver", "bronze"].map((k) => (
                  <th key={k} className={cx(th, "w-20 text-center")}>
                    {t(MEDAL[k].key, MEDAL[k].label)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {["dk", "quyen", "vonhac"].map((k) => (
                <tr key={k}>
                  <td className={td}>{discNames[k]}</td>
                  <td className={cx(td, "text-center")}>{tally.byDiscipline[k].contents}</td>
                  <td className={cx(td, "text-center")}>{tally.byDiscipline[k].gold}</td>
                  <td className={cx(td, "text-center")}>{tally.byDiscipline[k].silver}</td>
                  <td className={cx(td, "text-center")}>{tally.byDiscipline[k].bronze}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-[11px] text-slate-700">
            {tally.order === "total"
              ? t("ui.results.pr_order_total", "Xếp theo tổng số huy chương, nếu bằng thì xét Vàng, Bạc, Đồng (theo điều lệ giải).")
              : t("ui.results.pr_order_gold", "Xếp theo số Huy chương Vàng, nếu bằng thì xét Bạc, rồi Đồng (theo điều lệ giải).")}{" "}
            {t("ui.results.pr_tally_dk", "Đối kháng trao 2 Huy chương Đồng mỗi hạng cân. Chỉ tính nội dung đã chốt.")}
          </p>
          {opts.signers && tally.final && <Signers t={t} list={signerList(t, ctx, null).map((s, i) => (i === 0 ? { ...s, role: t("ui.results.pr_secretary_g", "Thư ký giải") } : s))} />}
        </>
      )}
      <Footer t={t} opts={opts} code={tally.code} qrText={qrText} page={gi + 1} pages={groups.length} printedAt={printedAt} />
    </Page>
  ));
}

/** Toàn bộ trang của một lệnh in (lặp theo số bản) */
export function buildPages({ t, job, ctx, opts }) {
  const printedAt = fmtDateTime();
  const one =
    job.template === "tally"
      ? tallyPages({ t, tally: job.tally, ctx, opts, printedAt })
      : job.contents.flatMap((d) => contentPages({ t, d, ctx, opts, printedAt }));
  const copies = Math.max(1, Math.min(10, Number(opts.copies) || 1));
  return Array.from({ length: copies }, (_, c) => one.map((p) => React.cloneElement(p, { key: `${c}-${p.key}` }))).flat();
}
