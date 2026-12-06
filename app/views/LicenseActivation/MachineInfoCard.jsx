import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Btn, Card, cx, ui } from "../../components/ui";

/** Sao chép văn bản (clipboard API, rơi về textarea khi không có quyền) */
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {
    /* rơi xuống cách cũ */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch (e) {
    return false;
  }
}

/**
 * Figma S3a: dải "Mã máy này · Phiên bản · Hệ điều hành" + "Sao chép thông tin"
 * – khách đọc/gửi cho bộ phận hỗ trợ khi kích hoạt không được.
 */
export default function MachineInfoCard({ className = "" }) {
  const { t } = useTranslation();
  const [info, setInfo] = useState(null);
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);

  useEffect(() => {
    let alive = true;
    fetch("http://localhost:6789/api/license/device")
      .then((r) => r.json())
      .then(async (j) => {
        const d = (j && j.data) || {};
        // Phiên bản lấy từ Electron (đúng bản đang chạy) nếu có
        if (window.electron?.getCurrentVersion) {
          try {
            d.version = (await window.electron.getCurrentVersion()) || d.version;
          } catch (e) {
            /* giữ bản của máy chủ */
          }
        }
        if (alive) setInfo(d);
      })
      .catch(() => alive && setInfo({}));
    return () => {
      alive = false;
      clearTimeout(timer.current);
    };
  }, []);

  const rows = [
    { key: "id", label: t("ui.license.machine_id", "Mã máy này"), value: info?.machine_id || "—" },
    { key: "ver", label: t("ui.about.info_version", "Phiên bản"), value: info?.version || "—" },
    { key: "os", label: t("ui.about.info_os", "Hệ điều hành"), value: info?.os || navigator.platform || "—" },
  ];

  const handleCopy = async () => {
    const ok = await copyText(rows.map((r) => `${r.label}: ${r.value}`).join("\n"));
    if (ok) {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    }
  };

  // Chuẩn ERP: mã máy / phiên bản / hệ điều hành là chi tiết kỹ thuật → thu gọn, mở khi cần gửi bộ phận hỗ trợ
  return (
    <Card className={cx("!px-5 !py-3", className)} aria-label={t("ui.license.machine_info", "Thông tin máy này")} data-testid="machine-info">
      <details>
        <summary className={cx("cursor-pointer select-none py-1 text-sm font-medium", ui.text)}>
          {t("ui.license.machine_info_support", "Thông tin máy cho bộ phận hỗ trợ")}
          <span className={cx("ml-2 font-normal", ui.muted)}>{t("ui.license.machine_info_sub", "mã máy · phiên bản · hệ điều hành")}</span>
        </summary>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-4 border-t border-ws-line pt-3">
          <dl className="flex min-w-0 flex-wrap gap-x-7 gap-y-2">
            {rows.map((r) => (
              <div key={r.key} className="min-w-0">
                <dt className={cx("text-xs", ui.muted)}>{r.label}</dt>
                <dd className={cx("mt-0.5 break-all font-mono text-sm", ui.text)}>{r.value}</dd>
              </div>
            ))}
          </dl>
          <Btn size="sm" onClick={handleCopy}>
            {copied ? t("ui.about.copied", "Đã sao chép") : t("ui.license.copy_info", "Sao chép thông tin")}
          </Btn>
        </div>
      </details>
      <span className="sr-only" aria-live="polite">
        {copied ? t("ui.about.copied", "Đã sao chép") : ""}
      </span>
    </Card>
  );
}
