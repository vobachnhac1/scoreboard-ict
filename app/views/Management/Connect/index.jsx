import React, { useEffect, useMemo, useState, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ArrowsRightLeftIcon, ChatBubbleLeftEllipsisIcon, CheckCircleIcon, ChevronDownIcon, ChevronRightIcon, PauseCircleIcon, XCircleIcon } from "@heroicons/react/24/outline";
import { useNavigate } from "react-router-dom";
import DisconnectForm from "./Forms/DisconnectForm";
import NotificationForm from "./Forms/NotificationForm";
import UpdateForm from "./Forms/UpdateForm";
import CreateRoomForm from "./Forms/CreateRoomForm";
import SeatCard, { ApprovalPill, ConnectionPill, sinceText } from "./components/SeatCard";
import StatusLines from "./components/StatusLines";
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
import { Btn, Card, EmptyState, Kbd, PageHeader, Pill, RowActions, WithReason, cx, ui } from "../../../components/ui";

const MAX_SEATS = 7;
const DEFAULT_SEATS = 5;
const OVERVIEW_API = "http://localhost:6789/api/overview";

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
  // Figma S7: ghế vừa rớt điện thoại { [ghế]: { device_name, device_id, at } } – máy chủ xoá kết nối khi rớt
  // nên nếu không giữ lại thì ghế chỉ hiện "Trống", không ai biết GĐ nào đang mất kết nối
  const [lostSeats, setLostSeats] = useState({});
  const [now, setNow] = useState(Date.now());
  const [phoneQuota, setPhoneQuota] = useState(null); // { connected, max } từ /api/overview
  const [expanded, setExpanded] = useState({}); // dòng đang mở chi tiết kỹ thuật { socket_id: true }
  const [qrNonce, setQrNonce] = useState(0);
  // Ngắt chủ động (Ngắt / Ngắt tất cả / Khởi động lại / đổi phòng) không phải sự cố → không báo "mất kết nối"
  const kickedRef = useRef(new Set());
  const suppressLostUntil = useRef(0);
  const navigate = useNavigate();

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
  }, [currentRoom?.room_id, qrNonce]);

  // Giới hạn điện thoại của bản quyền (license maxPhones) – hỏi lại mỗi 10 giây
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch(OVERVIEW_API)
        .then((r) => r.json())
        .then((d) => alive && d?.success && setPhoneQuota(d.data?.phones || null))
        .catch(() => {});
    load();
    const id = setInterval(load, 10000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  // Đồng hồ cho "mất kết nối N phút" (chỉ chạy khi có ghế đang rớt)
  const hasLost = Object.keys(lostSeats).length > 0;
  useEffect(() => {
    if (!hasLost) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(id);
  }, [hasLost]);

  /** Đánh dấu ngắt chủ động: bỏ qua sự kiện "mất kết nối" trong vài giây tới */
  const markIntentional = (rows) => {
    (rows || []).forEach((r) => r?.socket_id && kickedRef.current.add(r.socket_id));
    if (!rows) {
      suppressLostUntil.current = Date.now() + 6000;
      setLostSeats({});
    }
  };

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
    // Mới kết nối, chưa vào phòng: chỉ đổi nhãn hiển thị ("Chưa đăng ký" thay cho "Từ chối"),
    // giữ nguyên accepted để các thao tác Đổi vị trí / Duyệt lại không đổi hành vi
    unregistered: conn.register_status_code === "DISCONNECT" && !conn.room_id,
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
    // Máy chủ báo một giám định vừa rớt (socket đóng) → giữ lại ghế + thời điểm để báo lỗi rõ ràng
    const lost = response.data?.lost;
    if (lost && Number(lost.referrer) > 0) {
      const intentional = kickedRef.current.has(lost.socket_id) || Date.now() < suppressLostUntil.current;
      kickedRef.current.delete(lost.socket_id);
      if (!intentional) {
        const prev = data.find((d) => d.socket_id === lost.socket_id);
        if (!prev || prev.accepted === "approved" || prev.accepted === "rejected") {
          setLostSeats((m) => ({
            ...m,
            [Number(lost.referrer)]: { device_name: prev?.device_name || "", device_id: lost.device_id, at: Date.now() },
          }));
        }
      }
    }

    // Máy chủ tự trả ghế cho giám định vừa nối lại sau khi rớt mạng → bỏ cảnh báo mất kết nối của ghế đó
    const restored = response.data?.restored;
    if (restored && Number(restored.referrer) > 0) {
      setLostSeats((m) => {
        const n = { ...m };
        delete n[Number(restored.referrer)];
        return n;
      });
    }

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
      if (!s || d.accepted === "pending") return;
      // Tạm ngưng (từ chối nhưng còn kết nối, còn ghế) vẫn giữ ghế – thẻ hiện "Tạm ngưng" + Duyệt lại
      if (d.accepted === "rejected" && d.status !== "active") return;
      if (!map[s] || rank(d) > rank(map[s])) map[s] = d;
    });
    return map;
  }, [clientDevices]);

  const emptySeats = seats.filter((s) => !seatDevice[s]);
  const onlineCount = seats.filter((s) => seatDevice[s]?.status === "active").length;
  const offlineCount = seats.filter((s) => seatDevice[s] && seatDevice[s].status !== "active").length;
  // Ghế đang rớt điện thoại (máy chủ đã xoá kết nối) – hết báo khi ghế có máy trở lại
  const lostList = seats.filter((s) => !seatDevice[s] && lostSeats[s]).map((s) => ({ seat: s, ...lostSeats[s] }));
  // Một điện thoại (cùng mã máy) đang có 2 kết nối trở lên → kết nối cũ chiếm chỗ license
  const duplicates = useMemo(() => {
    const by = {};
    clientDevices.forEach((d) => {
      const id = d.rawData?.device_id;
      if (id) (by[id] = by[id] || []).push(d);
    });
    return Object.values(by).filter((l) => l.length > 1);
  }, [clientDevices]);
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
            onBeforeSubmit={(row) => markIntentional([row])}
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

  // Tạm ngưng: bỏ quyền chấm (từ chối) nhưng giữ kết nối + ghế; Duyệt lại là chấm tiếp
  const seatName = (row) => t("ui.connect.seat_short", { n: Number(row?.referrer) || "?", defaultValue: "GĐ{{n}}" });
  const handleSuspend = async (row) => {
    const ok = await showConfirm(
      t("ui.connect.confirm_suspend", {
        seat: seatName(row),
        name: row.device_name || t("connection.device_unnamed"),
        defaultValue: "{{seat}} ({{name}}) sẽ không chấm được cho tới khi bạn bấm Duyệt lại. Điện thoại vẫn giữ kết nối và vị trí.",
      }),
      {
        title: t("ui.connect.suspend_title", { seat: seatName(row), defaultValue: "Tạm ngưng {{seat}}?" }),
        confirmText: t("ui.connect.suspend", { defaultValue: "Tạm ngưng" }),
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
  const handleResume = (row) => {
    approveToSeat(row, Number(row.referrer) || null);
    handleRefresh();
  };
  const openDisconnect = (row) => openAction(Constants.ACTION_CONNECT_DIS, row);

  // Nối lại máy chủ chấm điểm (không cần xác nhận: không ngắt giám định nào)
  const handleReconnectServer = async () => {
    setLoading(true);
    try {
      await dispatch(connectSocket("admin"));
      await new Promise((resolve) => setTimeout(resolve, 500));
      if (currentRoom) {
        emitSocketEvent("REGISTER_ROOM_ADMIN", { room_id: currentRoom.room_id, uuid_desktop: currentRoom.uuid_desktop, permission: 9 });
      }
      emitSocketEvent("ADMIN_FETCH_CONN", {});
    } catch (error) {
      await showError(t("connection.reconnect_error"));
    } finally {
      setLoading(false);
    }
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
      markIntentional(null);
      setLoading(true);
      // Ngắt kết nối từng thiết bị
      clientDevices.forEach((device) => {
        // Máy chưa đăng ký chưa có room_id – vẫn ngắt được (máy chủ tự lấy phòng của bảng điểm)
        if (device.socket_id) {
          emitSocketEvent("DISCONNECT_CLIENT", {
            socket_id: device.socket_id,
            room_id: device.room_id ?? null,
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
      markIntentional(null);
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
    markIntentional(null);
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

  // ----- Figma S7a–c: mỗi sự cố một dòng "việc gì hỏng · cần làm gì" + nút xử lý; ổn hết thì không hiện -----
  const scrollToPending = () => {
    const el = document.getElementById("connect-pending-title");
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    document.getElementById(pendingDevices[0] ? `seat-${pendingDevices[0].socket_id}` : "")?.focus?.();
  };
  const statusLines = [];
  if (!socket.connected) {
    statusLines.push({
      key: "server",
      tone: "danger",
      title: t("ui.connect.err_server", { defaultValue: "Mất kết nối tới máy chủ chấm điểm" }),
      hint: t("ui.connect.err_server_hint", { defaultValue: "Điện thoại không gửi được điểm. Kiểm tra máy này còn nối mạng LAN rồi bấm Kết nối lại" }),
      actions: [{ key: "reconnect", label: t("ui.connect.reconnect_server", { defaultValue: "Kết nối lại" }), variant: "primary", disabled: loading, onClick: handleReconnectServer }],
    });
  }
  if (!currentRoom) {
    statusLines.push({
      key: "room",
      tone: "warning",
      title: t("ui.connect.no_room", { defaultValue: "Chưa thiết lập phòng" }),
      hint: t("ui.connect.err_room_hint", { defaultValue: "Giám định chưa có mã QR để vào phòng. Thiết lập phòng trước" }),
      actions: [{ key: "setup", label: t("ui.connect.setup_room", { defaultValue: "Thiết lập phòng" }), variant: socket.connected ? "primary" : "secondary", onClick: handleOpenCreateRoom }],
    });
  } else if (roomQr === null) {
    statusLines.push({
      key: "qr",
      tone: "danger",
      title: t("ui.connect.err_qr", { defaultValue: "Không tạo được mã QR của phòng" }),
      hint: t("ui.connect.err_qr_hint", { defaultValue: "Kiểm tra bản quyền còn hiệu lực rồi thử lại" }),
      actions: [
        { key: "retry", label: t("ui.connect.retry", { defaultValue: "Thử lại" }), onClick: () => setQrNonce((n) => n + 1) },
        { key: "license", label: t("ui.connect.open_license", { defaultValue: "Xem bản quyền" }), variant: "ghost", onClick: () => navigate("/license-activation") },
      ],
    });
  }
  lostList.forEach((l) => {
    const seat = t("ui.connect.seat_short", { n: l.seat, defaultValue: "GĐ{{n}}" });
    statusLines.push({
      key: `lost-${l.seat}`,
      tone: "danger",
      title: t("ui.connect.err_lost", { seat, since: sinceText(t, l.at, now), defaultValue: "{{seat}} mất kết nối {{since}}" }),
      hint: t("ui.connect.err_lost_hint", {
        name: l.device_name || t("connection.device_unnamed"),
        defaultValue: "{{name}}: kiểm tra wifi điện thoại, mở lại ứng dụng giám định và bấm Đăng ký",
      }),
      actions: [{ key: "dismiss", label: t("ui.connect.free_seat", { defaultValue: "Bỏ trống ghế" }), onClick: () => setLostSeats((m) => { const n = { ...m }; delete n[l.seat]; return n; }) }],
    });
  });
  seats.forEach((s) => {
    const d = seatDevice[s];
    if (!d || d.status === "active") return;
    const seat = t("ui.connect.seat_short", { n: s, defaultValue: "GĐ{{n}}" });
    statusLines.push({
      key: `off-${s}`,
      tone: "danger",
      title: t("ui.connect.err_offline", { seat, defaultValue: "{{seat}} mất kết nối" }),
      hint: t("ui.connect.err_lost_hint", { name: d.device_name || t("connection.device_unnamed"), defaultValue: "{{name}}: kiểm tra wifi điện thoại, mở lại ứng dụng giám định và bấm Đăng ký" }),
      actions: [{ key: "dis", label: t("ui.connect.remove_device", { defaultValue: "Gỡ khỏi ghế" }), variant: "danger-outline", onClick: () => openDisconnect(d) }],
    });
  });
  duplicates.forEach((list) => {
    const old = list.find((d) => d.status !== "active") || list[list.length - 1];
    statusLines.push({
      key: `dup-${old.socket_id}`,
      tone: "warning",
      title: t("ui.connect.err_dup", { name: list[0].device_name || t("connection.device_unnamed"), n: list.length, defaultValue: "“{{name}}” đang có {{n}} kết nối" }),
      hint: t("ui.connect.err_dup_hint", { defaultValue: "Kết nối cũ chiếm chỗ điện thoại của bản quyền. Ngắt kết nối cũ" }),
      actions: [{ key: "dis", label: t("ui.connect.disconnect_old", { defaultValue: "Ngắt kết nối cũ" }), variant: "danger-outline", onClick: () => openDisconnect(old) }],
    });
  });
  if (phoneQuota?.max != null && phoneQuota.connected >= phoneQuota.max) {
    const over = phoneQuota.connected > phoneQuota.max;
    statusLines.push({
      key: "quota",
      tone: over ? "danger" : "warning",
      title: t("ui.connect.err_quota", { used: phoneQuota.connected, max: phoneQuota.max, defaultValue: "Đã dùng {{used}}/{{max}} chỗ điện thoại của bản quyền" }),
      hint: t("ui.connect.err_quota_hint", { defaultValue: "Điện thoại mới sẽ bị từ chối. Ngắt điện thoại không dùng hoặc nâng gói bản quyền" }),
      actions: [{ key: "license", label: t("ui.connect.open_license", { defaultValue: "Xem bản quyền" }), onClick: () => navigate("/license-activation") }],
    });
  }
  if (pendingDevices.length > 0 && currentRoom) {
    statusLines.push({
      key: "pending",
      tone: "warning",
      title: t("ui.connect.err_pending", { count: pendingDevices.length, defaultValue: "{{count}} điện thoại chờ duyệt" }),
      hint: t("ui.connect.err_pending_hint", { defaultValue: "Giám định chưa chấm được cho tới khi được duyệt vào ghế" }),
      actions: [{ key: "go", label: t("ui.connect.go_pending", { defaultValue: "Xem hàng chờ" }), onClick: scrollToPending }],
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        className="!mb-0"
        eyebrow={t("ui.nav.group_play", { defaultValue: "Thi đấu" })}
        title={t("ui.connect.title", { defaultValue: "Kết nối giám định" })}
        actions={
          <>
            <Btn onClick={handleRefresh} loading={loading}>
              {loading ? t("connection.scanning") : t("ui.connect.refresh", { defaultValue: "Làm mới" })}
            </Btn>
            {/* Chuẩn ERP: nút khoá có lý do */}
            <WithReason reason={!currentRoom && !loading ? t("ui.connect.restart_disabled", "Chưa có phòng – tạo phòng trước") : null}>
              <Btn
                variant="danger-outline"
                onClick={handleRecreateConnection}
                loading={isReconnecting}
                disabled={loading || !currentRoom}
              >
                {isReconnecting ? t("connection.processing") : t("connection.restart_connection")}
              </Btn>
            </WithReason>
            <WithReason reason={clientDevices.length === 0 ? t("ui.connect.disconnect_all_disabled", "Chưa có điện thoại nào kết nối") : null}>
              <Btn variant="danger-outline" onClick={handleTurnOffAll} disabled={clientDevices.length === 0}>
                {t("ui.connect.disconnect_all", { defaultValue: "Ngắt tất cả" })}
              </Btn>
            </WithReason>
          </>
        }
      />

      <StatusLines lines={statusLines} />

      {/* Phòng + QR · Chờ duyệt (Figma M8: 2 thẻ cạnh nhau) */}
      <div className={cx("grid grid-cols-1 gap-4 empty:hidden", currentRoom && "xl:grid-cols-2")}>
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
            <div className={cx("text-sm", ui.text)}>
              {t("ui.connect.room", { defaultValue: "Phòng" })} <b className="font-mono">{currentRoom.room_id}</b>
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
            {/* Chuẩn ERP: chi tiết kỹ thuật thu gọn */}
            <details className={cx("text-xs", ui.muted)}>
              <summary className="cursor-pointer select-none">{t("ui.connect.tech_details", { defaultValue: "Chi tiết kỹ thuật" })}</summary>
              <div className="mt-1 break-all">
                {t("ui.connect.server_short", { defaultValue: "máy chủ" })}{" "}
                <span className="font-mono" title={serverIpHash.current?.tooltip}>{serverIpHash.current?.display || "—"}</span>
                {currentRoom.uuid_desktop ? (
                  <>
                    {" · "}
                    {t("ui.connect.desktop_id", { defaultValue: "mã máy" })} <span className="font-mono">{String(currentRoom.uuid_desktop).slice(0, 8)}…</span>
                  </>
                ) : null}
              </div>
            </details>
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
      ) : null}

      {/* Chờ duyệt */}
      {currentRoom && (
        <section
          aria-labelledby="connect-pending-title"
          className={cx(
            "flex flex-col gap-3 rounded-lg border bg-ws-surface p-5",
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
            const freeOpts = seats.filter((s) => !seatDevice[s]);
            const takenOpts = seats.filter((s) => seatDevice[s]);
            return (
              <div key={row.socket_id} className={cx("flex flex-wrap items-center gap-3 py-2", i > 0 && "border-t border-ws-line")}>
                <div className="min-w-[200px] flex-1 basis-[200px]">
                  <div className={cx("break-words font-medium", ui.text)}>{row.device_name || t("connection.device_unnamed")}</div>
                  {/* Chuẩn ERP: mã máy chuyển vào "Tất cả thiết bị → Chi tiết" */}
                  <div className={cx("text-xs", row.status === "active" ? ui.muted : "text-status-danger")}>
                    {row.status === "active" ? t("ui.connect.online_lc", { defaultValue: "trực tuyến" }) : t("ui.connect.lost_lc", { defaultValue: "mất kết nối" })}
                  </div>
                </div>
                {/* Ô chọn ghế + Duyệt cùng một khối (e2e tìm nút Duyệt trong khối cha của ô chọn) */}
                <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={selectId} className={cx("text-sm", ui.muted)}>
                  {t("ui.connect.assign_to", { defaultValue: "Xếp vào" })}
                </label>
                <select
                  id={selectId}
                  className={cx(ui.select, "!h-8 !w-auto min-w-[160px] max-w-[260px]")}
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
                {/* Một nút chính: chỉ dòng đầu (phím Enter) là nút chính, các dòng sau là nút phụ */}
                <Btn size="sm" variant={i === 0 ? "primary" : "secondary"} onClick={() => handleApprovePending(row)} aria-keyshortcuts={i === 0 ? "Enter" : undefined}>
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
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
          {seats.map((s) => {
            const device = seatDevice[s];
            return (
              <SeatCard
                key={s}
                seat={s}
                device={device}
                lost={lostSeats[s]}
                now={now}
                onMove={(row) => openAction(Constants.ACTION_UPDATE, row)}
                onDisconnect={openDisconnect}
                onSuspend={handleSuspend}
                onResume={handleResume}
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
              <table className={cx(ui.table, "min-w-[820px]")}>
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
                    {/* Chuẩn ERP: IP / mã máy / phiên bản → dòng chi tiết mở rộng (giữ vị trí cột cho e2e) */}
                    <th scope="col" className={ui.th}>
                      {t("ui.connect.details_col", { defaultValue: "Chi tiết" })}
                    </th>
                    <th scope="col" className={ui.th}>
                      {t("connection.connection_status")}
                    </th>
                    <th scope="col" className={ui.th}>
                      {t("connection.approval_status")}
                    </th>
                    <th scope="col" className={cx(ui.th, "sticky right-0 z-[1] text-right shadow-[-1px_0_0_var(--ws-line)]")}>
                      {t("connection.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((row, index) => {
                    const masked = maskId(row, index);
                    const rowKey = row.socket_id || String(index);
                    const open = !!expanded[rowKey];
                    const raw = row.rawData || {};
                    const notSupported = t("ui.connect.msg_not_supported", { defaultValue: "Ứng dụng giám định chưa nhận được tin nhắn" });
                    return (
                      <React.Fragment key={rowKey}>
                      <tr className={ui.tr}>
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
                        <td className={cx(ui.td, "max-w-[280px] break-words font-semibold 2xl:max-w-[420px]")}>
                          {row.device_name || t("connection.device_unnamed")}
                        </td>
                        <td className={ui.td}>
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[13px] font-medium text-ws-primary hover:bg-ws-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary"
                            aria-expanded={open}
                            aria-controls={`connect-detail-${rowKey}`}
                            onClick={() => setExpanded((m) => ({ ...m, [rowKey]: !m[rowKey] }))}
                          >
                            {open ? <ChevronDownIcon className="h-4 w-4" aria-hidden="true" /> : <ChevronRightIcon className="h-4 w-4" aria-hidden="true" />}
                            {open ? t("ui.connect.hide", { defaultValue: "Ẩn" }) : t("ui.connect.show", { defaultValue: "Xem" })}
                          </button>
                        </td>
                        <td className={ui.td}>
                          <ConnectionPill status={row.status} />
                        </td>
                        <td className={ui.td}>
                          <ApprovalPill accepted={row.unregistered ? "unregistered" : row.accepted} />
                        </td>
                        {/* Cột thao tác ghim bên phải – không bị đẩy khuất khi bảng cuộn ngang */}
                        <td className={cx(ui.td, "sticky right-0 bg-ws-surface text-right shadow-[-1px_0_0_var(--ws-line)]")}>
                          {row.accepted !== "admin" && (
                            // Chuẩn ERP: thao tác có nhãn + icon; Ngắt màu đỏ (hộp xác nhận ở DisconnectForm); Tạm ngưng có xác nhận
                            <RowActions
                              max={2}
                              actions={[
                                row.accepted === "pending" && { key: "approve", label: t("ui.connect.approve", { defaultValue: "Duyệt" }), icon: CheckCircleIcon, onClick: () => onApproveInfoClient(row) },
                                row.accepted === "rejected" && row.status === "active" && { key: "resume", label: t("ui.connect.resume", { defaultValue: "Duyệt lại" }), icon: CheckCircleIcon, onClick: () => handleResume(row) },
                                { key: "move", label: t("ui.connect.move_seat", { defaultValue: "Đổi vị trí" }), icon: ArrowsRightLeftIcon, onClick: () => openAction(Constants.ACTION_UPDATE, row) },
                                row.accepted === "approved" && { key: "suspend", label: t("ui.connect.suspend", { defaultValue: "Tạm ngưng" }), icon: PauseCircleIcon, onClick: () => handleSuspend(row) },
                                // Figma S7a: gửi tin tới giám định – máy chủ/ứng dụng giám định chưa hỗ trợ → khoá có lý do
                                { key: "msg", label: t("ui.connect.send_msg", { defaultValue: "Gửi tin" }), icon: ChatBubbleLeftEllipsisIcon, disabled: true, disabledReason: notSupported },
                                { key: "disconnect", label: t("ui.connect.disconnect_short", { defaultValue: "Ngắt" }), icon: XCircleIcon, danger: true, onClick: () => openDisconnect(row) },
                              ]}
                            />
                          )}
                        </td>
                      </tr>
                      {open && (
                        <tr id={`connect-detail-${rowKey}`} className="bg-ws-subtle">
                          <td colSpan={7} className="px-3 py-2.5">
                            <dl className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-x-6 gap-y-1.5 text-xs">
                              {[
                                [t("ui.connect.ip", { defaultValue: "Địa chỉ IP" }), <span key="ip" title={masked.tooltip}>{masked.display}</span>],
                                [t("connection.device_id"), raw.device_id || "—"],
                                [t("ui.connect.socket_id", { defaultValue: "Phiên kết nối" }), row.socket_id || "—"],
                                [t("ui.connect.app_version", { defaultValue: "Phiên bản ứng dụng" }), raw.app_version || raw.version || t("ui.connect.not_reported", { defaultValue: "Chưa gửi" })],
                              ].map(([k, v]) => (
                                <div key={k} className="flex min-w-0 gap-2">
                                  <dt className={cx("shrink-0", ui.muted)}>{k}</dt>
                                  <dd className={cx("min-w-0 break-all font-mono", ui.text)}>{v}</dd>
                                </div>
                              ))}
                            </dl>
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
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
