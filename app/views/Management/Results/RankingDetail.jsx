import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { CheckCircleIcon, ExclamationTriangleIcon, LockClosedIcon, LockOpenIcon } from "@heroicons/react/24/outline";
import { Btn, Card, Checkbox, EmptyState, Kbd, PageHeader, StatusChip, WithReason, cx, ui } from "../../../components/ui";
import ResultStatus from "./ResultStatus";
import {
  MEDAL,
  RESULTS_PATH,
  api,
  disciplineLabel,
  errMsg,
  fmtLockTime,
  fmtScore,
  formulaNote,
  pad2,
  printPath,
  progressLabel,
  ruleLabel,
  ruleShort,
} from "./resultsUtils";
import ResultBracket, { CARD_W, COL_GAP, HEAD_H, layoutBracket } from "./ResultBracket";
import { courtPendingNote } from "./CourtGapBanner";
import { DecisionDialog, LockDialog, UnlockDialog } from "./LockDialogs";

/** Quy tắc phụ có thể bật / tắt theo môn (khớp server/shared/ranking.js RULES) */
const RULE_OPTIONS = { quyen: ["sumAll", "droppedHigh"], vonhac: ["sumAll", "chief"] };

const MedalDot = ({ medal, size = "h-2.5 w-2.5" }) => <span aria-hidden="true" className={cx("shrink-0 rounded-full", size, MEDAL[medal].dot)} />;

