import React from "react";
import { useNavigate } from "react-router-dom";
import { ExclamationTriangleIcon } from "@heroicons/react/24/outline";
import { Btn } from "../../../components/ui";

const MAX_NOS = 8;
const nosText = (nos) => (nos.length > MAX_NOS ? `${nos.slice(0, MAX_NOS).join(", ")}…` : nos.join(", "));

/** Một sân: "Sân D còn 2 kết quả chưa về máy này (trận 49, 50 · Nữ 52 kg)" */
export const courtGapText = (t, c) =>
  t("ui.results.gap_court", {
    court: c.court,
    n: c.matches.length,
    list: c.contents.map((x) => `${t("ui.results.gap_match", "trận")} ${nosText(x.nos)} · ${x.name}`).join("; "),
    defaultValue: "{{court}} còn {{n}} kết quả chưa về máy này ({{list}})",
  }) + (c.offlineSince ? ` – ${t("ui.results.gap_offline", "đang mất kết nối")}` : "");

/** Ghi chú "Tạm tính" trên bản in nội dung Đối kháng còn thiếu kết quả từ sân khác */
export const courtPendingNote = (t, list) =>
  t("ui.results.pr_court_pending", {
    list: list.map((x) => `${x.court} (${t("ui.results.gap_match", "trận")} ${nosText(x.nos)})`).join(", "),
    defaultValue: "Tạm tính · còn kết quả chưa về từ {{list}}",
  });

/**
 * Figma R6b – dải cảnh báo khi giải chạy nhiều sân mà còn sân chưa gửi đủ kết quả về máy này.
 * gaps: kết quả courtGaps() của server ({ courts: [...] }) hoặc null.
 */
export default function CourtGapBanner({ t, gaps, className = "" }) {
  const navigate = useNavigate();
  if (!gaps?.courts?.length) return null;
  return (
    <div
      role="status"
      /* Chuẩn ERP: nền vàng nhạt cho nổi bật, viền trái nhấn → không bo góc */
      className={`flex flex-wrap items-start gap-x-3 gap-y-2 border-l-4 border-status-warning bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100 ${className}`}
      data-testid="results-court-gap"
    >
      <ExclamationTriangleIcon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <p className="min-w-[220px] flex-1 break-words">
        {gaps.courts.map((c) => courtGapText(t, c)).join(". ")}.{" "}
        {t("ui.results.gap_effect", "Bản in kết quả nội dung đó và tổng sắp huy chương sẽ ghi \"Tạm tính\", không có chữ ký.")}
      </p>
      <Btn size="sm" onClick={() => navigate("/management/court-group")} data-testid="results-court-gap-open">
        {t("ui.results.gap_open", "Xem Nhóm sân")}
      </Btn>
    </div>
  );
}
