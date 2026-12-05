/**
 * Nhóm sân – giai đoạn 4 (Figma N10 · N11 · N12 · N13).
 * - N11 Xuất gói kết quả ra USB: chỉ thay đổi chưa gửi được (không phải cả file), ký bằng khoá nhóm sân.
 * - N12 Nạp gói kết quả: xem trước mới / đã có (bỏ qua) / lệch cần đối chiếu, áp dụng đúng quy tắc gộp.
 * - N10 Đưa kết quả lên web: tiến độ theo sân, trận còn thiếu, gửi một lần từ máy có internet.
 * - N13 Gắn giải từ Excel với web: chọn giải có sẵn, ghép nội dung theo tên, ghép tay phần còn lại.
 */
import React, { useEffect, useRef, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Btn, Kbd, cx, ui } from "../../../components/ui";
import ModalShell from "../GeneralSetting/CompetitionDataDetail/components/shared/ModalShell";

const API = "http://localhost:6789/api/court";
const msgOf = (e) => e?.response?.data?.message || e?.message || "Lỗi không xác định";

const hhmm = (iso) => {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    const time = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
    return d.toDateString() === new Date().toDateString() ? `${time} hôm nay` : `${time} ${d.toLocaleDateString("vi-VN")}`;
  } catch { return ""; }
};
const kb = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

const Row = ({ label, value, tone }) => (
  <div className="flex items-center justify-between gap-4 py-1.5 text-sm">
    <span className={ui.muted}>{label}</span>
    <span className={cx("font-mono tabular-nums", tone || ui.text)}>{value}</span>
  </div>
);

const useEnter = (fn, enabled) => {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Enter" || !enabled || ["SELECT", "TEXTAREA"].includes(e.target?.tagName)) return;
      e.preventDefault();
      ref.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
};

