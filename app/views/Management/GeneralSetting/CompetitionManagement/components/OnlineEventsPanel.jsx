import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { CheckIcon, CloudArrowDownIcon, ExclamationTriangleIcon, XCircleIcon } from "@heroicons/react/24/outline";
import { Btn, Card, EmptyState, Kbd, StatCard, StatusChip, WithReason, WsDialog, cx, ui } from "../../../../../components/ui";
import { cloudApi, fmtDateTime } from "../../../../../common/cloudApi";

/**
 * "Giải trực tuyến": giải đăng ký trên cổng → xem trước → nạp về máy chấm.
 * Hai nguồn: máy chủ (cần bản quyền + internet) hoặc file gói từ USB (không cần mạng).
 */
const KIND_LABEL = { DK: "Đối kháng", DOL: "Đơn luyện", SOL: "Song luyện", DAL: "Đa luyện", TUV: "Tự vệ", VON: "Võ nhạc" };
// Figma M4: cách nạp / hành động = StatusChip (chấm màu + chữ)
const MODE_TONE = { new: "success", replace: "info", partial: "info", version_only: "neutral", same_version: "neutral", conflict: "danger", locked: "warning" };
const ACTION_TONE = { add: "success", update: "info", skip: "warning", remove: "neutral" };

const fmtDate = (d) => {
  if (!d) return "—";
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? String(d) : x.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
};
/** "28–30/11/2026" khi cùng tháng, ngược lại "28/11/2026 – 02/12/2026" */
const fmtRange = (a, b) => {
  const A = fmtDate(a);
  const B = fmtDate(b);
  if (!a || !b || A === B) return A === "—" ? B : A;
  if (A.slice(3) === B.slice(3)) return `${A.slice(0, 2)}–${B}`;
  return `${A} – ${B}`;
};

/**
 * Chuẩn ERP: dòng trạng thái "việc gì · cần làm gì" + nút xử lý. Dải nhấn viền trái → KHÔNG bo góc.
 * Chỉ lỗi danh sách giải dùng role="alert" (e2e ONL-UI-05 đếm đúng 1 alert); các dòng khác role="status".
 */
