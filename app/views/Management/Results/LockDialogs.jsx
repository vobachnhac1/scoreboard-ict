import React, { useEffect, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon } from "@heroicons/react/24/outline";
import { Btn, Checkbox, Kbd, WsDialog, cx, ui } from "../../../components/ui";
import { fetchReferees } from "../Draw/drawUtils";
import { MEDAL, api, errMsg, fmtScore, progressLabel, ruleShort } from "./resultsUtils";

const LAST_CONFIRMER = "ds.results.confirmer";

/** Danh sách huy chương để tóm tắt (R2: theo hạng · R3: suy ra từ nhánh) */
export const medalSummary = (d) =>
  d.discipline === "dk"
    ? d.medals.map((m) => ({ key: `${m.medal}-${m.name}`, medal: m.medal, name: m.name, unit: m.unit }))
    : d.rows.filter((r) => r.medal).map((r) => ({ key: r.id, medal: r.medal, name: r.name, unit: r.unit, total: r.total, decidedBy: r.decidedBy }));

/** Figma R4 · Hộp thoại Chốt kết quả */
export function LockDialog({ t, open, data, onClose, onDone }) {
  const [confirmer, setConfirmer] = useState("");
  const [verified, setVerified] = useState(false);
  const [refs, setRefs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!open) return;
    setConfirmer(localStorage.getItem(LAST_CONFIRMER) || "");
    setVerified(false);
    setError(null);
    fetchReferees().then(setRefs);
  }, [open]);
  if (!data) return null;
  const kind = data.discipline;
  const n = data.nJudges;
  const rulesOn = data.rules || [];
  const medals = medalSummary(data);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.lock(data.dk_id, { content: data.content, confirmer, verified });
      localStorage.setItem(LAST_CONFIRMER, confirmer.trim());
      onDone(r);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const ok = confirmer.trim() && verified && !busy;

  return (
    <WsDialog
      open={open}
      onClose={onClose}
      width={720}
      title={t("ui.results.lock_title", { name: data.name, defaultValue: "Chốt kết quả {{name}}?" })}
      description={t("ui.results.lock_desc", {
        progress: progressLabel(t, { ...data, done: data.finished }),
        defaultValue: "{{progress}} đã có kết quả. Kết quả sau khi chốt dùng cho tổng sắp huy chương và bản in.",
      })}
      footer={
        <>
          <Btn onClick={onClose}>
            {t("ui.common.cancel", "Huỷ")} <Kbd>Esc</Kbd>
          </Btn>
          <Btn variant="primary" disabled={!ok} loading={busy} onClick={submit} data-testid="results-lock-confirm">
            {t("ui.results.lock", "Chốt kết quả")}
          </Btn>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) submit();
        }}
        className="flex flex-col gap-5"
      >
        <ul className="flex flex-col gap-3 rounded-[10px] bg-ws-bg px-5 py-4" data-testid="results-lock-medals">
          {medals.map((m) => (
            <li key={m.key} className="flex items-center gap-3">
              <span aria-hidden="true" className={cx("h-4 w-4 shrink-0 rounded-full", MEDAL[m.medal].dot)} />
              <div className="min-w-0">
                <div className="text-[15px] font-medium text-ws-text">
                  {m.name}
                  {m.total != null ? ` · ${fmtScore(m.total)}` : ""}
                </div>
                <div className="text-[13px] text-ws-muted">
                  {[
                    t(MEDAL[m.medal].key, MEDAL[m.medal].label),
                    m.unit,
                    m.decidedBy
                      ? m.decidedBy === "referee"
                        ? t("ui.results.by_referee", "Tổng trọng tài quyết")
                        : t("ui.results.won_by_rule", { idx: rulesOn.indexOf(m.decidedBy) + 2, defaultValue: "thắng quy tắc phụ {{idx}}" })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
            </li>
          ))}
          {!medals.length && <li className="text-sm text-ws-muted">{t("ui.results.no_medals", "Chưa có huy chương")}</li>}
        </ul>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="results-confirmer" className="text-sm font-medium text-ws-text">
            {t("ui.results.confirmer", "Người xác nhận (Tổng trọng tài)")}
          </label>
          <input
            id="results-confirmer"
            list="results-confirmer-list"
            className={ui.input}
            value={confirmer}
            onChange={(e) => setConfirmer(e.target.value)}
            placeholder={t("ui.results.confirmer_ph", "Họ tên Tổng trọng tài")}
            autoComplete="off"
          />
          <datalist id="results-confirmer-list">
            {refs.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </div>
        <Checkbox
          id="results-verified"
          checked={verified}
          onChange={setVerified}
          label={
            kind === "dk"
              ? t("ui.results.verified_dk", "Đã đối chiếu với biên bản giấy của các trận")
              : t("ui.results.verified", "Đã đối chiếu với biên bản giấy của các giám định")
          }
        />
        {n && kind !== "dk" && data.ties?.length > 0 && (
          <p className="text-xs text-ws-muted">
            {data.ties
              .map((tie) => `${tie.turns.map((x) => String(x).padStart(2, "0")).join(" = ")}: ${tie.rule ? ruleShort(t, kind, tie.rule, n) : "—"}`)
              .join(" · ")}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-status-danger">
            {error}
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </WsDialog>
  );
}

/** Mở khoá: bắt buộc ghi lý do, ghi nhật ký, bản in ghi "Đã sửa sau khi chốt" */
export function UnlockDialog({ t, open, data, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (open) {
      setReason("");
      setError(null);
    }
  }, [open]);
  if (!data) return null;
  const ok = reason.trim().length >= 5 && !busy;
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone(await api.unlock(data.dk_id, { content: data.content, reason, by: localStorage.getItem(LAST_CONFIRMER) || "" }));
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <WsDialog
      open={open}
      onClose={onClose}
      title={t("ui.results.unlock_title", { name: data.name, defaultValue: "Mở khoá kết quả {{name}}?" })}
      description={t(
        "ui.results.unlock_desc",
        "Nội dung trở lại trạng thái chưa chốt, không được tính vào tổng sắp cho tới khi chốt lại. Lý do được ghi nhật ký và bản in sau này ghi “Đã sửa sau khi chốt”."
      )}
      footer={
        <>
          <Btn onClick={onClose}>{t("ui.common.cancel", "Huỷ")}</Btn>
          <Btn variant="danger" disabled={!ok} loading={busy} onClick={submit} data-testid="results-unlock-confirm">
            {t("ui.results.unlock", "Mở khoá")}
          </Btn>
        </>
      }
    >
      <label htmlFor="results-unlock-reason" className="mb-1.5 block text-sm font-medium text-ws-text">
        {t("ui.results.unlock_reason", "Lý do mở khoá")}
      </label>
      <textarea
        id="results-unlock-reason"
        rows={3}
        className={cx(ui.input, "h-auto py-2")}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={t("ui.results.unlock_reason_ph", "VD: Sửa điểm GĐ3 lượt 05 theo biên bản giấy")}
      />
      {error && (
        <p role="alert" className="mt-2 text-sm text-status-danger">
          {error}
        </p>
      )}
    </WsDialog>
  );
}

/** Tổng trọng tài quyết thứ tự các VĐV vẫn bằng điểm sau mọi quy tắc phụ */
export function DecisionDialog({ t, open, data, tie, onClose, onDone }) {
  const [order, setOrder] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (open && tie) {
      setOrder(tie.ids.map((id, i) => ({ id, name: tie.names[i] })));
      setError(null);
    }
  }, [open, tie]);
  if (!data || !tie) return null;
  const move = (i, d) =>
    setOrder((o) => {
      const n = o.slice();
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });
  const submit = async () => {
    setBusy(true);
    try {
      onDone(await api.decide(data.dk_id, { content: data.content, ids: order.map((x) => x.id) }));
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <WsDialog
      open={open}
      onClose={onClose}
      title={t("ui.results.decide_title", "Tổng trọng tài quyết thứ hạng")}
      description={t("ui.results.decide_desc", { total: fmtScore(tie.total), defaultValue: "Các VĐV dưới đây cùng {{total}} điểm và bằng nhau ở mọi quy tắc phụ. Sắp xếp theo quyết định của Tổng trọng tài (trên = hạng cao hơn)." })}
      footer={
        <>
          <Btn onClick={onClose}>{t("ui.common.cancel", "Huỷ")}</Btn>
          <Btn variant="primary" loading={busy} onClick={submit} data-testid="results-decide-confirm">
            {t("ui.results.decide_save", "Lưu thứ tự")}
          </Btn>
        </>
      }
    >
      <ol className="flex flex-col gap-2" data-testid="results-decide-list">
        {order.map((x, i) => (
          <li key={x.id} className="flex items-center gap-3 rounded-lg border border-ws-line px-3 py-2">
            <span className="w-6 font-mono text-sm text-ws-muted">{i + 1}</span>
            <span className="flex-1 font-medium text-ws-text">{x.name}</span>
            <button type="button" className="rounded p-1 hover:bg-ws-subtle disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t("ui.results.move_up", { name: x.name, defaultValue: "Đưa {{name}} lên" })}>
              <ArrowUpIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="rounded p-1 hover:bg-ws-subtle disabled:opacity-30"
              disabled={i === order.length - 1}
              onClick={() => move(i, 1)}
              aria-label={t("ui.results.move_down", { name: x.name, defaultValue: "Đưa {{name}} xuống" })}
            >
              <ArrowDownIcon className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ol>
      {error && (
        <p role="alert" className="mt-2 text-sm text-status-danger">
          {error}
        </p>
      )}
    </WsDialog>
  );
}