const saveFile = (filename, obj) => {
  const blob = new Blob([JSON.stringify(obj)], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};

/** N11 */
export function UsbExportDialog({ onClose, onDone }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setInfo(null);
    axios.get(`${API}/usb/export-info`, { params: { all: all ? 1 : 0 } })
      .then((r) => setInfo(r.data?.data || null))
      .catch((e) => setError(msgOf(e)));
  }, [all]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await axios.post(`${API}/usb/export`, { all });
      const d = r.data?.data;
      saveFile(d.filename, d.package);
      onDone?.(d);
    } catch (e) {
      setError(msgOf(e));
    } finally {
      setBusy(false);
    }
  };
  const empty = info && !info.total;
  useEnter(submit, !!info && !empty && !busy);

  return (
    <ModalShell
      title={t("ui.usb.export_title", "Xuất gói kết quả · {{self}}", { self: info?.self || "" })}
      subtitle={t("ui.usb.export_sub", "Dùng khi các máy không nối được với nhau")}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{t("common.cancel", "Huỷ")} <Kbd className="ml-1">Esc</Kbd></Btn>
          <Btn variant="primary" onClick={submit} loading={busy} disabled={!info || empty}>{t("ui.usb.export_btn", "Xuất ra USB")} <Kbd className="ml-1">Enter</Kbd></Btn>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className={cx("text-sm", ui.text)}>{t("ui.usb.export_hint", "Cắm USB rồi chọn nơi lưu khi máy hỏi.")}</p>
        <div className="rounded-lg bg-slate-50 px-3 py-1.5 dark:bg-slate-900/40">
          {(info?.peers || []).map((p) => (
            <Row key={p.label} label={t("ui.usb.since", "Từ lần đồng bộ cuối với {{peer}}", { peer: p.label })} value={p.last_ok_at ? hhmm(p.last_ok_at) : t("ui.usb.never", "chưa từng")} />
          ))}
          <Row label={t("ui.usb.new_results", "Kết quả trận mới")} value={info ? info.counts.results : "…"} />
          <Row label={t("ui.usb.edited", "Kết quả đã sửa")} value={info ? info.counts.edited : "…"} />
          <Row label={t("ui.usb.transfers", "Chuyển trận")} value={info ? info.counts.transfers : "…"} />
          <Row label={t("ui.usb.rows", "Dòng sơ đồ (ghép người thắng)")} value={info ? info.counts.rows : "…"} />
          <Row label={t("ui.usb.size", "Kích thước")} value={info ? kb(info.bytes) : "…"} />
        </div>
        {info?.filename ? <div className={cx("font-mono text-sm", ui.text)}>{info.filename}</div> : null}
        <label className={cx("flex items-start gap-2 text-sm", ui.text)}>
          <input type="checkbox" className="mt-0.5" checked={all} onChange={(e) => setAll(e.target.checked)} />
          <span>{t("ui.usb.all", "Gồm mọi kết quả trên máy này (khi máy kia chưa từng nhận dữ liệu từ máy này)")}</span>
        </label>
        {empty ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">{t("ui.usb.nothing", "Không có thay đổi nào chờ gửi – các máy đã có đủ kết quả của máy này.")}</p> : null}
        <p className={cx("text-xs", ui.muted)}>{t("ui.usb.export_note", "Nạp gói này ở máy sân khác (hoặc máy bất kỳ trong nhóm). Gói được ký bằng mã nhóm sân, máy ngoài nhóm không nạp được. Xuất nhiều lần không sao: máy nhận bỏ qua phần đã có.")}</p>
        {error ? <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">{error}</p> : null}
      </div>
    </ModalShell>
  );
}

/** N12 */
export function UsbImportDialog({ onClose, onDone, onReconcile }) {
  const { t } = useTranslation();
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [pkg, setPkg] = useState(null);
  const [pv, setPv] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const pick = async (f) => {
    setError(null);
    setPv(null);
    setPkg(null);
    setFile(f || null);
    if (!f) return;
    try {
      const p = JSON.parse(await f.text());
      const r = await axios.post(`${API}/usb/preview`, { package: p });
      setPkg(p);
      setPv(r.data?.data || null);
    } catch (e) {
      setError(e instanceof SyntaxError ? t("ui.usb.bad_file", "File không phải gói kết quả DigiSports (.dsgoi)") : msgOf(e));
    }
  };

  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await axios.post(`${API}/usb/import`, { package: pkg });
      return r.data?.data;
    } catch (e) {
      setError(msgOf(e));
      return null;
    } finally {
      setBusy(false);
    }
  };
  const submit = async () => { const r = await apply(); if (r) onDone?.(r, pv); };
  const reconcile = async () => { const r = await apply(); if (r) onReconcile?.(pv.conflicts[0], r); };
  useEnter(submit, !!pv && !busy);

  const c0 = pv?.conflicts?.[0];
  const created = pv ? new Date(pv.created_at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false }) : "";
  const lines = pv ? [
    { tone: "bg-emerald-500", label: t("ui.usb.pv_new", "Kết quả mới"), hint: t("ui.usb.pv_new_hint", "Sẽ thêm vào máy này"), n: pv.new },
    { tone: "bg-slate-400", label: t("ui.usb.pv_have", "Đã có trên máy này"), hint: t("ui.usb.pv_have_hint", "Bỏ qua, không trùng"), n: pv.have },
    {
      tone: "bg-amber-500",
      label: t("ui.usb.pv_conflict", "Lệch với máy này"),
      hint: c0 ? (c0.reason === "RESULT_LOCKED" ? t("ui.usb.pv_conflict_locked", "Trận {{no}}: nội dung đã chốt kết quả, không ghi đè", { no: c0.match_no }) : t(c0.reason === "MANUAL_VS_REAL" ? "ui.usb.pv_conflict_manual" : "ui.usb.pv_conflict_both", c0.reason === "MANUAL_VS_REAL" ? "Trận {{no}}: máy này đã nhập tay người thắng khác" : "Trận {{no}}: hai máy cùng sửa, khác người thắng", { no: c0.match_no })) : t("ui.usb.pv_none", "Không có"),
      n: pv.conflicts.length,
    },
  ] : [];

  return (
    <ModalShell
      title={pv ? t("ui.usb.import_from", "Nạp gói kết quả từ {{peer}}", { peer: pv.from_label }) : t("ui.usb.import_title", "Nạp gói kết quả từ USB")}
      subtitle={pv ? `${file?.name} · ${t("ui.usb.same_group", "cùng nhóm sân")} · ${t("ui.usb.created", "tạo {{time}}", { time: created })}` : t("ui.usb.import_sub", "Chọn file .dsgoi xuất từ máy sân khác")}
      onClose={onClose}
      size="md"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{t("common.cancel", "Huỷ")} <Kbd className="ml-1">Esc</Kbd></Btn>
          {c0 ? <Btn variant="secondary" onClick={reconcile} disabled={busy}>{t("ui.usb.reconcile", "Đối chiếu trận {{no}}", { no: c0.match_no })}</Btn> : null}
          <Btn variant="primary" onClick={submit} loading={busy} disabled={!pv}>
            {pv?.new ? t("ui.usb.import_n", "Nạp {{count}} kết quả mới", { count: pv.new }) : t("ui.usb.import_btn", "Nạp gói")} <Kbd className="ml-1">Enter</Kbd>
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <input ref={fileRef} type="file" accept=".dsgoi,application/json" className="hidden" data-testid="usb-file" onChange={(e) => pick(e.target.files?.[0])} />
        {!pv ? (
          <button type="button" onClick={() => fileRef.current?.click()} className={cx("rounded-lg border-2 border-dashed border-slate-300 px-4 py-8 text-center text-sm hover:border-blue-500 dark:border-slate-600", ui.text)}>
            {file ? file.name : t("ui.usb.choose", "Chọn file gói kết quả (.dsgoi) trên USB")}
          </button>
        ) : (
          <ul className="divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-700 dark:border-slate-700">
            {lines.map((l) => (
              <li key={l.label} className="flex items-center gap-3 py-3 text-sm">
                <span className={cx("h-2 w-2 shrink-0 rounded-full", l.tone)} />
                <span className={cx("font-medium", ui.text)}>{l.label}</span>
                <span className={cx("min-w-0 flex-1 truncate", ui.muted)}>{l.hint}</span>
                <span className={cx("text-lg font-semibold tabular-nums", ui.text)}>{l.n}</span>
              </li>
            ))}
          </ul>
        )}
        {pv ? (
          <p className={cx("text-xs", ui.muted)}>
            {pv.conflicts.length
              ? t("ui.usb.after_conflict", "Trận lệch không bị ghi đè: sau khi nạp, chọn bản đúng ở bước đối chiếu; trận sau tự điền người thắng theo bản được chọn.")
              : t("ui.usb.after_ok", "Kết quả đang có trên máy này không bao giờ bị xoá. {{rows}} dòng sơ đồ đi kèm (người thắng đã ghép sang trận sau).", { rows: pv.rows })}
          </p>
        ) : null}
        {error ? <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">{error}</p> : null}
      </div>
    </ModalShell>
  );
}

