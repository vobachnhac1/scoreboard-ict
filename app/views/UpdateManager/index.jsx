import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  CheckCircleIcon,
  CheckIcon,
  ExclamationCircleIcon,
  PowerIcon,
} from "@heroicons/react/24/outline";
import { Btn, Card, Pill, ProgressBar, SectionTitle, cx, ui } from "../../components/ui";

const formatSize = (size) => {
  if (typeof size !== "number" || !isFinite(size)) return size || "";
  if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  if (size >= 1024) return `${Math.round(size / 1024)} KB`;
  return `${size} B`;
};

const noteText = (item) => {
  if (item == null) return "";
  if (typeof item === "string") return item;
  if (typeof item === "object") return item.note || item.version || JSON.stringify(item);
  return String(item);
};

export default function UpdateManager() {
  const { t } = useTranslation();
  const [currentVersion, setCurrentVersion] = useState("1.0.0");
  const [latestVersion, setLatestVersion] = useState(null);
  const [updateStatus, setUpdateStatus] = useState("idle"); // idle, checking, downloading, installing, success, error
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [lastChecked, setLastChecked] = useState(null);

  // Kiểm tra phiên bản mới
  const checkForUpdates = async () => {
    setUpdateStatus("checking");
    setErrorMessage("");

    try {
      if (window.electron && window.electron.checkForUpdates) {
        const result = await window.electron.checkForUpdates();
        if (result && result.error) {
          throw new Error(result.error);
        }
        // Update info will come via event listener
      } else {
        throw new Error(t("update_manager.electron_api_unavailable"));
      }
    } catch (error) {
      console.error("Check for updates error:", error);
      setErrorMessage(t("update_manager.cannot_check_update"));
      setUpdateStatus("error");
    }
  };

  // Tải và cài đặt bản cập nhật
  const downloadAndInstall = async () => {
    setUpdateStatus("downloading");
    setDownloadProgress(0);
    setErrorMessage("");

    try {
      if (window.electron && window.electron.downloadUpdate) {
        const result = await window.electron.downloadUpdate();
        if (result && result.error) {
          throw new Error(result.error);
        }
        // Progress will come via event listener
      } else {
        throw new Error(t("update_manager.electron_api_unavailable"));
      }
    } catch (error) {
      console.error("Download update error:", error);
      setErrorMessage(t("update_manager.download_install_error"));
      setUpdateStatus("error");
    }
  };

  // Cài đặt và khởi động lại
  const installUpdate = () => {
    if (window.electron && window.electron.quitAndInstall) {
      window.electron.quitAndInstall();
    }
  };

  useEffect(() => {
    // Get current version
    if (window.electron && window.electron.getCurrentVersion) {
      window.electron.getCurrentVersion().then((version) => {
        setCurrentVersion(version);
      });
    }

    // Setup event listeners
    if (window.electron) {
      // Update available
      if (window.electron.onUpdateAvailable) {
        window.electron.onUpdateAvailable((info) => {
          console.log("Update available:", info);
          setLatestVersion(info.version);
          setUpdateInfo({
            version: info.version,
            releaseDate: info.releaseDate || new Date().toISOString().split("T")[0],
            size: info.files && info.files[0] ? info.files[0].size : "Unknown",
            changelog: info.releaseNotes
              ? typeof info.releaseNotes === "string"
                ? info.releaseNotes.split("\n").filter(Boolean)
                : info.releaseNotes
              : [],
            downloadUrl: info.files && info.files[0] ? info.files[0].url : "",
          });
          setLastChecked(new Date());
          setUpdateStatus("idle");
        });
      }

      // Update not available
      if (window.electron.onUpdateNotAvailable) {
        window.electron.onUpdateNotAvailable((info) => {
          console.log("Update not available:", info);
          setLastChecked(new Date());
          setUpdateStatus("idle");
        });
      }

      // Download progress
      if (window.electron.onDownloadProgress) {
        window.electron.onDownloadProgress((progress) => {
          console.log("Download progress:", progress.percent);
          setDownloadProgress(progress.percent);
          setUpdateStatus("downloading");
        });
      }

      // Update downloaded
      if (window.electron.onUpdateDownloaded) {
        window.electron.onUpdateDownloaded((info) => {
          console.log("Update downloaded:", info);
          setUpdateStatus("success");
        });
      }

      // Update error
      if (window.electron.onUpdateError) {
        window.electron.onUpdateError((error) => {
          console.error("Update error:", error);
          setErrorMessage(error.message || t("update_manager.update_error_occurred"));
          setUpdateStatus("error");
        });
      }
    }

    // Tự động kiểm tra cập nhật khi vào trang
    setTimeout(() => {
      checkForUpdates();
    }, 1000);

    // Cleanup
    return () => {
      if (window.electron && window.electron.removeUpdateListeners) {
        window.electron.removeUpdateListeners();
      }
    };
  }, []);

  const isUpdateAvailable = latestVersion && latestVersion !== currentVersion;
  const busy = updateStatus === "checking" || updateStatus === "downloading" || updateStatus === "installing";
  const percent = Math.round(Number(downloadProgress) || 0);

  // Bước hiện tại trong quy trình cập nhật (1: có bản mới, 2: đang tải, 3: khởi động lại để cài)
  const step =
    updateStatus === "success" ? 3 : updateStatus === "downloading" || updateStatus === "installing" ? 2 : isUpdateAvailable ? 1 : 0;
  const stepLabels = [
    t("ui.update.step_available", "Có bản mới"),
    t("ui.update.step_downloading", "Đang tải"),
    t("ui.update.step_restart", "Khởi động lại để cài"),
  ];

  let title;
  let tone = "slate";
  if (updateStatus === "checking") {
    title = t("update_manager.checking_new_version");
  } else if (updateStatus === "error") {
    title = t("ui.update.error_title", "Không thể cập nhật");
    tone = "red";
  } else if (updateStatus === "success") {
    title = t("update_manager.update_downloaded_success");
    tone = "green";
  } else if (updateStatus === "downloading") {
    title = t("ui.update.downloading_version", "Đang tải bản {{version}}", { version: latestVersion || "" });
    tone = "blue";
  } else if (updateStatus === "installing") {
    title = t("update_manager.installing");
    tone = "blue";
  } else if (isUpdateAvailable) {
    title = `${t("update_manager.new_version_available")}: v${latestVersion}`;
    tone = "blue";
  } else if (lastChecked || latestVersion) {
    title = t("update_manager.using_latest_version");
    tone = "green";
  } else {
    title = t("ui.update.not_checked", "Chưa kiểm tra cập nhật");
  }

  const StatusIcon = tone === "red" ? ExclamationCircleIcon : tone === "green" ? CheckCircleIcon : updateStatus === "checking" ? ArrowPathIcon : ArrowDownTrayIcon;
  const iconTone = {
    slate: "bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300",
    blue: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
    green: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    red: "bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-300",
  }[tone];

  const changelog = updateInfo && Array.isArray(updateInfo.changelog) ? updateInfo.changelog : [];

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      {/* Trạng thái cập nhật: 1 thẻ đổi theo bước */}
      <Card padded={false} className="p-5" aria-labelledby="upd-status">
        <div className="flex flex-wrap items-start gap-3">
          <div className={cx("flex h-10 w-10 shrink-0 items-center justify-center rounded-full", iconTone)}>
            <StatusIcon className={cx("h-5 w-5", updateStatus === "checking" && "animate-spin")} aria-hidden="true" />
          </div>
          <div className="min-w-[200px] flex-1">
            <h2 id="upd-status" className={cx("text-base font-semibold", ui.text)} aria-live="polite">
              {title}
            </h2>
            <p className={cx("mt-0.5 text-sm", ui.muted)}>
              {t("update_manager.current_version")} <b className={ui.text}>v{currentVersion}</b>
              {isUpdateAvailable && updateInfo && (
                <>
                  {" · "}
                  {t("update_manager.release_date")} {updateInfo.releaseDate}
                  {updateInfo.size && updateInfo.size !== "Unknown" && (
                    <>
                      {" · "}
                      {t("update_manager.size")} {formatSize(updateInfo.size)}
                    </>
                  )}
                </>
              )}
            </p>
          </div>
          {step > 0 && <Pill tone="blue">{t("ui.update.step_n", "Bước {{n}}/3", { n: step })}</Pill>}
        </div>

        {step > 0 && (
          <ol aria-label={t("ui.update.steps_aria", "Các bước cập nhật")} className="mt-4 flex flex-wrap gap-2 text-sm">
            {stepLabels.map((label, i) => {
              const n = i + 1;
              const done = n < step;
              const current = n === step;
              return (
                <li
                  key={label}
                  aria-current={current ? "step" : undefined}
                  className={cx(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold",
                    done && "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
                    current && "border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300",
                    !done && !current && "border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400"
                  )}
                >
                  {done ? <CheckIcon className="h-4 w-4" aria-hidden="true" /> : <span aria-hidden="true">{n}.</span>}
                  {label}
                </li>
              );
            })}
          </ol>
        )}

        {(updateStatus === "downloading" || updateStatus === "installing") && (
          <div className="mt-4">
            <div className={cx("mb-1.5 flex justify-between text-sm", ui.muted)}>
              <span>{updateStatus === "downloading" ? t("update_manager.downloading") : t("update_manager.installing")}</span>
              {updateStatus === "downloading" && <span className={cx("font-semibold tabular-nums", ui.text)}>{percent}%</span>}
            </div>
            <ProgressBar value={updateStatus === "downloading" ? percent : 100} className="h-2" label={t("ui.update.progress_aria", "Tiến độ tải")} />
          </div>
        )}

        {updateStatus === "error" && errorMessage && (
          <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
            {errorMessage}
          </p>
        )}

        {updateStatus === "success" && <p className={cx("mt-3 text-sm", ui.muted)}>{t("update_manager.click_to_install_restart")}</p>}
        {isUpdateAvailable && updateStatus !== "success" && (
          <p className={cx("mt-3 text-sm", ui.muted)}>
            {t("ui.update.install_hint", "Nên cài đặt khi không có trận đang diễn ra. Dữ liệu giải và cấu hình được giữ nguyên.")}
          </p>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {updateStatus === "success" ? (
            <Btn variant="primary" icon={PowerIcon} onClick={installUpdate}>
              {t("update_manager.install_and_restart")}
            </Btn>
          ) : isUpdateAvailable && updateInfo ? (
            <Btn variant="primary" icon={ArrowDownTrayIcon} onClick={downloadAndInstall} disabled={updateStatus === "downloading" || updateStatus === "installing"}>
              {updateStatus === "downloading"
                ? t("update_manager.downloading_short")
                : updateStatus === "installing"
                  ? t("update_manager.installing_short")
                  : t("update_manager.download_and_install")}
            </Btn>
          ) : null}
          <Btn
            variant={updateStatus === "success" || (isUpdateAvailable && updateInfo) ? "secondary" : "primary"}
            icon={ArrowPathIcon}
            onClick={checkForUpdates}
            disabled={busy}
          >
            {updateStatus === "checking" ? t("update_manager.checking") : t("update_manager.check_now")}
          </Btn>
        </div>
      </Card>

      {/* Ghi chú phát hành */}
      {isUpdateAvailable && updateInfo && (
        <Card padded={false} className="p-5">
          <SectionTitle title={t("ui.update.whats_new", "Có gì mới trong v{{version}}", { version: updateInfo.version })} className="mb-3" />
          {changelog.length > 0 ? (
            <ul className={cx("flex list-disc flex-col gap-1.5 pl-5 text-sm", ui.text)}>
              {changelog.map((item, index) => (
                <li key={index}>{noteText(item)}</li>
              ))}
            </ul>
          ) : (
            <p className={cx("text-sm", ui.muted)}>{t("ui.update.no_notes", "Bản phát hành không kèm ghi chú.")}</p>
          )}
        </Card>
      )}

      {/* Thông tin phiên bản */}
      <Card padded={false} className="p-5" aria-label={t("update_manager.system_info")}>
        <dl className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
          <div>
            <dt className={ui.muted}>{t("update_manager.current_version")}</dt>
            <dd className={cx("font-semibold", ui.text)}>v{currentVersion}</dd>
          </div>
          <div>
            <dt className={ui.muted}>{t("ui.update.last_checked", "Kiểm tra lần cuối")}</dt>
            <dd className={cx("font-semibold", ui.text)}>{lastChecked ? lastChecked.toLocaleTimeString("vi-VN", { hour12: false }) : "—"}</dd>
          </div>
          <div>
            <dt className={ui.muted}>{t("update_manager.operating_system")}</dt>
            <dd className={cx("font-semibold", ui.text)}>{navigator.platform}</dd>
          </div>
          <div>
            <dt className={ui.muted}>{t("update_manager.browser")}</dt>
            <dd className={cx("break-all font-semibold", ui.text)}>{navigator.userAgent.split(" ").slice(-1)[0]}</dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}
