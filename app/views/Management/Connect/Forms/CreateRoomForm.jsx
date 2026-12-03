import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDownTrayIcon, ArrowPathIcon } from "@heroicons/react/24/outline";
import { Btn, Field, cx, ui } from "../../../../components/ui";
import { fetchRoomQr, downloadRoomQr } from "../components/roomQr";

export default function CreateRoomForm({ onSubmit, onClose, existingRoom }) {
  const { t } = useTranslation();
  const [roomId, setRoomId] = useState("");
  const [uuidDesktop, setUuidDesktop] = useState("");
  const [qrCodeUrl, setQrCodeUrl] = useState("");
  const [formError, setFormError] = useState(null);
  const [qrFailed, setQrFailed] = useState(false);
  const [serverUrl, setServerUrl] = useState("http://localhost:6789");

  // Generate random ID (10 characters, uppercase letters and numbers)
  const generateRandomId = () => {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let result = "";
    for (let i = 0; i < 10; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  };

  // Initialize with existing room or generate new
  useEffect(() => {
    if (existingRoom) {
      setRoomId(existingRoom.room_id);
      setUuidDesktop(existingRoom.uuid_desktop);
      setServerUrl(existingRoom.server_url || "http://localhost:6789");
    } else {
      setRoomId(generateRandomId());
      setUuidDesktop(generateRandomId());
    }
  }, [existingRoom]);

  // Generate QR code whenever room info changes
  useEffect(() => {
    if (roomId) {
      generateQRCode();
    }
  }, [roomId, uuidDesktop, serverUrl]);

  const generateQRCode = async () => {
    setQrFailed(false);
    try {
      const qr = await fetchRoomQr(roomId);
      if (qr) setQrCodeUrl(qr);
      else setQrFailed(true);
    } catch (error) {
      console.error("Error generating QR code:", error);
      setQrFailed(true);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();

    // Figma S7c: báo lỗi ngay trên form (bản cũ: alert() của trình duyệt)
    if (!roomId || !uuidDesktop) {
      setFormError(t("ui.connect.room_fill_required", { defaultValue: "Vui lòng nhập đầy đủ thông tin" }));
      return;
    }
    setFormError(null);

    const roomData = {
      room_id: roomId,
      uuid_desktop: uuidDesktop,
      server_url: serverUrl,
      permission: 9,
      created_at: new Date().toISOString(),
    };

    onSubmit(roomData);
  };

  const handleGenerateNew = () => {
    setRoomId(generateRandomId());
    setUuidDesktop(generateRandomId());
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <Field
            label={t("ui.connect.room_code", { defaultValue: "Mã phòng" })}
            htmlFor="room-id"
            required
            hint={t("ui.connect.room_code_hint", { defaultValue: "Mã này dùng để xác định phòng thi đấu trên hệ thống" })}
          >
            <input id="room-id" readOnly type="text" value={roomId} className={cx(ui.input, "font-mono text-base font-semibold tracking-wider")} />
          </Field>
          {/* Figma S7c: trường kỹ thuật để ở Nâng cao */}
          <details className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700">
            <summary className={cx("cursor-pointer text-sm font-semibold", ui.text)}>
              {t("ui.connect.advanced", { defaultValue: "Nâng cao" })}
            </summary>
            <Field
              className="mt-3"
              label={t("ui.connect.admin_code", { defaultValue: "Mã máy quản trị" })}
              htmlFor="uuid-desktop"
              hint={t("ui.connect.admin_code_hint", { defaultValue: "Định danh duy nhất cho máy điều khiển" })}
            >
              <input id="uuid-desktop" readOnly type="text" value={uuidDesktop} className={cx(ui.input, "font-mono text-base font-semibold tracking-wider")} />
            </Field>
          </details>
          {formError ? (
            <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
              {formError}
            </p>
          ) : null}
          <p className={cx("rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-900/40", ui.muted)}>
            {t("ui.connect.manual_hint", {
              defaultValue: "Dùng các mã này để cấu hình thủ công nếu thiết bị di động không quét được mã QR.",
            })}
          </p>
        </div>

        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-slate-200 p-5 dark:border-slate-700">
          {qrCodeUrl ? (
            <>
              <img
                src={qrCodeUrl}
                alt={t("connection.qr_code")}
                className="h-64 w-64 rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-600"
              />
              <span className={cx("text-sm", ui.muted)}>
                {t("ui.connect.scan_hint", { defaultValue: "Giám định quét mã để vào phòng" })}
              </span>
            </>
          ) : qrFailed ? (
            <span className="px-4 text-center text-sm font-medium text-amber-700 dark:text-amber-300">
              {t("ui.connect.qr_failed", { defaultValue: "Không tạo được mã QR – kiểm tra license" })}
            </span>
          ) : (
            <span className={cx("flex items-center gap-2 text-sm", ui.muted)}>
              <ArrowPathIcon className="h-4 w-4 animate-spin" aria-hidden="true" />
              {t("ui.connect.qr_loading", { defaultValue: "Đang tạo mã QR…" })}
            </span>
          )}
        </div>
      </div>

      <div className="-mx-5 -mb-4 mt-2 flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-700 dark:bg-slate-900/40">
        <Btn icon={ArrowPathIcon} onClick={handleGenerateNew}>
          {t("ui.connect.regenerate", { defaultValue: "Tạo mã mới" })}
        </Btn>
        <Btn icon={ArrowDownTrayIcon} disabled={!qrCodeUrl} onClick={() => downloadRoomQr(roomId, qrCodeUrl)}>
          {t("ui.connect.download_qr", { defaultValue: "Tải mã QR" })}
        </Btn>
        <span className="flex-1" />
        <Btn onClick={onClose}>{t("common.close")}</Btn>
        <Btn type="submit" variant="primary">
          {existingRoom
            ? t("ui.connect.use_room", { defaultValue: "Dùng mã phòng này" })
            : t("ui.connect.activate_room", { defaultValue: "Kích hoạt phòng" })}
        </Btn>
      </div>
    </form>
  );
}
