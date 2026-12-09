import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useSelector, useDispatch } from "react-redux";
import { formatMatchName } from "../../utils/nameFormatter";
import { useNavigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import NoMatchScreen from "../../components/scoreboard/NoMatchScreen";
import axios from "axios";
import ConfirmModal from "../../components/ConfirmModal";
import useConfirmModal from "../../hooks/useConfirmModal";
import ConnectionManagerModal from "../BangDiemQuyen/components/ConnectionManagerModal";

import {
  useSocketEvent,
  emitSocketEvent,
} from "../../config/hooks/useSocketEvents";
import {
  createKeyDownHandler,
  getNextMode,
  getKeymap,
  getSystemKeys,
  formatKeyHint,
  KEYBOARD_MODES,
} from "./keyboardConfig";
import { MSG_TP_CLIENT } from "../../common/Constants";
import {
  connectSocket,
  disconnectSocket,
} from "../../config/redux/reducers/socket-reducer";
import { initSocket as initSocketUtil } from "../../utils/socketUtils";
import IpMasker from "../../common/IpMasker";
import { socketClient } from "../../config/routes";

// Import Match Config Modal
import MatchConfigModal from "./MatchConfigModal";
import HistoryModal, { UNDOABLE_TYPES, findUndoTarget, findRedoTarget } from "./HistoryModal";
import WinnerSelectionModal from "./WinnerSelectionModal";
import WinnerAnnouncementModal from "./WinnerAnnouncementModal";
import MatchListModal from "../../components/MatchListModal";
import NextMatchSummary, { formatClock } from "./components/NextMatchSummary"; // Figma A6
import { useCourtLabel, useDkRounds, roundInfoOf } from "../../utils/matchRound"; // Figma 11:2 – vòng đấu

// Giao diện bảng điểm dùng chung
import {
  ScoreboardFrame,
  ScoreboardHeader,
  HeaderChip,
  courtShort,
  formatDivisionPart,
  joinStrap,
  JudgeAlert,
  TimerDisplay,
  ControlButton,
  JudgeStatusBar,
  getScoreboardBackground,
} from "../../components/scoreboard";
import {
  SidePanel,
  PenaltyPanel,
  DoiKhangStatusBanner,
  getRoundChipLabel,
} from "./components/DoiKhangBoard";
import {
  SideButtons,
  CenterControls,
  DoiKhangControlBar,
} from "./components/ScoreControls";

// Tạo Audio object một lần duy nhất để tránh lỗi autoplay
let bellAudio = null;
let victoryAudio = null;
let scoreAudios = {
  red_1: null,
  red_2: null,
  red_3: null,
  blue_1: null,
  blue_2: null,
  blue_3: null,
};
let actionAudios = {
  red_down: null,
  red_outline: null,
  red_remind: null,
  red_warn: null,
  blue_down: null,
  blue_outline: null,
  blue_remind: null,
  blue_warn: null,
};

// Biến global để lưu trạng thái âm thanh
let globalSoundEnabled = true;

// Hàm dừng tất cả audio đang phát
const stopAllAudios = () => {
  try {
    // Dừng bell audio
    if (bellAudio && !bellAudio.paused) {
      bellAudio.pause();
      bellAudio.currentTime = 0;
    }

    // Dừng victory audio
    if (victoryAudio && !victoryAudio.paused) {
      victoryAudio.pause();
      victoryAudio.currentTime = 0;
    }

    // Dừng tất cả score audios
    Object.values(scoreAudios).forEach((audio) => {
      if (audio && !audio.paused) {
        audio.pause();
        audio.currentTime = 0;
      }
    });

    // Dừng tất cả action audios
    Object.values(actionAudios).forEach((audio) => {
      if (audio && !audio.paused) {
        audio.pause();
        audio.currentTime = 0;
      }
    });
  } catch (error) {
    console.warn("Lỗi khi dừng audio:", error);
  }
};

// Hàm khởi tạo audio (gọi khi có tương tác người dùng)
const initBellAudio = () => {
  if (!bellAudio) {
    bellAudio = new Audio("/assets/rengreng.wav");
    bellAudio.volume = 1.0;
    bellAudio.load(); // Preload audio
  }
};

// Hàm khởi tạo audio chiến thắng
const initVictoryAudio = () => {
  if (!victoryAudio) {
    victoryAudio = new Audio("/assets/sounds/victory.mp3");
    victoryAudio.volume = 0.8; // Âm lượng 80%
    victoryAudio.load(); // Preload audio
  }
};

// Hàm khởi tạo audio điểm số
const initScoreAudios = () => {
  if (!scoreAudios.red_1) {
    scoreAudios.red_1 = new Audio("/assets/sounds/red_score_1.mp3");
    scoreAudios.red_1.volume = 0.9;
    scoreAudios.red_1.load();
  }
  if (!scoreAudios.red_2) {
    scoreAudios.red_2 = new Audio("/assets/sounds/red_score_2.mp3");
    scoreAudios.red_2.volume = 0.9;
    scoreAudios.red_2.load();
  }
  if (!scoreAudios.red_3) {
    scoreAudios.red_3 = new Audio("/assets/sounds/red_score_3.mp3");
    scoreAudios.red_3.volume = 0.9;
    scoreAudios.red_3.load();
  }
  if (!scoreAudios.blue_1) {
    scoreAudios.blue_1 = new Audio("/assets/sounds/blue_score_1.mp3");
    scoreAudios.blue_1.volume = 0.9;
    scoreAudios.blue_1.load();
  }
  if (!scoreAudios.blue_2) {
    scoreAudios.blue_2 = new Audio("/assets/sounds/blue_score_2.mp3");
    scoreAudios.blue_2.volume = 0.9;
    scoreAudios.blue_2.load();
  }
  if (!scoreAudios.blue_3) {
    scoreAudios.blue_3 = new Audio("/assets/sounds/blue_score_3.mp3");
    scoreAudios.blue_3.volume = 0.9;
    scoreAudios.blue_3.load();
  }
};

// Hàm khởi tạo audio hành động (Ngã, Biên, Nhắc nhở, Cảnh cáo)
const initActionAudios = () => {
  if (!actionAudios.red_down) {
    actionAudios.red_down = new Audio("/assets/sounds/red_down.mp3");
    actionAudios.red_down.volume = 0.9;
    actionAudios.red_down.load();
  }
  if (!actionAudios.red_outline) {
    actionAudios.red_outline = new Audio("/assets/sounds/red_outline.mp3");
    actionAudios.red_outline.volume = 0.9;
    actionAudios.red_outline.load();
  }
  if (!actionAudios.red_remind) {
    actionAudios.red_remind = new Audio("/assets/sounds/red_remind.mp3");
    actionAudios.red_remind.volume = 0.9;
    actionAudios.red_remind.load();
  }
  if (!actionAudios.red_warn) {
    actionAudios.red_warn = new Audio("/assets/sounds/red_warn.mp3");
    actionAudios.red_warn.volume = 0.9;
    actionAudios.red_warn.load();
  }
  if (!actionAudios.blue_down) {
    actionAudios.blue_down = new Audio("/assets/sounds/blue_down.mp3");
    actionAudios.blue_down.volume = 0.9;
    actionAudios.blue_down.load();
  }
  if (!actionAudios.blue_outline) {
    actionAudios.blue_outline = new Audio("/assets/sounds/blue_outline.mp3");
    actionAudios.blue_outline.volume = 0.9;
    actionAudios.blue_outline.load();
  }
  if (!actionAudios.blue_remind) {
    actionAudios.blue_remind = new Audio("/assets/sounds/blue_remind.mp3");
    actionAudios.blue_remind.volume = 0.9;
    actionAudios.blue_remind.load();
  }
  if (!actionAudios.blue_warn) {
    actionAudios.blue_warn = new Audio("/assets/sounds/blue_warn.mp3");
    actionAudios.blue_warn.volume = 0.9;
    actionAudios.blue_warn.load();
  }
};

const BangDiemDoiKhang = () => {
  const { t } = useTranslation();

  // Các hàm phát âm thanh dời vào trong component để dùng t()
  const playBell = useCallback(() => {
    if (!globalSoundEnabled) return;

    try {
      stopAllAudios();
      if (!bellAudio) initBellAudio();

      bellAudio.currentTime = 0;
      bellAudio.play().catch((error) => {
        console.warn(
          t("scoreboard.doikhang.audio_play_error", { name: "bell" }),
          error.message,
        );
      });
    } catch (error) {
      console.error(t("scoreboard.doikhang.audio_error", { name: "bell" }), error);
    }
  }, [t]);

  const playVictory = useCallback(() => {
    if (!globalSoundEnabled) return;

    try {
      stopAllAudios();
      if (!victoryAudio) initVictoryAudio();

      victoryAudio.currentTime = 0;
      victoryAudio.play().catch((error) => {
        console.warn(
          t("scoreboard.doikhang.audio_play_error", { name: "victory" }),
          error.message,
        );
      });
    } catch (error) {
      console.error(t("scoreboard.doikhang.audio_error", { name: "victory" }), error);
    }
  }, [t]);

  const playScoreSound = useCallback((team, point) => {
    if (!globalSoundEnabled) return;

    try {
      stopAllAudios();
      if (!scoreAudios.red_1) initScoreAudios();

      let audio = null;
      if (team === "red" && point === 1) audio = scoreAudios.red_1;
      else if (team === "red" && point === 2) audio = scoreAudios.red_2;
      else if (team === "red" && point === 3) audio = scoreAudios.red_3;
      else if (team === "blue" && point === 1) audio = scoreAudios.blue_1;
      else if (team === "blue" && point === 2) audio = scoreAudios.blue_2;
      else if (team === "blue" && point === 3) audio = scoreAudios.blue_3;

      if (audio) {
        audio.currentTime = 0;
        audio.play().catch((error) => {
          console.warn(
            t("scoreboard.doikhang.audio_play_error", { name: `score_${team}_${point} ` }),
            error.message,
          );
        });
      }
    } catch (error) {
      console.error(t("scoreboard.doikhang.audio_error", { name: "score" }), error);
    }
  }, [t]);

  const playActionSound = useCallback((team, action) => {
    if (!globalSoundEnabled) return;

    try {
      stopAllAudios();
      if (!actionAudios.red_down) initActionAudios();

      let audio = null;
      if (team === "red" && action === "down") audio = actionAudios.red_down;
      else if (team === "red" && action === "outline") audio = actionAudios.red_outline;
      else if (team === "red" && action === "remind") audio = actionAudios.red_remind;
      else if (team === "red" && action === "warn") audio = actionAudios.red_warn;
      else if (team === "blue" && action === "down") audio = actionAudios.blue_down;
      else if (team === "blue" && action === "outline") audio = actionAudios.blue_outline;
      else if (team === "blue" && action === "remind") audio = actionAudios.blue_remind;
      else if (team === "blue" && action === "warn") audio = actionAudios.blue_warn;

      if (audio) {
        audio.currentTime = 0;
        audio.play().catch((error) => {
          console.warn(
            t("scoreboard.doikhang.audio_play_error", { name: `action_${team}_${action} ` }),
            error.message,
          );
        });
      }
    } catch (error) {
      console.error(t("scoreboard.doikhang.audio_error", { name: "action" }), error);
    }
  }, [t]);
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();
  const socket = useSelector((state) => state.socket);
  const { features } = useSelector((state) => state.license);

  // Lấy dữ liệu từ state
  const matchData = location.state?.matchData || {};
  const returnUrl = location.state?.returnUrl || "/management/competition-data";
  const showPreviousResult = location.state?.showPreviousResult || true;

  // Custom hook cho modal
  const {
    modalProps,
    showConfirm,
    showDanger,
    showAlert,
    showWarning,
    showError,
    showSuccess,
  } = useConfirmModal();

  // Connection manager states
  const [showConnectionModal, setShowConnectionModal] = useState(false);
  const [referrerDevices, setReferrerDevices] = useState([]);
  const [currentRoom, setCurrentRoom] = useState(null);

  // Fetch button permissions từ API

  // Quản lý lịch sử hiệp thi đấu
  // nội dung gồm match_id, round, red_score, blue_score, red_remind, blue_remind, red_warn, blue_warn, red_mins, blue_mins, red_incr, blue_incr, round_type, confirm_attack, status
  const [roundHistory, setRoundHistory] = useState([]);

  const [ready, setReady] = useState(true);
  const [remindRed, setRemindRed] = useState(0);
  const [remindBlue, setRemindBlue] = useState(0);
  const [warnRed, setWarnRed] = useState(0);
  const [warnBlue, setWarnBlue] = useState(0);
  const [kickRed, setKickRed] = useState(0); // Công nhận đòn chân
  const [kickBlue, setKickBlue] = useState(0);
  const [medicalRed, setMedicalRed] = useState(0); // Y tế
  const [medicalBlue, setMedicalBlue] = useState(0);

  // State cho logos
  const [lsLogo, setLsLogo] = useState([]);

  // State cho tracking actions
  const [actionHistory, setActionHistory] = useState([]);

  // State cho modal
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  // Figma B1b: thông báo sau Hoàn tác / Làm lại; chống bấm trùng (Ctrl Z giữ phím/bấm nhanh trước khi render)
  const [historyNotice, setHistoryNotice] = useState(null);
  const undoGuardRef = useRef(null);
  const undoSeqRef = useRef(0);
  // Figma B1: gom các GĐ đã bấm trong cửa sổ tính điểm để ghi vào dòng điểm hợp lệ
  const pendingRefsRef = useRef({ red: [], blue: [] });
  const prevMedicalRef = useRef({ active: false, team: null });
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [showWinnerModal, setShowWinnerModal] = useState(false); // 'KẾT THÚC' -> HIỂN THỊ MODAL CHỌN ĐỎ/XANH
  const [selectedWinner, setSelectedWinner] = useState(null); //
  const [isFinishingMatch, setIsFinishingMatch] = useState(false); // Phân biệt giữa "Thắng" và "Kết thúc"
  const [announcedWinner, setAnnouncedWinner] = useState(null); // {team: 'red'|'blue', name: string, score: number} | Người thắng đang hiển thị hiệu ứng trên bảng điểm
  const [showWinnerAnnouncementModal, setShowWinnerAnnouncementModal] =
    useState(false); // HIỂN THỊ HIỆU ỨNG CHIẾN THẮNG
  const [showMatchListModal, setShowMatchListModal] = useState(false); // HIỂN THỊ DANH SÁCH TRẬN ĐẤU
  const [matchesList, setMatchesList] = useState([]); // DANH SÁCH TRẬN ĐẤU
  // Figma A6 (BUG-21): thời điểm đã lưu kết quả trận hiện tại (null = chưa lưu trong phiên này)
  const [resultSavedAt, setResultSavedAt] = useState(null);
  // Figma B5: số trận của nội dung – trận cuối thì nút "Trận sau" đổi thành "Về danh sách trận"
  const [totalMatches, setTotalMatches] = useState(null);

  // Secondary display popup state (F2 hotkey)
  const [showSecondaryDisplay, setShowSecondaryDisplay] = useState(false);
  // Figma A7g/A7j: ⇧F2 xoay màn hình phụ Trực tiếp → Lịch sử trận → Sơ đồ nhánh → Trực tiếp
  const [secondaryView, setSecondaryView] = useState("live");

  // State vô hiệu hóa button
  const [disableRedButtons, setDisableRedButtons] = useState(false);
  const [disableBlueButtons, setDisableBlueButtons] = useState(false);

  // State cho hiệu ứng nháy RF khi nhận tín hiệu từ giám định
  // Structure: { red: { 0: false, 1: false, ... }, blue: { 0: false, 1: false, ... } }
  // index tương ứng với RF (0 = RF1, 1 = RF2, ...)
  const [flashingRefs, setFlashingRefs] = useState({ red: {}, blue: {} });

  // State cho button permissions
  const [buttonPermissions, setButtonPermissions] = useState({
    hien_thi_button_diem_1:
      matchData.config_system.hien_thi_button_diem_1 == 1 ? true : false,
    hien_thi_button_diem_2: matchData.config_system.hien_thi_button_diem_2
      ? true
      : false,
    hien_thi_button_diem_3: matchData.config_system.hien_thi_button_diem_3
      ? true
      : false,
    hien_thi_button_diem_5: matchData.config_system.hien_thi_button_diem_5
      ? true
      : false,
    hien_thi_button_diem_10: matchData.config_system.hien_thi_button_diem_10
      ? true
      : false,
    // Hành động
    hien_thi_button_nhac_nho: matchData.config_system.hien_thi_button_nhac_nho
      ? true
      : false,
    hien_thi_button_canh_cao: matchData.config_system.hien_thi_button_canh_cao
      ? true
      : false,
    hien_thi_button_don_chan: matchData.config_system.hien_thi_button_don_chan
      ? true
      : false,
    hien_thi_button_bien: matchData.config_system.hien_thi_button_bien
      ? true
      : false,
    hien_thi_button_nga: matchData.config_system.hien_thi_button_nga
      ? true
      : false,
    hien_thi_button_y_te: matchData.config_system.hien_thi_button_y_te
      ? true
      : false,
    hien_thi_button_thang: matchData.config_system.hien_thi_button_thang
      ? true
      : false,
    // Điều khiển
    hien_thi_button_quay_lai: matchData.config_system.hien_thi_button_quay_lai
      ? true
      : false,
    hien_thi_button_reset: matchData.config_system.hien_thi_button_reset
      ? true
      : false,
    hien_thi_button_lich_su: matchData.config_system.hien_thi_button_lich_su
      ? true
      : false,
    hien_thi_button_cau_hinh: matchData.config_system.hien_thi_button_cau_hinh
      ? true
      : false,
    hien_thi_button_ket_thuc: matchData.config_system.hien_thi_button_ket_thuc
      ? true
      : false,
    hien_thi_button_tran_tiep_theo: matchData.config_system
      .hien_thi_button_tran_tiep_theo
      ? true
      : false,
    hien_thi_button_tran_truoc: matchData.config_system
      .hien_thi_button_tran_truoc
      ? true
      : false,
    hien_thi_button_hiep_phu: matchData.config_system.hien_thi_button_hiep_phu
      ? true
      : false,
    // Thông tin trận đấu
    hien_thi_thong_tin_nhac_nho: matchData.config_system
      .hien_thi_thong_tin_nhac_nho
      ? true
      : false,
    hien_thi_thong_tin_canh_cao: matchData.config_system
      .hien_thi_thong_tin_canh_cao
      ? true
      : false,
    hien_thi_thong_tin_don_chan: matchData.config_system
      .hien_thi_thong_tin_don_chan
      ? true
      : false,
    hien_thi_thong_tin_y_te: matchData.config_system.hien_thi_thong_tin_y_te
      ? true
      : false,
  });

  // set state cho những thông tin chung
  const [matchInfo, setMatchInfo] = useState({
    // Thông tin trận đấu
    match_id: matchData.match_id,
    match_no: matchData.match_no,
    match_type: matchData.match_type,
    match_status: matchData.match_status ?? matchData.status ?? "WAI",
    match_weight: matchData.match_weight || "",
    match_level: matchData.match_level,
    // weight_class: matchData.weight_class,

    // Thông tin VĐV
    red: matchData.red,
    blue: matchData.blue,

    // red_athlete_id: matchData.red_athlete_id,
    // red_athlete_name: matchData.red_athlete_name,
    // blue_athlete_id: matchData.blue_athlete_id,
    // blue_athlete_name: matchData.blue_athlete_name,

    // Thông tin giải đấu
    // competition_id: matchData.competition_id,
    competition_dk_id: matchData.competition_dk_id,
    // category_id: matchData.category_id,
    ten_giai_dau:
      matchData.config_system.ten_giai_dau ||
      matchData.ten_giai_dau ||
      "Giải vô địch DigiSports",
    ten_mon_thi: matchData.ten_mon_thi || "DigiSports",

    // Cấu hình hiệp
    so_hiep: matchData.config_system.so_hiep || 3,
    so_hiep_phu: matchData.config_system.so_hiep_phu || 1,
    so_giam_dinh: matchData.config_system.so_giam_dinh || 3,
    he_diem: matchData.config_system.he_diem || 2,

    // Cấu hình thời gian
    thoi_gian_tinh_diem: matchData.config_system.thoi_gian_tinh_diem || 1000,
    thoi_gian_thi_dau: matchData.config_system.thoi_gian_thi_dau || 90,
    thoi_gian_nghi: matchData.config_system.thoi_gian_nghi || 30,
    thoi_gian_hiep_phu: matchData.config_system.thoi_gian_hiep_phu || 60,
    thoi_gian_y_te: matchData.config_system.thoi_gian_y_te || 120,

    // Thông tin kết quả trận trước (nếu có)
    previous_status: matchData.previous_status,
    previous_winner: matchData.previous_winner,
    previous_scores: matchData.previous_scores,
    winner: matchData.winner,

    // Thông tin khác
    row_index: matchData.row_index,
    config_system: matchData.config_system || {},
  });

  // Figma 11:2 / 19:409: vòng đấu của trận (từ sheet nội dung – cây win.N hoặc cột vòng) + tên sân của máy.
  // Không có dữ liệu vòng (trận nhập tay / dữ liệu cũ) thì không hiện gì thêm.
  const courtLabel = useCourtLabel();
  const dkRounds = useDkRounds(matchInfo.competition_dk_id, matchInfo.match_no);
  const roundInfo = useMemo(
    () => roundInfoOf(dkRounds.roundMap, matchInfo.match_no, dkRounds.dkBronze),
    [dkRounds.roundMap, dkRounds.dkBronze, matchInfo.match_no],
  );
  // Danh sách F6: gắn vòng vào từng trận
  const roundOfMatch = useCallback(
    (no) => roundInfoOf(dkRounds.roundMap, no, dkRounds.dkBronze),
    [dkRounds.roundMap, dkRounds.dkBronze],
  );
  // DK_INFO.stage (mới, tuỳ chọn): vòng đấu cho app giám định – nhãn huy chương nếu có, không thì tên vòng; chưa biết = null.
  // Không đụng trường `round` (= "Hiệp N").
  const dkStage = roundInfo?.medal || roundInfo?.name || null;
  const dkStageRef = useRef(dkStage);
  dkStageRef.current = dkStage;
  // Vòng đọc từ sheet về sau khi đã gửi DK_INFO lúc mở trận → gửi lại để điện thoại có `stage`
  useEffect(() => {
    if (!dkStage || !matchData?.match_id) return;
    emitSocketEvent("DK_INFO", {
      discipline: "DOIKHANG",
      match_id: matchData.match_id,
      match_no: "Trận " + matchData.match_no,
      ten_giai_dau: matchData.ten_giai_dau,
      ten_mon_thi: matchData.ten_mon_thi,
      match_name: matchData.match_name,
      red: matchInfo?.red ?? { name: "", unit: "" },
      blue: matchInfo?.blue ?? { name: "", unit: "" },
      round:
        currentRound > (matchInfo.so_hiep || 3)
          ? `Hiệp phụ ${currentRound - (matchInfo.so_hiep || 3)}`
          : `Hiệp ${currentRound}`,
      stage: dkStage,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dkStage]);
  // Màn hình phụ nhận thêm vòng đấu + tên sân (round_info, court_label) để ghi ở đầu trang
  const displayMatchInfo = useMemo(
    () => ({ ...matchInfo, round_info: roundInfo, court_label: courtLabel }),
    [matchInfo, roundInfo, courtLabel],
  );

  // Sync config_system when location state changes
  useEffect(() => {
    if (location.state?.matchData?.config_system) {
      setMatchInfo(prev => ({
        ...prev,
        config_system: location.state.matchData.config_system
      }));
    }
  }, [location.state?.matchData?.config_system]);

  // State cho điểm số
  const [redScore, setRedScore] = useState(0);
  const [blueScore, setBlueScore] = useState(0);

  // Refs để lưu điểm số mới nhất (tránh stale closure)
  const redScoreRef = useRef(0);
  const blueScoreRef = useRef(0);

  // Timer states (từ Timer.jsx cũ)
  const [timeLeft, setTimeLeft] = useState(
    (matchData.config_system.thoi_gian_thi_dau || 180) * 10,
  ); // Lưu theo 0.1s
  const [isRunning, setIsRunning] = useState(false);
  // Figma M19: báo cho tiến trình chính khi đồng hồ đang chạy để hỏi lại lúc đóng cửa sổ
  const closeInfoRef = useRef(null);
  useEffect(() => {
    window.__dsCloseItems = () => (closeInfoRef.current ? closeInfoRef.current() : []);
    return () => { delete window.__dsCloseItems; };
  }, []);
  useEffect(() => {
    if (!window.electron?.setCloseGuard) return undefined;
    window.electron.setCloseGuard(
      isRunning
        ? {
            active: true,
            title: "Trận đang thi đấu. Thoát phần mềm?",
            detail: "Đồng hồ đang chạy. Nếu thoát, trận tạm dừng ở thao tác cuối cùng; mở lại phần mềm để thi đấu tiếp.",
          }
        : null,
    );
    return () => window.electron.setCloseGuard(null);
  }, [isRunning]);
  const [currentRound, setCurrentRound] = useState(1);
  const [isBreakTime, setIsBreakTime] = useState(false);
  const [breakTimeLeft, setBreakTimeLeft] = useState(0);
  const [isMedicalTime, setIsMedicalTime] = useState(false); // Thời gian y tế
  const [medicalTimeLeft, setMedicalTimeLeft] = useState(0); // Thời gian y tế còn lại
  const [medicalTeam, setMedicalTeam] = useState(null); // 'red' hoặc 'blue'
  const [showControlBar, setShowControlBar] = useState(true); // F5: ẩn/hiện toàn bộ thanh điều khiển (màn hình sạch)
  const timerRef = useRef(null);
  const medicalTimerRef = useRef(null);
  const wasRunningBeforeMedical = useRef(false);
  const isHandlingRound = useRef(false);
  const isTogglingTimer = useRef(false);

  // Tạm ngừng công bố kết quả
  const [pauseMatch, setPauseMatch] = useState(false);

  // State cho âm thanh (lấy từ config_system)
  const [isSoundEnabled, setIsSoundEnabled] = useState(
    matchData.config_system?.bat_am_thanh !== 0,
  );

  // Đồng bộ refs với state khi component mount hoặc state thay đổi
  useEffect(() => {
    redScoreRef.current = redScore;
    blueScoreRef.current = blueScore;
  }, [redScore, blueScore]);

  // Đồng bộ globalSoundEnabled với state
  useEffect(() => {
    globalSoundEnabled = isSoundEnabled;
  }, [isSoundEnabled]);

  // Figma B1: "Điểm do giám định bấm ghi rõ các GĐ đã bấm" – server không gửi danh sách GĐ trong SCORE_RESULT,
  // nên lấy các tín hiệu SCORE_RED/BLUE của bên đó trong cửa sổ tính điểm vừa qua.
  const takePendingRefs = (team) => {
    const windowMs = (Number(matchInfo.thoi_gian_tinh_diem) || 1000) + 2000;
    const now = Date.now();
    const seats = pendingRefsRef.current[team]
      .filter((r) => now - r.at <= windowMs)
      .map((r) => Number(r.referrer))
      .filter((n) => Number.isFinite(n) && n > 0);
    pendingRefsRef.current[team] = [];
    return Array.from(new Set(seats)).sort((a, b) => a - b);
  };
  const refsSuffix = (seats) => (seats.length ? ` · ${seats.map((n) => `GĐ${n}`).join(", ")}` : "");

  // thực listen
  useSocketEvent(MSG_TP_CLIENT.SCORE_RED, (response) => {
    if (!isRunning || isBreakTime) {
      // Lưu tracking
      if (response?.data?.score && response?.data?.referrer) {
        // Lưu lịch sử
        addActionToHistory(
          "score-miss",
          "red",
          response.data.score,
          `[MISS] Điểm đỏ +${response.data.score} (Giám định: ${response.data.referrer})`,
        );
      }
      return;
    } else {
      // Lưu lịch sử
      if (response?.data?.score && response?.data?.referrer) {
        // Lưu lịch sử
        addActionToHistory(
          "score-ref",
          "red",
          response.data.score,
          `[REF] Điểm đỏ +${response.data.score} (Giám định: ${response.data.referrer})`,
        );
        // Figma B1: nhớ GĐ đã bấm để ghi vào dòng điểm hợp lệ (SCORE_RESULT)
        pendingRefsRef.current.red.push({ referrer: response.data.referrer, at: Date.now() });
      }
    }
    // Trigger hiệu ứng nháy cho RF tương ứng
    if (response && typeof response.data.referrer !== "undefined") {
      const { score, referrer } = response.data;

      const refIndex = Number(referrer) - 1; // 0 = RF1, 1 = RF2, ...

      // Bật hiệu ứng nháy
      setFlashingRefs((prev) => ({
        ...prev,
        red: { ...prev.red, [refIndex]: Number(score) - 1 },
      }));

      // Tắt hiệu ứng sau thời gian tính điểm
      const thoiGianTinhDiem = matchInfo.thoi_gian_tinh_diem || 1000; // ms
      setTimeout(() => {
        setFlashingRefs((prev) => ({
          ...prev,
          red: { ...prev.red, [refIndex]: -1 },
        }));
      }, thoiGianTinhDiem);
    }
  });

  useSocketEvent(MSG_TP_CLIENT.SCORE_BLUE, (response) => {
    if (!isRunning || isBreakTime) {
      // Lưu tracking
      if (response?.data?.score && response?.data?.referrer) {
        // Lưu lịch sử
        addActionToHistory(
          "score-miss",
          "blue",
          response.data.score,
          `[MISS] Điểm xanh +${response.data.score} (Giám định: ${response.data.referrer})`,
        );
      }
      return;
    } else {
      // Lưu lịch sử
      if (response?.data?.score && response?.data?.referrer) {
        // Lưu lịch sử
        addActionToHistory(
          "score-ref",
          "blue",
          response.data.score,
          `[REF] Điểm xanh +${response.data.score} (Giám định: ${response.data.referrer})`,
        );
        // Figma B1: nhớ GĐ đã bấm để ghi vào dòng điểm hợp lệ (SCORE_RESULT)
        pendingRefsRef.current.blue.push({ referrer: response.data.referrer, at: Date.now() });
      }
    }
    // Trigger hiệu ứng nháy cho RF tương ứng
    if (response && typeof response.data.referrer !== "undefined") {
      const { score, referrer } = response.data;
      const refIndex = Number(response.data.referrer) - 1; // 0 = RF1, 1 = RF2, ...
      // score => 1: nhảy vàng | 2: nhảy xanh lá | 3: nhảy đỏ

      // Bật hiệu ứng nháy
      setFlashingRefs((prev) => ({
        ...prev,
        blue: { ...prev.blue, [refIndex]: Number(score) - 1 },
      }));

      // Tắt hiệu ứng sau thời gian tính điểm
      const thoiGianTinhDiem = matchInfo.thoi_gian_tinh_diem || 1000; // ms
      setTimeout(() => {
        setFlashingRefs((prev) => ({
          ...prev,
          blue: { ...prev.blue, [refIndex]: -1 },
        }));
      }, thoiGianTinhDiem);
    }
  });
  // SCORE_RESULT
  useSocketEvent(MSG_TP_CLIENT.SCORE_RESULT, (response) => {
    //  Không nhận event khi đang nghỉ giải lao hoặc không chạy
    if (!isRunning || isBreakTime) {
      // tracking
      if (response?.data?.team == "red") {
        addActionToHistory(
          "score-miss",
          "red",
          response.data.point,
          `[SYS] Điểm đỏ +${response.data.point}) không hợp lệ`,
        );
      } else if (response?.data?.team == "blue") {
        addActionToHistory(
          "score-miss",
          "blue",
          response.data.point,
          `[SYS] Điểm xanh +${response.data.point}) không hợp lệ`,
        );
      }
      return;
    }
    if (response?.data?.team == "red") {
      redScoreRef.current += response.data.point;
      setRedScore(redScoreRef.current);

      // Phát âm thanh điểm số
      playScoreSound("red", response.data.point);

      const redRefs = takePendingRefs("red");
      addActionToHistory(
        "score",
        "red",
        response.data.point,
        `[SYS] Điểm đỏ +${response.data.point}) hợp lệ${refsSuffix(redRefs)}`,
        { referrers: redRefs },
      );

      // Kiểm tra điểm tuyệt đối sau khi cập nhật điểm
      setTimeout(() => checkAbsoluteScore(), 100);
    } else if (response?.data?.team == "blue") {
      blueScoreRef.current += response.data.point;
      setBlueScore(blueScoreRef.current);

      // Phát âm thanh điểm số
      playScoreSound("blue", response.data.point);

      const blueRefs = takePendingRefs("blue");
      addActionToHistory(
        "score",
        "blue",
        response.data.point,
        `[SYS] Điểm xanh +${response.data.point}) hợp lệ${refsSuffix(blueRefs)}`,
        { referrers: blueRefs },
      );

      // Kiểm tra điểm tuyệt đối sau khi cập nhật điểm
      setTimeout(() => checkAbsoluteScore(), 100);
    }
  });

  // ========== Audio Initialization ==========

  // Khởi tạo audio khi component mount và khi có tương tác người dùng
  useEffect(() => {
    // Khởi tạo audio khi có click/keydown đầu tiên
    const handleUserInteraction = () => {
      initBellAudio();
      initVictoryAudio();
      initScoreAudios();
      initActionAudios();
      // Chỉ cần khởi tạo một lần
      document.removeEventListener("click", handleUserInteraction);
      document.removeEventListener("keydown", handleUserInteraction);
    };

    document.addEventListener("click", handleUserInteraction);
    document.addEventListener("keydown", handleUserInteraction);

    return () => {
      document.removeEventListener("click", handleUserInteraction);
      document.removeEventListener("keydown", handleUserInteraction);
    };
  }, []);

  // ========== Socket Connection Management ==========

  // Hàm khởi tạo socket connection
  const initSocket = async (forceReConnection = false) => {
    const connected = await initSocketUtil({
      dispatch,
      connectSocket,
      socket,
      role: "admin",
      onSuccess: () => {
        console.log(" Socket initialized successfully in Vovinam");
      },
      onError: (error) => {
        console.error(" Socket initialization failed:", error);
        // Figma C4: lỗi mất kết nối không tự tắt, có nút Kết nối lại
        showError(t("scoreboard.doikhang.socket_connection_error"), {
          action: { label: t("scoreboard.reconnect", "Kết nối lại"), onClick: () => initSocket(true) },
        });
      },
      forceReConnection: forceReConnection,
      disconnectSocket: disconnectSocket,
    });

    if (connected) {
      try {
        const savedRoom = localStorage.getItem("admin_room");
        if (savedRoom) {
          const roomData = JSON.parse(savedRoom);
          setCurrentRoom(roomData);
          console.log("Loaded room from localStorage:", roomData);

          await new Promise((resolve) => setTimeout(resolve, 300));

          emitSocketEvent("REGISTER_ROOM_ADMIN", {
            room_id: roomData.room_id,
            uuid_desktop: roomData.uuid_desktop,
            permission: 9,
          });
        }
      } catch (error) {
        console.error("Error loading saved room:", error);
      }
    }
  };

  // Lắng nghe response từ server khi fetch danh sách thiết bị
  const serverIpHash = useRef();
  useSocketEvent("RES_ROOM_ADMIN", (response) => {
    if (response.path === "ADMIN_FETCH_CONN" && response.status === 200) {
      const devices = Object.values(response.data.ls_conn);

      // Tìm admin_ip từ item có register_status_code === "ADMIN"
      const adminItem = devices.find(
        (ele) => ele?.register_status_code === "ADMIN",
      );
      const serverIp = adminItem?.admin_ip || "N/A";
      serverIpHash.current = IpMasker.mask(serverIp, "hash", 999, "Server");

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
          connected: device.connect_status_code === "CONNECTED",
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

  // Connection Manager handlers
  const handleRefreshDevices = () => {
    console.log("Refreshing devices...");
    emitSocketEvent("ADMIN_FETCH_CONN", {});
  };

  // F1 → "Cấp quyền"/"Kết nối lại": nhờ máy chủ làm mới phiên của điện thoại, báo đúng kết quả
  const handleReconnect = async (device) => {
    console.log("Reconnecting device:", device);
    const replyPromise = new Promise((resolve) => {
      const handler = (res) => {
        if (res?.path !== "RECONNECT_CLIENT") return;
        clearTimeout(timer);
        socketClient.off("RES_ROOM_ADMIN", handler);
        resolve(res);
      };
      const timer = setTimeout(() => {
        socketClient.off("RES_ROOM_ADMIN", handler);
        resolve(null);
      }, 3000);
      socketClient.on("RES_ROOM_ADMIN", handler);
    });
    emitSocketEvent("RECONNECT_CLIENT", {
      socket_id: device.socket_id,
      room_id: device.room_id,
      referrer: device.referrer,
    });
    const reply = await replyPromise;
    if (!reply || reply.status !== 200) {
      showError(
        t("scoreboard.quyen.reconnect_judge_error", { number: device.referrer }) +
          (reply?.message ? `: ${reply.message}` : ""),
      );
    } else {
      showSuccess(t("scoreboard.quyen.reconnect_judge_success", { number: device.referrer }));
    }
    handleRefreshDevices();
  };

  const handleDisconnect = (device) => {
    console.log("Disconnecting device:", device);
    // Implement disconnect logic if needed
  };

  const generateQR = async () => {
    try {
      const savedRoom = localStorage.getItem("admin_room");
      if (!savedRoom) {
        showError(t("scoreboard.doikhang.room_not_found"));
        return null;
      }
      let roomData;
      try {
        roomData = JSON.parse(savedRoom);
      } catch (e) {
        console.error("Failed to parse admin_room from localStorage in QR method:", e);
        localStorage.removeItem("admin_room");
        showError(t("scoreboard.doikhang.connection_data_error"));
        return null;
      }

      let config = {
        method: "get",
        maxBodyLength: Infinity,
        baseURL: "http://localhost:6789/api/config/get-qr-active",
        params: {
          room_id: roomData.room_id,
        },
      };

      const response = await axios.request(config);
      if (response.status == 200) {
        console.log("QR Code generated successfully");
        return response.data.data.base64QR;
      }
    } catch (error) {
      console.error("Error generating QR code:", error);
      showError(t("scoreboard.doikhang.qr_generation_error"));
      return null;
    }
  };

  const handleReConnectionSocket = async () => {
    const confirmReconnect = await showConfirm(
      t("scoreboard.doikhang.confirm_reconnect_socket"),
      {
        confirmText: t('common.confirm'),
        cancelText: t('common.cancel'),
      }
    );
    if (confirmReconnect) {
      await initSocket(true);
    }
  };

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

  // ========== End Socket Connection Management ==========

  // Function để lưu button permissions về server
  const saveButtonPermissions = async () => {
    try {
      const params = {
        hien_thi_button_ket_thuc: buttonPermissions?.hien_thi_button_ket_thuc
          ? 1
          : 0,
        hien_thi_button_diem_1: buttonPermissions?.hien_thi_button_diem_1
          ? 1
          : 0,
        hien_thi_button_diem_2: buttonPermissions?.hien_thi_button_diem_2
          ? 1
          : 0,
        hien_thi_button_diem_3: buttonPermissions?.hien_thi_button_diem_3
          ? 1
          : 0,
        hien_thi_button_diem_5: buttonPermissions?.hien_thi_button_diem_5
          ? 1
          : 0,
        hien_thi_button_diem_10: buttonPermissions?.hien_thi_button_diem_10
          ? 1
          : 0,
        hien_thi_button_nhac_nho: buttonPermissions?.hien_thi_button_nhac_nho
          ? 1
          : 0,
        hien_thi_button_canh_cao: buttonPermissions?.hien_thi_button_canh_cao
          ? 1
          : 0,
        hien_thi_button_don_chan: buttonPermissions?.hien_thi_button_don_chan
          ? 1
          : 0,
        hien_thi_button_bien: buttonPermissions?.hien_thi_button_bien ? 1 : 0,
        hien_thi_button_nga: buttonPermissions?.hien_thi_button_nga ? 1 : 0,
        hien_thi_button_y_te: buttonPermissions?.hien_thi_button_y_te ? 1 : 0,
        hien_thi_button_thang: buttonPermissions?.hien_thi_button_thang ? 1 : 0,
        hien_thi_button_quay_lai: buttonPermissions?.hien_thi_button_quay_lai
          ? 1
          : 0,
        hien_thi_button_reset: buttonPermissions?.hien_thi_button_reset ? 1 : 0,
        hien_thi_button_lich_su: buttonPermissions?.hien_thi_button_lich_su
          ? 1
          : 0,
        hien_thi_button_cau_hinh: buttonPermissions?.hien_thi_button_cau_hinh
          ? 1
          : 0,
        hien_thi_button_ket_thuc: buttonPermissions?.hien_thi_button_ket_thuc
          ? 1
          : 0,
        hien_thi_button_tran_tiep_theo:
          buttonPermissions?.hien_thi_button_tran_tiep_theo ? 1 : 0,
        hien_thi_button_tran_truoc:
          buttonPermissions?.hien_thi_button_tran_truoc ? 1 : 0,
        hien_thi_button_hiep_phu: buttonPermissions?.hien_thi_button_hiep_phu
          ? 1
          : 0,
        hien_thi_thong_tin_nhac_nho:
          buttonPermissions?.hien_thi_thong_tin_nhac_nho ? 1 : 0,
        hien_thi_thong_tin_canh_cao:
          buttonPermissions?.hien_thi_thong_tin_canh_cao ? 1 : 0,
        hien_thi_thong_tin_don_chan:
          buttonPermissions?.hien_thi_thong_tin_don_chan ? 1 : 0,
        hien_thi_thong_tin_y_te: buttonPermissions?.hien_thi_thong_tin_y_te
          ? 1
          : 0,
      };

      const response = await axios.post(
        "http://localhost:6789/api/config/update-config-system",
        params,
      );
      if (response.data.success) {
        console.log("Lưu button permissions thành công");
        addActionToHistory(
          "config",
          null,
          0,
          t("scoreboard.doikhang.update_config"),
        );
        return true;
      }
    } catch (error) {
      console.error("Lỗi khi lưu button permissions:", error);
      await showError(t("scoreboard.doikhang.save_config_error"));
      return false;
    }
  };

  // Hàm fetch dữ liệu competition để cập nhật VĐV thắng
  const fetchCompetitionData = useCallback(async () => {
    try {
      if (!matchInfo.competition_dk_id) return;

      const response = await axios.get(
        `http://localhost:6789/api/competition-dk/${matchInfo.competition_dk_id}`,
      );
      if (response?.data?.success && response?.data?.data) {
        const competitionData = response.data.data;

        // Tìm row tương ứng với trận đấu hiện tại
        if (competitionData.data && matchInfo.row_index !== undefined) {
          const rowIndex = matchInfo.row_index + 1; // +1 vì row 0 là header
          const rowData = competitionData.data[rowIndex];

          if (rowData) {
            // Cập nhật thông tin VĐV nếu có thay đổi
            const newRedName = rowData[3] || "";
            const newRedUnit = rowData[4] || "";
            const newBlueName = rowData[6] || "";
            const newBlueUnit = rowData[7] || "";

            // Chỉ cập nhật nếu có thay đổi
            setMatchInfo((prev) => {
              const currentRedName = prev.red?.name || "";
              const currentRedUnit = prev.red?.unit || "";
              const currentBlueName = prev.blue?.name || "";
              const currentBlueUnit = prev.blue?.unit || "";

              if (
                newRedName !== currentRedName ||
                newRedUnit !== currentRedUnit ||
                newBlueName !== currentBlueName ||
                newBlueUnit !== currentBlueUnit
              ) {
                console.log("Đã cập nhật thông tin VĐV từ backend:", {
                  red: { name: newRedName, unit: newRedUnit },
                  blue: { name: newBlueName, unit: newBlueUnit },
                });

                return {
                  ...prev,
                  red: {
                    ...prev.red,
                    name: newRedName,
                    unit: newRedUnit,
                  },
                  blue: {
                    ...prev.blue,
                    name: newBlueName,
                    unit: newBlueUnit,
                  },
                };
              }

              return prev;
            });
          }
        }
      }
    } catch (error) {
      console.error("Error fetching competition data:", error);
    } finally {
    }
  }, [matchInfo.competition_dk_id, matchInfo.row_index]);

  // Debug log và setup polling
  useEffect(() => {
    // Initialize socket connection
    initSocket();

    // Fetch logos và config từ API
    fetchLogos();

    // Fetch dữ liệu competition lần đầu
    fetchCompetitionData();

    // TODO: Gửi thông tin về server
    emitSocketEvent("DK_INFO", {
      discipline: "DOIKHANG", // app giám định tự mở đúng bảng chấm
      match_id: matchData.match_id,
      match_no: t("scoreboard.doikhang.match_no") + " " + matchData.match_no,
      ten_giai_dau: matchData.ten_giai_dau,
      ten_mon_thi: matchData.ten_mon_thi,
      match_name: matchData.match_name,
      red: matchInfo?.red ?? { name: "", unit: "" },
      blue: matchInfo?.blue ?? { name: "", unit: "" },
      round:
        currentRound > (matchInfo.so_hiep || 3)
          ? `Hiệp phụ ${currentRound - (matchInfo.so_hiep || 3)}`
          : `Hiệp ${currentRound}`,
      stage: dkStageRef.current,
    });

    // Load current room with try/catch for safety
    const savedRoom = localStorage.getItem("admin_room");
    if (savedRoom) {
      try {
        const roomData = JSON.parse(savedRoom);
        setCurrentRoom(roomData);
      } catch (error) {
        console.error("Failed to parse admin_room from localStorage:", error);
        localStorage.removeItem("admin_room"); // clear corrupted data
      }
    }

    // Fetch devices list
    emitSocketEvent("ADMIN_FETCH_CONN", {});

    // Setup polling để cập nhật dữ liệu mỗi 5 giây
    const pollingInterval = setInterval(() => {
      fetchCompetitionData();
    }, 5000); // 5 giây

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      clearInterval(pollingInterval);
    };
  }, []);

  // F2 hotkey listener - Toggle secondary display window (Electron)
  useEffect(() => {
    const handleKeyPress = async (event) => {
      if (event.key === "F2") {
        event.preventDefault();
        // Figma A7g/A7j: ⇧F2 chỉ đổi màn của cửa sổ phụ, không mở/đóng cửa sổ
        if (event.shiftKey) {
          setSecondaryView((v) => (v === "live" ? "history" : v === "history" ? "bracket" : "live"));
          return;
        }

        const openPayload = () => ({
          matchInfo: displayMatchInfo,
          redScore: redScore,
          blueScore: blueScore,
          timeLeft: timeLeft,
          currentRound: currentRound,
          isRunning: isRunning,
          isBreakTime: isBreakTime,
          isMedicalTime: isMedicalTime,
          lsLogo: lsLogo,
          flashingRefs: flashingRefs,
          remindRed: remindRed,
          remindBlue: remindBlue,
          warnRed: warnRed,
          warnBlue: warnBlue,
          kickRed: kickRed,
          kickBlue: kickBlue,
          medicalRed: medicalRed,
          medicalBlue: medicalBlue,
          buttonPermissions: buttonPermissions,
          screenType: "doikhang",
        });
        // Toggle secondary display window
        if (!showSecondaryDisplay) {
          // Mở cửa sổ mới
          if (window.electron && window.electron.openSecondaryDisplay) {
            const result = await window.electron.openSecondaryDisplay(openPayload());
            console.log("🖥️ Secondary display opened:", result);
            setShowSecondaryDisplay(true);
          }
        } else {
          // Đóng cửa sổ
          if (window.electron && window.electron.closeSecondaryDisplay) {
            const result = await window.electron.closeSecondaryDisplay();
            console.log("🖥️ Secondary display closed:", result);
            if (result && result.success === false && window.electron.openSecondaryDisplay) {
              // Cửa sổ phụ đã bị đóng bằng chuột → F2 mở lại ngay (không phải bấm 2 lần)
              await window.electron.openSecondaryDisplay(openPayload());
              setShowSecondaryDisplay(true);
            } else {
              setShowSecondaryDisplay(false);
            }
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyPress);
    return () => window.removeEventListener("keydown", handleKeyPress);
  }, [
    showSecondaryDisplay,
    displayMatchInfo,
    redScore,
    blueScore,
    timeLeft,
    currentRound,
    isRunning,
    isBreakTime,
    isMedicalTime,
    lsLogo,
    flashingRefs,
    remindRed,
    remindBlue,
    warnRed,
    warnBlue,
    kickRed,
    kickBlue,
    medicalRed,
    medicalBlue,
    buttonPermissions,
  ]);

  // Update secondary display when data changes
  useEffect(() => {
    if (
      showSecondaryDisplay &&
      window.electron &&
      window.electron.updateSecondaryDisplay
    ) {
      const dataToUpdate = {
        matchInfo: displayMatchInfo,
        redScore: redScore,
        blueScore: blueScore,
        timeLeft: timeLeft,
        currentRound: currentRound,
        isRunning: isRunning,
        isBreakTime: isBreakTime,
        breakTimeLeft: breakTimeLeft,
        isMedicalTime: isMedicalTime,
        medicalTimeLeft: medicalTimeLeft,
        medicalTeam: medicalTeam,
        ready: ready,
        pauseMatch: pauseMatch,
        lsLogo: lsLogo,
        flashingRefs: flashingRefs,
        remindRed: remindRed,
        remindBlue: remindBlue,
        warnRed: warnRed,
        warnBlue: warnBlue,
        kickRed: kickRed,
        kickBlue: kickBlue,
        medicalRed: medicalRed,
        medicalBlue: medicalBlue,
        buttonPermissions: buttonPermissions,
        announcedWinner: announcedWinner,
        // Figma A7g/A7j: màn đang hiện + dữ liệu Lịch sử trận (bỏ tín hiệu GĐ lẻ để gói nhỏ)
        secondaryView: secondaryView,
        actionHistory: secondaryView === "history"
          ? actionHistory.filter((a) => a.actionType !== "score-ref" && a.actionType !== "score-miss")
          : [],
        roundHistory: secondaryView === "history" ? roundHistory : [],
        screenType: "doikhang",
      };
      console.log("🔄 [DoiKhang] Updating secondary display:", dataToUpdate);
      window.electron.updateSecondaryDisplay(dataToUpdate);
    }
  }, [
    showSecondaryDisplay,
    displayMatchInfo,
    redScore,
    blueScore,
    timeLeft,
    currentRound,
    isRunning,
    isBreakTime,
    breakTimeLeft,
    isMedicalTime,
    medicalTimeLeft,
    medicalTeam,
    ready,
    pauseMatch,
    lsLogo,
    flashingRefs,
    remindRed,
    remindBlue,
    warnRed,
    warnBlue,
    kickRed,
    kickBlue,
    medicalRed,
    medicalBlue,
    buttonPermissions,
    announcedWinner,
    secondaryView,
    actionHistory,
    roundHistory,
  ]);

  // Ref để lưu các handlers (tránh stale closure)
  const handlersRef = useRef({});

  // Update handlers ref mỗi khi các function thay đổi
  useEffect(() => {
    handlersRef.current = {
      toggleTimer,
      undoLastAction,
      redoLastAction, // Figma B1b: Ctrl Y
      handleScoreChange,
      handleRemind,
      handleWarn,
      handleWinner,
      handleMedical,
      resetTimer,
      setRedScore,
      setBlueScore,
      isBreakTime,
      btnPreviousMatch,
      btnNextMatch,
      handleKick,
      handleStopMedical,
    };
  });

  // Tự động tạm dừng timer khi mở modal hoặc đã chọn winner
  useEffect(() => {
    const shouldPause =
      showConnectionModal ||
      showConfigModal ||
      showHistoryModal ||
      showWinnerModal ||
      announcedWinner !== null;

    // CHỈ TẠM DỪNG, KHÔNG TỰ ĐỘNG RESUME
    if (shouldPause && isRunning && !isMedicalTime) {
      clearInterval(timerRef.current);
      setIsRunning(false);
      console.log("⏸️ Timer tạm dừng do mở modal hoặc đã chọn winner");
      // Figma B1: nhật ký có cả thao tác đồng hồ (kể cả tự tạm dừng khi mở hộp thoại)
      addActionToHistory("timer", null, 0, `Tạm dừng đồng hồ (tự động) · ${formatTime(timeLeft).main}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showConnectionModal, showConfigModal, showHistoryModal, showWinnerModal, announcedWinner]); // F1 (kết nối giám định) cũng dừng đồng hồ

  // Figma B1: ghi "Kết thúc thời gian y tế" (bấm dừng hoặc hết giờ) – loại "timer" để không bị đếm thành lần y tế
  useEffect(() => {
    const prev = prevMedicalRef.current;
    if (prev.active && !isMedicalTime) {
      addActionToHistory("timer", prev.team, 0, `Kết thúc thời gian y tế · ${formatTime(timeLeft).main}`);
    }
    prevMedicalRef.current = { active: isMedicalTime, team: medicalTeam || prev.team };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMedicalTime, medicalTeam]);

  // State cho chế độ bàn phím — đọc từ configSystem đã lưu
  const [keyboardMode, setKeyboardMode] = useState(
    matchInfo.config_system?.keyboard_mode || "vovinam"
  );
  const [showKeyboardModeToast, setShowKeyboardModeToast] = useState(false);

  // Sync keyboardMode khi config_system thay đổi (ví dụ chuyển trận)
  useEffect(() => {
    const savedMode = matchInfo.config_system?.keyboard_mode;
    if (savedMode && KEYBOARD_MODES[savedMode]) {
      setKeyboardMode(savedMode);
    }
  }, [matchInfo.config_system?.keyboard_mode]);

  // Hotkey handler - sử dụng keyboardConfig
  useEffect(() => {
    const handleKeyDown = createKeyDownHandler({
      mode: keyboardMode,
      onlineFeatures: features,
      handlers: handlersRef,
      showConfirm,
      btnGoBack,
      setShowConnectionModal,
      setShowConfigModal,
      setShowHistoryModal,
      setShowControlBar,
      onSwitchMode: () => {
        setKeyboardMode((prev) => {
          const next = getNextMode(prev);
          console.log(`⌨️ Chuyển chế độ bàn phím: ${prev} → ${next}`);
          // Hiện toast thông báo
          setShowKeyboardModeToast(true);
          setTimeout(() => setShowKeyboardModeToast(false), 2000);
          return next;
        });
      },
      showConfigModal,
      showHistoryModal,
      showConnectionModal,
      showMatchListModal,
      isConfirmOpen: !!modalProps?.isOpen,
      setShowMatchListModal,
      setIsSoundEnabled,
      // F2 do listener riêng (mở/đóng cửa sổ phụ) xử lý. Không truyền setShowSecondaryDisplay ở đây:
      // đổi state trong handler này làm React render lại và gỡ listener F2 trước khi nó kịp chạy
      // → state "đang mở" nhưng không có cửa sổ (phải bấm F2 nhiều lần).
    });

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showConfigModal, showHistoryModal, showConnectionModal, showMatchListModal, modalProps?.isOpen, keyboardMode]);

  // Hiển thị kết quả khi quay lại trận đã kết thúc
  useEffect(() => {
    if (
      showPreviousResult &&
      matchInfo.previous_status === "FIN" &&
      matchInfo.previous_winner
    ) {
      // Delay để đảm bảo component đã render xong
      const timer = setTimeout(() => {
        const winner = matchInfo.previous_winner;
        const scores = matchInfo.previous_scores || { red: 0, blue: 0 };

        // Set điểm số
        setRedScore(scores.red);
        setBlueScore(scores.blue);
        redScoreRef.current = scores.red;
        blueScoreRef.current = scores.blue;

        // Tạo winner data
        const winnerData = {
          team: winner,
          name: winner === "red" ? matchInfo.red.name : matchInfo.blue.name,
          score: winner === "red" ? scores.red : scores.blue,
          teamName: winner === "red" ? matchInfo.red.unit : matchInfo.blue.unit,
        };

        // Hiển thị animation thắng
        setAnnouncedWinner(winnerData);

        console.log(" Hiển thị kết quả trận đã kết thúc:", winnerData);
      }, 500);

      return () => clearTimeout(timer);
    }
  }, [
    showPreviousResult,
    matchInfo.previous_status,
    matchInfo.previous_winner,
    matchInfo.previous_scores,
  ]);

  // Update time when config changes
  useEffect(() => {
    setTimeLeft((matchInfo.thoi_gian_thi_dau || 180) * 10);
  }, [matchInfo.thoi_gian_thi_dau]);

  // Reset if rounds exceed config
  useEffect(() => {
    if (currentRound > (matchInfo.so_hiep || 3)) {
      setCurrentRound(1);
      resetTimer();
    }
  }, [matchInfo.so_hiep]);

  // TẮT BUTTON ĐIỂM KHI isBreakTime = true
  useEffect(() => {
    if (isBreakTime) {
      // thực hiện vô hiệu hoá nút
      setDisableRedButtons(true);
      setDisableBlueButtons(true);
    } else {
      setDisableRedButtons(false);
      setDisableBlueButtons(false);
    }
  }, [isBreakTime]);

  // Hotkeys (từ Timer.jsx) - Đã chuyển vào useEffect handleKeyDown bên dưới
  // useHotkeys("space", (e) => {
  //   e.preventDefault();
  //   if (isBreakTime) return;
  //   toggleTimer();
  // });

  // // Hotkey Ctrl+Z để undo
  // useHotkeys("ctrl+z", (e) => {
  //   e.preventDefault();
  //   if (isBreakTime) return;
  //   undoLastAction();
  // });

  // Hotkey F6 để hiển thị danh sách trận đấu
  // useHotkeys("f6", (e) => {
  //   e.preventDefault();
  //   fetchMatchesList();
  //   setShowMatchListModal(true);
  // });

  // Fetch danh sách trận đấu
  const fetchMatchesList = async () => {
    try {
      const competition_dk_id =
        matchInfo.competition_dk_id || extractCompetitionIdFromUrl(returnUrl);
      if (!competition_dk_id) {
        console.warn("Không tìm thấy competition_dk_id");
        return;
      }

      const response = await axios.get(
        `http://localhost:6789/api/competition-match/by-dk/${competition_dk_id}`,
      );

      if (response.data.success) {
        const matches = response.data.data.map((match) => ({
          id: match.id,
          match_no: match.match_no,
          red_name: match.red_name,
          red_unit: match.red_unit || "",
          red_country: match.red_country || "vietnam",
          blue_name: match.blue_name,
          blue_unit: match.blue_unit || "",
          blue_country: match.blue_country || "vietnam",
          // API trả match_status (WAI/IN/FIN) – trước đây đọc match.status (không có) nên mọi trận đều "Chờ thi đấu"
          status:
            { WAI: "PENDING", IN: "ONGOING", FIN: "FINISHED" }[match.match_status || match.status] ||
            match.match_status || match.status || "PENDING", // PENDING, ONGOING, FINISHED
          match_name: match.match_name || "",
          team_name: match.team_name || "",
          // DB lưu 'red'/'blue' (B6 huỷ kết quả ghi 'none') → chuẩn hoá thành "RED" | "BLUE" | null
          winner: ["red", "blue"].includes(String(match.winner || "").toLowerCase()) ? String(match.winner).toUpperCase() : null,
          // Figma A4: điểm cuối để ghi "Đỏ thắng 7–5"
          final_red_score: match.final_red_score ?? null,
          final_blue_score: match.final_blue_score ?? null,
        }));
        setMatchesList(matches);
      }
    } catch (error) {
      console.error("Lỗi khi tải danh sách trận đấu:", error);
    }
  };

  // Tải danh sách trận mỗi khi mở hộp thoại (F6 hoặc nút "Danh sách trận")
  useEffect(() => {
    if (showMatchListModal) fetchMatchesList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showMatchListModal]);

  // Figma A6: đổi trận thì quên mốc "Đã lưu lúc …" của trận cũ
  useEffect(() => {
    setResultSavedAt(null);
  }, [matchInfo.match_id]);

  // Figma B5: biết số trận để ở trận cuối nút "Trận sau" ghi "Về danh sách trận"
  useEffect(() => {
    const dkId = matchInfo.competition_dk_id || extractCompetitionIdFromUrl(returnUrl);
    if (!dkId) return undefined;
    let alive = true;
    axios
      .get(`http://localhost:6789/api/competition-dk/${dkId}`)
      .then((res) => {
        const rows = res?.data?.data?.data;
        if (alive && Array.isArray(rows)) setTotalMatches(Math.max(0, rows.length - 1)); // row 0 là header
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchInfo.competition_dk_id, returnUrl]);

  // Handler khi chọn trận từ modal
  const handleSelectMatch = (match) => {
    console.log("Đã chọn trận:", match);
  };

  // Handler khi bắt đầu/xem trận từ modal
  const handleStartMatch = async (match) => {
    try {
      console.log("Bắt đầu trận:", match);
      // Figma A4 → B5: bắt đầu trận khác khi trận hiện tại đang đấu (chưa lưu) thì hỏi lại
      if (matchInfo.match_status === "IN" && String(match.id) !== String(matchInfo.match_id)) {
        const leave = await confirmLeaveUnsaved(match.match_no);
        if (!leave) return;
      }

      // Cập nhật trạng thái trong modal ngay lập tức
      setMatchesList((prevMatches) =>
        prevMatches.map((m) =>
          m.id === match.id ? { ...m, status: "ONGOING" } : m,
        ),
      );

      // Cập nhật status trong database
      await axios.put(
        `http://localhost:6789/api/competition-match/${match.id}/status`,
        { status: "ONGOING" },
      );

      // Lấy competition_dk_id
      const competition_dk_id =
        matchInfo.competition_dk_id || extractCompetitionIdFromUrl(returnUrl);
      if (!competition_dk_id) {
        await showError(t("scoreboard.doikhang.competition_not_found"));
        return;
      }

      // Lấy dữ liệu sheet
      const sheetResponse = await axios.get(
        `http://localhost:6789/api/competition-dk/${competition_dk_id}`,
      );
      const competitionDkData = sheetResponse?.data?.data;
      if (!sheetResponse?.data?.success || !competitionDkData) {
        await showError(t("scoreboard.doikhang.load_match_data_error"));
        return;
      }

      // Tìm row tương ứng với match_no
      const targetRow = competitionDkData?.data[match.match_no];
      if (!targetRow) {
        await showError(t("scoreboard.doikhang.match_data_not_found"));
        return;
      }

      // Lấy thông tin match từ database để có config_system
      const matchResponse = await axios.get(
        `http://localhost:6789/api/competition-match/${match.id}`,
      );
      const matchFromDB = matchResponse?.data?.data;

      // Lấy config_system mặc định từ hệ thống nếu cần
      let configSystem = matchFromDB?.config_system || matchData.config_system;

      // Nếu không có config_system, lấy từ API
      if (!configSystem || Object.keys(configSystem).length === 0) {
        try {
          const configResponse = await axios.post(
            "http://localhost:6789/api/config/get-config-system",
          );
          if (configResponse?.data) {
            configSystem = configResponse.data;
            console.log(" Loaded default config_system from API");
          }
        } catch (configError) {
          console.warn(" Could not load default config_system:", configError);
          configSystem = {}; // Fallback to empty object
        }
      }

      // Tạo matchData mới với đầy đủ thông tin
      const newMatchData = {
        match_id: match.id,
        match_no: match.match_no,
        competition_dk_id: competition_dk_id,
        ten_giai_dau: competitionDkData.ten_giai_dau,
        ten_mon_thi: competitionDkData.ten_mon_thi,
        match_name: match.match_name,
        match_type: targetRow[2] || "DK",
        match_weight: targetRow[1] || "",
        match_level: targetRow[9] || "",
        red: {
          name: match.red_name || targetRow[3] || "",
          unit: match.red_unit || targetRow[4] || "",
          country: match.red_country || targetRow[5] || "vietnam",
        },
        blue: {
          name: match.blue_name || targetRow[6] || "",
          unit: match.blue_unit || targetRow[7] || "",
          country: match.blue_country || targetRow[8] || "vietnam",
        },
        // Sử dụng config_system đã lấy được
        config_system: configSystem,
        match_status: "ONGOING", // Đã cập nhật status
        row_index: match.match_no,
      };

      console.log("🚀 Navigating to match with data:", newMatchData);

      // Navigate với state mới
      navigate("/bang-diem/doi-khang", {
        state: { matchData: newMatchData, returnUrl },
        replace: true,
      });

      // Reload trang để load trận mới
      window.location.reload();
    } catch (error) {
      console.error("Lỗi khi chuyển trận:", error);
      await showError(t("scoreboard.doikhang.switch_match_error"));
    }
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

  // Format time với 0.1 giây - trả về object để hiển thị với font size khác nhau
  const formatTime = (timeInTenths) => {
    const totalSeconds = Math.floor(timeInTenths / 10);
    const tenths = timeInTenths % 10;
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return {
      main: `${minutes.toString().padStart(2, "0")}:${seconds
        .toString()
        .padStart(2, "0")}`,
      decimal: `.${tenths}`,
    };

  // Figma M19: mô tả trận đang dở cho hộp "Thoát DigiSports?" (đọc giá trị mới nhất lúc người dùng bấm đóng)
  closeInfoRef.current = () => {
    const name = [matchData.match_no && `Trận ${matchData.match_no}`, matchData.match_level, matchData.match_weight].filter(Boolean).join(" · ") || "Trận hiện tại";
    return [{ title: `${name} đang đếm giờ (hiệp ${currentRound}, còn ${formatTime(timeLeft).main})`, note: "Tự tạm dừng và lưu tới thao tác cuối" }];
  };
  };

  // Start break time (từ Timer.jsx)
  const startBreakTime = () => {
    setIsBreakTime(true);
    setBreakTimeLeft((matchInfo.thoi_gian_nghi || 60) * 10); // Lưu theo 0.1s
    setIsRunning(true);

    timerRef.current = setInterval(() => {
      setBreakTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          setIsBreakTime(false);
          setIsRunning(false);

          // Hết thời gian giải lao - Phát chuông
          playBell();

          setCurrentRound(currentRound + 1);

          const totalMainRounds = matchInfo.so_hiep || 3;
          const nextRound = currentRound + 1;

          // Set thời gian cho hiệp tiếp theo (theo 0.1s)
          if (nextRound > totalMainRounds) {
            setTimeLeft((matchInfo.thoi_gian_hiep_phu || 60) * 10);
          } else {
            setTimeLeft((matchInfo.thoi_gian_thi_dau || 180) * 10);
          }

          isHandlingRound.current = false;
          return 0;
        }
        return prev - 1;
      });
    }, 100); // 100ms = 0.1s
  };

  // Hanlde history
  const handleSaveHistory = () => {
    setReady(true);
    // Sử dụng refs để lấy điểm số mới nhất
    const currentRedScore = redScoreRef.current;
    const currentBlueScore = blueScoreRef.current;

    // TODO: Gọi API để lưu history
    const item_round = {
      match_id: matchInfo.match_id,
      round: currentRound,
      round_type: currentRound <= (matchInfo.so_hiep || 3) ? "main" : "extra",
      blue: {
        ten: matchInfo.blue?.name || "VĐV XANH",
        don_vi: matchInfo.blue?.unit || "",
        quoc_gia: matchInfo.blue?.country || "vietname",
        round: {
          score: currentBlueScore, // điểm
          remind: remindBlue, // nhác nhở
          warn: warnBlue, // cảnh cáo
          mins: 0, // trừ điểm
          incr: 0, // cộng điểm
          ref_log: [],
        },
        match: {
          score: currentBlueScore,
          remind: 0,
          warn: 0,
        },
      },
      red: {
        ten: matchInfo.red?.name || "VĐV ĐỎ",
        don_vi: matchInfo.red?.unit || "",
        quoc_gia: matchInfo.red?.country || "vietname",
        round: {
          score: currentRedScore, // điểm
          remind: remindRed, // nhác nhở
          warn: warnRed, // cảnh cáo
          mins: 0, // trừ điểm
          incr: 0, // cộng điểm
          ref_log: [],
        },
        match: {
          score: currentRedScore,
          remind: 0,
          warn: 0,
        },
      },
    };
    setRoundHistory([...roundHistory, item_round]);
  };

  // Handle round complete (từ Timer.jsx)
  const handleRoundComplete = () => {
    if (isHandlingRound.current) return;

    isHandlingRound.current = true;

    clearInterval(timerRef.current);

    // Kết thúc hiệp - Phát chuông
    playBell();

    const totalMainRounds = matchInfo.so_hiep || 3;
    const extraRounds = matchInfo.so_hiep_phu || 0;
    const totalRounds = totalMainRounds + extraRounds;

    // Lưu history sau mỗi hiệp
    handleSaveHistory();

    // Sử dụng refs để lấy điểm số mới nhất
    const currentRedScore = redScoreRef.current;
    const currentBlueScore = blueScoreRef.current;
    if (currentRound < totalMainRounds) {
      // Vẫn còn hiệp chính -> nghỉ giữa hiệp
      startBreakTime();
    } else if (currentRound === totalMainRounds && extraRounds > 0) {
      // Kết thúc hiệp chính, có hiệp phụ
      //  FIX: Kiểm tra điểm trước khi quyết định chạy hiệp phụ
      if (currentRedScore === currentBlueScore) {
        // Điểm hòa -> Chạy hiệp phụ
        console.log(
          `Kết thúc hiệp ${currentRound}: Điểm hòa ${currentRedScore}-${currentBlueScore} -> Chạy hiệp phụ`,
        );
        startBreakTime();
      } else {
        // Đã có người thắng -> Kết thúc trận luôn
        console.log(
          `${t("scoreboard.doikhang.end_match")} ${currentRound}: ${currentRedScore > currentBlueScore ? t("scoreboard.doikhang.red_team") : t("scoreboard.doikhang.blue_team")} ${t("scoreboard.doikhang.winner")} ${currentRedScore}-${currentBlueScore}`,
        );
        setIsRunning(false);
        isHandlingRound.current = false;
        btnFinishMatch(currentRedScore, currentBlueScore);
      }
    } else if (currentRound < totalRounds) {
      // Đang trong hiệp phụ (không phải hiệp phụ cuối) -> nghỉ giữa các hiệp phụ
      startBreakTime();
    } else {
      // Kết thúc tất cả hiệp
      setIsRunning(false);
      isHandlingRound.current = false;
      btnFinishMatch(currentRedScore, currentBlueScore);
    }
    // TODO: Gửi thông tin về server
    emitSocketEvent("DK_INFO", {
      discipline: "DOIKHANG", // app giám định tự mở đúng bảng chấm
      match_id: matchData.match_id,
      match_no: "Trận " + matchData.match_no,
      ten_giai_dau: matchData.ten_giai_dau,
      ten_mon_thi: matchData.ten_mon_thi,
      match_name: matchData.match_name,
      red: matchInfo?.red ?? { name: "", unit: "" },
      blue: matchInfo?.blue ?? { name: "", unit: "" },
      round:
        currentRound > (matchInfo.so_hiep || 3)
          ? `Hiệp phụ ${currentRound - (matchInfo.so_hiep || 3)}`
          : `Hiệp ${currentRound}`,
      stage: dkStageRef.current,
    });
  };

  // Toggle timer (từ Timer.jsx)
  const toggleTimer = async () => {
    // Tránh gọi trùng lặp
    if (isTogglingTimer.current) return;
    isTogglingTimer.current = true;

    try {
      // Không cho phép start/pause khi đang trong thời gian y tế
      if (isMedicalTime) {
        await showError(
          t("scoreboard.doikhang.medical_error"),
        );
        return;
      }

      // kiếm tra có vận động viên thắng không nếu có thì hiển thị thông báo
      if (announcedWinner) {
        // Figma B6: nói rõ kết quả nào bị huỷ; nút an toàn "Giữ kết quả" là mặc định
        const confirmed = await showDanger(
          t("scoreboard.doikhang.continue_match_body", "Kết quả đã lưu sẽ bị huỷ, trận quay lại trạng thái đang đấu từ thời điểm dừng. Điểm và nhật ký được giữ nguyên."),
          {
            title: t("scoreboard.doikhang.continue_match_title", { no: matchInfo?.match_no ?? "", defaultValue: "Huỷ kết quả trận {{no}} và thi đấu tiếp?" }),
            // Figma B6: ô tóm tắt "Đỏ thắng 7 – 5 · Thắng điểm · lưu lúc 10:52:14"; nút an toàn là nút chính (Esc),
            // nút huỷ kết quả chỉ viền đỏ, không nhận phím
            detail: announcedWinner?.team
              ? [
                  `${announcedWinner.team === "red" ? t("ui.matchlist.red_won", "Đỏ thắng") : t("ui.matchlist.blue_won", "Xanh thắng")} ${redScore} – ${blueScore}`,
                  announcedWinner.reason ? t(`scoreboard.doikhang.${announcedWinner.reason}`) : null,
                  resultSavedAt ? t("ui.doikhang.saved_at_lower", { time: formatClock(resultSavedAt), defaultValue: "lưu lúc {{time}}" }) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : undefined,
            safePrimary: true,
            cancelKey: "Esc",
            confirmText: t("scoreboard.doikhang.continue_match_ok", "Huỷ kết quả, thi đấu tiếp"),
            cancelText: t("scoreboard.doikhang.continue_match_keep", "Giữ kết quả"),
          },
        );
        if (confirmed === false) return;
        setAnnouncedWinner(null);
        setResultSavedAt(null); // Figma B6: kết quả đã huỷ
        // cập nhật lại thông trạng thái
        const currentStatus = matchInfo.match_status;
        if (currentStatus === "FIN") {
          try {
            // xoá history trước đó
            // tạo thông tin trận
            console.log("🔄 Cập nhật trạng thái từ FIN → IN");
            await axios.put(
              `http://localhost:6789/api/competition-match/${matchInfo.match_id}/status`,
              {
                status: "IN",
                winner: "none",
              },
            );
            // Cập nhật matchInfo
            setMatchInfo({ ...matchInfo, match_status: "IN" });
            console.log(" Đã cập nhật trạng thái thành IN");
          } catch (error) {
            console.error(" Lỗi khi cập nhật trạng thái:", error);
            await showError(
              "Lỗi khi cập nhật trạng thái trận đấu: " +
              (error.response?.data?.message || error.message),
            );
            return; // Dừng lại nếu lỗi
          }
        }
      }
      setReady(false);
      setPauseMatch(false);
      const totalMainRounds = matchInfo.so_hiep || 3;
      const extraRounds = matchInfo.so_hiep_phu || 0;
      const totalRounds = totalMainRounds + extraRounds;
      if (currentRound === totalRounds && timeLeft === 0) {
        return;
      }

      // Kiểm tra match_status nếu trạng thái = 'WAI' thì gọi API cập nhật trạng thái 'IN'
      if (!isRunning && !isBreakTime) {
        const currentStatus = matchInfo.match_status;
        if (currentStatus === "WAI") {
          try {
            console.log("🔄 Cập nhật trạng thái từ WAI → IN");
            await axios.put(
              `http://localhost:6789/api/competition-match/${matchInfo.match_id}/status`,
              {
                status: "IN",
              },
            );
            // Cập nhật matchInfo
            setMatchInfo({ ...matchInfo, match_status: "IN" });
            console.log(" Đã cập nhật trạng thái thành IN");
          } catch (error) {
            console.error(" Lỗi khi cập nhật trạng thái:", error);
            await showError(
              "Lỗi khi cập nhật trạng thái trận đấu: " +
              (error.response?.data?.message || error.message),
            );
            return; // Dừng lại nếu lỗi
          }
        }
      }

      if (isBreakTime) {
        if (isRunning) {
          clearInterval(timerRef.current);
          setIsRunning(false);
        } else {
          setIsRunning(true);
          timerRef.current = setInterval(() => {
            setBreakTimeLeft((prev) => {
              if (prev <= 1) {
                clearInterval(timerRef.current);
                setIsBreakTime(false);
                setIsRunning(false);

                // Hết thời gian giải lao - Phát chuông
                playBell();

                const nextRound = currentRound + 1;
                setCurrentRound(nextRound);

                // Nếu hiệp tiếp theo là hiệp phụ (> so_hiep), dùng thời gian hiệp phụ (theo 0.1s)
                if (nextRound > totalMainRounds) {
                  setTimeLeft((matchInfo.thoi_gian_hiep_phu || 60) * 10);
                } else {
                  setTimeLeft((matchInfo.thoi_gian_thi_dau || 180) * 10);
                }

                isHandlingRound.current = false;
                return 0;
              }
              return prev - 1;
            });
          }, 100); // 100ms = 0.1s
        }
      } else {
        if (isRunning) {
          clearInterval(timerRef.current);
          setIsRunning(false);
          // Figma B1: ghi thao tác đồng hồ để tra lại khi có khiếu nại (không hoàn tác)
          addActionToHistory("timer", null, 0, `Tạm dừng đồng hồ · ${formatTime(timeLeft).main}`);
        } else {
          // Bắt đầu hiệp - Chỉ phát chuông khi mới bắt đầu hiệp đấu
          const rMaxTime =
            currentRound > totalMainRounds
              ? (matchInfo.thoi_gian_hiep_phu || 60) * 10
              : (matchInfo.thoi_gian_thi_dau || 180) * 10;
          if (timeLeft === rMaxTime) {
            playBell();
          }
          // Figma B1: ghi thao tác đồng hồ (bắt đầu hiệp / tiếp tục)
          addActionToHistory(
            "timer",
            null,
            0,
            `${timeLeft === rMaxTime ? "Bắt đầu hiệp" : "Tiếp tục đồng hồ"} · ${formatTime(timeLeft).main}`,
          );

          setIsRunning(true);
          timerRef.current = setInterval(() => {
            setTimeLeft((prev) => {
              if (prev <= 1) {
                handleRoundComplete();
                return 0;
              }
              return prev - 1;
            });
          }, 100); // 100ms = 0.1s
        }
      }
    } finally {
      isTogglingTimer.current = false;
    }
  };

  // Get status text (từ Timer.jsx)
  const getStatusText = () => {
    const totalMainRounds = matchInfo.so_hiep || 3;
    const extraRounds = matchInfo.so_hiep_phu || 0;
    const totalRounds = totalMainRounds + extraRounds;

    if (currentRound === totalRounds && timeLeft === 0) {
      return t("scoreboard.doikhang.match_finished");
    }
    if (isBreakTime) {
      return t("scoreboard.common.rest_period");
    }
    return isRunning ? t("scoreboard.doikhang.match_in_progress") : t("scoreboard.doikhang.match_paused");
  };

  // Hàm tracking action
  // extra (tuỳ chọn): applied = phần thay đổi thực sự (sau giới hạn -99 / 0), scoreTeam = bên được đổi điểm
  // (Biên cộng điểm đối thủ), referrers = các GĐ đã bấm. redScore/blueScore giữ nguyên nghĩa "tỉ số lúc ghi".
  const addActionToHistory = (actionType, team, value, description, extra = {}) => {
    // Figma B1: cột "Tỉ số sau"
    const scoreDelta = actionType === "score" ? Number(extra.applied ?? value) || 0 : 0;
    const scoreSide = extra.scoreTeam || team;
    const action = {
      ...extra,
      redScoreAfter: redScore + (scoreSide === "red" ? scoreDelta : 0),
      blueScoreAfter: blueScore + (scoreSide === "blue" ? scoreDelta : 0),
      id: Date.now(),
      timestamp: new Date().toISOString(),
      time: formatTime(timeLeft).main + formatTime(timeLeft).decimal,
      round: currentRound,
      actionType, // 'score', 'remind', 'warn', 'kick', 'medical', 'timer', 'winner'
      team, // 'red', 'blue', 'both', null
      value, // số điểm thay đổi
      description, // mô tả chi tiết
      redScore,
      blueScore,
      remindRed,
      remindBlue,
      warnRed,
      warnBlue,
      kickRed,
      kickBlue,
    };
    setActionHistory((prev) => {
      // Figma B1b: có thao tác điểm/lỗi mới thì các thao tác đã gỡ không "Làm lại" được nữa
      if (!UNDOABLE_TYPES.includes(actionType)) return [action, ...prev];
      return [action, ...prev.map((a) => (a.undone && a.redoable ? { ...a, redoable: false } : a))];
    });
  };

  // Figma B1b: gỡ (sign = -1) hoặc áp lại (sign = +1) đúng phần thay đổi đã ghi của một thao tác điểm/lỗi
  const applyActionDelta = (a, sign) => {
    const d = sign * (Number(a.applied ?? a.value) || 0);
    if (!d) return;
    const side = a.scoreTeam || a.team;
    if (a.actionType === "score") {
      if (side === "red") {
        setRedScore((prev) => {
          const newScore = prev + d;
          redScoreRef.current = newScore;
          return newScore;
        });
      } else if (side === "blue") {
        setBlueScore((prev) => {
          const newScore = prev + d;
          blueScoreRef.current = newScore;
          return newScore;
        });
      }
    } else if (a.actionType === "remind") {
      (side === "red" ? setRemindRed : setRemindBlue)((prev) => Math.max(0, prev + d));
    } else if (a.actionType === "warn") {
      (side === "red" ? setWarnRed : setWarnBlue)((prev) => Math.max(0, prev + d));
    } else if (a.actionType === "kick") {
      (side === "red" ? setKickRed : setKickBlue)((prev) => Math.max(0, prev + d));
    }
  };

  // Hàm undo action cuối
  // Figma B1b: vào sau ra trước – chỉ gỡ thao tác điểm/lỗi (score/remind/warn/kick) mới nhất chưa gỡ.
  // Đồng hồ, y tế, tín hiệu GĐ (score-ref/score-miss), thắng… chỉ ghi để tra. Dòng đã gỡ vẫn ở nhật ký (gạch ngang).
  const undoLastAction = () => {
    const target = findUndoTarget(actionHistory);
    if (!target || target === undoGuardRef.current) return;
    undoGuardRef.current = target;
    applyActionDelta(target, -1);
    undoSeqRef.current += 1;
    const seq = undoSeqRef.current;
    const undoneAt = new Date().toISOString();
    setActionHistory((prev) =>
      prev.map((a) => (a === target ? { ...a, undone: true, redoable: true, undoneAt, undoSeq: seq } : a)),
    );
    setHistoryNotice({ kind: "undo", action: target, at: Date.now() });
  };

  // Figma B1b: Làm lại (Ctrl Y) khôi phục thao tác vừa gỡ
  const redoLastAction = () => {
    const target = findRedoTarget(actionHistory);
    if (!target || target === undoGuardRef.current) return;
    undoGuardRef.current = target;
    applyActionDelta(target, +1);
    setActionHistory((prev) =>
      prev.map((a) => {
        if (a !== target) return a;
        const { undone, redoable, undoneAt, undoSeq, ...rest } = a; // eslint-disable-line no-unused-vars
        return rest;
      }),
    );
    setHistoryNotice({ kind: "redo", action: target, at: Date.now() });
    if (target.actionType === "score") setTimeout(() => checkAbsoluteScore(), 100);
  };

  // Hàm kiểm tra điểm tuyệt đối
  const checkAbsoluteScore = () => {
    // Kiểm tra cấu hình có bật tính điểm tuyệt đối không
    const isAbsoluteScoreEnabled =
      matchInfo.config_system?.cau_hinh_tinh_diem_tuyet_doi;
    if (!isAbsoluteScoreEnabled) {
      return; // Không bật tính năng này
    }

    const khoangDiemTuyetToi =
      matchInfo.config_system?.khoang_diem_tuyet_toi || 10;
    const currentRedScore = redScoreRef.current;
    const currentBlueScore = blueScoreRef.current;
    const scoreDiff = Math.abs(currentRedScore - currentBlueScore);

    // Nếu chênh lệch điểm >= khoang_diem_tuyet_toi
    if (scoreDiff >= khoangDiemTuyetToi) {
      const winner = currentRedScore > currentBlueScore ? "red" : "blue";
      const winnerName =
        winner === "red" ? matchInfo.red.name : matchInfo.blue.name;
      const winnerScore = winner === "red" ? currentRedScore : currentBlueScore;
      const winnerTeamName =
        winner === "red" ? matchInfo.red.unit : matchInfo.blue.unit;

      console.log(
        `🏆 ĐIỂM TUYỆT ĐỐI: Chênh lệch ${scoreDiff} điểm >= ${khoangDiemTuyetToi} → ${winnerName} thắng tuyệt đối!`,
      );

      // Dừng timer
      if (isRunning) {
        clearInterval(timerRef.current);
        setIsRunning(false);
      }

      // Tạo winner data
      const winnerData = {
        team: winner,
        name: winnerName,
        score: winnerScore,
        teamName: winnerTeamName,
      };

      // Phát âm thanh chiến thắng
      playVictory();

      // Hiển thị modal công bố người thắng
      setAnnouncedWinner(winnerData);
      setShowWinnerAnnouncementModal(true);
      setPauseMatch(true);

      // Lưu lịch sử
      addActionToHistory(
        "winner",
        winner,
        0,
        `[SYS] ${winnerName} thắng tuyệt đối (chênh lệch ${scoreDiff} điểm)`,
      );
    }
  };

  // Hàm xử lý điểm số
  const handleScoreChange = (team, value) => {
    const teamName = team === "red" ? t("scoreboard.doikhang.red_team") : t("scoreboard.doikhang.blue_team");
    const action = value > 0 ? `+${value}` : `${value}`;

    if (team === "red") {
      setRedScore((prev) => {
        const newScore = Math.max(-99, prev + value);
        redScoreRef.current = newScore; // Cập nhật ref
        return newScore;
      });
    } else {
      setBlueScore((prev) => {
        const newScore = Math.max(-99, prev + value);
        blueScoreRef.current = newScore; // Cập nhật ref
        return newScore;
      });
    }

    // Figma B1b: ghi phần đổi thực sự (giới hạn -99) để Hoàn tác/Làm lại trả đúng điểm
    const scoreBefore = team === "red" ? redScore : blueScore;
    addActionToHistory("score", team, value, `[BTN] ${teamName} ${action}`, {
      applied: Math.max(-99, scoreBefore + value) - scoreBefore,
    });

    // Kiểm tra điểm tuyệt đối sau khi cập nhật điểm
    setTimeout(() => checkAbsoluteScore(), 100);
  };

  // Hàm xử lý nhắc nhở
  const handleRemind = (team, value) => {
    const teamName = team === "red" ? t("scoreboard.doikhang.red_team") : t("scoreboard.doikhang.blue_team");
    const action = value > 0 ? "+" : "-";

    // Phát âm thanh Nhắc nhở (chỉ khi +1)
    if (value > 0) {
      playActionSound(team, "remind");
    }

    if (team === "red") {
      setRemindRed((prev) => Math.max(0, prev + value));
    } else {
      setRemindBlue((prev) => Math.max(0, prev + value));
    }

    addActionToHistory(
      "remind",
      team,
      value,
      `[BTN] ${teamName} Nhắc nhở ${action}1`,
      // Figma B1b: -1 khi đang 0 không đổi gì → Hoàn tác cũng không được cộng lại
      { applied: Math.max(0, (team === "red" ? remindRed : remindBlue) + value) - (team === "red" ? remindRed : remindBlue) },
    );
  };

  // Hàm xử lý cảnh cáo
  const handleWarn = (team, value) => {
    const teamName = team === "red" ? t("scoreboard.doikhang.red_team") : t("scoreboard.doikhang.blue_team");
    const action = value > 0 ? "+" : "-";

    // Phát âm thanh Cảnh cáo (chỉ khi +1)
    if (value > 0) {
      playActionSound(team, "warn");
    }

    if (team === "red") {
      setWarnRed((prev) => Math.max(0, prev + value));
    } else {
      setWarnBlue((prev) => Math.max(0, prev + value));
    }

    addActionToHistory(
      "warn",
      team,
      value,
      `[BTN] ${teamName} Cảnh cáo ${action}1`,
      // Figma B1b: ghi phần đổi thực sự (không âm)
      { applied: Math.max(0, (team === "red" ? warnRed : warnBlue) + value) - (team === "red" ? warnRed : warnBlue) },
    );
  };

  // Hàm xử lý công nhận đòn chân
  const handleKick = (team, value) => {
    const teamName = team === "red" ? t("scoreboard.doikhang.red_team") : t("scoreboard.doikhang.blue_team");
    const action = value > 0 ? "+" : "-";

    if (team === "red") {
      setKickRed((prev) => Math.max(0, prev + value));
    } else {
      setKickBlue((prev) => Math.max(0, prev + value));
    }

    addActionToHistory(
      "kick",
      team,
      value,
      `[BTN] ${teamName} Đòn chân ${action}1`,
      // Figma B1b: ghi phần đổi thực sự (không âm)
      { applied: Math.max(0, (team === "red" ? kickRed : kickBlue) + value) - (team === "red" ? kickRed : kickBlue) },
    );
  };

  // Hàm xử lý Biên (áp dụng theo cấu hình)
  const handleBien = (team) => {
    const teamName = team === "red" ? t("scoreboard.doikhang.red_team") : t("scoreboard.doikhang.blue_team");
    const opponentTeam = team === "red" ? "blue" : "red";
    const opponentTeamName = opponentTeam === "red" ? t("scoreboard.doikhang.red_team") : t("scoreboard.doikhang.blue_team");

    // Phát âm thanh Biên
    playActionSound(team, "outline");

    // Lấy cấu hình điểm biên
    const apDungDiemBienTru = matchInfo.config_system?.ap_dung_diem_bien_tru;
    const apDungDiemBienCong = matchInfo.config_system?.ap_dung_diem_bien_cong;
    const diemBienTru = parseInt(matchInfo.config_system?.diem_bien_tru || 1);
    const diemBienCong = parseInt(matchInfo.config_system?.diem_bien_cong || 1);

    let historyMessage = "";
    // Figma B1b: trước đây ghi value 0 nên Hoàn tác Biên không trả điểm – ghi rõ bên bị đổi + phần đổi
    let bienExtra = {};

    // TH1: Ưu tiên điểm trừ nếu cả 2 cùng bật
    if (apDungDiemBienTru) {
      const before = team === "red" ? redScore : blueScore;
      bienExtra = { scoreTeam: team, applied: Math.max(-99, before - diemBienTru) - before };
      // Trừ điểm VĐV ra biên
      if (team === "red") {
        setRedScore((prev) => {
          const newScore = Math.max(-99, prev - diemBienTru);
          redScoreRef.current = newScore;
          return newScore;
        });
      } else {
        setBlueScore((prev) => {
          const newScore = Math.max(-99, prev - diemBienTru);
          blueScoreRef.current = newScore;
          return newScore;
        });
      }
      historyMessage = `[BTN] ${teamName} Biên: -${diemBienTru} điểm ${teamName}`;
    }
    // TH2: Chỉ cộng điểm cho đối thủ (khi trừ điểm tắt)
    else if (apDungDiemBienCong) {
      bienExtra = { scoreTeam: opponentTeam, applied: diemBienCong };
      // Cộng điểm cho đối thủ
      if (opponentTeam === "red") {
        setRedScore((prev) => {
          const newScore = Math.max(-99, prev + diemBienCong);
          redScoreRef.current = newScore;
          return newScore;
        });
      } else {
        setBlueScore((prev) => {
          const newScore = Math.max(-99, prev + diemBienCong);
          blueScoreRef.current = newScore;
          return newScore;
        });
      }
      historyMessage = `[BTN] ${teamName} Biên: +${diemBienCong} điểm ${opponentTeamName}`;
    }
    // TH3: Không áp dụng điểm biên
    else {
      historyMessage = `[BTN] ${teamName} Biên: Không áp dụng điểm`;
    }

    addActionToHistory("score", team, 0, historyMessage, bienExtra);

    // Kiểm tra điểm tuyệt đối sau khi cập nhật điểm
    setTimeout(() => checkAbsoluteScore(), 100);
  };

  // Hàm xử lý Ngã (team đối thủ được cộng điểm)
  const handleNga = (fallenTeam) => {
    const fallenTeamName = fallenTeam === "red" ? t("scoreboard.doikhang.red_team") : t("scoreboard.doikhang.blue_team");
    const scoringTeam = fallenTeam === "red" ? "blue" : "red";
    const scoringTeamName = scoringTeam === "red" ? t("scoreboard.doikhang.red_team") : t("scoreboard.doikhang.blue_team");

    // Phát âm thanh Ngã
    playActionSound(fallenTeam, "down");

    // Cộng điểm cho đội đối thủ
    if (scoringTeam === "red") {
      setRedScore((prev) => {
        const newScore = Math.max(-99, prev + 1);
        redScoreRef.current = newScore; // Cập nhật ref
        return newScore;
      });
    } else {
      setBlueScore((prev) => {
        const newScore = Math.max(-99, prev + 1);
        blueScoreRef.current = newScore; // Cập nhật ref
        return newScore;
      });
    }
    addActionToHistory(
      "score",
      scoringTeam,
      1,
      `[BTN] ${fallenTeamName} Ngã : +1 điểm ${scoringTeamName}`,
    );

    // Kiểm tra điểm tuyệt đối sau khi cập nhật điểm
    setTimeout(() => checkAbsoluteScore(), 100);
  };

  // Hàm xử lý y tế
  const handleMedical = (team, value) => {
    if (value) {
      // Tăng số lần gọi y tế
      if (team === "red") {
        setMedicalRed(medicalRed + value);
      } else {
        setMedicalBlue(medicalBlue + value);
      }
      return;
    }

    // nếu đang hoạt động thì gọi handleStopMedical (dùng ref để tránh stale closure)
    if (medicalTimerRef.current) {
      handleStopMedical();
      return;
    }

    const teamName = team === "red" ? t("scoreboard.doikhang.red_team") : t("scoreboard.doikhang.blue_team");
    setPauseMatch(false);
    // Lưu trạng thái timer chính và tạm dừng
    wasRunningBeforeMedical.current = isRunning;
    if (isRunning) {
      clearInterval(timerRef.current);
      setIsRunning(false);
      console.log("⏸️ Tạm dừng timer chính do y tế");
    }

    // Kích hoạt thời gian y tế
    setIsMedicalTime(true);
    setMedicalTeam(team);
    setMedicalTimeLeft((matchInfo.thoi_gian_y_te || 120) * 10); // Lưu theo 0.1s


    // Tăng số lần gọi y tế
    if (team === "red") {
      setMedicalRed(medicalRed + 1);
    } else {
      setMedicalBlue(medicalBlue + 1);
    }

    addActionToHistory("medical", team, 0, `[BTN] ${teamName} ${t("scoreboard.doikhang.medical")}`);
    console.log(`🏥 Medical for ${team} - ${matchInfo.thoi_gian_y_te}s`);

    // Bắt đầu đếm ngược thời gian y tế (dùng ref riêng)
    if (medicalTimerRef.current) {
      clearInterval(medicalTimerRef.current);
    }
    medicalTimerRef.current = setInterval(() => {
      setMedicalTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(medicalTimerRef.current);
          medicalTimerRef.current = null;
          setIsMedicalTime(false);
          setMedicalTeam(null);
          wasRunningBeforeMedical.current = false;
          console.log(" Hết thời gian y tế");
          return 0;
        }
        return prev - 1;
      });
    }, 100); // 100ms = 0.1s
  };

  // Hàm lưu kết quả trận đấu
  const saveMatchResult = async (winner, winnerText) => {
    try {
      // Chuẩn bị dữ liệu kết quả
      const matchResult = {
        match_id: matchInfo.match_id,
        status: "FIN", // Finished
        red_score: redScore,
        blue_score: blueScore,
        red_remind: remindRed,
        blue_remind: remindBlue,
        red_warn: warnRed,
        blue_warn: warnBlue,
        red_kick: kickRed,
        blue_kick: kickBlue,
        winner: winner, // 'red', 'blue', null (hòa)
        total_rounds: currentRound,
        final_time: formatTime(timeLeft).main + formatTime(timeLeft).decimal,
        action_history: actionHistory.filter((a) => !a.undone), // Lưu lịch sử thao tác (Figma B1b: bỏ dòng đã hoàn tác như trước)
        round_history: roundHistory, // Lưu lịch sử từng hiệp
        finished_at: new Date().toISOString(),
        // Thông tin bổ sung
        match_no: matchInfo.match_no,
        // weight_class: matchInfo.weight_class,
        // red_athlete_id: matchInfo.red_athlete_id,
        // red_athlete_name: matchInfo.red_athlete_name,
        // blue_athlete_id: matchInfo.blue_athlete_id,
        // blue_athlete_name: matchInfo.blue_athlete_name,
        // competition_id: matchInfo.competition_id,
        // category_id: matchInfo.category_id,
      };

      console.log("Saving match result:", matchResult);

      // Gọi API lưu kết quả
      const response = await axios.post(
        "http://localhost:6789/api/matches/finish",
        matchResult,
      );

      if (response.data.success) {
        await showSuccess(t("scoreboard.doikhang.save_result_success"));

        // Tracking action
        addActionToHistory(
          "finish",
          winner,
          0,
          `Kết thúc trận đấu - ${winnerText} ${winner ? "THẮNG" : ""}`,
        );

        // Chuyển về màn hình quản lý
        navigate(returnUrl, {
          state: {
            message: t("scoreboard.doikhang.match_ended"),
            matchResult: matchResult,
          },
        });
      } else {
        throw new Error(response.data.message || t("scoreboard.doikhang.save_result_failed"));
      }
    } catch (error) {
      console.error("Error finishing match:", error);
      await showError(
        `${t("scoreboard.doikhang.save_result_error")}: ${error.message}\n\n${t("scoreboard.doikhang.error_detail")}`,
      );
    }
  };

  // Helper function để extract competition_dk_id từ returnUrl
  const extractCompetitionIdFromUrl = (url) => {
    // URL format: /management/competition-data/:id
    const match = url.match(/\/management\/competition-data\/(\d+)/);
    return match ? match[1] : null;
  };

  // ---------- Thao tác nút "KẾT THÚC" ----------- //
  // setAnnouncedWinner | setAnnouncedWinner | setIsFinishingMatch | setShowWinnerModal
  // Hàm kết thúc trận đấu
  const btnFinishMatch = async (
    finalRedScore = null,
    finalBlueScore = null,
  ) => {
    // TH1: nhấn nút Thắng -> Nhấn nút 'Kết thúc'
    // TH2: nhán nút 'Kết thúc'
    // TH3: Tự động gọi hàm khi kết thúc thời gian

    // Sử dụng điểm số được truyền vào hoặc điểm số hiện tại
    const currentRedScore = finalRedScore !== null ? finalRedScore : redScore;
    const currentBlueScore =
      finalBlueScore !== null ? finalBlueScore : blueScore;

    // 1. Đã xác định VĐV thắng
    if (announcedWinner) {
      btnNextMatch();
      return;
    }

    // 2. Chưa xác định nên tính toán điểm RED-BLUE
    if (currentRedScore > currentBlueScore) {
      const winnerData = {
        team: "red",
        name: matchInfo.red.name,
        score: currentRedScore,
        teamName: matchInfo.red.unit,
      };
      // Phát âm thanh chiến thắng
      playVictory();
      setAnnouncedWinner(winnerData);
    } else if (currentBlueScore > currentRedScore) {
      const winnerData = {
        team: "blue",
        name: matchInfo.blue.name,
        score: currentBlueScore,
        teamName: matchInfo.blue.unit,
      };
      // Phát âm thanh chiến thắng
      playVictory();
      setAnnouncedWinner(winnerData);
    } else {
      // Điểm bằng nhau - hiển thị modal chọn winner

      setIsFinishingMatch(true); // Đánh dấu đang kết thúc trận đấu
      setShowWinnerModal(true);
      return;
    }
    // Lưu kết quả
    // await saveMatchResult(winner, winnerText);
  };

  // [KHÔNG DÙNG] Hàm xử lý khi chọn winner từ modal Sau khi nhấn "btnFinishMatch"
  // Hiện tại khôg dùng
  const handleSelectWinner = async (winner) => {
    if (announcedWinner) {
      btnNextMatch();
      return;
    }
    setShowWinnerModal(false);
    const winnerText =
      winner === "red"
        ? matchInfo.red.name || t("scoreboard.doikhang.red_team").toUpperCase()
        : matchInfo.blue.name || t("scoreboard.doikhang.blue_team").toUpperCase();

    // Kiểm tra xem có đang kết thúc trận đấu không
    if (isFinishingMatch) {
      // hiệu ứng chiến thắng
      setAnnouncedWinner({
        team: winner,
        name: winnerText,
        score: winner === "red" ? redScore : blueScore,
        teamName: winner === "red" ? matchInfo.red.unit : matchInfo.blue.unit,
      });
    } else {
      // Chỉ hiển thị thông tin (từ nút "Thắng")
      const teamName =
        winner === "red" ? matchInfo.red.unit : matchInfo.blue.unit;
      // Hiển thị modal công bố thay vì alert
      setAnnouncedWinner({
        team: winner,
        name: winnerText,
        score: winner === "red" ? redScore : blueScore,
        teamName: teamName,
      });
      // Hiển thị hiệu ứng trên bảng điểm
      setShowWinnerAnnouncementModal(true);
      // Thêm vào lịch sử
      addActionToHistory(
        "winner",
        winner,
        0,
        `Chọn ${teamName} (${winnerText}) thắng`,
      );
      // Lưu trạn đấu
    }
  };

  // ---------- Thao tác nút "THẮNG"    ----------- //
  const handleWinner = (team, quick) => {
    const teamName = team === "red" ? matchInfo.red.unit : matchInfo.blue.unit;
    const athleteName =
      team === "red"
        ? matchInfo.red.name || t("scoreboard.doikhang.red_team").toUpperCase()
        : matchInfo.blue.name || t("scoreboard.doikhang.blue_team").toUpperCase();

    // Hiển thị modal công bố vận động viên thắng
    const winnerData = {
      team: team,
      name: athleteName,
      score: team === "red" ? redScore : blueScore,
      teamName: teamName,
    };

    // Phát âm thanh chiến thắng
    playVictory();

    // setReady | setIsRunning | setIsBreakTime
    setPauseMatch(true);
    if (!quick) {
      setAnnouncedWinner(winnerData);
      setShowWinnerAnnouncementModal(true);
      // Thêm vào lịch sử
    } else {
      setAnnouncedWinner(winnerData);
      setShowWinnerModal(false);
      setIsFinishingMatch(false);
    }
  };

  const btnClearWinner = () => {
    setAnnouncedWinner(null);
    setShowWinnerAnnouncementModal(false);
  };

  const btnReturnWinner = () => {
    setAnnouncedWinner(null);
    setShowWinnerAnnouncementModal(false);
  };

  // Figma A6 (BUG-21): lưu kết quả trận (winner + FIN, bản ghi lịch sử cuối, đẩy VĐV thắng vào trận win.N).
  // Trước đây chỉ chạy khi bấm "Trận sau"; nay gọi ngay khi "Xác nhận & Kết thúc", và "Trận sau" gọi lại nếu chưa lưu được.
  const saveFinishedMatch = async (winner) => {
    const currentStatus = matchInfo.match_status;
    console.log(`🔄 Lưu kết quả trận đấu (status: ${currentStatus} -> FIN)`);

    // Lưu winner và cập nhật status = FIN
    await axios.put(
      `http://localhost:6789/api/competition-match/${matchInfo.match_id}/winner`,
      {
        winner: winner,
      },
    );

    // Lưu history cuối cùng
    await axios.post(
      `http://localhost:6789/api/competition-match/${matchInfo.match_id}/history`,
      {
        match_id: matchInfo.match_id,
        red_score: redScore,
        blue_score: blueScore,
        red_remind: remindRed,
        blue_remind: remindBlue,
        red_warn: warnRed,
        blue_warn: warnBlue,
        red_mins: 0,
        blue_mins: 0,
        red_incr: 0,
        blue_incr: 0,
        round: currentRound,
        round_type:
          currentRound > (matchInfo.so_hiep || 3) ? "EXTRA" : "NORMAL",
        confirm_attack: 0,
        status: "FIN",
        action_type: "finish",
        action_by: winner,
        notes: "Kết thúc trận đấu",
        logs: actionHistory.filter((a) => !a.undone), // Figma B1b: thao tác đã hoàn tác không lưu (như trước)
        roundHistory: roundHistory,
      },
    );
    console.log(" Đã lưu kết quả trận đấu vào database");

    // Tự động cập nhật VĐV thắng vào các trận tiếp theo
    const winnerName =
      winner === "red" ? matchInfo.red?.name : matchInfo.blue?.name;
    const winnerUnit =
      winner === "red" ? matchInfo.red?.unit : matchInfo.blue?.unit;
    const updateCount = await updateWinnerToNextMatches(
      matchInfo.match_no,
      winner,
      winnerName,
      winnerUnit,
    );
    if (updateCount > 0) {
      console.log(
        ` Đã tự động cập nhật ${updateCount} trận tiếp theo với VĐV thắng: ${winnerName}`,
      );
    }

    const savedAt = new Date();
    setMatchInfo((prev) => ({ ...prev, match_status: "FIN", winner }));
    setResultSavedAt(savedAt);
    return savedAt;
  };

  const btnConfirmWinner = async (reason) => {
    console.log("🏆 Xác nhận VĐV thắng với lý do:", reason);
    if (announcedWinner) {
      setAnnouncedWinner({
        ...announcedWinner,
        reason: reason
      });
    }
    setShowWinnerAnnouncementModal(false);
    // Figma A6 (BUG-21): lưu ngay khi Xác nhận & Kết thúc. Lỗi mạng thì để "Trận sau" lưu lại ("Lưu và mở trận …")
    if (announcedWinner?.team && matchInfo.match_id) {
      try {
        await saveFinishedMatch(announcedWinner.team);
      } catch (error) {
        console.error(" Lỗi khi lưu kết quả trận:", error);
        showError(t("ui.doikhang.save_result_later", "Chưa lưu được kết quả trận. Bấm Trận sau để lưu lại."));
      }
    }
  };

  // Hàm tự động cập nhật VĐV thắng vào các trận tiếp theo
  const updateWinnerToNextMatches = async (
    currentMatchNo,
    winner,
    winnerName,
    winnerUnit,
  ) => {
    try {
      const competition_dk_id = matchInfo.competition_dk_id;
      if (!competition_dk_id) {
        console.log(" Không có competition_dk_id, bỏ qua cập nhật.");
        return 0;
      }

      console.log(
        "🔍 Tìm kiếm pattern win." + currentMatchNo + " trong danh sách...",
      );
      console.log("🏆 VĐV thắng:", { name: winnerName, unit: winnerUnit });

      // Nếu không có VĐV thắng, không cần cập nhật
      if (!winnerName) {
        console.log(" Không có thông tin VĐV thắng, bỏ qua cập nhật.");
        return 0;
      }

      // Lấy dữ liệu competition
      const response = await axios.get(
        `http://localhost:6789/api/competition-dk/${competition_dk_id}`,
      );
      if (!response?.data?.success || !response?.data?.data) {
        console.log(" Không thể lấy dữ liệu competition, bỏ qua cập nhật.");
        return 0;
      }

      const competitionData = response.data.data;
      const allRows = competitionData.data.slice(1); // Bỏ header

      // Pattern để tìm: "win.1", "win.2", etc.
      const winPattern = `win.${currentMatchNo}`;
      const updateRequests = [];
      let updateCount = 0;

      // Duyệt qua tất cả các hàng để tìm pattern
      for (let i = 0; i < allRows.length; i++) {
        const rowData = allRows[i];
        let needUpdate = false;
        let updatedRow = [...rowData];

        // Kiểm tra từng cell trong row
        for (let j = 0; j < rowData.length; j++) {
          const cellValue = String(rowData[j] || "")
            .toLowerCase()
            .trim();

          if (cellValue === winPattern.toLowerCase()) {
            // Tìm thấy pattern, cập nhật tên VĐV thắng
            console.log(
              ` Tìm thấy "${winPattern}" tại trận ${updatedRow[0]}, cột ${j}`,
            );

            updatedRow[j] = winnerName;
            needUpdate = true;

            // Nếu cột tiếp theo là đơn vị, cập nhật luôn
            if (j + 1 < rowData.length) {
              updatedRow[j + 1] = winnerUnit;
            }

            updateCount++;
          }
        }

        // Nếu có cập nhật, gọi API để lưu
        if (needUpdate) {
          console.log(
            `📝 Cập nhật backend - Trận ${updatedRow[0]}: ${winnerName} (${winnerUnit})`,
          );

          updateRequests.push(
            axios
              .put(
                `http://localhost:6789/api/competition-dk/${competition_dk_id}/row/${i}`,
                { data: updatedRow },
              )
              .then(() => {
                console.log(` Đã cập nhật backend - Trận ${updatedRow[0]}`);
              })
              .catch((err) => {
                console.error(
                  ` Lỗi cập nhật backend - Trận ${updatedRow[0]}:`,
                  err,
                );
                throw err;
              }),
          );
        }
      }

      // Chờ tất cả requests hoàn thành
      if (updateRequests.length > 0) {
        console.log(
          `⏳ Đang cập nhật ${updateRequests.length} trận vào backend...`,
        );
        await Promise.all(updateRequests);
        console.log(
          ` Đã cập nhật thành công ${updateRequests.length} trận vào backend!`,
        );
      } else {
        console.log("ℹ️ Không tìm thấy trận nào cần cập nhật.");
      }

      return updateCount;
    } catch (error) {
      console.error(" Error updating winner to next matches:", error);
      return 0;
    }
  };

  // Figma B5: rời trận đang đấu (chưa lưu) sang trận khác – nói rõ dữ liệu nào mất; "Ở lại" là nút chính (Esc/Enter),
  // nút bỏ trận chỉ viền đỏ, không nhận phím – phải bấm chuột. Dùng cho ◀ Trận trước và "Bắt đầu" trận khác ở F6 (A4).
  const confirmLeaveUnsaved = (targetNo) => {
    const curNo = matchInfo.match_no;
    const totalMain = matchInfo.so_hiep || 3;
    return showDanger(
      t("ui.doikhang.b5_body", {
        no: curNo,
        prev: targetNo,
        defaultValue: "Điểm, lỗi và nhật ký của trận {{no}} chưa được lưu và sẽ mất. Trận {{prev}} sẽ mở với kết quả đã lưu.",
      }),
      {
        title: t("ui.doikhang.b5_title", { no: curNo, defaultValue: "Rời trận {{no}} khi chưa kết thúc?" }),
        detail: `${t("scoreboard.doikhang.match_no", "Trận")} ${curNo} · ${
          currentRound > totalMain ? `Hiệp phụ ${currentRound - totalMain}` : `Hiệp ${currentRound}/${totalMain}`
        } · Đỏ ${redScore} – ${blueScore} Xanh · còn ${formatTime(timeLeft).main}`,
        safePrimary: true,
        cancelText: t("ui.doikhang.stay_match", { no: curNo, defaultValue: "Ở lại trận {{no}}" }),
        cancelKey: "Esc",
        confirmText: t("ui.doikhang.b5_leave", { no: curNo, prev: targetNo, defaultValue: "Bỏ trận {{no}}, mở trận {{prev}}" }),
      },
    );
  };

  // ---------- Thao tác nút "T.TRƯỚC"  ----------- //
  // Hàm quay lại trận trước
  const btnPreviousMatch = async () => {
    try {
      // 1. Kiểm tra trận đang diễn ra - Hỏi xác nhận
      const currentStatus = matchInfo.match_status;
      // IN: đăng trong trận thì hỏi bỏ qua

      if (["IN"].includes(currentStatus)) {
        // Figma B5: hộp "Rời trận … khi chưa kết thúc?"
        const confirmed = await confirmLeaveUnsaved(Number(matchInfo.match_no) - 1);
        if (!confirmed) {
          return; // User hủy
        }
      }

      // 2. Lấy competition_dk_id từ returnUrl hoặc matchInfo
      const competition_dk_id =
        matchInfo.competition_dk_id || extractCompetitionIdFromUrl(returnUrl);
      if (!competition_dk_id) {
        await showError(
          "Không tìm thấy thông tin giải đấu. Quay về màn hình quản lý.",
        );
        navigate(returnUrl);
        return;
      }

      // 3. Lấy dữ liệu sheet
      const sheetResponse = await axios.get(
        `http://localhost:6789/api/competition-dk/${competition_dk_id}`,
      );
      const competitionDkData = sheetResponse?.data?.data;
      if (!sheetResponse?.data?.success || !sheetResponse?.data?.data) {
        await showError(t("scoreboard.doikhang.load_previous_match_error"));
        navigate(returnUrl);
        return;
      }

      // 4. Tìm trận trước
      const currentMatch = matchInfo.match_no;
      if (currentMatch <= 1) {
        await showAlert(t("scoreboard.doikhang.first_match"));
        return;
      }

      const previousRow = competitionDkData?.data[currentMatch - 1]; // -1 vì quay lại trận trước
      if (!previousRow) {
        await showError(t("scoreboard.doikhang.previous_match_not_found"));
        return;
      }

      // 5. Lấy danh sách matches và tìm match trước
      const matchesResponse = await axios.get(
        `http://localhost:6789/api/competition-match/by-dk/${competition_dk_id}`,
      );
      const allMatches = matchesResponse.data.success
        ? matchesResponse.data.data
        : [];
      const previousMatch = allMatches.find(
        (m) => m.match_no == previousRow[0],
      );
      console.log("previousMatch: ", previousMatch);
      // N6: trận đã chuyển sang máy khác thì máy này không vào được
      if (previousMatch?.transfer_state === "OUT") {
        showError(t("ui.court.locked", "Trận {{no}} đã chuyển sang {{peer}}. Chấm ở máy đó hoặc lấy lại về máy này", { no: previousMatch.match_no, peer: String(previousMatch.transfer_peer || "").split(" · ")[0] || "máy khác" }));
        return;
      }
      let matchId = null;
      let matchStatus = "WAI";
      let winner = null;
      let finalScores = { red: 0, blue: 0 };

      if (!previousMatch) {
        // Tạo mới nếu chưa có
        const createResponse = await axios.post(
          "http://localhost:6789/api/competition-match",
          {
            competition_dk_id: competition_dk_id,
            match_no: previousRow[0] || "",
            row_index: previousRow[0] || "",
            red_name: previousRow[3] || "",
            blue_name: previousRow[6] || "",
            config_system: matchInfo.config_system || {},
          },
        );
        matchId = createResponse.data.data?.id;
      } else {
        matchId = previousMatch.id;
        matchStatus = previousMatch.match_status;
        winner = previousMatch.winner;

        // Nếu trận đã kết thúc, lấy kết quả cuối cùng từ history
        if (matchStatus === "FIN") {
          const historyResponse = await axios.get(
            `http://localhost:6789/api/competition-match/${matchId}/history`,
          );
          if (
            historyResponse.data.success &&
            historyResponse.data.data.length > 0
          ) {
            const lastHistory = historyResponse.data.data[0]; // Đã sort DESC
            finalScores.red = lastHistory.red_score || 0;
            finalScores.blue = lastHistory.blue_score || 0;
          }
        }
      }

      // 6. Cập nhật matchInfo
      setMatchInfo({
        ...matchInfo,
        match_id: matchId || "",
        match_no: previousRow[0] || "",
        match_weight: previousRow[1] || "",
        match_type: previousRow[2] || "",
        match_level: previousRow[9] || "",
        red: {
          name: previousRow[3] || "",
          unit: previousRow[4] || "",
          country: previousRow[5] || "",
        },
        blue: {
          name: previousRow[6] || "",
          unit: previousRow[7] || "",
          country: previousRow[8] || "",
        },
        row_index: previousRow[0] || "",
        match_status: matchStatus,
        winner: winner,
        // Thêm thông tin kết quả nếu trận đã kết thúc
        previous_status: matchStatus === "FIN" ? matchStatus : undefined,
        previous_winner: matchStatus === "FIN" ? winner : undefined,
        previous_scores: matchStatus === "FIN" ? finalScores : undefined,
      });

      console.log("Updated matchInfo: ", matchInfo);

      // 7. Navigate sang trận trước
      navigate("/bang-diem/doi-khang", {
        state: {
          matchData: matchData,
          returnUrl: returnUrl,
          // Thêm flag để biết là quay lại trận đã kết thúc
          showPreviousResult: matchStatus === "FIN" && winner ? true : false,
        },
        replace: true,
      });
      resetTimer();
    } catch (error) {
      console.error(" Lỗi khi quay lại trận trước:", error);
      await showError(
        "Lỗi khi quay lại trận trước: " +
        (error.response?.data?.message || error.message),
      );
    }
  };

  // ---------- Thao tác nút "T.SAU"    ----------- //
  const btnNextMatch = async () => {
    // Trạng thái trong trận 'IN' cần xác nhận trước khi thực thi
    try {
      // 1. Kiểm tra trạng thái trận hiện tại
      const currentStatus = matchInfo.match_status || "WAI";

      // Figma A6: đã có người thắng → hộp tóm tắt kết quả và trận kế tiếp (Enter mở trận sau, Esc ở lại).
      // Bản cũ hỏi chung chung "kết thúc trận…?" rồi mới lưu; nay kết quả đã lưu từ "Xác nhận & Kết thúc" (BUG-21),
      // chưa lưu được (lỗi mạng / tự kết thúc khi hết giờ) thì nút chính là "Lưu và mở trận N".
      if (announcedWinner?.team) {
        const winner = announcedWinner.team; // 'red' hoặc 'blue'
        const saved = currentStatus === "FIN";
        const curNo = matchInfo.match_no;
        const dkIdA6 = matchInfo.competition_dk_id || extractCompetitionIdFromUrl(returnUrl);
        let nextRowA6;
        if (dkIdA6) {
          try {
            const res = await axios.get(`http://localhost:6789/api/competition-dk/${dkIdA6}`);
            const rows = res?.data?.data?.data;
            if (Array.isArray(rows)) nextRowA6 = rows[Number(curNo) + 1] || null; // +1 vì row 0 là header
          } catch (e) {
            console.warn("Không tải được trận kế tiếp cho hộp A6:", e?.message);
          }
        }
        const isLast = nextRowA6 === null;
        const nextNo = nextRowA6?.[0] ?? Number(curNo) + 1;
        const reasonLabel = announcedWinner.reason ? t(`scoreboard.doikhang.${announcedWinner.reason}`) : "";
        const okA6 = await showConfirm(
          <NextMatchSummary
            matchNo={curNo}
            winner={winner}
            reasonLabel={reasonLabel}
            red={matchInfo.red}
            blue={matchInfo.blue}
            redScore={redScore}
            blueScore={blueScore}
            saved={saved}
            savedAt={resultSavedAt}
            next={
              nextRowA6
                ? { no: nextNo, red: nextRowA6[3], redUnit: nextRowA6[4], blue: nextRowA6[6], blueUnit: nextRowA6[7] }
                : null
            }
          />,
          {
            title: isLast
              ? t("ui.doikhang.a6_title_last", "Về danh sách trận?")
              : t("ui.doikhang.a6_title", { no: nextNo, defaultValue: "Mở trận {{no}}?" }),
            confirmText: isLast
              ? saved
                ? t("ui.doikhang.back_to_list", "Về danh sách trận")
                : t("ui.doikhang.save_back_to_list", "Lưu và về danh sách trận")
              : saved
                ? t("ui.doikhang.open_match", { no: nextNo, defaultValue: "Mở trận {{no}}" })
                : t("ui.doikhang.save_open_match", { no: nextNo, defaultValue: "Lưu và mở trận {{no}}" }),
            cancelText: t("ui.doikhang.stay_match", { no: curNo, defaultValue: "Ở lại trận {{no}}" }),
            cancelKey: "Esc",
            confirmKey: "Enter",
          },
        );
        if (!okA6) return;
        if (!saved) {
          try {
            await saveFinishedMatch(winner);
          } catch (error) {
            console.error(" Lỗi khi lưu kết quả trận:", error);
            await showError(
              t("ui.doikhang.save_failed_stay", {
                no: curNo,
                defaultValue: "Chưa lưu được kết quả trận {{no}}. Kiểm tra kết nối rồi bấm Trận sau để thử lại.",
              }),
            );
            return;
          }
        }
        if (isLast) {
          navigate(returnUrl);
          return;
        }
      } else if (currentStatus === "IN") {
        // Figma A6: chưa có người thắng → mở hộp chọn người thắng trước (hoà: chọn Đỏ/Xanh; không hoà: công bố bên dẫn điểm)
        if (redScore === blueScore) {
          setIsFinishingMatch(true);
          setShowWinnerModal(true);
        } else {
          handleWinner(redScore > blueScore ? "red" : "blue");
        }
        return;
      } else {
        console.log(" Trận đã kết thúc / chưa bắt đầu, chuyển sang trận tiếp theo");
      }

      // 2. Lấy competition_dk_id từ returnUrl hoặc matchInfo
      const competition_dk_id =
        matchInfo.competition_dk_id || extractCompetitionIdFromUrl(returnUrl);
      if (!competition_dk_id) {
        await showError(
          "Không tìm thấy thông tin giải đấu. Quay về màn hình quản lý.",
        );
        navigate(returnUrl);
        return;
      }
      // 3. Lấy dữ liệu sheet để tạo matchData cho trận tiếp theo
      const sheetResponse = await axios.get(
        `http://localhost:6789/api/competition-dk/${competition_dk_id}`,
      );
      const competitionDkData = sheetResponse?.data?.data;
      if (!sheetResponse?.data?.success || !sheetResponse?.data?.data) {
        await showError(t("scoreboard.doikhang.load_next_match_error"));
        navigate(returnUrl);
        return;
      }

      const currentMatch = matchInfo.match_no;
      const nextRow = competitionDkData?.data[currentMatch + 1]; // +1 vì row 0 là header
      if (!nextRow) {
        await showAlert(t("scoreboard.doikhang.last_match"));
        navigate(returnUrl);
        return;
      }
      // kiểm tra nextRow có match_id không | nếu không có thì tạo mới
      // lấy danh sách match theo competition_dk_id và kiểm tra match_no có tồn tại không| nếu tồn tại thì lấy id = match_id | không tồn tại thì gọi API create match để lấy id
      // // 3. Lấy danh sách tất cả matches
      const matchesResponse = await axios.get(
        `http://localhost:6789/api/competition-match/by-dk/${competition_dk_id}`,
      );
      const allMatches = matchesResponse.data.success
        ? matchesResponse.data.data
        : [];
      const nextMatch = allMatches.find((m) => m.match_no == nextRow[0]);
      // N6: trận đã chuyển sang máy khác thì máy này không vào được
      if (nextMatch?.transfer_state === "OUT") {
        showError(t("ui.court.locked", "Trận {{no}} đã chuyển sang {{peer}}. Chấm ở máy đó hoặc lấy lại về máy này", { no: nextMatch.match_no, peer: String(nextMatch.transfer_peer || "").split(" · ")[0] || "máy khác" }));
        return;
      }
      let matchId = null;
      if (!nextMatch) {
        // tạo mới
        const createResponse = await axios.post(
          "http://localhost:6789/api/competition-match",
          {
            competition_dk_id: competition_dk_id,
            match_no: nextRow[0] || "",
            row_index: nextRow[0] || "",
            red_name: nextRow[3] || "",
            blue_name: nextRow[6] || "",
            config_system: matchInfo.config_system || {},
          },
        );
        matchId = createResponse.data.data?.id;
        // cập nhật status = IN
        // tạm tắt debug next/prev
        if (createResponse.data.data?.status == "WAI") {
          await axios.put(
            `http://localhost:6789/api/competition-match/${matchId}/status`,
            {
              status: "IN",
            },
          );
        }
      } else {
        matchId = nextMatch.id;
        // nextMatch.winner != null thì set winner
        // tạm tắt debug next/prev
        if (nextMatch?.status == "WAI") {
          await axios.put(
            `http://localhost:6789/api/competition-match/${matchId}/status`,
            {
              status: "IN",
            },
          );
        }
      }

      // 4. Cập nhật matchInfo
      setMatchInfo({
        ...matchInfo,
        match_id: matchId || "",
        match_no: nextRow[0] || "",
        match_weight: nextRow[1] || "",
        match_type: nextRow[2] || "",
        match_level: nextRow[9] || "",
        red: {
          name: nextRow[3] || "",
          unit: nextRow[4] || "",
          country: nextRow[5] || "",
        },
        blue: {
          name: nextRow[6] || "",
          unit: nextRow[7] || "",
          country: nextRow[8] || "",
        },
        match_status: nextMatch?.match_status || "IN",
        row_index: nextRow[0] || "",
        // Xóa thông tin kết quả cũ
        previous_status: undefined,
        previous_winner: undefined,
        previous_scores: undefined,
        winner: undefined,
      });

      navigate("/bang-diem/doi-khang", {
        state: {
          matchData: matchData,
          returnUrl: returnUrl,
        },
        replace: true, // Replace để không tạo history entry mới
      });

      // Không cần clear state ở đây vì component sẽ re-render với matchData mới
      setShowWinnerModal(false);
      setShowWinnerAnnouncementModal(false);
      isHandlingRound.current = false;
      setSelectedWinner(null);
      setIsRunning(false);
      setTimeLeft((matchInfo.thoi_gian_thi_dau || 180) * 10); // Reset theo 0.1s
      setCurrentRound(1);
      setIsBreakTime(false);
      setBreakTimeLeft(0);
      //
      resetTimer();

      // dùng khi trạng thái trấn trạn thi đấu sau có dữ liệu
      // Trận sau vừa được tạo (chưa có trong danh sách) → nextMatch undefined
      if (nextMatch?.winner != null) {
        // tạo animation winner
        const winnerData = {
          team: nextMatch.winner,
          name: nextMatch.winner === "red" ? nextRow[3] : nextRow[6],
          score:
            nextMatch.winner === "red"
              ? nextMatch.red_score
              : nextMatch.blue_score,
          teamName: nextMatch.winner === "red" ? nextRow[4] : nextRow[7],
        };
        setAnnouncedWinner(winnerData);
        setAnnouncedWinner(winnerData);
        console.log("winnerData: ", winnerData);
      }
    } catch (error) {
      console.error(" Lỗi khi chuyển trận:", error);
      await showError(
        "Lỗi khi chuyển sang trận tiếp theo: " +
        (error.response?.data?.message || error.message),
      );
    }
  };

  // ---------- Thao tác nút "Thoát"    ----------- //
  const btnGoBack = async () => {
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

  // ---------- Thao tác nút "Reset"    ----------- //
  // Reset timer (từ Timer.jsx)
  const resetTimer = () => {
    clearInterval(timerRef.current);
    clearInterval(medicalTimerRef.current);
    medicalTimerRef.current = null;
    setIsRunning(false);
    setTimeLeft((matchInfo.thoi_gian_thi_dau || 180) * 10); // Reset theo 0.1s
    setCurrentRound(1);
    setIsBreakTime(false);
    setBreakTimeLeft(0);
    setIsMedicalTime(false); // Reset thời gian y tế
    setMedicalTimeLeft(0);
    setMedicalTeam(null);
    setRoundHistory([]);
    setActionHistory([]);
    // Figma B1: reset không ghi "Kết thúc y tế" vào nhật ký mới; xoá tín hiệu GĐ đang chờ
    prevMedicalRef.current = { active: false, team: null };
    pendingRefsRef.current = { red: [], blue: [] };
    setAnnouncedWinner(null);
    setReady(true);
    setIsFinishingMatch(false);
    setShowWinnerModal(false);
    setShowWinnerAnnouncementModal(false);
    isHandlingRound.current = false;
    setSelectedWinner(null);
    setDisableRedButtons(false);
    setDisableBlueButtons(false);
    setRemindRed(0);
    setRemindBlue(0);
    setWarnRed(0);
    setWarnBlue(0);
    setKickRed(0);
    setKickBlue(0);
    setMedicalRed(0);
    setMedicalBlue(0);
    setRedScore(0);
    setBlueScore(0);
    redScoreRef.current = 0;
    blueScoreRef.current = 0;
  };

  // ---------- Thao tác nút "Lịch sử"  ----------- //
  const btnShowHistory = () => {
    setShowHistoryModal(true);
  };

  // ---------- Thao tác nút "Cấu hình" ----------- //
  const btnSetting = () => {
    setShowConfigModal(true);
  };
  // ---------- Thao tác nút "Hiệp phụ" ----------- //
  const btnExtraRound = () => {
    // Force chuyển sang thời gian nghỉ và sau đó chuyển qua hiệp phụ

    // 1. Dừng timer hiện tại nếu đang chạy
    if (timerRef.current) {
      clearInterval(timerRef.current);
    }

    // 2. Set currentRound = tổng số hiệp chính (để hiệp tiếp theo là hiệp phụ 1)
    const totalMainRounds = matchInfo.so_hiep || 3;
    setCurrentRound(totalMainRounds);

    // 3. Bắt đầu thời gian nghỉ giải lao
    setIsBreakTime(true);
    setBreakTimeLeft((matchInfo.thoi_gian_nghi || 60) * 10); // Lưu theo 0.1s
    setIsRunning(true);

    // 4. Chạy đếm ngược thời gian nghỉ
    timerRef.current = setInterval(() => {
      setBreakTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          setIsBreakTime(false);
          setIsRunning(false);

          // 5. Chuyển sang hiệp phụ 1
          setCurrentRound(totalMainRounds + 1);

          // 6. Set thời gian hiệp phụ
          setTimeLeft((matchInfo.thoi_gian_hiep_phu || 60) * 10);

          return 0;
        }
        return prev - 1;
      });
    }, 100); // 100ms = 0.1s
  };

  // ngưng thời gian y tế 
  const handleStopMedical = () => {
    clearInterval(medicalTimerRef.current);
    medicalTimerRef.current = null;
    setIsMedicalTime(false);
    setMedicalTeam(null);
    setMedicalTimeLeft(0);
    console.log(" Kết thúc thời gian y tế");
    if (wasRunningBeforeMedical.current) {
      console.log("▶️ Timer chính đã tạm dừng trước y tế - nhấn Space để tiếp tục");
      wasRunningBeforeMedical.current = false;
    }
  }

  // ================== GIAO DIỆN ==================
  const boardConfig = matchInfo.config_system || matchData.config_system || {};
  const soHiep = matchInfo.so_hiep || 3;
  const activeKeymap = getKeymap(keyboardMode, features);
  const systemKeys = getSystemKeys(features);
  const hint = (action) => formatKeyHint(activeKeymap[action]);
  const sysHint = (name) => formatKeyHint(systemKeys[name]);

  // Đồng hồ: khi nghỉ giữa hiệp hiển thị thời gian nghỉ (như trước)
  const shownTime = formatTime(isBreakTime ? breakTimeLeft : timeLeft);
  const roundMaxTime =
    currentRound > soHiep
      ? (matchInfo.thoi_gian_hiep_phu || 60) * 10
      : (matchInfo.thoi_gian_thi_dau || 180) * 10;
  const startPauseLabel = (
    isRunning
      ? t("scoreboard.doikhang.pause")
      : timeLeft === roundMaxTime
        ? t("scoreboard.doikhang.start")
        : t("scoreboard.doikhang.continue")
  ).toUpperCase();

  // Băng thông báo (giữ nguyên điều kiện hiển thị cũ, y tế ưu tiên)
  const bannerMode = pauseMatch
    ? null
    : isMedicalTime
      ? "medical"
      : isBreakTime
        ? "break"
        : !isRunning && !ready
          ? "paused"
          : null;

  // Bấm nút = bấm phím hệ thống (dùng cho F2 để giữ đúng luồng mở/đóng màn hình phụ)
  const pressSystemKey = (key) => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  };

  const refName = t("scoreboard.doikhang.referrer_name");
  const judgeCount = matchInfo.config_system?.so_giam_dinh || 3;
  const judges = Array.from({ length: judgeCount }, (_, index) => {
    const no = index + 1;
    const device = referrerDevices.find((d) => Number(d.referrer) === no);
    return {
      no,
      ready: !!device?.ready,
      connected: !!device?.connected,
      label: `${refName}${no}`,
    };
  });

  const gridRows = matchInfo.he_diem || 2;
  const gridCols = matchInfo.so_giam_dinh || 3;

  const sideActions = (team) => ({
    score: (value) => handleScoreChange(team, value),
    remind: (value) => handleRemind(team, value),
    warn: (value) => handleWarn(team, value),
    kick: (value) => handleKick(team, value),
    bien: () => handleBien(team),
    nga: () => handleNga(team),
    medical: () => handleMedical(team),
    winner: () => handleWinner(team),
  });

  return (
    <ScoreboardFrame style={getScoreboardBackground(boardConfig, "doikhang")}>
      <ScoreboardHeader
        logos={lsLogo}
        title={matchInfo.ten_giai_dau}
        subtitle={
          // Figma 11:2: "Sân · môn · hạng cân · vòng" (vòng chuyển sang chip khi là trận tranh huy chương)
          dkRounds.rows
            ? joinStrap(
                courtLabel,
                matchInfo.ten_mon_thi,
                roundInfo ? roundInfo.division : matchInfo.match_weight,
                roundInfo && !roundInfo.medal ? roundInfo.name : null,
              )
            : joinStrap(matchInfo.ten_mon_thi, matchInfo.match_type, matchInfo.match_weight)
        }
        titleColor={boardConfig.header_title_color_doikhang || "#FBBF24"}
        subtitleColor={boardConfig.header_desc_color_doikhang || undefined}
        // Header đầy đủ: [Môn | Hình thức | Hạng cân | Vòng] dưới tên giải; góc phải HIỆP (thư ký cần) + ô SÂN, TRẬN
        info={[
          { key: "mon", value: matchInfo.ten_mon_thi },
          { key: "hinhthuc", value: t("ui.secondary.format_dk", "Đối kháng") },
          { key: "hang", value: formatDivisionPart(roundInfo ? roundInfo.division : matchInfo.match_weight) },
          { key: "vong", value: roundInfo?.medal || roundInfo?.name, accent: !!roundInfo?.medal },
        ]}
        stats={[
          { label: t("ui.secondary.court", "Sân"), value: courtShort(courtLabel) },
          { label: t("ui.secondary.match", "Trận"), value: matchInfo.match_no || "---" },
        ]}
        right={<HeaderChip accent>{getRoundChipLabel(t, currentRound, soHiep)}</HeaderChip>}
      />

      {/* KHU VỰC ĐIỂM: ĐỎ | giữa | XANH */}
      <main className="flex min-h-0 flex-1 gap-5">
        <SidePanel
          side="red"
          name={formatMatchName(matchInfo.red?.name, t) || t("scoreboard.doikhang.red_default")}
          unit={matchInfo.red?.unit || ""}
          country={matchInfo.red?.country}
          score={redScore}
          isWinner={announcedWinner?.team === "red"}
          grid={{ rows: gridRows, cols: gridCols, flashing: flashingRefs.red || {} }}
        />

        <section
          aria-label={t("ui.doikhang.time_and_fouls", "Thời gian và lỗi")}
          className="flex w-[460px] shrink-0 flex-col gap-4"
        >
          <TimerDisplay
            label={
              isBreakTime
                ? t("scoreboard.doikhang.break_time_banner")
                : t("ui.doikhang.time", "Thời gian").toUpperCase()
            }
            main={shownTime.main}
            decimal={shownTime.decimal}
            statusText={getStatusText()}
            statusTone={isBreakTime ? "amber" : isRunning ? "green" : "slate"}
          />
          {/* Figma 19:409 + yêu cầu "lỗi phải rõ": một dòng cảnh báo giám định ngay dưới đồng hồ; đủ kết nối thì ẩn */}
          <JudgeAlert
            judges={judges}
            hint={`${sysHint("TOGGLE_CONNECTION_MODAL")} ${t("ui.doikhang.connect_judges", "Kết nối giám định")}`}
          />
          <PenaltyPanel
            buttonPermissions={buttonPermissions}
            values={{
              remindRed,
              remindBlue,
              warnRed,
              warnBlue,
              kickRed,
              kickBlue,
              medicalRed,
              medicalBlue,
            }}
          />
        </section>

        <SidePanel
          side="blue"
          name={formatMatchName(matchInfo.blue?.name, t) || t("scoreboard.doikhang.blue_default")}
          unit={matchInfo.blue?.unit || ""}
          country={matchInfo.blue?.country}
          score={blueScore}
          isWinner={announcedWinner?.team === "blue"}
          grid={{ rows: gridRows, cols: gridCols, flashing: flashingRefs.blue || {} }}
        />
      </main>

      {/* THANH ĐIỀU KHIỂN – F5 ẩn/hiện để có màn hình sạch */}
      {showControlBar && (
        <DoiKhangControlBar
          left={
            <SideButtons
              side="red"
              perms={buttonPermissions}
              disabled={disableRedButtons}
              keymap={activeKeymap}
              actions={sideActions("red")}
            />
          }
          center={
            <CenterControls
              primary={
                isMedicalTime
                  ? {
                    label: t("scoreboard.doikhang.stop_medical"),
                    variant: "danger",
                    onClick: handleStopMedical,
                  }
                  : {
                    // Đang nghỉ giữa hiệp: nút bị khoá → ghi rõ "Đang nghỉ" thay vì "Tạm dừng"
                    label: isBreakTime ? t("ui.doikhang.on_break", "ĐANG NGHỈ") : startPauseLabel,
                    hint: isBreakTime ? undefined : hint("TOGGLE_TIMER"),
                    disabled: isBreakTime,
                    onClick: toggleTimer,
                    icon: isRunning ? (
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <rect x="6" y="5" width="4" height="14" />
                        <rect x="14" y="5" width="4" height="14" />
                      </svg>
                    ) : (
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M7 5v14l12-7z" />
                      </svg>
                    ),
                  }
              }
              // Figma B1: hàng 1 diễn tiến trận, hàng 2 công cụ; mục ít dùng vào menu "Thêm"
              items={[
                {
                  key: "prev",
                  show: !!buttonPermissions.hien_thi_button_tran_truoc,
                  label: `◀ ${t("scoreboard.doikhang.control_prev_match")}`,
                  hint: hint("PREVIOUS_MATCH"),
                  onClick: btnPreviousMatch,
                  // Figma B5: ở trận đầu nút mờ kèm chú thích (bản cũ: bấm rồi mới báo)
                  disabled: Number(matchInfo?.match_no) <= 1,
                  disabledHint: t("scoreboard.doikhang.first_match_hint", "Đây là trận đầu"),
                },
                {
                  key: "next",
                  show: !!buttonPermissions.hien_thi_button_tran_tiep_theo,
                  // Figma B5: hết trận thì nút đổi thành "Về danh sách trận"
                  label:
                    totalMatches && Number(matchInfo?.match_no) >= totalMatches
                      ? t("ui.doikhang.back_to_list", "Về danh sách trận")
                      : `${t("scoreboard.doikhang.control_next_match")} ▶`,
                  hint: hint("NEXT_MATCH"),
                  onClick: btnNextMatch,
                },
                {
                  key: "extra",
                  show: !!buttonPermissions.hien_thi_button_hiep_phu,
                  label: t("scoreboard.doikhang.control_extra_round"),
                  onClick: btnExtraRound,
                },
                {
                  key: "finish",
                  show: !!buttonPermissions.hien_thi_button_ket_thuc,
                  label: t("scoreboard.doikhang.control_finish"),
                  onClick: () => btnFinishMatch(),
                },
                {
                  key: "undo",
                  label: t("scoreboard.doikhang.history_undo"),
                  hint: hint("UNDO"),
                  disabled: isBreakTime || !findUndoTarget(actionHistory), // Figma B1b: chỉ khi còn thao tác điểm/lỗi để gỡ
                  onClick: undoLastAction,
                },
                {
                  key: "history",
                  label: t("scoreboard.doikhang.control_history"),
                  hint: sysHint("TOGGLE_HISTORY_MODAL"),
                  onClick: () => setShowHistoryModal(true),
                },
                {
                  key: "matches",
                  label: t("ui.doikhang.match_list", "Danh sách trận"),
                  hint: sysHint("TOGGLE_MATCH_LIST"),
                  onClick: () => setShowMatchListModal(true),
                },
                {
                  key: "config",
                  more: true, // ít dùng → menu "Thêm" (phím tắt vẫn chạy)
                  label: t("scoreboard.doikhang.control_config"),
                  hint: sysHint("TOGGLE_CONFIG_MODAL"),
                  onClick: () => setShowConfigModal(true),
                },
                {
                  key: "secondary",
                  more: true, // ít dùng → menu "Thêm" (phím tắt vẫn chạy)
                  label: t("ui.doikhang.secondary_display", "Màn hình phụ"),
                  hint: sysHint("TOGGLE_SECONDARY_DISPLAY"),
                  active: showSecondaryDisplay,
                  onClick: () => pressSystemKey(systemKeys.TOGGLE_SECONDARY_DISPLAY),
                },
                {
                  key: "sound",
                  more: true, // ít dùng → menu "Thêm" (phím tắt vẫn chạy)
                  // Trong menu: nhãn là việc sẽ làm (trạng thái hiện tại đã có ở dải dưới "Âm thanh: Bật/Tắt")
                  label: isSoundEnabled
                    ? t("ui.doikhang.sound_turn_off", "Tắt âm thanh")
                    : t("ui.doikhang.sound_turn_on", "Bật âm thanh"),
                  hint: sysHint("TOGGLE_SOUND"),
                  onClick: () => {
                    stopAllAudios();
                    setIsSoundEnabled(!isSoundEnabled);
                  },
                },
                {
                  key: "reset",
                  more: true, // ít dùng → menu "Thêm" (phím tắt vẫn chạy)
                  label: t("scoreboard.doikhang.control_reset"),
                  hint: hint("RESET"),
                  onClick: resetTimer,
                },
                {
                  key: "exit",
                  more: true, // ít dùng → menu "Thêm" (phím tắt vẫn chạy)
                  label: t("scoreboard.doikhang.control_exit"),
                  hint: sysHint("GO_BACK"),
                  variant: "danger",
                  onClick: () => btnGoBack(),
                },
              ]}
            />
          }
          right={
            <SideButtons
              side="blue"
              perms={buttonPermissions}
              disabled={disableBlueButtons}
              keymap={activeKeymap}
              actions={sideActions("blue")}
            />
          }
        />
      )}

      {/* DẢI TRẠNG THÁI */}
      <JudgeStatusBar
        judges={judges}
        labels={{
          title: t("ui.doikhang.judges", "Giám định").toUpperCase(),
          ready: (x, n) => t("ui.doikhang.judges_ready", { x, n, defaultValue: "{{x}}/{{n}} sẵn sàng" }),
          lost: t("ui.doikhang.judge_lost", "mất kết nối"),
        }}
        right={
          <>
            {/* Gợi ý phụ: chữ nhỏ, độ tương phản thấp – không lấn cảnh báo giám định */}
            <span className="whitespace-nowrap text-[13px] text-slate-500">
              {t("ui.doikhang.keyboard", "Bàn phím")}:{" "}
              <b className="font-semibold text-slate-400">{KEYBOARD_MODES[keyboardMode]?.label || keyboardMode}</b> (
              {sysHint("SWITCH_KEYBOARD_MODE")})
            </span>
            <span className="whitespace-nowrap text-[13px] text-slate-500">
              {t("ui.doikhang.sound", "Âm thanh")}:{" "}
              <b className="font-semibold text-slate-400">
                {isSoundEnabled ? t("ui.doikhang.on", "Bật") : t("ui.doikhang.off", "Tắt")}
              </b>{" "}
              ({sysHint("TOGGLE_SOUND")})
            </span>
            <ControlButton
              size="sm"
              className="h-9"
              label={
                showControlBar
                  ? t("ui.doikhang.hide_controls", "Ẩn điều khiển")
                  : t("ui.doikhang.show_controls", "Hiện điều khiển")
              }
              hint={sysHint("TOGGLE_CONTROL_BAR")}
              onClick={() => setShowControlBar((prev) => !prev)}
            />
            <ControlButton
              size="sm"
              className="h-9"
              label={t("ui.doikhang.connect_judges", "Kết nối giám định")}
              hint={sysHint("TOGGLE_CONNECTION_MODAL")}
              onClick={() => setShowConnectionModal(true)}
            />
          </>
        }
      />

      {/* Băng thông báo nghỉ / y tế / tạm dừng */}
      <DoiKhangStatusBanner
        mode={bannerMode}
        currentRound={currentRound}
        soHiep={soHiep}
        breakTimeLeft={breakTimeLeft}
        medicalTimeLeft={medicalTimeLeft}
        timeLeft={timeLeft}
        medicalTeam={medicalTeam}
        medicalName={
          medicalTeam === "red"
            ? formatMatchName(matchInfo.red?.name, t) || t("scoreboard.doikhang.red_default")
            : formatMatchName(matchInfo.blue?.name, t) || t("scoreboard.doikhang.blue_default")
        }
      />

      {/* Modal Lịch sử */}
      <HistoryModal
        showHistoryModal={showHistoryModal}
        setShowHistoryModal={setShowHistoryModal}
        actionHistory={actionHistory}
        undoLastAction={undoLastAction}
        redoLastAction={redoLastAction}
        historyNotice={historyNotice}
        matchInfo={displayMatchInfo}
        redScore={redScore}
        blueScore={blueScore}
        currentRound={currentRound}
        roundHistory={roundHistory}
        current={{ remindRed, remindBlue, warnRed, warnBlue, kickRed, kickBlue, medicalRed, medicalBlue }}
      />

      {/* Modal Cấu hình */}
      <MatchConfigModal
        showConfigModal={showConfigModal}
        setShowConfigModal={setShowConfigModal}
        matchInfo={matchInfo}
        roundInfo={roundInfo}
        setMatchInfo={setMatchInfo}
        buttonPermissions={buttonPermissions}
        setButtonPermissions={setButtonPermissions}
        disableRedButtons={disableRedButtons}
        setDisableRedButtons={setDisableRedButtons}
        disableBlueButtons={disableBlueButtons}
        setDisableBlueButtons={setDisableBlueButtons}
        saveButtonPermissions={saveButtonPermissions}
        currentRound={currentRound}
        setCurrentRound={setCurrentRound}
        timeLeft={timeLeft}
        setTimeLeft={setTimeLeft}
        totalRounds={(matchInfo.so_hiep || 3) + (matchInfo.so_hiep_phu || 0)}
        roundDuration={matchInfo.thoi_gian_thi_dau || 180}
        keyboardMode={keyboardMode}
        // Figma B3: đổi hiệp / thời gian qua hộp Cấu hình được ghi vào nhật ký (F4)
        onLog={addActionToHistory}
      />

      {/* Chọn người thắng khi hoà điểm (bước 1) */}
      <WinnerSelectionModal
        showWinnerModal={showWinnerModal}
        setShowWinnerModal={setShowWinnerModal}
        redScore={redScore}
        blueScore={blueScore}
        matchInfo={matchInfo}
        handleWinner={handleWinner}
        setIsFinishingMatch={setIsFinishingMatch}
      />

      {/* Công bố người thắng + lý do (bước 2 / nút THẮNG) */}
      <WinnerAnnouncementModal
        showWinnerAnnouncementModal={showWinnerAnnouncementModal}
        announcedWinner={announcedWinner}
        btnReturnWinner={btnReturnWinner}
        btnConfirmWinner={btnConfirmWinner}
        redScore={redScore}
        blueScore={blueScore}
        matchInfo={matchInfo}
      />

      {/* Danh sách trận đấu (F6) */}
      <MatchListModal
        isOpen={showMatchListModal}
        onClose={() => setShowMatchListModal(false)}
        matches={matchesList}
        roundOf={roundOfMatch}
        onSelectMatch={handleSelectMatch}
        onStartMatch={handleStartMatch}
        currentMatchId={matchInfo?.match_id}
      />

      {/* Connection Manager Modal (F1) */}
      <ConnectionManagerModal
        isOpen={showConnectionModal}
        onClose={() => setShowConnectionModal(false)}
        devices={referrerDevices}
        configSystem={matchInfo.config_system || {}}
        onReconnect={handleReconnect}
        onDisconnect={handleDisconnect}
        onRefresh={handleRefreshDevices}
        onInitSocket={handleReConnectionSocket}
        onGenerateQR={generateQR}
        onSetPermissionRef={onSetPermissionRef}
        serverIpHash={serverIpHash.current}
      />

      {/* Modal thông báo chung */}
      <ConfirmModal {...modalProps} />
    </ScoreboardFrame>
  );
};

/**
 * Bảng điểm chỉ mở được khi đi từ một trận (location.state.matchData). Mở thẳng URL / tải lại trang
 * → báo chưa chọn trận và cho quay lại, thay vì lỗi trắng màn hình.
 */
function BangDiemDoiKhangGuard(props) {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();
  if (!location.state?.matchData?.config_system) {
    // Figma C1: nói vì sao, mở thẳng danh sách trận (F6) hoặc về màn quản lý (Esc)
    const openList = () => navigate(location.state?.returnUrl || "/management/general-setting/competition-management?loai=DK");
    const back = () => navigate("/");
    return (
      <NoMatchScreen t={t} onOpenList={openList} onBack={back} />
    );
  }
  return <BangDiemDoiKhang {...props} />;
}

export default BangDiemDoiKhangGuard;
