/**
 * Điểm vào các dịch vụ đám mây của máy desktop:
 * heartbeat, sao lưu đám mây, cổng khách hàng, thông báo từ quản trị.
 */
const store = require('./session.store');
const api = require('./api');
const offline = require('./offline');
const phones = require('./phones');
const heartbeat = require('./heartbeat.service');
const backup = require('./backup.service');
const licenseService = require('../license/license.service');
const { DEFAULT_QUOTA_BYTES, DEFAULT_HEARTBEAT_INTERVAL_SEC, DEFAULT_AUTO_BACKUP_HOURS, getApiBase } = require('../../config/cloud');

heartbeat.setBackupService(backup);

let initialized = false;
let autoBackupTimer = null;

/** Gọi 1 lần khi server khởi động */
function init() {
    if (initialized) return;
    initialized = true;
    heartbeat.start();
    // Kiểm tra tự sao lưu mỗi giờ (chỉ chạy khi đã đến hạn và có deviceToken)
    autoBackupTimer = setInterval(() => {
        backup.maybeAutoBackup().catch((e) => console.error('[cloud] auto backup:', e.message));
    }, 60 * 60 * 1000);
    if (autoBackupTimer.unref) autoBackupTimer.unref();
}

const maskKey = (k) => (k && k.length > 8 ? `${k.slice(0, 4)}…${k.slice(-4)}` : k || null);

/** Trạng thái tổng hợp cho UI (GET /api/cloud/status) */
async function getStatus() {
    const s = store.all();
    const row = await licenseService.getCurrentLicenseFromDB();
    let offlineState = null;
    try {
        offlineState = offline.evaluate();
    } catch (e) {
        offlineState = null;
    }
    let phoneList = [];
    try {
        phoneList = await phones.listPhonesForHeartbeat();
    } catch (e) {
        phoneList = [];
    }
    const daysRemaining = row?.expiration_date
        ? Math.ceil((new Date(row.expiration_date) - new Date()) / 86400000)
        : null;
    const quota = s.quota || {};
    return {
        apiBase: getApiBase(),
        license: row
            ? {
                  licenseKey: maskKey(row.license_key),
                  status: s.licenseStatus || (row.status === 'active' ? 'ACTIVE' : 'INACTIVE'),
                  valid: row.status === 'active' && daysRemaining > 0 && !s.needReactivation && !offlineState?.requireOnline,
                  packageName: row.package_name,
                  expirationDate: row.expiration_date,
                  daysRemaining: daysRemaining == null ? null : Math.max(0, daysRemaining),
              }
            : null,
        customer: s.customer || null,
        connected: !!s.deviceToken,
        needReactivation: !!s.needReactivation,
        lastOnlineAt: s.lastOnlineAt || null,
        lastHeartbeatAt: s.lastHeartbeatAt || null,
        lastHeartbeatAttemptAt: s.lastHeartbeatAttemptAt || null,
        lastHeartbeatError: s.lastHeartbeatError || null,
        heartbeatIntervalSec: s.heartbeatIntervalSec || DEFAULT_HEARTBEAT_INTERVAL_SEC,
        serverTime: s.serverTime || null,
        offline: offlineState,
        quota: {
            quotaBytes: quota.quotaBytes || DEFAULT_QUOTA_BYTES,
            usedBytes: quota.usedBytes || 0,
        },
        lastBackupAt: s.lastBackupAt || s.remoteLastBackupAt || null,
        autoBackup: {
            enabled: s.autoBackup?.enabled !== false,
            intervalHours: s.autoBackup?.intervalHours || DEFAULT_AUTO_BACKUP_HOURS,
            lastError: s.lastAutoBackupError || null,
        },
        backupEnabled: s.backupEnabled !== false,
        backupBusy: backup.busy,
        backupStage: backup.stage || null,
        backupDownload: backup.stage === 'download' ? backup.download || null : null,
        maxPhones: s.maxPhones ?? null,
        maxComputers: s.maxComputers ?? null,
        phones: phoneList,
        messages: store.listMessages({ unreadOnly: true, limit: 20 }),
    };
}

/** Link đăng nhập tự động cổng khách hàng (A3) */
async function getPortalLink() {
    const res = await api.request('POST', '/portal-link');
    if (!res?.url) throw new Error('Máy chủ không trả về đường dẫn cổng khách hàng.');
    return { url: res.url, expiresIn: res.expiresIn || null };
}

module.exports = {
    init,
    getStatus,
    getPortalLink,
    heartbeat,
    backup,
    store,
};
