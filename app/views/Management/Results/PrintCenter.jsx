import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import { Btn, Card, Checkbox, Kbd, PageHeader, WithReason, cx, ui } from "../../../components/ui";
import ResultStatus from "./ResultStatus";
import { printContext } from "../Draw/drawUtils";
import { MEDAL, RESULTS_PATH, api, disciplineLabel, errMsg, fmtClock, fmtDateTime, pad2 } from "./resultsUtils";
import CourtGapBanner from "./CourtGapBanner";
import { A4, buildPages, signerList } from "./ResultPrintPages";
import { A4_LANDSCAPE, certEntries, certPages, recordPages } from "./ResultRecordPages";
import { recordPagesA5 } from "./ResultRecordA5";
import { A5 } from "./PrintA5";

/**
 * Figma R6 · In / xuất kết quả. Trái: mẫu in, phạm vi, số bản, phần kèm theo. Phải: xem trước đúng trang sẽ in.
 * In → hộp in của hệ thống; Xuất PDF (app desktop) và Xuất Excel lưu file.
 * Query: ?dk=&content= (Nội dung này) · ?scope=locked · ?template=tally&disc= · ?template=record&match= (một trận / lượt) · ?template=cert
 * Khổ giấy: biên bản nhớ riêng (opts.recordPaper, mặc định A5 – trang dựng đúng khổ A5, ResultRecordA5.jsx);
 * các mẫu khác dùng opts.paper (mặc định A4; chọn A5 thì trang A4 thu theo tỉ lệ 1/√2 như trước).
 */
const PREVIEW_SCALE = 0.62;
const OPTS_KEY = "ds.results.print";

/** Trang của một lệnh in: biên bản / giấy chứng nhận dựng ở đây, mẫu còn lại ở buildPages */
function buildAll({ t, job, ctx, opts }) {
  if (job.template !== "record" && job.template !== "cert") return buildPages({ t, job, ctx, opts });
  const printedAt = fmtDateTime();
  const one =
    job.template === "cert"
      ? certPages({ t, contents: job.contents, ctx, opts, printedAt })
      : job.contents.flatMap((d) => (job.a5 ? recordPagesA5 : recordPages)({ t, d, records: job.records[job.recKey(d)] || [], ctx, opts, printedAt }));
  const copies = Math.max(1, Math.min(10, Number(opts.copies) || 1));
  return Array.from({ length: copies }, (_, c) => one.map((p) => React.cloneElement(p, { key: `${c}-${p.key}` }))).flat();
}

