import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Btn, Card, InfoList, Kbd, PageHeader, ProgressBar, StatusChip, WsDialog, cx, ui } from "../../components/ui";
import { updateApi, useUpdateState } from "../../common/updateStore";

const MB = 1024 * 1024;
const fmtMB = (b) => (b ? `${Math.round(b / MB)} MB` : "");
const fmtSpeed = (bps) => (bps ? `${(bps / MB).toFixed(1).replace(".", ",")} MB/s` : "");
const fmtTime = (iso) => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString("vi-VN", { hour12: false, hour: "2-digit", minute: "2-digit" });
  } catch (e) {
    return "";
  }
};
const fmtDay = (iso) => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
  } catch (e) {
    return "";
  }
};
const isToday = (iso) => iso && new Date(iso).toDateString() === new Date().toDateString();

/** Ghi chú phát hành (chuỗi HTML/markdown hoặc mảng {version, note}) → danh sách dòng */
const notesToLines = (notes) => {
  if (!notes) return [];
  if (Array.isArray(notes)) return notes.map((n) => (typeof n === "string" ? n : n?.note || "")).filter(Boolean);
  return String(notes)
    .replace(/<\/(li|p|h\d)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .split("\n")
    .map((l) => l.replace(/^[\s*\-•·]+/, "").trim())
    .filter(Boolean);
};

const isNetworkError = (err) => /net::|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ERR_NETWORK|INTERNET|socket hang up/i.test(`${err?.code || ""} ${err?.message || ""}`);

export default function UpdateManager() {
  const { t } = useTranslation();
  const upd = useUpdateState();
  const [currentVersion, setCurrentVersion] = useState(upd.currentVersion || "—");
  const [installAsk, setInstallAsk] = useState(null); // Figma S4c: { title, desc, phones }
  const [asking, setAsking] = useState(false);
  const checkedOnce = useRef(false);
  const electronOk = !!window.electron?.checkForUpdates;

  useEffect(() => {
    if (window.electron?.getCurrentVersion) window.electron.getCurrentVersion().then((v) => v && setCurrentVersion(v)).catch(() => {});
  }, []);

  // Vào màn mà chưa kiểm tra lần nào (hoặc đã lâu) → kiểm tra ngay
  useEffect(() => {
    if (checkedOnce.current || !electronOk) return;
    checkedOnce.current = true;
    if (upd.status === "idle" || (upd.status === "latest" && !isToday(upd.checkedAt))) updateApi.check();
  }, [electronOk, upd.status, upd.checkedAt]);

  const s = electronOk ? upd.status : "unavailable";
  const v = upd.version;
  const skipped = v && upd.skippedVersion === v;
  const busy = s === "checking" || s === "downloading";

  // Figma S4c: đang có trận → hỏi trước khi khởi động lại để cài
  const askInstallNow = async () => {
    setAsking(true);
    try {
      const r = await fetch("http://localhost:6789/api/overview").then((x) => x.json());
      const ov = r?.data || {};
      if (ov.resume) {
        const m = ov.resume;
        const what = [m.discipline === "dk" ? t("ui.dashboard.match_no", "Trận {{no}}", { no: m.match_no }) : t("ui.dashboard.turn_no", "Lượt {{no}}", { no: m.match_no }), m.content]
          .filter(Boolean)
          .join(" · ");
        setInstallAsk({ court: ov.court, what, phones: ov.phones?.connected || 0 });
        return;
      }
    } catch (e) {
      /* không đọc được trạng thái trận → cài luôn như cũ */
    } finally {
      setAsking(false);
    }
    updateApi.installNow();
  };

  let chip;
  let tone;
  let title;
  let desc;
  let body = null;
  let actions = null;

  if (s === "unavailable") {
    tone = "neutral";
    chip = t("ui.update.chip_idle", "Chưa kiểm tra");
    title = t("ui.update.not_checked", "Chưa kiểm tra cập nhật");
    desc = t("ui.update.desktop_only", "Chức năng cập nhật chỉ có trong ứng dụng desktop.");
  } else if (s === "checking" || s === "idle") {
    tone = "neutral";
    chip = t("ui.update.chip_checking", "Đang kiểm tra");
    title = t("ui.update.checking_title", "Đang kiểm tra phiên bản mới");
    desc = t("ui.update.using", "Bạn đang dùng {{version}}", { version: currentVersion });
  } else if (s === "latest") {
    tone = "success";
    chip = t("ui.update.chip_latest", "Mới nhất");
    title = t("ui.update.latest_title", "Bạn đang dùng bản mới nhất");
    desc = `${currentVersion} · ${t("ui.update.checked_at", "kiểm tra lúc {{time}}", { time: fmtTime(upd.checkedAt) })}${isToday(upd.checkedAt) ? ` ${t("ui.update.today", "hôm nay")}` : ""}`;
  } else if (s === "downloading") {
    tone = "info";
    chip = `${t("ui.update.step_n", "Bước {{n}}/3", { n: 2 })} · ${t("ui.update.step_downloading", "Đang tải")}`;
    title = t("ui.update.downloading_version", "Đang tải bản {{version}}", { version: v || "" });
    desc = t("ui.update.download_keep_using", "Vẫn dùng phần mềm bình thường trong lúc tải");
    const remain = upd.bytesPerSecond > 0 && upd.total > upd.transferred ? Math.ceil((upd.total - upd.transferred) / upd.bytesPerSecond) : null;
    const eta =
      remain == null
        ? ""
        : remain >= 60
          ? t("ui.update.eta_min", "còn {{n}} phút", { n: Math.ceil(remain / 60) })
          : t("ui.update.eta_sec", "còn {{n}} giây", { n: remain });
    const parts = [`${upd.percent || 0}%`, upd.total ? `${Math.round((upd.transferred || 0) / MB)} / ${fmtMB(upd.total)}` : "", fmtSpeed(upd.bytesPerSecond), eta].filter(Boolean);
    body = (
      <div className="mt-4">
        <ProgressBar value={upd.percent || 0} label={t("ui.update.progress_aria", "Tiến độ tải")} />
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className={cx("font-mono text-xs", ui.muted)} aria-live="polite">
            {parts.join(" · ")}
          </p>
          <Btn size="sm" variant="ghost" onClick={() => updateApi.cancel()}>
            {t("ui.update.cancel_download", "Huỷ tải")}
          </Btn>
        </div>
      </div>
    );
  } else if (s === "downloaded") {
    tone = "success";
    chip = `${t("ui.update.step_n", "Bước {{n}}/3", { n: 3 })} · ${t("ui.update.step_ready", "Sẵn sàng cài")}`;
    title = t("ui.update.downloaded_title", "Đã tải xong bản {{version}}", { version: v || "" });
    desc = upd.installOnQuit
      ? t("ui.update.will_install_on_quit", "Máy sẽ tự cài khi tắt phần mềm. Dữ liệu giải và cấu hình được giữ nguyên.")
      : t("ui.update.downloaded_desc", "Cài ngay hoặc để máy tự cài khi tắt phần mềm");
    actions = (
      <>
        <Btn variant="primary" onClick={askInstallNow} loading={asking}>
          {t("update_manager.install_and_restart", "Cài đặt và khởi động lại")}
        </Btn>
        {!upd.installOnQuit && <Btn onClick={() => updateApi.installOnQuit()}>{t("ui.update.install_on_quit", "Cài khi tắt phần mềm")}</Btn>}
      </>
    );
  } else if (s === "error") {
    tone = "danger";
    chip = t("ui.update.chip_error", "Lỗi");
    const net = isNetworkError(upd.error);
    title = v ? t("ui.update.error_title", "Không cập nhật được") : t("ui.update.error_check_title", "Không kiểm tra được bản mới");
    desc = net
      ? t("ui.update.error_network", "Không kết nối được máy chủ cập nhật. Kiểm tra internet rồi thử lại. Phần mềm hiện tại vẫn dùng bình thường.")
      : t("ui.update.error_other", "Máy chủ cập nhật trả lỗi. Thử lại sau ít phút; phần mềm hiện tại vẫn dùng bình thường.");
    actions = (
      <>
        <Btn onClick={() => updateApi.check()}>{t("ui.update.retry", "Thử lại")}</Btn>
        <span className={cx("font-mono text-xs", ui.muted)} title={upd.error?.message || ""}>
          {[net ? "ERR_NETWORK" : upd.error?.code || "ERR_UPDATE", fmtTime(upd.checkedAt)].filter(Boolean).join(" · ")}
        </span>
      </>
    );
  } else {
    // available
    tone = skipped ? "neutral" : "info";
    chip = skipped ? t("ui.update.chip_skipped", "Đã bỏ qua") : `${t("ui.update.step_n", "Bước {{n}}/3", { n: 1 })} · ${t("ui.update.step_available", "Có bản mới")}`;
    title = t("ui.update.available_title", "Có bản {{version}}", { version: v || "" });
    desc = skipped
      ? t("ui.update.skipped_desc", "Bạn đã bỏ qua bản này nên phần mềm không nhắc nữa. Bản sau sẽ được báo bình thường.")
      : [upd.releaseDate && t("ui.update.released_on", "Phát hành {{date}}", { date: fmtDay(upd.releaseDate) }), fmtMB(upd.size)].filter(Boolean).join(" · ");
    actions = (
      <>
        <Btn variant="primary" onClick={() => updateApi.download()}>
          {t("ui.update.download", "Tải về")}
        </Btn>
        {!skipped && (
          <Btn variant="ghost" onClick={() => updateApi.skip(v)}>
            {t("ui.update.skip", "Bỏ qua bản này")}
          </Btn>
        )}
      </>
    );
  }

  const notes = notesToLines(upd.releaseNotes);
  const showNotes = v && ["available", "downloading", "downloaded"].includes(s);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        className="!mb-0"
        eyebrow={t("ui.nav.group_system", "Hệ thống")}
        title={t("ui.update.page_title", "Cập nhật phần mềm")}
        actions={
          <Btn onClick={() => updateApi.check()} disabled={busy || !electronOk}>
            {s === "checking" ? t("ui.update.chip_checking", "Đang kiểm tra") : t("update_manager.check_now", "Kiểm tra ngay")}
          </Btn>
        }
      />

      <div className="flex max-w-[916px] flex-col gap-4">
        {/* Figma S4b: một thẻ đổi theo trạng thái */}
        <Card className="!p-6" aria-labelledby="upd-status" data-testid="update-status" data-status={s}>
          <StatusChip tone={tone}>{chip}</StatusChip>
          <h2 id="upd-status" className={cx("mt-2 text-base font-semibold", ui.text)} aria-live="polite">
            {title}
          </h2>
          {desc && <p className={cx("mt-2 text-sm", s === "error" ? ui.text : ui.muted)}>{desc}</p>}
          {body}
          {actions && <div className="mt-4 flex flex-wrap items-center gap-3">{actions}</div>}
        </Card>

        {showNotes && (
          <Card className="!p-5">
            <h2 className={cx("text-base font-semibold", ui.text)}>{t("ui.update.whats_new2", "Có gì mới trong {{version}}", { version: v })}</h2>
            {notes.length > 0 ? (
              <ul className={cx("mt-2 flex flex-col gap-1 text-sm", ui.text)}>
                {notes.map((n, i) => (
                  <li key={i}>· {n}</li>
                ))}
              </ul>
            ) : (
              <p className={cx("mt-2 text-sm", ui.muted)}>{t("ui.update.no_notes", "Bản phát hành không kèm ghi chú.")}</p>
            )}
            {s === "available" && (
              <p className={cx("mt-3 text-sm", ui.muted)}>
                {t("ui.update.install_hint", "Nên cài đặt khi không có trận đang diễn ra. Dữ liệu giải và cấu hình được giữ nguyên.")}
              </p>
            )}
          </Card>
        )}

        <Card className="!px-5 !pb-3 !pt-2" aria-label={t("update_manager.system_info", "Thông tin hệ thống")}>
          <InfoList
            rows={[
              { key: "v", label: t("update_manager.current_version", "Phiên bản hiện tại"), value: currentVersion, mono: true },
              { key: "last", label: t("ui.update.last_checked", "Kiểm tra lần cuối"), value: upd.checkedAt ? `${fmtTime(upd.checkedAt)} ${fmtDay(upd.checkedAt)}` : "—" },
              { key: "auto", label: t("ui.update.auto_check", "Tự kiểm tra"), value: t("ui.update.auto_check_value", "Khi mở phần mềm và mỗi 6 giờ") },
              { key: "os", label: t("update_manager.operating_system", "Hệ điều hành"), value: navigator.platform },
            ]}
          />
        </Card>
      </div>

      {/* Figma S4c: cài trong lúc đang có trận */}
      <WsDialog
        open={!!installAsk}
        onClose={() => setInstallAsk(null)}
        width={500}
        title={installAsk?.court ? t("ui.update.live_title_court", "{{court}} đang có trận", { court: installAsk.court }) : t("ui.update.live_title", "Đang có trận thi")}
        description={t("ui.update.live_desc", {
          what: installAsk?.what || "",
          phones: installAsk?.phones || 0,
          defaultValue: "{{what}} đang thi. Khởi động lại sẽ dừng bảng điểm và ngắt {{phones}} điện thoại giám định khoảng 1 phút.",
        })}
        footer={
          <>
            <Btn onClick={() => updateApi.installNow()}>{t("ui.update.install_now", "Cài ngay")}</Btn>
            <Btn
              variant="primary"
              autoFocus
              onClick={() => {
                updateApi.installOnQuit();
                setInstallAsk(null);
              }}
            >
              {t("ui.update.install_on_quit", "Cài khi tắt phần mềm")}
              <span aria-hidden="true">
                <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>
              </span>
            </Btn>
          </>
        }
      >
        <p className={cx("text-sm", ui.muted)}>
          {t("ui.update.live_note", "Nên để máy tự cài khi tắt phần mềm cuối buổi. Điểm đã chấm luôn được lưu, kể cả khi cài ngay.")}
        </p>
      </WsDialog>
    </div>
  );
}
