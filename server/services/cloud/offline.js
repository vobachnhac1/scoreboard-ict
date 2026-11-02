/**
 * Giới hạn dùng offline:
 *  - lastOnlineAt: lần cuối xác thực online thành công (activate/heartbeat)
 *  - maxSeenTime: thời điểm lớn nhất đồng hồ máy từng ghi nhận (chống lùi đồng hồ)
 * Nếu quá offlineGraceDays không xác thực được, hoặc đồng hồ lùi > 1 ngày so với maxSeenTime
 * → license cần kiểm tra online (requireOnline), UI báo "Cần kết nối internet để xác thực bản quyền".
 */
const store = require('./session.store');
const { DEFAULT_OFFLINE_GRACE_DAYS, CLOCK_ROLLBACK_TOLERANCE_MS } = require('../../config/cloud');

const DAY_MS = 24 * 60 * 60 * 1000;
const REQUIRE_ONLINE_MESSAGE = 'Cần kết nối internet để xác thực bản quyền';

const toMs = (v) => {
    if (!v) return null;
    const t = typeof v === 'number' ? v : Date.parse(v);
    return Number.isFinite(t) ? t : null;
};

/** Ghi nhận một lần xác thực online thành công */
function markOnline({ serverTime } = {}) {
    const nowIso = new Date().toISOString();
    store.setMany({
        lastOnlineAt: nowIso,
        // Tin đồng hồ máy tại thời điểm vừa online được (tránh báo sai do lệch múi giờ/đồng hồ so với server)
        maxSeenTime: nowIso,
        serverTime: serverTime || undefined,
    });
}

function getGraceDays() {
    const raw = store.get('offlineGraceDays');
    const v = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
    return Number.isFinite(v) && v >= 0 ? v : DEFAULT_OFFLINE_GRACE_DAYS;
}

/**
 * Đánh giá trạng thái offline hiện tại. Có cập nhật maxSeenTime khi đồng hồ tiến lên.
 * @returns {{requireOnline:boolean, reason:string|null, message:string|null, lastOnlineAt:string|null,
 *            graceDays:number, daysLeft:number|null}}
 */
function evaluate() {
    const now = Date.now();
    let lastOnline = toMs(store.get('lastOnlineAt'));
    if (!lastOnline) {
        // Bản cài cũ vừa nâng cấp: bắt đầu tính thời gian ân hạn từ bây giờ
        lastOnline = now;
        store.set('lastOnlineAt', new Date(now).toISOString());
    }
    const maxSeen = toMs(store.get('maxSeenTime')) || now;
    const graceDays = getGraceDays();

    let reason = null;
    if (now < maxSeen - CLOCK_ROLLBACK_TOLERANCE_MS) {
        reason = 'CLOCK_ROLLBACK';
    } else if (graceDays > 0 && now - lastOnline > graceDays * DAY_MS) {
        reason = 'GRACE_EXPIRED';
    }

    if (!reason && now > maxSeen) {
        store.set('maxSeenTime', new Date(now).toISOString());
    }

    const daysLeft = graceDays > 0 ? Math.max(0, Math.floor((lastOnline + graceDays * DAY_MS - now) / DAY_MS)) : null;
    return {
        requireOnline: !!reason,
        reason,
        message: reason ? REQUIRE_ONLINE_MESSAGE : null,
        lastOnlineAt: new Date(lastOnline).toISOString(),
        graceDays,
        daysLeft,
    };
}

module.exports = { markOnline, evaluate, REQUIRE_ONLINE_MESSAGE };
