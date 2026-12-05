import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import { Btn, Card, Checkbox, Kbd, PageHeader, cx, ui } from "../../../components/ui";
import { printContext } from "../Draw/drawUtils";
import { MEDAL, RESULTS_PATH, api, disciplineLabel, errMsg, pad2 } from "./resultsUtils";
import { A4, buildPages, signerList } from "./ResultPrintPages";

/**
 * Figma R6 · In / xuất kết quả. Trái: mẫu in, phạm vi, số bản, phần kèm theo. Phải: xem trước đúng trang sẽ in.
 * In → hộp in của hệ thống; Xuất PDF (app desktop) và Xuất Excel lưu file.
 * Query: ?dk=&content= (Nội dung này) · ?scope=locked · ?template=tally&disc=
 */
const PREVIEW_SCALE = 0.62;
const OPTS_KEY = "ds.results.print";

const fileSafe = (s) => String(s || "").replace(/[\\/:*?"<>|]+/g, "-").trim().slice(0, 80);

export default function PrintCenter({ t }) {
  const { search } = useLocation();
  const q = new URLSearchParams(search);
  const ctxDk = q.get("dk") ? Number(q.get("dk")) : null;
  const ctxContent = q.get("content");
  const [template, setTemplate] = useState(q.get("template") === "tally" ? "tally" : "content");
  const [scope, setScope] = useState(ctxDk ? "this" : "locked");
  const [picked, setPicked] = useState([]);
  const [details, setDetails] = useState(null);
  const [tally, setTally] = useState(null);
  const [ctx, setCtx] = useState(null);
  const [error, setError] = useState(null);
  const [job, setJob] = useState(null); // { mode: 'print' | 'pdf' }
  const [busy, setBusy] = useState(false);
  const [opts, setOpts] = useState(() => {
    try {
      return { signers: true, qr: true, logos: true, judges: true, copies: 1, ...JSON.parse(localStorage.getItem(OPTS_KEY) || "{}") };
    } catch {
      return { signers: true, qr: true, logos: true, judges: true, copies: 1 };
    }
  });
  const setOpt = (k, v) =>
    setOpts((o) => {
      const n = { ...o, [k]: v };
      localStorage.setItem(OPTS_KEY, JSON.stringify(n));
      return n;
    });

  const load = async () => {
    try {
      setError(null);
      const [d, tl, rules, pc] = await Promise.all([api.details(), api.tally(q.get("disc")), api.rules(), printContext()]);
      setDetails(d);
      setTally(tl);
      setCtx({ ...pc, logos: pc.logos || [], rules });
    } catch (e) {
      setError(errMsg(e));
    }
  };
  useEffect(() => {
    load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const keyOf = (d) => `${d.dk_id}|${d.content ?? ""}`;
  const withRows = (details || []).filter((d) => d.total > 0);
  const lockedList = withRows.filter((d) => d.locked);
  const thisOne = ctxDk ? withRows.find((d) => d.dk_id === ctxDk && (ctxContent == null || String(d.content ?? "") === ctxContent)) : null;
  const contents = useMemo(() => {
    if (scope === "this") return thisOne ? [thisOne] : [];
    if (scope === "locked") return lockedList;
    return withRows.filter((d) => picked.includes(keyOf(d)));
  }, [scope, thisOne, details, picked]); // eslint-disable-line react-hooks/exhaustive-deps

  const pages = useMemo(() => {
    if (!ctx) return [];
    if (template === "tally") return tally ? buildPages({ t, job: { template, tally }, ctx, opts: { ...opts, copies: 1 } }) : [];
    return buildPages({ t, job: { template, contents }, ctx, opts: { ...opts, copies: 1 } });
  }, [ctx, template, tally, contents, opts, t]);
  const printPages = useMemo(
    () => (job && ctx ? buildPages({ t, job: template === "tally" ? { template, tally } : { template, contents }, ctx, opts }) : null),
    [job] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const drafts = template === "tally" ? (tally && !tally.final ? 1 : 0) : contents.filter((d) => !d.locked).length;
  const canPrint = pages.length > 0 && !busy;

  // Gắn trang in vào body rồi gọi lệnh in / xuất PDF
  useEffect(() => {
    if (!job) return undefined;
    const id = setTimeout(async () => {
      try {
        if (job.mode === "pdf" && window.electron?.printToPdf) {
          const bytes = await window.electron.printToPdf({});
          saveAs(new Blob([bytes], { type: "application/pdf" }), `${fileName()}.pdf`);
          setJob(null);
          setBusy(false);
          return;
        }
        const done = () => {
          setJob(null);
          setBusy(false);
        };
        window.addEventListener("afterprint", done, { once: true });
        window.print();
        // một số môi trường không phát afterprint (window.print bị chặn / giả lập)
        setTimeout(done, 1500);
      } catch (e) {
        setError(errMsg(e));
        setJob(null);
        setBusy(false);
      }
    }, 500);
    return () => clearTimeout(id);
  }, [job]); // eslint-disable-line react-hooks/exhaustive-deps

  const fileName = () =>
    template === "tally"
      ? fileSafe(`Tổng sắp huy chương${tally?.final ? "" : " (tạm tính)"}`)
      : fileSafe(contents.length === 1 ? `Kết quả ${contents[0].name}` : `Kết quả ${contents.length} nội dung`);

  const run = (mode) => {
    if (!canPrint) return;
    setBusy(true);
    setJob({ mode });
  };

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        run("print");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const exportExcel = async () => {
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = "DigiSports";
      const head = (ws, title, sub) => {
        ws.addRow([ctx?.tournament?.name || ""]).font = { bold: true };
        ws.addRow([title]).font = { bold: true, size: 14 };
        if (sub) ws.addRow([sub]);
        ws.addRow([]);
      };
      const used = new Set();
      const sheetName = (s) => {
        let base = fileSafe(s).replace(/[[\]]/g, "").slice(0, 28) || "Sheet";
        let n = base;
        let i = 2;
        while (used.has(n)) n = `${base.slice(0, 26)} ${i++}`;
        used.add(n);
        return n;
      };
      const medalText = (m) => (m ? t(MEDAL[m].key, MEDAL[m].label) : "");
      if (template === "tally") {
        const ws = wb.addWorksheet(sheetName("Tổng sắp"));
        head(ws, t("ui.results.pr_tally_title", "Tổng sắp huy chương toàn đoàn") + (tally.final ? "" : ` (${t("ui.results.pr_tally_temp", "tạm tính")})`), `${tally.counts.locked}/${tally.total} nội dung đã chốt`);
        ws.addRow(["Hạng", "Đơn vị", "Vàng", "Bạc", "Đồng", "Tổng"]).font = { bold: true };
        tally.rows.forEach((r) => ws.addRow([r.rank, r.unit, r.gold, r.silver, r.bronze, r.total]));
        ws.addRow(["", `Tổng cộng ${tally.rows.length} đơn vị`, tally.sum.gold, tally.sum.silver, tally.sum.bronze, tally.sum.total]).font = { bold: true };
        ws.getColumn(2).width = 36;
      } else {
        for (const d of contents) {
          const ws = wb.addWorksheet(sheetName(d.name));
          head(ws, `${t("ui.results.pr_title", { kind: disciplineLabel(t, d.discipline), defaultValue: "Kết quả nội dung thi · {{kind}}" })} – ${d.name}`, d.locked ? `Đã chốt · ${d.lock.confirmer} · ${d.lock.code}` : "Bản nháp, chưa chốt");
          if (d.discipline === "dk") {
            ws.addRow(["Huy chương", "Họ và tên", "Đơn vị"]).font = { bold: true };
            d.medals.forEach((m) => ws.addRow([medalText(m.medal), m.name, m.unit]));
            ws.addRow([]);
            ws.addRow(["Trận", "Vòng", "Giáp đỏ", "Đơn vị đỏ", "Giáp xanh", "Đơn vị xanh", "Điểm đỏ", "Điểm xanh", "Thắng"]).font = { bold: true };
            d.matches.forEach((m) =>
              ws.addRow([m.no, m.round ? d.roundNames[m.round - 1] : "", m.red.name || "", m.red.unit, m.blue.name || "", m.blue.unit, m.red.score, m.blue.score, m.winner === "red" ? "Đỏ" : m.winner === "blue" ? "Xanh" : ""])
            );
            [3, 5].forEach((c) => (ws.getColumn(c).width = 28));
          } else {
            const n = d.nJudges;
            ws.addRow(["Hạng", "Lượt", "Họ và tên", "Đơn vị", ...Array.from({ length: n }, (_, i) => `GĐ${i + 1}`), "Tổng", "Huy chương"]).font = { bold: true };
            d.rows.forEach((r) => ws.addRow([r.rank ?? "", pad2(r.turn), r.name, r.unit, ...(r.finished ? r.judges : Array(n).fill("")), r.total ?? "", medalText(r.medal)]));
            ws.getColumn(3).width = 30;
            ws.getColumn(4).width = 24;
          }
        }
      }
      const buf = await wb.xlsx.writeBuffer();
      saveAs(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${fileName()}.xlsx`);
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const saveSigner = async (k, v) => {
    try {
      const rules = await api.saveRules({ signers: { [k]: v } });
      setCtx((c) => ({ ...c, rules }));
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const templates = [
    { key: "content", title: t("ui.results.tpl_content", "Kết quả nội dung"), desc: t("ui.results.tpl_content_desc", "Bảng xếp hạng, điểm từng giám định / kết quả trận, chữ ký") },
    {
      key: "record",
      title: t("ui.results.tpl_record", "Biên bản trận / lượt"),
      desc: t("ui.results.tpl_record_desc", "In ở danh sách trận / lượt → tab Kết quả & biên bản"),
      disabled: true,
    },
    { key: "tally", title: t("ui.results.tpl_tally", "Tổng sắp huy chương"), desc: t("ui.results.tpl_tally_desc", "Theo đơn vị, chỉ nội dung đã chốt") },
    { key: "cert", title: t("ui.results.tpl_cert", "Giấy chứng nhận"), desc: t("ui.results.tpl_cert_desc", "Cho VĐV đạt huy chương · sắp có"), disabled: true },
  ];
  const signers = ctx ? signerList(t, ctx, null) : [];

  return (
    <div>
      <PageHeader
        breadcrumb={[
          { label: t("ui.results.crumb", "Kết quả & In"), to: RESULTS_PATH },
          {
            label:
              template === "tally"
                ? t("ui.results.tpl_tally", "Tổng sắp huy chương")
                : contents.length === 1
                ? `${contents[0].name} · ${contents[0].locked ? t("ui.results.crumb_locked", "đã chốt") : t("ui.results.crumb_unlocked", "chưa chốt")}`
                : t("ui.results.n_contents", { n: contents.length, defaultValue: "{{n}} nội dung" }),
          },
        ]}
        title={t("ui.results.print_title", "In / xuất kết quả")}
        actions={
          <>
            <Btn disabled={!canPrint} onClick={exportExcel} data-testid="print-excel">
              {t("ui.results.export_excel", "Xuất Excel")}
            </Btn>
            <Btn disabled={!canPrint} onClick={() => run("pdf")} data-testid="print-pdf">
              {t("ui.results.export_pdf", "Xuất PDF")}
            </Btn>
            <Btn variant="primary" disabled={!canPrint} loading={busy} onClick={() => run("print")} data-testid="print-go">
              {t("ui.results.print_go", "In")} <Kbd className="!border-white/60 !text-white">Ctrl P</Kbd>
            </Btn>
          </>
        }
      />
      {error && (
        <p role="alert" className="mb-4 text-sm text-status-danger">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
        <Card className="flex w-full shrink-0 flex-col gap-6 p-5 xl:w-[440px]">
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ws-text">{t("ui.results.tpl", "Mẫu in")}</legend>
            <div className="flex flex-col gap-2">
              {templates.map((x) => (
                <label
                  key={x.key}
                  className={cx(
                    "flex cursor-pointer items-center gap-3 rounded-[10px] border px-4 py-3",
                    template === x.key ? "border-2 border-ws-primary" : "border-ws-line",
                    x.disabled && "cursor-not-allowed opacity-50"
                  )}
                >
                  <input type="radio" name="print-template" value={x.key} checked={template === x.key} disabled={x.disabled} onChange={() => setTemplate(x.key)} className="h-4 w-4 text-ws-primary" />
                  <span className="min-w-0">
                    <span className="block text-[15px] font-medium text-ws-text">{x.title}</span>
                    <span className="block text-[13px] text-ws-muted">{x.desc}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {template === "content" && (
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-ws-text">{t("ui.results.scope", "Phạm vi")}</legend>
              <div className="flex flex-wrap gap-2" role="group">
                {[
                  thisOne && { key: "this", label: t("ui.results.scope_this", "Nội dung này") },
                  { key: "locked", label: t("ui.results.scope_locked", { n: lockedList.length, defaultValue: "Tất cả đã chốt ({{n}})" }) },
                  { key: "pick", label: t("ui.results.scope_pick", "Chọn…") },
                ]
                  .filter(Boolean)
                  .map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      aria-pressed={scope === s.key}
                      onClick={() => setScope(s.key)}
                      className={cx("rounded-lg border px-3 py-1.5 text-sm", scope === s.key ? "border-ws-subtle bg-ws-subtle font-medium text-ws-text" : "border-ws-line text-ws-text")}
                    >
                      {s.label}
                    </button>
                  ))}
              </div>
              {scope === "pick" && (
                <div className="mt-3 flex max-h-56 flex-col gap-2 overflow-auto rounded-lg border border-ws-line p-3" data-testid="print-pick">
                  {withRows.map((d) => (
                    <Checkbox
                      key={keyOf(d)}
                      id={`pick-${keyOf(d)}`}
                      checked={picked.includes(keyOf(d))}
                      onChange={(on) => setPicked((p) => (on ? [...p, keyOf(d)] : p.filter((x) => x !== keyOf(d))))}
                      label={`${d.name} · ${d.locked ? t("ui.results.crumb_locked", "đã chốt") : t("ui.results.crumb_unlocked", "chưa chốt")}`}
                    />
                  ))}
                </div>
              )}
            </fieldset>
          )}

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ws-text">{t("ui.results.paper", "Giấy và số bản")}</legend>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="mb-1 text-xs text-ws-muted">{t("ui.results.paper_size", "Khổ")}</div>
                <div className={cx(ui.input, "flex items-center")}>A4 dọc</div>
              </div>
              <div>
                <label htmlFor="print-copies" className="mb-1 block text-xs text-ws-muted">
                  {t("ui.results.copies", "Số bản")}
                </label>
                <input id="print-copies" type="number" min={1} max={10} className={ui.input} value={opts.copies} onChange={(e) => setOpt("copies", Math.max(1, Math.min(10, Number(e.target.value) || 1)))} />
              </div>
            </div>
            <p className="mt-1 text-xs text-ws-muted">{t("ui.results.printer_note", "Chọn máy in trong hộp in của hệ thống.")}</p>
          </fieldset>

          <fieldset className="flex flex-col gap-2.5">
            <legend className="mb-2 text-sm font-medium text-ws-text">{t("ui.results.include", "Kèm theo")}</legend>
            <Checkbox id="print-signers" checked={opts.signers} onChange={(v) => setOpt("signers", v)} label={t("ui.results.inc_signers", "Khối chữ ký: Thư ký, Tổng trọng tài, Trưởng BTC")} />
            {opts.signers && ctx && (
              <div className="ml-8 grid grid-cols-1 gap-2">
                {[
                  ["secretary", signers[0].role],
                  ["referee", signers[1].role],
                  ["head", signers[2].role],
                ].map(([k, role]) => (
                  <label key={k} className="flex items-center gap-2 text-sm">
                    <span className="w-36 shrink-0 text-ws-muted">{role}</span>
                    <input
                      id={`print-signer-${k}`}
                      className={cx(ui.input, "h-9")}
                      defaultValue={ctx.rules?.signers?.[k] || ""}
                      placeholder={k === "referee" ? t("ui.results.signer_ref_ph", "Mặc định: người xác nhận khi chốt") : t("ui.results.signer_ph", "Họ tên")}
                      onBlur={(e) => e.target.value.trim() !== (ctx.rules?.signers?.[k] || "") && saveSigner(k, e.target.value)}
                    />
                  </label>
                ))}
              </div>
            )}
            <Checkbox id="print-qr" checked={opts.qr} onChange={(v) => setOpt("qr", v)} label={t("ui.results.inc_qr", "Mã xác thực và QR ở chân trang")} />
            <Checkbox id="print-logos" checked={opts.logos} onChange={(v) => setOpt("logos", v)} label={t("ui.results.inc_logos", "Logo giải và logo BTC")} />
            {template === "content" && <Checkbox id="print-judges" checked={opts.judges} onChange={(v) => setOpt("judges", v)} label={t("ui.results.inc_judges", "Điểm từng giám định")} />}
          </fieldset>
        </Card>

        <div className="min-w-0 flex-1 rounded-xl bg-ws-subtle p-6">
          <p className="mb-3 text-center text-sm text-ws-muted" data-testid="print-preview-info">
            {pages.length
              ? t("ui.results.preview_n", { n: pages.length * (Number(opts.copies) || 1), defaultValue: "Xem trước · {{n}} trang" })
              : t("ui.results.preview_empty", "Chưa có trang để in – chọn nội dung")}
            {drafts > 0 && ` · ${t("ui.results.preview_drafts", { n: drafts, defaultValue: "{{n}} bản nháp (chưa chốt)" })}`}
          </p>
          <div className="ds-print-preview mx-auto flex flex-col items-center gap-4" data-testid="print-preview">
            {pages.map((p, i) => (
              <div key={i} className="overflow-hidden bg-white shadow-lg" style={{ width: A4.w * PREVIEW_SCALE, height: A4.h * PREVIEW_SCALE }}>
                <div style={{ transform: `scale(${PREVIEW_SCALE})`, transformOrigin: "top left", width: A4.w }}>{p}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {printPages &&
        createPortal(
          <div className="ds-print-root" data-testid="results-print">
            <style>{`@media print { @page { size: A4 portrait; margin: 0; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
            {printPages}
          </div>,
          document.body
        )}
    </div>
  );
}
