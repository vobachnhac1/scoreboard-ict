/**
 * Vòng đấu cho bảng điểm / màn hình phụ / danh sách trận (Figma 11:2 · dải đầu trang có vòng).
 * Logic thuần nằm ở server/shared/match-round.js (CommonJS) – file này chỉ re-export và thêm hook tải dữ liệu.
 */
import { useEffect, useMemo, useState } from "react";
import matchRound from "../../server/shared/match-round";

export const { sheetLayout, parseRoundLabel, dkRoundMap, medalLabel, performanceRound } = matchRound;

const API = "http://localhost:6789/api";
const getJson = (url) =>
  fetch(url)
    .then((r) => r.json())
    .catch(() => null);

/** Tên sân của máy này (Nhóm sân – GET /api/court/self) */
export const useCourtLabel = () => {
  const [label, setLabel] = useState("");
  useEffect(() => {
    let alive = true;
    getJson(`${API}/court/self`).then((j) => alive && setLabel(j?.data?.label || ""));
    return () => {
      alive = false;
    };
  }, []);
  return label;
};

/**
 * Vòng của các trận trong một nội dung Đối kháng.
 * reloadKey: đổi để tải lại (vd. số trận hiện tại).
 * @returns {{ rows: Array|null, roundMap: Map, dkBronze: number }}
 */
export const useDkRounds = (dkId, reloadKey) => {
  const [rows, setRows] = useState(null);
  const [dkBronze, setDkBronze] = useState(2);
  useEffect(() => {
    if (!dkId) return undefined;
    let alive = true;
    getJson(`${API}/competition-dk/${dkId}`).then((j) => {
      if (alive && Array.isArray(j?.data?.data)) setRows(j.data.data);
    });
    getJson(`${API}/results/rules`).then((j) => {
      if (alive && j?.data) setDkBronze(Number(j.data.dkBronze) === 1 ? 1 : 2);
    });
    return () => {
      alive = false;
    };
  }, [dkId, reloadKey]);
  const roundMap = useMemo(() => dkRoundMap(rows), [rows]);
  return { rows, roundMap, dkBronze };
};

/**
 * Gói thông tin vòng gửi kèm matchInfo (màn hình phụ nhận qua IPC):
 * { name, stage, division, medal } – medal là nhãn nổi bật cho trận tranh huy chương (hoặc null).
 */
export const roundInfoOf = (roundMap, matchNo, dkBronze) => {
  const info = roundMap?.get(String(parseInt(matchNo, 10)));
  if (!info) return null;
  return { ...info, medal: medalLabel(info, { dkBronze }) };
};
