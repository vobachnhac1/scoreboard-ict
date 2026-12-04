/**
 * Chia sân (Figma "Quy trình chính – Đồng bộ nhiều sân", N1 / N1b).
 *
 * Mỗi trận Đối kháng thuộc một sân; chỉ máy của sân đó chấm trực tiếp, máy khác chỉ xem (N4).
 * Ba cách chia: chia đều xen kẽ, theo nội dung (cân theo số trận), tự kéo thả (kéo nội dung giữa các cột,
 * mở một nội dung để đổi sân từng trận). Tuỳ chọn đưa bán kết / chung kết về một sân trung tâm.
 * Trận đã xong giữ nguyên sân. Lưu xong mới tạo nhóm sân (N2).
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChevronDownIcon, ChevronRightIcon, PlusIcon } from "@heroicons/react/24/outline";
import { Btn, Card, cx, EmptyState, Kbd, PageHeader, Tabs, ui } from "../../../../components/ui";
import useConfirmModal from "../../../../hooks/useConfirmModal";
import ConfirmModal from "../../../../components/ConfirmModal";

const API = "http://localhost:6789/api/court";
const MINUTES_PER_MATCH = 6; // ước tính: 3 hiệp + nghỉ + đổi trận
const keyOf = (dkId, no) => `${dkId}:${no}`;
const isFinalRound = (round) => /^(BK|CK|BAN KET|CHUNG KET)/i.test(String(round || "").trim());

const fmtDuration = (min, t) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? t("ui.split.est_hm", "ước tính {{h}} giờ {{m}} phút", { h, m }) : t("ui.split.est_m", "ước tính {{m}} phút", { m });
};

/** Phần nội dung nằm ở một sân: "Cả nội dung" hoặc đếm theo loại trận (cột "Loại Trận": VL / BK / CK) */
const describePart = (matches, total, t) => {
  if (matches.length === total) return t("ui.split.whole", "Cả nội dung");
  const count = (re) => matches.filter((m) => re.test(String(m.round || "").trim())).length;
  const vl = count(/^VL/i);
  const bk = count(/^BK/i);
  const ck = count(/^CK/i);
  const other = matches.length - vl - bk - ck;
  const parts = [];
  if (vl) parts.push(t("ui.split.n_vl", "{{n}} vòng loại", { n: vl }));
  if (bk) parts.push(t("ui.split.n_bk", "{{n}} bán kết", { n: bk }));
  if (ck) parts.push(t("ui.split.n_ck", "{{n}} chung kết", { n: ck }));
  if (other) parts.push(t("ui.split.n_other", "{{n}} trận khác", { n: other }));
  return parts.join(" · ");
};

