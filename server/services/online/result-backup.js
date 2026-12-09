/**
 * Hẹn sao lưu đám mây loại TOURNAMENT_END khi có trận/bài của nội dung "Giải trực tuyến" chuyển FIN
 * (hợp đồng mục 6) → backend đọc bản sao lưu và đưa kết quả lên cổng.
 *
 * - Gộp: trận FIN đầu tiên hẹn 1 lần sao lưu sau ~2 phút; các trận FIN tiếp theo trong khoảng đó dùng chung lần hẹn
 *   (không lùi hẹn mãi khi chấm liên tục).
 * - Chỉ khi máy có deviceToken, máy chủ bật sao lưu (backupEnabled) và người dùng không tắt tự sao lưu.
 * - Không làm chậm API chấm điểm: notifyFinished() chỉ đặt việc vào hàng đợi (setImmediate), mọi lỗi bị nuốt.
 */
const store = require('../cloud/session.store');
const backup = require('../cloud/backup.service');
const online = require('./online.service');

const DEFAULT_DELAY_MS = 2 * 60 * 1000;
const BUSY_RETRY_MS = 15 * 1000;
const FAIL_RETRY_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 3;

const delayMs = () => {
    const v = Number(process.env.ONLINE_RESULT_BACKUP_DELAY_MS);
    return Number.isFinite(v) && v >= 0 ? v : DEFAULT_DELAY_MS;
};

const state = {
    timer: null,
    dueAt: null,
    attempts: 0,
    running: false,
    triggers: 0,
    lastTriggerAt: null,
    lastSkipReason: null,
    lastBackupAt: null,
    lastBackupId: null,
    lastError: null,
};

function eligibility() {
    if (!store.get('deviceToken')) return 'Máy chưa kích hoạt bản quyền / chưa có mã thiết bị';
    if (store.get('backupEnabled') === false) return 'Máy chủ chưa bật sao lưu đám mây';
    if ((store.get('autoBackup') || {}).enabled === false) return 'Người dùng đã tắt tự sao lưu';
    return null;
}

function schedule(ms) {
    if (state.timer) return;
    state.dueAt = new Date(Date.now() + ms).toISOString();
    state.timer = setTimeout(run, ms);
}

async function run() {
    state.timer = null;
    state.dueAt = null;
    const reason = eligibility();
    if (reason) {
        state.lastSkipReason = reason;
        return;
    }
    if (backup.busy || state.running) {
        schedule(BUSY_RETRY_MS);
        return;
    }
    state.running = true;
    state.attempts += 1;
    try {
        // Tên/đơn vị hiện tại (đã thay win.N) phải có trong competition_match trước khi chụp CSDL
        try {
            online.syncAllLinkedDk();
        } catch (e) {
            console.error('[online] đồng bộ tên trận trước sao lưu lỗi:', e.message);
        }
        const b = await backup.createBackup({ kind: 'TOURNAMENT_END', label: 'Kết quả Giải trực tuyến', source: 'online-event' });
        state.lastBackupAt = new Date().toISOString();
        state.lastBackupId = b?.id || null;
        state.lastError = null;
        state.attempts = 0;
    } catch (e) {
        state.lastError = e.message;
        console.error('[online] sao lưu kết quả lỗi:', e.message);
        if (state.attempts < MAX_ATTEMPTS && e.code !== 'NO_TOKEN') schedule(FAIL_RETRY_MS);
        else state.attempts = 0;
    } finally {
        state.running = false;
    }
}

/**
 * Gọi sau khi 1 trận ('match') / bài ('team') chuyển FIN. Không chặn, không ném lỗi.
 * @param {'match'|'team'} type
 * @param {number|string} id
 * @param {number|string} [dkId] - competition_dk_id nếu nơi gọi đã biết
 */
function notifyFinished(type, id, dkId) {
    setImmediate(() => {
        try {
            const competitionDkId = dkId || online.dkIdOf(type, id);
            if (!online.isLinkedDk(competitionDkId)) return;
            state.triggers += 1;
            state.lastTriggerAt = new Date().toISOString();
            const reason = eligibility();
            if (reason) {
                state.lastSkipReason = reason;
                return;
            }
            state.lastSkipReason = null;
            state.attempts = 0;
            schedule(delayMs());
        } catch (e) {
            console.error('[online] hẹn sao lưu kết quả lỗi:', e.message);
        }
    });
}

function status() {
    return {
        pending: !!state.timer,
        dueAt: state.dueAt,
        running: state.running,
        delayMs: delayMs(),
        triggers: state.triggers,
        lastTriggerAt: state.lastTriggerAt,
        lastSkipReason: state.lastSkipReason,
        lastBackupAt: state.lastBackupAt,
        lastBackupId: state.lastBackupId,
        lastError: state.lastError,
    };
}

/**
 * Nhóm sân N10 "Đưa kết quả lên web": gửi ngay (không chờ hẹn), chờ xong rồi trả trạng thái.
 * Máy nào trong nhóm cũng có kết quả của mọi sân, nên một bản sao lưu là đủ.
 */
async function uploadNow() {
    const reason = eligibility();
    if (reason) throw Object.assign(new Error(reason), { status: 409, code: 'NOT_ELIGIBLE' });
    if (state.timer) { clearTimeout(state.timer); state.timer = null; state.dueAt = null; }
    for (let i = 0; i < 40 && (backup.busy || state.running); i++) await new Promise((r) => setTimeout(r, 500));
    if (backup.busy || state.running) throw Object.assign(new Error('Đang sao lưu – thử lại sau ít phút'), { status: 409, code: 'BUSY' });
    state.attempts = 0;
    await run();
    if (state.lastError) throw Object.assign(new Error(state.lastError), { status: 502, code: 'UPLOAD_FAILED' });
    return status();
}

module.exports = { notifyFinished, status, eligibility, uploadNow };
