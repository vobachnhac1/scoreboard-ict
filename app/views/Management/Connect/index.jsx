import React, { useEffect, useMemo, useState, useRef } from "react";
import { useTranslation } from "react-i18next";
import { QrCodeIcon } from "@heroicons/react/24/outline";
import DisconnectForm from "./Forms/DisconnectForm";
import NotificationForm from "./Forms/NotificationForm";
import UpdateForm from "./Forms/UpdateForm";
import CreateRoomForm from "./Forms/CreateRoomForm";
import SeatCard, { ApprovalPill, ConnectionPill } from "./components/SeatCard";
import { fetchRoomInvite, downloadRoomQr } from "./components/roomQr";
import PanelModal from "../DataSync/components/PanelModal";
import { Constants, LIST_JUDGE_PRORMISSION } from "../../../common/Constants";
import IpMasker from "../../../common/IpMasker";
import { useSelector, useDispatch } from "react-redux";
import {
  useSocketEvent,
  emitSocketEvent,
} from "../../../config/hooks/useSocketEvents";
import { socketClient } from "../../../config/routes";
import {
  connectSocket,
  disconnectSocket,
  setupSocketListeners,
  setConnected,
} from "../../../config/redux/reducers/socket-reducer";
import { useStore } from "react-redux";
import useConfirmModal from "../../../hooks/useConfirmModal";
import ConfirmModal from "../../../components/ConfirmModal";
import { Btn, Card, EmptyState, Kbd, PageHeader, Pill, StatusChip, cx, ui } from "../../../components/ui";

const MAX_SEATS = 7;
const DEFAULT_SEATS = 5;