/** Figma R2 · Xếp hạng Quyền / Võ nhạc  ·  R3 · Xếp hạng Đối kháng  ·  R4 · Chốt kết quả */
export default function RankingDetail({ t, dkId }) {
  const navigate = useNavigate();
  const { search } = useLocation();
  const content = new URLSearchParams(search).get("content");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState(null); // 'lock' | 'unlock' | { tie }

  const load = async () => {
    try {
      setError(null);
      setData(await api.ranking(dkId, content));
    } catch (e) {
      setError(errMsg(e));
    }
  };
  useEffect(() => {
    load();
  }, [dkId, content]);

  const saveRules = async (patch) => {
    if (!data) return;
    setSaving(true);
    // Cập nhật ngay ô quy tắc / số HCĐ đang bấm (không chờ tải lại); lỗi thì trả về như cũ
    const prev = data;
    setData((d) => ({
      ...d,
      ...(Array.isArray(patch[d.discipline]) ? { rules: patch[d.discipline] } : {}),
      ...(patch.bronze != null ? { bronze: patch.bronze } : {}),
    }));
    try {
      await api.saveRules(patch);
      await load();
    } catch (e) {
      setData(prev);
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  // Đối kháng 1 HCĐ: Tổng trọng tài chọn VĐV nhận HCĐ giữa hai người thua bán kết
  const decideBronze = async (name) => {
    if (!data) return;
    setSaving(true);
    try {
      setError(null);
      setData(await api.decide(data.dk_id, { bronze: name }));
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  // Ctrl/Cmd + P → In / xuất nội dung này
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P") && data) {
        e.preventDefault();
        navigate(printPath({ dk: data.dk_id, content: data.content }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [data, navigate]);

  if (error && !data)
    return (
      <div>
        <PageHeader breadcrumb={[{ label: t("ui.results.crumb", "Kết quả & In"), to: RESULTS_PATH }]} title={t("ui.results.ranking", "Xếp hạng")} />
        <ResultStatus
          tone="danger"
          title={t("ui.results.load_failed", "Không tải được kết quả")}
          hint={error}
          actions={[
            { key: "retry", label: t("ui.common.retry", "Thử lại"), onClick: load },
            { key: "back", label: t("ui.results.back_list", "Về danh sách"), variant: "ghost", onClick: () => navigate(RESULTS_PATH) },
          ]}
        />
      </div>
    );
  if (!data) return <p className={cx("text-sm", ui.muted)}>{t("ui.common.loading", "Đang tải…")}</p>;

  const kind = data.discipline;
  const isDk = kind === "dk";
  const locked = data.locked;
  const unresolved = isDk ? !!data.bronze?.needed : data.ties.some((x) => !x.resolved);
  const canLock = data.status === "complete" && !locked && !unresolved;
  const crumbStatus = locked
    ? t("ui.results.crumb_locked", "đã chốt")
    : data.status === "complete"
    ? t("ui.results.crumb_complete", "đủ kết quả")
    : data.status === "running"
    ? t("ui.results.crumb_running", "đang thi")
    : t("ui.results.crumb_pending", "chưa thi");
  const lockHint =
    data.status !== "complete"
      ? isDk
        ? t("ui.results.lock_need_dk", { n: data.missing?.length || 0, defaultValue: "Còn {{n}} trận chưa có kết quả" })
        : t("ui.results.lock_need", "Còn lượt chưa có điểm")
      : unresolved
      ? isDk
        ? t("ui.results.lock_need_bronze", "Cần Tổng trọng tài chọn VĐV nhận HCĐ")
        : t("ui.results.lock_need_tie", "Còn VĐV bằng điểm cần Tổng trọng tài quyết")
      : undefined;

  // Việc cần làm để chốt được (hiện thành dòng trạng thái nổi bật thay vì chỉ tooltip)
  const openList = () => navigate(isDk ? `/management/competition-data/${data.dk_id}` : `/management/competition-data-other/${data.dk_id}`);
  const lockTodo =
    data.status !== "complete"
      ? {
          hint: isDk
            ? t("ui.results.todo_dk", "Nhập / lưu kết quả các trận còn thiếu, nhánh và huy chương tự cập nhật")
            : t("ui.results.todo_turns", "Chấm điểm hoặc nhập điểm các lượt còn thiếu, bảng xếp hạng tự cập nhật"),
          action: { key: "list", label: isDk ? t("ui.results.open_matches", "Mở danh sách trận") : t("ui.results.open_turns", "Mở danh sách lượt thi"), onClick: openList },
        }
      : unresolved
      ? {
          hint: isDk
            ? t("ui.results.todo_bronze", "Chọn VĐV nhận HCĐ ở khung Huy chương bên cạnh")
            : t("ui.results.todo_tie", "Bấm “Tổng trọng tài quyết…” ở dòng bằng điểm phía dưới"),
        }
      : null;

  const afterChange = (d) => {
    setDialog(null);
    setData(d);
  };

  return (
    <div>
      <PageHeader
        breadcrumb={[
          { label: t("ui.results.crumb", "Kết quả & In"), to: RESULTS_PATH },
          { label: `${disciplineLabel(t, kind)} · ${progressLabel(t, { ...data, done: data.finished })} · ${crumbStatus}` },
        ]}
        title={data.name}
        actions={
          <>
            {/* Chuẩn ERP: một nút chính theo trạng thái – chưa chốt: "Chốt kết quả"; đã chốt: "In / xuất" */}
            {locked && (
              <Btn variant="danger-outline" icon={LockOpenIcon} onClick={() => setDialog("unlock")} data-testid="ranking-unlock">
                {t("ui.results.unlock", "Mở chốt")}
              </Btn>
            )}
            <Btn variant={locked ? "primary" : "secondary"} onClick={() => navigate(printPath({ dk: data.dk_id, content: data.content }))} data-testid="ranking-print">
              {locked ? t("ui.results.print", "In / xuất") : t("ui.results.print_draft", "In bản nháp")}{" "}
              <Kbd className={locked ? "!border-white/60 !text-white" : ""}>Ctrl P</Kbd>
            </Btn>
            {!locked && (
              <WithReason reason={lockHint}>
                <Btn variant="primary" icon={LockClosedIcon} disabled={!canLock} title={lockHint} onClick={() => setDialog("lock")} data-testid="ranking-lock">
                  {t("ui.results.lock", "Chốt kết quả")}
                </Btn>
              </WithReason>
            )}
          </>
        }
      />
      {/* Chuẩn ERP: mỗi vấn đề một dòng trạng thái "việc gì · cần làm gì" + nút xử lý */}
      <div className="mb-4 flex flex-col gap-2 empty:hidden">
        {error && (
          <ResultStatus
            tone="danger"
            title={t("ui.results.action_failed", "Thao tác chưa thực hiện được")}
            hint={error}
            actions={[{ key: "retry", label: t("ui.results.reload", "Tải lại"), onClick: load }]}
          />
        )}
        {locked && data.changed && (
          <ResultStatus
            tone="danger"
            title={t("ui.results.changed_title", "Điểm đã thay đổi sau khi chốt")}
            hint={t("ui.results.changed_banner2", "Có thay đổi qua đồng bộ hoặc nhập gói. Tổng sắp vẫn dùng bản đã chốt – mở chốt, kiểm tra rồi chốt lại")}
            actions={[{ key: "unlock", label: t("ui.results.unlock_check", "Mở chốt để kiểm tra"), variant: "danger-outline", onClick: () => setDialog("unlock") }]}
          />
        )}
        {isDk && data.courtPending?.length > 0 && (
          <ResultStatus
            tone="warning"
            testid="ranking-court-pending"
            title={courtPendingNote(t, data.courtPending)}
            hint={t("ui.results.court_pending_hint", "Chờ sân đó gửi kết quả về (Nhóm sân) trước khi chốt và in bản chính thức")}
            actions={[{ key: "court", label: t("ui.results.gap_open", "Xem Nhóm sân"), onClick: () => navigate("/management/court-group") }]}
          />
        )}
        {!locked && lockTodo && (
          <ResultStatus
            tone={data.status === "pending" ? "info" : "warning"}
            testid="ranking-lock-blocker"
            title={t("ui.results.cannot_lock", { why: lockHint, defaultValue: "Chưa chốt được: {{why}}" })}
            hint={lockTodo.hint}
            actions={lockTodo.action ? [lockTodo.action] : null}
          />
        )}
      </div>
      {/* Chuẩn ERP: < 1536px bảng / nhánh dùng hết chiều ngang, khung bên chuyển xuống dưới (2 cột) để không phải cuộn ngang */}
      <div className="flex flex-col gap-6 2xl:flex-row 2xl:items-start">
        <div className="min-w-0 flex-1">
          {isDk ? <DkMain t={t} data={data} navigate={navigate} /> : <PerformanceMain t={t} data={data} onDecide={(tie) => setDialog({ tie })} onRecord={(r) => navigate(printPath({ template: "record", dk: data.dk_id, content: data.content, match: r.id }))} />}
        </div>

        <aside className="grid w-full shrink-0 grid-cols-1 items-start gap-4 lg:grid-cols-2 2xl:flex 2xl:w-[360px] 2xl:flex-col min-[1800px]:w-[400px]">
          {isDk ? <DkSide t={t} data={data} saving={saving} saveRules={saveRules} onBronze={decideBronze} /> : <PerformanceSide t={t} data={data} saving={saving} saveRules={saveRules} />}
          <StatusCard t={t} data={data} navigate={navigate} />
        </aside>
      </div>

      <LockDialog t={t} open={dialog === "lock"} data={data} onClose={() => setDialog(null)} onDone={afterChange} />
      <UnlockDialog t={t} open={dialog === "unlock"} data={data} onClose={() => setDialog(null)} onDone={afterChange} />
      <DecisionDialog t={t} open={!!dialog?.tie} data={data} tie={dialog?.tie} onClose={() => setDialog(null)} onDone={afterChange} />
    </div>
  );
}

/* ------------------------------ R2 ------------------------------ */

function PerformanceMain({ t, data, onDecide, onRecord }) {
  const kind = data.discipline;
  const n = data.nJudges;
  const enabled = data.rules || [];
  const judgeCols = Array.from({ length: n }, (_, i) => i);
  const tieText = (tie) => {
    const turns = tie.turns.map(pad2).join(` ${t("ui.results.and", "và")} `);
    const head = t("ui.results.tie_head", { turns, total: fmtScore(tie.total), defaultValue: "Lượt {{turns}} cùng {{total}} điểm." });
    if (!tie.resolved) return `${head} ${t("ui.results.tie_unresolved", "Các quy tắc phụ vẫn bằng nhau, cần Tổng trọng tài quyết. Hai VĐV đang chung hạng.")}`;
    if (tie.rule === "referee") return `${head} ${t("ui.results.tie_referee", { order: tie.names.join(" > "), defaultValue: "Tổng trọng tài đã quyết: {{order}}" })}`;
    const order = tie.names.map((nm, i) => `${nm} ${fmtScore(tie.values?.[i])}`).join(" > ");
    return `${head} ${t("ui.results.tie_resolved", {
      idx: enabled.indexOf(tie.rule) + 2,
      rule: ruleShort(t, kind, tie.rule, n),
      order,
      defaultValue: "Đã xếp theo quy tắc phụ {{idx}} ({{rule}}): {{order}}",
    })}`;
  };
  return (
    <>
      {data.ties.map((tie) => (
        <div
          key={tie.turns.join("-")}
          role="status"
          className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-status-warning/40 bg-status-warning/10 px-4 py-3 text-sm text-ws-text"
          data-testid="ranking-tie"
        >
          <ExclamationTriangleIcon className="h-5 w-5 shrink-0 text-status-warning" aria-hidden="true" />
          <span className="min-w-[220px] flex-1 break-words">{tieText(tie)}</span>
          {!data.locked && (!tie.resolved || tie.rule === "referee") && (
            <Btn size="sm" onClick={() => onDecide(tie)} data-testid="ranking-decide">
              {tie.resolved ? t("ui.results.decide_change", "Đổi quyết định") : t("ui.results.decide", "Tổng trọng tài quyết…")}
            </Btn>
          )}
        </div>
      ))}
      {!data.rows.length ? (
        <Card padded={false}>
          <EmptyState title={t("ui.results.no_turns", "Nội dung chưa có lượt thi")} description={t("ui.results.no_turns_desc", "Nhập danh sách hoặc bốc thăm thứ tự thi trước.")} />
        </Card>
      ) : (
        <div className={ui.tableWrap}>
          <table className={cx(ui.table, "min-w-[820px]")} data-testid="ranking-table">
            <thead>
              <tr>
                <th scope="col" className={cx(ui.th, "w-14")}>{t("ui.results.col_rank", "Hạng")}</th>
                <th scope="col" className={cx(ui.th, "w-14")}>{t("ui.results.col_turn", "Lượt")}</th>
                <th scope="col" className={cx(ui.th, "min-w-[160px] whitespace-nowrap")}>
                  {kind === "vonhac" ? t("ui.results.col_team", "Đội / bài") : t("ui.results.col_athlete", "Vận động viên")}
                </th>
                <th scope="col" className={cx(ui.th, "w-[160px]")}>{t("ui.results.col_unit", "Đơn vị")}</th>
                {judgeCols.map((i) => (
                  <th key={i} scope="col" className={cx(ui.th, "w-12 text-right")}>
                    {kind === "vonhac" && i === 6 ? t("ui.results.col_chief", "TTT") : `GĐ${i + 1}`}
                  </th>
                ))}
                <th scope="col" className={cx(ui.th, "w-20 text-right")}>{t("ui.results.col_total", "Tổng")}</th>
                <th scope="col" className={cx(ui.th, "w-[110px] whitespace-nowrap")}>{t("ui.results.col_medal", "Huy chương")}</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => {
                const m = r.medal && MEDAL[r.medal];
                return (
                  <tr
                    key={r.id}
                    className={cx(ui.tr, r.tie && "border-l-4 border-l-status-warning bg-ws-bg", !r.finished && "opacity-60", r.finished && "cursor-pointer")}
                    data-testid="ranking-row"
                    title={r.finished ? t("ui.results.open_record", "Bấm để in biên bản lượt thi") : undefined}
                    tabIndex={r.finished ? 0 : undefined}
                    onClick={r.finished ? () => onRecord(r) : undefined}
                    onKeyDown={r.finished ? (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onRecord(r)) : undefined}
                  >
                    <td className={cx(ui.td, "font-semibold tabular-nums")}>
                      {r.rank ?? "—"}
                      {r.needsDecision && <span className="sr-only"> {t("ui.results.shared_rank", "đồng hạng")}</span>}
                    </td>
                    <td className={cx(ui.td, "tabular-nums", ui.muted)}>{pad2(r.turn)}</td>
                    <td className={cx(ui.td, "min-w-[160px] max-w-[320px] break-words font-medium")}>
                      {r.name || "—"}
                      {r.running && (
                        <span className="ml-2 align-middle">
                          <StatusChip tone="info">{t("ui.results.st_running", "Đang thi")}</StatusChip>
                        </span>
                      )}
                    </td>
                    <td className={cx(ui.td, "max-w-[200px] truncate whitespace-nowrap 2xl:max-w-[280px]", ui.muted)} title={r.unit || undefined}>{r.unit || "—"}</td>
                    {judgeCols.map((i) => (
                      <td key={i} className={cx(ui.td, "text-right tabular-nums")}>
                        {r.finished ? fmtScore(r.judges[i]) : "—"}
                      </td>
                    ))}
                    <td className={cx(ui.td, "text-right text-lg font-medium tabular-nums")}>{fmtScore(r.total)}</td>
                    <td className={ui.td}>
                      {m ? (
                        <span className="inline-flex items-center gap-2">
                          <MedalDot medal={r.medal} />
                          {t(m.key, m.label)}
                        </span>
                      ) : (
                        <span className={ui.muted}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className={cx("mt-3 text-xs", ui.muted)} data-testid="ranking-caption">
        {t("ui.results.caption", { a: data.finished, b: data.total, defaultValue: "Đã có điểm {{a}}/{{b}} lượt" })} · {formulaNote(t, kind, n)}
      </p>
    </>
  );
}

function PerformanceSide({ t, data, saving, saveRules }) {
  const kind = data.discipline;
  const n = data.nJudges;
  const toggleable = RULE_OPTIONS[kind] || [];
  const enabled = data.rules || [];
  const ro = data.locked || saving;
  const ruleRows = [
    {
      key: "base",
      text:
        kind === "vonhac"
          ? t("ui.results.rule_base_von", "Tổng điểm có trọng số (cao → thấp)")
          : n === 3
          ? t("ui.results.rule_base_q3", "Tổng 3 điểm (cao → thấp)")
          : t("ui.results.rule_base_q5", "Tổng 3 điểm giữa (cao → thấp)"),
      fixed: true,
    },
    // Quyền 3 giám định: "tổng cả 3 điểm" trùng quy tắc chính, "điểm bị loại" không có → chỉ còn quyết định của Tổng trọng tài
    ...toggleable.filter(() => !(kind === "quyen" && n === 3)).map((r) => ({ key: r, text: ruleLabel(t, kind, r, n) })),
    { key: "chiefRef", text: t("ui.results.rule_final", "Vẫn bằng: Tổng trọng tài quyết"), fixed: true },
  ];
  return (
    <>
      <Card>
        <h2 className="text-base font-semibold text-ws-text">{t("ui.results.rules_title", "Quy tắc phân hạng")}</h2>
        <p className={cx("mb-3 text-xs", ui.muted)}>
          {t("ui.results.rules_sub", { disc: disciplineLabel(t, kind), defaultValue: "Áp dụng cho mọi nội dung {{disc}} của giải · BTC cấu hình trước giải" })}
        </p>
        <ol className="flex flex-col gap-2" data-testid="ranking-rules">
          {ruleRows.map((r, i) => (
            <li key={r.key} className="flex items-center gap-3 text-sm">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ws-subtle text-xs font-semibold tabular-nums text-ws-text">{i + 1}</span>
              {r.fixed ? (
                <span className="text-ws-text">{r.text}</span>
              ) : (
                <Checkbox
                  id={`rule-${r.key}`}
                  checked={enabled.includes(r.key)}
                  disabled={ro}
                  onChange={(on) => saveRules({ [kind]: toggleable.filter((k) => (k === r.key ? on : enabled.includes(k))) })}
                  label={r.text}
                />
              )}
            </li>
          ))}
        </ol>
        {data.locked && <p className={cx("mt-3 text-xs", ui.muted)}>{t("ui.results.rules_locked", "Nội dung đã chốt: mở khoá để đổi quy tắc áp dụng.")}</p>}
      </Card>

      <Card>
        <h2 className="mb-3 text-base font-semibold text-ws-text">{t("ui.results.medals_title", "Huy chương nội dung này")}</h2>
        <dl className="grid grid-cols-3 gap-3 text-center" data-testid="ranking-medals">
          {["gold", "silver", "bronze"].map((k) => (
            <div key={k} className="rounded-lg bg-ws-bg px-3 py-2">
              <dt className="flex items-center justify-center gap-2 text-xs text-ws-muted">
                <MedalDot medal={k} />
                {t(MEDAL[k].key, MEDAL[k].label)}
              </dt>
              <dd className="font-score text-2xl font-semibold tabular-nums text-ws-text">{data.medals[k]}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-3 flex items-center justify-between gap-3 text-sm">
          <label htmlFor="ranking-bronze" className={cx("whitespace-nowrap", ui.muted)}>
            {t("ui.results.bronze_count", "Số HCĐ mỗi nội dung")}
          </label>
          <select id="ranking-bronze" className={cx(ui.input, "!w-24")} value={data.bronze} disabled={ro} onChange={(e) => saveRules({ bronze: Number(e.target.value) })}>
            <option value={1}>1</option>
            <option value={2}>2</option>
          </select>
        </div>
      </Card>
    </>
  );
}

/* ------------------------------ R3 ------------------------------ */

function DkMain({ t, data, navigate }) {
  if (!data.matches.length)
    return (
      <Card padded={false}>
        <EmptyState title={t("ui.results.no_matches", "Nội dung chưa có trận")} description={t("ui.results.no_matches_desc", "Bốc thăm hoặc nhập danh sách trận trước.")} />
      </Card>
    );
  // Trận đã có kết quả → biên bản trận (R8); trận chưa thi → danh sách trận để thi / nhập kết quả
  const open = (m) => (m.done ? navigate(printPath({ template: "record", dk: data.dk_id, match: m.id })) : navigate(`/management/competition-data/${data.dk_id}`));
  return <FitBracket t={t} data={data} onOpen={open} />;
}

/**
 * Thu nhỏ nhánh cho vừa chiều ngang khung (tối thiểu 55%, nhỏ hơn thì cuộn ngang TRONG khung).
 * Chuẩn ERP: nhánh lớn (16–32 VĐV) cuộn trong khung riêng cao tối đa theo cửa sổ; hàng tên vòng
 * (Vòng 1/16 · Vòng 1/8 · Tứ kết · Bán kết · Chung kết) dính trên đầu khung khi cuộn dọc.
 */
function FitBracket({ t, data, onOpen }) {
  const ref = useRef(null);
  const [avail, setAvail] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setAvail(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { width, height, cols } = layoutBracket(data);
  const scale = avail ? Math.max(0.55, Math.min(1, avail / width)) : 1;
  return (
    <Card padded={false} className="overflow-hidden">
      <div className="max-h-[calc(100vh-220px)] min-h-[320px] overflow-auto px-6 pb-6" data-testid="result-bracket-panel">
        <div ref={ref} className="w-full">
          <div className="sticky top-0 z-10 -mx-6 mb-0 bg-ws-surface px-6 pb-2 pt-4" style={{ width: Math.max(avail, width * scale) + 48 }}>
            <div className="relative h-5" style={{ width: width * scale }}>
              {Array.from({ length: cols }, (_, r) => (
                <div key={r} className="absolute whitespace-nowrap text-[13px] font-semibold text-ws-muted" style={{ left: r * (CARD_W + COL_GAP) * scale }}>
                  {data.roundNames?.[r] || ""}
                </div>
              ))}
            </div>
          </div>
          <div style={{ width: width * scale, height: (height - HEAD_H) * scale }}>
            <div style={{ transform: `translateY(${-HEAD_H * scale}px) scale(${scale})`, transformOrigin: "top left", width }}>
              <ResultBracket t={t} data={data} onOpen={onOpen} heads={false} />
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}

function DkSide({ t, data, saving, saveRules, onBronze }) {
  const br = data.bronze || { count: 2, candidates: [] };
  const ro = data.locked || saving;
  const order = { gold: 0, silver: 1, bronze: 2 };
  const medals = data.medals.slice().sort((a, b) => order[a.medal] - order[b.medal]);
  const checks = [
    {
      key: "done",
      ok: data.done === data.total && data.total > 0,
      text: t("ui.results.check_done", { a: data.done, b: data.total, defaultValue: "{{a}}/{{b}} trận có kết quả đã lưu" }),
    },
    {
      key: "open",
      ok: !data.running.length,
      text: data.running.length
        ? t("ui.results.check_open", { list: data.running.join(", "), defaultValue: "Trận {{list}} đang mở" })
        : t("ui.results.check_none_open", "Không có trận nào đang mở"),
    },
  ];
  return (
    <>
      <Card>
        <h2 className="mb-3 text-base font-semibold text-ws-text">{t("ui.results.medals", "Huy chương")}</h2>
        <ul className="flex flex-col gap-3" data-testid="ranking-dk-medals">
          {medals.map((m) => (
            <li key={`${m.medal}-${m.name}`} className="flex items-center gap-3">
              <MedalDot medal={m.medal} size="h-4 w-4" />
              <div className="min-w-0">
                <div className="break-words text-[15px] font-medium text-ws-text">{m.name}</div>
                <div className="break-words text-[13px] text-ws-muted">{[t(MEDAL[m.medal].key, MEDAL[m.medal].label), m.unit].filter(Boolean).join(" · ")}</div>
              </div>
            </li>
          ))}
          {!medals.length && <li className="text-sm text-ws-muted">{t("ui.results.medals_wait", "Huy chương hiện khi có kết quả bán kết / chung kết")}</li>}
        </ul>
        {br.count === 1 && br.candidates.length === 2 && !br.thirdNo && (
          <div className="mt-4 rounded-[10px] border border-ws-border p-3" data-testid="ranking-bronze-decision">
            <p className="mb-2 text-sm font-medium text-ws-text">
              {br.decided
                ? t("ui.results.bronze_decided", "Tổng trọng tài đã chọn VĐV nhận HCĐ")
                : t("ui.results.bronze_pick", "Tổng trọng tài chọn VĐV nhận HCĐ (không có trận tranh hạng ba)")}
            </p>
            <div className="flex flex-col gap-2">
              {br.candidates.map((c) => (
                <Btn
                  key={c.name}
                  variant={br.decided === c.name ? "primary" : "secondary"}
                  disabled={ro}
                  aria-pressed={br.decided === c.name}
                  onClick={() => onBronze(br.decided === c.name ? "" : c.name)}
                  data-testid="ranking-bronze-pick"
                  className="!h-auto min-h-8 !whitespace-normal py-1.5 text-left"
                >
                  <span className="min-w-0 break-words">{c.name}</span>
                  <span className="ml-auto text-xs opacity-80">{t("ui.results.bronze_semi", { n: c.matchNo, defaultValue: "thua bán kết trận {{n}}" })}</span>
                </Btn>
              ))}
            </div>
          </div>
        )}
        <p className={cx("mt-3 text-xs", ui.muted)} data-testid="ranking-dk-bronze-note">
          {br.count === 2
            ? t("ui.results.dk_bronze_note", "Hai VĐV thua bán kết đồng hạng ba (mỗi trận bán kết một HCĐ).")
            : br.thirdNo
            ? t("ui.results.dk_bronze_note_third", { n: br.thirdNo, defaultValue: "1 HCĐ: người thắng trận tranh hạng ba (trận {{n}})." })
            : t("ui.results.dk_bronze_note_one", "1 HCĐ: không có trận tranh hạng ba, Tổng trọng tài chọn một trong hai VĐV thua bán kết.")}
        </p>
        <div className="mt-3 flex items-center justify-between gap-3 text-sm">
          <label htmlFor="ranking-dk-bronze" className={cx("whitespace-nowrap", ui.muted)}>
            {t("ui.results.dk_bronze_count", "Số HCĐ mỗi nội dung Đối kháng")}
          </label>
          <select id="ranking-dk-bronze" className={cx(ui.input, "!w-24")} value={br.count} disabled={ro} onChange={(e) => saveRules({ dkBronze: Number(e.target.value) })}>
            <option value={1}>1</option>
            <option value={2}>2</option>
          </select>
        </div>
      </Card>
      <Card>
        <h2 className="mb-3 text-base font-semibold text-ws-text">{t("ui.results.checks", "Kiểm tra trước khi chốt")}</h2>
        <ul className="flex flex-col gap-2 text-sm" data-testid="ranking-checks">
          {checks.map((c) => (
            <li key={c.key} className="flex items-center gap-2">
              <span aria-hidden="true" className={cx("h-2 w-2 shrink-0 rounded-full", c.ok ? "bg-status-success" : "bg-status-warning")} />
              <span className="text-ws-text">{c.text}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

/* ------------------------------ Trạng thái chốt ------------------------------ */

function StatusCard({ t, data, navigate }) {
  const isDk = data.discipline === "dk";
  const lastUnlock = data.unlocks?.[data.unlocks.length - 1];
  return (
    <Card data-testid="ranking-status">
      {data.locked ? (
        <>
          <div className="flex items-center gap-2 text-sm text-ws-text">
            <LockClosedIcon className="h-4 w-4 text-status-success" aria-hidden="true" />
            <span className="font-medium">
              {t("ui.results.locked_at", { at: fmtLockTime(data.lock.at), by: data.lock.confirmer, defaultValue: "Đã chốt {{at}} · {{by}}" })}
            </span>
          </div>
          <p className={cx("mt-2 text-xs", ui.muted)}>
            {t("ui.results.locked_note", { code: data.lock.code, defaultValue: "Mã xác thực {{code}}. Kết quả đã dùng cho tổng sắp và bản in. Muốn sửa điểm phải Mở khoá và ghi lý do." })}
          </p>
        </>
      ) : (
        <>
          <StatusChip tone={data.status === "complete" ? "warning" : data.status === "running" ? "info" : "neutral"}>
            {data.status === "complete"
              ? t("ui.results.not_locked", "Đủ kết quả · chưa chốt")
              : data.status === "running"
              ? t("ui.results.st_running", "Đang thi")
              : t("ui.results.st_pending", "Chưa thi")}
          </StatusChip>
          <p className={cx("mt-2 text-xs", ui.muted)}>
            {data.status === "complete"
              ? t("ui.results.lock_note", "Sau khi chốt, kết quả dùng cho tổng sắp và bản in. Muốn sửa phải mở khoá và ghi lý do.")
              : isDk
              ? t("ui.results.wait_note_dk", "Nhánh cập nhật theo kết quả trận đã lưu. Trận viền đứt chưa có kết quả.")
              : t("ui.results.wait_note", "Bảng xếp hạng cập nhật theo điểm đã lưu. Lượt chưa thi xếp cuối, chưa có hạng.")}
          </p>
        </>
      )}
      {lastUnlock && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-ws-muted" data-testid="ranking-unlock-log">
          <CheckCircleIcon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t("ui.results.unlock_log", {
            n: data.unlocks.length,
            at: fmtLockTime(lastUnlock.at),
            reason: lastUnlock.reason,
            defaultValue: "Đã mở khoá {{n}} lần · gần nhất {{at}}: {{reason}}",
          })}
        </p>
      )}
      <Btn size="sm" className="mt-3" onClick={() => navigate(isDk ? `/management/competition-data/${data.dk_id}` : `/management/competition-data-other/${data.dk_id}`)}>
        {isDk ? t("ui.results.open_matches", "Mở danh sách trận") : t("ui.results.open_turns", "Mở danh sách lượt thi")}
      </Btn>
    </Card>
  );
}
