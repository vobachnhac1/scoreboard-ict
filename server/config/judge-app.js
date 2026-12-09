const fs = require('fs');
const path = require('path');

/**
 * App giám định (scoreboard-mobile) – yêu cầu phiên bản tối thiểu và bản APK tải qua mạng LAN
 * (Figma app giám định bước 9C "Cần cập nhật app").
 *
 * - Bản tối thiểu: nâng MIN_JUDGE_APP_VERSION khi phát hành bản app đổi giao thức với máy chủ.
 *   Có thể ghi đè bằng biến môi trường MIN_JUDGE_APP_VERSION.
 * - APK: chép file vào <thư mục uploads>/apk/digisports-judge.apk để giám định tải khi sân không có internet
 *   (dev: server/uploads/apk, bản cài: USER_DATA_PATH/uploads/apk). Máy chủ phục vụ ở /uploads/apk/...
 */
const MIN_JUDGE_APP_VERSION = process.env.MIN_JUDGE_APP_VERSION || '1.0.0';
const APK_FILE = 'digisports-judge.apk';

const uploadsDir = () =>
  process.env.NODE_ENV === 'development' || !process.env.USER_DATA_PATH
    ? path.join(__dirname, '..', 'uploads')
    : path.join(process.env.USER_DATA_PATH, 'uploads');

/** So sánh "1.2.10" với "1.2.9": âm khi a < b, 0 khi bằng, dương khi a > b. Bỏ qua hậu tố (" (6)", "-beta") */
const compareVersions = (a, b) => {
  const parse = (v) => String(v || '0').trim().split(/[^0-9.]/)[0].split('.').map((n) => Number(n) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
};

/** App gửi app_version; không gửi (bản rất cũ) thì coi là chưa đạt khi máy chủ có yêu cầu > 1.0.0 */
const isAppVersionOk = (appVersion) => compareVersions(appVersion || '0', MIN_JUDGE_APP_VERSION) >= 0;

const getApkInfo = () => {
  const file = path.join(uploadsDir(), 'apk', APK_FILE);
  try {
    const st = fs.statSync(file);
    return { apk_path: `/uploads/apk/${APK_FILE}`, apk_size_mb: Math.round(st.size / 1048576) };
  } catch {
    return { apk_path: null, apk_size_mb: null };
  }
};

/**
 * Ghi chú phát hành của app giám định, gửi kèm cho điện thoại qua mạng LAN (sân không cần internet).
 * Nguồn: release-notes.json (mục "judge"), có cả tiếng Việt và tiếng Anh; điện thoại tự chọn theo
 * ngôn ngữ giao diện. Thiết kế: docs/release-notes.md
 */
const getJudgeRelease = () => {
  try {
    const judge = require('./release-notes.json').judge;
    if (!judge?.version || !judge?.notes) return null;
    return { version: judge.version, notes: judge.notes };
  } catch {
    return null;
  }
};

/** Phần trả kèm check-active cho app giám định */
const judgeAppRequirement = (appVersion) => ({
  min_app_version: MIN_JUDGE_APP_VERSION,
  app_version_ok: isAppVersionOk(appVersion),
  // Bản app giám định mới nhất + ghi chú { vi: [...], en: [...] } (app bản cũ bỏ qua trường này)
  app_release: getJudgeRelease(),
  ...getApkInfo(),
});

module.exports = { MIN_JUDGE_APP_VERSION, compareVersions, isAppVersionOk, judgeAppRequirement };
