/**
 * Sao lưu đám mây qua backend (MinIO presigned URL) – hợp đồng A4.
 *
 * Tạo bản sao lưu: db.backup() (SQLite nhất quán) → gzip → sha256
 *   → POST /client/v1/backups → PUT uploadUrl → POST /client/v1/backups/:id/complete
 * Khôi phục: tải về + kiểm sha256 → giải nén → kiểm tra toàn vẹn → sao lưu PRE_RESTORE
 *   → chép các bảng dữ liệu giải đấu vào CSDL hiện tại trong 1 transaction,
 *     GIỮ NGUYÊN các bảng license / phiên đám mây và các key cấu hình đồng bộ từ license.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const axios = require('axios');
const Database = require('better-sqlite3');

const store = require('./session.store');
const api = require('./api');
const { DB_SCHEME } = require('../common/constant_sql');
const { DEFAULT_AUTO_BACKUP_HOURS, LICENSE_CONFIG_KEYS } = require('../../config/cloud');

const APP_VERSION = (() => {
    try {
        return require('../../../package.json').version;
    } catch (e) {
        return null;
    }
})();

// Bảng KHÔNG bị ghi đè khi khôi phục
const PRESERVED_TABLES = new Set([
    'license_activation',
    'license_child',
    'license',
    'initconfig',
    'client_session',
    'client_message',
]);

const KINDS = ['MANUAL', 'SCHEDULED', 'PRE_RESTORE', 'TOURNAMENT_END'];
const LOCAL_SAFETY_COPIES = 3;
const HOUR_MS = 60 * 60 * 1000;

const qi = (name) => `"${String(name).replace(/"/g, '""')}"`;

function workDir() {
    const dir = path.join(os.tmpdir(), 'digisports-cloud-backup');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

function safetyDir() {
    const base = process.env.USER_DATA_PATH || path.dirname(DB_SCHEME);
    const dir = path.join(base, 'backups', 'pre-restore');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

const rm = (p) => {
    try {
        if (p && fs.existsSync(p)) fs.unlinkSync(p);
    } catch (e) {
        /* ignore */
    }
};

