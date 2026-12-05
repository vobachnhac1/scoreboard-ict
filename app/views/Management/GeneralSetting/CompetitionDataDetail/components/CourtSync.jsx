/**
 * Nhóm sân – giai đoạn 3 trên danh sách trận (Figma N5 · N7 · N8).
 * - N5: dải vàng khi mất kết nối với sân khác (máy vẫn chấm bình thường, kết quả xếp hàng, nối lại tự gửi),
 *   nhãn "chờ gửi" ở trận chưa gửi được; danh sách tự tải lại khi nhận kết quả mới từ máy khác.
 * - N7: trận phụ thuộc kết quả sân khác chưa về → "Nhập tay" người thắng (đánh dấu nhập tay, đối chiếu khi
 *   kết quả thật về).
 * - N8: hai bản kết quả khác nhau → đặt cạnh nhau (nguồn, người sửa, lý do, tỉ số) và chọn một bản.
 */
import React, { useEffect, useRef, useState } from "react";
import axios from "axios";
import { useTranslation } from "react-i18next";
import { Btn, Field, Kbd, cx, ui } from "../../../../../components/ui";
import ModalShell from "./shared/ModalShell";

const API = "http://localhost:6789/api/court/sync";

/** Trạng thái đồng bộ (5 giây/lần); gọi onApplied khi có kết quả mới từ máy khác */
export const useSyncStatus = (onApplied) => {
  const [st, setSt] = useState(null);
  const seq = useRef(null);
  const cb = useRef(onApplied);
  cb.current = onApplied;
  useEffect(() => {
    let alive = true;
    const load = () =>
      axios
        .get(`${API}/status`)
        .then((r) => {
          if (!alive) return;
          const d = r.data?.data || null;
          setSt(d);
          if (d?.in_group && seq.current !== null && d.applied_seq !== seq.current) cb.current?.();
          seq.current = d?.applied_seq ?? null;
        })
        .catch(() => alive && setSt(null));
    load();
    const id = setInterval(load, 5000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  return st;
};

const hhmm = (iso) => {
  try { return new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false }); } catch { return ""; }
};

/** N5: dải vàng mất kết nối + hàng đợi; N8: dải đỏ có trận cần đối chiếu */
export const SyncBanner = ({ st, conflictsHere, onOpenConflict, onExport }) => {
  const { t } = useTranslation();
  const [showQueue, setShowQueue] = useState(false);
  if (!st?.in_group) return null;
  const offline = (st.peers || []).filter((p) => !p.online && p.offline_since);
  return (
    <div className="mb-3 flex flex-col gap-2">
      {offline.map((p) => (
        <div key={p.label} role="status" className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-amber-500 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <span>
            {t("ui.sync.offline_banner", "Mất kết nối với {{label}} từ {{time}} ({{min}} phút). Máy này vẫn chấm bình thường; {{pending}} kết quả đang chờ, tự gửi khi nối lại. Kiểm tra dây mạng hoặc bộ phát Wi-Fi.", {
              label: p.label, time: hhmm(p.offline_since), min: Math.max(0, Math.round((p.offline_sec || 0) / 60)), pending: p.pending,
            })}
          </span>
          <span className="flex flex-wrap gap-2">
            {p.pending ? <Btn size="sm" variant="secondary" onClick={() => setShowQueue((v) => !v)}>{t("ui.sync.queue", "Xem hàng đợi")}</Btn> : null}
            {p.pending_all && onExport ? <Btn size="sm" variant="secondary" onClick={onExport}>{t("ui.usb.export_short", "Xuất gói USB")}</Btn> : null}
          </span>
        </div>
      ))}
      {showQueue && st.pending_refs?.length ? (
        <div className={cx("rounded-lg bg-slate-50 px-4 py-2 text-sm dark:bg-slate-900/40", ui.text)}>
          {t("ui.sync.queue_list", "Đang chờ gửi: {{list}}", { list: st.pending_refs.map((r) => t("ui.split.match_n", "trận {{n}}", { n: r.split(":")[1] })).join(", ") })}
        </div>
      ) : null}
      {conflictsHere?.length ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-red-600 bg-red-50 px-4 py-3 text-sm text-red-900 dark:bg-red-950/30 dark:text-red-200">
          <span>{t("ui.sync.conflict_banner", "{{count}} trận có hai kết quả khác nhau giữa các máy. Chọn bản đúng trước khi in kết quả.", { count: conflictsHere.length })}</span>
          <Btn size="sm" variant="danger-outline" onClick={() => onOpenConflict(conflictsHere[0])}>{t("ui.sync.reconcile", "Đối chiếu")}</Btn>
        </div>
      ) : null}
    </div>
  );
};

