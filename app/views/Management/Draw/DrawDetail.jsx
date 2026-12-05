import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Btn, Card, Checkbox, InfoList, Kbd, PageHeader, StatusChip, WsDialog, cx, ui } from "../../../components/ui";
import BracketTree, { bracketGeometry, bracketLegend } from "./BracketTree";
import PrintSheets from "./PrintSheets";
import {
  DRAW_PATH,
  api,
  bracketScale,
  bracketTree,
  byText,
  disciplineLabel,
  entryCountLabel,
  errMsg,
  fetchReferees,
  fmtDateTime,
  hotkeyAllowed,
  knockoutAthletes,
  methodLabel,
  isTeamEntry,
  printContext,
  roundSummary,
  rulesText,
} from "./drawUtils";

const BY_KEY = "ds.draw.by";
const pad2 = (n) => String(n).padStart(2, "0");

/**
 * Figma D2 (thiết lập · Đối kháng), D3 (kết quả · sơ đồ nhánh), D4 (tạo trận và khoá sơ đồ),
 * D5 (thứ tự lượt · Quyền / Võ nhạc). Bốc lại khi chưa tạo trận phải ghi lý do; đã tạo trận thì
 * phải huỷ các trận chưa đấu trước (cũng ghi lý do).
 */
export default function DrawDetail({ t, id }) {
  const navigate = useNavigate();
  const [c, setC] = useState(null);
  const [error, setError] = useState(null);
  const [redraw, setRedraw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [printJob, setPrintJob] = useState(null);
  const [recordOpen, setRecordOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setC(await api.get(id));
    } catch (e) {
      setError(errMsg(e));
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const print = useCallback(
    async (mode = "sheets", content = c) => {
      if (!content?.draw) return;
      const ctx = await printContext();
      setPrintJob({ contents: [content], ...ctx, mode, seq: Date.now() });
    },
    [c]
  );

  const printRecord = async (meta) => {
    setBusy(true);
    try {
      const next = await api.meta(c.id, meta);
      setC(next);
      setRecordOpen(false);
      await print("record", next);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  if (error && !c)
    return (
      <div>
        <PageHeader breadcrumb={[{ label: t("ui.draw.title", "Bốc thăm"), to: DRAW_PATH }]} title={t("ui.draw.title", "Bốc thăm")} />
        <p role="alert" className="text-sm text-status-danger">
          {error}
        </p>
      </div>
    );
  if (!c) return <p className={cx("py-10 text-center text-sm", ui.muted)}>{t("ui.draw.loading", "Đang tải…")}</p>;

  const setup = c.status === "new" || (redraw && c.status === "drawn");
  const isDk = c.kind === "DK";
  const single = isDk && c.entries.length <= 1;
  const crumbState =
    c.status === "created"
      ? isDk
        ? t("ui.draw.cs_created_dk", "đã tạo trận · đã khoá")
        : t("ui.draw.cs_created_team", "đã tạo lượt · đã khoá")
      : c.status === "drawn"
        ? isDk
          ? t("ui.draw.cs_drawn_dk", "đã bốc thăm, chưa tạo trận")
          : t("ui.draw.cs_drawn_team", "đã bốc thăm, chưa tạo lượt")
        : t("ui.draw.cs_new", "chưa bốc thăm");
  const breadcrumb = [
    { label: t("ui.draw.title", "Bốc thăm"), to: DRAW_PATH },
    {
      label: [
        disciplineLabel(t, c),
        isTeamEntry(c) ? entryCountLabel(t, c) : t("ui.draw.n_athletes", { n: c.entries.length, defaultValue: "{{n}} VĐV" }),
        crumbState,
      ].join(" · "),
    },
  ];

  const onDrawn = (next) => {
    setC(next);
    setRedraw(false);
  };

  const doCreate = async () => {
    setBusy(true);
    try {
      setC(await api.create(c.id));
      setCreateOpen(false);
    } catch (e) {
      setError(errMsg(e));
      setCreateOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const doCancel = async (reason) => {
    setBusy(true);
    try {
      setC(await api.cancel(c.id, reason));
      setCancelOpen(false);
    } catch (e) {
      setError(errMsg(e));
      setCancelOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {setup || single ? (
        <SetupView
          t={t}
          c={c}
          single={single}
          breadcrumb={breadcrumb}
          redraw={redraw}
          onCancelRedraw={() => setRedraw(false)}
          onDrawn={onDrawn}
          onMeta={setC}
        />
      ) : (
        <ResultView
          t={t}
          c={c}
          breadcrumb={breadcrumb}
          error={error}
          onRedraw={() => {
            setError(null);
            setRedraw(true);
          }}
          onCreate={() => setCreateOpen(true)}
          onCancelMatches={() => setCancelOpen(true)}
          onPrint={() => print("sheets")}
          onPrintRecord={() => setRecordOpen(true)}
          onOpenMatches={() =>
            navigate(isDk ? `/management/competition-data/${c.competition_dk_id}` : `/management/competition-data-other/${c.competition_dk_id}`)
          }
        />
      )}
      <CreateDialog t={t} c={c} open={createOpen} busy={busy} onClose={() => setCreateOpen(false)} onConfirm={doCreate} />
      <CancelDialog t={t} c={c} open={cancelOpen} busy={busy} onClose={() => setCancelOpen(false)} onConfirm={doCancel} />
      <RecordDialog t={t} c={c} open={recordOpen} busy={busy} onClose={() => setRecordOpen(false)} onConfirm={printRecord} />
      {printJob && <PrintSheets key={printJob.seq} t={t} job={printJob} onDone={() => setPrintJob(null)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* D2 / D5 – thiết lập bốc thăm                                         */
/* ------------------------------------------------------------------ */

function SetupView({ t, c, single, breadcrumb, redraw, onCancelRedraw, onDrawn, onMeta }) {
  const isDk = c.kind === "DK";
  const prev = c.draw || {};
  const st = c.settings || {};
  const [method, setMethod] = useState(st.method || prev.method || "random");
  const [seeds, setSeeds] = useState(() => {
    const s = {};
    if (st.seeds) Object.entries(st.seeds).forEach(([k, v]) => v !== "" && v != null && (s[k] = String(v)));
    return s;
  });
  const [lots, setLots] = useState({});
  const [bye, setBye] = useState(st.byePosition || prev.byePosition || "bottom");
  const [separate, setSeparate] = useState(st.separateUnits ?? prev.separateUnits ?? true);
  const [seedHalves, setSeedHalves] = useState(st.seedHalves ?? prev.seedHalves ?? true);
  const [seedBye, setSeedBye] = useState(st.seedBye ?? prev.seedBye ?? true);
  const [by, setBy] = useState(() => st.by || prev.by || localStorage.getItem(BY_KEY) || "");
  const [witness, setWitness] = useState(() => String(st.witnessUnits ?? prev.witnessUnits ?? ""));
  const [referees, setReferees] = useState([]);
  const [weighed, setWeighed] = useState(() => {
    const w = {};
    Object.entries(st.meta?.weighed || {}).forEach(([k, v]) => (w[k] = String(v)));
    return w;
  });
  useEffect(() => {
    fetchReferees().then(setReferees);
  }, []);
  const saveWeighed = async (i) => {
    const v = String(weighed[i] ?? "").trim();
    const cur = st.meta?.weighed?.[i];
    if ((cur == null && v === "") || (cur != null && Number(v.replace(",", ".")) === cur)) return;
    try {
      const next = await api.meta(c.id, { weighed: { [i]: v === "" ? null : v } });
      const kg = next.settings?.meta?.weighed?.[i];
      setWeighed((w) => ({ ...w, [i]: kg != null ? String(kg) : "" }));
      onMeta(next);
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [badRow, setBadRow] = useState(null);

  const n = c.entries.length;
  const scale = bracketScale(n);
  const seedVals = Object.values(seeds).filter((v) => String(v).trim() !== "");
  const dupSeed = seedVals.length !== new Set(seedVals.map(Number)).size;
  const badSeed = seedVals.some((v) => !(Number(v) > 0 && Number.isInteger(Number(v))));
  const nSeeded = method === "excel" ? c.entries.filter((e) => e.priority != null).length : seedVals.length;
  const manualCount = isDk ? n - nSeeded : n;
  const canDraw = !single && !busy && (!redraw || reason.trim()) && !(isDk && method !== "excel" && (dupSeed || badSeed));

  const submit = useCallback(async () => {
    if (!canDraw) return;
    setBusy(true);
    setErr(null);
    setBadRow(null);
    try {
      if (by) localStorage.setItem(BY_KEY, by);
      const cleanSeeds = {};
      Object.entries(seeds).forEach(([k, v]) => String(v).trim() !== "" && (cleanSeeds[k] = Number(v)));
      const next = await api.draw(c.id, {
        method,
        seeds: isDk ? cleanSeeds : undefined,
        lots: method === "manual" ? Object.fromEntries(Object.entries(lots).map(([k, v]) => [k, Number(v)])) : undefined,
        byePosition: bye,
        separateUnits: separate,
        seedHalves,
        seedBye,
        by,
        witnessUnits: witness.trim() ? Number(witness) : null,
        reason: redraw ? reason.trim() : undefined,
      });
      onDrawn(next);
    } catch (e) {
      setErr(errMsg(e));
      const idx = e?.response?.data?.data?.index;
      if (idx != null) setBadRow(idx);
    } finally {
      setBusy(false);
    }
  }, [canDraw, by, witness, seeds, lots, method, bye, separate, seedHalves, seedBye, reason, redraw, c.id, isDk, onDrawn]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && hotkeyAllowed(e)) {
        e.preventDefault();
        submit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [submit]);

  const seededList = useMemo(() => {
    if (method === "excel") return new Set(c.entries.map((e, i) => (e.priority != null ? i : -1)).filter((i) => i >= 0));
    return new Set(Object.entries(seeds).filter(([, v]) => String(v).trim() !== "").map(([k]) => Number(k)));
  }, [method, seeds, c.entries]);

  const methods = [
    { v: "random", label: methodLabel(t, "random"), desc: t("ui.draw.m_random_desc", "Ghi mã lần bốc để kiểm tra lại") },
    {
      v: "manual",
      label: methodLabel(t, "manual"),
      desc: t("ui.draw.m_manual_desc", "Bốc thăm trực tiếp tại họp chuyên môn, thư ký nhập số"),
    },
    {
      v: "excel",
      label: methodLabel(t, "excel"),
      desc: isDk ? t("ui.draw.m_excel_desc", "Theo thứ tự và cột THỨ TỰ ƯU TIÊN của sheet HC") : t("ui.draw.m_excel_desc_team", "Theo thứ tự trong tệp Excel"),
    },
  ];

  return (
    <div>
      <PageHeader
        breadcrumb={breadcrumb}
        title={c.name}
        actions={
          <>
            {redraw && <Btn onClick={onCancelRedraw}>{t("ui.draw.keep_old", "Giữ kết quả cũ")}</Btn>}
            {!single && (
              <Btn variant="primary" onClick={submit} disabled={!canDraw} loading={busy} data-testid="draw-submit">
                {redraw ? t("ui.draw.redraw", "Bốc lại") : t("ui.draw.do_draw", "Bốc thăm")}
                <span aria-hidden="true">
                  <Kbd className="ml-2 border-ws-on-primary text-ws-on-primary">Enter</Kbd>
                </span>
              </Btn>
            )}
          </>
        }
      />
      {single && (
        <p className={cx("mb-4 text-sm", ui.muted)}>
          {t("ui.draw.single_note", "Nội dung chỉ có 1 VĐV nên không cần bốc thăm và không có trận đấu.")}
        </p>
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_368px]">
        <div>
          <div className={ui.tableWrap}>
            <table className={ui.table} data-testid="draw-entries">
              <thead>
                <tr>
                  <th scope="col" className={cx(ui.th, "w-12")}>#</th>
                  <th scope="col" className={ui.th}>{t("ui.draw.col_athlete", "Vận động viên")}</th>
                  <th scope="col" className={ui.th}>{t("ui.draw.col_unit", "Đơn vị")}</th>
                  {isDk && <th scope="col" className={cx(ui.th, "w-32")}>{t("ui.draw.col_weighed", "Cân nặng")}</th>}
                  {isDk && <th scope="col" className={cx(ui.th, "w-32")}>{method === "excel" ? t("ui.draw.col_priority", "Thứ tự ưu tiên") : t("ui.draw.col_seed", "Hạt giống")}</th>}
                  <th scope="col" className={cx(ui.th, "w-28")}>{t("ui.draw.col_lot", "Số thăm")}</th>
                </tr>
              </thead>
              <tbody>
                {c.entries.map((e, i) => {
                  const seeded = isDk && seededList.has(i);
                  return (
                    <tr key={i} className={cx(ui.tr, badRow === i && "bg-red-50/70 dark:bg-red-950/30")}>
                      <td className={cx(ui.td, "py-2 font-mono text-xs", ui.muted)}>{i + 1}</td>
                      <td className={cx(ui.td, "py-2 font-medium")}>{e.name}</td>
                      <td className={cx(ui.td, "py-2")}>{e.unit}</td>
                      {isDk && (
                        <td className={cx(ui.td, "py-1")}>
                          <span className="inline-flex items-center gap-1.5">
                            <input
                              type="text"
                              inputMode="decimal"
                              aria-label={t("ui.draw.weighed_for", { name: e.name, defaultValue: "Cân thực tế của {{name}} (kg)" })}
                              title={e.weight ? t("ui.draw.weight_class", { w: e.weight, defaultValue: "Hạng cân {{w}}" }) : undefined}
                              value={weighed[i] ?? ""}
                              placeholder="—"
                              onChange={(ev) => setWeighed((w) => ({ ...w, [i]: ev.target.value }))}
                              onBlur={() => saveWeighed(i)}
                              onKeyDown={(ev) => ev.key === "Enter" && ev.currentTarget.blur()}
                              className={cx(ui.input, "h-8 w-20 font-mono")}
                            />
                            <span className={cx("text-xs", ui.muted)}>kg</span>
                          </span>
                        </td>
                      )}
                      {isDk && (
                        <td className={cx(ui.td, "py-1")}>
                          {method === "excel" ? (
                            <span className="font-mono text-sm">{e.priority ?? "—"}</span>
                          ) : (
                            <input
                              type="number"
                              min="1"
                              inputMode="numeric"
                              aria-label={t("ui.draw.seed_for", { name: e.name, defaultValue: "Hạt giống của {{name}}" })}
                              value={seeds[i] ?? ""}
                              placeholder="—"
                              onChange={(ev) => setSeeds((s) => ({ ...s, [i]: ev.target.value }))}
                              className={cx(ui.input, "h-8 w-24 font-mono")}
                            />
                          )}
                        </td>
                      )}
                      <td className={cx(ui.td, "py-1")}>
                        {method === "manual" && !seeded ? (
                          <input
                            type="number"
                            min="1"
                            inputMode="numeric"
                            aria-label={t("ui.draw.lot_for", { name: e.name, defaultValue: "Số thăm của {{name}}" })}
                            value={lots[i] ?? ""}
                            placeholder="—"
                            onChange={(ev) => setLots((s) => ({ ...s, [i]: ev.target.value }))}
                            className={cx(ui.input, "h-8 w-20 font-mono")}
                          />
                        ) : (
                          <span className={ui.muted}>{seeded ? t("ui.draw.seeded_short", "HG") : "—"}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className={cx("mt-3 text-xs", ui.muted)}>
            {isDk
              ? t("ui.draw.seed_note", "Hạt giống theo điều lệ (ví dụ nhất, nhì giải trước). Để trống nếu bốc thăm hoàn toàn ngẫu nhiên.")
              : t("ui.draw.order_note", "Số thăm nhỏ thi trước.")}
            {isDk && " " + t("ui.draw.weighed_note", "Cân nặng: số cân thực tế (kg) khi cân trước giải.")}
            {method === "manual" && " " + t("ui.draw.manual_note", { n: manualCount, defaultValue: "Nhập đủ số thăm 1–{{n}}, không trùng." })}
          </p>
          {isDk && method !== "excel" && (dupSeed || badSeed) && (
            <p role="alert" className="mt-2 text-sm text-status-danger">
              {dupSeed ? t("ui.draw.seed_dup", "Hai VĐV đang trùng số hạt giống") : t("ui.draw.seed_bad", "Hạt giống phải là số nguyên dương")}
            </p>
          )}
        </div>

        <Card className="flex flex-col gap-5 self-start p-5">
          <fieldset className="flex flex-col gap-2">
            <legend className={cx("mb-2 text-sm", ui.text)}>{t("ui.draw.method", "Cách bốc thăm")}</legend>
            {methods.map((m) => (
              <label
                key={m.v}
                className={cx(
                  "flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3",
                  method === m.v ? "border-ws-primary ring-1 ring-ws-primary" : "border-ws-line hover:bg-ws-subtle"
                )}
              >
                <input
                  type="radio"
                  name="draw-method"
                  value={m.v}
                  checked={method === m.v}
                  onChange={() => setMethod(m.v)}
                  className="mt-0.5 h-4 w-4 border-ws-control text-ws-primary focus:ring-ws-primary"
                />
                <span>
                  <span className={cx("block text-sm font-medium", ui.text)}>{m.label}</span>
                  <span className={cx("block text-xs", ui.muted)}>{m.desc}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {isDk && (
            <div>
              <div id="draw-bye-label" className={cx("mb-2 text-sm", ui.text)}>
                {t("ui.draw.bye", "Miễn đấu (khi số VĐV không đủ 2, 4, 8, 16…)")}
              </div>
              <div role="radiogroup" aria-labelledby="draw-bye-label" className="flex gap-2">
                {[
                  ["bottom", t("ui.draw.bye_bottom_btn", "Nhánh dưới")],
                  ["top", t("ui.draw.bye_top_btn", "Nhánh trên")],
                ].map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={bye === v}
                    onClick={() => setBye(v)}
                    className={cx(
                      "h-8 rounded-lg border px-3 text-sm",
                      bye === v ? "border-transparent bg-ws-subtle font-medium text-ws-text" : "border-ws-line text-ws-text hover:bg-ws-subtle"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <div className={cx("text-sm", ui.text)}>{t("ui.draw.rules", "Quy tắc")}</div>
            {isDk && (
              <>
                <Checkbox
                  id="draw-r1"
                  checked={method === "excel" || seedHalves}
                  disabled={method === "excel"}
                  onChange={setSeedHalves}
                  label={t("ui.draw.rule_seed12", "Hạt giống 1 và 2 ở hai nhánh khác nhau")}
                />
                <Checkbox
                  id="draw-r2"
                  checked={method === "excel" || seedBye}
                  disabled={method === "excel"}
                  onChange={setSeedBye}
                  label={t("ui.draw.rule_seedbye", "Hạt giống được ưu tiên miễn đấu")}
                />
              </>
            )}
            <Checkbox
              id="draw-r3"
              checked={separate && method === "random"}
              disabled={method !== "random"}
              onChange={setSeparate}
              label={
                isDk
                  ? t("ui.draw.rule_sep_dk", "Tách VĐV cùng đơn vị ở vòng đầu khi có thể")
                  : t("ui.draw.rule_sep_team", "Không để 2 VĐV cùng đơn vị thi liền nhau")
              }
            />
            {method !== "random" && <p className={cx("text-xs", ui.muted)}>{t("ui.draw.rule_sep_note", "Chỉ áp dụng khi máy bốc ngẫu nhiên.")}</p>}
            {isDk && method === "excel" && <p className={cx("text-xs", ui.muted)}>{t("ui.draw.rule_excel_note", "Nhập từ Excel giữ cách xếp hạt giống như sheet HC.")}</p>}
            {isDk && method !== "excel" && nSeeded === 0 && (
              <p className={cx("text-xs", ui.muted)}>{t("ui.draw.rule_seed_none", "Hai quy tắc hạt giống chỉ có tác dụng khi có VĐV hạt giống.")}</p>
            )}
          </div>

          <div>
            <label htmlFor="draw-by" className={cx("mb-1.5 block text-sm", ui.text)}>
              {t("ui.draw.by", "Người bốc")}
            </label>
            <input
              id="draw-by"
              list="draw-referees"
              value={by}
              onChange={(e) => setBy(e.target.value)}
              placeholder={t("ui.draw.by_ph", "Chọn trọng tài hoặc gõ tên")}
              className={ui.input}
            />
            <datalist id="draw-referees">
              {referees.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
            <label htmlFor="draw-witness" className={cx("mb-1.5 mt-3 block text-sm", ui.text)}>
              {t("ui.draw.witness", "Số đơn vị có đại diện chứng kiến")}
            </label>
            <div className="w-28">
              <input
                id="draw-witness"
                type="number"
                min="0"
                inputMode="numeric"
                value={witness}
                onChange={(e) => setWitness(e.target.value)}
                placeholder="—"
                className={cx(ui.input, "font-mono")}
              />
            </div>
          </div>

          {redraw && (
            <div>
              <label htmlFor="draw-reason" className={cx("mb-1.5 block text-sm", ui.text)}>
                {t("ui.draw.reason", "Lý do bốc lại")} <span className="text-status-danger">*</span>
              </label>
              <textarea
                id="draw-reason"
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={cx(ui.input, "h-auto py-2")}
                placeholder={t("ui.draw.reason_ph", "Ví dụ: nhập sai hạt giống")}
              />
              <p className={cx("mt-1 text-xs", ui.muted)}>
                {t("ui.draw.reason_note", { code: c.draw?.code, defaultValue: "Lần bốc {{code}} được giữ trong lịch sử kèm lý do." })}
              </p>
            </div>
          )}

          {isDk ? (
            <div className="rounded-lg bg-ws-subtle px-4 py-3">
              <div className={cx("text-xs", ui.muted)}>{t("ui.draw.scale", "Quy mô sơ đồ")}</div>
              <div className={cx("mt-1 text-base font-semibold", ui.text)} data-testid="draw-scale">
                {scale.matches
                  ? t("ui.draw.scale_main", { n, s: scale.slots, b: scale.byes, defaultValue: "{{n}} VĐV → sơ đồ {{s}} · {{b}} miễn đấu" })
                  : t("ui.draw.scale_none", "Chưa đủ VĐV để lập sơ đồ")}
              </div>
              {scale.matches > 0 && (
                <div className={cx("mt-1 text-sm", ui.text)}>
                  {t("ui.draw.scale_sub", {
                    m: scale.matches,
                    r: scale.rounds.length,
                    list: scale.rounds.join(", "),
                    defaultValue: "{{m}} trận · {{r}} vòng: {{list}}",
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg bg-ws-subtle px-4 py-3">
              <div className={cx("text-xs", ui.muted)}>{t("ui.draw.turns", "Số lượt")}</div>
              <div className={cx("mt-1 text-base font-semibold", ui.text)}>{t("ui.draw.n_turns", { n, defaultValue: "{{n}} lượt" })}</div>
            </div>
          )}
          {err && (
            <p role="alert" className="text-sm text-status-danger">
              {err}
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* D3 / D5 – kết quả                                                     */
/* ------------------------------------------------------------------ */

function ResultView({ t, c, breadcrumb, error, onRedraw, onCreate, onCancelMatches, onPrint, onPrintRecord, onOpenMatches }) {
  const isDk = c.kind === "DK";
  const created = c.status === "created";
  const tree = useMemo(() => (isDk ? bracketTree(knockoutAthletes(c.entries, c.draw), c.draw.byePosition || "bottom") : null), [c, isDk]);
  const count = isDk ? tree.matches : c.entries.length;
  const started = c.progress?.started || 0;

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        onPrint();
      } else if (e.key === "Enter" && !created && hotkeyAllowed(e)) {
        e.preventDefault();
        onCreate();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [created, onCreate, onPrint]);

  const strip = [
    [t("ui.draw.k_code", "Mã lần bốc"), <span className="font-mono">{c.draw.code}</span>],
    [t("ui.draw.k_time", "Thời điểm"), fmtDateTime(c.draw.at)],
    byText(t, c.draw) ? [t("ui.draw.k_by", "Người bốc"), byText(t, c.draw)] : null,
    isDk
      ? [t("ui.draw.k_method", "Cách bốc"), `${methodLabel(t, c.draw.method)} · ${rulesText(t, c)}`]
      : [
          t("ui.draw.k_rule", "Quy tắc"),
          c.draw.separateUnits && c.draw.method === "random"
            ? t("ui.draw.rule_sep_team", "Không để 2 VĐV cùng đơn vị thi liền nhau")
            : methodLabel(t, c.draw.method),
        ],
  ].filter(Boolean);

  return (
    <div>
      <PageHeader
        breadcrumb={breadcrumb}
        title={c.name}
        actions={
          <>
            {created ? (
              <Btn
                variant="danger-outline"
                onClick={onCancelMatches}
                disabled={started > 0}
                title={started > 0 ? t("ui.draw.cancel_blocked", { n: started, defaultValue: "Đã có {{n}} trận/lượt bắt đầu – không huỷ được" }) : undefined}
                data-testid="draw-cancel-matches"
              >
                {isDk ? t("ui.draw.cancel_matches", "Huỷ trận để bốc lại") : t("ui.draw.cancel_turns", "Huỷ lượt để bốc lại")}
              </Btn>
            ) : (
              <Btn onClick={onRedraw} data-testid="draw-redraw">
                {t("ui.draw.redraw", "Bốc lại")}
              </Btn>
            )}
            <Btn onClick={onPrintRecord} data-testid="draw-print-record">
              {t("ui.draw.print_record", "In biên bản")}
            </Btn>
            <Btn onClick={onPrint} data-testid="draw-print">
              {t("ui.draw.print", "In")}
              <span aria-hidden="true">
                <Kbd className="ml-2">Ctrl P</Kbd>
              </span>
            </Btn>
            {created ? (
              <Btn variant="primary" onClick={onOpenMatches} data-testid="draw-open-matches">
                {isDk ? t("ui.draw.open_matches", "Mở danh sách trận") : t("ui.draw.open_turns", "Mở danh sách lượt")}
              </Btn>
            ) : (
              <Btn variant="primary" onClick={onCreate} data-testid="draw-create">
                {isDk ? t("ui.draw.create_n", { n: count, defaultValue: "Tạo {{n}} trận" }) : t("ui.draw.create_turns_n", { n: count, defaultValue: "Tạo {{n}} lượt" })}
                <span aria-hidden="true">
                  <Kbd className="ml-2 border-ws-on-primary text-ws-on-primary">Enter</Kbd>
                </span>
              </Btn>
            )}
          </>
        }
      />
      {error && (
        <p role="alert" className="mb-4 text-sm text-status-danger">
          {error}
        </p>
      )}

      <div className={cx(ui.card, "mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm")} data-testid="draw-strip">
        {strip.map(([k, v], i) => (
          <span key={i} className="inline-flex items-baseline gap-2">
            <span className={ui.muted}>{k}</span>
            <span className={cx("font-medium", ui.text)}>{v}</span>
          </span>
        ))}
        {created && (
          <StatusChip tone="success" className="ml-auto">
            {isDk
              ? t("ui.draw.st_created_dk", { n: c.progress?.total ?? count, defaultValue: "Đã tạo {{n}} trận · đã khoá" })
              : t("ui.draw.st_created_team", { n: c.progress?.total ?? count, defaultValue: "Đã tạo {{n}} lượt · đã khoá" })}
          </StatusChip>
        )}
      </div>

      {isDk ? (
        <FitBracket t={t} c={c} tree={tree} />
      ) : (
        <>
          <div className={ui.tableWrap}>
            <table className={ui.table} data-testid="draw-order">
              <thead>
                <tr>
                  <th scope="col" className={cx(ui.th, "w-20")}>{t("ui.draw.col_turn", "Lượt")}</th>
                  <th scope="col" className={ui.th}>{t("ui.draw.col_athlete", "Vận động viên")}</th>
                  <th scope="col" className={ui.th}>{t("ui.draw.col_unit", "Đơn vị")}</th>
                  <th scope="col" className={cx(ui.th, "w-24")}>{t("ui.draw.col_lot", "Số thăm")}</th>
                  <th scope="col" className={ui.th}>{t("ui.draw.col_note", "Ghi chú")}</th>
                </tr>
              </thead>
              <tbody>
                {c.draw.order.map((idx, turn) => {
                  const e = c.entries[idx];
                  const note = c.draw.notes?.[idx];
                  return (
                    <tr key={idx} className={ui.tr}>
                      <td className={cx(ui.td, "font-mono")}>{pad2(turn + 1)}</td>
                      <td className={cx(ui.td, "font-medium")}>{e.name}</td>
                      <td className={ui.td}>{e.unit}</td>
                      <td className={cx(ui.td, "font-mono")}>{c.draw.lots?.[idx]}</td>
                      <td className={cx(ui.td, ui.muted)}>
                        {note?.sameAsTurn
                          ? t("ui.draw.note_moved", {
                              turn: pad2(note.sameAsTurn),
                              defaultValue: "Lùi lượt vì cùng đơn vị với lượt {{turn}}",
                            })
                          : ""}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className={cx("mt-3 text-xs", ui.muted)}>
            {t("ui.draw.order_caption", { n: c.entries.length, defaultValue: "{{n}} lượt · số thăm nhỏ thi trước" })}
            {c.draw.conflicts ? " · " + t("ui.draw.order_conflicts", { n: c.draw.conflicts, defaultValue: "còn {{n}} chỗ 2 VĐV cùng đơn vị thi liền nhau (không tách được)" }) : ""}
          </p>
        </>
      )}
      {c.history?.length > 0 && <HistoryNote t={t} c={c} />}
    </div>
  );
}

/** Sơ đồ trong thẻ: thu nhỏ tới 75% cho vừa bề ngang, nhỏ hơn nữa thì cuộn ngang */
function FitBracket({ t, c, tree }) {
  const ref = React.useRef(null);
  const legend = bracketLegend(t, c, tree);
  const geo = bracketGeometry(tree, legend.length);
  const [avail, setAvail] = useState(geo.width);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth));
    ro.observe(el);
    setAvail(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const scale = Math.max(0.75, Math.min(1, avail / geo.width));
  return (
    <Card className="p-5">
      <div ref={ref} className="overflow-x-auto">
        <div style={{ width: geo.width * scale, height: geo.height * scale }}>
          <div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: geo.width }}>
            <BracketTree t={t} tree={tree} lots={c.draw.lots} legend={legend} />
          </div>
        </div>
      </div>
    </Card>
  );
}

function HistoryNote({ t, c }) {
  const label = (h) =>
    h.action === "cancel"
      ? t("ui.draw.h_cancel", "Huỷ trận")
      : h.action === "reimport"
        ? t("ui.draw.h_reimport", "Nhập lại danh sách")
        : t("ui.draw.h_redraw", "Bốc lại");
  return (
    <details className={cx("mt-4 text-sm", ui.muted)}>
      <summary className="cursor-pointer">{t("ui.draw.history", { n: c.history.length, defaultValue: "Lịch sử bốc thăm ({{n}})" })}</summary>
      <ul className="mt-2 flex flex-col">
        {c.history
          .slice()
          .reverse()
          .map((h, i) => (
            <li key={i} className="border-t border-ws-line py-2">
              <span className={ui.text}>{label(h)}</span> · {fmtDateTime(h.replaced_at)} · {t("ui.draw.k_code", "Mã lần bốc")}{" "}
              <span className="font-mono">{h.code}</span>
              {h.reason && <> · {t("ui.draw.h_reason", { r: h.reason, defaultValue: "lý do: {{r}}" })}</>}
            </li>
          ))}
      </ul>
    </details>
  );
}

/* ------------------------------------------------------------------ */
/* D4 – tạo trận và khoá sơ đồ                                          */
/* ------------------------------------------------------------------ */

function CreateDialog({ t, c, open, busy, onClose, onConfirm }) {
  const isDk = c.kind === "DK";
  const sum = useMemo(() => {
    if (!open || !c.draw) return null;
    if (!isDk) return { rows: [{ name: t("ui.draw.turns", "Số lượt"), from: 1, to: c.entries.length }], byes: 0, total: c.entries.length };
    const tree = bracketTree(knockoutAthletes(c.entries, c.draw), c.draw.byePosition || "bottom");
    return { ...roundSummary(tree), total: tree.matches };
  }, [open, c, isDk, t]);
  if (!sum) return null;
  const range = (r) => (r.from === r.to ? `${r.from}` : `${r.from}–${r.to}`);
  return (
    <WsDialog
      open={open}
      onClose={onClose}
      width={560}
      title={
        isDk
          ? t("ui.draw.create_title", { n: sum.total, name: c.name, defaultValue: "Tạo {{n}} trận cho {{name}}?" })
          : t("ui.draw.create_title_team", { n: sum.total, name: c.name, defaultValue: "Tạo {{n}} lượt cho {{name}}?" })
      }
      description={
        isDk
          ? t("ui.draw.create_desc", "Sơ đồ sẽ khoá. Muốn bốc lại phải huỷ các trận chưa đấu và ghi lý do.")
          : t("ui.draw.create_desc_team", "Thứ tự sẽ khoá. Muốn bốc lại phải huỷ các lượt chưa thi và ghi lý do.")
      }
      footer={
        <>
          <Btn onClick={onClose}>
            {t("ui.draw.cancel", "Huỷ")}
            <span aria-hidden="true">
              <Kbd className="ml-2">Esc</Kbd>
            </span>
          </Btn>
          <Btn variant="primary" onClick={onConfirm} loading={busy} data-testid="draw-create-confirm" autoFocus>
            {isDk ? t("ui.draw.create_confirm", "Tạo trận và khoá sơ đồ") : t("ui.draw.create_confirm_team", "Tạo lượt và khoá thứ tự")}
            <span aria-hidden="true">
              <Kbd className="ml-2 border-ws-on-primary text-ws-on-primary">Enter</Kbd>
            </span>
          </Btn>
        </>
      }
    >
      <div className="rounded-lg bg-ws-subtle px-4 py-1">
        <InfoList
          className="[&>div:first-child]:border-t-0"
          rows={[
            ...sum.rows.map((r) => ({
              key: r.name,
              label: r.name,
              value: isDk ? t("ui.draw.match_range", { r: range(r), defaultValue: "Trận {{r}}" }) : t("ui.draw.turn_range", { r: range(r), defaultValue: "Lượt {{r}}" }),
            })),
            sum.byes > 0 && {
              key: "bye",
              label: t("ui.draw.byes", "Miễn đấu"),
              value: t("ui.draw.byes_note", { n: sum.byes, defaultValue: "{{n}} VĐV vào thẳng vòng 2" }),
            },
          ]}
        />
      </div>
      <p className={cx("mt-4 text-sm", ui.text)}>
        {isDk
          ? t("ui.draw.create_note", {
              n: sum.total,
              defaultValue: "Các trận mang số 1–{{n}} trong nội dung này. Số trận theo lịch từng sân có sau bước Chia sân.",
            })
          : t("ui.draw.create_note_team", "Các lượt được thêm vào danh sách lượt của máy này theo đúng thứ tự trên.")}
      </p>
    </WsDialog>
  );
}

function CancelDialog({ t, c, open, busy, onClose, onConfirm }) {
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (open) setReason("");
  }, [open]);
  const isDk = c.kind === "DK";
  const n = c.progress?.total ?? 0;
  return (
    <WsDialog
      open={open}
      onClose={onClose}
      width={520}
      title={
        isDk
          ? t("ui.draw.cancel_title", { n, name: c.name, defaultValue: "Huỷ {{n}} trận của {{name}}?" })
          : t("ui.draw.cancel_title_team", { n, name: c.name, defaultValue: "Huỷ {{n}} lượt của {{name}}?" })
      }
      description={t(
        "ui.draw.cancel_desc",
        "Các trận/lượt chưa đấu bị xoá khỏi danh sách, sơ đồ mở khoá để bốc lại. Kết quả bốc hiện tại vẫn giữ trong lịch sử."
      )}
      footer={
        <>
          <Btn onClick={onClose}>
            {t("ui.draw.keep", "Giữ nguyên")}
            <span aria-hidden="true">
              <Kbd className="ml-2">Esc</Kbd>
            </span>
          </Btn>
          <Btn variant="danger-outline" onClick={() => onConfirm(reason.trim())} disabled={!reason.trim()} loading={busy} data-testid="draw-cancel-confirm">
            {isDk ? t("ui.draw.cancel_confirm", "Huỷ trận") : t("ui.draw.cancel_confirm_team", "Huỷ lượt")}
          </Btn>
        </>
      }
    >
      <label htmlFor="draw-cancel-reason" className={cx("mb-1.5 block text-sm", ui.text)}>
        {t("ui.draw.reason", "Lý do bốc lại")} <span className="text-status-danger">*</span>
      </label>
      <textarea
        id="draw-cancel-reason"
        rows={3}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        className={cx(ui.input, "h-auto py-2")}
        placeholder={t("ui.draw.reason_ph", "Ví dụ: nhập sai hạt giống")}
      />
    </WsDialog>
  );
}

/* ------------------------------------------------------------------ */
/* D7 – thông tin biên bản bốc thăm trước khi in                        */
/* ------------------------------------------------------------------ */

const RECORD_FIELDS = [
  ["place", "ui.draw.rec_place", "Địa điểm"],
  ["secretary", "ui.draw.print_secretary", "Thư ký"],
  ["referee", "ui.draw.print_referee", "Tổng trọng tài"],
  ["supervisor", "ui.draw.print_supervisor", "Giám sát"],
];

function RecordDialog({ t, c, open, busy, onClose, onConfirm }) {
  const [form, setForm] = useState({});
  const [referees, setReferees] = useState([]);
  useEffect(() => {
    if (!open) return;
    const m = c.settings?.meta || {};
    setForm({ place: m.place || "", seedNote: m.seedNote || "", secretary: m.secretary || "", referee: m.referee || "", supervisor: m.supervisor || "" });
    fetchReferees().then(setReferees);
    if (!m.place)
      printContext().then((ctx) => ctx.tournament?.venue && setForm((f) => (f.place ? f : { ...f, place: ctx.tournament.venue })));
  }, [open, c]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return (
    <WsDialog
      open={open}
      onClose={onClose}
      width={520}
      title={t("ui.draw.rec_dialog_title", "In biên bản bốc thăm")}
      description={t("ui.draw.rec_dialog_desc", "Thông tin được lưu cùng nội dung và in lên biên bản. Để trống chỗ nào thì ký tay chỗ đó.")}
      footer={
        <>
          <Btn onClick={onClose}>{t("ui.draw.cancel", "Huỷ")}</Btn>
          <Btn variant="primary" onClick={() => onConfirm(form)} loading={busy} data-testid="draw-record-confirm">
            {t("ui.draw.rec_print", "Lưu và in")}
          </Btn>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {RECORD_FIELDS.map(([k, key, label]) => (
          <div key={k}>
            <label htmlFor={`draw-rec-${k}`} className={cx("mb-1.5 block text-sm", ui.text)}>
              {t(key, label)}
            </label>
            <input id={`draw-rec-${k}`} list={k === "place" ? undefined : "draw-rec-referees"} value={form[k] ?? ""} onChange={set(k)} className={ui.input} />
          </div>
        ))}
        {c.kind === "DK" && (
          <div>
            <label htmlFor="draw-rec-seedNote" className={cx("mb-1.5 block text-sm", ui.text)}>
              {t("ui.draw.rec_seed_note", "Ghi chú hạt giống")}
            </label>
            <textarea
              id="draw-rec-seedNote"
              rows={2}
              value={form.seedNote ?? ""}
              onChange={set("seedNote")}
              placeholder={t("ui.draw.rec_seed_ph", "Ví dụ: HG1 vô địch, HG2 á quân giải năm trước")}
              className={cx(ui.input, "h-auto py-2")}
            />
          </div>
        )}
        <datalist id="draw-rec-referees">
          {referees.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </div>
    </WsDialog>
  );
}
