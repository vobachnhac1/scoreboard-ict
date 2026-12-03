import React, { useEffect } from "react";
import { useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * FeatureLock Component
 * Khóa tính năng nếu license không hợp lệ hoặc feature không được bật
 *
 * Usage:
 * <FeatureLock>
 *   <YourComponent />
 * </FeatureLock>
 *
 * Hoặc khóa feature cụ thể:
 * Hoặc khóa feature cụ thể:
 * <FeatureLock feature="scoreboard">
 *   <ScoreboardComponent />
 * </FeatureLock>
 * 
 * Hoặc khóa theo gói cước (tier):
 * <FeatureLock requiredTier={PACKAGE_TIERS.ADVANCED}>
 *   <AdvancedComponent />
 * </FeatureLock>
 */
export const PACKAGE_TIERS = {
  BASIC: 1,
  ADVANCED: 2,
  ENTERPRISE: 3
};

export const getPackageTier = (packageName) => {
  if (!packageName) return PACKAGE_TIERS.BASIC; // Mặc định là Pro/Advanced nếu không có thông tin
  const name = packageName.toLowerCase();
  if (name.includes('enterprise') || name.includes('doanh nghiệp') || name.includes('doanh nghiep')) return PACKAGE_TIERS.ENTERPRISE;
  if (name.includes('advanced') || name.includes('nâng cao') || name.includes('nang cao') || name.includes('pro')) return PACKAGE_TIERS.ADVANCED;
  if (name.includes('basic') || name.includes('cơ bản') || name.includes('co ban')) return PACKAGE_TIERS.BASIC;
  return PACKAGE_TIERS.BASIC;
};

export const usePackageAccess = () => {
  const { packageName, features } = useSelector((state) => state.license);
  const currentTier = getPackageTier(packageName);

  const hasAccess = (requireTierNumber, featureKey = null) => {
    // 1. Kiểm tra ghi đè module trực tiếp từ server
    if (featureKey && features?.module_overrides) {
      if (features.module_overrides[featureKey] === false) return false;
      if (features.module_overrides[featureKey] === true) return true;
    }

    // 2. Fallback logic thông thường
    return requireTierNumber ? currentTier >= requireTierNumber : true;
  };

  return {
    currentTier,
    hasAccess
  };
};

// Tên màn để nói rõ đang bị khoá cái gì (Figma M1b, C2)
const FEATURE_LABELS = [
  ["/bang-diem/doi-khang", "Bảng điểm Đối kháng"],
  ["/bang-diem/quyen", "Bảng điểm Quyền"],
  ["/bang-diem/vo-nhac", "Bảng điểm Võ nhạc"],
  ["/management/data-sync", "Đồng bộ & sao lưu"],
  ["/management/connect", "Kết nối giám định"],
  ["/management/general-setting/config-system", "Cấu hình thi đấu"],
  ["/management/general-setting/competition-management", "Giải & nội dung"],
  ["/management/competition-data", "Dữ liệu thi đấu"],
  ["/secondary-display", "Màn hình phụ"],
];
export const featureLabel = (path = "") =>
  (FEATURE_LABELS.find(([p]) => path === p || path.startsWith(p)) || [null, "tính năng này"])[1];

const TIER_NAMES = { 1: "Cơ bản", 2: "Nâng cao", 3: "Doanh nghiệp" };

/** Figma C2: màn chặn khi gói chưa đủ hoặc tính năng bị tắt – nói lý do, gói hiện tại, cách nâng; chỉ rời khi bấm */
function LockedScreen({ label, requiredTier, packageName, disabledByServer }) {
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") navigate("/");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
  const need = TIER_NAMES[requiredTier];
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6" data-testid="feature-locked">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          {disabledByServer ? `${label} đã bị tắt cho bản quyền này` : `${label} cần gói ${need || "cao hơn"}`}
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {disabledByServer
            ? "Nhà cung cấp đã tắt tính năng này trong cấu hình bản quyền của máy. Các phần khác vẫn dùng bình thường."
            : "Máy này đang dùng gói thấp hơn nên chưa mở được tính năng này. Các phần khác vẫn dùng bình thường."}
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/40">
            <dt className="text-xs text-slate-500 dark:text-slate-400">Gói hiện tại</dt>
            <dd className="mt-1 font-semibold text-slate-900 dark:text-slate-100">{packageName || "—"}</dd>
          </div>
          {!disabledByServer && need ? (
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/40">
              <dt className="text-xs text-slate-500 dark:text-slate-400">Cần cho {label}</dt>
              <dd className="mt-1 font-semibold text-slate-900 dark:text-slate-100">{need} trở lên</dd>
            </div>
          ) : null}
        </dl>
        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
          Nâng gói: liên hệ ban tổ chức hoặc nhà cung cấp, rồi vào License & gói để nhập bản quyền mới.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
          >
            Về Tổng quan
          </button>
          <button
            type="button"
            onClick={() => navigate("/license-activation", { state: { lockedFrom: label, requiredTier } })}
            className="h-9 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Xem bản quyền
          </button>
        </div>
      </div>
    </div>
  );
}

export default function FeatureLock({ children, feature = null, requiredTier = null }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { valid, features, requireActivation, packageName } = useSelector(
    (state) => state.license,
  );
  const label = featureLabel(location.pathname);

  useEffect(() => {
    // Figma M1b: chưa kích hoạt → mở License & gói kèm lý do (bản cũ: đá về Tổng quan không báo gì)
    if (!valid || requireActivation) {
      navigate("/license-activation", { replace: true, state: { lockedFrom: label } });
    }
  }, [valid, requireActivation, label, navigate]);

  if (!valid || requireActivation) {
    return null;
  }

  // Máy chủ tắt hẳn tính năng này
  if (feature && features?.module_overrides?.[feature] === false) {
    return <LockedScreen label={label} packageName={packageName} disabledByServer />;
  }

  // Máy chủ mở đặc cách thì bỏ qua kiểm tra gói
  const isExplicitlyUnlocked = feature && features?.module_overrides?.[feature] === true;
  if (!isExplicitlyUnlocked && requiredTier && getPackageTier(packageName) < requiredTier) {
    return <LockedScreen label={label} requiredTier={requiredTier} packageName={packageName} />;
  }

  return <>{children}</>;
}

/**
 * withFeatureLock HOC
 * Higher Order Component để wrap component với FeatureLock
 *
 * Usage:
 * export default withFeatureLock(YourComponent);
 *
 * Hoặc với feature cụ thể:
 * export default withFeatureLock(YourComponent, 'scoreboard');
 */
export function withFeatureLock(Component, feature = null) {
  return function FeatureLockedComponent(props) {
    return (
      <FeatureLock feature={feature}>
        <Component {...props} />
      </FeatureLock>
    );
  };
}
