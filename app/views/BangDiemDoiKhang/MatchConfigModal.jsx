import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Btn, Kbd, Tabs, ui, cx } from "../../components/ui";
import MatchInfoSection from "./MatchConfigModal/MatchInfoSection";
import MatchControlSection, { roundSeconds } from "./MatchConfigModal/MatchControlSection";
import TimeConfigSection, { TIME_KEYS, secToMinSec, parseMinSec } from "./MatchConfigModal/TimeConfigSection";
import ButtonPermissionsSection from "./MatchConfigModal/ButtonPermissionsSection";
import { withBodyPortal } from "../../components/scoreboard";

/**
 * Modal Cấu hình trận đấu – 3 tab: Thông tin & thời gian · Điều khiển trận · Nút hiển thị.
 * "Lưu thay đổi" gọi saveButtonPermissions() như trước.
 * Figma B2: 4 mốc thời gian là bản nháp phút:giây, chỉ áp dụng vào trận khi bấm Lưu (hoặc Ctrl S); Huỷ thì bỏ.
 * Figma B3: hiệp hiện tại + thời gian còn lại cũng là bản nháp, áp dụng khi Lưu và ghi vào nhật ký (F4).
 * Figma B4: quyền dùng nút xem trước ngay trên bảng nhưng đóng hộp mà không Lưu (Huỷ / Esc / F3) thì trả lại như cũ.
 * Figma: phím 1, 2, 3 chuyển tab (khi không gõ trong ô nhập); Esc = Huỷ.
 */
