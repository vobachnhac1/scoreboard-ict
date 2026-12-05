import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { CloudArrowDownIcon, ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { Btn, Card, EmptyState, Kbd, StatCard, StatusChip, WsDialog, cx, ui } from "../../../../../components/ui";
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

export default function OnlineEventsPanel({ onImported, showError, showSuccess, headerSlot }) {
  const { t } = useTranslation();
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
  };

  const courtOptions = useMemo(() => Array.from({ length: Math.max(1, Number(selected?.courts) || 1) }, (_, i) => i + 1), [selected]);

  const doPreview = async () => {
    if (!selected) return;
    setBusy("preview");
    try {
      const data = await cloudApi.onlinePreview(selected.id, court);
      setPreview({ source: "server", data });
      setExpanded({});
    } catch (e) {
      showError(errText(e));
    } finally {
      setBusy(null);
    }
  };

  // Figma S6b: kết quả nạp hiện trong hộp tổng kết (ở lại tới khi bấm Đóng), không dùng thông báo nổi tự tắt
  const reportImported = (data) => {
    setLastImport(data);
  };

  const doImport = async () => {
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
    try {
      const text = await f.text();
      const data = await cloudApi.onlinePreviewFile(text);
      setPreview({ source: "file", data, fileText: text, fileName: f.name });
      setExpanded({});
    } catch (e) {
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

  // Enter = nạp khi đã xem trước (không gõ trong ô nào)
  const importRef = useRef(null);
  importRef.current = (serverImportable || fileImportable) && !busy ? doImport : null;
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
  const h3 = "text-[20px] font-semibold leading-7 text-ws-text";

  return (
    <div className="flex flex-col gap-6">
      {headerSlot ? createPortal(headerActions, headerSlot) : <div className="flex justify-end gap-3">{headerActions}</div>}
      <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" onChange={onFile} aria-label={t("ui.online.import_file", "Nhập gói từ file")} />

      {/* Danh sách giải từ máy chủ */}
      <Card className="flex flex-col gap-3 px-6 py-5">
        <h3 className={h3}>{t("ui.online.events_title", "Giải trên cổng đăng ký")}</h3>

        {listError && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-ws-line bg-ws-subtle p-3 text-sm text-ws-text shadow-[inset_4px_0_0_var(--status-warning)]">
            <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 flex-none text-status-warning" aria-hidden="true" />
            <span>{errText(listError)}</span>
          </div>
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
                  <th className={cx(ui.th, "w-[170px]")}>{t("ui.online.col_dates", "Ngày thi")}</th>
                  <th className={cx(ui.th, "w-[110px]")}>{t("ui.online.col_courts", "Số sân")}</th>
                  <th className={cx(ui.th, "w-[220px]")}>{t("ui.online.col_version", "Trên máy / mới nhất")}</th>
                  <th className={cx(ui.th, "w-[160px]")}>{t("ui.online.col_status", "Trạng thái")}</th>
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
                      <td className={cx(ui.td, "font-medium")}>{ev.name}</td>
                      <td className={cx(ui.td, "whitespace-nowrap tabular-nums")}>{fmtRange(ev.startsAt, ev.endsAt)}</td>
                      <td className={ui.td}>{ev.courts || 1}</td>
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
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium text-ws-text">{t("ui.online.court_of_machine", "Sân của máy này")}</span>
              <select className={cx(ui.select, "w-[260px]")} value={court} onChange={(e) => { setCourt(Number(e.target.value)); setPreview(null); }}>
                {courtOptions.map((n) => (
                  <option key={n} value={n}>
                    {t("ui.online.court_n", "Sân")} {n}
                  </option>
                ))}
              </select>
            </label>
            <span className="flex-1" />
            <Btn onClick={doPreview} loading={busy === "preview"}>
              {t("ui.online.preview", "Xem trước")}
            </Btn>
            <Btn
              variant="primary"
              onClick={doImport}
              loading={busy === "import"}
              disabled={!serverImportable}
              title={!preview ? t("ui.online.preview_first", "Xem trước trước khi nạp") : undefined}
            >
              {importLabel(selected.packageVersion)}
              {serverImportable && busy !== "import" && <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>}
            </Btn>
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
              <p className="text-xs font-medium leading-4 text-ws-muted">
                {preview.source === "file" ? `${t("ui.online.from_file", "Từ file")}: ${preview.fileName} · ` : ""}
                {pv.event?.name ? `${pv.event.name} · ` : ""}
                {`${t("ui.online.generated_at", "tạo lúc")} ${fmtDateTime(pv.generatedAt)} · ${pv.divisions.length} ${t("ui.online.divisions_for_court", "nội dung cho sân này")}`}
              </p>
            </div>
            {fileImportable || preview.source === "file" ? (
              <Btn variant="primary" onClick={doImport} loading={busy === "import"} disabled={!canImport}>
                {importLabel(pv.packageVersion)}
                {fileImportable && busy !== "import" && <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>}
              </Btn>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4" data-testid="online-preview-stats">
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
                    <th className={cx(ui.th, "w-[140px]")}>{t("ui.online.col_kind", "Loại")}</th>
                    <th className={ui.th}>{t("ui.online.col_change", "Thay đổi")}</th>
                    <th className={cx(ui.th, "w-[260px]")}>{t("ui.online.col_mode", "Cách nạp")}</th>
                    <th className={cx(ui.th, "w-[110px]")}>
                      <span className="sr-only">{t("ui.online.details", "Chi tiết")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pv.divisions.map((d) => (
                    <React.Fragment key={d.id}>
                      <tr className={cx(ui.tr, "h-12", d.mode === "conflict" && "bg-ws-subtle shadow-[inset_4px_0_0_var(--status-warning)]")}>
                        <td className={ui.td}>
                          {d.name}
                          <div className="text-xs font-medium text-ws-muted">
                            {d.total} {t("ui.online.items", "trận/bài")}
                            {d.localVersion != null ? ` · ${t("ui.online.on_machine", "trên máy")} v${d.localVersion}` : ""}
                          </div>
                        </td>
                        <td className={ui.td}>
                          {t(`ui.online.kind_${d.kind}`, KIND_LABEL[d.kind] || d.kind)}
                          {d.kind === "DK" && !d.drawn && <div className="text-xs text-ws-muted">{t("ui.online.auto_draw", "Máy tự bốc thăm")}</div>}
                        </td>
                        <td className={ui.td}>{changeText(d)}</td>
                        <td className={ui.td}>
                          <StatusChip tone={MODE_TONE[d.mode] || "neutral"}>{MODE_LABEL[d.mode] || d.mode}</StatusChip>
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
                            <td className={cx(ui.td, "pl-8 text-xs")} colSpan={2}>
                              #{c.matchNo} · {c.label}
                              {c.before && c.before !== c.label && <div className="text-ws-muted">{t("ui.online.before", "Trên máy")}: {c.before}</div>}
                            </td>
                            <td className={cx(ui.td, "text-xs")} colSpan={3}>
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
              <li key={l.eventId} className="text-ws-text">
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
              ]
                .filter(Boolean)
                .join(" · ") + "."
            : ""
        }
        footer={
          <Btn variant="primary" autoFocus onClick={() => setLastImport(null)}>
            {t("common.close", "Đóng")}
            <span aria-hidden="true">
              <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>
            </span>
          </Btn>
        }
      >
        <div data-testid="online-import-result" className="flex flex-col gap-3 text-sm">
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
          {lastImport?.ack && lastImport.ack.ok === false && (
            <p className="rounded-lg bg-ws-subtle px-3.5 py-2.5 text-status-warning">
              {t("ui.online.ack_failed2", "Chưa báo được cho cổng đăng ký (mất mạng). Dữ liệu trên máy vẫn dùng bình thường.")}
            </p>
          )}
        </div>
      </WsDialog>
    </div>
  );
}