export default function ManagementConnectionSocket() {
  const { t } = useTranslation();
  // @ts-ignore
  const socket = useSelector((state) => state.socket);
  // Số giám định theo cấu hình hệ thống (nếu đã tải)
  // @ts-ignore
  const configJudgeCount = useSelector((state) => state.configSystem?.data?.so_giam_dinh);
  const dispatch = useDispatch();
  const store = useStore();

  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [openActions, setOpenActions] = useState(null);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [showCreateRoom, setShowCreateRoom] = useState(false);
  const [currentRoom, setCurrentRoom] = useState(null);
  const [roomQr, setRoomQr] = useState("");
  // Mã phòng 6 số + số cuối IP máy chủ để giám định nhập tay (app giám định 2B)
  const [roomInvite, setRoomInvite] = useState(null);
  const [showAllDevices, setShowAllDevices] = useState(false);
  const [pendingSeat, setPendingSeat] = useState({}); // { socket_id: seat }

  // Modal hook
  const { modalProps, showConfirm, showDanger, showAlert, showError, showSuccess } =
    useConfirmModal();

  // Khởi tạo socket khi component mount
  useEffect(() => {
    const initSocket = async () => {
      try {
        // Kiểm tra xem socket đã connected chưa
        console.log(
          "🔍 Checking socket status:",
          socket.connected,
          socketClient.isConnected(),
        );
        // kiểm tra thêm connection socket hiện tại

        if (!socket.connected || !socketClient.isConnected()) {
          console.log("Khởi tạo socket connection...");
          await dispatch(connectSocket("admin"));

          // Setup socket event listeners để auto-update Redux state
          console.log("Setting up socket event listeners...");
          setupSocketListeners(store);
        } else {
          console.log("Socket already connected");
        }

        // Load room từ localStorage
        const savedRoom = localStorage.getItem("admin_room");
        if (savedRoom) {
          try {
            const roomData = JSON.parse(savedRoom);
            setCurrentRoom(roomData);

            console.log("Loaded room from localStorage:", roomData);

            // Đợi một chút để đảm bảo socket đã sẵn sàng
            await new Promise((resolve) => setTimeout(resolve, 300));

            // Auto connect với room đã lưu
            setLoading(true);
            emitSocketEvent("REGISTER_ROOM_ADMIN", {
              room_id: roomData.room_id,
              uuid_desktop: roomData.uuid_desktop,
              permission: 9,
            });
          } catch (error) {
            console.error("Error loading saved room:", error);
            // Nếu có lỗi, hiển thị modal tạo room
            setShowCreateRoom(true);
          }
        } else {
          // Chưa có room, hiển thị modal tạo room
          console.log("No saved room found, showing create room modal");
          setShowCreateRoom(true);
        }
      } catch (error) {
        console.error("Error initializing socket:", error);
        setShowCreateRoom(true);
      }
    };

    initSocket();
  }, [dispatch, store]); // Chỉ chạy 1 lần khi mount

  // Lấy mã QR của phòng hiện tại cho thẻ phòng
  useEffect(() => {
    let cancelled = false;
    setRoomQr("");
    if (!currentRoom?.room_id) return undefined;
    setRoomInvite(null);
    fetchRoomInvite(currentRoom.room_id)
      .then((inv) => {
        if (cancelled) return;
        setRoomQr(inv?.qr || null); // null = không tạo được
        setRoomInvite(inv?.code ? inv : null);
      })
      .catch((error) => {
        console.error("Error generating QR code:", error);
        if (!cancelled) setRoomQr(null);
      });
    return () => {
      cancelled = true;
    };
  }, [currentRoom?.room_id]);

  const mapDevice = (conn, index, serverIp) => ({
    order: index + 1,
    device_name: conn.device_name ?? "",
    judge_permission: conn.referrer
      ? LIST_JUDGE_PRORMISSION.find((item) => item.key === Number(conn.referrer))?.label
      : t("connection.not_assigned"),
    device_code: conn.device_id || conn.socket_id,
    device_ip: conn.client_ip || "N/A",
    ...(serverIp !== undefined ? { server_ip: serverIp } : {}),
    status: conn.connect_status_code === "CONNECTED" ? "active" : "inactive",
    accepted:
      conn.register_status_code === "CONNECTED"
        ? "approved"
        : conn.register_status_code === "PROCESSING"
          ? "pending"
          : conn.register_status_code === "ADMIN"
            ? "admin"
            : "rejected",
    // Lưu thêm thông tin gốc để sử dụng cho các action
    socket_id: conn.socket_id,
    room_id: conn.room_id,
    permission: conn.permission,
    token: conn.token,
    rawData: conn,
    referrer: conn.referrer,
  });

  // Lắng nghe response từ server khi fetch danh sách thiết bị
  const serverIpHash = useRef();
  useSocketEvent("RES_ROOM_ADMIN", (response) => {
    // Kiểm tra nếu response từ ADMIN_FETCH_CONN
    if (response.path === "ADMIN_FETCH_CONN" && response.status === 200) {
      const deviceList = response.data.ls_conn || {};
      // Tìm admin_ip từ item có register_status_code === "ADMIN"
      const adminItem = Object.values(deviceList).find(
        (ele) => ele?.register_status_code === "ADMIN",
      );
      const serverIp = adminItem?.admin_ip || "N/A";
      serverIpHash.current = IpMasker.mask(serverIp, "hash", 999, "Server");

      const devices = Object.values(deviceList)
        ?.filter(
          (ele) =>
            ele?.register_status_code !== "ADMIN" || ele?.device_ip != "::1",
        )
        .map((conn, index) => mapDevice(conn, index, serverIp));

      setData(devices);
      setLoading(false);
    }

    // Xử lý response từ các action khác (APPROVED, REJECTED, DISCONNECT_CLIENT, etc.)
    if (response.status === 200 && response.data?.ls_conn) {
      // Refresh lại danh sách sau khi thực hiện action
      const deviceList = response.data.ls_conn || {};
      const devices = Object.values(deviceList)
        ?.filter((ele) => ele?.register_status_code !== "ADMIN")
        .map((conn, index) => mapDevice(conn, index));
      setData(devices);
      setLoading(false);
    }
  });

  // Lắng nghe response từ client khi fetch danh sách thiết bị
  useSocketEvent("RES_MSG", (response) => {
    console.log("Receive from client:", response);
  });

  // ----- Dữ liệu suy ra cho giao diện -----
  const clientDevices = useMemo(() => data.filter((d) => d.accepted !== "admin"), [data]);
  const pendingDevices = useMemo(() => clientDevices.filter((d) => d.accepted === "pending"), [clientDevices]);

  const maxAssigned = useMemo(
    () => clientDevices.reduce((m, d) => Math.max(m, Number(d.referrer) || 0), 0),
    [clientDevices],
  );
  const seatCount = Math.min(
    MAX_SEATS,
    Math.max(Number(configJudgeCount) || 0, maxAssigned) || DEFAULT_SEATS,
  );
  const seats = useMemo(() => Array.from({ length: seatCount }, (_, i) => i + 1), [seatCount]);

  // Thiết bị (đã duyệt / không phải chờ) đang giữ từng vị trí – ưu tiên thiết bị đã duyệt & trực tuyến
  const seatDevice = useMemo(() => {
    const map = {};
    const rank = (d) => (d.accepted === "approved" ? 2 : 0) + (d.status === "active" ? 1 : 0);
    clientDevices.forEach((d) => {
      const s = Number(d.referrer) || 0;
      if (!s || d.accepted === "pending" || d.accepted === "rejected") return;
      if (!map[s] || rank(d) > rank(map[s])) map[s] = d;
    });
    return map;
  }, [clientDevices]);

  const emptySeats = seats.filter((s) => !seatDevice[s]);
  const onlineCount = seats.filter((s) => seatDevice[s]?.status === "active").length;
  const offlineCount = seats.filter((s) => seatDevice[s] && seatDevice[s].status !== "active").length;
  const adminCount = data.filter((d) => d.accepted === "admin").length;
  // Figma M8: Enter = Duyệt thiết bị đầu hàng chờ (khi không gõ chữ / không mở hộp thoại)
  const approveFirstRef = useRef(null);
  approveFirstRef.current = pendingDevices[0] ? () => handleApprovePending(pendingDevices[0]) : null;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Enter" || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement;
      if (el && (["input", "textarea", "select", "button", "a"].includes(el.tagName.toLowerCase()) || el.isContentEditable)) return;
      if (document.querySelector('[role="dialog"], .ant-modal-wrap')) return;
      if (approveFirstRef.current) {
        e.preventDefault();
        approveFirstRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Gợi ý vị trí mặc định cho thiết bị chờ duyệt: lần lượt các ghế trống
  const defaultSeatFor = (device) => {
    const idx = pendingDevices.findIndex((d) => d.socket_id === device.socket_id);
    return emptySeats[idx] ?? "";
  };
  const getPendingSeat = (device) =>
    pendingSeat[device.socket_id] !== undefined ? pendingSeat[device.socket_id] : defaultSeatFor(device);

  const maskId = (device, index) => IpMasker.mask(device?.device_ip, "hash", index, device?.device_name);

  const openAction = (key, row) => setOpenActions({ isOpen: true, key, row });
  const closeAction = () => setOpenActions({ ...openActions, isOpen: false });

  const ACTION_TITLES = {
    [Constants.ACTION_CONNECT_DIS]: t("connection.disconnect_device"),
    [Constants.ACTION_CONNECT_MSG]: t("connection.send_notification_to_referee"),
    [Constants.ACTION_UPDATE]: t("ui.connect.update_title", { defaultValue: "Đổi vị trí / cập nhật thiết bị" }),
  };

  const renderContentModal = (openActions) => {
    switch (openActions?.key) {
      case Constants.ACTION_CONNECT_DIS:
        return (
          <DisconnectForm
            data={openActions?.row}
            onAgree={() => {
              closeAction();
              handleRefresh();
            }}
            onGoBack={closeAction}
          />
        );
      case Constants.ACTION_CONNECT_MSG:
        return (
          <NotificationForm
            data={openActions?.row}
            onAgree={(formData) => {
              console.log("NotificationForm", formData);
              closeAction();
              handleRefresh();
            }}
            onGoBack={closeAction}
          />
        );
      case Constants.ACTION_UPDATE:
        return (
          <UpdateForm
            data={openActions?.row}
            onAgree={(formData) => onUpdateInfoClient(formData, openActions)}
            onGoBack={closeAction}
          />
        );
      default:
        return null;
    }
  };

  // 1. Kích hoạt (phê duyệt) thiết bị
  const onApproveInfoClient = (row) => {
    if (row && row?.socket_id && row?.room_id) {
      emitSocketEvent("APPROVED", {
        socket_id: row.socket_id,
        room_id: row.room_id,
      });
      handleRefresh();
    }
  };

  // 1b. Phê duyệt + xếp vào vị trí giám định (2 bước tuần tự: APPROVED rồi REQ_MSG_ADMIN gán referrer)
  const approveToSeat = (row, seat) => {
    if (!row?.socket_id || !row?.room_id) return;
    emitSocketEvent("APPROVED", {
      socket_id: row.socket_id,
      room_id: row.room_id,
    });
    if (seat) {
      emitSocketEvent("REQ_MSG_ADMIN", {
        referrer: Number(seat),
        socket_id: row.socket_id,
        room_id: row.room_id,
        device_name: row.device_name,
        accepted: "approved",
        status: "active",
      });
    }
  };

  const handleApprovePending = (row) => {
    approveToSeat(row, getPendingSeat(row));
    setPendingSeat((prev) => {
      const next = { ...prev };
      delete next[row.socket_id];
      return next;
    });
    handleRefresh();
  };

  // Duyệt tất cả: lần lượt, tự xếp vào ghế trống theo thứ tự (hết ghế trống thì chỉ duyệt)
  const handleApproveAll = () => {
    const free = [...emptySeats];
    pendingDevices.forEach((row) => {
      approveToSeat(row, free.shift() || null);
    });
    setPendingSeat({});
    handleRefresh();
  };

  // Từ chối thiết bị chờ duyệt (cùng luồng "Mức độ phê duyệt = Từ chối" của form cập nhật)
  const handleRejectPending = async (row) => {
    const ok = await showConfirm(
      t("ui.connect.confirm_reject", {
        name: row.device_name || t("connection.device_unnamed"),
        defaultValue: "Từ chối thiết bị “{{name}}”?",
      }),
      {
        title: t("connection.reject"),
        confirmText: t("connection.reject"),
        cancelText: t("common.cancel"),
      },
    );
    if (!ok || !row?.socket_id || !row?.room_id) return;
    emitSocketEvent("REQ_MSG_ADMIN", {
      referrer: row.referrer,
      socket_id: row.socket_id,
      room_id: row.room_id,
      device_name: row.device_name,
      accepted: "rejected",
      status: row.status,
    });
    handleRefresh();
  };

  // 2. Cập nhật thông tin kết nối thiết bị
  const onUpdateInfoClient = (formData, openActions) => {
    setOpenActions({ ...openActions, isOpen: false });
    emitSocketEvent("REQ_MSG_ADMIN", {
      referrer: formData.judge_permission,
      socket_id: formData.socket_id,
      room_id: formData.room_id,
      device_name: formData.device_name,
      accepted: formData.accepted,
      status: formData.status,
    });
    handleRefresh();
  };

  // Hàm refresh danh sách thiết bị
  const handleRefresh = () => {
    setLoading(true);
    emitSocketEvent("ADMIN_FETCH_CONN", {});
    setLoading(false);
  };

  // Hàm ngắt tất cả kết nối thiết bị (không đụng tới máy quản trị)
  const handleTurnOffAll = async () => {
    if (clientDevices.length === 0) {
      await showAlert(t("connection.no_devices_to_disconnect"));
      return;
    }

    const confirmDisconnect = await showConfirm(
      t("connection.confirm_disconnect_all", { count: clientDevices.length }),
      {
        title: t("connection.confirm_disconnect"),
        confirmText: t("connection.disconnect"),
        cancelText: t("common.cancel"),
      },
    );

    if (confirmDisconnect) {
      setLoading(true);
      // Ngắt kết nối từng thiết bị
      clientDevices.forEach((device) => {
        if (device.socket_id && device.room_id) {
          emitSocketEvent("DISCONNECT_CLIENT", {
            socket_id: device.socket_id,
            room_id: device.room_id,
          });
        }
      });

      // Refresh lại danh sách sau 1 giây
      setTimeout(() => {
        handleRefresh();
      }, 1000);
      // khi socket mất kết nối thì cập nhật lại state
      dispatch(setConnected({ connected: false, socketId: null }));
      setLoading(false);
    }
  };

  // Hàm tạo lại kết nối socket
  const handleRecreateConnection = async () => {
    // Cảnh báo rõ: khởi động lại kết nối của bảng điểm làm máy chủ ngắt TOÀN BỘ giám định trong phòng
    const judgeCount = clientDevices.filter((d) => d.status === "active").length;
    // Figma M8: hộp Nguy hiểm vì mọi máy phải duyệt lại
    const confirmReconnect = await showDanger(
      t("ui.connect.confirm_restart_judges", {
        count: judgeCount,
        defaultValue:
          "Khởi động lại kết nối sẽ NGẮT tất cả {{count}} điện thoại giám định đang kết nối.\n\nSau đó mỗi giám định phải mở lại ứng dụng (quét lại mã QR nếu cần), bấm Đăng ký và được duyệt lại vào vị trí.",
      }),
      {
        title: t("connection.confirm_reconnect"),
        confirmText: t("connection.recreate"),
        cancelText: t("common.cancel"),
      },
    );

    if (confirmReconnect) {
      setIsReconnecting(true);
      setLoading(true);

      try {
        await dispatch(disconnectSocket());
        await new Promise((resolve) => setTimeout(resolve, 500));
        await dispatch(connectSocket("admin"));
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (currentRoom) {
          emitSocketEvent("REGISTER_ROOM_ADMIN", {
            room_id: currentRoom.room_id,
            uuid_desktop: currentRoom.uuid_desktop,
            permission: 9,
          });
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
        emitSocketEvent("ADMIN_FETCH_CONN", {});
      } catch (error) {
        console.error("Lỗi khi tạo lại kết nối:", error);
        await showError(t("connection.reconnect_error"));
      } finally {
        setIsReconnecting(false);
        setLoading(false);
      }
    }
  };

  // Hàm tạo/sử dụng room
  const handleCreateRoom = async (roomData) => {
    localStorage.setItem("admin_room", JSON.stringify(roomData));
    setCurrentRoom(roomData);
    setShowCreateRoom(false);
    setLoading(true);
    try {
      await dispatch(disconnectSocket());
      await new Promise((resolve) => setTimeout(resolve, 500));
      await dispatch(connectSocket("admin"));
      await new Promise((resolve) => setTimeout(resolve, 500));
      // Đăng ký admin vào phòng vừa chọn (dùng roomData – state currentRoom chưa kịp cập nhật)
      if (roomData) {
        emitSocketEvent("REGISTER_ROOM_ADMIN", {
          room_id: roomData.room_id,
          uuid_desktop: roomData.uuid_desktop,
          permission: 9,
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
      emitSocketEvent("ADMIN_FETCH_CONN", {});
      await showSuccess(t("connection.reconnect_success"));
    } catch (error) {
      console.error("Lỗi khi tạo lại kết nối:", error);
      await showError(t("connection.reconnect_error"));
    } finally {
      setLoading(false);
    }
  };

  const handleOpenCreateRoom = () => setShowCreateRoom(true);

  const handleCloseCreateRoom = async () => {
    // Chỉ cho phép đóng nếu đã có room
    if (currentRoom) {
      setShowCreateRoom(false);
    } else {
      await showAlert(t("connection.setup_room_required"));
    }
  };

  const seatOptionLabel = (s) => {
    const holder = seatDevice[s];
    const name = t("ui.connect.seat_short", { n: s, defaultValue: "GĐ{{n}}" });
    return holder
      ? t("ui.connect.seat_taken", {
          seat: name,
          name: holder.device_name || t("connection.device_unnamed"),
          defaultValue: "{{seat}} – đang có {{name}}",
        })
      : t("ui.connect.seat_free", { seat: name, defaultValue: "{{seat}} (đang trống)" });
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        className="!mb-0"
        eyebrow={t("ui.nav.group_play", { defaultValue: "Thi đấu" })}
        title={t("ui.connect.title", { defaultValue: "Kết nối giám định" })}
        actions={
          <>
            {!socket.connected && <StatusChip tone="danger">{t("connection.server_disconnected")}</StatusChip>}
            <Btn onClick={handleRefresh} loading={loading}>
              {loading ? t("connection.scanning") : t("ui.connect.refresh", { defaultValue: "Làm mới" })}
            </Btn>
            <Btn
              variant="danger-outline"
              onClick={handleRecreateConnection}
              loading={isReconnecting}
              disabled={loading || !currentRoom}
            >
              {isReconnecting ? t("connection.processing") : t("connection.restart_connection")}
            </Btn>
            <Btn variant="danger-outline" onClick={handleTurnOffAll}>
              {t("ui.connect.disconnect_all", { defaultValue: "Ngắt tất cả" })}
            </Btn>
          </>
        }
      />

      {/* Phòng + QR · Chờ duyệt (Figma M8: 2 thẻ cạnh nhau) */}
      <div className={cx("grid grid-cols-1 gap-4", currentRoom && "xl:grid-cols-2")}>
      {currentRoom ? (
        <Card className="flex flex-wrap items-start gap-5">
          <div className="flex h-[132px] w-[132px] shrink-0 items-center justify-center overflow-hidden rounded-lg border border-ws-line bg-white">
            {roomQr ? (
              <img src={roomQr} alt={t("connection.qr_code")} className="h-full w-full object-contain" />
            ) : roomQr === null ? (
              <span className="px-2 text-center text-xs font-medium text-status-danger">
                {t("ui.connect.qr_failed", { defaultValue: "Không tạo được mã QR – kiểm tra license" })}
              </span>
            ) : (
              <span className={cx("px-2 text-center text-xs", ui.muted)}>
                {t("ui.connect.qr_loading", { defaultValue: "Đang tạo mã QR…" })}
              </span>
            )}
          </div>
          <div className="flex min-w-[240px] flex-1 flex-col gap-2">
            <h2 className={cx("text-base font-semibold", ui.text)}>
              {t("ui.connect.scan_hint", { defaultValue: "Giám định quét mã để vào phòng" })}
            </h2>
            <div className={cx("font-mono text-sm", ui.text)}>
              {t("ui.connect.room", { defaultValue: "Phòng" })} {currentRoom.room_id}
              {" · "}
              {t("ui.connect.server_short", { defaultValue: "máy chủ" })}{" "}
              <span title={serverIpHash.current?.tooltip}>{serverIpHash.current?.display || "—"}</span>
            </div>
            {roomInvite ? (
              <div className={cx("text-xs", ui.muted)} data-testid="room-manual-code">
                {t("ui.connect.manual_join", { defaultValue: "Không quét được: nhập số cuối máy chủ" })}{" "}
                <b className={cx("font-mono text-sm", ui.text)}>{roomInvite.octet}</b>
                {" · "}
                {t("ui.connect.manual_code", { defaultValue: "mã phòng" })}{" "}
                <b className={cx("font-mono text-sm tracking-wider", ui.text)}>
                  {roomInvite.code.slice(0, 3)} {roomInvite.code.slice(3)}
                </b>
              </div>
            ) : null}
            <div className={cx("text-sm", ui.muted)}>
              {[
                t("ui.connect.summary_seats2", { count: seatCount, defaultValue: "{{count}} ghế" }),
                t("ui.connect.summary_online", { count: onlineCount, defaultValue: "{{count}} trực tuyến" }),
                t("ui.connect.summary_offline", { count: offlineCount, defaultValue: "{{count}} mất kết nối" }),
                t("ui.connect.summary_empty2", { count: emptySeats.length, defaultValue: "{{count}} trống" }),
                t("ui.connect.summary_pending", { count: pendingDevices.length, defaultValue: "{{count}} chờ duyệt" }),
              ].join(" · ")}
            </div>
            <div className="mt-1 flex flex-wrap gap-2">
              <Btn size="sm" disabled={!roomQr} onClick={() => downloadRoomQr(currentRoom.room_id, roomQr)}>
                {t("ui.connect.download_qr", { defaultValue: "Tải mã QR" })}
              </Btn>
              <Btn size="sm" variant="ghost" onClick={handleOpenCreateRoom}>
                {t("ui.connect.change_room", { defaultValue: "Đổi mã phòng" })}
              </Btn>
            </div>
          </div>
        </Card>
      ) : (
        <Card>
          <EmptyState
            icon={QrCodeIcon}
            title={t("ui.connect.no_room", { defaultValue: "Chưa thiết lập phòng" })}
            description={t("connection.setup_room_required")}
            action={
              <Btn variant="primary" onClick={handleOpenCreateRoom}>
                {t("ui.connect.setup_room", { defaultValue: "Thiết lập phòng" })}
              </Btn>
            }
          />
        </Card>
      )}

      {/* Chờ duyệt */}
      {currentRoom && (
        <section
          aria-labelledby="connect-pending-title"
          className={cx(
            "flex flex-col gap-3 rounded-xl border bg-ws-surface p-5",
            pendingDevices.length ? "border-status-warning" : "border-ws-line"
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="connect-pending-title" className={cx("text-base font-semibold", ui.text)}>
              {t("ui.connect.pending_title", { count: pendingDevices.length, defaultValue: "Chờ duyệt ({{count}})" })}
            </h2>
            {pendingDevices.length > 0 && (
              <Btn size="sm" onClick={handleApproveAll}>
                {t("ui.connect.approve_all", { defaultValue: "Duyệt tất cả" })}
              </Btn>
            )}
          </div>
          {pendingDevices.length === 0 && (
            <p className={cx("text-sm", ui.muted)}>
              {t("ui.connect.pending_empty", { defaultValue: "Chưa có thiết bị chờ duyệt. Giám định quét mã QR để xin vào phòng." })}
            </p>
          )}
          {pendingDevices.map((row, i) => {
            const selectId = `seat-${row.socket_id}`;
            const masked = maskId(row, row.order - 1);
            const freeOpts = seats.filter((s) => !seatDevice[s]);
            const takenOpts = seats.filter((s) => seatDevice[s]);
            return (
              <div key={row.socket_id} className={cx("flex flex-wrap items-center gap-3 py-2", i > 0 && "border-t border-ws-line")}>
                <div className="min-w-[160px] flex-1">
                  <div className={cx("font-medium", ui.text)}>{row.device_name || t("connection.device_unnamed")}</div>
                  <div className={cx("font-mono text-xs", ui.muted)}>
                    <span title={masked.tooltip}>{masked.display}</span>
                    {" · "}
                    {row.status === "active" ? t("ui.connect.online_lc", { defaultValue: "trực tuyến" }) : t("ui.connect.lost_lc", { defaultValue: "mất kết nối" })}
                  </div>
                </div>
                <label htmlFor={selectId} className={cx("text-sm", ui.muted)}>
                  {t("ui.connect.assign_to", { defaultValue: "Xếp vào" })}
                </label>
                <select
                  id={selectId}
                  className={cx(ui.select, "!h-8 !w-auto min-w-[160px]")}
                  value={getPendingSeat(row)}
                  onChange={(e) =>
                    setPendingSeat((prev) => ({
                      ...prev,
                      [row.socket_id]: e.target.value ? Number(e.target.value) : "",
                    }))
                  }
                >
                  <option value="">{t("ui.connect.no_seat", { defaultValue: "Chưa xếp vị trí" })}</option>
                  {freeOpts.map((s) => (
                    <option key={s} value={s}>
                      {seatOptionLabel(s)}
                    </option>
                  ))}
                  {takenOpts.map((s) => (
                    <option key={s} value={s}>
                      {seatOptionLabel(s)}
                    </option>
                  ))}
                </select>
                <Btn size="sm" variant="primary" onClick={() => handleApprovePending(row)} aria-keyshortcuts={i === 0 ? "Enter" : undefined}>
                  {t("ui.connect.approve", { defaultValue: "Duyệt" })}
                  {i === 0 && (
                    <span aria-hidden="true">
                      <Kbd className="border-ws-on-primary text-ws-on-primary">Enter</Kbd>
                    </span>
                  )}
                </Btn>
                <Btn size="sm" variant="ghost" onClick={() => handleRejectPending(row)}>
                  {t("connection.reject")}
                </Btn>
              </div>
            );
          })}
        </section>
      )}
      </div>

      {/* Vị trí giám định */}
      <section aria-labelledby="connect-seats-title" className="flex flex-col gap-2.5">
        <h2 id="connect-seats-title" className={cx("text-base font-semibold", ui.text)}>
          {t("ui.connect.seats_title", { defaultValue: "Vị trí giám định" })}
        </h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
          {seats.map((s) => {
            const device = seatDevice[s];
            return (
              <SeatCard
                key={s}
                seat={s}
                device={device}
                maskedId={device ? maskId(device, device.order - 1) : null}
                onMove={(row) => openAction(Constants.ACTION_UPDATE, row)}
                onDisconnect={(row) => openAction(Constants.ACTION_CONNECT_DIS, row)}
              />
            );
          })}
        </div>
      </section>

      {/* Tất cả thiết bị (thu gọn) */}
      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-3 px-5 py-3">
          <span className={cx("flex-1 text-sm", ui.text)}>
            {t("ui.connect.all_devices", { defaultValue: "Tất cả thiết bị" })} ({data.length})
            {adminCount > 0 && (
              <span className={ui.muted}>
                {" · "}
                {t("ui.connect.incl_admin", { count: adminCount, defaultValue: "gồm {{count}} máy quản trị" })}
              </span>
            )}
          </span>
          <Btn
            size="sm"
            variant="ghost"
            aria-expanded={showAllDevices}
            aria-controls="connect-all-devices"
            onClick={() => setShowAllDevices((v) => !v)}
          >
            {showAllDevices ? t("ui.connect.close_list", { defaultValue: "Thu gọn" }) : t("ui.connect.open_list", { defaultValue: "Mở danh sách" })}
          </Btn>
        </div>
        {showAllDevices && (
          <div id="connect-all-devices" className="overflow-x-auto border-t border-ws-line">
            {data.length === 0 ? (
              <EmptyState
                title={t("ui.connect.no_devices", { defaultValue: "Chưa có thiết bị nào kết nối" })}
                description={t("ui.connect.scan_hint", { defaultValue: "Giám định quét mã để vào phòng" })}
              />
            ) : (
              <table className={cx(ui.table, "min-w-[760px]")}>
                <thead>
                  <tr>
                    <th scope="col" className={ui.th}>
                      {t("connection.stt")}
                    </th>
                    <th scope="col" className={ui.th}>
                      {t("ui.connect.seat_col", { defaultValue: "Vị trí" })}
                    </th>
                    <th scope="col" className={ui.th}>
                      {t("connection.device_name")}
                    </th>
                    <th scope="col" className={ui.th}>
                      {t("connection.device_id")}
                    </th>
                    <th scope="col" className={ui.th}>
                      {t("connection.connection_status")}
                    </th>
                    <th scope="col" className={ui.th}>
                      {t("connection.approval_status")}
                    </th>
                    <th scope="col" className={cx(ui.th, "text-right")}>
                      {t("connection.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((row, index) => {
                    const masked = maskId(row, index);
                    return (
                      <tr key={row.socket_id || index} className={ui.tr}>
                        <td className={cx(ui.td, "tabular-nums")}>{row.order}</td>
                        <td className={ui.td}>
                          {Number(row.referrer) ? (
                            <Pill tone="blue">
                              {t("ui.connect.seat_short", { n: Number(row.referrer), defaultValue: "GĐ{{n}}" })}
                            </Pill>
                          ) : (
                            <Pill tone="slate">{t("connection.not_assigned")}</Pill>
                          )}
                        </td>
                        <td className={cx(ui.td, "font-semibold")}>
                          {row.device_name || t("connection.device_unnamed")}
                        </td>
                        <td className={cx(ui.td, "font-mono")} title={masked.tooltip}>
                          {masked.display}
                        </td>
                        <td className={ui.td}>
                          <ConnectionPill status={row.status} />
                        </td>
                        <td className={ui.td}>
                          <ApprovalPill accepted={row.accepted} />
                        </td>
                        <td className={cx(ui.td, "text-right")}>
                          {row.accepted !== "admin" && (
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {row.accepted === "pending" && (
                                <Btn size="xs" variant="success" onClick={() => onApproveInfoClient(row)}>
                                  {t("ui.connect.approve", { defaultValue: "Duyệt" })}
                                </Btn>
                              )}
                              <Btn size="xs" onClick={() => openAction(Constants.ACTION_UPDATE, row)}>
                                {t("ui.connect.move_seat", { defaultValue: "Đổi vị trí" })}
                              </Btn>
                              {/* Figma M8: bỏ "Gửi tin" cho tới khi gửi tin tới giám định làm xong (S7a) – bản cũ là nút giả */}
                              <Btn
                                size="xs"
                                variant="danger-outline"
                                onClick={() => openAction(Constants.ACTION_CONNECT_DIS, row)}
                              >
                                {t("ui.connect.disconnect_short", { defaultValue: "Ngắt" })}
                              </Btn>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}
      </Card>

      {/* Hộp thoại thao tác trên thiết bị */}
      <PanelModal
        open={openActions?.isOpen || false}
        onClose={closeAction}
        title={ACTION_TITLES[openActions?.key] || t("connection.update_data")}
        description={
          openActions?.row
            ? openActions.row.device_name || t("connection.device_unnamed")
            : undefined
        }
        closeLabel={t("common.close")}
      >
        {renderContentModal(openActions)}
      </PanelModal>

      {/* Thiết lập / đổi mã phòng */}
      <PanelModal
        open={showCreateRoom}
        onClose={handleCloseCreateRoom}
        size="xl"
        title={
          currentRoom
            ? t("ui.connect.change_room", { defaultValue: "Đổi mã phòng" })
            : t("ui.connect.setup_room", { defaultValue: "Thiết lập phòng" })
        }
        description={t("connection.server_setup")}
        closeLabel={t("common.close")}
      >
        <CreateRoomForm
          onSubmit={handleCreateRoom}
          onClose={handleCloseCreateRoom}
          existingRoom={currentRoom}
        />
      </PanelModal>

      <ConfirmModal {...modalProps} />
    </div>
  );
}