const LINE_TONES = {
  danger: "border-l-status-danger bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-100",
  warning: "border-l-status-warning bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100",
  info: "border-l-status-info bg-blue-50 text-blue-900 dark:bg-blue-950/40 dark:text-blue-100",
};
const StatusLine = ({ tone = "warning", role = "status", title, children, actions, testId }) => {
  const Icon = tone === "danger" ? XCircleIcon : ExclamationTriangleIcon;
  return (
    <div role={role} data-testid={testId} className={cx("flex flex-wrap items-center gap-x-4 gap-y-2 border-l-4 px-4 py-2.5 text-sm", LINE_TONES[tone] || LINE_TONES.warning)}>
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="min-w-[240px] flex-1 break-words">
        {title && <span className="font-semibold">{title}</span>}
        {title && children ? " · " : null}
        {children}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
};

export default function OnlineEventsPanel({ onImported, showError, showSuccess, headerSlot, onOpenList }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // Lỗi khi xem trước / nạp: giữ lại trên màn (thông báo nổi vẫn hiện như cũ cho e2e) – tự hết khi thao tác lại
  const [actionError, setActionError] = useState(null);
  // Hộp xác nhận nạp đè dữ liệu đang có trên máy
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const fileRef = useRef(null);

  const [events, setEvents] = useState([]);
  const [local, setLocal] = useState([]);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState(null);

  const [selectedId, setSelectedId] = useState(null);
  const [court, setCourt] = useState(1);
  const [busy, setBusy] = useState(null); // 'preview' | 'import' | 'file'
  const [preview, setPreview] = useState(null); // { source: 'server'|'file', data, fileText?, fileName? }
  const [expanded, setExpanded] = useState({});
  // Figma S6b: kết quả nạp ở lại trên màn, danh sách bị bỏ qua không bị cắt (bản cũ: thông báo nổi tự tắt)
  const [lastImport, setLastImport] = useState(null);

  const MODE_LABEL = {
    new: t("ui.online.mode_new", "Thêm mới"),
    replace: t("ui.online.mode_replace", "Thay toàn bộ (chưa thi)"),
    partial: t("ui.online.mode_partial", "Cập nhật trận chưa thi"),
    version_only: t("ui.online.mode_version_only", "Không đổi nội dung"),
    same_version: t("ui.online.mode_same_version", "Đã có bản này"),
    locked: t("ui.online.mode_locked", "Đã chốt kết quả – không nạp đè"),
    conflict: t("ui.online.mode_conflict", "Không nạp được (đổi loại nội dung đã thi)"),
  };
  const ACTION_LABEL = {
    add: t("ui.online.act_add", "Thêm mới"),
    update: t("ui.online.act_update", "Áp dụng"),
    skip: t("ui.online.act_skip", "Giữ nguyên vì đã thi"),
    remove: t("ui.online.act_remove", "Xoá (chưa thi)"),
  };

  /** Thông báo lỗi dễ hiểu theo mã lỗi của máy chủ nội bộ */
  const errText = (e) => {
    if (!e) return "";
    if (e.code === "NO_TOKEN" || e.needReactivation)
      return t("ui.online.err_no_token", "Máy chưa kích hoạt bản quyền (hoặc cần kích hoạt lại). Vào Bản quyền để kích hoạt khi có internet, hoặc dùng \"Nhập gói từ file\".");
    if (e.code === "NETWORK_ERROR")
      return t("ui.online.err_network", "Mất kết nối máy chủ. Kiểm tra internet hoặc dùng \"Nhập gói từ file\" (USB).");
    if (e.code === "BAD_PACKAGE")
      return `${t("ui.online.err_bad_package", "Gói dữ liệu bị lỗi")}${e.detail ? `: ${e.detail}` : ""}. ${t("ui.online.err_bad_package_hint", "Hãy tải lại gói từ cổng.")}`;
    return e.message || String(e);
  };

  /** Tiêu đề ngắn + nút xử lý theo mã lỗi (Chuẩn ERP: nguyên nhân + việc cần làm) */
  const errTitle = (e) => {
    if (!e) return "";
    if (e.code === "NO_TOKEN" || e.needReactivation) return t("ui.online.errt_no_token", "Máy chưa kích hoạt bản quyền");
    if (e.code === "NETWORK_ERROR") return t("ui.online.errt_network", "Không kết nối được cổng đăng ký");
    if (e.code === "BAD_PACKAGE") return t("ui.online.errt_bad_package", "Gói không dùng được");
    if (e.status === 404) return t("ui.online.errt_not_found", "Không tìm thấy giải hoặc gói chưa phát hành");
    if (e.status === 403 || e.status === 401) return t("ui.online.errt_forbidden", "Bản quyền không có quyền tải giải này");
    return t("ui.online.errt_other", "Không thực hiện được");
  };
  const licenseBtn = (
    <Btn key="lic" size="sm" onClick={() => navigate("/license-activation")}>
      {t("ui.online.open_license", "Mở Bản quyền")}
    </Btn>
  );
  const fileBtn = (
    <Btn key="file" size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
      {t("ui.online.pick_file_short", "Chọn file gói")}
    </Btn>
  );

  const load = async () => {
    setLoading(true);
    setListError(null);
    try {
      setLocal(await cloudApi.onlineLocal());
    } catch (e) {
      setLocal([]);
    }
    try {
      const list = await cloudApi.onlineEvents();
      setEvents(list || []);
      if (list?.length && !list.some((e) => e.id === selectedId)) pick(list[0]);
    } catch (e) {
      setEvents([]);
      setListError(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const localOf = (id) => local.find((l) => String(l.eventId) === String(id));
  const selected = events.find((e) => e.id === selectedId) || null;

  const pick = (ev) => {
    setSelectedId(ev.id);
    const l = localOf(ev.id);
    setCourt(ev.myCourtNo || l?.courts?.[0] || 1);
    setPreview(null);
    setActionError(null);
  };

  const courtOptions = useMemo(() => Array.from({ length: Math.max(1, Number(selected?.courts) || 1) }, (_, i) => i + 1), [selected]);

  const doPreview = async () => {
    if (!selected) return;
    setBusy("preview");
    setActionError(null);
    try {
      const data = await cloudApi.onlinePreview(selected.id, court);
      setPreview({ source: "server", data });
      setExpanded({});
    } catch (e) {
      setActionError({ e, at: "preview" });
      showError(errText(e));
    } finally {
      setBusy(null);
    }
  };

  // Figma S6b: kết quả nạp hiện trong hộp tổng kết (ở lại tới khi bấm Đóng), không dùng thông báo nổi tự tắt
  const reportImported = (data) => {
    setLastImport(data);
  };

  // Nạp: nếu gói thay / xoá dữ liệu đang có trên máy → hỏi trước (nút đỏ, nói rõ phần bị thay)
  const requestImport = () => {
    if (overwriteList.length) setConfirmOverwrite(true);
    else doImport();
  };

  const doImport = async () => {
    setConfirmOverwrite(false);
    setActionError(null);
    setBusy("import");
    try {
      let data;
      if (preview?.source === "file") data = await cloudApi.onlineImportFile(preview.fileText);
      else data = await cloudApi.onlineImport(selected.id, court);
      reportImported(data);
      setPreview(null);
      await load();
      onImported && onImported();
    } catch (e) {
      setActionError({ e, at: "import" });
      showError(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (ev) => {
    const f = ev.target.files?.[0];
    ev.target.value = "";
    if (!f) return;
    setBusy("file");
    setActionError(null);
    try {
      const text = await f.text();
      const data = await cloudApi.onlinePreviewFile(text);
      setPreview({ source: "file", data, fileText: text, fileName: f.name });
      setExpanded({});
    } catch (e) {
      // Gói lỗi: không hiện xem trước cũ (e2e ONL-UI-04)
      setPreview(null);
      setActionError({ e, at: "file", fileName: f.name });
      showError(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const versionPill = (ev) => {
    const l = localOf(ev.id);
    if (!l) return <StatusChip>{t("ui.online.not_imported", "Chưa nạp")}</StatusChip>;
    if (Number(l.packageVersion) >= Number(ev.packageVersion)) return <StatusChip tone="success">{t("ui.online.up_to_date", "Mới nhất")}</StatusChip>;
    return <StatusChip tone="warning">{t("ui.online.has_update", "Có bản mới")}</StatusChip>;
  };

  // Figma S6a: cột "Thay đổi" mô tả bằng lời
  const changeText = (d) => {
    const c = d.counts || {};
    if (d.mode === "conflict") return t("ui.online.chg_conflict", "Trên cổng đổi loại nội dung nhưng máy đã thi");
    if (d.mode === "new") {
      return [
        t("ui.online.chg_new", "Mới trên cổng"),
        t("ui.online.chg_items", "{{n}} trận/bài", { n: d.total }),
        d.kind === "DK" && !d.drawn ? t("ui.online.auto_draw_short", "máy tự bốc thăm") : null,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    const parts = [
      c.add ? t("ui.online.chg_add", "{{n}} trận thêm", { n: c.add }) : null,
      c.update ? t("ui.online.chg_update", "{{n}} trận chưa thi đổi", { n: c.update }) : null,
      c.remove ? t("ui.online.chg_remove", "{{n}} trận chưa thi bị xoá", { n: c.remove }) : null,
      c.skip ? t("ui.online.chg_skip", "{{n}} trận đã thi giữ nguyên", { n: c.skip }) : null,
    ].filter(Boolean);
    return parts.length ? parts.join(" · ") : t("ui.online.chg_none", "Không có thay đổi");
  };

  const pv = preview?.data;
  const canImport = pv && pv.divisions.some((d) => !["same_version", "conflict", "locked"].includes(d.mode));
  const serverImportable = preview?.source === "server" && canImport;
  const fileImportable = preview?.source === "file" && canImport;
  // Nội dung sẽ bị thay / xoá trên máy khi nạp (để hỏi xác nhận)
  const overwriteList = (pv?.divisions || []).filter(
    (d) => ["replace", "partial"].includes(d.mode) && ((d.counts?.update || 0) + (d.counts?.remove || 0) > 0 || d.mode === "replace")
  );
  const conflictDivs = (pv?.divisions || []).filter((d) => d.mode === "conflict");
  const lockedDivs = (pv?.divisions || []).filter((d) => d.mode === "locked");
  const allSame = pv && pv.divisions.length > 0 && pv.divisions.every((d) => d.mode === "same_version");
  /** Lý do nút Nạp bị khoá (Chuẩn ERP: khoá phải nói vì sao) */
  const importBlockReason = !preview
    ? t("ui.online.preview_first", "Xem trước trước khi nạp")
    : !pv?.divisions?.length
      ? t("ui.online.reason_empty", "Gói không có nội dung nào cho sân này")
      : allSame
        ? t("ui.online.reason_same", "Máy đã có bản này – không cần nạp lại")
        : !canImport
          ? t("ui.online.reason_none", "Không có nội dung nào nạp được (đã chốt hoặc xung đột)")
          : null;
  // Bước hiện tại (Figma M4: chọn giải → xem trước gói → nạp → kết quả)
  const step = lastImport ? 4 : pv ? 3 : selected ? 2 : 1;

  // Enter = nạp khi đã xem trước (không gõ trong ô nào)
  const importRef = useRef(null);
  importRef.current = (serverImportable || fileImportable) && !busy && !confirmOverwrite ? requestImport : null;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Enter" || !importRef.current) return;
      const tag = (document.activeElement?.tagName || "").toLowerCase();
      if (["input", "textarea", "select", "button", "a"].includes(tag)) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      importRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const importLabel = (v) => `${t("ui.online.import_v", "Nạp")} v${v} ${t("ui.online.to_machine", "về máy")}`;
  const headerActions = (
    <>
      <Btn onClick={() => fileRef.current?.click()} loading={busy === "file"}>
        {t("ui.online.import_file", "Nhập gói từ file")}
      </Btn>
      <Btn onClick={load} loading={loading}>
        {t("ui.online.reload", "Tải lại")}
      </Btn>
    </>
  );
  // Chuẩn ERP: tiêu đề mục 16/600
  const h3 = "text-base font-semibold leading-6 text-ws-text";
  const STEPS = [
    t("ui.online.step_pick", "Chọn giải"),
    t("ui.online.step_preview", "Xem trước gói"),
    t("ui.online.step_import", "Nạp vào máy"),
    t("ui.online.step_result", "Kết quả"),
  ];

  return (
    <div className="flex flex-col gap-6">
      {headerSlot ? createPortal(headerActions, headerSlot) : <div className="flex justify-end gap-3">{headerActions}</div>}
      <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" onChange={onFile} aria-label={t("ui.online.import_file", "Nhập gói từ file")} />

      {/* Chuẩn ERP: các bước của luồng nạp gói */}
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" aria-label={t("ui.online.steps", "Các bước")} data-testid="online-steps">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const done = n < step;
          const cur = n === step;
          return (
            <li key={label} className="flex items-center gap-2" aria-current={cur ? "step" : undefined}>
              {i > 0 && <span aria-hidden="true" className="h-px w-6 bg-ws-line" />}
              <span
                className={cx(
                  "inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                  done ? "bg-status-success text-white" : cur ? "bg-ws-primary text-ws-on-primary" : "border border-ws-control text-ws-muted"
                )}
              >
                {done ? <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" /> : n}
              </span>
              <span className={cx(cur ? "font-semibold text-ws-text" : "text-ws-muted")}>{label}</span>
            </li>
          );
        })}
      </ol>

      {/* Lỗi xem trước / nạp / file gói – ở lại tới khi thao tác lại */}
      {actionError && (
        <StatusLine
          tone="danger"
          testId="online-action-error"
          title={errTitle(actionError.e)}
          actions={
            actionError.at === "file"
              ? [fileBtn]
              : actionError.e?.code === "NO_TOKEN" || actionError.e?.needReactivation
                ? [licenseBtn, fileBtn]
                : [
                    <Btn key="retry" size="sm" onClick={actionError.at === "import" ? requestImport : doPreview} disabled={!!busy}>
                      {t("ui.online.retry", "Thử lại")}
                    </Btn>,
                    actionError.e?.code === "NETWORK_ERROR" ? fileBtn : null,
                  ]
          }
        >
          {actionError.fileName ? `${actionError.fileName}: ` : ""}
          {errText(actionError.e)}
        </StatusLine>
      )}

      {/* Danh sách giải từ máy chủ */}
      <Card className="flex flex-col gap-3 px-6 py-5">
        <h3 className={h3}>{t("ui.online.events_title", "Giải trên cổng đăng ký")}</h3>

        {listError && (
          <StatusLine
            role="alert"
            tone={listError.code === "NETWORK_ERROR" ? "warning" : "danger"}
            title={errTitle(listError)}
            actions={listError.code === "NO_TOKEN" || listError.needReactivation ? [licenseBtn, fileBtn] : [fileBtn]}
          >
            {errText(listError)}
          </StatusLine>
        )}

        {!listError && !loading && events.length === 0 && (
          <EmptyState
            icon={CloudArrowDownIcon}
            title={t("ui.online.no_events", "Chưa có giải trực tuyến")}
            description={t("ui.online.no_events_desc", "Tạo giải và khoá danh sách trên cổng khách hàng, sau đó tải lại.")}
          />
        )}

        {events.length > 0 && (
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th className={cx(ui.th, "w-12")}>
                    <span className="sr-only">{t("ui.online.pick", "Chọn")}</span>
                  </th>
                  <th className={ui.th}>{t("ui.online.col_name", "Giải")}</th>
                  <th className={cx(ui.th, "w-[1%]")}>{t("ui.online.col_dates", "Ngày thi")}</th>
                  <th className={cx(ui.th, "w-[1%]")}>{t("ui.online.col_courts", "Số sân")}</th>
                  <th className={cx(ui.th, "w-[1%]")}>{t("ui.online.col_version", "Trên máy / mới nhất")}</th>
                  <th className={cx(ui.th, "w-[1%]")}>{t("ui.online.col_status", "Trạng thái")}</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => {
                  const l = localOf(ev.id);
                  const active = ev.id === selectedId;
                  return (
                    <tr
                      key={ev.id}
                      className={cx(ui.tr, "h-12 cursor-pointer hover:bg-ws-subtle", active && "bg-ws-subtle shadow-[inset_4px_0_0_var(--ws-primary)]")}
                      onClick={() => pick(ev)}
                    >
                      <td className="pl-4">
                        <input
                          type="radio"
                          name="online-event"
                          checked={active}
                          onChange={() => pick(ev)}
                          aria-label={ev.name}
                          className="h-5 w-5 border-[1.5px] border-ws-control bg-ws-surface text-ws-primary focus:ring-ws-primary"
                        />
                      </td>
                      <td className={cx(ui.td, "min-w-[220px] break-words font-medium")}>
                        {ev.name}
                        {ev.location ? <div className="text-xs font-normal text-ws-muted">{ev.location}</div> : null}
                      </td>
                      <td className={cx(ui.td, "whitespace-nowrap tabular-nums")}>{fmtRange(ev.startsAt, ev.endsAt)}</td>
                      <td className={cx(ui.td, "tabular-nums")}>{ev.courts || 1}</td>
                      <td className={cx(ui.td, "whitespace-nowrap")}>
                        {l ? `v${l.packageVersion}` : "—"} / v{ev.packageVersion}
                        {l?.courts?.length ? <span className="ml-1 text-xs text-ws-muted">({t("ui.online.court", "sân")} {l.courts.join(", ")})</span> : null}
                      </td>
                      <td className={ui.td}>{versionPill(ev)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {selected && (
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="flex min-w-0 flex-col gap-1.5 text-sm">
              <span className="font-medium text-ws-text">{t("ui.online.court_of_machine", "Sân của máy này")}</span>
              <select className={cx(ui.select, "w-[260px] max-w-full")} value={court} onChange={(e) => { setCourt(Number(e.target.value)); setPreview(null); }}>
                {courtOptions.map((n) => (
                  <option key={n} value={n}>
                    {t("ui.online.court_n", "Sân")} {n}
                  </option>
                ))}
              </select>
            </label>
            <span className="flex-1" />
            {/* Chuẩn ERP: một nút chính mỗi bước – chưa xem trước: "Xem trước"; đã xem trước: "Nạp vN về máy" */}
            <Btn variant={preview ? "secondary" : "primary"} onClick={doPreview} loading={busy === "preview"}>
              {t("ui.online.preview_btn", "Xem trước")}
            </Btn>
            <WithReason reason={preview?.source === "file" ? t("ui.online.reason_file_open", "Đang xem gói từ file – nạp ở phần Xem trước bên dưới") : !serverImportable ? importBlockReason : null}>
              <Btn
                variant={serverImportable ? "primary" : "secondary"}
                onClick={requestImport}
                loading={busy === "import" && preview?.source === "server"}
                disabled={!serverImportable}
              >
                {importLabel(selected.packageVersion)}
                {serverImportable && busy !== "import" && <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>}
              </Btn>
            </WithReason>
          </div>
        )}
      </Card>

      {/* Xem trước thay đổi */}
      {pv && (
        <Card className="flex flex-col gap-3 px-6 py-5">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <h3 className={h3}>
                {`${t("ui.online.preview_title", "Xem trước")} v${pv.packageVersion}${pv.courtNo ? ` · ${t("ui.online.court_n", "Sân")} ${pv.courtNo}` : ""}`}
              </h3>
              <p className="break-words text-[13px] text-ws-muted">
                {preview.source === "file" ? `${t("ui.online.from_file", "Từ file")}: ${preview.fileName} · ` : ""}
                {pv.event?.name ? `${pv.event.name} · ` : ""}
                {`${pv.divisions.length} ${t("ui.online.divisions_for_court", "nội dung cho sân này")}`}
              </p>
              {/* Chuẩn ERP: thông tin kỹ thuật của gói thu gọn */}
              <details className="mt-1 text-xs text-ws-muted">
                <summary className="cursor-pointer select-none">{t("ui.online.pkg_details", "Chi tiết gói")}</summary>
                <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
                  <dt>{t("ui.online.generated_at_label", "Tạo lúc")}</dt>
                  <dd className="tabular-nums">{fmtDateTime(pv.generatedAt)}</dd>
                  <dt>{t("ui.online.event_id", "Mã giải")}</dt>
                  <dd className="break-all font-mono">{pv.event?.id || "—"}</dd>
                  {pv.event?.slug ? (
                    <>
                      <dt>{t("ui.online.event_slug", "Đường dẫn")}</dt>
                      <dd className="break-all font-mono">{pv.event.slug}</dd>
                    </>
                  ) : null}
                </dl>
              </details>
            </div>
            {preview.source === "file" ? (
              <WithReason reason={!fileImportable ? importBlockReason : null}>
                <Btn variant={fileImportable ? "primary" : "secondary"} onClick={requestImport} loading={busy === "import"} disabled={!canImport}>
                  {importLabel(pv.packageVersion)}
                  {fileImportable && busy !== "import" && <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>}
                </Btn>
              </WithReason>
            ) : null}
          </div>
          {/* Vấn đề của gói: mỗi loại một dòng, nói rõ cần làm gì */}
          {conflictDivs.length > 0 && (
            <StatusLine tone="danger" testId="online-preview-conflicts" title={t("ui.online.conflicts_title", "{{n}} nội dung không nạp được", { n: conflictDivs.length })}>
              {conflictDivs.map((d) => d.name).join(", ")}: {t("ui.online.conflicts_hint", "trên cổng đổi loại nội dung nhưng máy đã thi. Sửa trên cổng hoặc tạo nội dung mới; các nội dung khác vẫn nạp được.")}
            </StatusLine>
          )}
          {lockedDivs.length > 0 && (
            <StatusLine tone="warning" title={t("ui.online.locked_title", "{{n}} nội dung đã chốt kết quả trên máy", { n: lockedDivs.length })}>
              {lockedDivs.map((d) => d.name).join(", ")}: {t("ui.online.locked_hint", "sẽ giữ nguyên, không nạp đè. Muốn cập nhật thì mở chốt ở Kết quả & In trước.")}
            </StatusLine>
          )}
          {overwriteList.length > 0 && (
            <StatusLine tone="warning" testId="online-preview-overwrite" title={t("ui.online.overwrite_title", "Gói sẽ thay dữ liệu đang có trên máy")}>
              {overwriteList.map((d) => d.name).join(", ")}. {t("ui.online.overwrite_hint", "Trận đã thi luôn được giữ nguyên; bạn sẽ được hỏi lại trước khi nạp.")}
            </StatusLine>
          )}
          {allSame && (
            <StatusLine tone="info" title={t("ui.online.same_title", "Máy đã có bản này")}>
              {t("ui.online.same_hint", "Không cần nạp lại. Khi cổng phát hành bản mới, bấm Tải lại rồi Xem trước.")}
            </StatusLine>
          )}
          <div className="grid grid-cols-2 gap-4 2xl:grid-cols-4" data-testid="online-preview-stats">
            <StatCard label={t("ui.online.stat_court", "Sân của máy này")} value={pv.courtNo ? `${t("ui.online.court_n", "Sân")} ${pv.courtNo}` : "—"} />
            <StatCard label={t("ui.online.stat_divisions", "Nội dung")} value={pv.divisions.length} />
            <StatCard label={t("ui.online.stat_add_update", "Trận sẽ thêm / đổi")} value={`${pv.totals.add || 0} / ${pv.totals.update || 0}`} />
            <StatCard label={t("ui.online.stat_keep", "Trận giữ nguyên vì đã thi")} value={pv.totals.skip || 0} />
          </div>
          {pv.divisions.length === 0 ? (
            <p className="text-sm text-ws-muted">{t("ui.online.no_divisions", "Gói không có nội dung nào cho sân này.")}</p>
          ) : (
            <div className={ui.tableWrap}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th className={ui.th}>{t("ui.online.col_division", "Nội dung")}</th>
                    <th className={cx(ui.th, "w-[1%]")}>{t("ui.online.col_kind", "Loại")}</th>
                    <th className={ui.th}>{t("ui.online.col_change", "Thay đổi")}</th>
                    <th className={cx(ui.th, "w-[1%]")}>{t("ui.online.col_mode", "Cách nạp")}</th>
                    <th className={cx(ui.th, "w-[1%]")}>
                      <span className="sr-only">{t("ui.online.details", "Chi tiết")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pv.divisions.map((d) => (
                    <React.Fragment key={d.id}>
                      <tr className={cx(ui.tr, "h-12", d.mode === "conflict" && "bg-ws-subtle shadow-[inset_4px_0_0_var(--status-warning)]")}>
                        <td className={cx(ui.td, "min-w-[200px] break-words")}>
                          {d.name}
                          <div className="text-xs font-medium text-ws-muted">
                            {d.total} {t("ui.online.items", "trận/bài")}
                            {d.localVersion != null ? ` · ${t("ui.online.on_machine", "trên máy")} v${d.localVersion}` : ""}
                          </div>
                        </td>
                        <td className={cx(ui.td, "whitespace-nowrap")}>
                          {t(`ui.online.kind_${d.kind}`, KIND_LABEL[d.kind] || d.kind)}
                          {d.kind === "DK" && !d.drawn && <div className="text-xs text-ws-muted">{t("ui.online.auto_draw", "Máy tự bốc thăm")}</div>}
                        </td>
                        <td className={cx(ui.td, "min-w-[200px] break-words")}>{changeText(d)}</td>
                        <td className={ui.td}>
                          <StatusChip tone={MODE_TONE[d.mode] || "neutral"} className="!whitespace-normal">{MODE_LABEL[d.mode] || d.mode}</StatusChip>
                        </td>
                        <td className="pr-3 text-right">
                          {d.changes.length > 0 && d.mode !== "new" && (
                            <Btn size="sm" variant="ghost" onClick={() => setExpanded((x) => ({ ...x, [d.id]: !x[d.id] }))}>
                              {expanded[d.id] ? t("ui.online.hide", "Ẩn") : t("ui.online.details", "Chi tiết")}
                            </Btn>
                          )}
                        </td>
                      </tr>
                      {expanded[d.id] &&
                        d.changes.map((c) => (
                          <tr key={`${d.id}-${c.matchNo}-${c.action}`} className={cx(ui.tr, "bg-ws-subtle")}>
                            <td className={cx(ui.td, "break-words pl-8 text-xs")} colSpan={2}>
                              #{c.matchNo} · {c.label}
                              {c.before && c.before !== c.label && <div className="text-ws-muted">{t("ui.online.before", "Trên máy")}: {c.before}</div>}
                            </td>
                            <td className={cx(ui.td, "break-words text-xs")} colSpan={3}>
                              <StatusChip tone={ACTION_TONE[c.action] || "neutral"}>{ACTION_LABEL[c.action] || c.action}</StatusChip>
                              {c.status && c.status !== "WAI" && <span className="ml-2 text-ws-muted">{c.status}</span>}
                              {c.reason && <span className="ml-2 text-ws-muted">{c.reason}</span>}
                            </td>
                          </tr>
                        ))}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Giải đã nạp trên máy (xem được cả khi mất mạng) */}
      {local.length > 0 && (
        <Card className="px-6 py-5">
          <h3 className={h3}>{t("ui.online.local_title", "Đã nạp trên máy này")}</h3>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {local.map((l) => (
              <li key={l.eventId} className="break-words text-ws-text">
                <span className="font-medium">{l.eventName || l.eventId}</span>
                <span className="ml-2 text-ws-muted">
                  v{l.packageVersion} · {l.divisions.length} {t("ui.online.divisions", "nội dung")}
                  {l.courts?.length ? ` · ${t("ui.online.court_n", "Sân")} ${l.courts.join(", ")}` : ""} · {fmtDateTime(l.importedAt)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Figma S6b: tổng kết sau khi nạp */}
      <WsDialog
        open={!!lastImport}
        onClose={() => setLastImport(null)}
        width={516}
        title={t("ui.online.done_title", "Đã nạp gói v{{v}} về máy", { v: lastImport?.packageVersion ?? "" })}
        description={
          lastImport
            ? [
                lastImport.event?.name,
                lastImport.courtNo ? `${t("ui.online.court_n", "Sân")} ${lastImport.courtNo}` : null,
                t("ui.online.done_divisions", "{{ok}} / {{n}} nội dung", {
                  ok: (lastImport.divisions || []).filter((d) => d.mode !== "conflict").length,
                  n: (lastImport.divisions || []).length,
                }),
                t("ui.online.done_counts", "{{add}} trận mới, {{update}} trận cập nhật", { add: lastImport.totals?.add || 0, update: lastImport.totals?.update || 0 }),
                lastImport.totals?.remove ? t("ui.online.done_removed", "{{n}} trận chưa thi bị xoá", { n: lastImport.totals.remove }) : null,
                lastImport.skipped?.length ? t("ui.online.done_skipped_short", "{{n}} trận giữ nguyên", { n: lastImport.skipped.length }) : null,
              ]
                .filter(Boolean)
                .join(" · ") + "."
            : ""
        }
        footer={
          onOpenList ? (
            <>
              <Btn autoFocus onClick={() => setLastImport(null)}>
                {t("common.close", "Đóng")}
              </Btn>
              {/* Chuẩn ERP: một nút chính – bước tiếp theo sau khi nạp */}
              <Btn
                variant="primary"
                onClick={() => {
                  setLastImport(null);
                  onOpenList();
                }}
              >
                {t("ui.online.open_list", "Mở danh sách nội dung")}
              </Btn>
            </>
          ) : (
            <Btn variant="primary" autoFocus onClick={() => setLastImport(null)}>
              {t("common.close", "Đóng")}
              <span aria-hidden="true">
                <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>
              </span>
            </Btn>
          )
        }
      >
        <div data-testid="online-import-result" className="flex flex-col gap-3 text-sm">
          {/* Đã nạp gì: từng nội dung + số trận/bài */}
          {(lastImport?.divisions || []).filter((d) => d.mode !== "conflict" && d.mode !== "same_version" && d.mode !== "locked").length > 0 && (
            <div>
              <p className="font-medium text-ws-text">{t("ui.online.done_applied", "Đã nạp")}</p>
              <ul className="mt-1 flex max-h-40 flex-col gap-0.5 overflow-auto text-ws-muted">
                {lastImport.divisions
                  .filter((d) => d.mode !== "conflict" && d.mode !== "same_version" && d.mode !== "locked")
                  .map((d) => (
                    <li key={d.id} className="break-words">
                      {d.name} · {d.total} {t("ui.online.items", "trận/bài")} · {MODE_LABEL[d.mode] || d.mode}
                    </li>
                  ))}
              </ul>
            </div>
          )}
          {lastImport?.skipped?.length > 0 && (
            <div>
              <p className="font-medium text-ws-text">
                {t("ui.online.done_kept", "Giữ nguyên vì đã thi · {{n}} trận", { n: lastImport.skipped.length })}
              </p>
              <p className="mt-1 max-h-40 overflow-auto text-ws-muted">
                {Object.entries(
                  lastImport.skipped.reduce((acc, x) => {
                    (acc[x.divisionName] = acc[x.divisionName] || []).push(x.matchNo);
                    return acc;
                  }, {})
                )
                  .map(([name, nos]) => `${name}: ${t("ui.online.match_word", "trận")} ${nos.sort((a, b) => a - b).join(", ")}`)
                  .join(" · ")}
              </p>
            </div>
          )}
          {lastImport?.conflicts?.length > 0 && (
            <div>
              <p className="font-medium text-status-danger">
                {t("ui.online.done_conflicts", "Không nạp được · {{n}} nội dung", { n: lastImport.conflicts.length })}
              </p>
              <ul className="mt-1 flex flex-col gap-1 text-ws-muted">
                {lastImport.conflicts.map((c) => (
                  <li key={c.divisionId}>
                    {t("ui.online.done_conflict_item", "{{name}}: trên cổng đổi loại nội dung nhưng máy đã thi. Sửa trên cổng hoặc tạo nội dung mới.", { name: c.divisionName })}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {lastImport?.locked?.length > 0 && (
            <p className="break-words text-ws-muted">
              {t("ui.online.done_locked", "Giữ nguyên vì đã chốt kết quả: {{names}}", { names: lastImport.locked.map((x) => x.divisionName).join(", ") })}
            </p>
          )}
          {lastImport?.ack && lastImport.ack.ok === false && (
            <StatusLine tone="warning" title={t("ui.online.ack_failed_title", "Chưa báo được cho cổng đăng ký")}>
              {t("ui.online.ack_failed_hint", "Mất mạng. Dữ liệu trên máy vẫn dùng bình thường; lần nạp sau khi có mạng sẽ báo lại.")}
            </StatusLine>
          )}
        </div>
      </WsDialog>

      {/* Chuẩn ERP: nạp đè = nút đỏ + nói rõ phần dữ liệu trên máy bị thay */}
      <WsDialog
        open={confirmOverwrite}
        onClose={() => setConfirmOverwrite(false)}
        width={560}
        title={t("ui.online.ow_title", "Nạp đè dữ liệu trên máy?")}
        description={pv ? `${pv.event?.name || ""}${pv.courtNo ? ` · ${t("ui.online.court_n", "Sân")} ${pv.courtNo}` : ""} · v${pv.packageVersion}` : ""}
        footer={
          <>
            <Btn autoFocus onClick={() => setConfirmOverwrite(false)}>
              {t("common.cancel", "Huỷ")}
            </Btn>
            <Btn variant="danger" onClick={doImport} loading={busy === "import"}>
              {t("ui.online.ow_confirm", "Nạp và thay dữ liệu")}
            </Btn>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-sm text-ws-text" data-testid="online-overwrite-confirm">
          <p>{t("ui.online.ow_body", "Các nội dung sau đang có trên máy sẽ được thay theo gói mới:")}</p>
          <ul className="flex max-h-48 flex-col gap-1 overflow-auto">
            {overwriteList.map((d) => (
              <li key={d.id} className="break-words">
                <span className="font-medium">{d.name}</span>
                <span className="text-ws-muted">
                  {" · "}
                  {[
                    d.mode === "replace" ? t("ui.online.ow_replace", "thay toàn bộ (chưa thi)") : null,
                    d.counts?.update ? t("ui.online.chg_update", "{{n}} trận chưa thi đổi", { n: d.counts.update }) : null,
                    d.counts?.remove ? t("ui.online.chg_remove", "{{n}} trận chưa thi bị xoá", { n: d.counts.remove }) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-ws-muted">
            {t("ui.online.ow_keep", "Trận/bài đã thi và kết quả đã chốt luôn giữ nguyên. Không hoàn tác được – muốn giữ bản cũ thì sao lưu trước.")}
          </p>
        </div>
      </WsDialog>
    </div>
  );
}