const fileSafe = (s) => String(s || "").replace(/[\\/:*?"<>|]+/g, "-").trim().slice(0, 80);

export default function PrintCenter({ t }) {
  const { search } = useLocation();
  const navigate = useNavigate();
  // Chuẩn ERP: khung xem trước co theo chiều ngang còn lại (trang A4 ngang không tràn ở 1366px)
  const previewRef = useRef(null);
  const [previewW, setPreviewW] = useState(0);
  useLayoutEffect(() => {
    const el = previewRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setPreviewW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const q = new URLSearchParams(search);
  const ctxDk = q.get("dk") ? Number(q.get("dk")) : null;
  const ctxContent = q.get("content");
  const ctxMatch = q.get("match") ? Number(q.get("match")) : null;
  const [template, setTemplate] = useState(["tally", "record", "cert"].includes(q.get("template")) ? q.get("template") : "content");
  const [records, setRecords] = useState({}); // key nội dung (#trận) → biên bản (R8 · R11 · R12)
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
  const recKey = (d) => `${keyOf(d)}${scope === "this" && ctxMatch ? `#${ctxMatch}` : ""}`;
  const withRows = (details || []).filter((d) => d.total > 0);
  const lockedList = withRows.filter((d) => d.locked);
  const thisOne = ctxDk ? withRows.find((d) => d.dk_id === ctxDk && (ctxContent == null || String(d.content ?? "") === ctxContent)) : null;
  const contents = useMemo(() => {
    if (scope === "this") return thisOne ? [thisOne] : [];
    if (scope === "locked") return lockedList;
    return withRows.filter((d) => picked.includes(keyOf(d)));
  }, [scope, thisOne, details, picked]); // eslint-disable-line react-hooks/exhaustive-deps

  // Biên bản: tải theo từng nội dung trong phạm vi (một trận / lượt khi mở từ R2 / R3 với ?match=)
  useEffect(() => {
    if (template !== "record") return;
    const need = contents.filter((d) => !records[recKey(d)]);
    if (!need.length) return;
    let alive = true;
    Promise.all(need.map((d) => api.records(d.dk_id, d.content, scope === "this" ? ctxMatch : null).then((r) => [recKey(d), r.records])))
      .then((list) => alive && setRecords((m) => ({ ...m, ...Object.fromEntries(list) })))
      .catch((e) => alive && setError(errMsg(e)));
    return () => {
      alive = false;
    };
  }, [template, contents, scope]); // eslint-disable-line react-hooks/exhaustive-deps

  // Khổ giấy: biên bản mặc định A5 (dựng đúng khổ), mẫu khác mặc định A4
  const paperKey = template === "record" ? "recordPaper" : "paper";
  const a5 = (opts[paperKey] || (template === "record" ? "A5" : "A4")) === "A5";
  const a5Native = a5 && template === "record";
  const jobOf = () => (template === "tally" ? { template, tally } : { template, contents, records, recKey, a5: a5Native });
  const pages = useMemo(() => {
    if (!ctx) return [];
    if (template === "tally") return tally ? buildAll({ t, job: jobOf(), ctx, opts: { ...opts, copies: 1 } }) : [];
    return buildAll({ t, job: jobOf(), ctx, opts: { ...opts, copies: 1 } });
  }, [ctx, template, tally, contents, records, opts, a5Native, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const printPages = useMemo(
    () => (job && ctx ? buildAll({ t, job: jobOf(), ctx, opts }) : null),
    [job] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const landscape = template === "cert";
  const paper = landscape ? A4_LANDSCAPE : a5Native ? A5 : A4;
  // Biên bản A5: trang đúng khổ A5, không thu nhỏ. Mẫu khác ở khổ A5: trang dựng theo A4 rồi thu theo tỉ lệ A5/A4 (1/√2)
  const zoom = a5 && !a5Native ? Math.SQRT1_2 : 1;
  const drafts = template === "tally" ? (tally && !tally.final ? 1 : 0) : contents.filter((d) => !d.locked).length;
  const canPrint = pages.length > 0 && !busy;
  const printBlock = !pages.length
    ? template !== "tally" && scope === "pick" && !picked.length
      ? t("ui.results.print_need_pick", "Chọn ít nhất một nội dung ở mục Phạm vi")
      : template !== "tally" && scope === "locked" && !lockedList.length
      ? t("ui.results.print_none_locked", "Chưa có nội dung nào đã chốt – chọn “Nội dung này” hoặc “Chọn…” để in bản nháp")
      : t("ui.results.preview_empty", "Chưa có trang để in – chọn nội dung")
    : null;
  // Biên bản A5 xem trước tới 100% (đúng cỡ giấy ở 96 dpi) để đọc được; mẫu khác giữ tỉ lệ cũ
  const maxScale = a5Native ? 1 : PREVIEW_SCALE;
  const scale = Math.min(maxScale, previewW ? (previewW - 8) / (paper.w * zoom) : maxScale);
  // Thiếu dữ liệu cho bản in → báo trước khi in (logo, tên người ký, nội dung chưa chốt)
  const signerNames = ctx?.rules?.signers || {};
  const missingSigners = opts.signers && ctx && template !== "tally" && template !== "cert"
    ? [!signerNames.secretary && t("ui.results.pr_secretary", "Thư ký"), !signerNames.head && t("ui.results.pr_head", "Trưởng ban tổ chức")].filter(Boolean)
    : [];

  // Gắn trang in vào body rồi gọi lệnh in / xuất PDF
  useEffect(() => {
    if (!job) return undefined;
    const id = setTimeout(async () => {
      try {
        if (job.mode === "pdf" && window.electron?.printToPdf) {
          const bytes = await window.electron.printToPdf({ landscape, pageSize: a5 ? "A5" : "A4" });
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

  const fileName = () => {
    if (template === "tally") return fileSafe(`Tổng sắp huy chương${tally?.final ? "" : " (tạm tính)"}`);
    const what = template === "record" ? "Biên bản" : template === "cert" ? "Giấy chứng nhận" : "Kết quả";
    return fileSafe(contents.length === 1 ? `${what} ${contents[0].name}` : `${what} ${contents.length} nội dung`);
  };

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
      } else if (template === "cert") {
        const ws = wb.addWorksheet(sheetName("Giấy chứng nhận"));
        head(ws, t("ui.results.cert_list", "Danh sách giấy chứng nhận"), `${contents.length} nội dung`);
        ws.addRow(["Số", "Họ tên / đơn vị", "Đơn vị", "Huy chương", "Nội dung", "Hạng", "Điểm", "Trạng thái"]).font = { bold: true };
        certEntries(t, contents).forEach((e) => ws.addRow([e.no, e.name, e.unit, medalText(e.medal), e.d.name, e.rank ?? "", e.total ?? "", e.d.locked ? "Đã chốt" : "Bản nháp"]));
        [2, 3, 5].forEach((c) => (ws.getColumn(c).width = 30));
      } else if (template === "record") {
        for (const d of contents) {
          const recs = records[recKey(d)] || [];
          const ws = wb.addWorksheet(sheetName(`BB ${d.name}`));
          head(ws, `Biên bản ${d.discipline === "dk" ? "trận" : "lượt thi"} – ${d.name}`, d.locked ? `Đã chốt · ${d.lock.confirmer}` : "Bản nháp, chưa chốt");
          if (d.discipline === "dk") {
            ws.addRow(["Trận", "Vòng", "Giáp đỏ", "Giáp xanh", "Hiệp", "Điểm đỏ", "Điểm xanh", "Nhắc nhở", "Cảnh cáo", "Đòn chân", "Y tế", "Thắng", "Lý do", "Mã xác thực"]).font = { bold: true };
            recs.forEach((r) => {
              const line = (label, a, b) => ws.addRow([r.no, r.roundName, r.red.name, r.blue.name, label, a.score, b.score, `${a.remind}-${b.remind}`, `${a.warn}-${b.warn}`, `${a.kick}-${b.kick}`, `${a.medical}-${b.medical}`]);
              r.rounds.forEach((x) => line(`Hiệp ${x.round}`, x.red, x.blue));
              const row = line("Tổng", r.totals.red, r.totals.blue);
              row.getCell(12).value = r.winner === "red" ? "Đỏ" : r.winner === "blue" ? "Xanh" : "";
              row.getCell(13).value = r.reason;
              row.getCell(14).value = r.code;
              row.font = { bold: true };
            });
            [3, 4, 13].forEach((c) => (ws.getColumn(c).width = 26));
          } else {
            const n = recs[0]?.nJudges || d.nJudges;
            ws.addRow(["Lượt", "VĐV / đội", "Đơn vị", ...Array.from({ length: n }, (_, i) => `GĐ${i + 1}`), "Bị loại", "Tổng", "Hạng", "Huy chương", "Giờ nhận · nguồn", "Mã xác thực"]).font = { bold: true };
            recs.forEach((r) =>
              ws.addRow([
                pad2(r.turn),
                r.kind === "vonhac" ? r.team : r.athletes.map((a) => a.name).join(", "),
                r.kind === "vonhac" ? r.athletes.length + " VĐV" : r.team,
                ...r.judges.map((j) => j.score ?? ""),
                r.judges.filter((j) => j.dropped).map((j) => `GĐ${j.seat}`).join(", "),
                r.total ?? "",
                r.rank ?? "",
                medalText(r.medal),
                r.judges
                  .filter((j) => j.at || j.src)
                  .map((j) => `GĐ${j.seat} ${fmtClock(j.at)} ${j.src === "phone" ? "điện thoại" : j.src === "manual" ? "nhập tay" : ""}`.trim())
                  .join("; "),
                r.code,
              ])
            );
            ws.getColumn(2).width = 30;
          }
        }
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
      desc: t("ui.results.tpl_record_desc2", "Mỗi trận / lượt một trang: điểm theo hiệp hoặc từng giám định, kết quả, chữ ký"),
    },
    { key: "tally", title: t("ui.results.tpl_tally", "Tổng sắp huy chương"), desc: t("ui.results.tpl_tally_desc", "Theo đơn vị, chỉ nội dung đã chốt") },
    { key: "cert", title: t("ui.results.tpl_cert", "Giấy chứng nhận"), desc: t("ui.results.tpl_cert_desc2", "Cho VĐV / đơn vị đạt huy chương · A4 / A5 ngang") },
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
                : template === "record" && scope === "this" && ctxMatch && contents.length === 1
                ? `${contents[0].name} · ${t("ui.results.crumb_one_record", "một trận / lượt")}`
                : contents.length === 1
                ? `${contents[0].name} · ${contents[0].locked ? t("ui.results.crumb_locked", "đã chốt") : t("ui.results.crumb_unlocked", "chưa chốt")}`
                : t("ui.results.n_contents", { n: contents.length, defaultValue: "{{n}} nội dung" }),
          },
        ]}
        title={t("ui.results.print_title", "In / xuất kết quả")}
        actions={
          <>
            {/* Chuẩn ERP: nút khoá có lý do; một nút chính "In" */}
            <WithReason reason={busy ? null : printBlock}>
              <Btn disabled={!canPrint} onClick={exportExcel} data-testid="print-excel">
                {t("ui.results.export_excel", "Xuất Excel")}
              </Btn>
            </WithReason>
            <WithReason reason={busy ? null : printBlock}>
              <Btn disabled={!canPrint} onClick={() => run("pdf")} data-testid="print-pdf">
                {t("ui.results.export_pdf", "Xuất PDF")}
              </Btn>
            </WithReason>
            <WithReason reason={busy ? null : printBlock}>
              <Btn variant="primary" disabled={!canPrint} loading={busy} onClick={() => run("print")} data-testid="print-go">
                {t("ui.results.print_go", "In")} <Kbd className="!border-white/60 !text-white">Ctrl P</Kbd>
              </Btn>
            </WithReason>
          </>
        }
      />
      <div className="mb-4 flex flex-col gap-2 empty:hidden">
        {error && (
          <ResultStatus
            tone="danger"
            title={t("ui.results.print_failed", "Chưa in / xuất được")}
            hint={error}
            actions={[{ key: "retry", label: t("ui.results.reload", "Tải lại"), onClick: load }]}
          />
        )}
        {drafts > 0 && (
          <ResultStatus
            tone="warning"
            testid="print-draft-warning"
            title={
              template === "tally"
                ? t("ui.results.print_tally_draft", "Tổng sắp đang tạm tính – bản in ghi “Tạm tính”")
                : t("ui.results.print_drafts", { n: drafts, defaultValue: "{{n}} nội dung chưa chốt sẽ in BẢN NHÁP" })
            }
            hint={t("ui.results.print_drafts_hint", "Chốt kết quả trước nếu cần bản chính thức có chữ ký và mã xác thực")}
            actions={[{ key: "go", label: t("ui.results.go_need_lock", "Xem nội dung chờ chốt"), onClick: () => navigate(`${RESULTS_PATH}?status=complete`) }]}
          />
        )}
        {opts.logos && ctx && !ctx.logos?.length && (
          <ResultStatus
            tone="info"
            testid="print-missing-logo"
            title={t("ui.results.print_no_logo", "Chưa có logo giải / BTC")}
            hint={t("ui.results.print_no_logo_hint", "Bản in sẽ không có logo. Thêm logo ở Cấu hình thi đấu hoặc bỏ chọn “Logo giải và logo BTC”")}
            actions={[{ key: "cfg", label: t("ui.results.open_config", "Mở Cấu hình thi đấu"), onClick: () => navigate("/management/general-setting/config-system") }]}
          />
        )}
        {missingSigners.length > 0 && (
          <ResultStatus
            tone="info"
            testid="print-missing-signers"
            title={t("ui.results.print_no_signers", { list: missingSigners.join(", "), defaultValue: "Chưa nhập tên {{list}}" })}
            hint={t("ui.results.print_no_signers_hint", "Khối chữ ký sẽ để trống tên – nhập ở mục Kèm theo bên trái")}
            actions={[{ key: "fill", label: t("ui.results.fill_signers", "Nhập tên"), onClick: () => document.getElementById(!signerNames.secretary ? "print-signer-secretary" : "print-signer-head")?.focus() }]}
          />
        )}
      </div>
      <CourtGapBanner t={t} gaps={tally?.courtGaps} className="mb-4" />
      <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
        <Card className="flex w-full shrink-0 flex-col gap-6 p-5 xl:w-[400px] 2xl:w-[440px]">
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

          {template !== "tally" && (
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-ws-text">{t("ui.results.scope", "Phạm vi")}</legend>
              <div className="flex flex-wrap gap-2" role="group">
                {[
                  thisOne && { key: "this", label: template === "record" && ctxMatch ? t("ui.results.scope_this_one", "Trận / lượt này") : t("ui.results.scope_this", "Nội dung này") },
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
                <label htmlFor="print-paper" className="mb-1 block text-xs text-ws-muted">
                  {t("ui.results.paper_size", "Khổ")}
                </label>
                <select id="print-paper" className={ui.input} value={a5 ? "A5" : "A4"} onChange={(e) => setOpt(paperKey, e.target.value)} data-testid="print-paper">
                  <option value="A4">{landscape ? t("ui.results.paper_a4l", "A4 ngang") : t("ui.results.paper_a4p", "A4 dọc")}</option>
                  <option value="A5">{landscape ? t("ui.results.paper_a5l", "A5 ngang") : t("ui.results.paper_a5p", "A5 dọc")}</option>
                </select>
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
                    <span className="w-32 shrink-0 text-ws-muted">{role}</span>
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

        <div ref={previewRef} className="min-w-0 flex-1 rounded-lg bg-ws-subtle p-4 2xl:p-6">
          <p className="mb-3 text-center text-sm text-ws-muted" data-testid="print-preview-info">
            {pages.length
              ? t("ui.results.preview_n", { n: pages.length * (Number(opts.copies) || 1), defaultValue: "Xem trước · {{n}} trang" })
              : t("ui.results.preview_empty", "Chưa có trang để in – chọn nội dung")}
            {drafts > 0 && ` · ${t("ui.results.preview_drafts", { n: drafts, defaultValue: "{{n}} bản nháp (chưa chốt)" })}`}
          </p>
          <div className="ds-print-preview mx-auto flex flex-col items-center gap-4" data-testid="print-preview">
            {pages.map((p, i) => (
              <div key={i} className="overflow-hidden bg-white shadow-lg" style={{ width: paper.w * scale * zoom, height: paper.h * scale * zoom }} data-paper={a5 ? "A5" : "A4"}>
                <div style={{ transform: `scale(${scale * zoom})`, transformOrigin: "top left", width: paper.w }}>{p}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {printPages &&
        createPortal(
          <div className="ds-print-root" data-testid="results-print" data-paper={a5 ? "A5" : "A4"} style={zoom !== 1 ? { zoom } : undefined}>
            <style>{`@media print { @page { size: ${a5 ? "A5" : "A4"} ${landscape ? "landscape" : "portrait"}; margin: 0; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
            {printPages}
          </div>,
          document.body
        )}
    </div>
  );
}
