import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import readXlsxFile, { readSheetNames } from "read-excel-file";
import {
  ArrowPathIcon,
  CheckCircleIcon,
  CheckIcon,
  DocumentArrowUpIcon,
  ExclamationTriangleIcon,
  XCircleIcon,
} from "@heroicons/react/24/outline";
import { Btn, Card, EmptyState, Kbd, StatusChip, WsDialog, cx, ui } from "../../../../../components/ui";
import { detectImportCode, getEventKindLabel, isRowMissingBasics, kindFromImportCode } from "./eventKind";

const PREVIEW_LIMIT = 300;
const GROUPED_CODES = ["SOL", "TUV", "DAL", "VON"];

const formatBytes = (n) => {
  if (!n && n !== 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
};

const cellText = (v) => {
  if (v === null || v === undefined || v === "") return "";
  if (v instanceof Date) return v.toLocaleDateString("vi-VN");
  return String(v);
};

/**
 * Nhập danh sách từ Excel theo 3 bước: chọn file → kiểm tra → xác nhận.
 * Không ghi gì vào dữ liệu cho tới khi bấm "Nhập N nội dung".
 * `importSheet(sheetName, rows, fileName)` là hàm ghi hiện có (theo định dạng sheet).
 */
export default function ExcelImportPanel({ savedData = [], importSheet, onImported, onBackToList, showError, showSuccess }) {
  const { t } = useTranslation();
  const inputRef = useRef(null);

  const [step, setStep] = useState(1); // 1 chọn file · 2 kiểm tra · 3 xác nhận
  const [file, setFile] = useState(null);
  const [parsing, setParsing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [sheets, setSheets] = useState([]);
  const [checked, setChecked] = useState({});
  const [activeName, setActiveName] = useState("");
  const [importing, setImporting] = useState(false);
  const [results, setResults] = useState(null); // { [sheetName]: { state, count, error } }
  const [skippedNames, setSkippedNames] = useState([]); // sheet SKIP / HC bị bỏ qua
  const [showResult, setShowResult] = useState(false); // Figma S5b

  const existingNames = useMemo(() => new Set((savedData || []).map((d) => d.sheet_name)), [savedData]);
  // Figma S5a: nội dung trùng tên → số trận / lượt sẽ bị xoá; đã có trận thi xong thì không cho thay
  const existingByName = useMemo(() => new Map((savedData || []).map((d) => [d.sheet_name, d])), [savedData]);

  const reset = () => {
    setStep(1);
    setFile(null);
    setSheets([]);
    setChecked({});
    setActiveName("");
    setResults(null);
    setSkippedNames([]);
    setShowResult(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  // ---------- Bước 1: đọc file (chỉ đọc, không ghi) ----------
  const loadFile = async (f) => {
    if (!f) return;
    setFile(f);
    setParsing(true);
    setSheets([]);
    setChecked({});
    setResults(null);
    try {
      const names = await readSheetNames(f);
      // Bỏ sheet có "SKIP" và sheet HC (dành cho Tạo sơ đồ tự động) – giữ như cũ
      const filtered = names.filter((ele) => {
        const firstPart = ele.split("-")[0].trim();
        return !ele.includes("SKIP") && !firstPart.includes("HC");
      });
      setSkippedNames(names.filter((n) => !filtered.includes(n)));

      const parsed = [];
      for (const name of filtered) {
        let rows = [];
        let readError = false;
        try {
          rows = await readXlsxFile(f, { sheet: name });
        } catch (e) {
          console.error("Lỗi khi đọc sheet:", name, e);
          readError = true;
        }
        const code = rows.length > 0 ? detectImportCode(name, rows) : null;
        const dataRows = rows.slice(1);
        const missing = code ? dataRows.reduce((acc, row, i) => (isRowMissingBasics(code, row) ? [...acc, i] : acc), []) : [];
        let status = "ok";
        if (readError) status = "error";
        else if (rows.length === 0) status = "empty";
        else if (!code) status = "unsupported";
        const ex = code && code !== "REF" ? existingByName.get(name) : null;
        const exDone = Number(ex?.match_done) || 0;
        if (status === "ok" && exDone > 0) status = "blocked";
        parsed.push({
          name,
          rows,
          code,
          rawCode: rows[0]?.[0] != null ? String(rows[0][0]) : "",
          kind: code ? kindFromImportCode(code, name) : null,
          dataCount: dataRows.length,
          missing,
          status,
          overwrite: status === "ok" && code !== "REF" && existingNames.has(name),
          replaceCount: Number(ex?.match_count) || 0,
          doneCount: exDone,
        });
      }

      setSheets(parsed);
      const initial = {};
      parsed.forEach((s) => {
        // Mặc định chọn các nội dung hợp lệ; sheet trọng tài (REF) để người dùng tự chọn
        initial[s.name] = s.status === "ok" && s.code !== "REF";
      });
      setChecked(initial);
      setActiveName((parsed.find((s) => s.status === "ok") || parsed[0] || {}).name || "");
      setStep(2);
    } catch (error) {
      console.error("Lỗi khi đọc file Excel:", error);
      await showError?.(t("competition_management.error_read_excel"));
      setFile(null);
    } finally {
      setParsing(false);
    }
  };

  const onInputChange = (e) => loadFile(e.target.files?.[0]);
  const onDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    if (!/\.(xlsx|xls)$/i.test(f.name)) {
      showError?.(t("ui.competition.import_wrong_type", "Chỉ hỗ trợ file .xlsx hoặc .xls"));
      return;
    }
    loadFile(f);
  };

  const selectable = sheets.filter((s) => s.status === "ok");
  const selected = sheets.filter((s) => s.status === "ok" && checked[s.name]);
  const selectedWithIssues = selected.filter((s) => s.missing.length > 0);
  const active = sheets.find((s) => s.name === activeName);
  const allChecked = selectable.length > 0 && selectable.every((s) => checked[s.name]);

  // ---------- Bước 3: ghi thật ----------
  // only: danh sách sheet cần nhập lại (Figma S5b "Nhập lại sheet lỗi" – đọc lại sheet từ tệp đã sửa)
  const runImport = async (only = null) => {
    const list = only || selected;
    if (list.length === 0 || importing) return;
    setImporting(true);
    setShowResult(false);
    setResults((prev) => {
      const next = only ? { ...(prev || {}) } : {};
      list.forEach((sh) => (next[sh.name] = { state: "pending" }));
      return next;
    });
    for (const sh of list) {
      setResults((prev) => ({ ...prev, [sh.name]: { state: "running" } }));
      let rows = sh.rows;
      if (only && file) {
        try {
          const fresh = await readXlsxFile(file, { sheet: sh.name });
          if (fresh && fresh.length) {
            rows = fresh;
            setSheets((prev) => prev.map((x) => (x.name === sh.name ? { ...x, rows: fresh, dataCount: fresh.length - 1 } : x)));
          }
        } catch (e) {
          /* tệp không đọc lại được → dùng dữ liệu đã đọc lúc đầu */
        }
      }
      try {
        const r = await importSheet(sh.name, rows, file?.name || "");
        setResults((prev) => ({ ...prev, [sh.name]: { state: "done", count: r?.count } }));
      } catch (error) {
        console.error("Lỗi nhập sheet:", sh.name, error);
        setResults((prev) => ({
          ...prev,
          [sh.name]: { state: "error", error: error?.response?.data?.message || error?.message || "" },
        }));
      }
    }
    setImporting(false);
    setShowResult(true);
    if (onImported) onImported();
  };

  // Thông báo tổng kết sau mỗi lần nhập (dựa trên kết quả cuối cùng)
  const lastToast = useRef(null);
  useEffect(() => {
    if (!showResult || !results || importing) return;
    const all = selected.length;
    const ok = selected.filter((x) => results[x.name]?.state === "done").length;
    const key = `${ok}/${all}`;
    if (lastToast.current === key) return;
    lastToast.current = key;
    if (ok === all) showSuccess?.(t("ui.competition.import_done_all", "Đã nhập {{n}} nội dung.", { n: ok }));
    else showError?.(t("ui.competition.import_done_partial", "Đã nhập {{ok}}/{{n}} nội dung – xem chi tiết lỗi.", { ok, n: all }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showResult, importing]);

  const finished = results && !importing;
  const doneCount = results ? selected.filter((x) => results[x.name]?.state === "done").length : 0;
  const failedSheets = results ? selected.filter((x) => results[x.name]?.state === "error") : [];
  const runningIdx = results ? selected.filter((x) => ["done", "error"].includes(results[x.name]?.state)).length : 0;
  // Figma S5a "Sẽ làm gì"
  const planText = (sh) => {
    if (sh.code === "REF") return t("ui.competition.plan_ref", "Thêm {{n}} trọng tài (bỏ qua người trùng)", { n: sh.dataCount });
    if (sh.overwrite)
      return sh.replaceCount
        ? t("ui.competition.plan_overwrite_n", "Thay nội dung {{name}} đã có – xoá {{n}} trận / lượt chưa thi của nó", { name: sh.name, n: sh.replaceCount })
        : t("ui.competition.plan_overwrite", "Thay nội dung {{name}} đã có (kèm các trận của nó)", { name: sh.name });
    return t("ui.competition.plan_new", "Tạo nội dung mới {{name}}", { name: sh.name });
  };
  const summaryText = () => {
    const done = selected.filter((x) => results?.[x.name]?.state === "done");
    const nNew = done.filter((x) => x.code !== "REF" && !x.overwrite).length;
    const nRep = done.filter((x) => x.code !== "REF" && x.overwrite).length;
    const refs = done.filter((x) => x.code === "REF").reduce((n, x) => n + (Number(results[x.name]?.count) || 0), 0);
    return [
      nNew && t("ui.competition.sum_new", "{{n}} nội dung mới", { n: nNew }),
      nRep && t("ui.competition.sum_replace", "{{n}} nội dung thay thế", { n: nRep }),
      refs && t("ui.competition.sum_ref", "{{n}} trọng tài", { n: refs }),
    ]
      .filter(Boolean)
      .join(", ");
  };

  // Phím tắt thanh xác nhận (Figma M3): Enter = bước tiếp, Esc = quay lại (chỉ khi không gõ trong ô nào)
  const hotkeyRef = useRef(null);
  hotkeyRef.current = { step, file, finished, importing, results, selected, runImport, reset };
  useEffect(() => {
    const onKey = (e) => {
      const h = hotkeyRef.current;
      if (!h || h.step < 2 || !h.file || h.finished || h.importing) return;
      const el = document.activeElement;
      const tag = (el?.tagName || "").toLowerCase();
      if (["input", "textarea", "select", "button", "a"].includes(tag) || el?.isContentEditable) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === "Enter") {
        e.preventDefault();
        if (h.step === 2 && h.selected.length > 0) setStep(3);
        else if (h.step === 3 && h.selected.length > 0 && !h.results) h.runImport();
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (h.step === 2) h.reset();
        else if (!h.results) setStep(2);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---------- Hiển thị ----------
  const stepItems = [
    { n: 1, label: t("ui.competition.step_pick", "Chọn file") },
    { n: 2, label: t("ui.competition.step_check", "Kiểm tra") },
    { n: 3, label: t("ui.competition.step_confirm", "Xác nhận") },
  ];

  /** Figma M3: trạng thái sheet = chấm màu + chữ */
  const statusPill = (s) => {
    if (s.status === "error") return <StatusChip tone="danger">{t("ui.competition.st_read_error", "Lỗi đọc")}</StatusChip>;
    if (s.status === "empty") return <StatusChip>{t("ui.competition.st_empty", "Trống")}</StatusChip>;
    if (s.status === "unsupported") return <StatusChip>{t("ui.competition.st_skip", "Bỏ qua")}</StatusChip>;
    if (s.status === "blocked") return <StatusChip tone="danger">{t("ui.competition.st_blocked", "Đã có trận thi xong")}</StatusChip>;
    if (s.missing.length > 0)
      return <StatusChip tone="warning">{t("ui.competition.st_missing", "{{n}} dòng cần xem", { n: s.missing.length })}</StatusChip>;
    if (s.overwrite) return <StatusChip tone="info">{t("ui.competition.st_overwrite", "Ghi đè")}</StatusChip>;
    return <StatusChip tone="success">{t("ui.competition.st_ok", "Hợp lệ")}</StatusChip>;
  };

  const sheetMeta = (s) => {
    if (s.status === "unsupported")
      return t("ui.competition.meta_unsupported", "Không nhận ra định dạng ({{code}})", { code: s.rawCode || "—" });
    if (s.status === "empty") return t("ui.competition.meta_empty", "Sheet không có dữ liệu");
    if (s.status === "blocked")
      return t("ui.competition.meta_blocked", "Nội dung cùng tên đã có {{n}} trận / lượt thi xong – không thay được. Đổi tên sheet, hoặc xoá nội dung cũ trước", { n: s.doneCount });
    if (s.status === "error") return t("competition_management.error_read_sheet");
    return `${getEventKindLabel(s.kind, t)} · ${s.dataCount} ${t("ui.competition.unit_rows", "dòng")}`;
  };

  const dot = (cls) => <span aria-hidden="true" className={cx("h-2 w-2 shrink-0 rounded-full", cls)} />;
  const resultCell = (name) => {
    const r = results?.[name];
    if (!r) return <span className={ui.muted}>{t("ui.competition.res_waiting", "Chờ xác nhận")}</span>;
    if (r.state === "pending")
      return (
        <span className="inline-flex items-center gap-2 text-ws-text">
          {dot("bg-ws-muted")}
          {t("ui.competition.res_pending", "Trong hàng đợi")}
        </span>
      );
    if (r.state === "running")
      return (
        <span className="inline-flex items-center gap-2 text-ws-text">
          {dot("bg-status-info animate-pulse")}
          {t("ui.competition.res_running2", "Đang ghi…")}
        </span>
      );
    if (r.state === "done")
      return (
        <span className="inline-flex items-center gap-2 text-ws-text">
          {dot("bg-status-success")}
          {r.count != null ? t("ui.competition.res_done_n", "Đã nhập {{n}} mục", { n: r.count }) : t("ui.competition.res_done", "Đã nhập")}
        </span>
      );
    return (
      <span className="inline-flex items-center gap-2 text-status-danger" title={r.error}>
        {dot("bg-status-danger")}
        {t("ui.competition.res_error", "Lỗi")}
      </span>
    );
  };

  // Bảng xem trước sheet đang chọn
  const renderPreview = () => {
    if (!active) return null;
    if (active.status !== "ok" || active.rows.length === 0) {
      return (
        <Card padded={false}>
          <EmptyState icon={ExclamationTriangleIcon} title={active.name} description={sheetMeta(active)} />
        </Card>
      );
    }
    const header = [...(active.rows[0] || [])];
    if (active.code === "DK") header[0] = t("competition_management.match_no");
    const body = active.rows.slice(1);
    const colCount = Math.max(header.length, ...body.slice(0, PREVIEW_LIMIT).map((r) => (Array.isArray(r) ? r.length : 0)));
    const missingSet = new Set(active.missing);
    const grouped = GROUPED_CODES.includes(active.code);

    return (
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[20px] font-semibold leading-7 text-ws-text">
            {t("ui.competition.preview_title", "Xem trước · {{name}} · {{n}} dòng", { name: active.name, n: active.dataCount })}
          </h3>
          {statusPill(active)}
        </div>
        <div className={cx(ui.tableWrap, "max-h-[60vh] overflow-auto")}>
          <table className={cx(ui.table, "min-w-max")}>
            <thead className="sticky top-0 z-10">
              <tr>
                <th scope="col" className={cx(ui.th, "w-14")}>{t("ui.competition.col_line", "Dòng")}</th>
                {Array.from({ length: colCount }).map((_, i) => (
                  <th key={i} scope="col" className={cx(ui.th, "whitespace-nowrap")}>
                    {cellText(header[i]) || `${t("competition_management.column")} ${i + 1}`}
                  </th>
                ))}
                <th scope="col" className={ui.th}>{t("ui.competition.col_check", "Kiểm tra")}</th>
              </tr>
            </thead>
            <tbody>
              {body.slice(0, PREVIEW_LIMIT).map((row, ri) => {
                const bad = missingSet.has(ri);
                const groupStart = grouped && ri > 0 && Array.isArray(row) && cellText(row[0]) !== "";
                return (
                  <tr
                    key={ri}
                    className={cx(
                      ui.tr,
                      "h-12",
                      groupStart && "border-t-2 border-t-ws-control",
                      bad && "bg-ws-subtle shadow-[inset_4px_0_0_var(--status-warning)]"
                    )}
                  >
                    <td className={cx(ui.td, "tabular-nums")}>{ri + 2}</td>
                    {Array.from({ length: colCount }).map((_, ci) => (
                      <td key={ci} className={cx(ui.td, "whitespace-nowrap")}>
                        {cellText(Array.isArray(row) ? row[ci] : "") || <span className="text-ws-muted">—</span>}
                      </td>
                    ))}
                    <td className={cx(ui.td, "whitespace-nowrap")}>
                      {bad ? (
                        <StatusChip tone="warning">{t("ui.competition.row_missing", "Thiếu dữ liệu cơ bản")}</StatusChip>
                      ) : (
                        <StatusChip tone="success">{t("ui.competition.st_ok", "Hợp lệ")}</StatusChip>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {body.length > PREVIEW_LIMIT && (
          <p className="text-xs font-medium text-ws-muted">
            {t("ui.competition.preview_limited", "Đang hiển thị {{n}}/{{total}} dòng đầu.", { n: PREVIEW_LIMIT, total: body.length })}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Thanh bước (Figma M3): số mono + nhãn, bước hiện tại gạch chân màu chính, bước xong có chấm "Xong" */}
      <ol aria-label={t("ui.competition.steps", "Các bước")} className="flex flex-wrap gap-8">
        {stepItems.map((s) => {
          const done = step > s.n || (s.n === 3 && finished);
          const current = step === s.n && !done;
          return (
            <li
              key={s.n}
              aria-current={current ? "step" : undefined}
              className={cx("flex items-center gap-2.5 pb-3 text-sm leading-5", current && "-mb-0.5 border-b-2 border-ws-primary")}
            >
              <span className={cx("tabular-nums font-medium", current ? "text-ws-primary" : "text-ws-muted")}>{s.n}</span>
              <span className={cx(current ? "font-medium text-ws-text" : done ? "text-ws-text" : "text-ws-muted")}>{s.label}</span>
              {done && (
                <StatusChip tone="success">
                  <CheckIcon className="sr-only" />
                  {t("ui.competition.step_done", "Xong")}
                </StatusChip>
              )}
            </li>
          );
        })}
      </ol>

      {/* BƯỚC 1 */}
      {step === 1 && (
        <>
          <label
            htmlFor="cm-import-file"
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            className={cx(
              "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-6 py-14 text-center transition-colors",
              dragOver ? "border-ws-primary bg-ws-subtle" : "border-ws-line bg-ws-surface hover:border-ws-control"
            )}
          >
            {parsing ? (
              <>
                <ArrowPathIcon className="h-10 w-10 animate-spin text-ws-primary" aria-hidden="true" />
                <span className="font-medium text-ws-text">{t("competition_management.loading_excel_data")}</span>
                {file && <span className="text-sm text-ws-muted">{file.name}</span>}
              </>
            ) : (
              <>
                <DocumentArrowUpIcon className="h-10 w-10 text-ws-muted" aria-hidden="true" />
                <span className="font-medium text-ws-text">
                  {t("ui.competition.drop_title", "Kéo thả file Excel vào đây hoặc bấm để chọn")}
                </span>
                <span className="max-w-md text-sm text-ws-muted">{t("competition_management.file_support")}</span>
                <span className="mt-2 inline-flex h-10 items-center rounded-lg bg-ws-primary px-4 text-sm font-medium text-ws-on-primary">
                  {t("competition_management.choose_file_from_device")}
                </span>
              </>
            )}
            <input
              ref={inputRef}
              id="cm-import-file"
              type="file"
              accept=".xlsx,.xls"
              onChange={onInputChange}
              className="sr-only"
              disabled={parsing}
            />
          </label>

          <Card className="px-6 py-5">
            <h3 className="mb-3 text-[20px] font-semibold leading-7 text-ws-text">{t("competition_management.format_legend")}</h3>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2 xl:grid-cols-3">
              {[
                ["DK", "format_dk"],
                ["SOL", "format_sol"],
                ["TUV", "format_tuv"],
                ["DAL", "format_dal"],
                ["DOL", "format_dol"],
                ["VON", "format_von"],
              ].map(([code, key]) => (
                <div key={code} className="flex gap-2">
                  <dt className="w-10 shrink-0 font-mono text-xs font-medium leading-5 text-ws-text">{code}</dt>
                  <dd className="text-ws-muted">
                    <span className="font-medium text-ws-text">{t(`competition_management.${key}`)}</span>
                    {" – "}
                    {t(`competition_management.${key}_desc`)}
                  </dd>
                </div>
              ))}
              <div className="flex gap-2">
                <dt className="w-10 shrink-0 font-mono text-xs font-medium leading-5 text-ws-text">REF</dt>
                <dd className="text-ws-muted">
                  <span className="font-medium text-ws-text">{getEventKindLabel("REF", t)}</span>
                  {" – "}
                  {t("ui.competition.format_ref_desc", "Danh sách trọng tài, nhập vào mục Trọng tài")}
                </dd>
              </div>
            </dl>
          </Card>
        </>
      )}

      {/* BƯỚC 2 */}
      {step === 2 && file && (
        <div className="flex flex-wrap items-stretch gap-6">
          {/* Danh sách sheet */}
          <section
            aria-labelledby="cm-sheets-h"
            className={cx(ui.card, "flex min-w-0 max-w-full flex-[1_1_380px] flex-col overflow-hidden lg:max-w-[560px]")}
          >
            <div className="flex items-center gap-3 py-4 pl-5 pr-4">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium leading-5 text-ws-text" title={file.name}>
                  {file.name}
                </div>
                <div className="text-xs font-medium leading-4 text-ws-muted">
                  {t("ui.competition.sheet_count", "{{n}} sheet", { n: sheets.length })} · {formatBytes(file.size)}
                </div>
              </div>
              <Btn size="sm" onClick={reset} disabled={importing}>
                {t("ui.competition.change_file", "Đổi file")}
              </Btn>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-ws-line py-2 pl-5 pr-4">
              <h3 id="cm-sheets-h" className="text-xs font-medium leading-4 text-ws-muted">
                {t("ui.competition.pick_sheets", "Chọn sheet cần nhập")}
              </h3>
              {step === 2 && selectable.length > 0 && (
                <Btn
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    const next = {};
                    selectable.forEach((s) => (next[s.name] = !allChecked));
                    setChecked((prev) => ({ ...prev, ...next }));
                  }}
                >
                  {allChecked ? t("ui.competition.unselect_all", "Bỏ chọn tất cả") : t("ui.competition.select_all", "Chọn tất cả")}
                </Btn>
              )}
            </div>

            {sheets.length === 0 && (
              <EmptyState icon={ExclamationTriangleIcon} title={t("ui.competition.no_sheet", "Không có sheet nào để nhập")} />
            )}

            <div className="min-h-0 flex-1 overflow-y-auto">
              {sheets.map((s) => {
                const disabled = s.status !== "ok";
                const isActive = s.name === activeName;
                return (
                  <div
                    key={s.name}
                    className={cx(
                      "flex min-h-14 items-center gap-3 border-t border-ws-line py-2 pl-5 pr-4",
                      isActive && "bg-ws-subtle shadow-[inset_4px_0_0_var(--ws-primary)]"
                    )}
                  >
                    {step === 2 && (
                      <input
                        type="checkbox"
                        id={`cm-sheet-${s.name}`}
                        aria-label={s.name}
                        className="h-5 w-5 shrink-0 rounded border-[1.5px] border-ws-control bg-ws-surface text-ws-primary focus:ring-ws-primary disabled:opacity-40"
                        checked={!!checked[s.name]}
                        disabled={disabled}
                        onChange={(e) => setChecked((prev) => ({ ...prev, [s.name]: e.target.checked }))}
                      />
                    )}
                    <button type="button" onClick={() => setActiveName(s.name)} className="flex min-w-0 flex-1 items-baseline gap-3 text-left">
                      <span className="shrink-0 truncate text-sm leading-5 text-ws-text">{s.name}</span>
                      <span className="min-w-0 truncate text-sm leading-5 text-ws-muted">{sheetMeta(s)}</span>
                    </button>
                    {step === 2 ? statusPill(s) : null}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Bên phải: xem trước sheet đang chọn */}
          <section className={cx(ui.card, "flex min-w-0 flex-[999_1_520px] flex-col gap-3 px-6 py-5")}>{renderPreview()}</section>
        </div>
      )}

      {/* BƯỚC 3 – Figma S5a: tệp · bảng "Sẽ làm gì" · kết quả từng sheet */}
      {step === 3 && file && (
        <>
          <div className={cx(ui.card, "flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3")}>
            <span className="font-mono text-sm font-medium text-ws-text">{file.name}</span>
            <span className="text-sm text-ws-muted">
              {t("ui.competition.sheet_count", "{{n}} sheet", { n: sheets.length + skippedNames.length })}
              {skippedNames.length > 0 &&
                ` · ${t("ui.competition.sheets_skipped", "{{n}} sheet bỏ qua ({{names}})", {
                  n: skippedNames.length,
                  names: skippedNames.some((n) => /HC/.test(n.split("-")[0])) ? "HC" : "SKIP",
                })}`}
            </span>
            <Btn size="sm" variant="ghost" className="ml-auto" onClick={reset} disabled={importing}>
              {t("ui.competition.change_file", "Đổi file")}
            </Btn>
          </div>
          <div className={ui.tableWrap}>
            <table className={cx(ui.table, "min-w-[760px]")}>
              <caption className="sr-only">{t("ui.competition.confirm_title", "Xác nhận nhập · {{n}} sheet", { n: selected.length })}</caption>
              <thead>
                <tr>
                  <th scope="col" className={ui.th}>{t("ui.competition.col_sheet", "Sheet")}</th>
                  <th scope="col" className={ui.th}>{t("ui.competition.col_kind", "Loại")}</th>
                  <th scope="col" className={ui.th}>{t("ui.competition.col_rows", "Số dòng")}</th>
                  <th scope="col" className={ui.th}>{t("ui.competition.col_plan", "Sẽ làm gì")}</th>
                  <th scope="col" className={ui.th}>{t("ui.competition.col_result", "Kết quả")}</th>
                </tr>
              </thead>
              <tbody>
                {selected.map((sh) => (
                  <tr key={sh.name} className={cx(ui.tr, "h-12")}>
                    <td className={cx(ui.td, "font-mono")}>{sh.name}</td>
                    <td className={ui.td}>{getEventKindLabel(sh.kind, t)}</td>
                    <td className={cx(ui.td, "tabular-nums")}>{sh.dataCount}</td>
                    <td className={ui.td}>
                      {planText(sh)}
                      {sh.missing.length > 0 && (
                        <span className="ml-2 text-sm text-status-warning">· {t("ui.competition.st_missing", "{{n}} dòng cần xem", { n: sh.missing.length })}</span>
                      )}
                    </td>
                    <td className={ui.td}>{resultCell(sh.name)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {finished && (
            <div className={cx(ui.card, "flex flex-wrap items-center gap-3 px-5 py-3")}>
              <span role="status" className="min-w-[240px] flex-1 text-sm text-ws-text">
                {t("ui.competition.import_summary", "Đã nhập {{ok}}/{{n}} nội dung vào dữ liệu.", { ok: doneCount, n: selected.length })}
              </span>
              {failedSheets.length > 0 && (
                <Btn onClick={() => runImport(failedSheets)}>{t("ui.competition.retry_failed", "Nhập lại sheet lỗi")}</Btn>
              )}
              <Btn onClick={reset}>{t("ui.competition.import_another", "Nhập file khác")}</Btn>
              <Btn variant="primary" onClick={onBackToList}>
                {t("ui.competition.back_to_list", "Về danh sách nội dung")}
              </Btn>
            </div>
          )}
        </>
      )}

      {/* Thanh xác nhận dưới cùng (Figma M3): thẻ trắng, Quay lại · Esc, nút chính · Enter */}
      {step >= 2 && file && !finished && (
        <div role="status" className={cx(ui.card, "sticky bottom-4 z-20 flex flex-wrap items-center gap-3 py-3 pl-5 pr-4")}>
          <span className="min-w-[240px] flex-1 text-sm text-ws-text">
            {t("ui.competition.n_selected", "{{n}} nội dung đã chọn", { n: selected.length })}
            {selectedWithIssues.length > 0 && (
              <> · {t("ui.competition.n_with_issues", "{{n}} sheet có dòng cần xem lại", { n: selectedWithIssues.length })}</>
            )}
            {" · "}
            {importing
              ? t("ui.competition.writing_n", "Đang ghi vào dữ liệu · {{i}} / {{n}} sheet. Không đóng phần mềm.", { i: runningIdx, n: selected.length })
              : t("ui.competition.nothing_written", "Chưa có gì được ghi vào dữ liệu")}
          </span>
          {step === 2 ? (
            <>
              <Btn onClick={reset}>
                {t("ui.competition.back", "Quay lại")} <Kbd>Esc</Kbd>
              </Btn>
              <Btn variant="primary" disabled={selected.length === 0} onClick={() => setStep(3)}>
                {t("ui.competition.continue_confirm", "Tiếp tục xác nhận")}
                <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>
              </Btn>
            </>
          ) : (
            <>
              <Btn onClick={() => setStep(2)} disabled={importing || !!results}>
                {t("ui.competition.back", "Quay lại")} <Kbd>Esc</Kbd>
              </Btn>
              <Btn variant="primary" loading={importing} disabled={selected.length === 0 || !!results} onClick={() => runImport()}>
                {t("ui.competition.import_n_sheet", "Nhập {{n}} sheet", { n: selected.length })}
                {!importing && <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>}
              </Btn>
            </>
          )}
        </div>
      )}

      {/* Figma S5b: có sheet lỗi → hộp tổng kết, các sheet đã nhập vẫn giữ */}
      <WsDialog
        open={showResult && finished && failedSheets.length > 0}
        onClose={() => setShowResult(false)}
        width={500}
        title={t("ui.competition.result_title", "Đã nhập {{ok}} / {{n}} sheet", { ok: doneCount, n: selected.length })}
        description={t("ui.competition.result_desc", "Các sheet đã nhập vẫn giữ. Sửa tệp rồi nhập lại sheet lỗi.")}
        footer={
          <>
            <Btn onClick={onBackToList}>{t("ui.competition.back_to_list", "Về danh sách nội dung")}</Btn>
            <Btn variant="primary" autoFocus onClick={() => runImport(failedSheets)}>
              {t("ui.competition.retry_failed", "Nhập lại sheet lỗi")}
              <span aria-hidden="true">
                <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>
              </span>
            </Btn>
          </>
        }
      >
        <div className="flex flex-col gap-2">
          {failedSheets.map((sh) => (
            <div key={sh.name} className="rounded-lg bg-ws-subtle px-3.5 py-2.5 text-sm">
              <p className="font-medium text-status-danger">
                {sh.name} · {getEventKindLabel(sh.kind, t)}
              </p>
              <p className="mt-0.5 text-ws-text">{results?.[sh.name]?.error || t("ui.competition.res_error_unknown", "Không ghi được sheet này.")}</p>
            </div>
          ))}
        </div>
        {summaryText() && (
          <p className="mt-3 text-sm text-ws-text">
            {t("ui.competition.result_summary", "Kết quả: {{text}}", { text: summaryText() })}
          </p>
        )}
      </WsDialog>
    </div>
  );
}
