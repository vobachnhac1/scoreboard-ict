import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  CloudArrowDownIcon,
  DocumentArrowUpIcon,
  ExclamationTriangleIcon,
  EyeIcon,
} from "@heroicons/react/24/outline";
import { Btn, Card, EmptyState, Pill, SectionTitle, cx, ui } from "../../../../../components/ui";
import { cloudApi, fmtDateTime } from "../../../../../common/cloudApi";

/**
 * "Giải trực tuyến": giải đăng ký trên cổng → xem trước → nạp về máy chấm.
 * Hai nguồn: máy chủ (cần bản quyền + internet) hoặc file gói từ USB (không cần mạng).
 */
const KIND_LABEL = { DK: "Đối kháng", DOL: "Đơn luyện", SOL: "Song luyện", DAL: "Đa luyện", TUV: "Tự vệ", VON: "Võ nhạc" };
const MODE_TONE = { new: "blue", replace: "amber", partial: "amber", version_only: "slate", same_version: "green", conflict: "red" };
const ACTION_TONE = { add: "blue", update: "amber", skip: "red", remove: "slate" };

const fmtDate = (d) => {
  if (!d) return "—";
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? String(d) : x.toLocaleDateString("vi-VN");
};

export default function OnlineEventsPanel({ onImported, showError, showSuccess }) {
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

  const reportImported = (data) => {
    const tt = data.totals || {};
    const lines = [
      `${t("ui.online.imported", "Đã nạp gói")} v${data.packageVersion} – ${data.event?.name || ""}`,
      `${ACTION_LABEL.add}: ${tt.add || 0} · ${ACTION_LABEL.update}: ${tt.update || 0} · ${ACTION_LABEL.skip}: ${tt.skip || 0}`,
    ];
    if (data.ack && data.ack.ok === false) lines.push(t("ui.online.ack_failed", "Chưa báo được cho máy chủ (sẽ không ảnh hưởng dữ liệu trên máy)."));
    showSuccess(lines.join("\n"));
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
    if (!l) return <Pill tone="slate">{t("ui.online.not_imported", "Chưa nạp")}</Pill>;
    if (Number(l.packageVersion) >= Number(ev.packageVersion)) return <Pill tone="green" dot>{t("ui.online.up_to_date", "Mới nhất")}</Pill>;
    return <Pill tone="amber" dot>{t("ui.online.has_update", "Có bản mới")}</Pill>;
  };

  const pv = preview?.data;
  const canImport = pv && pv.divisions.some((d) => !["same_version", "conflict"].includes(d.mode));

  return (
    <div className="flex flex-col gap-4">
      {lastImport && (
        <Card data-testid="online-import-result">
          <SectionTitle
            title={`${t("ui.online.imported", "Đã nạp gói")} v${lastImport.packageVersion} – ${lastImport.event?.name || ""}`}
            description={`${ACTION_LABEL.add}: ${lastImport.totals?.add || 0} · ${ACTION_LABEL.update}: ${lastImport.totals?.update || 0} · ${ACTION_LABEL.skip}: ${lastImport.totals?.skip || 0}`}
            actions={
              <Btn size="sm" variant="ghost" onClick={() => setLastImport(null)}>
                {t("common.close", "Đóng")}
              </Btn>
            }
          />
          {lastImport.skipped?.length ? (
            <div className="mt-3">
              <p className={cx("text-sm font-semibold", ui.text)}>
                {t("ui.online.skipped_list", "Bị bỏ qua vì đã thi:")} {lastImport.skipped.length}
              </p>
              <ul className={cx("mt-1 max-h-48 overflow-auto text-sm", ui.muted)}>
                {lastImport.skipped.map((s, i) => (
                  <li key={i}>
                    • {s.divisionName} – {t("ui.online.match", "trận/bài")} {s.matchNo} ({s.status})
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>
      )}
      {/* Danh sách giải từ máy chủ */}
      <Card>
        <SectionTitle
          title={t("ui.online.events_title", "Giải trên cổng đăng ký")}
          description={t("ui.online.events_desc", "Giải của khách hàng đang mở/đã đóng đăng ký/đang thi. Chọn giải và sân của máy này rồi xem trước trước khi nạp.")}
          actions={
            <>
              <Btn icon={ArrowPathIcon} onClick={load} loading={loading}>
                {t("ui.online.reload", "Tải lại")}
              </Btn>
              <Btn icon={DocumentArrowUpIcon} onClick={() => fileRef.current?.click()} loading={busy === "file"}>
                {t("ui.online.import_file", "Nhập gói từ file")}
              </Btn>
              <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" onChange={onFile} aria-label={t("ui.online.import_file", "Nhập gói từ file")} />
            </>
          }
        />

        {listError && (
          <div role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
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
          <div className={cx(ui.tableWrap, "mt-3")}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th className={ui.th} />
                  <th className={ui.th}>{t("ui.online.col_name", "Giải")}</th>
                  <th className={ui.th}>{t("ui.online.col_dates", "Ngày thi")}</th>
                  <th className={ui.th}>{t("ui.online.col_courts", "Số sân")}</th>
                  <th className={ui.th}>{t("ui.online.col_version", "Trên máy / mới nhất")}</th>
                  <th className={ui.th} />
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => {
                  const l = localOf(ev.id);
                  const active = ev.id === selectedId;
                  return (
                    <tr
                      key={ev.id}
                      className={cx(ui.tr, "cursor-pointer", active && "bg-blue-50/60 dark:bg-blue-950/30")}
                      onClick={() => pick(ev)}
                    >
                      <td className={ui.td}>
                        <input type="radio" name="online-event" checked={active} onChange={() => pick(ev)} aria-label={ev.name} />
                      </td>
                      <td className={cx(ui.td, "font-medium")}>{ev.name}</td>
                      <td className={ui.td}>
                        {fmtDate(ev.startsAt)} – {fmtDate(ev.endsAt)}
                      </td>
                      <td className={ui.td}>{ev.courts || 1}</td>
                      <td className={ui.td}>
                        {l ? `v${l.packageVersion}` : "—"} / v{ev.packageVersion}
                        {l?.courts?.length ? <span className={cx("ml-1 text-xs", ui.muted)}>({t("ui.online.court", "sân")} {l.courts.join(", ")})</span> : null}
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
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-sm">
              <span className={cx("font-medium", ui.text)}>{t("ui.online.court_of_machine", "Sân của máy này")}</span>
              <select className={cx(ui.select, "w-36")} value={court} onChange={(e) => { setCourt(Number(e.target.value)); setPreview(null); }}>
                {courtOptions.map((n) => (
                  <option key={n} value={n}>
                    {t("ui.online.court_n", "Sân")} {n}
                  </option>
                ))}
              </select>
            </label>
            <Btn icon={EyeIcon} onClick={doPreview} loading={busy === "preview"}>
              {t("ui.online.preview", "Xem trước")}
            </Btn>
            <Btn
              variant="primary"
              icon={ArrowDownTrayIcon}
              onClick={doImport}
              loading={busy === "import"}
              disabled={!(preview?.source === "server" && canImport)}
              title={!preview ? t("ui.online.preview_first", "Xem trước trước khi nạp") : undefined}
            >
              {t("ui.online.import_v", "Nạp")} v{selected.packageVersion} {t("ui.online.to_machine", "về máy")}
            </Btn>
          </div>
        )}
      </Card>

      {/* Xem trước thay đổi */}
      {pv && (
        <Card>
          <SectionTitle
            title={`${t("ui.online.preview_title", "Xem trước")}: ${pv.event?.name || ""} – v${pv.packageVersion}${pv.courtNo ? ` · ${t("ui.online.court_n", "Sân")} ${pv.courtNo}` : ""}`}
            description={
              preview.source === "file"
                ? `${t("ui.online.from_file", "Từ file")}: ${preview.fileName} · ${t("ui.online.generated_at", "tạo lúc")} ${fmtDateTime(pv.generatedAt)}`
                : `${t("ui.online.generated_at", "tạo lúc")} ${fmtDateTime(pv.generatedAt)}`
            }
            actions={
              preview.source === "file" && (
                <Btn variant="primary" icon={ArrowDownTrayIcon} onClick={doImport} loading={busy === "import"} disabled={!canImport}>
                  {t("ui.online.import_v", "Nạp")} v{pv.packageVersion} {t("ui.online.to_machine", "về máy")}
                </Btn>
              )
            }
          />
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <Pill tone="blue">{ACTION_LABEL.add}: {pv.totals.add}</Pill>
            <Pill tone="amber">{ACTION_LABEL.update}: {pv.totals.update}</Pill>
            <Pill tone="red">{ACTION_LABEL.skip}: {pv.totals.skip}</Pill>
            {pv.totals.remove > 0 && <Pill tone="slate">{ACTION_LABEL.remove}: {pv.totals.remove}</Pill>}
          </div>
          {pv.divisions.length === 0 ? (
            <p className={cx("mt-3 text-sm", ui.muted)}>{t("ui.online.no_divisions", "Gói không có nội dung nào cho sân này.")}</p>
          ) : (
            <div className={cx(ui.tableWrap, "mt-3")}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th className={ui.th}>{t("ui.online.col_division", "Nội dung")}</th>
                    <th className={ui.th}>{t("ui.online.col_kind", "Loại")}</th>
                    <th className={ui.th}>{t("ui.online.col_mode", "Cách nạp")}</th>
                    <th className={ui.th}>{ACTION_LABEL.add}</th>
                    <th className={ui.th}>{ACTION_LABEL.update}</th>
                    <th className={ui.th}>{ACTION_LABEL.skip}</th>
                    <th className={ui.th} />
                  </tr>
                </thead>
                <tbody>
                  {pv.divisions.map((d) => (
                    <React.Fragment key={d.id}>
                      <tr className={ui.tr}>
                        <td className={cx(ui.td, "font-medium")}>
                          {d.name}
                          <div className={cx("text-xs", ui.muted)}>
                            {d.total} {t("ui.online.items", "trận/bài")}
                            {d.localVersion != null ? ` · ${t("ui.online.on_machine", "trên máy")} v${d.localVersion}` : ""}
                          </div>
                        </td>
                        <td className={ui.td}>
                          {t(`ui.online.kind_${d.kind}`, KIND_LABEL[d.kind] || d.kind)}
                          {d.kind === "DK" && !d.drawn && <div className={cx("text-xs", ui.muted)}>{t("ui.online.auto_draw", "Máy tự bốc thăm")}</div>}
                        </td>
                        <td className={ui.td}>
                          <Pill tone={MODE_TONE[d.mode] || "slate"}>{MODE_LABEL[d.mode] || d.mode}</Pill>
                        </td>
                        <td className={ui.td}>{d.counts.add}</td>
                        <td className={ui.td}>{d.counts.update}</td>
                        <td className={cx(ui.td, d.counts.skip ? "font-semibold text-red-700 dark:text-red-300" : "")}>{d.counts.skip}</td>
                        <td className={ui.td}>
                          {d.changes.length > 0 && d.mode !== "new" && (
                            <Btn size="xs" variant="ghost" onClick={() => setExpanded((x) => ({ ...x, [d.id]: !x[d.id] }))}>
                              {expanded[d.id] ? t("ui.online.hide", "Ẩn") : t("ui.online.details", "Chi tiết")}
                            </Btn>
                          )}
                        </td>
                      </tr>
                      {expanded[d.id] &&
                        d.changes.map((c) => (
                          <tr key={`${d.id}-${c.matchNo}-${c.action}`} className={cx(ui.tr, "bg-slate-50/60 dark:bg-slate-900/30")}>
                            <td className={cx(ui.td, "pl-8 text-xs")} colSpan={2}>
                              #{c.matchNo} · {c.label}
                              {c.before && c.before !== c.label && <div className={ui.muted}>{t("ui.online.before", "Trên máy")}: {c.before}</div>}
                            </td>
                            <td className={cx(ui.td, "text-xs")} colSpan={5}>
                              <Pill tone={ACTION_TONE[c.action] || "slate"}>{ACTION_LABEL[c.action] || c.action}</Pill>
                              {c.status && c.status !== "WAI" && <span className={cx("ml-2", ui.muted)}>{c.status}</span>}
                              {c.reason && <span className={cx("ml-2", ui.muted)}>{c.reason}</span>}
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
        <Card>
          <SectionTitle title={t("ui.online.local_title", "Đã nạp trên máy này")} />
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {local.map((l) => (
              <li key={l.eventId} className={ui.text}>
                <span className="font-medium">{l.eventName || l.eventId}</span>
                <span className={cx("ml-2", ui.muted)}>
                  v{l.packageVersion} · {l.divisions.length} {t("ui.online.divisions", "nội dung")}
                  {l.courts?.length ? ` · ${t("ui.online.court_n", "Sân")} ${l.courts.join(", ")}` : ""} · {fmtDateTime(l.importedAt)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
