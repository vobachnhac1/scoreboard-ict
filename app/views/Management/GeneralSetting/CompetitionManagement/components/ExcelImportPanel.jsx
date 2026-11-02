import React, { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import readXlsxFile, { readSheetNames } from "read-excel-file";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  CheckCircleIcon,
  CheckIcon,
  DocumentArrowUpIcon,
  ExclamationTriangleIcon,
  XCircleIcon,
} from "@heroicons/react/24/outline";
import { Btn, Card, EmptyState, EVENT_TYPE_TONE, Pill, StickyActionBar, cx, ui } from "../../../../../components/ui";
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

  const existingNames = useMemo(() => new Set((savedData || []).map((d) => d.sheet_name)), [savedData]);

  const reset = () => {
    setStep(1);
    setFile(null);
    setSheets([]);
    setChecked({});
    setActiveName("");
    setResults(null);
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
  const runImport = async () => {
    if (selected.length === 0 || importing) return;
    setImporting(true);
    const init = {};
    selected.forEach((s) => (init[s.name] = { state: "pending" }));
    setResults(init);
    let ok = 0;
    for (const s of selected) {
      setResults((prev) => ({ ...prev, [s.name]: { state: "running" } }));
      try {
        const r = await importSheet(s.name, s.rows, file?.name || "");
        ok += 1;
        setResults((prev) => ({ ...prev, [s.name]: { state: "done", count: r?.count } }));
      } catch (error) {
        console.error("Lỗi nhập sheet:", s.name, error);
        setResults((prev) => ({
          ...prev,
          [s.name]: { state: "error", error: error?.response?.data?.message || error?.message || "" },
        }));
      }
    }
    setImporting(false);
    if (onImported) onImported();
    if (ok === selected.length) {
      showSuccess?.(t("ui.competition.import_done_all", "Đã nhập {{n}} nội dung.", { n: ok }));
    } else {
      showError?.(t("ui.competition.import_done_partial", "Đã nhập {{ok}}/{{n}} nội dung – xem chi tiết lỗi.", { ok, n: selected.length }));
    }
  };

  const finished = results && !importing;
  const doneCount = results ? Object.values(results).filter((r) => r.state === "done").length : 0;

  // ---------- Hiển thị ----------
  const stepItems = [
    { n: 1, label: t("ui.competition.step_pick", "Chọn file") },
    { n: 2, label: t("ui.competition.step_check", "Kiểm tra") },
    { n: 3, label: t("ui.competition.step_confirm", "Xác nhận") },
  ];

  const statusPill = (s) => {
    if (s.status === "error") return <Pill tone="red">{t("ui.competition.st_read_error", "Lỗi đọc")}</Pill>;
    if (s.status === "empty") return <Pill tone="slate">{t("ui.competition.st_empty", "Trống")}</Pill>;
    if (s.status === "unsupported") return <Pill tone="slate">{t("ui.competition.st_skip", "Bỏ qua")}</Pill>;
    if (s.missing.length > 0)
      return <Pill tone="amber">{t("ui.competition.st_missing", "{{n}} dòng cần xem", { n: s.missing.length })}</Pill>;
    if (s.overwrite) return <Pill tone="amber">{t("ui.competition.st_overwrite", "Ghi đè")}</Pill>;
    return <Pill tone="green">{t("ui.competition.st_ok", "Hợp lệ")}</Pill>;
  };

  const sheetMeta = (s) => {
    if (s.status === "unsupported")
      return t("ui.competition.meta_unsupported", "Không nhận ra định dạng ({{code}})", { code: s.rawCode || "—" });
    if (s.status === "empty") return t("ui.competition.meta_empty", "Sheet không có dữ liệu");
    if (s.status === "error") return t("competition_management.error_read_sheet");
    return `${s.code} · ${s.dataCount} ${t("ui.competition.unit_rows", "dòng")}`;
  };

  const resultCell = (name) => {
    const r = results?.[name];
    if (!r) return <span className={ui.muted}>{t("ui.competition.res_waiting", "Chờ xác nhận")}</span>;
    if (r.state === "pending") return <span className={ui.muted}>{t("ui.competition.res_pending", "Trong hàng đợi")}</span>;
    if (r.state === "running")
      return (
        <span className="inline-flex items-center gap-1.5 text-blue-700 dark:text-blue-300">
          <ArrowPathIcon className="h-4 w-4 animate-spin" aria-hidden="true" />
          {t("ui.competition.res_running", "Đang nhập…")}
        </span>
      );
    if (r.state === "done")
      return (
        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
          <CheckCircleIcon className="h-4 w-4" aria-hidden="true" />
          {r.count != null
            ? t("ui.competition.res_done_n", "Đã nhập {{n}} mục", { n: r.count })
            : t("ui.competition.res_done", "Đã nhập")}
        </span>
      );
    return (
      <span className="inline-flex items-center gap-1.5 text-red-700 dark:text-red-300" title={r.error}>
        <XCircleIcon className="h-4 w-4" aria-hidden="true" />
        {t("ui.competition.res_error", "Lỗi")}
        {r.error ? `: ${r.error}` : ""}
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
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={cx("text-sm font-semibold", ui.text)}>
            {t("ui.competition.preview_of", "Xem trước: {{name}}", { name: active.name })}
            <span className={cx("ml-1 font-normal", ui.muted)}>
              · {active.dataCount} {t("ui.competition.unit_rows", "dòng")}
            </span>
          </h3>
          {active.missing.length > 0 && (
            <Pill tone="amber">{t("ui.competition.st_missing", "{{n}} dòng cần xem", { n: active.missing.length })}</Pill>
          )}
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
                      groupStart && "border-t-2 border-t-slate-300 dark:border-t-slate-500",
                      bad && "bg-amber-50 dark:bg-amber-950/30"
                    )}
                  >
                    <td className={cx(ui.td, "tabular-nums", ui.muted)}>{ri + 2}</td>
                    {Array.from({ length: colCount }).map((_, ci) => (
                      <td key={ci} className={cx(ui.td, "whitespace-nowrap")}>
                        {cellText(Array.isArray(row) ? row[ci] : "") || <span className="text-slate-300 dark:text-slate-600">—</span>}
                      </td>
                    ))}
                    <td className={cx(ui.td, "whitespace-nowrap")}>
                      {bad ? (
                        <span className="font-semibold text-amber-700 dark:text-amber-300">
                          {t("ui.competition.row_missing", "Thiếu dữ liệu cơ bản")}
                        </span>
                      ) : (
                        <span className="text-emerald-700 dark:text-emerald-300">{t("ui.competition.st_ok", "Hợp lệ")}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {body.length > PREVIEW_LIMIT && (
          <p className={cx("text-xs", ui.muted)}>
            {t("ui.competition.preview_limited", "Đang hiển thị {{n}}/{{total}} dòng đầu.", { n: PREVIEW_LIMIT, total: body.length })}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Thanh bước + tải mẫu */}
      <div className="flex flex-wrap items-center gap-3">
        <ol aria-label={t("ui.competition.steps", "Các bước")} className="flex flex-wrap gap-2">
          {stepItems.map((s) => {
            const done = step > s.n || (s.n === 3 && finished);
            const current = step === s.n && !done;
            return (
              <li
                key={s.n}
                aria-current={current ? "step" : undefined}
                className={cx(
                  "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-semibold",
                  done
                    ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                    : current
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                )}
              >
                {done && <CheckIcon className="h-4 w-4" aria-hidden="true" />}
                {s.n}. {s.label}
              </li>
            );
          })}
        </ol>
        <span className="flex-1" />
        <a
          href="/exports/FILE_DIGISPORTS_TEMPLATE.xlsx"
          download="FILE_DIGISPORTS_TEMPLATE.xlsx"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900 dark:text-blue-300 dark:hover:text-blue-200"
        >
          <ArrowDownTrayIcon className="h-4 w-4" aria-hidden="true" />
          {t("competition_management.download_template")}
        </a>
      </div>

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
              "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-14 text-center transition-colors",
              dragOver
                ? "border-blue-500 bg-blue-50 dark:bg-blue-950/30"
                : "border-slate-300 bg-white hover:border-blue-400 dark:border-slate-600 dark:bg-slate-800"
            )}
          >
            {parsing ? (
              <>
                <ArrowPathIcon className="h-10 w-10 animate-spin text-blue-600" aria-hidden="true" />
                <span className={cx("font-semibold", ui.text)}>{t("competition_management.loading_excel_data")}</span>
                {file && <span className={cx("text-sm", ui.muted)}>{file.name}</span>}
              </>
            ) : (
              <>
                <DocumentArrowUpIcon className="h-10 w-10 text-slate-400" aria-hidden="true" />
                <span className={cx("font-semibold", ui.text)}>
                  {t("ui.competition.drop_title", "Kéo thả file Excel vào đây hoặc bấm để chọn")}
                </span>
                <span className={cx("max-w-md text-sm", ui.muted)}>{t("competition_management.file_support")}</span>
                <span className="mt-2 inline-flex h-9 items-center rounded-lg bg-blue-600 px-3.5 text-sm font-semibold text-white">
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

          <Card>
            <h3 className={cx("mb-2 text-sm font-semibold", ui.text)}>{t("competition_management.format_legend")}</h3>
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
                  <dt className="w-10 shrink-0 font-mono text-xs font-bold leading-5 text-slate-700 dark:text-slate-200">{code}</dt>
                  <dd className={ui.muted}>
                    <span className={cx("font-semibold", ui.text)}>{t(`competition_management.${key}`)}</span>
                    {" – "}
                    {t(`competition_management.${key}_desc`)}
                  </dd>
                </div>
              ))}
              <div className="flex gap-2">
                <dt className="w-10 shrink-0 font-mono text-xs font-bold leading-5 text-slate-700 dark:text-slate-200">REF</dt>
                <dd className={ui.muted}>
                  <span className={cx("font-semibold", ui.text)}>{getEventKindLabel("REF", t)}</span>
                  {" – "}
                  {t("ui.competition.format_ref_desc", "Danh sách trọng tài, nhập vào mục Trọng tài")}
                </dd>
              </div>
            </dl>
          </Card>
        </>
      )}

      {/* BƯỚC 2 & 3 */}
      {step >= 2 && file && (
        <div className="flex flex-wrap items-start gap-4">
          {/* Danh sách sheet */}
          <section aria-labelledby="cm-sheets-h" className="flex min-w-0 max-w-full flex-[1_1_320px] flex-col gap-2 lg:max-w-[420px]">
            <Card className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-xs font-extrabold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                XLSX
              </div>
              <div className="min-w-0 flex-1">
                <div className={cx("truncate font-semibold", ui.text)} title={file.name}>
                  {file.name}
                </div>
                <div className={cx("text-xs", ui.muted)}>
                  {t("ui.competition.sheet_count", "{{n}} sheet", { n: sheets.length })} · {formatBytes(file.size)}
                </div>
              </div>
              <Btn size="sm" onClick={reset} disabled={importing}>
                {t("ui.competition.change_file", "Đổi file")}
              </Btn>
            </Card>

            <div className="mt-1 flex items-center justify-between gap-2">
              <h3 id="cm-sheets-h" className={cx("text-sm font-semibold", ui.text)}>
                {step === 2 ? t("ui.competition.pick_sheets", "Chọn sheet cần nhập") : t("ui.competition.sheets_to_import", "Sheet sẽ nhập")}
              </h3>
              {step === 2 && selectable.length > 0 && (
                <Btn
                  size="xs"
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
              <Card padded={false}>
                <EmptyState icon={ExclamationTriangleIcon} title={t("ui.competition.no_sheet", "Không có sheet nào để nhập")} />
              </Card>
            )}

            {(step === 2 ? sheets : selected).map((s) => {
              const disabled = s.status !== "ok";
              const isActive = s.name === activeName;
              return (
                <div
                  key={s.name}
                  className={cx(
                    "flex items-center gap-3 rounded-xl border bg-white px-3 py-2.5 dark:bg-slate-800",
                    isActive ? "border-blue-500 ring-2 ring-blue-500/20" : "border-slate-200 dark:border-slate-700",
                    disabled && "opacity-70"
                  )}
                >
                  {step === 2 && (
                    <input
                      type="checkbox"
                      id={`cm-sheet-${s.name}`}
                      aria-label={s.name}
                      className="h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      checked={!!checked[s.name]}
                      disabled={disabled}
                      onChange={(e) => setChecked((prev) => ({ ...prev, [s.name]: e.target.checked }))}
                    />
                  )}
                  <button type="button" onClick={() => setActiveName(s.name)} className="min-w-0 flex-1 text-left">
                    <span className={cx("block truncate font-semibold", ui.text)}>{s.name}</span>
                    <span className={cx("block truncate text-xs", ui.muted)}>{sheetMeta(s)}</span>
                  </button>
                  {s.kind && <Pill tone={EVENT_TYPE_TONE[s.kind]}>{getEventKindLabel(s.kind, t)}</Pill>}
                  {step === 2 ? statusPill(s) : null}
                </div>
              );
            })}
          </section>

          {/* Bên phải: xem trước (bước 2) hoặc xác nhận / kết quả (bước 3) */}
          <section className="flex min-w-0 flex-[999_1_520px] flex-col gap-3">
            {step === 2 && renderPreview()}

            {step === 3 && (
              <>
                <div className={ui.tableWrap}>
                  <table className={cx(ui.table, "min-w-[640px]")}>
                    <thead>
                      <tr>
                        <th scope="col" className={ui.th}>{t("ui.competition.col_sheet", "Sheet")}</th>
                        <th scope="col" className={ui.th}>{t("ui.competition.col_kind", "Loại")}</th>
                        <th scope="col" className={cx(ui.th, "text-right")}>{t("ui.competition.col_rows", "Số dòng")}</th>
                        <th scope="col" className={ui.th}>{t("ui.competition.col_note", "Ghi chú")}</th>
                        <th scope="col" className={ui.th}>{t("ui.competition.col_result", "Kết quả")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.map((s) => (
                        <tr key={s.name} className={ui.tr}>
                          <td className={cx(ui.td, "font-semibold")}>{s.name}</td>
                          <td className={ui.td}>
                            <Pill tone={EVENT_TYPE_TONE[s.kind]}>{getEventKindLabel(s.kind, t)}</Pill>
                            <span className={cx("ml-1.5 font-mono text-xs", ui.muted)}>{s.code}</span>
                          </td>
                          <td className={cx(ui.td, "text-right tabular-nums")}>{s.dataCount}</td>
                          <td className={cx(ui.td, "text-xs")}>
                            {s.code === "REF"
                              ? t("ui.competition.note_ref", "Thêm vào danh sách trọng tài")
                              : s.overwrite
                                ? <span className="text-amber-700 dark:text-amber-300">{t("ui.competition.note_overwrite", "Thay thế nội dung cùng tên đã có (kèm các trận của nó)")}</span>
                                : t("ui.competition.note_new", "Tạo nội dung mới")}
                            {s.missing.length > 0 && (
                              <div className="text-amber-700 dark:text-amber-300">
                                {t("ui.competition.st_missing", "{{n}} dòng cần xem", { n: s.missing.length })}
                              </div>
                            )}
                          </td>
                          <td className={cx(ui.td, "text-sm")}>{resultCell(s.name)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {finished && (
                  <Card className="flex flex-wrap items-center gap-3">
                    {doneCount === selected.length ? (
                      <CheckCircleIcon className="h-6 w-6 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <ExclamationTriangleIcon className="h-6 w-6 text-amber-600" aria-hidden="true" />
                    )}
                    <div className={cx("flex-1 text-sm", ui.text)}>
                      {t("ui.competition.import_summary", "Đã nhập {{ok}}/{{n}} nội dung vào dữ liệu.", { ok: doneCount, n: selected.length })}
                    </div>
                    <Btn onClick={reset}>{t("ui.competition.import_another", "Nhập file khác")}</Btn>
                    <Btn variant="primary" onClick={onBackToList}>
                      {t("ui.competition.back_to_list", "Về danh sách nội dung")}
                    </Btn>
                  </Card>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {/* Thanh dính đáy */}
      {step >= 2 && file && !finished && (
        <StickyActionBar>
          <span className="min-w-[240px] flex-1 text-sm">
            <b>{t("ui.competition.n_selected", "{{n}} nội dung đã chọn", { n: selected.length })}</b>
            {selectedWithIssues.length > 0 && (
              <> · {t("ui.competition.n_with_issues", "{{n}} sheet có dòng cần xem lại", { n: selectedWithIssues.length })}</>
            )}
            {" · "}
            {importing ? (
              <b>{t("ui.competition.writing", "Đang ghi vào dữ liệu…")}</b>
            ) : (
              <b>{t("ui.competition.nothing_written", "Chưa có gì được ghi vào dữ liệu")}</b>
            )}
          </span>
          {step === 2 ? (
            <>
              <Btn onClick={reset}>{t("ui.competition.back", "Quay lại")}</Btn>
              <Btn variant="primary" disabled={selected.length === 0} onClick={() => setStep(3)}>
                {t("ui.competition.continue_confirm", "Tiếp tục xác nhận")}
              </Btn>
            </>
          ) : (
            <>
              <Btn onClick={() => setStep(2)} disabled={importing || !!results}>
                {t("ui.competition.back", "Quay lại")}
              </Btn>
              <Btn variant="primary" loading={importing} disabled={selected.length === 0 || !!results} onClick={runImport}>
                {t("ui.competition.import_n", "Nhập {{n}} nội dung", { n: selected.length })}
              </Btn>
            </>
          )}
        </StickyActionBar>
      )}
    </div>
  );
}
