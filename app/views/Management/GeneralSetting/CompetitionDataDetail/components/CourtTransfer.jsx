/**
 * Chuyển trận giữa các máy – bản gọn "Nhóm sân" (Figma N6 · N9; app giám định 8B).
 *
 * - N6 "Chuyển sang máy khác": chọn các trận chưa đấu → nhập IP máy nhận → máy nhận ghi nhận rồi máy này khoá
 *   các trận đó (chỉ xem, nút "Chấm ở Sân B"). Điện thoại đang chấm trận đó được báo sang máy mới.
 * - N9 "Nhận về máy này": máy kia hỏng / mất kết nối → đánh dấu các trận đã chọn do máy này chấm;
 *   khi máy kia bật lại, nó tự khoá các trận này.
 * - Máy nhận cần có sẵn nội dung thi (đồng bộ dữ liệu giải trước). Chưa có: ghép nhóm mã 6 số, tự đồng bộ kết quả.
 */
import React, { useEffect, useState } from "react";
import axios from "axios";
import { useTranslation } from "react-i18next";
import { ArrowsRightLeftIcon, ArrowDownOnSquareIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { Btn, Field, Pill, StickyActionBar, cx, ui } from "../../../../../components/ui";
import ModalShell from "./shared/ModalShell";

const API = "http://localhost:6789/api/court";
const LAST_PEER_KEY = "court:last_peer_ip";

/** Trận chọn được: chưa đấu, chưa chuyển đi */
export const isTransferable = (row) => row.match_status !== "FIN" && row.match_status !== "IN" && row.transfer_state !== "OUT" && !row.winner;
/** Trận nhận về được (N9): chưa xong, chưa chuyển đi */
export const isTakeable = (row) => row.match_status !== "FIN" && row.transfer_state !== "OUT" && !row.winner;

/** Tên sân hiển thị từ "Sân B · 192.168.1.30" */
export const peerName = (peer) => String(peer || "").split(" · ")[0] || "máy khác";

export const useCourtSelf = () => {
  const [self, setSelf] = useState(null);
  const reload = () =>
    axios
      .get(`${API}/self`)
      .then((r) => setSelf(r.data?.data || null))
      .catch(() => setSelf(null));
  useEffect(() => {
    reload();
  }, []);
  return [self, reload];
};

/** Nhãn ở cột Trạng thái */
export const TransferBadge = ({ row }) => {
  const { t } = useTranslation();
  if (row.transfer_state === "OUT")
    return (
      <Pill tone="slate" dot className="mt-1">
        {t("ui.court.moved_to", "Đã chuyển · {{peer}}", { peer: peerName(row.transfer_peer) })}
      </Pill>
    );
  if (row.transfer_state === "IN")
    return (
      <Pill tone="purple" dot className="mt-1">
        {t("ui.court.received_from", "Nhận từ {{peer}}", { peer: peerName(row.transfer_peer) })}
      </Pill>
    );
  return null;
};

const itemsOf = (rows, dkId) => rows.map((r) => ({ competition_dk_id: Number(dkId), match_no: r.data[0] }));

const MatchLines = ({ rows }) => (
  <ul className="max-h-56 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
    {rows.map((r) => (
      <li key={r.key} className="flex gap-3 px-3 py-2 text-sm">
        <span className={cx("w-16 shrink-0 font-semibold tabular-nums", ui.text)}>Trận {r.data[0]}</span>
        <span className={cx("truncate", ui.muted)}>
          {[r.data[3], r.data[6]].filter(Boolean).join(" – ") || "—"}
          {r.data[2] ? ` · ${r.data[2]}` : ""}
        </span>
      </li>
    ))}
  </ul>
);

/** N6: Chuyển các trận đã chọn sang máy khác */
export const TransferDialog = ({ rows, dkId, self, allRows, onClose, onDone }) => {
  const { t } = useTranslation();
  const [ip, setIp] = useState(() => localStorage.getItem(LAST_PEER_KEY) || "");
  const [peer, setPeer] = useState(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const check = async () => {
    setChecking(true);
    setError(null);
    setPeer(null);
    try {
      const addr = ip.trim().includes(":") ? ip.trim() : `${ip.trim()}:6789`;
      const r = await axios.get(`http://${addr}/api/court/self`, { timeout: 5000 });
      setPeer(r.data?.data || null);
    } catch {
      setError(t("ui.court.peer_unreachable", "Không kết nối được máy {{ip}}. Kiểm tra IP, dây mạng / Wi-Fi", { ip: ip.trim() }));
    } finally {
      setChecking(false);
    }
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await axios.post(`${API}/transfer-out`, { items: itemsOf(rows, dkId), peer_ip: ip.trim() });
      localStorage.setItem(LAST_PEER_KEY, ip.trim());
      onDone(r.data?.data);
    } catch (e) {
      setError(e?.response?.data?.message || e.message);
    } finally {
      setBusy(false);
    }
  };

  const left = allRows.filter((r) => r.transfer_state !== "OUT" && r.match_status !== "FIN").length;
  const peerLabel = peer?.label || t("ui.court.peer", "máy nhận");

  return (
    <ModalShell
      title={t("ui.court.transfer_title", "Chuyển {{count}} trận sang {{peer}}?", { count: rows.length, peer: peerLabel })}
      subtitle={t("ui.court.transfer_sub", "{{peer}} sẽ chấm các trận này; máy này ({{self}}) chỉ xem.", { peer: peerLabel, self: self?.label || "Sân A" })}
      onClose={onClose}
      size="md"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{t("common.cancel", "Huỷ")}</Btn>
          <Btn variant="primary" icon={ArrowsRightLeftIcon} onClick={submit} loading={busy} disabled={!peer || busy}>
            {t("ui.court.transfer_confirm", "Chuyển sang {{peer}}", { peer: peerLabel })}
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field
          label={t("ui.court.peer_ip", "IP máy nhận")}
          htmlFor="court-peer-ip"
          hint={t("ui.court.peer_ip_hint", "Xem ở máy nhận: Kết nối giám định › Địa chỉ máy chủ. Hai máy cùng mạng LAN")}
        >
          <div className="flex gap-2">
            <input
              id="court-peer-ip"
              className={cx(ui.input, "font-mono")}
              value={ip}
              placeholder="192.168.1.30"
              onChange={(e) => {
                setIp(e.target.value.replace(/[^0-9.:]/g, ""));
                setPeer(null);
              }}
              onKeyDown={(e) => e.key === "Enter" && check()}
            />
            <Btn variant="secondary" onClick={check} loading={checking} disabled={!ip.trim()}>
              {t("ui.court.check", "Kiểm tra")}
            </Btn>
          </div>
        </Field>
        {peer ? (
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
            {t("ui.court.peer_ok", "Đã thấy {{label}} ({{ip}})", { label: peer.label, ip: peer.ip })}
          </p>
        ) : null}
        <MatchLines rows={rows} />
        <p className={cx("text-sm", ui.muted)}>
          {t("ui.court.after", "Sau khi chuyển, máy này còn {{left}} trận chưa đấu. Trận đang đấu không chuyển được; mất kết nối với máy nhận thì không chuyển để tránh hai máy cùng chấm.", { left: Math.max(0, left - rows.length) })}
        </p>
        {error ? <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">{error}</p> : null}
      </div>
    </ModalShell>
  );
};

/** N9: Nhận các trận đã chọn về máy này (máy kia hỏng / mất kết nối) */
export const TakeOverDialog = ({ rows, dkId, onClose, onDone }) => {
  const { t } = useTranslation();
  const [ip, setIp] = useState(() => localStorage.getItem(LAST_PEER_KEY) || "");
  // Trận của sân nào thì mặc định nhận của sân đó (N4 đã chia sân)
  const [label, setLabel] = useState(() => rows.find((r) => r.court)?.court || "Sân B");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const inProgress = rows.filter((r) => r.match_status === "IN");

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await axios.post(`${API}/take-over`, { items: itemsOf(rows, dkId), peer_ip: ip.trim() || null, peer_label: label.trim() || null });
      onDone(r.data?.data);
    } catch (e) {
      setError(e?.response?.data?.message || e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      title={t("ui.court.take_title", "Nhận {{count}} trận của {{peer}} về máy này?", { count: rows.length, peer: label || "máy kia" })}
      subtitle={t("ui.court.take_sub", "Dùng khi máy kia hỏng hoặc mất kết nối lâu. Máy này chấm thêm các trận này.")}
      onClose={onClose}
      size="md"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{t("ui.court.wait_peer", "Chờ máy kia")}</Btn>
          <Btn variant="primary" icon={ArrowDownOnSquareIcon} onClick={submit} loading={busy} disabled={busy}>
            {t("ui.court.take_confirm", "Nhận trận về máy này")}
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t("ui.court.peer_label", "Tên máy kia")} htmlFor="court-take-label">
            <input id="court-take-label" className={ui.input} value={label} onChange={(e) => setLabel(e.target.value)} />
          </Field>
          <Field label={t("ui.court.peer_ip_opt", "IP máy kia (nếu biết)")} htmlFor="court-take-ip">
            <input
              id="court-take-ip"
              className={cx(ui.input, "font-mono")}
              value={ip}
              placeholder="192.168.1.30"
              onChange={(e) => setIp(e.target.value.replace(/[^0-9.:]/g, ""))}
            />
          </Field>
        </div>
        <MatchLines rows={rows} />
        {inProgress.length ? (
          <p className="text-sm font-medium text-amber-700 dark:text-amber-400">
            {t("ui.court.take_in_progress", "Trận {{nos}} đang đấu dở trên máy kia: đấu lại hoặc nhập kết quả từ biên bản giấy.", {
              nos: inProgress.map((r) => r.data[0]).join(", "),
            })}
          </p>
        ) : null}
        <p className={cx("text-sm", ui.muted)}>
          {t("ui.court.take_note", "Có IP máy kia: khi máy đó bật lại, nó tự khoá các trận này (chỉ xem) cho tới khi bạn trả lại. Kết quả máy kia chưa kịp gửi cần đối chiếu tay.")}
        </p>
        {error ? <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">{error}</p> : null}
      </div>
    </ModalShell>
  );
};

/** Đặt tên sân của máy này (hiện cho điện thoại và máy khác) */
export const CourtLabelDialog = ({ self, onClose, onDone }) => {
  const { t } = useTranslation();
  const [label, setLabel] = useState(self?.label || "Sân A");
  const [error, setError] = useState(null);
  const save = async () => {
    try {
      await axios.put(`${API}/self`, { label });
      onDone();
    } catch (e) {
      setError(e?.response?.data?.message || e.message);
    }
  };
  return (
    <ModalShell
      title={t("ui.court.label_title", "Tên sân của máy này")}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <Btn variant="secondary" onClick={onClose}>{t("common.cancel", "Huỷ")}</Btn>
          <Btn variant="primary" onClick={save} disabled={!label.trim()}>{t("common.save", "Lưu")}</Btn>
        </>
      }
    >
      <Field label={t("ui.court.label", "Tên sân")} htmlFor="court-label" hint={t("ui.court.label_hint", "Ví dụ: Sân A. Hiện trên điện thoại giám định và máy khác khi chuyển trận")}>
        <input id="court-label" className={ui.input} value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
      </Field>
      {error ? <p role="alert" className="mt-2 text-sm font-medium text-red-600 dark:text-red-400">{error}</p> : null}
    </ModalShell>
  );
};

/** Thanh dưới khi đã chọn trận */
export const SelectionBar = ({ count, canTransfer, onTransfer, onTake, onClear }) => {
  const { t } = useTranslation();
  if (!count) return null;
  return (
    <StickyActionBar>
      <span className="text-sm font-semibold">{t("ui.court.selected", "Đã chọn {{count}} trận", { count })}</span>
      <div className="ml-auto flex flex-wrap gap-2">
        <Btn size="sm" variant="primary" icon={ArrowsRightLeftIcon} onClick={onTransfer} disabled={!canTransfer}>
          {t("ui.court.transfer", "Chuyển sang máy khác")}
        </Btn>
        <Btn size="sm" variant="secondary" icon={ArrowDownOnSquareIcon} onClick={onTake}>
          {t("ui.court.take", "Nhận về máy này")}
        </Btn>
        <Btn size="sm" variant="ghost" icon={XMarkIcon} onClick={onClear} className="text-slate-200 hover:bg-slate-800">
          {t("ui.court.clear", "Bỏ chọn")}
        </Btn>
      </div>
    </StickyActionBar>
  );
};
