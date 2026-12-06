import React, { useState, useEffect, useRef } from "react";
import { performanceRound } from "../../utils/matchRound"; // QUYEN_INFO.stage
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import ManualScoreForm from "./Forms/ManualScoreForm";
import ConnectionManagerModal from "./components/ConnectionManagerModal";
import {
  PerformanceHeader,
  PerformanceInfoStrip,
  QuyenJudgeRow,
  PerformanceTotalColumn,
  perfJudges,
  PerformanceControls,
  PerformanceJudgeFooter,
  PerformanceActivity,
  usePerformanceLog,
  nextStepHint,
} from "./shared/PerformanceBoard";
import { ScoreboardFrame, getScoreboardBackground } from "../../components/scoreboard";
import MatchListModal from "../../components/MatchListModal";
import axios from "axios";
import useConfirmModal from "../../hooks/useConfirmModal";
import ConfirmModal from "../../components/ConfirmModal";
import {
  useSocketEvent,
  emitSocketEvent,
} from "../../config/hooks/useSocketEvents";
import { MSG_TP_CLIENT } from "../../common/Constants";
import { useSelector, useDispatch } from "react-redux";
import {
  connectSocket,
  disconnectSocket,
} from "../../config/redux/reducers/socket-reducer";
import { initSocket as initSocketUtil } from "../../utils/socketUtils";
import IpMasker from "../../common/IpMasker";
import { socketClient } from "../../config/routes";

/** Làm tròn điểm 2 chữ số thập phân */
const roundScore = (v) => Math.round((Number(v) || 0) * 100) / 100;

/** Chờ 1 phản hồi RES_ROOM_ADMIN theo path (null nếu hết thời gian) */
const waitAdminReply = (path, timeout = 3000) =>
  new Promise((resolve) => {
    const handler = (res) => {
      if (res?.path !== path) return;
      clearTimeout(timer);
      socketClient.off("RES_ROOM_ADMIN", handler);
      resolve(res);
    };
    const timer = setTimeout(() => {
      socketClient.off("RES_ROOM_ADMIN", handler);
      resolve(null);
    }, timeout);
    socketClient.on("RES_ROOM_ADMIN", handler);
  });

// Audio variables
let bellAudio = null;
let victoryAudio = null;
let globalSoundEnabled = true;

const initBellAudio = () => {
  if (!bellAudio) {
    bellAudio = new Audio("/assets/rengreng.wav");
    bellAudio.volume = 1.0;
    bellAudio.load();
  }
};

const initVictoryAudio = () => {
  if (!victoryAudio) {
    victoryAudio = new Audio("/assets/sounds/victory.mp3");
    victoryAudio.volume = 0.8;
    victoryAudio.load();
  }
};

const stopAllAudios = () => {
  try {
    if (bellAudio && !bellAudio.paused) {
      bellAudio.pause();
      bellAudio.currentTime = 0;
    }
    if (victoryAudio && !victoryAudio.paused) {
      victoryAudio.pause();
      victoryAudio.currentTime = 0;
    }
  } catch (error) {
    console.warn("Lỗi khi dừng audio:", error);
  }
};

/** Dấu vân điểm của lượt (GĐ1–7 + tổng) để biết còn điểm chưa lưu (Figma bước 7) */
const scoreSig = (sc = {}) =>
  JSON.stringify([1, 2, 3, 4, 5, 6, 7].map((i) => Number(sc?.[`judge${i}`]) || 0).concat(Number(sc?.total) || 0));
const sigHasScore = (sig) => JSON.parse(sig).some((v) => v > 0);

