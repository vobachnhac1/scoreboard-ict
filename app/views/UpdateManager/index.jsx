import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Btn, Card, InfoList, PageHeader, ProgressBar, StatusChip, cx, ui } from "../../components/ui";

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
  let tone = "neutral";
  if (updateStatus === "checking") {
    title = t("update_manager.checking_new_version");
    tone = "info";
  } else if (updateStatus === "error") {
    title = t("ui.update.error_title", "Không thể cập nhật");
    tone = "danger";
  } else if (updateStatus === "success") {
    title = t("update_manager.update_downloaded_success");
    tone = "success";
  } else if (updateStatus === "downloading") {
    title = t("ui.update.downloading_version", "Đang tải bản {{version}}", { version: latestVersion || "" });
    tone = "info";
  } else if (updateStatus === "installing") {
    title = t("update_manager.installing");
    tone = "info";
  } else if (isUpdateAvailable) {
    title = `${t("update_manager.new_version_available")}: ${latestVersion}`;
    tone = "info";
  } else if (lastChecked || latestVersion) {
    title = t("update_manager.using_latest_version");
    tone = "success";
  } else {
    title = t("ui.update.not_checked", "Chưa kiểm tra cập nhật");
  }

  // Figma M11: chip trạng thái "Bước 2/3 · Đang tải" phía trên tiêu đề
  const chipText =
    step > 0
      ? `${t("ui.update.step_n", "Bước {{n}}/3", { n: step })} · ${stepLabels[step - 1]}`
      : updateStatus === "error"
        ? t("ui.update.chip_error", "Lỗi")
        : updateStatus === "checking"
          ? t("update_manager.checking")
          : tone === "success"
            ? t("ui.update.chip_latest", "Mới nhất")
            : t("ui.update.chip_idle", "Chưa kiểm tra");

  const changelog = updateInfo && Array.isArray(updateInfo.changelog) ? updateInfo.changelog : [];
  const sizeText = updateInfo?.size && updateInfo.size !== "Unknown" ? formatSize(updateInfo.size) : null;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        className="!mb-0"
        eyebrow={t("ui.nav.group_system", "Hệ thống")}
        title={t("ui.update.page_title", "Cập nhật phần mềm")}
        actions={
          <Btn onClick={checkForUpdates} disabled={busy}>
            {updateStatus === "checking" ? t("update_manager.checking") : t("update_manager.check_now")}
          </Btn>
        }
      />

      <div className="flex max-w-[916px] flex-col gap-4">
        {/* Trạng thái cập nhật: 1 thẻ đổi theo bước */}
        <Card className="!p-6" aria-labelledby="upd-status">
          <StatusChip tone={tone}>{chipText}</StatusChip>
          <h2 id="upd-status" className={cx("mt-2 text-xl font-semibold", ui.text)} aria-live="polite">
            {title}
          </h2>
          <p className={cx("mt-1 text-sm", ui.muted)}>
            {t("ui.update.using", "Bạn đang dùng {{version}}", { version: currentVersion })}
            {isUpdateAvailable && updateInfo?.releaseDate && ` · ${t("ui.update.released", "phát hành {{date}}", { date: updateInfo.releaseDate })}`}
            {isUpdateAvailable && sizeText && ` · ${sizeText}`}
          </p>

          {(updateStatus === "downloading" || updateStatus === "installing") && (
            <div className="mt-4 max-w-[832px]">
              <ProgressBar value={updateStatus === "downloading" ? percent : 100} label={t("ui.update.progress_aria", "Tiến độ tải")} />
              <p className={cx("mt-2 font-mono text-xs", ui.muted)}>
                {updateStatus === "downloading" ? `${percent}%` : t("update_manager.installing")}
              </p>
            </div>
          )}

          {updateStatus === "error" && errorMessage && (
            <p role="alert" className="mt-3 text-sm text-status-danger">
              {errorMessage}
            </p>
          )}

          {updateStatus === "success" && <p className={cx("mt-3 text-sm", ui.muted)}>{t("update_manager.click_to_install_restart")}</p>}
          {isUpdateAvailable && updateStatus !== "success" && (
            <p className="mt-3 text-sm text-amber-700 dark:text-amber-400">
              {t("ui.update.install_hint", "Nên cài đặt khi không có trận đang diễn ra. Dữ liệu giải và cấu hình được giữ nguyên.")}
            </p>
          )}

          {(updateStatus === "success" || (isUpdateAvailable && updateInfo)) && (
            <div className="mt-4 flex flex-wrap gap-2">
              {updateStatus === "success" ? (
                <Btn variant="primary" onClick={installUpdate}>
                  {t("update_manager.install_and_restart")}
                </Btn>
              ) : (
                <Btn variant="primary" onClick={downloadAndInstall} disabled={updateStatus === "downloading" || updateStatus === "installing"}>
                  {updateStatus === "downloading"
                    ? t("update_manager.downloading_short")
                    : updateStatus === "installing"
                      ? t("update_manager.installing_short")
                      : t("update_manager.download_and_install")}
                </Btn>
              )}
            </div>
          )}
        </Card>

        {/* Ghi chú phát hành */}
        {isUpdateAvailable && updateInfo && (
          <Card className="!p-5">
            <h2 className={cx("text-lg font-semibold", ui.text)}>
              {t("ui.update.whats_new2", "Có gì mới trong {{version}}", { version: updateInfo.version })}
            </h2>
            {changelog.length > 0 ? (
              <ul className={cx("mt-2 flex flex-col gap-1 text-sm", ui.text)}>
                {changelog.map((item, index) => (
                  <li key={index}>· {noteText(item)}</li>
                ))}
              </ul>
            ) : (
              <p className={cx("mt-2 text-sm", ui.muted)}>{t("ui.update.no_notes", "Bản phát hành không kèm ghi chú.")}</p>
            )}
          </Card>
        )}

        {/* Thông tin phiên bản */}
        <Card className="!px-5 !pb-3 !pt-2" aria-label={t("update_manager.system_info")}>
          <InfoList
            rows={[
              { key: "v", label: t("update_manager.current_version"), value: currentVersion, mono: true },
              {
                key: "last",
                label: t("ui.update.last_checked", "Kiểm tra lần cuối"),
                value: lastChecked ? lastChecked.toLocaleTimeString("vi-VN", { hour12: false, hour: "2-digit", minute: "2-digit" }) : "—",
              },
              { key: "os", label: t("update_manager.operating_system"), value: navigator.platform },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}
