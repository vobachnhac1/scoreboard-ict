import React, { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import DoiKhangDisplay from "./DoiKhangDisplay";
import { ScoreboardFrame, getScoreboardBackground } from "../../components/scoreboard";
import {
  PerformanceHeader,
  PerformanceInfoStrip,
  QuyenJudgeRow,
  VoNhacGroups,
  PerformanceTotalColumn,
  computeVoNhac,
} from "../BangDiemQuyen/shared/PerformanceBoard";

/**
 * SecondaryDisplay - Màn hình phụ hiển thị điểm (Electron BrowserWindow riêng)
 * Nhận dữ liệu từ main process qua IPC
 */
export default function SecondaryDisplay() {
  const { t } = useTranslation();
  // State để lưu trữ dữ liệu điểm
  const scoreDataRef = useRef({
    scores: {},
    configSystem: { so_giam_dinh: 5 },
    matchData: {},
    screenType: "quyen", // 'quyen', 'vonhac', 'doikhang'
    // Đối kháng data
    matchInfo: {},
    redScore: 0,
    blueScore: 0,
    timeLeft: 0,
    currentRound: 1,
    isRunning: false,
    isBreakTime: false,
    breakTimeLeft: 0,
    isMedicalTime: false,
    medicalTimeLeft: 0,
    medicalTeam: null,
    ready: true,
    pauseMatch: false,
    flashingRefs: { red: {}, blue: {} },
    remindRed: 0,
    remindBlue: 0,
    warnRed: 0,
    warnBlue: 0,
    kickRed: 0,
    kickBlue: 0,
    medicalRed: 0,
    medicalBlue: 0,
    buttonPermissions: {},
    announcedWinner: null,
  });
  const soGiamDinhRef = useRef(5);

  const [lsLogo, setLsLogo] = useState([]);
  const [updateTrigger, setUpdateTrigger] = useState(0); // Trigger re-render

  // Fetch logos
  const fetchLogos = async () => {
    try {
      const response = await fetch("http://localhost:6789/api/config/logos");
      const data = await response.json();
      if (data.success) {
        setLsLogo(data.data || []);
      }
    } catch (error) {
      console.error("Error fetching logos:", error);
    }
  };

  useEffect(() => {
    // Fetch logos khi component mount
    fetchLogos();

    // Lắng nghe dữ liệu từ main process
    if (window.electron && window.electron.onUpdateScoreData) {
      console.log(" Setting up onUpdateScoreData listener");

      const onScoreData = (data) => {
        if (!data) return;
        console.log(" Received score data:", data);
        console.log(" screenType:", data?.screenType);
        console.log(" scores:", data?.scores);

        scoreDataRef.current = data;
        soGiamDinhRef.current =
          data.screenType == "vonhac" ? 7 : data?.configSystem?.so_giam_dinh;

        // Update logos if provided
        if (data.lsLogo) {
          setLsLogo(data.lsLogo);
        }

        // xoá key judge
        if (data.scores) {
          const newScores = {
            hidden: data?.scores?.hidden,
            total: data?.scores?.total,
          };
          Object.keys(data.scores).forEach((key) => {
            //  soGiamDinhRef.current =3 thì xoá 4 5 67 | soGiamDinhRef.current = 5xoá 6 7
            if (soGiamDinhRef.current === 3) {
              if (key.includes("judge")) {
                if (
                  key !== "judge4" &&
                  key !== "judge5" &&
                  key !== "judge6" &&
                  key !== "judge7"
                ) {
                  newScores[key] = data.scores[key];
                }
              }
            } else if (soGiamDinhRef.current === 5) {
              if (key.includes("judge")) {
                if (key !== "judge6" && key !== "judge7") {
                  newScores[key] = data.scores[key];
                }
              }
            } else {
              newScores[key] = data.scores[key];
            }
          });
          scoreDataRef.current.scores = newScores;
        }

        // Trigger re-render
        setUpdateTrigger((prev) => prev + 1);
        console.log(" Data updated, triggering re-render");
      };
      window.electron.onUpdateScoreData(onScoreData);
      // Gói đầu tiên có thể đến trước khi đăng ký listener (did-finish-load) → lấy lại gói gần nhất từ main
      window.electron.getSecondaryDisplayData?.().then(onScoreData).catch(() => { });

      // Cleanup
      return () => {
        if (
          window.electron &&
          window.electron.removeSecondaryDisplayListeners
        ) {
          window.electron.removeSecondaryDisplayListeners();
        }
      };
    }
  }, []);

  const {
    scores,
    configSystem,
    matchData,
    screenType,
    matchInfo,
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
  } = scoreDataRef.current;

  // Không cần tính toán - nhận điểm đã tính từ màn hình chính
  // scores.total và scores.hidden (maxIndex, minIndex) đã được tính sẵn

  // Figma A7: bỏ chữ in chìm trên màn hình phụ (khán giả nhìn thấy, không mang thông tin)

  if (screenType === "doikhang") {
    // DoiKhangDisplay tự dựng khung toàn màn hình (ScoreboardFrame + nền bg_doikhang_*)
    return (
      <>
        <DoiKhangDisplay
          matchInfo={matchInfo}
          redScore={redScore}
          blueScore={blueScore}
          timeLeft={timeLeft}
          currentRound={currentRound}
          isRunning={isRunning}
          isBreakTime={isBreakTime}
          breakTimeLeft={breakTimeLeft}
          isMedicalTime={isMedicalTime}
          medicalTimeLeft={medicalTimeLeft}
          medicalTeam={medicalTeam}
          ready={ready}
          pauseMatch={pauseMatch}
          lsLogo={lsLogo}
          flashingRefs={flashingRefs}
          remindRed={remindRed}
          remindBlue={remindBlue}
          warnRed={warnRed}
          warnBlue={warnBlue}
          kickRed={kickRed}
          kickBlue={kickBlue}
          medicalRed={medicalRed}
          medicalBlue={medicalBlue}
          buttonPermissions={buttonPermissions}
          announcedWinner={announcedWinner}
          configSystem={configSystem}
          // Figma A7g/A7j: ⇧F2 trên bảng thư ký xoay Trực tiếp → Lịch sử → Sơ đồ nhánh
          view={secondaryView || "live"}
          actionHistory={actionHistory || []}
          roundHistory={roundHistory || []}
        />
      </>
    );
  }

  // Quyền / Võ nhạc – cùng khung bảng điểm, chữ to hơn, không thanh điều khiển
  const isVoNhac = screenType === "vonhac" || soGiamDinhRef.current === 7;
  const safeScores = scores || {};
  const judgeCount =
    Number(soGiamDinhRef.current) ||
    Object.keys(safeScores).filter((k) => k.includes("judge")).length ||
    5;

  return (
    <ScoreboardFrame
      className="gap-5 px-10 pb-10 pt-6"
      style={getScoreboardBackground(configSystem || {}, isVoNhac ? "vonhac" : "quyen", "#1e3a8a")}
    >
      <PerformanceHeader
        type={isVoNhac ? "vonhac" : "quyen"}
        size="lg"
        logos={lsLogo}
        matchData={matchData || {}}
        configSystem={configSystem || {}}
      />

      <PerformanceInfoStrip matchData={matchData || {}} large />

      <main className="flex min-h-0 flex-1 gap-6">
        {isVoNhac ? (
          <>
            <VoNhacGroups scores={safeScores} large />
            <PerformanceTotalColumn
              width="w-[480px]"
              showTimer={false}
              total={computeVoNhac(safeScores).total.toFixed(2)}
              note={t("ui.vonhac.formula", "30% Chuyên môn + 30% Nghệ thuật + 30% Thực hiện + 10% Trọng tài trưởng")}
            />
          </>
        ) : (
          <>
            <QuyenJudgeRow scores={safeScores} soGiamDinh={judgeCount} />
            <PerformanceTotalColumn
              width="w-[560px]"
              showTimer={false}
              total={safeScores.total || 0}
            // note={
            //   judgeCount == 5
            //     ? t("ui.quyen.total_note_drop", "Loại 1 cao nhất + 1 thấp nhất")
            //     : t("ui.quyen.total_note_sum", "Cộng điểm tất cả giám định")
            // }
            />
          </>
        )}
      </main>

    </ScoreboardFrame>
  );
}
