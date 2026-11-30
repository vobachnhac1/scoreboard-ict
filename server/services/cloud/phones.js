/**
 * Điện thoại giám định dùng chung license của máy này (hợp đồng D).
 * Nguồn: bảng license_child (ghi khi mobile gọi check-active) + kết nối socket đang mở.
 */
const init_config_db = require('../init-config');

// Điện thoại check-active gần đây nhưng chưa kịp vào phòng socket vẫn được tính là đang dùng chỗ
const PENDING_CONNECT_WINDOW_MS = 5 * 60 * 1000;
// Không lấy được danh sách socket → coi thiết bị check-active trong 12 giờ gần nhất là đang dùng
const FALLBACK_WINDOW_MS = 12 * 60 * 60 * 1000;

/** Danh sách điện thoại đang kết nối socket (chờ duyệt hoặc đã duyệt). null = không xác định được */
function getConnectedPhones() {
    try {
        const socketModule = require('../../config/socket');
        const list = typeof socketModule.getConnectedPhones === 'function' ? socketModule.getConnectedPhones() : null;
        return Array.isArray(list) ? list : null;
    } catch (e) {
        return null;
    }
}

const ms = (v) => {
    if (!v) return 0;
    // license_child.last_seen_at lưu ISO
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : 0;
};

/** Gộp license_child theo device_id (lấy bản ghi thấy gần nhất) */
async function getKnownPhones() {
    const rows = (await init_config_db.getAllLicenseChild()) || [];
    const byId = new Map();
    for (const r of rows) {
        if (!r.device_id) continue;
        const prev = byId.get(r.device_id);
        if (!prev || ms(r.last_seen_at) >= ms(prev.last_seen_at)) byId.set(r.device_id, r);
    }
    return byId;
}

/**
 * Danh sách điện thoại để báo lên heartbeat (đúng trường của hợp đồng A1).
 */
async function listPhonesForHeartbeat() {
    const known = await getKnownPhones();
    const connected = getConnectedPhones() || [];
    const connectedIds = new Set(connected.map((c) => c.device_id).filter(Boolean));
    const out = [];
    for (const [deviceId, r] of known) {
        out.push({
            deviceId,
            name: r.device_name || undefined,
            model: r.device_model || undefined,
            platform: r.platform || undefined,
            appVersion: r.app_version || undefined,
            connected: connectedIds.has(deviceId),
        });
    }
    // Điện thoại đang kết nối nhưng chưa có trong license_child (mobile bản cũ)
    for (const c of connected) {
        if (c.device_id && !known.has(c.device_id)) {
            out.push({ deviceId: c.device_id, name: c.device_name || undefined, connected: true });
        }
    }
    return out;
}

/**
 * Các điện thoại KHÁC đang dùng chỗ (để giới hạn maxPhones).
 * Tiêu chí: đang kết nối socket (chờ duyệt/đã duyệt) ∪ vừa check-active trong 5 phút.
 * Nếu không đọc được socket → thiết bị check-active trong 12 giờ gần nhất.
 */
async function getPhonesInUse(excludeDeviceId) {
    const known = await getKnownPhones();
    const connected = getConnectedPhones();
    const now = Date.now();
    const ids = new Set();
    if (connected) {
        connected.forEach((c) => c.device_id && ids.add(c.device_id));
        for (const [id, r] of known) {
            if (now - ms(r.last_seen_at) <= PENDING_CONNECT_WINDOW_MS) ids.add(id);
        }
    } else {
        for (const [id, r] of known) {
            if (now - ms(r.last_seen_at) <= FALLBACK_WINDOW_MS) ids.add(id);
        }
    }
    if (excludeDeviceId) ids.delete(excludeDeviceId);
    return [...ids];
}

module.exports = { listPhonesForHeartbeat, getPhonesInUse, getConnectedPhones };
