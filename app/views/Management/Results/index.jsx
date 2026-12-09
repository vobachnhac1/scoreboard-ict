import React from "react";
import { useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import ResultList from "./ResultList";
import RankingDetail from "./RankingDetail";
import MedalTally from "./MedalTally";
import PrintCenter from "./PrintCenter";

/**
 * Kết quả & In (Figma "Quy trình – Xếp hạng & In kết quả"):
 *   /management/results          R1 · Kết quả theo nội dung
 *   /management/results/:dkId    R2 · Xếp hạng Quyền / Võ nhạc · R3 · Đối kháng (chốt R4 ngay trên màn)
 *   /management/results/tally    R5 · Tổng sắp huy chương
 *   /management/results/print    R6 · In / xuất kết quả
 */
export default function Results() {
  const { t } = useTranslation();
  const { dkId } = useParams();
  const { search } = useLocation();
  if (dkId === "tally") return <MedalTally t={t} />;
  if (dkId === "print") return <PrintCenter key={search} t={t} />;
  return dkId ? <RankingDetail key={dkId} t={t} dkId={dkId} /> : <ResultList t={t} />;
}