export default function CourtSplit() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { modalProps, showError, showSuccess } = useConfirmModal();
  const [loading, setLoading] = useState(true);
  const [self, setSelf] = useState("Sân A");
  const [courts, setCourts] = useState([]);
  const [contents, setContents] = useState([]);
  const [assign, setAssign] = useState({}); // key -> court
  const [mode, setMode] = useState("content");
  const [centerCourt, setCenterCourt] = useState(null);
  const [expanded, setExpanded] = useState(null); // `${court}:${dkId}`
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragDk, setDragDk] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await axios.get(`${API}/split`);
      const d = r.data?.data || {};
      setSelf(d.self || "Sân A");
      setCourts(d.courts || []);
      setContents(d.contents || []);
      const a = {};
      (d.contents || []).forEach((c) => c.matches.forEach((m) => { a[keyOf(c.id, m.match_no)] = m.court || null; }));
      setAssign(a);
      setDirty(false);
    } catch (e) {
      showError(t("ui.split.load_error", "Không tải được danh sách trận") + ": " + (e?.response?.data?.message || e.message));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const totalMatches = contents.reduce((n, c) => n + c.matches.length, 0);

  /** Áp một cách chia cho mọi trận chưa xong */
  const apply = (nextMode, center = centerCourt) => {
    if (!courts.length) return;
    const a = { ...assign };
    if (nextMode === "alternate") {
      let i = 0;
      contents.forEach((c) => c.matches.forEach((m) => {
        if (!m.done) a[keyOf(c.id, m.match_no)] = courts[i % courts.length];
        i += 1;
      }));
    } else if (nextMode === "content") {
      const load = Object.fromEntries(courts.map((ct) => [ct, 0]));
      [...contents].sort((x, y) => y.matches.length - x.matches.length).forEach((c) => {
        const target = courts.reduce((best, ct) => (load[ct] < load[best] ? ct : best), courts[0]);
        load[target] += c.matches.length;
        c.matches.forEach((m) => { if (!m.done) a[keyOf(c.id, m.match_no)] = target; });
      });
    }
    if (center) {
      contents.forEach((c) => c.matches.forEach((m) => { if (!m.done && isFinalRound(m.round)) a[keyOf(c.id, m.match_no)] = center; }));
    }
    setAssign(a);
    setDirty(true);
  };

  const changeMode = (m) => {
    setMode(m);
    if (m !== "manual") apply(m);
  };

  const moveContent = (dkId, court) => {
    const c = contents.find((x) => x.id === dkId);
    if (!c) return;
    const a = { ...assign };
    c.matches.forEach((m) => { if (!m.done) a[keyOf(c.id, m.match_no)] = court; });
    setAssign(a);
    setDirty(true);
  };

  const setMatchCourt = (dkId, no, court) => {
    setAssign((prev) => ({ ...prev, [keyOf(dkId, no)]: court }));
    setDirty(true);
  };

  const addCourt = () => {
    const last = courts[courts.length - 1] || "Sân A";
    const m = last.match(/^(.*?)([A-Z])$/);
    let next = m ? `${m[1]}${String.fromCharCode(m[2].charCodeAt(0) + 1)}` : `Sân ${courts.length + 1}`;
    while (courts.includes(next)) next = `${next}'`;
    if (courts.length >= 8) return;
    setCourts([...courts, next]);
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const assignments = [];
      contents.forEach((c) => c.matches.forEach((m) => assignments.push({ competition_dk_id: c.id, match_no: m.match_no, court: assign[keyOf(c.id, m.match_no)] || null })));
      const r = await axios.put(`${API}/split`, { courts, assignments });
      showSuccess(t("ui.split.saved", "Đã lưu chia sân cho {{count}} trận", { count: r.data?.data?.saved || 0 }));
      await load();
    } catch (e) {
      showError(e?.response?.data?.message || e.message);
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty && !saving) save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /** Mỗi sân: danh sách phần nội dung + số trận */
  const columns = useMemo(() => courts.map((court) => {
    const parts = contents
      .map((c) => ({ c, matches: c.matches.filter((m) => assign[keyOf(c.id, m.match_no)] === court) }))
      .filter((p) => p.matches.length);
    const count = parts.reduce((n, p) => n + p.matches.length, 0);
    return { court, parts, count };
  }), [courts, contents, assign]);

  const unassigned = contents.reduce((n, c) => n + c.matches.filter((m) => !assign[keyOf(c.id, m.match_no)]).length, 0);
  const splitContents = contents.filter((c) => new Set(c.matches.map((m) => assign[keyOf(c.id, m.match_no)]).filter(Boolean)).size > 1);
  const counts = columns.map((c) => c.count);
  const spread = counts.length > 1 ? (Math.max(...counts) - Math.min(...counts)) * MINUTES_PER_MATCH : 0;

  const breadcrumb = [
    { label: t("ui.matches.crumb_events", "Giải & nội dung"), onClick: () => navigate("/management/general-setting/competition-management") },
    { label: t("ui.split.title_short", "Chia sân") },
  ];

  if (loading) return <div className={cx("p-6 text-sm", ui.muted)}>{t("ui.split.loading", "Đang tải danh sách trận…")}</div>;

  return (
    <div>
      <PageHeader
        breadcrumb={breadcrumb}
        title={t("ui.split.title", "Chia sân · {{count}} trận", { count: totalMatches })}
        subtitle={courts.length > 2 && spread ? t("ui.split.spread", "Chênh lệch thời lượng giữa các sân: {{m}} phút", { m: spread }) : undefined}
        actions={
          <>
            <Btn variant="secondary" icon={PlusIcon} onClick={addCourt} disabled={courts.length >= 8}>{t("ui.split.add_court", "Thêm sân")}</Btn>
            {/* Lưu xong mới tạo nhóm sân (N2) */}
            <Btn variant="secondary" onClick={() => navigate("/management/court-group")} disabled={dirty} title={dirty ? t("ui.split.save_first", "Lưu chia sân trước") : undefined}>
              {t("ui.group.title_short", "Nhóm sân")}
            </Btn>
            <Btn variant="primary" onClick={save} loading={saving} disabled={!dirty || saving}>
              {t("ui.split.save", "Lưu chia sân")} <Kbd className="ml-1">Ctrl+S</Kbd>
            </Btn>
          </>
        }
        tabs={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs
              value={mode}
              onChange={changeMode}
              items={[
                { key: "alternate", label: t("ui.split.mode_alternate", "Chia đều xen kẽ") },
                { key: "content", label: t("ui.split.mode_content", "Theo nội dung") },
                { key: "manual", label: t("ui.split.mode_manual", "Tự kéo thả") },
              ]}
            />
            <label className={cx("flex items-center gap-2 text-sm", ui.muted)}>
              {t("ui.split.center", "Bán kết và chung kết mọi nội dung về")}
              <select
                className={cx(ui.input, "h-8 w-auto py-0")}
                value={centerCourt || ""}
                onChange={(e) => {
                  const v = e.target.value || null;
                  setCenterCourt(v);
                  if (mode !== "manual") apply(mode, v);
                  else if (v) apply("manual", v);
                }}
              >
                <option value="">{t("ui.split.center_none", "sân được chia")}</option>
                {courts.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </div>
        }
      />

      {!contents.length ? (
        <Card padded={false}>
          <EmptyState title={t("ui.split.empty", "Chưa có nội dung Đối kháng")} description={t("ui.split.empty_desc", "Nhập Excel hoặc nạp gói giải ở Giải & nội dung trước khi chia sân.")} />
        </Card>
      ) : (
        <>
          <div className={cx("grid gap-4", courts.length <= 2 ? "md:grid-cols-2" : courts.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2 xl:grid-cols-4")}>
            {columns.map((col) => (
              <Card
                key={col.court}
                className={cx("flex flex-col gap-2", dragDk != null && "ring-2 ring-blue-200 dark:ring-blue-900")}
                onDragOver={(e) => mode === "manual" && e.preventDefault()}
                onDrop={() => { if (mode === "manual" && dragDk != null) moveContent(dragDk, col.court); setDragDk(null); }}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={cx("text-xl font-bold", ui.text)}>{col.court}</span>
                    {col.court === self ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-current" /> {t("ui.split.this_machine", "Máy này")}
                      </span>
                    ) : null}
                  </div>
                  <span className={cx("font-mono text-lg font-semibold tabular-nums", ui.text)}>{t("ui.split.n_matches", "{{count}} trận", { count: col.count })}</span>
                </div>
                <div className={cx("text-xs", ui.muted)}>{fmtDuration(col.count * MINUTES_PER_MATCH, t)}</div>
                <ul className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-700 dark:border-slate-700">
                  {col.parts.length === 0 ? (
                    <li className={cx("py-3 text-sm", ui.muted)}>{mode === "manual" ? t("ui.split.drop_here", "Kéo nội dung vào đây") : t("ui.split.none", "Chưa có trận")}</li>
                  ) : col.parts.map(({ c, matches }) => {
                    const exp = expanded === `${col.court}:${c.id}`;
                    const partial = matches.length !== c.matches.length;
                    return (
                      <li key={c.id} className="py-2" draggable={mode === "manual"} onDragStart={() => setDragDk(c.id)} onDragEnd={() => setDragDk(null)}>
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 text-left"
                          onClick={() => setExpanded(exp ? null : `${col.court}:${c.id}`)}
                          aria-expanded={exp}
                        >
                          {mode === "manual" ? <span aria-hidden="true" className={cx("cursor-grab select-none", ui.muted)}>⠿</span> : null}
                          {exp ? <ChevronDownIcon className="h-4 w-4 shrink-0" /> : <ChevronRightIcon className="h-4 w-4 shrink-0" />}
                          <span className="min-w-0 flex-1">
                            <span className={cx("block truncate text-sm font-medium", ui.text)}>{c.sheet_name}</span>
                            <span className={cx("block truncate text-xs", partial ? "text-amber-700 dark:text-amber-400" : ui.muted)}>
                              {describePart(matches, c.matches.length, t)}
                            </span>
                          </span>
                          <span className={cx("font-mono text-sm tabular-nums", ui.text)}>{t("ui.split.n_matches", "{{count}} trận", { count: matches.length })}</span>
                        </button>
                        {exp ? (
                          <div className="mt-2 grid max-h-64 grid-cols-1 gap-1 overflow-auto pl-6 sm:grid-cols-2">
                            {matches.map((m) => (
                              <label key={m.match_no} className={cx("flex items-center justify-between gap-2 rounded px-2 py-1 text-xs", ui.text, "bg-slate-50 dark:bg-slate-900/40")}>
                                <span className="tabular-nums">
                                  {t("ui.split.match_n", "trận {{n}}", { n: m.match_no })}
                                  {m.round ? <span className={ui.muted}> · {m.round}</span> : null}
                                  {m.done ? <span className={ui.muted}> · {t("ui.split.done", "đã xong")}</span> : null}
                                </span>
                                <select
                                  className={cx(ui.input, "h-7 w-auto py-0 text-xs")}
                                  value={assign[keyOf(c.id, m.match_no)] || ""}
                                  disabled={m.done}
                                  onChange={(e) => setMatchCourt(c.id, m.match_no, e.target.value || null)}
                                  aria-label={t("ui.split.court_of", "Sân của trận {{n}}", { n: m.match_no })}
                                >
                                  {courts.map((ct) => <option key={ct} value={ct}>{ct}</option>)}
                                </select>
                              </label>
                            ))}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            ))}
          </div>

          {unassigned ? (
            <p className="mt-4 rounded-lg border-l-4 border-amber-500 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              {t("ui.split.unassigned", "{{count}} trận chưa có sân. Chọn một cách chia ở trên hoặc mở nội dung để gán từng trận.", { count: unassigned })}
            </p>
          ) : null}
          {splitContents.length ? (
            <p className={cx("mt-4 rounded-lg border-l-4 border-blue-600 bg-white px-4 py-3 text-sm dark:bg-slate-800", ui.text)}>
              {t("ui.split.cross", "{{count}} nội dung chia qua nhiều sân ({{names}}). Người thắng ở sân này tự chuyển sang trận sau ở sân kia khi hai máy đồng bộ.", {
                count: splitContents.length,
                names: splitContents.slice(0, 3).map((c) => c.sheet_name).join(", ") + (splitContents.length > 3 ? "…" : ""),
              })}
            </p>
          ) : null}
        </>
      )}
      <ConfirmModal {...modalProps} />
    </div>
  );
}
