/**
 * Cấu hình kết nối máy chủ bản quyền / đám mây (DigiSports backend).
 *
 * Base URL đặt ở MỘT chỗ duy nhất. Có thể ghi đè bằng biến môi trường
 * LICENSE_API_BASE (vd. http://127.0.0.1:3091/api/v1 khi phát triển/kiểm thử).
 */
const DEFAULT_API_BASE = 'https://digisports.com.vn/api/v1';

const getApiBase = () => String(process.env.LICENSE_API_BASE || DEFAULT_API_BASE).replace(/\/+$/, '');

const apiUrl = (p = '') => `${getApiBase()}${p.startsWith('/') ? p : `/${p}`}`;

module.exports = {
    DEFAULT_API_BASE,
    getApiBase,
    apiUrl,

    // Giá trị mặc định khi backend chưa trả về (hợp đồng A0/A1)
    DEFAULT_HEARTBEAT_INTERVAL_SEC: 21600, // 6 giờ
    DEFAULT_OFFLINE_GRACE_DAYS: 30,
    DEFAULT_AUTO_BACKUP_HOURS: 24,
    DEFAULT_QUOTA_BYTES: 314572800, // 300 MB
    HEARTBEAT_STARTUP_DELAY_MS: 10 * 1000,
    HEARTBEAT_RETRY_SEC: 15 * 60, // thử lại sau 15 phút khi mất mạng
    CLOCK_ROLLBACK_TOLERANCE_MS: 24 * 60 * 60 * 1000, // đồng hồ lùi quá 1 ngày → cần xác thực online
    REQUEST_TIMEOUT_MS: 15000,

    // Các key trong config_values (key='system') được đồng bộ từ license → giữ nguyên khi khôi phục
    LICENSE_CONFIG_KEYS: [
        'hiddenFields', 'disabledFields', 'hiddenGroups', 'allowedOptions',
        'ap_dung_quyen', 'ap_dung_vonhac', 'ap_dung_doikhang',
    ],
};
