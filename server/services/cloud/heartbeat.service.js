/**
 * Heartbeat: báo trạng thái máy lên backend (hợp đồng A1) và nhận lệnh từ xa (A2).
 *  - Chạy sau 10s khi server khởi động, sau đó theo heartbeatIntervalSec (mặc định 6 giờ).
 *  - Mất mạng → thử lại sau 15 phút.
 *  - Bản cài cũ đã kích hoạt nhưng chưa có deviceToken → tự gọi lại activate bằng license key đang lưu.
 *  - 401 → xoá deviceToken, đánh dấu cần kích hoạt lại (xử lý trong api.js), không xoá dữ liệu giải.
 */
const os = require('os');
const store = require('./session.store');
const api = require('./api');
const offline = require('./offline');
const phones = require('./phones');
const licenseService = require('../license/license.service');
const { getUUID, getMacAddress } = require('../../config/config');
const {
    DEFAULT_HEARTBEAT_INTERVAL_SEC,
    HEARTBEAT_STARTUP_DELAY_MS,
    HEARTBEAT_RETRY_SEC,
} = require('../../config/cloud');

const APP_VERSION = (() => {
    try {
        return require('../../../package.json').version;
    } catch (e) {
        return null;
    }
})();

const MAX_REMEMBERED_COMMANDS = 100;

class HeartbeatService {
    constructor() {
        this.timer = null;
        this.running = null; // Promise của lần chạy hiện tại
        this.started = false;
        this.backupService = null; // gắn từ index.js để tránh require vòng
    }

    setBackupService(svc) {
        this.backupService = svc;
    }

    /** Bắt đầu lịch heartbeat (gọi 1 lần khi server khởi động) */
    start({ delayMs = HEARTBEAT_STARTUP_DELAY_MS } = {}) {
        if (this.started) return;
        this.started = true;
        this._schedule(delayMs);
    }

    stop() {
        this.started = false;
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
    }

