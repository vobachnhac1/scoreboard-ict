/**
 * Nhóm sân (Figma "Quy trình chính – Đồng bộ nhiều sân": N2 Tạo nhóm sân, N3 Tham gia giải).
 *
 * - Chưa có nhóm: tạo nhóm (máy này là máy chủ nhóm) hoặc tham gia nhóm của máy khác.
 * - Máy chủ nhóm: mã 6 số + QR (đổi sau 10 phút), danh sách máy trong nhóm với sân, số trận, trạng thái.
 * - Máy thành viên: nhóm đang tham gia, máy chủ nhóm, các máy khác.
 * Thay cho "Kết nối tới máy khác" nhập IP / mã băm rồi gửi tay (vẫn giữ ở Đồng bộ & sao lưu làm đường dự phòng).
 */
import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRightOnRectangleIcon, PlusIcon, UserGroupIcon } from "@heroicons/react/24/outline";
import { Btn, Card, cx, PageHeader, ui } from "../../../components/ui";
import useConfirmModal from "../../../hooks/useConfirmModal";
import ConfirmModal from "../../../components/ConfirmModal";
import JoinGroupDialog from "./JoinGroupDialog";
import { useCourtResultsDialogs } from "./CourtResults";

const API = "http://localhost:6789/api/court/group";

const Countdown = ({ to, onEnd }) => {
  const [left, setLeft] = useState(() => Math.max(0, Date.parse(to) - Date.now()));
  useEffect(() => {
    const id = setInterval(() => {
      const l = Math.max(0, Date.parse(to) - Date.now());
      setLeft(l);
      if (l === 0) onEnd?.();
    }, 1000);
    return () => clearInterval(id);
  }, [to]);
  const s = Math.floor(left / 1000);
  return <span className="tabular-nums">{String(Math.floor(s / 60)).padStart(2, "0")}:{String(s % 60).padStart(2, "0")}</span>;
};

const Dot = ({ tone, children }) => (
  <span className={cx("inline-flex items-center gap-1.5 text-sm font-medium", tone === "blue" ? "text-blue-700 dark:text-blue-300" : tone === "green" ? "text-emerald-700 dark:text-emerald-400" : tone === "amber" ? "text-amber-700 dark:text-amber-400" : "text-red-700 dark:text-red-400")}>
    <span className="h-2 w-2 rounded-full bg-current" />
    {children}
  </span>
);

