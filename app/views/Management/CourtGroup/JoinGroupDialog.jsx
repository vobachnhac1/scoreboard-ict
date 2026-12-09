/**
 * Tham gia giải (Figma N3 – máy Sân B): tìm nhóm sân trong mạng, nhập mã 6 số, chọn "Máy này là Sân B",
 * nhận toàn bộ giải (nội dung, trận, trọng tài, cấu hình thi đấu, logo) rồi vào danh sách trận của sân mình.
 * Máy đang có dữ liệu giải khác: hỏi trước, sao lưu rồi mới thay.
 */
import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useTranslation } from "react-i18next";
import { ArrowPathIcon } from "@heroicons/react/24/outline";
import { Btn, Field, Kbd, cx, ui } from "../../../components/ui";
import ModalShell from "../GeneralSetting/CompetitionDataDetail/components/shared/ModalShell";

const API = "http://localhost:6789/api/court/group";

export default function JoinGroupDialog({ onClose, onJoined }) {
  const { t } = useTranslation();
  const [scanning, setScanning] = useState(true);
  const [groups, setGroups] = useState([]);
  const [picked, setPicked] = useState(null); // group_id | 'manual'
  const [manualIp, setManualIp] = useState("");
  const [manualInfo, setManualInfo] = useState(null);
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [hasData, setHasData] = useState(null);

  const scan = async () => {
    setScanning(true);
    setError(null);
    try {
      const r = await axios.get(`${API}/discover`, { timeout: 30000 });
      const list = r.data?.data?.groups || [];
      setGroups(list);
      if (list.length === 1) setPicked(list[0].group_id);
      else if (!list.length) setPicked("manual");
    } catch {
      setGroups([]);
      setPicked("manual");
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => { scan(); }, []);

  // Nhập IP tay: hỏi máy đó có nhóm sân không
  const checkManual = async () => {
    setError(null);
    setManualInfo(null);
    try {
      const addr = manualIp.trim().includes(":") ? manualIp.trim() : `${manualIp.trim()}:6789`;
      const r = await axios.get(`http://${addr}/api/court/group/announce`, { timeout: 4000 });
      setManualInfo(r.data?.data || null);
    } catch (e) {
      setError(e?.response?.status === 404
        ? t("ui.group.no_group_at", "Máy {{ip}} chưa tạo nhóm sân", { ip: manualIp.trim() })
        : t("ui.group.unreachable", "Không kết nối được máy {{ip}}. Kiểm tra IP và mạng LAN", { ip: manualIp.trim() }));
    }
  };

  const group = picked === "manual" ? manualInfo : groups.find((g) => g.group_id === picked);
  const options = useMemo(() => (group?.courts || []).filter((c) => c.label !== group.host_label), [group]);
  useEffect(() => {
    const free = options.find((c) => !c.taken) || options[0];
    setLabel(free ? free.label : "");
  }, [group?.group_id]);

  const canJoin = !!group && /^\d{6}$/.test(code.replace(/\D/g, "")) && !!label && !busy;

  const submit = async (replace = false) => {
    if (!group) return;
    setBusy(true);
    setError(null);
    try {
      const r = await axios.post(`${API}/join`, { host_ip: group.host_ip, code: code.replace(/\D/g, ""), label, replace }, { timeout: 120000 });
      onJoined(r.data?.data);
    } catch (e) {
      if (e?.response?.data?.code === "HAS_DATA") setHasData(e.response.data);
      else setError(e?.response?.data?.message || e.message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Enter" && canJoin && !hasData) submit(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <ModalShell
      title={t("ui.group.join", "Tham gia giải")}
      subtitle={scanning
        ? t("ui.group.scanning", "Đang tìm nhóm sân trong mạng…")
        : groups.length
          ? t("ui.group.found", "Tìm thấy {{count}} nhóm sân trong mạng này.", { count: groups.length })
          : t("ui.group.none_found", "Không thấy nhóm sân nào trong mạng. Nhập IP máy chủ nhóm.")}
      onClose={onClose}
      size="md"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{t("common.cancel", "Huỷ")} <Kbd className="ml-1">Esc</Kbd></Btn>
          {hasData ? (
            <Btn variant="primary" onClick={() => submit(true)} loading={busy}>{t("ui.group.backup_join", "Sao lưu và tham gia")}</Btn>
          ) : (
            <Btn variant="primary" onClick={() => submit(false)} loading={busy} disabled={!canJoin}>
              {t("ui.group.join_btn", "Tham gia")} <Kbd className="ml-1">Enter</Kbd>
            </Btn>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          {groups.map((g) => (
            <button
              key={g.group_id}
              type="button"
              onClick={() => setPicked(g.group_id)}
              className={cx("flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left", picked === g.group_id ? "border-blue-600 ring-2 ring-blue-100 dark:ring-blue-900" : "border-slate-200 dark:border-slate-700")}
            >
              <span className="min-w-0">
                <span className={cx("block truncate font-medium", ui.text)}>{g.name}</span>
                <span className={cx("block text-xs", ui.muted)}>
                  {t("ui.group.group_line", "Máy thư ký {{host}} · {{total}} trận · {{courts}} sân", { host: g.host_label, total: g.total, courts: g.courts.length })}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400"><span className="h-2 w-2 rounded-full bg-current" />{t("ui.group.in_lan", "Trong mạng")}</span>
            </button>
          ))}
          <div className="flex items-center gap-2">
            <Btn size="sm" variant="ghost" icon={ArrowPathIcon} onClick={scan} loading={scanning}>{t("ui.group.rescan", "Tìm lại")}</Btn>
            <Btn size="sm" variant="ghost" onClick={() => setPicked("manual")}>{t("ui.group.by_ip", "Nhập IP máy chủ nhóm")}</Btn>
          </div>
          {picked === "manual" ? (
            <Field label={t("ui.group.host_ip", "IP máy chủ nhóm")} htmlFor="group-host-ip" hint={manualInfo ? t("ui.group.manual_ok", "Đã thấy nhóm {{name}} · {{host}}", { name: manualInfo.name, host: manualInfo.host_label }) : undefined}>
              <div className="flex gap-2">
                <input id="group-host-ip" className={cx(ui.input, "font-mono")} placeholder="192.168.1.15" value={manualIp} onChange={(e) => { setManualIp(e.target.value.replace(/[^0-9.:]/g, "")); setManualInfo(null); }} />
                <Btn variant="secondary" onClick={checkManual} disabled={!manualIp.trim()}>{t("ui.court.check", "Kiểm tra")}</Btn>
              </div>
            </Field>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t("ui.group.code", "Mã tham gia")} htmlFor="group-code" hint={group ? t("ui.group.code_on", "Mã 6 số trên máy {{host}}", { host: group.host_label }) : undefined}>
            <input id="group-code" className={cx(ui.input, "font-mono tracking-widest")} inputMode="numeric" maxLength={7} placeholder="482 916" value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))} autoFocus />
          </Field>
          <Field label={t("ui.group.this_is", "Máy này là")} htmlFor="group-label">
            <select id="group-label" className={ui.input} value={label} onChange={(e) => setLabel(e.target.value)} disabled={!options.length}>
              {options.map((c) => (
                <option key={c.label} value={c.label}>
                  {c.label} · {t("ui.split.n_matches", "{{count}} trận", { count: c.matches })}{c.taken ? ` · ${t("ui.group.taken", "đã có máy")}` : ""}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {busy ? (
          <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/40">
            <div className={cx("text-sm font-medium", ui.text)}>{t("ui.group.receiving", "Đang nhận giải…")}</div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><div className="h-full w-1/3 animate-pulse rounded-full bg-blue-600" /></div>
          </div>
        ) : null}
        {hasData ? (
          <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            {hasData.message} {t("ui.group.backup_note", "Bản sao lưu lưu trong thư mục dữ liệu của phần mềm (uploads/backups).")}
          </p>
        ) : null}
        <p className={cx("text-xs", ui.muted)}>
          {t("ui.group.join_note", "Nhận xong, máy mở danh sách trận. Trọng tài, cấu hình thi đấu và logo cũng được chép sang.")}
        </p>
        {error ? <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">{error}</p> : null}
      </div>
    </ModalShell>
  );
}