    _schedule(delayMs) {
        if (!this.started) return;
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            this.run('scheduled').catch((e) => console.error('[heartbeat] lỗi:', e.message));
        }, Math.max(1000, delayMs));
        if (this.timer.unref) this.timer.unref();
    }

    _intervalMs() {
        const sec = Number(store.get('heartbeatIntervalSec'));
        return (Number.isFinite(sec) && sec >= 60 ? sec : DEFAULT_HEARTBEAT_INTERVAL_SEC) * 1000;
    }

    /** Gọi heartbeat ngay (dùng cho nút "Kiểm tra lại" / lệnh REFRESH_LICENSE). Không chạy chồng. */
    async run(reason = 'manual') {
        if (this.running) return this.running;
        this.running = this._run(reason).finally(() => {
            this.running = null;
        });
        return this.running;
    }

    async _ensureToken(license) {
        if (store.get('deviceToken')) return true;
        if (store.get('needReactivation')) return false;
        // Bản cài cũ: gọi lại activate bằng key đang lưu để lấy deviceToken
        console.log('[heartbeat] Chưa có deviceToken → gọi lại activate để lấy token');
        const result = await licenseService.checkLicenseOnline(license.license_key, await getUUID(), getMacAddress());
        if (!result?.success) {
            const err = new Error(result?.error || 'Không lấy được deviceToken');
            err.offline = result && result.online === false;
            throw err;
        }
        return !!store.get('deviceToken');
    }

    async _buildPayload() {
        let phoneList = [];
        try {
            phoneList = await phones.listPhonesForHeartbeat();
        } catch (e) {
            console.error('[heartbeat] không đọc được danh sách điện thoại:', e.message);
        }
        return {
            appVersion: APP_VERSION || undefined,
            platform: process.platform,
            osVersion: os.release(),
            hostname: os.hostname(),
            lastBackupAt: store.get('lastBackupAt') || undefined,
            phones: phoneList,
        };
    }

    async _run(reason) {
        store.set('lastHeartbeatAttemptAt', new Date().toISOString());
        let nextDelay = this._intervalMs();
        try {
            const license = await licenseService.getCurrentLicenseFromDB();
            if (!license) {
                return { ok: false, skipped: 'NO_LICENSE' };
            }
            if (store.get('needReactivation')) {
                return { ok: false, skipped: 'NEED_REACTIVATION' };
            }

            let hasToken;
            try {
                hasToken = await this._ensureToken(license);
            } catch (e) {
                store.set('lastHeartbeatError', e.message);
                if (e.offline) nextDelay = Math.min(nextDelay, HEARTBEAT_RETRY_SEC * 1000);
                return { ok: false, error: e.message };
            }
            if (!hasToken) {
                // Backend chưa hỗ trợ deviceToken: activate thành công vẫn được tính là đã online
                return { ok: false, skipped: 'NO_TOKEN' };
            }

            const payload = await this._buildPayload();
            const res = await api.request('POST', '/heartbeat', { data: payload });
            await this._applyResponse(res || {});
            store.del('lastHeartbeatError');
            nextDelay = this._intervalMs();

            // Lệnh từ xa rồi tới tự sao lưu định kỳ: chạy nền, tuần tự, không chặn kết quả heartbeat
            const commands = Array.isArray(res?.commands) ? res.commands : [];
            this.lastBackground = (async () => {
                if (commands.length) {
                    await this._processCommands(commands).catch((e) => console.error('[heartbeat] lỗi xử lý lệnh:', e.message));
                }
                if (this.backupService) {
                    await this.backupService.maybeAutoBackup().catch((e) => console.error('[heartbeat] auto backup:', e.message));
                }
            })();
            return { ok: true, reason, commands: commands.length };
        } catch (e) {
            store.set('lastHeartbeatError', e.message);
            if (api.isNetworkError(e) || (e.status && e.status >= 500)) {
                nextDelay = Math.min(nextDelay, HEARTBEAT_RETRY_SEC * 1000);
            }
            return { ok: false, error: e.message, status: e.status || null };
        } finally {
            this._schedule(nextDelay);
        }
    }

    async _applyResponse(res) {
        const toNum = (v) => (v === undefined || v === null || !Number.isFinite(Number(v)) ? undefined : Number(v));
        if (res.license) {
            try {
                await licenseService.applyRemoteLicense(res.license);
            } catch (e) {
                console.error('[heartbeat] cập nhật license local lỗi:', e.message);
            }
        }
        const backup = res.backup || {};
        store.setMany({
            customer: res.customer && typeof res.customer === 'object' ? res.customer : undefined,
            device: res.device || undefined,
            heartbeatIntervalSec: toNum(res.heartbeatIntervalSec),
            offlineGraceDays: toNum(res.offlineGraceDays),
            quota:
                backup.quotaBytes !== undefined || backup.usedBytes !== undefined
                    ? { quotaBytes: toNum(backup.quotaBytes), usedBytes: toNum(backup.usedBytes) }
                    : undefined,
            autoBackup: backup.autoBackup || undefined,
            // Ngoài hợp đồng: backup.enabled=false khi máy chủ chưa cấu hình lưu trữ → ẩn/khoá sao lưu đám mây
            backupEnabled: backup.enabled === undefined ? undefined : !!backup.enabled,
            remoteLastBackupAt: backup.lastBackupAt || undefined,
            lastHeartbeatAt: new Date().toISOString(),
        });
        offline.markOnline({ serverTime: res.serverTime });
    }

    _rememberCommand(id) {
        const seen = store.get('processedCommands', []);
        const list = Array.isArray(seen) ? seen.filter((x) => x !== id) : [];
        list.push(id);
        store.set('processedCommands', list.slice(-MAX_REMEMBERED_COMMANDS));
    }

    async _ack(id, status, result) {
        try {
            await api.request('POST', `/commands/${encodeURIComponent(id)}/ack`, {
                data: result === undefined ? { status } : { status, result },
            });
            return true;
        } catch (e) {
            console.error(`[heartbeat] ack lệnh ${id} lỗi:`, e.message);
            return false;
        }
    }

    async _processCommands(commands) {
        const processed = new Set(store.get('processedCommands', []) || []);
        for (const cmd of commands) {
            if (!cmd || !cmd.id) continue;
            // Lệnh đã xử lý nhưng ack chưa tới máy chủ → chỉ ack lại
            if (processed.has(cmd.id)) {
                await this._ack(cmd.id, 'DONE', { duplicate: true });
                continue;
            }
            const outcome = await this.executeCommand(cmd);
            this._rememberCommand(cmd.id);
            await this._ack(cmd.id, outcome.status, outcome.result);
        }
    }

    /** Thực thi 1 lệnh → { status: 'DONE'|'FAILED', result } */
    async executeCommand(cmd) {
        const type = String(cmd.type || '').toUpperCase();
        try {
            switch (type) {
                case 'BACKUP_NOW': {
                    if (!this.backupService) throw new Error('Dịch vụ sao lưu chưa sẵn sàng');
                    await this.backupService.waitIdle();
                    const label = cmd.payload?.label || 'Sao lưu theo yêu cầu từ xa';
                    const backup = await this.backupService.createBackup({ kind: 'MANUAL', label, source: 'REMOTE' });
                    return { status: 'DONE', result: { backupId: backup?.id || null, sizeBytes: backup?.sizeBytes || null } };
                }
                case 'MESSAGE': {
                    const p = cmd.payload || {};
                    store.addMessage({
                        id: cmd.id,
                        type: 'MESSAGE',
                        title: p.title || 'Thông báo từ DigiSports',
                        body: p.body || p.message || '',
                        payload: p,
                        createdAt: cmd.createdAt,
                    });
                    return { status: 'DONE' };
                }
                case 'REFRESH_LICENSE': {
                    const license = await licenseService.getCurrentLicenseFromDB();
                    if (!license) return { status: 'FAILED', result: 'Máy chưa kích hoạt bản quyền' };
                    const r = await licenseService.checkLicenseOnline(license.license_key, await getUUID(), getMacAddress());
                    return r?.success
                        ? { status: 'DONE', result: { valid: !!r.valid, expirationDate: r.expirationDate || null } }
                        : { status: 'FAILED', result: r?.error || 'Không kiểm tra được bản quyền' };
                }
                default:
                    return { status: 'FAILED', result: `Lệnh không được hỗ trợ: ${cmd.type}` };
            }
        } catch (e) {
            return { status: 'FAILED', result: e.message };
        }
    }
}

module.exports = new HeartbeatService();