export default function CourtGroup() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { modalProps, showError, showSuccess, showDanger } = useConfirmModal();
  // Giai đoạn 4: gói USB (N11 · N12), đưa kết quả lên web (N10 · N13)
  const results = useCourtResultsDialogs({ notify: (type, m) => (type === "error" ? showError(m) : showSuccess(m)) });
  const [st, setSt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await axios.get(API);
      setSt(r.data?.data || null);
    } catch (e) {
      showError(e?.response?.data?.message || e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [load]);

  const create = async () => {
    setBusy(true);
    try {
      await axios.post(`${API}/create`);
      await load();
    } catch (e) {
      showError(e?.response?.data?.message || e.message);
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    const ok = await showDanger(
      st?.group?.role === "host"
        ? t("ui.group.leave_host_msg", "Máy khác trong nhóm sẽ không đồng bộ với máy này nữa. Dữ liệu giải trên các máy vẫn giữ nguyên.")
        : t("ui.group.leave_member_msg", "Máy này thôi đồng bộ với nhóm. Dữ liệu giải trên máy vẫn giữ nguyên."),
      { title: t("ui.group.leave_title", "Rời nhóm sân?"), confirmText: t("ui.group.leave", "Rời nhóm") },
    );
    if (!ok) return;
    try {
      await axios.post(`${API}/leave`);
      showSuccess(t("ui.group.left", "Đã rời nhóm sân"));
      await load();
    } catch (e) {
      showError(e?.response?.data?.message || e.message);
    }
  };

  if (loading) return <div className={cx("p-6 text-sm", ui.muted)}>{t("ui.group.loading", "Đang tải nhóm sân…")}</div>;

  const breadcrumb = [
    { label: t("ui.sync.title", "Đồng bộ & sao lưu"), onClick: () => navigate("/management/data-sync") },
    { label: t("ui.group.title_short", "Nhóm sân") },
  ];
  const g = st?.group;
  const counts = st?.counts || {};
  const assigned = Object.values(counts).reduce((a, b) => a + b, 0);

  // ── Chưa có nhóm ──
  if (!g) {
    return (
      <div>
        <PageHeader breadcrumb={breadcrumb} title={t("ui.group.title_short", "Nhóm sân")} subtitle={t("ui.group.subtitle", "Ghép các máy thư ký trong cùng mạng LAN: mỗi máy chấm trận của sân mình, kết quả dùng chung.")} />
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="flex flex-col gap-3">
            <h2 className={cx("text-base font-semibold", ui.text)}>{t("ui.group.create_title", "Tạo nhóm sân")}</h2>
            <p className={cx("text-sm", ui.muted)}>
              {t("ui.group.create_desc", "Máy này là máy chủ nhóm ({{self}}). Máy khác nhập mã 6 số để nhận toàn bộ giải và chấm trận của sân mình.", { self: st?.self || "Sân A" })}
            </p>
            <div className={cx("rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-900/40", ui.text)}>
              {assigned ? (
                (st?.courts || []).map((c) => (
                  <div key={c} className="flex justify-between">
                    <span>{c}{c === st?.self ? ` · ${t("ui.split.this_machine", "Máy này")}` : ""}</span>
                    <span className="tabular-nums">{t("ui.split.n_matches", "{{count}} trận", { count: counts[c] || 0 })}</span>
                  </div>
                ))
              ) : (
                <span className="text-amber-700 dark:text-amber-400">
                  {t("ui.group.need_split", "Chưa chia sân. Chia sân trước để mỗi máy biết trận của mình.")}
                </span>
              )}
            </div>
            <div className="mt-auto flex flex-wrap gap-2">
              {!assigned ? <Btn onClick={() => navigate("/management/court-split")}>{t("ui.split.title_short", "Chia sân")}</Btn> : null}
              <Btn variant="primary" icon={PlusIcon} onClick={create} loading={busy} disabled={!st?.total}>
                {t("ui.group.create", "Tạo nhóm sân")}
              </Btn>
            </div>
          </Card>
          <Card className="flex flex-col gap-3">
            <h2 className={cx("text-base font-semibold", ui.text)}>{t("ui.group.join_title", "Tham gia giải")}</h2>
            <p className={cx("text-sm", ui.muted)}>
              {t("ui.group.join_desc", "Máy thứ hai (Sân B, Sân C…): tìm nhóm trong mạng, nhập mã 6 số trên máy chủ nhóm, chọn sân của máy này. Nhận đủ giải rồi vào thẳng danh sách trận của sân mình.")}
            </p>
            <div className="mt-auto">
              <Btn variant="primary" icon={UserGroupIcon} onClick={() => setJoinOpen(true)}>{t("ui.group.join", "Tham gia giải")}</Btn>
            </div>
          </Card>
        </div>
        {joinOpen ? (
          <JoinGroupDialog
            onClose={() => setJoinOpen(false)}
            onJoined={(res) => {
              setJoinOpen(false);
              showSuccess(t("ui.group.joined", "Đã tham gia nhóm {{name}} là {{label}} · nhận {{count}} trận", { name: res?.group?.name, label: res?.label, count: res?.matches || 0 }));
              navigate("/management/general-setting/competition-management");
            }}
          />
        ) : null}
        <ConfirmModal {...modalProps} />
      </div>
    );
  }

  // ── Có nhóm ──
  const memberRows = st.members || [];
  const waitingCourts = (st.courts || []).filter((c) => !memberRows.some((m) => m.label === c));
  const online = memberRows.filter((m) => m.online).length;

  return (
    <div>
      <PageHeader
        breadcrumb={breadcrumb}
        title={t("ui.group.title", "Nhóm sân · {{name}}", { name: g.name })}
        subtitle={g.role === "host"
          ? t("ui.group.host_sub", "Máy này là máy chủ nhóm · {{online}} / {{total}} máy trực tuyến", { online, total: Math.max(st.courts.length, memberRows.length) })
          : t("ui.group.member_sub", "Máy này là {{self}} · máy chủ nhóm {{host}}", { self: st.self, host: g.host?.label })}
        actions={
          <>
            <Btn onClick={() => results.open("export")} title={t("ui.usb.export_tip", "Gửi tay / USB khi các máy không nối được với nhau")}>{t("ui.usb.export_short", "Xuất gói USB")}</Btn>
            <Btn onClick={() => results.open("import")}>{t("ui.usb.import_short", "Nạp gói USB")}</Btn>
            <Btn onClick={() => results.open("web")}>{t("ui.web.title", "Đưa kết quả lên web")}</Btn>
            <Btn variant="danger-outline" icon={ArrowRightOnRectangleIcon} onClick={leave}>{t("ui.group.leave", "Rời nhóm")}</Btn>
          </>
        }
      />
      <div className={cx("grid gap-4", g.role === "host" ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]" : "")}>
        {g.role === "host" ? (
          <Card className="flex flex-col gap-3">
            <div className={cx("text-sm", ui.muted)}>{t("ui.group.code", "Mã tham gia")}</div>
            <div className={cx("font-mono text-6xl font-semibold tracking-wider tabular-nums", ui.text)} data-testid="group-code">
              {st.code?.slice(0, 3)} {st.code?.slice(3)}
            </div>
            <p className={cx("text-sm", ui.muted)}>
              {t("ui.group.code_hint", "Trên máy sân khác: Đồng bộ & sao lưu › Nhóm sân › Tham gia giải, nhập mã này. Hai máy phải cùng mạng LAN.")}
            </p>
            {st.qr ? <img src={st.qr} alt={t("ui.group.qr", "Mã QR tham gia nhóm")} className="h-36 w-36 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-600" /> : null}
            <div className={cx("text-xs", ui.muted)}>
              {t("ui.group.code_rotate", "Mã đổi sau 10 phút · còn")} {st.code_expires_at ? <Countdown to={st.code_expires_at} onEnd={load} /> : null}
            </div>
          </Card>
        ) : null}
        <Card className="flex flex-col gap-2">
          <h2 className={cx("text-base font-semibold", ui.text)}>{t("ui.group.machines", "Máy trong nhóm")}</h2>
          {g.role === "member" && !st.host_reachable ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              {t("ui.group.host_lost", "Mất kết nối với máy chủ nhóm {{host}} ({{ip}}). Máy này vẫn chấm bình thường; kiểm tra dây mạng / Wi-Fi.", { host: g.host?.label, ip: g.host?.ip })}
            </p>
          ) : null}
          <ul className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-700 dark:border-slate-700">
            {memberRows.map((m) => (
              <li key={m.label} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <div className={cx("font-medium", ui.text)}>
                    {m.label === g.host?.label ? t("ui.group.host_machine", "Máy chủ nhóm {{label}}", { label: m.label }) : t("ui.group.machine", "Máy {{label}}", { label: m.label })}
                  </div>
                  <div className={cx("font-mono text-xs", ui.muted)}>{m.ip}</div>
                </div>
                <div className="flex items-center gap-4">
                  <span className={cx("text-sm tabular-nums", ui.muted)}>{m.label} · {t("ui.split.n_matches", "{{count}} trận", { count: counts[m.label] || 0 })}</span>
                  {m.is_self ? <Dot tone="blue">{t("ui.split.this_machine", "Máy này")}</Dot> : m.online ? <Dot tone="green">{t("ui.group.online", "Trực tuyến")}</Dot> : <Dot tone="red">{t("ui.group.offline", "Mất kết nối")}</Dot>}
                </div>
              </li>
            ))}
            {g.role === "host" ? waitingCourts.map((c) => (
              <li key={c} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <div className={cx("font-medium", ui.text)}>{t("ui.group.waiting", "Đang chờ máy {{court}}", { court: c })}</div>
                  <div className={cx("text-xs", ui.muted)}>{t("ui.group.waiting_hint", "Nhập mã {{code}} trên máy đó", { code: `${st.code?.slice(0, 3)} ${st.code?.slice(3)}` })}</div>
                </div>
                <div className="flex items-center gap-4">
                  <span className={cx("text-sm tabular-nums", ui.muted)}>{c} · {t("ui.group.n_no_machine", "{{count}} trận chưa có máy", { count: counts[c] || 0 })}</span>
                  <Dot tone="amber">{t("ui.group.not_joined", "Chưa tham gia")}</Dot>
                </div>
              </li>
            )) : null}
          </ul>
          <p className={cx("text-xs", ui.muted)}>
            {t("ui.group.note", "Mọi máy trong nhóm giữ đủ {{total}} trận. Mỗi máy chỉ chấm trận của sân mình và xem được trận sân khác.", { total: st.total })}
          </p>
        </Card>
      </div>
      {results.node}
      <ConfirmModal {...modalProps} />
    </div>
  );
}