async function sha256File(file) {
    const hash = crypto.createHash('sha256');
    await pipeline(fs.createReadStream(file), hash);
    return hash.digest('hex');
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

class CloudBackupService {
    constructor() {
        this.busy = null; // 'BACKUP' | 'RESTORE'
        // Figma S2b/S2d: bước đang chạy khi khôi phục – màn hình hỏi /api/cloud/status để hiện tiến độ thật
        // download | verify | pre_backup | safety | apply | null
        this.stage = null;
    }

    _db() {
        return store.raw();
    }

    /** Đợi thao tác sao lưu/khôi phục đang chạy (nếu có) kết thúc, tối đa `timeoutMs` */
    async waitIdle(timeoutMs = 10 * 60 * 1000) {
        const start = Date.now();
        while (this.busy && Date.now() - start < timeoutMs) {
            await new Promise((r) => setTimeout(r, 500));
        }
    }

    /** Ảnh chụp SQLite nhất quán (an toàn cả khi đang ghi, WAL) */
    async _snapshot(destPath) {
        await this._db().backup(destPath);
        return destPath;
    }

    /**
     * Chuẩn bị bản chụp: xoá dữ liệu phiên đám mây (deviceToken...) khỏi bản sao – các bảng này
     * luôn được giữ nguyên khi khôi phục nên không cần mang theo – và thu thập meta.
     */
    /**
     * Xoá mọi bí mật khỏi bản chụp CSDL (bản sao lưu đám mây / tại máy): ai tải được file sao lưu
     * (quản trị, khách, người được gửi file) không được lấy token thiết bị để giả làm máy này.
     * - client_session / client_message: xoá hết (deviceToken, phiên đám mây, hàng đợi thông báo).
     * - license_activation.api_response: phản hồi kích hoạt thô của máy chủ (có deviceToken) → bỏ.
     *   Bảng bản quyền vốn được GIỮ NGUYÊN khi khôi phục nên file sao lưu không cần các giá trị này.
     * - Quét mọi bảng/cột còn lại: thay mọi giá trị bí mật đã biết (token…) bằng '[redacted]'.
     */
    _redactSecrets(db, tables) {
        const SECRET_KEY = /token|secret|password|passwd/i;
        const secrets = new Set();
        const collect = (v, key = '') => {
            if (v == null) return;
            if (typeof v === 'string') {
                if (SECRET_KEY.test(key) && v.length >= 12) secrets.add(v);
                return;
            }
            if (typeof v === 'object') for (const [k, x] of Object.entries(v)) collect(x, k);
        };
        const parse = (s) => {
            try {
                return JSON.parse(s);
            } catch (e) {
                return s;
            }
        };
        if (tables.has('client_session')) {
            for (const r of db.prepare('SELECT key, value FROM client_session').all()) collect(parse(r.value), r.key);
        }
        if (tables.has('license_activation')) {
            const cols = db.prepare('PRAGMA table_info(license_activation)').all().map((c) => c.name);
            if (cols.includes('api_response')) {
                for (const r of db.prepare('SELECT api_response FROM license_activation').all()) collect(parse(r.api_response));
                db.exec('UPDATE license_activation SET api_response = NULL');
            }
        }
        for (const t of ['client_session', 'client_message']) {
            if (tables.has(t)) db.exec(`DELETE FROM ${qi(t)}`);
        }
        const list = [...secrets].filter((s) => s.length >= 12);
        if (list.length) {
            for (const t of tables) {
                if (t.startsWith('sqlite_')) continue;
                for (const c of db.prepare(`PRAGMA table_info(${qi(t)})`).all()) {
                    for (const s of list) {
                        db.prepare(`UPDATE ${qi(t)} SET ${qi(c.name)} = REPLACE(CAST(${qi(c.name)} AS TEXT), ?, '[redacted]') WHERE instr(CAST(${qi(c.name)} AS TEXT), ?) > 0`).run(s, s);
                    }
                }
            }
        }
        // Dọn trang trống (secure_delete đã ghi đè dữ liệu cũ; VACUUM để file gọn và chắc chắn không còn mảnh cũ)
        db.exec('VACUUM');
    }

    _prepareSnapshot(sqlitePath, label) {
        const meta = { label: label || undefined };
        let db;
        try {
            db = new Database(sqlitePath, { fileMustExist: true });
            const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
            db.pragma('journal_mode = DELETE'); // bản sao là 1 file duy nhất, không kèm -wal/-shm
            db.pragma('secure_delete = ON');
            this._redactSecrets(db, tables);
            const count = (t) => (tables.has(t) ? db.prepare(`SELECT COUNT(*) AS n FROM ${qi(t)}`).get().n : 0);
            meta.tournaments = count('competition_dk');
            meta.matches = count('competition_match') + count('competition_match_team');
            meta.dbSchema = `v${db.pragma('user_version', { simple: true })}-t${tables.size}`;
        } catch (e) {
            console.error('[cloud-backup] đọc meta lỗi:', e.message);
        } finally {
            try {
                db && db.close();
            } catch (e) {
                /* ignore */
            }
        }
        return meta;
    }

    async _gzip(src, dest) {
        await pipeline(fs.createReadStream(src), zlib.createGzip({ level: 9 }), fs.createWriteStream(dest));
        return dest;
    }

    async _gunzip(src, dest) {
        await pipeline(fs.createReadStream(src), zlib.createGunzip(), fs.createWriteStream(dest));
        return dest;
    }

    /**
     * Tạo bản sao lưu và tải lên đám mây.
     * @param {{kind?:string, label?:string, source?:string}} opts
     */
    async createBackup({ kind = 'MANUAL', label, source } = {}) {
        if (this.busy) throw new Error(this.busy === 'RESTORE' ? 'Đang khôi phục dữ liệu, vui lòng đợi.' : 'Đang có một bản sao lưu được tạo, vui lòng đợi.');
        this.busy = 'BACKUP';
        try {
            return await this._createBackup({ kind, label, source });
        } finally {
            this.busy = null;
        }
    }

    async _createBackup({ kind, label, source }) {
        if (!KINDS.includes(kind)) kind = 'MANUAL';
        if (store.get('backupEnabled') === false) {
            throw new Error('Máy chủ chưa bật tính năng sao lưu đám mây.');
        }
        const dir = workDir();
        const base = `DigiSports_${stamp()}`;
        const rawPath = path.join(dir, `${base}.sqlite`);
        const gzPath = path.join(dir, `${base}.sqlite.gz`);
        try {
            await this._snapshot(rawPath);
            const meta = this._prepareSnapshot(rawPath, label);
            if (source) meta.source = source;
            await this._gzip(rawPath, gzPath);
            rm(rawPath);
            const sizeBytes = fs.statSync(gzPath).size;
            const sha256 = await sha256File(gzPath);
            const fileName = path.basename(gzPath);

            // 1. Đăng ký bản sao lưu → nhận URL tải lên
            const created = await api.request('POST', '/backups', {
                data: { sizeBytes, sha256, kind, fileName, meta },
            });
            if (!created?.id || !created?.uploadUrl) throw new Error('Máy chủ không trả về địa chỉ tải lên.');
            if (created.quota) this._saveQuota(created.quota);

            // 2. Tải file lên MinIO (presigned)
            const headers = { 'Content-Type': 'application/octet-stream', ...(created.uploadHeaders || {}), 'Content-Length': sizeBytes };
            try {
                await axios({
                    method: created.uploadMethod || 'PUT',
                    url: created.uploadUrl,
                    data: fs.createReadStream(gzPath),
                    headers,
                    maxBodyLength: Infinity,
                    maxContentLength: Infinity,
                    timeout: 10 * 60 * 1000,
                });
            } catch (err) {
                throw new Error(`Tải bản sao lưu lên thất bại: ${err.response?.status ? `HTTP ${err.response.status}` : err.message}`);
            }

            // 3. Xác nhận hoàn tất
            const backup = await api.request('POST', `/backups/${encodeURIComponent(created.id)}/complete`);
            const nowIso = new Date().toISOString();
            store.set('lastBackupAt', nowIso);
            if (kind === 'SCHEDULED') store.set('lastAutoBackupAt', nowIso);
            // Làm mới hạn mức (không bắt buộc)
            this.listBackups().catch(() => {});
            return { ...(backup || {}), id: backup?.id || created.id, sizeBytes: backup?.sizeBytes || sizeBytes, pruned: created.pruned || [] };
        } finally {
            rm(rawPath);
            rm(gzPath);
        }
    }

    _saveQuota(q) {
        if (!q) return;
        const num = (v) => (v === undefined || v === null || !Number.isFinite(Number(v)) ? undefined : Number(v));
        store.set('quota', { quotaBytes: num(q.quotaBytes), usedBytes: num(q.usedBytes) });
    }

    async listBackups() {
        const res = await api.request('GET', '/backups');
        if (res?.quota) this._saveQuota(res.quota);
        const items = Array.isArray(res?.items) ? res.items : [];
        // Cập nhật lần sao lưu cuối từ danh sách của máy này nếu có
        return { items, quota: res?.quota || store.get('quota') || null };
    }

    /** Tải bản sao lưu về, kiểm sha256, giải nén → trả đường dẫn file .sqlite */
    async downloadBackup(id) {
        const info = await api.request('GET', `/backups/${encodeURIComponent(id)}/download`);
        if (!info?.url) throw new Error('Máy chủ không trả về địa chỉ tải xuống.');
        const dir = workDir();
        const gzPath = path.join(dir, `restore_${stamp()}.sqlite.gz`);
        const rawPath = gzPath.replace(/\.gz$/, '');
        try {
            const res = await axios({ method: 'GET', url: info.url, responseType: 'stream', timeout: 10 * 60 * 1000 });
            // Figma S2d: báo dung lượng đã tải cho hộp tiến độ
            const total = Number(res.headers?.['content-length']) || Number(info.sizeBytes) || null;
            this.download = { done: 0, total };
            res.data.on('data', (chunk) => { if (this.download) this.download.done += chunk.length; });
            await pipeline(res.data, fs.createWriteStream(gzPath));
            if (this.busy === 'RESTORE') this.stage = 'verify';
        } catch (err) {
            rm(gzPath);
            throw new Error(`Tải bản sao lưu về thất bại: ${err.response?.status ? `HTTP ${err.response.status}` : err.message}`);
        }
        try {
            const actual = await sha256File(gzPath);
            if (info.sha256 && actual.toLowerCase() !== String(info.sha256).toLowerCase()) {
                throw new Error('Bản sao lưu tải về bị lỗi (sai mã kiểm tra sha256).');
            }
            await this._gunzip(gzPath, rawPath);
            // Kiểm tra là CSDL SQLite hợp lệ
            const db = new Database(rawPath, { readonly: true, fileMustExist: true });
            try {
                const r = db.pragma('quick_check', { simple: true });
                if (r !== 'ok') throw new Error(`CSDL trong bản sao lưu bị hỏng (${r}).`);
            } finally {
                db.close();
            }
            return rawPath;
        } catch (e) {
            rm(rawPath);
            if (/file is not a database|incorrect header check|unexpected end/i.test(e.message)) {
                throw new Error('Tệp sao lưu không hợp lệ.');
            }
            throw e;
        } finally {
            rm(gzPath);
        }
    }

    /**
     * Kiểm tra `file` là CSDL SQLite hợp lệ của ứng dụng (đúng header, không hỏng, có bảng giải đấu).
     * Lỗi → Error có status 400 để API trả "file không hợp lệ" thay vì ghi đè CSDL.
     */
    validateBackupFile(file) {
        const invalid = (msg) => Object.assign(new Error(msg), { status: 400 });
        let header = Buffer.alloc(0);
        try {
            const fd = fs.openSync(file, 'r');
            try {
                header = Buffer.alloc(16);
                fs.readSync(fd, header, 0, 16, 0);
            } finally {
                fs.closeSync(fd);
            }
        } catch (e) {
            throw invalid('Không đọc được tệp sao lưu.');
        }
        if (header.toString('latin1') !== 'SQLite format 3\u0000') {
            throw invalid('Tệp không phải bản sao lưu CSDL hợp lệ (không phải SQLite).');
        }
        let db;
        try {
            db = new Database(file, { readonly: true, fileMustExist: true });
            const r = db.pragma('quick_check', { simple: true });
            if (r !== 'ok') throw invalid(`Tệp sao lưu bị hỏng (${r}).`);
            const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((x) => x.name));
            if (!tables.has('competition_dk') && !tables.has('config_values')) {
                throw invalid('Tệp SQLite này không phải bản sao lưu của ứng dụng (thiếu bảng dữ liệu giải đấu).');
            }
        } catch (e) {
            if (e.status) throw e;
            throw invalid(`Tệp sao lưu không hợp lệ: ${e.message}`);
        } finally {
            try {
                db && db.close();
            } catch (e) {
                /* ignore */
            }
        }
    }

    /**
     * Figma S2a: đọc thông tin tệp sao lưu (không ghi gì) để người dùng xem trước khi khôi phục.
     */
    inspectBackupFile(file, originalName = '') {
        this.validateBackupFile(file);
        const db = new Database(file, { readonly: true, fileMustExist: true });
        try {
            const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((x) => x.name));
            const one = (sql, ...a) => {
                try {
                    return db.prepare(sql).get(...a);
                } catch (e) {
                    return null;
                }
            };
            const count = (t, where = '') => (tables.has(t) ? one(`SELECT COUNT(*) AS n FROM ${qi(t)} ${where}`)?.n || 0 : 0);
            let tournamentName = null;
            if (tables.has('config_values')) {
                const row = one("SELECT value FROM config_values WHERE key='system' AND child_key='ten_giai_dau'");
                tournamentName = row?.value || null;
                if (tournamentName && /^".*"$/.test(tournamentName)) {
                    try {
                        tournamentName = JSON.parse(tournamentName);
                    } catch (e) {
                        /* giữ nguyên */
                    }
                }
            }
            // Đối kháng = competition_dk có trận đối kháng; Quyền/Võ nhạc = có lượt đội
            const dk = tables.has('competition_match') ? one('SELECT COUNT(DISTINCT competition_dk_id) AS n FROM competition_match')?.n || 0 : 0;
            const quyen = tables.has('competition_match_team') ? one('SELECT COUNT(DISTINCT competition_dk_id) AS n FROM competition_match_team')?.n || 0 : 0;
            const latest = [
                tables.has('competition_match') && one('SELECT MAX(updated_at) AS t FROM competition_match')?.t,
                tables.has('competition_match_team') && one('SELECT MAX(updated_at) AS t FROM competition_match_team')?.t,
                tables.has('competition_dk') && one('SELECT MAX(updated_at) AS t FROM competition_dk')?.t,
            ]
                .filter(Boolean)
                .sort()
                .pop();
            const m = String(originalName).match(/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})/);
            const createdAt = m ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`).toISOString() : null;
            return {
                fileName: originalName || path.basename(file),
                sizeBytes: fs.statSync(file).size,
                tournamentName,
                contents: count('competition_dk'),
                dkContents: dk,
                teamContents: quyen,
                matches: count('competition_match') + count('competition_match_team'),
                createdAt,
                latestChangeAt: latest || null,
            };
        } finally {
            db.close();
        }
    }

    /**
     * Khôi phục từ file .sqlite tại máy (người dùng chọn file).
     * Cùng quy tắc với khôi phục đám mây: kiểm tra file trước, giữ 1 bản sao tại máy,
     * chép dữ liệu giải đấu trong 1 transaction, GIỮ NGUYÊN bản quyền / phiên đám mây của máy này.
     */
    async restoreFromFile(filePath) {
        if (this.busy) throw Object.assign(new Error('Đang có thao tác sao lưu/khôi phục khác, vui lòng đợi.'), { status: 409 });
        this.validateBackupFile(filePath);
        this.busy = 'RESTORE';
        try {
            this.stage = 'safety';
            const localCopy = await this._localSafetyCopy();
            this.stage = 'apply';
            const stats = this._applyRestore(filePath);
            store.set('lastRestoreAt', new Date().toISOString());
            return { localSafetyCopy: localCopy, ...stats };
        } finally {
            this.busy = null;
            this.stage = null;
        }
    }

    /** Bản sao lưu tại máy để tải về: CSDL nhất quán, đã xoá phiên đám mây (deviceToken) */
    async createLocalSnapshot(destPath) {
        await this._snapshot(destPath);
        this._prepareSnapshot(destPath);
        return destPath;
    }

    /** Giữ 1 bản sao tại máy trước khi khôi phục (phòng khi mất mạng sau đó) */
    async _localSafetyCopy() {
        const dir = safetyDir();
        const dest = path.join(dir, `pre-restore_${stamp()}.sqlite`);
        await this._snapshot(dest);
        const files = fs
            .readdirSync(dir)
            .filter((f) => f.startsWith('pre-restore_') && f.endsWith('.sqlite'))
            .sort();
        files.slice(0, Math.max(0, files.length - LOCAL_SAFETY_COPIES)).forEach((f) => rm(path.join(dir, f)));
        return dest;
    }

    /**
     * Khôi phục bản sao lưu `id` vào CSDL hiện tại.
     * Trước khi khôi phục: tự sao lưu PRE_RESTORE lên đám mây (+ 1 bản tại máy).
     */
    async restoreBackup(id) {
        if (this.busy) throw new Error('Đang có thao tác sao lưu/khôi phục khác, vui lòng đợi.');
        this.busy = 'RESTORE';
        let srcPath = null;
        try {
            this.stage = 'download';
            srcPath = await this.downloadBackup(id);
            this.stage = 'pre_backup';
            const localCopy = await this._localSafetyCopy();
            let preRestore = null;
            try {
                this.busy = null; // cho phép createBackup chạy bên trong
                preRestore = await this.createBackup({ kind: 'PRE_RESTORE', label: `Trước khi khôi phục ${id}` });
            } catch (e) {
                throw new Error(`Không tạo được bản sao lưu trước khi khôi phục nên đã dừng lại: ${e.message}`);
            } finally {
                this.busy = 'RESTORE';
            }
            this.stage = 'apply';
            const stats = this._applyRestore(srcPath);
            store.set('lastRestoreAt', new Date().toISOString());
            return { restoredFrom: id, preRestoreBackupId: preRestore?.id || null, localSafetyCopy: localCopy, ...stats };
        } finally {
            rm(srcPath);
            this.busy = null;
            this.stage = null;
            this.download = null;
        }
    }

    /**
     * Chép dữ liệu từ file SQLite nguồn vào CSDL hiện tại trong 1 transaction.
     * - Bảng có trong cả hai: xoá dữ liệu hiện tại, chép các cột chung từ nguồn.
     * - Bảng chỉ có trong nguồn: tạo mới theo schema nguồn rồi chép.
     * - Bảng license/phiên đám mây: giữ nguyên. config_values: giữ các key đồng bộ từ license.
     */
    _applyRestore(srcPath) {
        const db = this._db();
        const fkBefore = db.pragma('foreign_keys', { simple: true });
        db.pragma('foreign_keys = OFF');
        db.prepare('ATTACH DATABASE ? AS restore_src').run(srcPath);
        try {
            const srcTables = db
                .prepare("SELECT name, sql FROM restore_src.sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
                .all();
            const mainTables = new Set(
                db.prepare("SELECT name FROM main.sqlite_master WHERE type='table'").all().map((r) => r.name)
            );
            const cols = (schema, table) => db.prepare(`PRAGMA ${schema}.table_info(${qi(table)})`).all().map((c) => c.name);

            const keepConfig = mainTables.has('config_values')
                ? db
                      .prepare(
                          `SELECT key, child_key, value FROM main.config_values WHERE key = 'system' AND child_key IN (${LICENSE_CONFIG_KEYS.map(() => '?').join(',')})`
                      )
                      .all(...LICENSE_CONFIG_KEYS)
                : [];

            const restored = [];
            const tx = db.transaction(() => {
                for (const t of srcTables) {
                    if (PRESERVED_TABLES.has(t.name)) continue;
                    if (!mainTables.has(t.name)) {
                        if (!t.sql) continue;
                        db.exec(t.sql.replace(/^CREATE TABLE\s+(IF NOT EXISTS\s+)?/i, 'CREATE TABLE IF NOT EXISTS '));
                    }
                    const mainCols = cols('main', t.name);
                    const srcCols = new Set(cols('restore_src', t.name));
                    const common = mainCols.filter((c) => srcCols.has(c));
                    db.exec(`DELETE FROM main.${qi(t.name)}`);
                    if (common.length) {
                        const list = common.map(qi).join(', ');
                        db.exec(`INSERT INTO main.${qi(t.name)} (${list}) SELECT ${list} FROM restore_src.${qi(t.name)}`);
                    }
                    restored.push(t.name);
                }
                if (keepConfig.length && restored.includes('config_values')) {
                    const del = db.prepare(`DELETE FROM main.config_values WHERE key = 'system' AND child_key = ?`);
                    const ins = db.prepare(`INSERT INTO main.config_values (key, child_key, value) VALUES (?, ?, ?)`);
                    for (const row of keepConfig) {
                        del.run(row.child_key);
                        ins.run(row.key, row.child_key, row.value);
                    }
                }
            });
            tx();
            return { tables: restored };
        } finally {
            try {
                db.exec('DETACH DATABASE restore_src');
            } catch (e) {
                console.error('[cloud-backup] DETACH lỗi:', e.message);
            }
            db.pragma(`foreign_keys = ${fkBefore ? 'ON' : 'OFF'}`);
        }
    }

    /** Tự sao lưu định kỳ theo backup.autoBackup.intervalHours (mặc định 24h) khi có internet */
    async maybeAutoBackup() {
        if (this.busy) return null;
        if (!store.get('deviceToken')) return null;
        if (store.get('backupEnabled') === false) return null;
        const auto = store.get('autoBackup') || {};
        if (auto.enabled === false) return null;
        const hours = Number(auto.intervalHours) > 0 ? Number(auto.intervalHours) : DEFAULT_AUTO_BACKUP_HOURS;
        const last = Date.parse(store.get('lastBackupAt') || store.get('remoteLastBackupAt') || '') || 0;
        if (Date.now() - last < hours * HOUR_MS) return null;
        // Tránh thử lại liên tục khi lỗi: tối thiểu 1 giờ giữa các lần thử
        const lastTry = Date.parse(store.get('lastAutoBackupAttemptAt') || '') || 0;
        if (Date.now() - lastTry < HOUR_MS) return null;
        store.set('lastAutoBackupAttemptAt', new Date().toISOString());
        try {
            const b = await this.createBackup({ kind: 'SCHEDULED', label: 'Tự động sao lưu' });
            store.del('lastAutoBackupError');
            return b;
        } catch (e) {
            store.set('lastAutoBackupError', e.message);
            throw e;
        }
    }
}

module.exports = new CloudBackupService();
module.exports.PRESERVED_TABLES = PRESERVED_TABLES;