export default function BangDiemQuyen() {
  const { t } = useTranslation();
  const {
    modalProps,
    showConfirm,
    showAlert,
    showWarning,
    showError,
    showSuccess,
    showDanger,
  } = useConfirmModal();
  const socket = useSelector((state) => state.socket);
  const dispatch = useDispatch();

  // Audio play functions inside component to use t()
  const playBell = React.useCallback(() => {
    if (!globalSoundEnabled) return;
    try {
      stopAllAudios();
      if (!bellAudio) initBellAudio();
      bellAudio.currentTime = 0;
      bellAudio.play().catch((error) => {
        console.warn(t("scoreboard.quyen.audio_play_error", { name: "bell" }), error.message);
      });
    } catch (error) {
      console.error(t("scoreboard.quyen.audio_error", { name: "bell" }), error);
    }
  }, [t]);

  const playVictory = React.useCallback(() => {
    if (!globalSoundEnabled) return;
    try {
      stopAllAudios();
      if (!victoryAudio) initVictoryAudio();
      victoryAudio.currentTime = 0;
      victoryAudio.play().catch((error) => {
        console.warn(t("scoreboard.quyen.audio_play_error", { name: "victory" }), error.message);
      });
    } catch (error) {
      console.error(t("scoreboard.quyen.audio_error", { name: "victory" }), error);
    }
  }, [t]);

  const location = useLocation();
  const navigate = useNavigate();

  // Figma Quy trình – Một lượt (bước 1–7): khung Thao tác + hỏi trước khi bỏ điểm chưa lưu
  const perfLog = usePerformanceLog();
  const savedSigRef = useRef(scoreSig(location.state?.matchData?.scores));
  const savedFinRef = useRef(location.state?.matchData?.match_status === "FIN");
  const [calcSig, setCalcSig] = useState(null);
  const scoreDirty = () => {
    const sig = scoreSig(scoresRef.current);
    return sig !== savedSigRef.current && sigHasScore(sig);
  };
  const confirmDiscard = (title, confirmText) => {
    const code = matchDataRef.current?.match_no ?? "";
    const total = scoresRef.current?.total;
    return showDanger(
      t("ui.perf.discard_msg", {
        defaultValue: "Lượt {{code}} có điểm chưa lưu{{total}}. Chuyển đi sẽ bỏ các điểm này. Bấm Huỷ rồi 4 · Lưu kết quả để giữ lại.",
        code,
        total: Number(total) > 0 ? ` (tổng ${total})` : "",
      }),
      { title, confirmText: confirmText || t("ui.perf.discard_btn", "Bỏ điểm, chuyển lượt"), cancelText: t("common.cancel", "Huỷ") },
    );
  };

  // Chuyển matchData sang state để tự động cập nhật khi location thay đổi
  const [matchData, setMatchData] = useState(location.state?.matchData || {});
  const matchDataRef = useRef(location.state?.matchData || {});
  const [configSystem, setConfigSystem] = useState(
    location.state?.matchData?.config_system || {},
  );
  const returnUrl = location.state?.returnUrl || "/management/competition-data";

  // Nền bảng điểm từ cấu hình (bg_quyen_*)
  const backgroundStyle = getScoreboardBackground(configSystem || {}, "quyen", "#1e3a8a");
  // Cập nhật matchData khi location.state thay đổi
  useEffect(() => {
    if (location.state?.matchData) {
      setMatchData(location.state.matchData);
      // Figma bước 7: mốc "đã lưu" của lượt vừa mở; nhật ký thao tác làm mới theo lượt
      savedSigRef.current = scoreSig(location.state.matchData.scores);
      savedFinRef.current = location.state.matchData.match_status === "FIN";
      setCalcSig(null);
      perfLog.clear();
      matchDataRef.current = location.state?.matchData;
      setConfigSystem(location.state.matchData.config_system || {});
    }
  }, [location.state]);

  const extractCompetitionIdFromUrl = (url) => {
    // URL format: /management/competition-data/:id
    const match = url.match(/\/management\/competition-data\/(\d+)/);
    return match ? match[1] : null;
  };

  // State cho logos
  const [lsLogo, setLsLogo] = useState([]);
  const [openModal, setOpenModal] = useState(false);
  const [showAthletes, setShowAthletes] = useState(true);
  const [showActionButtons, setShowActionButtons] = useState(true);

  // Chuyển scores sang useRef để tránh stale closure
  const scoresRef = useRef({});
  const [, forceUpdate] = useState({});
  const [scoresVersion, setScoresVersion] = useState(0); // Track scores changes for secondary display

  // Helper function để update scores và trigger re-render
  const setScores = (newScores) => {
    scoresRef.current = newScores;
    // chuyển text -> number
    Object.keys(scoresRef.current).forEach((key) => {
      if (key.includes("judge")) {
        scoresRef.current[key] = Number(scoresRef.current[key]);
      }
    });
    forceUpdate({}); // Trigger re-render
    setScoresVersion((prev) => prev + 1); // Trigger secondary display update
  };

  // Getter để dễ sử dụng
  const scores = scoresRef.current;

  // Giờ nhận và nguồn của từng điểm (biên bản lượt R11): scores.meta.judgeN = { at, src: 'phone' | 'manual' }
  const stampMeta = (prev, next, src) => {
    const meta = { ...(prev?.meta || {}) };
    const at = new Date().toISOString();
    for (let i = 1; i <= 7; i++) {
      const k = `judge${i}`;
      if (next[k] === undefined || next[k] === null || next[k] === "") continue;
      if (Number(next[k]) !== Number(prev?.[k] || 0) || (!meta[k] && Number(next[k]) > 0)) meta[k] = { at, src };
    }
    return meta;
  };

  // Waiting overlay states
  const [showWaiting, setShowWaiting] = useState(false);
  const [receivedJudges, setReceivedJudges] = useState([]);

  // Connection manager states
  const [showConnectionModal, setShowConnectionModal] = useState(false);
  const [referrerDevices, setReferrerDevices] = useState([]);

  // Match list modal states
  const [showMatchListModal, setShowMatchListModal] = useState(false);
  const [matchesList, setMatchesList] = useState([]);

  // Secondary display popup state (F2 hotkey)
  const [showSecondaryDisplay, setShowSecondaryDisplay] = useState(false);

  // Timer states
  const isTimerRunning = useRef(false);
  const [timerRunning, setTimerRunning] = useState(false); // để nhãn BẮT ĐẦU/DỪNG đổi theo trạng thái
  // Figma M19: đồng hồ lượt đang chạy → hỏi lại khi đóng cửa sổ
  useEffect(() => {
    if (!window.electron?.setCloseGuard) return undefined;
    window.electron.setCloseGuard(
      timerRunning
        ? {
          key: "board",
          active: true,
          title: "Lượt Quyền đang thi. Thoát phần mềm?",
          detail: "Đồng hồ lượt đang chạy. Nếu thoát, lượt đang thi sẽ dừng giữa chừng.",
        }
        : null,
    );
    return () => window.electron.setCloseGuard(null);
  }, [timerRunning]);
  const timerInterval = useRef(null);
  const [elapsedTime, setElapsedTime] = useState(0); // in seconds

  // Tham chiếu tới các hàm mới nhất cho trình nghe phím tắt
  const handlersRef = useRef({});

  // Room management state
  const [currentRoom, setCurrentRoom] = useState(null);

  // Hàm khởi tạo socket connection (sử dụng socketUtils)
  const initSocket = async (forceReConnection = false) => {
    // Sử dụng utility function để init socket
    const connected = await initSocketUtil({
      dispatch,
      connectSocket,
      socket,
      role: "admin",
      onSuccess: () => {
        console.log(" Socket initialized successfully in BangDiemQuyen");
      },
      onError: (error) => {
        console.error(" Socket initialization failed:", error);
        showError(t("scoreboard.quyen.socket_init_error"));
      },
      forceReConnection: forceReConnection,
      disconnectSocket: disconnectSocket,
    });

    // Nếu kết nối thành công, thực hiện post-connection logic
    if (connected) {
      try {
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
            emitSocketEvent("REGISTER_ROOM_ADMIN", {
              room_id: roomData.room_id,
              uuid_desktop: roomData.uuid_desktop,
              permission: 9,
            });
          } catch (error) {
            console.error("Error loading saved room:", error);
          }
        } else {
          // Chưa có room
          console.log("No saved room found");
        }
      } catch (error) {
        console.error("Error in post-connection logic:", error);
      }
    }
  };

  // Lắng nghe response từ server khi fetch danh sách thiết bị
  const serverIpHash = useRef();
  useSocketEvent("RES_ROOM_ADMIN", (response) => {
    console.log("Receive from server RES_ROOM_ADMIN:", response);
    if (response.path === "ADMIN_FETCH_CONN" && response.status === 200) {
      const devices = Object.values(response.data.ls_conn);

      // Tìm admin_ip từ item có register_status_code === "ADMIN"
      const adminItem = devices.find(
        (ele) => ele?.register_status_code === "ADMIN",
      );
      const serverIp = adminItem?.admin_ip || "N/A";
      serverIpHash.current = IpMasker.mask(serverIp, "hash", 999, "Server");

      // Transform server data to match our device format
      const transformedDevices = devices
        .filter(
          (device) =>
            device.register_status_code !== "ADMIN" ||
            device?.client_ip != "::1",
        ) // Only judge devices
        .map((device, index) => ({
          referrer: device.referrer,
          device_name: device.device_name,
          device_ip: device.client_ip || "N/A",
          server_ip: serverIp, // Thêm server IP
          server_ip_hash: serverIpHash.current, // Thêm server IP hash
          connected: device.connect_status_code === "CONNECTED", // 1 = active, 0 = inactive
          socket_id: device.socket_id,
          room_id: device.room_id,
          ready:
            device.referrer != 0 && device.register_status_code === "CONNECTED",
        }));

      setReferrerDevices(transformedDevices);
    }
  });

  // Fetch devices khi mở Connection Manager Modal
  useEffect(() => {
    if (showConnectionModal) {
      console.log("Connection Manager Modal opened, fetching devices...");
      handleRefreshDevices();
    }
  }, [showConnectionModal]);

  // Khởi tạo socket khi component mount
  useEffect(() => {
    initSocket();
    fetchLogos();
  }, []); // Chỉ chạy 1 lần khi mount

  // F2 / nút "Màn hình phụ" - Bật/tắt cửa sổ màn hình phụ (Electron)
  const toggleSecondaryDisplay = async () => {
    const openSecondary = async () => {
      // Mở cửa sổ mới
      if (window.electron && window.electron.openSecondaryDisplay) {
        const dataToSend = {
          scores: scoresRef.current,
          configSystem: configSystem,
          matchData: matchDataRef.current,
          screenType: "quyen",
          so_giam_dinh: configSystem.so_giam_dinh,
        };
        console.log(" Sending data to secondary display:", dataToSend);
        const result = await window.electron.openSecondaryDisplay(dataToSend);
        console.log("🖥️ Secondary display opened:", result);
        setShowSecondaryDisplay(true);
      }
    };
    if (!showSecondaryDisplay) {
      await openSecondary();
    } else {
      // Đóng cửa sổ
      if (window.electron && window.electron.closeSecondaryDisplay) {
        const result = await window.electron.closeSecondaryDisplay();
        console.log("🖥️ Secondary display closed:", result);
        if (result && result.success === false) {
          // Cửa sổ phụ đã bị đóng bằng chuột → bấm F2 mở lại ngay (không phải bấm 2 lần)
          await openSecondary();
        } else {
          setShowSecondaryDisplay(false);
        }
      }
    }
  };

  // Update secondary display when scores change
  useEffect(() => {
    if (
      showSecondaryDisplay &&
      window.electron &&
      window.electron.updateSecondaryDisplay
    ) {
      const dataToUpdate = {
        scores: scoresRef.current, // Bao gồm cả total và hidden (maxIndex, minIndex)
        configSystem: configSystem,
        matchData: matchDataRef.current,
        screenType: "quyen",
        so_giam_dinh: configSystem.so_giam_dinh,
      };
      console.log("🔄 [Quyen] Updating secondary display:", dataToUpdate);
      console.log("🔄 [Quyen] scores.total:", scoresRef.current?.total);
      console.log("🔄 [Quyen] scores.hidden:", scoresRef.current?.hidden);
      window.electron.updateSecondaryDisplay(dataToUpdate);
    }
  }, [scoresVersion, showSecondaryDisplay, configSystem]);

  // Cập nhật khi chuyển trận (matchData.match_id thay đổi)
  useEffect(() => {
    console.log("Match changed, updating scores and info...");

    // Reset timer khi chuyển trận
    resetTimer();

    // set score nếu no empty
    if (
      matchDataRef.current.scores &&
      Object.keys(matchDataRef.current.scores).length > 0
    ) {
      setScores({ ...matchDataRef.current.scores });
    } else {
      console.log("Clearing scores");
      clearScore();
    }

    // Emit thông tin trận đấu mới
    emitSocketEvent("QUYEN_INFO", {
      discipline: "QUYEN", // app giám định tự mở đúng bảng chấm
      match_id: matchDataRef.current.match_id,
      ten_giai_dau: matchDataRef.current.ten_giai_dau,
      ten_mon_thi: matchDataRef.current.ten_mon_thi,
      match_name: matchDataRef.current.match_name,
      team_name: matchDataRef.current.team_name,
      // mới, tuỳ chọn: vòng đọc từ nội dung thi (vd. "Chung kết"); không có thì null
      stage: performanceRound(matchDataRef.current.match_name)?.name || null,
    });

    // lấy danh sách mới
    emitSocketEvent("ADMIN_FETCH_CONN", {});
  }, [matchDataRef.current.match_id]); // Chạy lại khi match_id thay đổi

  // Khởi tạo room khi component mount
  useEffect(() => {
    const savedRoom = localStorage.getItem("admin_room");
    if (savedRoom) {
      const roomData = JSON.parse(savedRoom);
      setCurrentRoom(roomData);
    }

    // Phím tắt dùng handlersRef để luôn gọi hàm mới nhất (tránh closure cũ):
    // Esc: quay lại | Space: bắt đầu/dừng | F1: kết nối giám định | F2: màn hình phụ
    // F3: ẩn/hiện thanh điều khiển | F4: ẩn/hiện VĐV | F5: làm mới (hỏi xác nhận)
    // F6 / F7: danh sách lượt thi | F10: mở/đóng chấm điểm
    const handleKeyPress = (e) => {
      const h = handlersRef.current;
      if (e.key === "Escape") {
        e.preventDefault();
        h.handleBack();
      } else if (e.key === "F10") {
        e.preventDefault();
        setShowWaiting((prev) => !prev);
      } else if (e.key === "F6" || e.key === "F7") {
        e.preventDefault();
        // Figma A5: F6 vừa mở vừa đóng Danh sách lượt (F7 giữ để tương thích)
        if (e.key === "F6" && h.matchListOpen) {
          setShowMatchListModal(false);
        } else {
          h.fetchMatchesList();
          setShowMatchListModal(true);
        }
      } else if (e.key === "F1") {
        e.preventDefault();
        setShowConnectionModal((prev) => !prev);
      } else if (e.key === "F2") {
        e.preventDefault();
        h.toggleSecondaryDisplay();
      } else if (e.key === "F5") {
        e.preventDefault();
        h.handleRefresh();
      } else if (e.key === "F4") {
        e.preventDefault();
        setShowAthletes((prev) => !prev);
      } else if (e.key === "F3") {
        e.preventDefault();
        setShowActionButtons((prev) => !prev);
      } else if (e.key === " ") {
        // Không chiếm phím Space khi đang gõ trong ô nhập
        const tag = (e.target?.tagName || "").toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select" || e.target?.isContentEditable) return;
        e.preventDefault();
        h.startTimer();
      }
    };

    window.addEventListener("keydown", handleKeyPress);
    return () => window.removeEventListener("keydown", handleKeyPress);
  }, []);

  useEffect(() => {
    // kiểm tra empty object matchData.scores
    if (
      matchData.scores &&
      Object.keys(matchDataRef.current.scores).length > 0
    ) {
      setScores({ ...matchDataRef.current.scores });
    } else {
      clearScore();
    }
  }, [matchDataRef.current.scores]);

  // Track received scores for waiting overlay
  useEffect(() => {
    if (!matchDataRef.current.scores) return;

    // Check which judges have submitted scores
    const judges = [];
    if (matchDataRef.current.scores.judge1 > 0) judges.push(1);
    if (matchDataRef.current.scores.judge2 > 0) judges.push(2);
    if (matchDataRef.current.scores.judge3 > 0) judges.push(3);

    if (configSystem.so_giam_dinh === 5) {
      if (matchDataRef.current.scores.judge4 > 0) judges.push(4);
      if (matchDataRef.current.scores.judge5 > 0) judges.push(5);
    }

    setReceivedJudges(judges);

    // Auto hide overlay when all scores received
    if (judges.length === configSystem.so_giam_dinh && showWaiting) {
      setTimeout(() => {
        setShowWaiting(false);
      }, 1500); // Wait 1.5s before hiding
    }
  }, [matchDataRef.current.scores, configSystem.so_giam_dinh, showWaiting]);

  // clear điểm hiện tại
  const clearScore = () => {
    if (configSystem.so_giam_dinh == 3) {
      setScores({
        judge1: 0,
        judge2: 0,
        judge3: 0,
        total: 0,
      });
    } else if (configSystem.so_giam_dinh == 5) {
      setScores({
        judge1: 0,
        judge2: 0,
        judge3: 0,
        judge4: 0,
        judge5: 0,
        total: 0,
      });
    }

    // Show waiting overlay and reset received judges
    setShowWaiting(false);
    setReceivedJudges([]);
  };

  // Fetch logos từ API
  const fetchLogos = async () => {
    try {
      const response = await axios.get(
        "http://localhost:6789/api/config/logos",
      );
      if (response.data.success) {
        setLsLogo(response.data.data || []);
      }
    } catch (error) {
      console.error("Lỗi khi lấy danh sách logos:", error);
      // API lỗi: để trống, header tự dùng logo DigiSports mặc định
      setLsLogo([]);
    }
  };

  // Connection Manager Handlers
  const handleReconnect = async (device) => {
    console.log(`Reconnecting to Judge ${device.referrer}...`);
    try {
      // Emit reconnect event – chờ máy chủ xác nhận (RES_ROOM_ADMIN path RECONNECT_CLIENT)
      const replyPromise = waitAdminReply("RECONNECT_CLIENT");
      emitSocketEvent("RECONNECT_CLIENT", {
        socket_id: device.socket_id,
        room_id: device.room_id,
        referrer: device.referrer,
      });
      const reply = await replyPromise;
      if (!reply || reply.status !== 200) {
        showError(
          `${t("scoreboard.quyen.reconnect_judge_error", { number: device.referrer })}` +
          (reply?.message ? `: ${reply.message}` : ""),
        );
        handleRefreshDevices();
        return;
      }

      showSuccess(
        t("scoreboard.quyen.reconnect_judge_success", { number: device.referrer }),
      );

      // Refresh device list để cập nhật trạng thái
      handleRefreshDevices();
    } catch (error) {
      console.error("Reconnect error:", error);
      showError(t("scoreboard.quyen.reconnect_judge_error", { number: device.referrer }));
    }
  };

  const handleDisconnect = async (device) => {
    console.log(`Disconnecting Judge ${device.referrer}...`);
    try {
      // Emit disconnect event
      emitSocketEvent("DISCONNECT_CLIENT", {
        socket_id: device.socket_id,
        room_id: device.room_id,
      });

      await new Promise((resolve) => setTimeout(resolve, 500));

      showSuccess(t("scoreboard.quyen.disconnect_judge_success", { number: device.referrer }));

      // Update local state immediately
      setReferrerDevices((prev) =>
        prev.map((d) =>
          d.referrer === device.referrer ? { ...d, connected: false } : d,
        ),
      );
    } catch (error) {
      console.error("Disconnect error:", error);
      showError(t("scoreboard.quyen.disconnect_judge_error", { number: device.referrer }));
    }
  };

  const handleRefreshDevices = () => {
    console.log("Refreshing device list...");
    // Emit event để fetch danh sách thiết bị từ server
    emitSocketEvent("ADMIN_FETCH_CONN", {});
    // showSuccess("Đang làm mới danh sách thiết bị...");
  };

  // Mở / đóng chấm điểm (nút): phát chuông khi mở
  const toggleScoring = () => {
    if (!showWaiting) playBell();
    setShowWaiting((prev) => !prev);
  };

  // Làm mới (F5 / nút): hỏi xác nhận rồi đặt lại đồng hồ + xoá điểm
  const handleRefresh = async () => {
    const confirmed = await showConfirm(
      t("ui.quyen.confirm_refresh_message", "Đặt lại đồng hồ về 00:00 và xoá toàn bộ điểm giám định của lượt này?"),
      {
        title: t("ui.quyen.confirm_refresh_title", "Làm mới lượt thi"),
        confirmText: t("common.refresh"),
        cancelText: t("common.cancel"),
      },
    );
    if (confirmed) {
      resetTimer();
      clearScore();
      setCalcSig(null);
      perfLog.add(t("ui.perf.log_refresh", "Làm mới lượt (F5) · đặt lại đồng hồ, xoá điểm"));
    }
  };

  // Thực hiện quay lại
  const handleBack = async () => {
    if (scoreDirty()) {
      const total = scoresRef.current?.total;
      const ok = await showDanger(
        t("ui.perf.discard_back_msg", {
          defaultValue: "Bạn có chắc chắn muốn thoát? Lượt {{code}} có điểm chưa lưu{{total}} – thoát sẽ bỏ các điểm này.",
          code: matchDataRef.current?.match_no ?? "",
          total: Number(total) > 0 ? ` (tổng ${total})` : "",
        }),
        { title: t("ui.perf.discard_back_title", "Thoát bảng điểm?"), confirmText: t("ui.perf.discard_back_btn", "Bỏ điểm, thoát"), cancelText: t("common.cancel", "Hủy") },
      );
      if (ok) navigate(returnUrl);
      return;
    }
    // hỏi người dùng có muốn quay lại không
    // const isConfirmed = window.confirm("Bạn có chắc chắn muốn quay lại không?");
    // if (isConfirmed) {
    //   navigate(returnUrl);
    // }
    const confirmed = await showConfirm(
      t("scoreboard.doikhang.confirm_exit"),
      {
        title: t("scoreboard.doikhang.confirm_title"),
        confirmText: t('common.confirm'),
        cancelText: t('common.cancel'),
      },
    );
    if (confirmed) {
      navigate(returnUrl);
    }
  };

  // Thực hiện tính toán
  const handleCaculator = (currentScores = null) => {
    // Sử dụng currentScores nếu được truyền vào, nếu không thì dùng state scores
    const scoresToCalculate = currentScores || scoresRef.current;

    // Loại bỏ total và hidden để chỉ lấy điểm giám định
    const { total, hidden, meta, ...judgeScores } = scoresToCalculate || {};
    const keepMeta = meta ? { meta } : {};
    // Chưa có giám định nào chấm → báo rõ (trước đây GĐ1 = 0 là im lặng không tính)
    if (!Object.keys(judgeScores).some((k) => k.startsWith("judge") && Number(judgeScores[k]) > 0)) {
      showAlert(t("ui.quyen.no_scores_to_calculate", "Chưa có điểm giám định nào để tính."));
      return;
    }

    if (configSystem.so_giam_dinh == 3) {
      const calculatedTotal =
        Number(judgeScores.judge1 || 0) +
        Number(judgeScores.judge2 || 0) +
        Number(judgeScores.judge3 || 0);
      // Làm tròn 2 chữ số (tránh hiển thị lỗi số thực kiểu 25.200000000000003)
      const newScores = { ...judgeScores, total: roundScore(calculatedTotal), ...keepMeta };
      setScores(newScores);
      return newScores;
    } else if (configSystem.so_giam_dinh == 5) {
      const scoresArray = Object.values(judgeScores)
        .filter((score) => Number(score) !== 0)
        .sort((a, b) => Number(a) - Number(b));

      const calculatedTotal =
        scoresArray.length >= 3
          ? scoresArray
            .slice(1, -1)
            .reduce((acc, score) => Number(acc) + Number(score), 0)
          : 0;

      let selectedMaxIndex = -1;
      let selectedMinIndex = -1;
      const maxScore = Math.max(...scoresArray);
      const minScore = Math.min(...scoresArray);
      const hasNonZeroScores = scoresArray.some((s) => s > 0);

      if (hasNonZeroScores) {
        // Vị trí trả về là VỊ TRÍ GIÁM ĐỊNH (0 = GĐ1 … 4 = GĐ5) để bảng điểm,
        // màn hình phụ và báo cáo gạch đúng ô (trước đây lấy theo mảng đã sắp xếp).
        const judgeOrdered = Array.from({ length: 5 }, (_, i) =>
          Number(judgeScores[`judge${i + 1}`]) || 0,
        );
        // Tìm tất cả các index có điểm cao nhất
        const maxIndices = judgeOrdered
          .map((score, idx) => ({ score: Number(score), idx }))
          .filter((item) => item.score === Number(maxScore))
          .map((item) => item.idx);

        // Tìm tất cả các index có điểm thấp nhất
        const minIndices = judgeOrdered
          .map((score, idx) => ({ score: Number(score), idx }))
          .filter((item) => item.score === Number(minScore) && item.score > 0)
          .map((item) => item.idx);

        // Random chọn 1 index từ danh sách điểm cao nhất
        if (maxIndices.length > 0) {
          selectedMaxIndex =
            maxIndices.length > 1
              ? maxIndices[Math.floor(Math.random() * maxIndices.length)]
              : maxIndices[0];
        }

        // Random chọn 1 index từ danh sách điểm thấp nhất
        if (minIndices.length > 0) {
          // Không trùng với ô đã chọn là cao nhất (khi nhiều GĐ bằng điểm nhau)
          const minPool =
            minIndices.length > 1
              ? minIndices.filter((idx) => idx !== selectedMaxIndex)
              : minIndices;
          selectedMinIndex =
            minPool.length > 1
              ? minPool[Math.floor(Math.random() * minPool.length)]
              : minPool[0];
        }
      }
      const newScores = {
        ...judgeScores,
        total: roundScore(calculatedTotal),
        hidden: { maxIndex: selectedMaxIndex, minIndex: selectedMinIndex },
        ...keepMeta,
      };
      setScores(newScores);
      return newScores;
    }
  };

  // Thực hiện đến căp thi tiếp
  const nextMatch = async () => {
    if (scoreDirty() && !(await confirmDiscard(t("ui.perf.discard_next_title", "Chuyển sang lượt sau?")))) return;
    try {
      const competitionId =
        matchDataRef.current.competition_dk_id ||
        extractCompetitionIdFromUrl(returnUrl);
      if (!competitionId) {
        await showError(
          t("scoreboard.quyen.competition_not_found"),
        );
        navigate(returnUrl);
        return;
      }
      /// LẤY DANH SÁCH TỪ competition-match-team
      const matchesResponse = await axios.get(
        `http://localhost:6789/api/competition-match-team/by-dk/${competitionId}`,
      );
      const matches = matchesResponse.data.success
        ? matchesResponse.data.data
        : [];
      // Tìm trận tiếp theo: rơw_index = matchData.row_index + matchData.athletes.length
      const index = matches.findIndex(
        (m) => m.id === matchDataRef.current.match_id,
      );
      const nextMatch = matches[index + 1];
      if (!nextMatch) {
        await showAlert(t("scoreboard.quyen.no_more_matches"));
        return;
      }
      const nextMatchData = {
        ...matchDataRef.current,
        match_id: nextMatch.id, // match_id của trận tiếp theo
        match_no: nextMatch.match_no,
        match_name: nextMatch.match_name,
        team_name: nextMatch.team_name,
        match_type: nextMatch.match_type,
        athletes: nextMatch.athletes,
        match_status: nextMatch.match_status,
        config_system: configSystem,
        row_index: nextMatch.row_index,
        scores: nextMatch.scores || {},
        referrers: nextMatch.referrers || [],
      };
      navigate("/bang-diem/quyen", {
        state: {
          matchData: nextMatchData,
          returnUrl: returnUrl,
        },
        replace: true, // Replace để không tạo history entry mới
      });
    } catch (error) {
      console.error(" Lỗi khi chuyển trận:", error);
      await showError(
        `${t("scoreboard.quyen.switch_next_match_error")}: ` +
        (error.response?.data?.message || error.message),
      );
    }
  };

  // Thục hiện đến trận trước
  const previousMatch = async () => {
    if (scoreDirty() && !(await confirmDiscard(t("ui.perf.discard_prev_title", "Về lượt trước?")))) return;
    try {
      const competitionId =
        matchDataRef.current.competition_dk_id ||
        extractCompetitionIdFromUrl(returnUrl);
      if (!competitionId) {
        await showError(
          t("scoreboard.quyen.competition_not_found"),
        );
        navigate(returnUrl);
        return;
      }
      const matchesResponse = await axios.get(
        `http://localhost:6789/api/competition-match-team/by-dk/${competitionId}`,
      );
      const matches = matchesResponse.data.success
        ? matchesResponse.data.data
        : [];
      // lất vị trí của trận trước matches lấy theo id hiện tại -> lấy
      const index = matches.findIndex(
        (m) => m.id === matchDataRef.current.match_id,
      );
      const previousMatch = matches[index - 1];
      if (!previousMatch) {
        await showAlert(t("scoreboard.quyen.first_match_warning"));
        return;
      }
      const previousMatchData = {
        ...matchDataRef.current,
        match_id: previousMatch.id, // match_id của trận trước
        match_no: previousMatch.match_no,
        match_name: previousMatch.match_name,
        team_name: previousMatch.team_name,
        match_type: previousMatch.match_type,
        athletes: previousMatch.athletes,
        match_status: previousMatch.match_status,
        row_index: previousMatch.row_index,
        scores: previousMatch.scores || {},
        referrers: previousMatch.referrers || [],
      };
      navigate("/bang-diem/quyen", {
        state: {
          matchData: previousMatchData,
          returnUrl: returnUrl,
        },
        replace: true, // Replace để không tạo history entry mới
      });
    } catch (error) {
      console.error(" Lỗi khi chuyển trận:", error);
      await showError(
        `${t("scoreboard.quyen.switch_prev_match_error")}: ` +
        (error.response?.data?.message || error.message),
      );
    }
  };

  // Thực hiện nhập tay
  const handleManualInput = () => {
    setOpenModal(true);
  };

  // thực hiện lưu kết quả:
  const onSaveResult = async () => {
    // Figma bước 7: lưu đè lượt đã Kết thúc với điểm khác → hỏi trước
    if (savedFinRef.current && scoreDirty()) {
      const ok = await showDanger(
        t("ui.perf.overwrite_msg", "Lượt này đã Kết thúc và đã có điểm lưu. Lưu đè sẽ thay điểm cũ bằng điểm đang hiện trên bảng."),
        { title: t("ui.perf.overwrite_title", "Lưu đè kết quả?"), confirmText: t("ui.perf.overwrite_btn", "Lưu đè"), cancelText: t("common.cancel", "Huỷ") },
      );
      if (!ok) return;
    }
    try {
      if (!matchDataRef.current.match_id) {
        await showAlert(t("scoreboard.quyen.match_not_found"));
        return;
      }
      const params = {
        match_id: matchDataRef.current.match_id,
        scores: scoresRef.current,
        config_system: configSystem,
        referrers: matchDataRef.current.referrers || [],
      };
      const result = await axios.post(
        "http://localhost:6789/api/competition-match-team/save-score",
        params,
      );
      if (result.status == 200 && result.data.success) {
        playVictory();
        savedSigRef.current = scoreSig(scoresRef.current);
        savedFinRef.current = true;
        forceUpdate({});
        perfLog.add(t("ui.perf.log_saved", { defaultValue: "Lưu kết quả · tổng {{total}}", total: scoresRef.current.total ?? 0 }));
        await showSuccess(t("scoreboard.quyen.save_result_success"));
      } else {
        await showError(t("scoreboard.quyen.save_result_error"));
      }
    } catch (error) {
      console.error(" Lỗi khi lưu kết quả:", error);
      await showError(
        `${t("scoreboard.quyen.save_result_error")}: ` +
        (error.response?.data?.message || error.message),
      );
    }
  };

  // Fetch danh sách trận đấu (team matches)
  const fetchMatchesList = async () => {
    try {
      const competition_dk_id =
        matchDataRef.current.competition_dk_id ||
        extractCompetitionIdFromUrl(returnUrl);
      if (!competition_dk_id) {
        console.warn("Không tìm thấy competition_dk_id");
        return;
      }

      const response = await axios.get(
        `http://localhost:6789/api/competition-match-team/by-dk/${competition_dk_id}`,
      );

      if (response.data.success) {
        const matches = response.data.data.map((match) => ({
          id: match.id,
          match_no: match.match_no,
          match_name: match.match_name || "",
          team_name: match.team_name || "",
          match_type: match.match_type || "",
          status: match.match_status || "PENDING",
          athletes: match.athletes || [],
          scores: match.scores || {},
          referrers: match.referrers || [],
        }));
        setMatchesList(matches);
      }
    } catch (error) {
      console.error("Lỗi khi tải danh sách trận đấu:", error);
    }
  };

  // Handler khi chọn trận từ modal
  const handleSelectMatch = (match) => {
    console.log("Đã chọn trận:", match);
  };

  // Handler khi bắt đầu/xem trận từ modal
  const handleStartMatch = async (match) => {
    if (match?.id !== matchDataRef.current.match_id && scoreDirty()) {
      if (!(await confirmDiscard(t("ui.perf.discard_open_title", { defaultValue: "Mở lượt {{no}}?", no: match?.match_no ?? "" })))) return;
    }
    try {
      console.log("Bắt đầu trận:", match);

      // Cập nhật trạng thái trong modal ngay lập tức
      setMatchesList((prevMatches) =>
        prevMatches.map((m) =>
          m.id === match.id ? { ...m, status: "IN" } : m,
        ),
      );

      // Cập nhật status trong database
      await axios.put(
        `http://localhost:6789/api/competition-match-team/${match.id}/status`,
        { status: "IN" },
      );

      // Lấy competition_dk_id
      const competition_dk_id =
        matchDataRef.current.competition_dk_id ||
        extractCompetitionIdFromUrl(returnUrl);
      if (!competition_dk_id) {
        await showError(t("scoreboard.quyen.competition_not_found"));
        return;
      }

      // Lấy thông tin match từ database để có config_system
      const matchResponse = await axios.get(
        `http://localhost:6789/api/competition-match-team/${match.id}`,
      );
      const matchFromDB = matchResponse?.data?.data;

      // Lấy config_system mặc định từ hệ thống nếu cần
      let configSystemData =
        matchFromDB?.config_system || matchDataRef.current.config_system;

      // Nếu không có config_system, lấy từ API
      if (!configSystemData || Object.keys(configSystemData).length === 0) {
        try {
          const configResponse = await axios.post(
            "http://localhost:6789/api/config/get-config-system",
          );
          if (configResponse?.data) {
            configSystemData = configResponse.data;
            console.log(" Loaded default config_system from API");
          }
        } catch (configError) {
          console.warn(" Could not load default config_system:", configError);
          configSystemData = {}; // Fallback to empty object
        }
      }

      // Tạo matchData mới với đầy đủ thông tin
      const newMatchData = {
        match_id: match.id,
        match_no: match.match_no,
        competition_dk_id: competition_dk_id,
        ten_giai_dau: matchDataRef.current.ten_giai_dau,
        ten_mon_thi: matchDataRef.current.ten_mon_thi,
        match_name: match.match_name,
        team_name: match.team_name,
        match_type: match.match_type,
        athletes: matchFromDB?.athletes || match.athletes || [],
        config_system: configSystemData,
        match_status: "IN", // Đã cập nhật status
        row_index: matchFromDB?.row_index,
        scores: matchFromDB?.scores || {},
        referrers: matchFromDB?.referrers || match.referrers || [],
      };

      console.log("🚀 Navigating to match with data:", newMatchData);

      // Đóng modal trước
      setShowMatchListModal(false);

      // Navigate với state mới
      navigate("/bang-diem/quyen", {
        state: { matchData: newMatchData, returnUrl },
        replace: true,
      });

      // Reload trang để load trận mới (vì path không đổi)
      window.location.reload();
    } catch (error) {
      console.error("Lỗi khi chuyển trận:", error);
      await showError(t("scoreboard.quyen.switch_match_error"));
    }
  };

  // lắng nghe điểm quyền — mỗi điểm gắn với vị trí giám định (referrer)
  useSocketEvent(MSG_TP_CLIENT.SCORE_QUYEN, (response) => {
    const referrer = Number(response?.data?.referrer);
    if (!referrer) return;
    if (!showWaiting) {
      perfLog.add(t("ui.perf.log_ignored", { defaultValue: "GĐ{{n}} gửi {{score}} khi chưa mở chấm điểm · bỏ qua", n: referrer, score: response?.data?.score }), "warn");
      return;
    }
    perfLog.add(t("ui.perf.log_score", { defaultValue: "GĐ{{n}} gửi {{score}}", n: referrer, score: response?.data?.score }));
    // Dùng scoresRef.current (giá trị mới nhất) thay vì `scores` của lần render trước,
    // tránh trường hợp nhiều giám định gửi gần như cùng lúc làm mất điểm của nhau
    setScores({
      ...scoresRef.current,
      [`judge${referrer}`]: response?.data?.score,
      meta: { ...(scoresRef.current.meta || {}), [`judge${referrer}`]: { at: new Date().toISOString(), src: "phone" } },
    });
  });

  // Timer functions
  const startTimer = () => {
    if (!isTimerRunning.current) {
      isTimerRunning.current = true;
      setTimerRunning(true);
      const interval = setInterval(() => {
        setElapsedTime((prev) => prev + 1);
      }, 1000);
      timerInterval.current = interval;
    } else {
      isTimerRunning.current = false;
      setTimerRunning(false);
      if (timerInterval.current) {
        clearInterval(timerInterval.current);
        timerInterval.current = null;
      }
    }
  };

  const stopTimer = () => {
    if (isTimerRunning.current) {
      isTimerRunning.current = false;
      setTimerRunning(false);
      if (timerInterval.current) {
        clearInterval(timerInterval.current);
        timerInterval.current = null;
      }
    }
  };

  const resetTimer = () => {
    stopTimer();
    setElapsedTime(0);
  };

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (timerInterval.current) {
        clearInterval(timerInterval.current);
      }
    };
  }, [timerInterval]);

  // Format time as MM:SS
  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  // nút nhấn tạo mã QR
  const generateQR = async () => {
    try {
      const savedRoom = localStorage.getItem("admin_room");
      if (!savedRoom) {
        showError(t("scoreboard.quyen.room_info_not_found"));
        return null;
      }
      const roomData = JSON.parse(savedRoom);

      // Gọi API get-qr-active
      let config = {
        method: "get",
        maxBodyLength: Infinity,
        baseURL: "http://localhost:6789/api/config/get-qr-active",
        params: {
          room_id: roomData.room_id, // Fixed: use roomData instead of savedRoom
        },
      };

      const response = await axios.request(config);
      if (response.status == 200) {
        console.log("QR Code generated successfully");
        return response.data.data.base64QR;
      }
    } catch (error) {
      console.error("Error generating QR code:", error);
      showError(t("scoreboard.quyen.qr_generation_error"));
      return null;
    }
  };

  // tạo lại connect
  const handleReConnectionSocket = async () => {
    const confirmReconnect = await showConfirm(
      t("scoreboard.quyen.reconnect_socket_message"),
      {
        title: t("scoreboard.quyen.reconnect_socket_title"),
        confirmText: t("scoreboard.quyen.action_reconnect"),
        cancelText: t("common.cancel"),
      },
    );
    if (confirmReconnect) {
      await initSocket(true);
    }
  };

  // nút nhấn cấp quyền chấm điểm, và phân luôn giám định
  const onSetPermissionRef = (input) => {
    const { referrer, socket_id, room_id } = input;

    emitSocketEvent("SET_PERMISSION_REF", {
      room_id: room_id ?? currentRoom.room_id,
      socket_id: socket_id,
      referrer: referrer.toString(),
      accepted: referrer == 0 ? "pending" : "approved",
      status: "active",
    });
  };

  // Hàm mới nhất cho phím tắt (listener đăng ký 1 lần)
  handlersRef.current = {
    matchListOpen: showMatchListModal,
    handleBack,
    fetchMatchesList,
    toggleSecondaryDisplay,
    handleRefresh,
    startTimer,
  };

  const soGiamDinh = configSystem.so_giam_dinh || 3;

  // Nhật ký: đồng hồ và mở/đóng chấm điểm (theo đổi trạng thái, gồm cả phím tắt và tự đóng khi đủ điểm)
  const prevTimerRef = useRef(timerRunning);
  useEffect(() => {
    if (prevTimerRef.current === timerRunning) return;
    prevTimerRef.current = timerRunning;
    perfLog.add(
      timerRunning
        ? t("ui.perf.log_start", "Bắt đầu (Space)")
        : t("ui.perf.log_stop", { defaultValue: "Dừng (Space) · {{time}}", time: formatTime(elapsedTime) }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerRunning]);
  const prevScoringRef = useRef(showWaiting);
  useEffect(() => {
    if (prevScoringRef.current === showWaiting) return;
    prevScoringRef.current = showWaiting;
    perfLog.add(
      showWaiting
        ? t("ui.perf.log_open", { defaultValue: "Mở chấm điểm (F10) · đồng hồ {{time}}", time: formatTime(elapsedTime) })
        : t("ui.perf.log_close", "Đóng chấm điểm"),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showWaiting]);

  const judgeTotal = Number(configSystem.so_giam_dinh) || 3;
  const missingJudges = Array.from({ length: judgeTotal }, (_, i) => i + 1).filter((n) => !(Number(scoresRef.current?.[`judge${n}`]) > 0));
  const curSig = scoreSig(scoresRef.current);
  const perfHint = nextStepHint(t, {
    timerRunning,
    elapsed: elapsedTime,
    scoringOpen: showWaiting,
    missing: missingJudges,
    calculated: calcSig === curSig && missingJudges.length < judgeTotal,
    saved: savedFinRef.current,
    dirty: curSig !== savedSigRef.current,
  });

  return (
    <ScoreboardFrame style={backgroundStyle}>
      {/* Connection Manager Modal (F1) */}
      <ConnectionManagerModal
        isOpen={showConnectionModal}
        onClose={() => setShowConnectionModal(false)}
        devices={referrerDevices}
        configSystem={configSystem}
        onReconnect={handleReconnect}
        onDisconnect={handleDisconnect}
        onRefresh={handleRefreshDevices}
        onInitSocket={handleReConnectionSocket}
        onGenerateQR={generateQR}
        onSetPermissionRef={onSetPermissionRef}
        serverIpHash={serverIpHash.current}
      />

      <PerformanceHeader type="quyen" logos={lsLogo} matchData={matchDataRef.current} configSystem={configSystem} />

      <PerformanceInfoStrip matchData={matchDataRef.current} showAthletes={showAthletes} />

      {/* Điểm giám định + cột tổng điểm / đồng hồ / trạng thái chấm */}
      <main className="flex min-h-0 flex-1 gap-5">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-5">
          <QuyenJudgeRow scores={scores} soGiamDinh={configSystem.so_giam_dinh ?? 5} />
          {showActionButtons && <PerformanceActivity hint={perfHint} log={perfLog.log} />}
        </div>
        <PerformanceTotalColumn
          total={scores.total ?? 0}
          // note={
          //   configSystem.so_giam_dinh == 5
          //     ? t("ui.quyen.total_note_drop", "Loại 1 cao nhất + 1 thấp nhất")
          //     : t("ui.quyen.total_note_sum", "Cộng điểm tất cả giám định")
          // }
          time={formatTime(elapsedTime)}
          scoringOpen={showWaiting}
          judges={perfJudges(soGiamDinh, referrerDevices)}
        />
      </main>

      {/* Thanh điều khiển (F3 ẩn/hiện) */}
      {showActionButtons && (
        <PerformanceControls
          timerRunning={timerRunning}
          scoringOpen={showWaiting}
          secondaryOpen={showSecondaryDisplay}
          onToggleTimer={() => startTimer()}
          onToggleScoring={toggleScoring}
          onCalculate={() => {
            const r = handleCaculator();
            setCalcSig(scoreSig(r || scoresRef.current));
            perfLog.add(t("ui.perf.log_calc", { defaultValue: "Tính điểm: {{total}}", total: (r || scoresRef.current).total ?? 0 }));
          }}
          onManualInput={() => handleManualInput()}
          onSave={() => onSaveResult()}
          onPrevious={() => previousMatch()}
          onNext={() => nextMatch()}
          onRefresh={handleRefresh}
          onSecondaryDisplay={toggleSecondaryDisplay}
          onBack={() => handleBack()}
        />
      )}

      {/* Trạng thái giám định */}
      <PerformanceJudgeFooter
        count={soGiamDinh}
        devices={referrerDevices}
        showControls={showActionButtons}
        onToggleControls={() => setShowActionButtons((prev) => !prev)}
        onOpenConnection={() => setShowConnectionModal(true)}
      />

      {/* Hộp thoại Nhập điểm tay */}
      {openModal && (
        <ManualScoreForm
          mode="quyen"
          soGiamDinh={configSystem.so_giam_dinh}
          scores={matchData.scores ?? scoresRef.current}
          scoresRef={scoresRef}
          matchData={matchDataRef.current}
          onAgree={(data) => {
            const { meta: _m, ...vals } = data || {};
            setScores({ ...vals, meta: stampMeta(scoresRef.current, vals, "manual") });
            setOpenModal(false);
            perfLog.add(t("ui.perf.log_manual", "Nhập điểm tay"));
          }}
          onGoBack={() => setOpenModal(false)}
        />
      )}

      {/* Modal thông báo chung */}
      <ConfirmModal {...modalProps} />

      {/* Danh sách lượt thi (F6 / F7) */}
      <MatchListModal
        isOpen={showMatchListModal}
        onClose={() => setShowMatchListModal(false)}
        matches={matchesList}
        onSelectMatch={handleSelectMatch}
        onStartMatch={handleStartMatch}
        currentMatchId={matchDataRef.current?.match_id}
        isTeamMatch={true}
      />
    </ScoreboardFrame>
  );
}
