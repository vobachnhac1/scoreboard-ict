import { PACKAGE_TIERS } from "../../components/FeatureLock";

/** Tên gói theo bậc (khớp getPackageTier trong FeatureLock) */
export const tierLabel = (t, tier) => {
  if (tier === PACKAGE_TIERS.ENTERPRISE) return t("ui.license.tier_enterprise", "Doanh nghiệp");
  if (tier === PACKAGE_TIERS.ADVANCED) return t("ui.license.tier_advanced", "Nâng cao");
  return t("ui.license.tier_basic", "Cơ bản");
};

/**
 * Tính năng theo gói – lấy đúng theo khoá hiện có:
 *  - routes.js / packageFeatures.js FEATURE_ROUTES:
 *      /bang-diem/vo-nhac, /secondary-display = ADVANCED
 *      /management/data-sync               = ENTERPRISE
 *  - còn lại (bảng điểm Đối kháng/Quyền, giải & nội dung, cấu hình, kết nối) = BASIC
 */
export const getPlanFeatures = (t) => [
  { key: "dk_quyen", tier: PACKAGE_TIERS.BASIC, label: t("ui.license.feat_dk_quyen", "Bảng điểm Đối kháng & Quyền") },
  { key: "competition", tier: PACKAGE_TIERS.BASIC, label: t("ui.license.feat_competition", "Quản lý giải, nội dung, trọng tài, nhập Excel") },
  { key: "config", tier: PACKAGE_TIERS.BASIC, label: t("ui.license.feat_config", "Cấu hình thi đấu") },
  { key: "connect", tier: PACKAGE_TIERS.BASIC, label: t("ui.license.feat_connect", "Kết nối giám định qua điện thoại") },
  { key: "vonhac", tier: PACKAGE_TIERS.ADVANCED, label: t("ui.license.feat_vonhac", "Bảng điểm Võ nhạc") },
  { key: "secondary", tier: PACKAGE_TIERS.ADVANCED, label: t("ui.license.feat_secondary", "Màn hình phụ (máy chiếu / TV)") },
  { key: "sync", tier: PACKAGE_TIERS.ENTERPRISE, label: t("ui.license.feat_sync", "Đồng bộ dữ liệu & sao lưu") },
];

export const PLAN_TIERS = [PACKAGE_TIERS.BASIC, PACKAGE_TIERS.ADVANCED, PACKAGE_TIERS.ENTERPRISE];

/** Che bớt mã license: giữ 4 ký tự đầu & 4 ký tự cuối */
export const maskKey = (key) => {
  if (!key) return "";
  const s = String(key);
  if (s.length <= 8) return s.slice(0, 2) + "••••";
  return `${s.slice(0, 4)}••••••••${s.slice(-4)}`;
};

export const fmtDate = (d) => {
  if (!d) return "";
  try {
    const date = new Date(d);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleDateString("vi-VN");
  } catch (e) {
    return "";
  }
};

/** % thời hạn còn lại (dựa trên ngày kích hoạt → ngày hết hạn). Trả null nếu không đủ dữ liệu. */
export const remainingPercent = (activationDate, expirationDate) => {
  if (!activationDate || !expirationDate) return null;
  const start = new Date(activationDate).getTime();
  const end = new Date(expirationDate).getTime();
  if (isNaN(start) || isNaN(end) || end <= start) return null;
  const pct = ((end - Date.now()) / (end - start)) * 100;
  return Math.max(0, Math.min(100, pct));
};