const sideText = (side, t) => (side?.name ? `${side.name}${side.unit ? ` · ${side.unit}` : ""}` : t("ui.sync.unknown", "—"));
const scoreText = (h) => (h ? `${h.red_score ?? 0} – ${h.blue_score ?? 0}` : null);

/** N8: chọn một trong hai bản */
export const ConflictDialog = ({ conflict, selfLabel, onClose, onResolved }) => {
  const { t } = useTranslation();
  const [choose, setChoose] = useState("incoming");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const manual = conflict.reason === "MANUAL_VS_REAL";
  const winnerName = (v) => (v.winner_side?.name ? t("ui.sync.wins", "{{name}} thắng", { name: v.winner_side.name }) : t("ui.sync.no_winner", "Chưa có người thắng"));
  const affected = choose === "incoming" ? conflict.affected_if_incoming : conflict.affected_if_local;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await axios.post(`${API}/conflicts/${conflict.id}/resolve`, { choose });
      onResolved(r.data?.data);
    } catch (e) {
      setError(e?.response?.data?.message || e.message);
    } finally {
      setBusy(false);
    }
  };

  const Card = ({ value, v, title }) => (
    <label className={cx("flex cursor-pointer flex-col gap-2 rounded-lg border p-3", choose === value ? "border-blue-600 ring-2 ring-blue-100 dark:ring-blue-900" : "border-slate-200 dark:border-slate-700")}>
      <span className="flex items-center gap-2 text-xs">
        <input type="radio" name="conflict-choice" checked={choose === value} onChange={() => setChoose(value)} />
        <span className={ui.muted}>{title}</span>
      </span>
      <span className={cx("text-lg font-bold", ui.text)}>
        {winnerName(v)}{scoreText(v.last_score) ? ` ${scoreText(v.last_score)}` : ""}
      </span>
      <dl className={cx("grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs", ui.muted)}>
        <dt>{t("ui.sync.source", "Nguồn")}</dt><dd className={cx("text-right font-medium", ui.text)}>{v.result_source === "MANUAL" ? t("ui.sync.manual_by", "Nhập tay · {{who}}", { who: v.edited_by || selfLabel }) : t("ui.sync.machine", "Máy {{who}}", { who: v.edited_by || v.court || "—" })}</dd>
        {v.edit_reason ? (<><dt>{t("ui.sync.note", "Ghi chú")}</dt><dd className={cx("text-right font-medium", ui.text)}>{v.edit_reason}</dd></>) : null}
        <dt>{t("ui.sync.score", "Tỉ số")}</dt><dd className={cx("text-right font-medium", ui.text)}>{scoreText(v.last_score) || t("ui.sync.no_score", "không có")}</dd>
        <dt>{t("ui.sync.edits", "Lần sửa")}</dt><dd className={cx("text-right font-medium tabular-nums", ui.text)}>{v.edit_rev || 0}</dd>
      </dl>
    </label>
  );

  return (
    <ModalShell
      title={t("ui.sync.conflict_title", "Trận {{no}} có hai kết quả khác nhau", { no: conflict.match_no })}
      subtitle={`${conflict.sheet_name} · ${sideText(conflict.red, t)} – ${sideText(conflict.blue, t)}`}
      onClose={onClose}
      size="md"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{t("ui.sync.later", "Để sau")}</Btn>
          <Btn variant="primary" onClick={submit} loading={busy}>
            {choose === "incoming" ? t("ui.sync.use_incoming", "Dùng kết quả từ {{peer}}", { peer: conflict.from_label }) : t("ui.sync.use_local", "Giữ bản trên máy này")} <Kbd className="ml-1">Enter</Kbd>
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className={cx("text-sm", ui.text)}>
          {conflict.reason === "RESULT_LOCKED"
            ? t("ui.sync.conflict_locked", "Nội dung đã chốt kết quả nên kết quả từ {{peer}} chưa được ghi. Muốn dùng kết quả này: mở khoá (ghi lý do) ở màn Kết quả & In rồi chọn lại; giữ bản trên máy này thì kết quả đã chốt không đổi.", { peer: conflict.from_label })
            : manual
            ? t("ui.sync.conflict_manual", "Máy này đã nhập tay người thắng; kết quả từ {{peer}} vừa về lại khác. Chọn bản đúng.", { peer: conflict.from_label })
            : t("ui.sync.conflict_both", "Hai máy cùng sửa trận này lúc mất kết nối. Chọn bản đúng; bản được chọn gửi cho mọi máy trong nhóm.")}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Card value="local" v={conflict.local} title={manual ? t("ui.sync.manual_here", "Nhập tay trên máy này") : t("ui.sync.this_machine", "Bản trên máy này")} />
          <Card value="incoming" v={conflict.incoming} title={t("ui.sync.from_peer", "Kết quả từ {{peer}}", { peer: conflict.from_label })} />
        </div>
        <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-900/40">
          <div className="font-medium text-amber-700 dark:text-amber-400">
            {choose === "incoming" ? t("ui.sync.affect_incoming", "Ảnh hưởng nếu chọn kết quả từ {{peer}}", { peer: conflict.from_label }) : t("ui.sync.affect_local", "Ảnh hưởng nếu giữ bản trên máy này")}
          </div>
          <div className={ui.text}>
            {affected?.length
              ? affected.map((a) => a.played
                ? t("ui.sync.dep_played", "Trận {{no}} đã đấu dựa trên bản cũ – cần xử lý tay.", { no: a.match_no })
                : t("ui.sync.dep_fix", "Trận {{no}} đã ghép người thắng cũ, chưa đấu: tự đổi sang người thắng mới.", { no: a.match_no })).join(" ")
              : t("ui.sync.no_dep", "Không có trận nào đã đấu bị ảnh hưởng.")}
          </div>
        </div>
        {error ? <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">{error}</p> : null}
      </div>
    </ModalShell>
  );
};