/** N10 */
export function WebUploadDialog({ onClose, onLink }) {
  const { t } = useTranslation();
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);

  const load = () => axios.get(`${API}/web/status`).then((r) => setSt(r.data?.data || null)).catch((e) => setError(msgOf(e)));
  useEffect(() => { load(); }, []);

  const upload = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await axios.post(`${API}/web/upload`, {}, { timeout: 180000 });
      setDone(r.data?.data?.last || null);
      load();
    } catch (e) {
      setError(msgOf(e));
    } finally {
      setBusy(false);
    }
  };
  const canUpload = !!st?.linked && st.eligible && !st.conflicts && !busy;
  useEnter(upload, canUpload);

  const open = (url) => (window.electron?.openExternal ? window.electron.openExternal(url) : window.open(url, "_blank", "noopener"));
  const courts = st?.courts || [];
  const missingCourts = courts.filter((c) => c.missing_count > 0);
  const last = done || st?.last;

  return (
    <ModalShell
      title={t("ui.web.title", "Đưa kết quả lên web")}
      subtitle={st?.event?.name || (st && !st.linked ? t("ui.web.not_linked_sub", "Giải trên máy này chưa gắn với giải trên web") : "")}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{t("common.close", "Đóng")} <Kbd className="ml-1">Esc</Kbd></Btn>
          {st?.event?.url ? <Btn variant="secondary" onClick={() => open(st.event.url)}>{t("ui.web.open", "Mở trang giải")}</Btn> : null}
          {st && !st.linked ? (
            <Btn variant="primary" onClick={onLink}>{t("ui.web.link", "Gắn giải với web")}</Btn>
          ) : (
            <Btn variant="primary" onClick={upload} loading={busy} disabled={!canUpload}>
              {last && missingCourts.length ? t("ui.web.resend", "Gửi lại phần còn thiếu") : last ? t("ui.web.send_again", "Gửi lại") : t("ui.web.send", "Đưa lên web")}
            </Btn>
          )}
        </>
      }
    >
      {!st ? (
        <p className={cx("text-sm", ui.muted)}>{error || t("common.loading", "Đang tải…")}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <p className={cx("text-sm", ui.text)}>
            {missingCourts.length
              ? t("ui.web.has_missing", "Máy này chưa có đủ kết quả – kiểm tra phần còn thiếu trước khi gửi.")
              : t("ui.web.all_here", "Máy này có đủ kết quả của {{count}} sân.", { count: courts.length })}
          </p>
          {courts.map((c) => (
            <div key={c.label || "none"}>
              <div className="flex items-center justify-between text-sm">
                <span className={cx("font-medium", ui.text)}>{c.unassigned ? t("ui.web.unassigned", "Chưa chia sân") : c.label}{c.self ? ` · ${t("ui.split.this_machine", "máy này")}` : ""}</span>
                <span className={cx("font-mono tabular-nums", ui.text)}>{c.done} / {c.total} {t("ui.web.matches", "trận")}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div className={cx("h-full rounded-full", c.self ? "bg-emerald-600" : "bg-blue-700")} style={{ width: `${c.total ? Math.round((c.done / c.total) * 100) : 0}%` }} />
              </div>
            </div>
          ))}
          {missingCourts.map((c) => (
            <div key={c.label || "none"} className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-900/40">
              <div className="font-medium text-amber-700 dark:text-amber-400">
                {c.unassigned ? t("ui.web.missing_unassigned", "Còn {{count}} trận chưa chia sân, chưa có kết quả", { count: c.missing_count }) : t("ui.web.missing_of", "Còn thiếu {{count}} trận của {{court}}", { count: c.missing_count, court: c.label })}
              </div>
              <ul className={cx("my-1", ui.text)}>
                {c.missing.map((g) => (
                  <li key={g.sheet_name}>{g.sheet_name}: {t("ui.web.match_nos", "trận {{list}}", { list: `${g.nos.join(", ")}${g.more ? ` (+${g.more})` : ""}` })}</li>
                ))}
              </ul>
              <div className={ui.muted}>
                {c.unassigned
                  ? t("ui.web.missing_unassigned_hint", "Chia sân cho các trận này (Chia sân) hoặc chấm trên máy này rồi gửi lại.")
                  : c.self
                  ? t("ui.web.missing_self", "Chấm xong trên máy này rồi gửi lại.")
                  : c.peer_online === false
                    ? t("ui.web.missing_off", "Máy {{court}} đang tắt; bật máy đó cùng mạng LAN (hoặc nạp gói USB từ máy đó) rồi gửi lại, phần đã gửi không bị trùng.", { court: c.label })
                    : t("ui.web.missing_on", "Máy {{court}} chưa chấm xong hoặc chưa gửi; gửi lại sau, phần đã gửi không bị trùng.", { court: c.label })}
              </div>
            </div>
          ))}
          {st.conflicts ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900 dark:bg-red-950/30 dark:text-red-200">{t("ui.web.conflicts", "{{count}} trận có hai kết quả khác nhau. Đối chiếu xong rồi đưa lên web.", { count: st.conflicts })}</p> : null}
          {!st.eligible && st.linked ? <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">{st.not_eligible_reason}</p> : null}
          {!st.linked ? <p className={cx("text-sm", ui.muted)}>{t("ui.web.not_linked", "Giải nhập từ Excel cần gắn với một giải trong tài khoản trước khi đưa kết quả lên web.")}</p> : null}
          {last ? (
            <p className={cx("text-xs", ui.muted)}>{t("ui.web.last", "Đã lên web: {{count}} kết quả · gửi lúc {{time}}", { count: last.count, time: hhmm(last.at) })}</p>
          ) : null}
          {done ? <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{t("ui.web.done", "Đã gửi. Trang giải cập nhật sau ít phút.")}</p> : null}
          {error ? <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">{error}</p> : null}
        </div>
      )}
    </ModalShell>
  );
}

/** N13 */
export function LinkWebDialog({ onClose, onLinked }) {
  const { t } = useTranslation();
  const [opt, setOpt] = useState(null);
  const [eventId, setEventId] = useState("");
  const [map, setMap] = useState({});
  const [mode, setMode] = useState("existing");
  const [newName, setNewName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = (eid) => {
    setLoading(true);
    setError(null);
    axios.get(`${API}/web/link-options`, { params: eid ? { event_id: eid } : {}, timeout: 90000 })
      .then((r) => {
        const d = r.data?.data;
        setOpt(d);
        if (d?.event_id) setEventId(d.event_id);
        if (d?.default_name) setNewName((v) => v || d.default_name);
        if (d && !d.events?.length && d.create_supported) setMode("create");
        setMap(Object.fromEntries((d?.matches || []).map((m) => [m.dk_id, m.division_id || ""])));
      })
      .catch((e) => setError(msgOf(e)))
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, []);

  const matches = opt?.matches || [];
  const auto = matches.filter((m) => m.auto).length;
  const manual = matches.filter((m) => !m.auto);
  const renamed = matches.filter((m) => m.auto && m.division_name && m.division_name !== m.sheet_name.replace(/^[A-Z]{2,3}\s*-\s*/, ""));
  const chosenCount = Object.values(map).filter(Boolean).length;
  const ev = (opt?.events || []).find((e) => e.id === eventId);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = mode === "create" ? { mode: "create", name: newName.trim() } : { event_id: eventId, map };
      const r = await axios.post(`${API}/web/link`, body, { timeout: 180000 });
      onLinked?.(r.data?.data);
    } catch (e) {
      setError(msgOf(e));
    } finally {
      setBusy(false);
    }
  };
  const canSubmit = !busy && (mode === "create" ? newName.trim().length >= 3 : !!eventId && chosenCount > 0);
  useEnter(submit, canSubmit);

  const Choice = ({ value, title, sub, disabled }) => (
    <label className={cx("flex items-start gap-3 rounded-lg border px-3 py-2.5", disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer", mode === value ? "border-blue-600 ring-2 ring-blue-100 dark:ring-blue-900" : "border-slate-200 dark:border-slate-700")}>
      <input type="radio" name="link-mode" className="mt-1" checked={mode === value} disabled={disabled} onChange={() => setMode(value)} />
      <span className="min-w-0">
        <span className={cx("block font-medium", ui.text)}>{title}</span>
        <span className={cx("block text-xs", ui.muted)}>{sub}</span>
      </span>
    </label>
  );
  const Select = ({ dk }) => (
    <select className={cx(ui.input, "h-8 max-w-[220px] py-0 text-sm")} aria-label={t("ui.web.pick_div", "Chọn nội dung trên web")} value={map[dk] || ""} onChange={(e) => setMap((m) => ({ ...m, [dk]: e.target.value }))}>
      <option value="">{t("ui.web.skip", "Bỏ qua")}</option>
      {(opt?.divisions || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
    </select>
  );

  return (
    <ModalShell
      title={t("ui.web.link_title", "Gắn giải với web")}
      subtitle={t("ui.web.link_sub", "Giải trên máy này được tạo từ Excel")}
      onClose={onClose}
      size="md"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{t("common.cancel", "Huỷ")} <Kbd className="ml-1">Esc</Kbd></Btn>
          <Btn variant="primary" onClick={submit} loading={busy} disabled={!canSubmit}>{mode === "create" ? t("ui.web.create_btn", "Tạo giải và đưa kết quả lên") : t("ui.web.link_btn", "Gắn và đưa kết quả lên")} <Kbd className="ml-1">Enter</Kbd></Btn>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className={cx("text-sm", ui.text)}>{t("ui.web.link_hint", "Chọn cách đưa lên tài khoản khách hàng.")}</p>
        {loading && !opt ? <p className={cx("text-sm", ui.muted)}>{t("ui.web.loading_events", "Đang lấy danh sách giải trong tài khoản…")}</p> : null}
        {opt ? (
          <>
            <Choice
              value="existing"
              title={t("ui.web.existing", "Gắn vào giải có sẵn")}
              sub={ev ? `${ev.name}${opt.divisions ? ` · ${t("ui.web.n_divs", "{{count}} nội dung", { count: opt.divisions.length })}` : ""}` : t("ui.web.n_events", "{{count}} giải trong tài khoản", { count: opt.events.length })}
            />
            {opt.events.length > 1 || !eventId ? (
              <select className={ui.input} aria-label={t("ui.web.pick_event", "Chọn giải trên web")} value={eventId} onChange={(e) => { setEventId(e.target.value); if (e.target.value) load(e.target.value); }}>
                <option value="">{t("ui.web.pick_event", "Chọn giải trên web")}</option>
                {opt.events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            ) : null}
            <Choice
              value="create"
              disabled={!opt.create_supported}
              title={t("ui.web.create", "Tạo giải mới trên web từ dữ liệu máy")}
              sub={opt.create_supported
                ? t("ui.web.create_sub", "{{contents}} nội dung, {{athletes}} VĐV, {{units}} đơn vị và kết quả hiện có", opt.counts)
                : t("ui.web.create_na", "{{contents}} nội dung, {{athletes}} VĐV, {{units}} đơn vị · máy chủ chưa hỗ trợ tạo giải từ máy – tạo giải trên cổng khách hàng rồi gắn vào", opt.counts)}
            />
            {mode === "create" ? (
              <div className="flex flex-col gap-1">
                <label htmlFor="web-new-name" className={cx("text-sm font-medium", ui.text)}>{t("ui.web.new_name", "Tên giải trên web")}</label>
                <input id="web-new-name" className={ui.input} value={newName} maxLength={200} onChange={(e) => setNewName(e.target.value)} />
                <p className={cx("text-xs", ui.muted)}>{t("ui.web.create_note", "Mỗi nội dung trên máy thành một nội dung trên web; giải không mở đăng ký. Trang kết quả công khai ngay sau khi gửi.")}</p>
              </div>
            ) : null}
            {mode === "existing" && eventId && matches.length ? (
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/40">
                <div className={cx("mb-1 text-sm font-medium", ui.text)}>{t("ui.web.by_name", "Ghép nội dung theo tên")}</div>
                <Row label={t("ui.web.auto", "Khớp tự động")} value={`${auto} / ${matches.length}`} />
                <Row label={t("ui.web.manual", "Cần ghép tay")} value={manual.length} tone="text-amber-700 dark:text-amber-400" />
                <div className="max-h-56 overflow-y-auto">
                  {[...renamed, ...manual].map((m) => (
                    <div key={m.dk_id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                      <span className={cx("min-w-0 truncate", ui.text)}>{m.sheet_name}</span>
                      <span className="flex items-center gap-2"><span className={ui.muted}>→</span><Select dk={m.dk_id} /></span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {eventId && opt.divisions && !opt.divisions.length ? <p className={cx("text-sm", ui.muted)}>{t("ui.web.no_divs", "Giải này chưa có nội dung nào máy đọc được.")}</p> : null}
          </>
        ) : null}
        {error ? <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">{error}</p> : null}
      </div>
    </ModalShell>
  );
}

/**
 * Gắn nhanh 4 hộp thoại vào một màn: const r = useCourtResultsDialogs({ notify }); r.open('export'|'import'|'web'|'link'); {r.node}
 * notify(type: 'success'|'error', message)
 */
export function useCourtResultsDialogs({ notify, onChanged } = {}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [kind, setKind] = useState(null);
  const close = () => setKind(null);
  let node = null;
  if (kind === "export") {
    node = <UsbExportDialog onClose={close} onDone={(d) => { close(); notify?.("success", t("ui.usb.exported", "Đã xuất gói {{file}} ({{count}} mục). Nạp gói ở máy sân khác: Nhóm sân › Nạp gói USB", { file: d.filename, count: d.package?.items?.length || 0 })); }} />;
  } else if (kind === "import") {
    node = (
      <UsbImportDialog
        onClose={close}
        onDone={(r) => {
          close();
          notify?.("success", t("ui.usb.imported", "Đã nạp gói từ {{peer}}: {{applied}} mục mới, {{skipped}} đã có, {{conflict}} cần đối chiếu", { peer: r.from_label, applied: r.applied, skipped: r.skipped, conflict: r.conflict }));
          onChanged?.();
        }}
        onReconcile={(c) => { close(); navigate(`/management/competition-data/${c.competition_dk_id}`); }}
      />
    );
  } else if (kind === "web") {
    node = <WebUploadDialog onClose={close} onLink={() => setKind("link")} />;
  } else if (kind === "link") {
    node = (
      <LinkWebDialog
        onClose={close}
        onLinked={(r) => {
          if (r?.upload_error) notify?.("error", t("ui.web.linked_upload_err", "Đã gắn {{count}} nội dung nhưng chưa gửi được kết quả: {{err}}", { count: r.linked, err: r.upload_error }));
          else notify?.("success", t("ui.web.linked", "Đã gắn {{count}} nội dung với giải trên web và gửi kết quả", { count: r?.linked || 0 }));
          setKind("web");
        }}
      />
    );
  }
  return { open: setKind, node };
}
