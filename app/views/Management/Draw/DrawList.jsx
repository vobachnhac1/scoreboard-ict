import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as XLSX from "xlsx";
import { ArrowUpTrayIcon } from "@heroicons/react/24/outline";
import { Btn, Card, EmptyState, Kbd, PageHeader, StatCard, StatusChip, WithReason, WsDialog, cx, ui } from "../../../components/ui";
import { DRAW_PATH, api, disciplineLabel, entryCountLabel, errMsg, hotkeyAllowed, printContext, statusOf } from "./drawUtils";
import PrintSheets from "./PrintSheets";
import DrawIssues from "./components/DrawIssues";

const COMPETITION_PATH = "/management/general-setting/competition-management";

/** Figma D1 · Nội dung cần bốc thăm */
export default function DrawList({ t }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [printJob, setPrintJob] = useState(null);
  const [printing, setPrinting] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await api.list());
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const contents = data?.contents || [];
  const stats = data?.stats || {};
  const printable = contents.filter((c) => c.status !== "new");
  const nextId = contents.find((c) => c.status === "new" && !statusOf(t, c).single)?.id;

  const printAll = useCallback(async () => {
    if (!printable.length || printing) return;
    setPrinting(true);
    try {
      const [full, ctx] = await Promise.all([Promise.all(printable.map((c) => api.get(c.id))), printContext()]);
      setPrintJob({ contents: full.filter((c) => c.draw && (c.kind !== "DK" || c.entries.length > 1)), ...ctx, seq: Date.now() });
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setPrinting(false);
    }
  }, [printable, printing]);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        printAll();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [printAll]);

  const open = (c) => navigate(`${DRAW_PATH}/${c.id}`);

  return (
    <div>
      <PageHeader
        breadcrumb={[
          { label: t("ui.nav.group_prepare", "Chuẩn bị giải") },
          {
            label: t("ui.draw.crumb_list", {
              n: stats.total || 0,
              m: stats.created || 0,
              defaultValue: "{{n}} nội dung · {{m}} đã tạo trận",
            }),
          },
        ]}
        title={t("ui.draw.title", "Bốc thăm")}
        actions={
          <>
            <Btn onClick={() => setImportOpen(true)}>{t("ui.draw.import_excel", "Nhập từ Excel")}</Btn>
            {/* Chuẩn ERP: nút khoá có lý do */}
            <WithReason reason={!printable.length ? t("ui.draw.print_disabled", "Chưa có nội dung đã bốc thăm để in") : null}>
              <Btn onClick={printAll} disabled={!printable.length} loading={printing} data-testid="draw-print-all">
                {t("ui.draw.print_all", "In sơ đồ / thứ tự")}
                <span aria-hidden="true">
                  <Kbd className="ml-2">Ctrl P</Kbd>
                </span>
              </Btn>
            </WithReason>
          </>
        }
      />

      {/* Chuẩn ERP: lỗi nói rõ cần làm gì + nút xử lý */}
      <DrawIssues
        items={[
          error && {
            key: "err",
            tone: "danger",
            title: t("ui.draw.err_list", "Không tải được danh sách bốc thăm"),
            hint: error,
            actions: [{ key: "retry", label: t("ui.draw.retry", "Thử lại"), onClick: load }],
          },
          stats.drawn > 0 && {
            key: "drawn",
            tone: "warning",
            title: t("ui.draw.warn_drawn", { n: stats.drawn, defaultValue: "{{n}} nội dung đã bốc thăm nhưng chưa tạo trận" }),
            hint: t("ui.draw.warn_drawn_hint", "Mở từng nội dung, kiểm tra sơ đồ rồi bấm Tạo trận để đưa vào danh sách thi đấu"),
          },
        ]}
      />

      <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-3">
        <StatCard label={t("ui.draw.stat_created", "Đã tạo trận")} value={stats.created || 0} tone="success" />
        <StatCard label={t("ui.draw.stat_drawn", "Đã bốc thăm, chưa tạo trận")} value={stats.drawn || 0} tone="warning" />
        <StatCard label={t("ui.draw.stat_pending", "Chưa bốc thăm")} value={stats.pending || 0} tone="neutral" />
      </div>

      {data && !contents.length ? (
        <Card padded={false}>
          <EmptyState
            icon={ArrowUpTrayIcon}
            title={t("ui.draw.empty_title", "Chưa có nội dung cần bốc thăm")}
            description={t(
              "ui.draw.empty_desc",
              "Nhập danh sách đăng ký từ Excel: sheet HC cho Đối kháng, sheet DOL / SOL / TUV / DAL / VON cho Quyền và Võ nhạc."
            )}
            action={
              <Btn variant="primary" onClick={() => setImportOpen(true)}>
                {t("ui.draw.import_excel", "Nhập từ Excel")}
              </Btn>
            }
          />
        </Card>
      ) : (
        <div className={ui.tableWrap}>
          <table className={cx(ui.table, "min-w-[860px]")} data-testid="draw-list">
            <thead>
              <tr>
                <th scope="col" className={ui.th}>{t("ui.draw.col_content", "Nội dung")}</th>
                <th scope="col" className={ui.th}>{t("ui.draw.col_discipline", "Môn")}</th>
                <th scope="col" className={ui.th}>{t("ui.draw.col_count", "Số VĐV")}</th>
                <th scope="col" className={ui.th}>{t("ui.draw.col_type", "Kiểu bốc thăm")}</th>
                <th scope="col" className={ui.th}>{t("ui.draw.col_status", "Trạng thái")}</th>
                <th scope="col" className={ui.th}>
                  <span className="sr-only">{t("ui.draw.col_action", "Thao tác")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {contents.map((c) => {
                const st = statusOf(t, c);
                const dim = st.single;
                return (
                  <tr key={c.id} className={cx(ui.tr, "cursor-pointer hover:bg-ws-subtle/50", dim && "text-ws-muted")} onClick={() => open(c)} data-testid="draw-row">
                    <td className={cx(ui.td, "min-w-[200px] font-medium", dim && "text-ws-muted")}>
                      {c.name}
                      {c.weight && c.kind === "DK" && <span className={cx("ml-2 text-xs font-normal", ui.muted)}>{c.weight}</span>}
                    </td>
                    <td className={cx(ui.td, ui.muted)}>{disciplineLabel(t, c)}</td>
                    <td className={cx(ui.td, "tabular-nums", dim && "text-ws-muted")}>{entryCountLabel(t, c)}</td>
                    <td className={cx(ui.td, ui.muted)}>
                      {c.kind === "DK" ? t("ui.draw.type_bracket", "Sơ đồ nhánh") : t("ui.draw.type_order", "Thứ tự lượt")}
                    </td>
                    <td className={ui.td}>
                      <StatusChip tone={st.tone} className={dim ? "text-ws-muted" : ""}>
                        {st.text}
                      </StatusChip>
                    </td>
                    <td className={cx(ui.td, "w-40 text-right")}>
                      <Btn
                        size="sm"
                        className="w-32"
                        // Chuẩn ERP: một nút chính – chỉ nội dung cần bốc kế tiếp
                        variant={c.id === nextId ? "primary" : "secondary"}
                        onClick={(e) => {
                          e.stopPropagation();
                          open(c);
                        }}
                        aria-label={`${c.status === "new" && !dim ? t("ui.draw.do_draw", "Bốc thăm") : t("ui.draw.view", "Xem")}: ${c.name}`}
                      >
                        {dim
                          ? t("ui.draw.view", "Xem")
                          : c.status === "new"
                            ? t("ui.draw.do_draw", "Bốc thăm")
                            : c.kind === "DK"
                              ? t("ui.draw.view_bracket", "Xem sơ đồ")
                              : t("ui.draw.view_order", "Xem thứ tự")}
                      </Btn>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ImportDialog
        t={t}
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onDone={(d) => setData({ contents: d.contents, stats: d.stats })}
        onLegacy={() => navigate(`${COMPETITION_PATH}?view=bracket`)}
      />
      {printJob && <PrintSheets key={printJob.seq} t={t} job={printJob} onDone={() => setPrintJob(null)} />}
    </div>
  );
}

const SKIP_REASON = {
  already_drawn: ["ui.draw.skip_drawn", "sheet DK đã là sơ đồ – nhập ở Giải & nội dung"],
  unsupported: ["ui.draw.skip_unsupported", "không phải danh sách đăng ký"],
  empty: ["ui.draw.skip_empty", "không có VĐV"],
  invalid: ["ui.draw.skip_invalid", "sai định dạng"],
  locked: ["ui.draw.skip_locked", "đã tạo trận – giữ nguyên"],
};

/** Nhập danh sách đăng ký từ Excel (sheet HC, DOL, SOL, TUV, DAL, VON) */
function ImportDialog({ t, open, onClose, onDone, onLegacy }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (open) {
      setResult(null);
      setError(null);
    }
  }, [open]);

  const pick = async (file) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const sheets = wb.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: null }) }));
      const d = await api.importSheets({ file_name: file.name, sheets });
      setResult(d);
      onDone(d);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <WsDialog
      open={open}
      onClose={onClose}
      width={560}
      title={t("ui.draw.import_title", "Nhập danh sách đăng ký")}
      description={t(
        "ui.draw.import_desc",
        "Sheet HC (STT, Hạng cân, Nhóm thi, Họ tên, Đơn vị, Năm sinh, Thứ tự ưu tiên) cho Đối kháng; sheet DOL / SOL / TUV / DAL / VON cho Quyền và Võ nhạc. Nội dung trùng tên chưa tạo trận sẽ được thay danh sách."
      )}
      footer={
        <>
          <Btn onClick={onClose}>{result ? t("ui.draw.close", "Đóng") : t("ui.draw.cancel", "Huỷ")}</Btn>
          <Btn variant="primary" loading={busy} onClick={() => fileRef.current?.click()} data-testid="draw-import-pick">
            {t("ui.draw.pick_file", "Chọn tệp Excel")}
          </Btn>
        </>
      }
    >
      <input
        ref={fileRef}
        type="file"
        accept=".xlsx,.xls"
        className="sr-only"
        aria-label={t("ui.draw.pick_file", "Chọn tệp Excel")}
        data-testid="draw-import-file"
        onChange={(e) => pick(e.target.files?.[0])}
      />
      {error && (
        <p role="alert" className="text-sm text-status-danger">
          {error}
        </p>
      )}
      {result && (
        <div className="flex flex-col gap-2 text-sm" data-testid="draw-import-result">
          <p className={ui.text}>
            {t("ui.draw.import_ok", {
              a: result.added,
              r: result.replaced,
              defaultValue: "Đã thêm {{a}} nội dung, thay danh sách {{r}} nội dung.",
            })}
          </p>
          {result.skipped?.length > 0 && (
            <div>
              <p className={ui.muted}>{t("ui.draw.import_skipped", { n: result.skipped.length, defaultValue: "Bỏ qua {{n}} sheet:" })}</p>
              <ul className="mt-1 flex flex-col">
                {result.skipped.map((s, i) => {
                  const [k, d] = SKIP_REASON[s.reason] || ["", s.reason];
                  return (
                    <li key={i} className="border-t border-ws-line py-1.5">
                      <span className={ui.text}>{s.name || s.sheet}</span>
                      <span className={ui.muted}> · {k ? t(k, d) : d}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
      <p className={cx("mt-4 text-xs", ui.muted)}>
        {t("ui.draw.legacy_hint", "Cần gộp nhiều hạng cân vào một danh sách trận như trước?")}{" "}
        <button type="button" className="font-medium text-ws-primary hover:underline" onClick={onLegacy}>
          {t("ui.draw.legacy_link", "Tạo sơ đồ gộp từ Excel")}
        </button>
      </p>
    </WsDialog>
  );
}