/** N7: nhập tay người thắng của trận ở sân khác */
export const ManualWinnerDialog = ({ source, court, dkId, onClose, onDone }) => {
  const { t } = useTranslation();
  const [winner, setWinner] = useState(null);
  const [reporter, setReporter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const no = source.data[0];
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await axios.post(`${API}/manual-winner`, { competition_dk_id: Number(dkId), match_no: no, winner, reporter });
      onDone(winner);
    } catch (e) {
      setError(e?.response?.data?.message || e.message);
    } finally {
      setBusy(false);
    }
  };
  const Opt = ({ value, name, unit, label }) => (
    <label className={cx("flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2", winner === value ? "border-blue-600 ring-2 ring-blue-100 dark:ring-blue-900" : "border-slate-200 dark:border-slate-700")}>
      <input type="radio" name="manual-winner" checked={winner === value} onChange={() => setWinner(value)} />
      <span>
        <span className={cx("block font-medium", ui.text)}>{name || "—"} · {label}</span>
        <span className={cx("block text-xs", ui.muted)}>{unit || "—"}</span>
      </span>
    </label>
  );
  return (
    <ModalShell
      title={t("ui.sync.manual_title", "Ai thắng trận {{no}} ở {{court}}?", { no, court })}
      subtitle={t("ui.sync.manual_short", "Chưa nhận được kết quả từ {{court}}", { court })}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{t("ui.sync.wait_more", "Chờ thêm")} <Kbd className="ml-1">Esc</Kbd></Btn>
          <Btn variant="primary" onClick={submit} loading={busy} disabled={!winner || !reporter.trim()}>{t("ui.sync.use_manual", "Dùng kết quả nhập tay")}</Btn>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className={cx("text-sm", ui.text)}>{t("ui.sync.manual_sub", "Nhập người thắng để trận sau đi tiếp; khi kết quả thật về, máy tự so và báo nếu khác.")}</p>
        <Opt value="red" name={source.data[3]} unit={source.data[4]} label={t("ui.sync.red", "giáp đỏ")} />
        <Opt value="blue" name={source.data[6]} unit={source.data[7]} label={t("ui.sync.blue", "giáp xanh")} />
        <Field label={t("ui.sync.reporter", "Người báo kết quả")} htmlFor="manual-reporter" hint={t("ui.sync.reporter_hint", "Lưu vào nhật ký trận")}>
          <input id="manual-reporter" className={ui.input} value={reporter} placeholder={t("ui.sync.reporter_ph", "Thư ký {{court}} báo qua bộ đàm", { court })} onChange={(e) => setReporter(e.target.value)} />
        </Field>
        <p className={cx("text-xs", ui.muted)}>{t("ui.sync.manual_note", "Chỉ nhập người thắng, không nhập tỉ số. Tỉ số và biên bản lấy từ {{court}} khi nối lại.", { court })}</p>
        {error ? <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">{error}</p> : null}
      </div>
    </ModalShell>
  );
};