const MatchConfigModal = ({
  showConfigModal,
  setShowConfigModal,
  matchInfo,
  roundInfo = null,
  setMatchInfo,
  buttonPermissions,
  setButtonPermissions,
  disableRedButtons,
  setDisableRedButtons,
  disableBlueButtons,
  setDisableBlueButtons,
  saveButtonPermissions,
  currentRound,
  setCurrentRound,
  timeLeft,
  setTimeLeft,
  totalRounds,
  roundDuration,
  keyboardMode,
  onLog,
}) => {
  const { t } = useTranslation();
  const [tab, setTab] = useState("info");
  const [draft, setDraft] = useState({});
  const draftInitRef = useRef({});
  // Figma B2 (màn cấu hình gọn): bước xác nhận khi Lưu đổi hiệp / đồng hồ của trận đang đấu
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!showConfigModal) return;
    const init = Object.fromEntries(TIME_KEYS.map((k) => [k, secToMinSec(matchInfo?.[k])]));
    draftInitRef.current = init;
    setDraft(init);
    setConfirming(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showConfigModal]);
  const draftInvalid = TIME_KEYS.some((k) => !Number.isFinite(parseMinSec(draft[k])));

  // Figma B3: bản nháp hiệp + thời gian còn lại (timeLeft tính theo 1/10 giây)
  const [ctrl, setCtrl] = useState({ round: 1, time: "" });
  const ctrlInitRef = useRef({ round: 1, time: "" });
  useEffect(() => {
    if (!showConfigModal) return;
    const init = { round: Number(currentRound) || 1, time: secToMinSec(Math.floor((Number(timeLeft) || 0) / 10)) };
    ctrlInitRef.current = init;
    setCtrl(init);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showConfigModal]);
  const ctrlSec = parseMinSec(ctrl.time);
  const ctrlChanged = ctrl.round !== ctrlInitRef.current.round || ctrl.time !== ctrlInitRef.current.time;
  const ctrlInvalid = !Number.isFinite(ctrlSec) || (ctrlChanged && ctrlSec > roundSeconds(matchInfo, ctrl.round, roundDuration));

  // Figma B4: chụp quyền nút khi mở; đóng mà không Lưu thì trả lại
  const permSnapRef = useRef(null);
  const savedRef = useRef(false);
  useEffect(() => {
    if (showConfigModal) {
      savedRef.current = false;
      permSnapRef.current = { buttonPermissions, disableRedButtons, disableBlueButtons };
      return;
    }
    const snap = permSnapRef.current;
    permSnapRef.current = null;
    if (!snap || savedRef.current) return;
    if (snap.buttonPermissions !== buttonPermissions) setButtonPermissions(snap.buttonPermissions);
    if (snap.disableRedButtons !== disableRedButtons) setDisableRedButtons(snap.disableRedButtons);
    if (snap.disableBlueButtons !== disableBlueButtons) setDisableBlueButtons(snap.disableBlueButtons);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showConfigModal]);

  // Có thay đổi gì chưa – "Lưu thay đổi" khoá kèm lý do khi chưa đổi hoặc còn ô sai
  const timesChanged = TIME_KEYS.some((k) => (draft[k] ?? "") !== (draftInitRef.current[k] ?? ""));
  const snap = permSnapRef.current;
  const permsChanged =
    !!snap &&
    (snap.disableRedButtons !== disableRedButtons ||
      snap.disableBlueButtons !== disableBlueButtons ||
      Object.keys({ ...(snap.buttonPermissions || {}), ...(buttonPermissions || {}) }).some(
        (k) => !!snap.buttonPermissions?.[k] !== !!buttonPermissions?.[k]
      ));
  const dirty = timesChanged || ctrlChanged || permsChanged;
  const blockReason = draftInvalid
    ? t("ui.doikhang.cfg_block_time", "Sửa ô thời gian báo đỏ ở tab 1 trước khi lưu")
    : ctrlInvalid
      ? t("ui.doikhang.cfg_block_ctrl", "Sửa thời gian còn lại ở tab 2 trước khi lưu")
      : !dirty
        ? t("ui.doikhang.cfg_block_nochange", "Chưa có thay đổi nào để lưu")
        : null;
  const ctrlSummary = [
    ctrl.round !== ctrlInitRef.current.round ? `${t("ui.doikhang.cfg_round", "Hiệp")} ${ctrlInitRef.current.round} → ${ctrl.round}` : null,
    ctrl.time !== ctrlInitRef.current.time ? `${t("ui.doikhang.cfg_time_left", "Thời gian còn lại")} ${ctrlInitRef.current.time} → ${ctrl.time}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const save = async () => {
    if (!dirty && !draftInvalid && !ctrlInvalid) return;
    if (draftInvalid) {
      setTab("info");
      return;
    }
    if (ctrlInvalid) {
      setTab("control");
      return;
    }
    // Đổi hiệp / đồng hồ của trận đang đấu là thao tác khó lấy lại → xác nhận 1 bước ngay trong hộp
    if (ctrlChanged && !confirming) {
      setConfirming(true);
      return;
    }
    const times = Object.fromEntries(TIME_KEYS.map((k) => [k, parseMinSec(draft[k])]));
    if (TIME_KEYS.some((k) => times[k] !== Number(matchInfo?.[k]))) setMatchInfo({ ...matchInfo, ...times });
    const saved = await saveButtonPermissions();
    if (!saved) return;
    // Figma B3: áp dụng hiệp / thời gian còn lại và ghi nhật ký để tra khi có khiếu nại
    const init = ctrlInitRef.current;
    const roundChanged = ctrl.round !== init.round;
    const timeChanged = ctrl.time !== init.time;
    if (roundChanged) setCurrentRound(ctrl.round);
    if (timeChanged) setTimeLeft(ctrlSec * 10);
    if ((roundChanged || timeChanged) && onLog) {
      const parts = [];
      if (roundChanged) parts.push(`${t("ui.doikhang.cfg_round", "Hiệp")} ${init.round} → ${ctrl.round}`);
      if (timeChanged) parts.push(`${t("ui.doikhang.cfg_time_left", "Thời gian còn lại")} ${init.time} → ${ctrl.time}`);
      onLog("config", null, 0, `${t("ui.doikhang.cfg_log_prefix", "Cấu hình trận")}: ${parts.join("; ")}`);
    }
    savedRef.current = true;
    setShowConfigModal(false);
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  const confirmingRef = useRef(confirming);
  confirmingRef.current = confirming;
  useEffect(() => {
    if (!showConfigModal) return undefined;
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopPropagation();
        saveRef.current();
        return;
      }
      // Esc = Huỷ (không để bảng điểm bắt Esc thành "Thoát trận")
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (confirmingRef.current) setConfirming(false);
        else setShowConfigModal(false);
        return;
      }
      // Figma: phím 1, 2, 3 chuyển tab – chỉ khi không gõ trong ô nhập
      const el = e.target;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      const tabKey = { 1: "info", 2: "control", 3: "buttons" }[e.key];
      if (tabKey && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        setTab(tabKey);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [showConfigModal]);

  if (!showConfigModal) return null;

  // Figma B3/B4: nhãn tab ngắn + phím 1 / 2 / 3 (phím ẩn với trình đọc màn hình)
  const tabLabel = (text, key, error = false) => (
    <span className="inline-flex items-center gap-2">
      {text}
      {/* Tab có ô sai: chấm đỏ + chữ cho trình đọc màn hình */}
      {error && (
        <span className="inline-flex items-center">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-red-500" />
          <span className="sr-only">{t("ui.doikhang.cfg_tab_has_error", "có lỗi")}</span>
        </span>
      )}
      <span aria-hidden="true">
        <Kbd>{key}</Kbd>
      </span>
    </span>
  );
  const tabs = [
    { key: "info", label: tabLabel(t("ui.doikhang.cfg_tab_info", "Thông tin & thời gian"), "1", draftInvalid) },
    { key: "control", label: tabLabel(t("ui.doikhang.match_controls", "Điều khiển trận"), "2", ctrlInvalid) },
    { key: "buttons", label: tabLabel(t("ui.doikhang.cfg_tab_buttons", "Quyền dùng nút"), "3") },
  ];
  const subtitle = [
    matchInfo?.match_no ? `${t("scoreboard.doikhang.match_no")} ${matchInfo.match_no}` : null,
    matchInfo?.ten_mon_thi,
    // Figma 11:2: có vòng đấu thì ghi hạng cân + vòng (đọc từ sheet), không thì giữ cột cũ
    ...(roundInfo ? [roundInfo.division, roundInfo.name] : [matchInfo?.match_type, matchInfo?.match_weight]),
    t("ui.doikhang.cfg_clock_paused", "đồng hồ đã tạm dừng"),
  ]
    .filter(Boolean)
    .join(" · ");
  const footerNote = {
    control: t("ui.doikhang.cfg_control_logged", "Đổi hiệp hoặc đồng hồ được ghi vào nhật ký (F4)"),
    buttons: t("ui.doikhang.cfg_buttons_note", "Thay đổi áp dụng cho trận này khi bấm Lưu"),
  }[tab];

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-4 sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dk-config-title"
        className={cx("flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl shadow-2xl", ui.card)}
      >
        <div className="flex shrink-0 items-start gap-3 px-6 pt-5">
          <div className="min-w-0 flex-1">
            <h2 id="dk-config-title" className={cx("text-lg font-bold", ui.text)}>
              {t("scoreboard.doikhang.match_config")}
            </h2>
            {/* Figma B3/B4: phụ đề = trận · nội dung · hạng cân · đồng hồ đã tạm dừng */}
            <p className={cx("mt-0.5 text-sm", ui.muted)}>{subtitle}</p>
          </div>
          {/* Figma B3/B4: nút "Đóng F3" (đóng không Lưu = Huỷ) */}
          <Btn size="sm" onClick={() => setShowConfigModal(false)}>
            {t("ui.doikhang.cfg_close", "Đóng")}
            <span aria-hidden="true">
              <Kbd>F3</Kbd>
            </span>
          </Btn>
        </div>

        <Tabs items={tabs} value={tab} onChange={setTab} className="mt-3 shrink-0 px-6" />

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {tab === "info" && (
            <div className="flex flex-col gap-6">
              <MatchInfoSection matchInfo={matchInfo} />
              <TimeConfigSection draft={draft} setDraft={setDraft} />
            </div>
          )}
          {tab === "control" && (
            <MatchControlSection
              draft={ctrl}
              setDraft={setCtrl}
              matchInfo={matchInfo}
              roundDuration={roundDuration}
              timeInvalid={ctrlInvalid}
            />
          )}
          {tab === "buttons" && (
            <ButtonPermissionsSection
              buttonPermissions={buttonPermissions}
              setButtonPermissions={setButtonPermissions}
              disableRedButtons={disableRedButtons}
              setDisableRedButtons={setDisableRedButtons}
              disableBlueButtons={disableBlueButtons}
              setDisableBlueButtons={setDisableBlueButtons}
              keyboardMode={keyboardMode}
              heDiem={matchInfo?.he_diem}
            />
          )}
        </div>

        {confirming ? (
          // Bước xác nhận: khung viền đủ 4 cạnh (không dùng thanh viền trái)
          <div
            role="alertdialog"
            aria-labelledby="dk-cfg-confirm-text"
            className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-amber-400 bg-amber-50 px-6 py-4 dark:bg-amber-950/60"
          >
            <p id="dk-cfg-confirm-text" className="min-w-0 flex-1 text-sm font-semibold text-amber-900 dark:text-amber-100">
              {t("ui.doikhang.cfg_confirm_ctrl", "Áp dụng ngay cho trận đang đấu")}: {ctrlSummary}.{" "}
              <span className="font-normal">{t("ui.doikhang.cfg_control_logged", "Đổi hiệp hoặc đồng hồ được ghi vào nhật ký (F4)")}</span>
            </p>
            <Btn onClick={() => setConfirming(false)}>
              {t("ui.doikhang.cfg_confirm_back", "Quay lại sửa")}
              <span aria-hidden="true" className="ml-1 rounded border border-current px-1 text-xs opacity-80">Esc</span>
            </Btn>
            <Btn variant="primary" onClick={save} autoFocus>
              {t("ui.doikhang.cfg_confirm_apply", "Áp dụng và lưu")}
              <span aria-hidden="true" className="ml-1 rounded border border-current px-1 text-xs opacity-80">Ctrl S</span>
            </Btn>
          </div>
        ) : (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-6 py-4 dark:border-slate-700">
          {/* Lý do khoá nút Lưu (chưa đổi gì / còn ô sai), không thì ghi chú của tab */}
          <p
            id="dk-cfg-save-reason"
            className={cx("min-w-0 flex-1 text-sm", blockReason && (draftInvalid || ctrlInvalid) ? "font-medium text-red-600 dark:text-red-400" : ui.muted)}
          >
            {blockReason || footerNote || t("ui.doikhang.cfg_has_changes", "Có thay đổi chưa lưu")}
          </p>
          <Btn onClick={() => setShowConfigModal(false)}>
            {t("scoreboard.doikhang.modal_cancel")}
            <span aria-hidden="true" className="ml-1 rounded border border-current px-1 text-xs opacity-80">Esc</span>
          </Btn>
          <Btn
            variant="primary"
            onClick={save}
            disabled={!!blockReason}
            title={blockReason || undefined}
            aria-describedby={blockReason ? "dk-cfg-save-reason" : undefined}
          >
            {t("scoreboard.doikhang.modal_save_changes")}
            <span aria-hidden="true" className="ml-1 rounded border border-current px-1 text-xs opacity-80">Ctrl S</span>
          </Btn>
        </div>
        )}
      </div>
    </div>
  );
};

// Render vào <body>: không co theo khung bảng điểm (yêu cầu không tràn layout)
export default withBodyPortal(MatchConfigModal);
