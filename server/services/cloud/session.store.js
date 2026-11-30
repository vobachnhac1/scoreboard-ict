/**
 * Lưu trạng thái phiên đám mây của máy này (bền vững trong SQLite):
 *  - bảng client_session: key/value JSON (deviceToken, heartbeatIntervalSec, offlineGraceDays,
 *    customer, maxPhones, lastOnlineAt, maxSeenTime, quota, autoBackup, lastBackupAt...)
 *  - bảng client_message: hàng đợi thông báo MESSAGE từ quản trị để UI hiển thị.
 * Cả hai bảng được giữ nguyên khi khôi phục bản sao lưu.
 */
const { BetterSQLiteWrapper } = require('../common/db_better_sqlite3');
const { DB_SCHEME } = require('../common/constant_sql');

class CloudSessionStore {
    constructor() {
        this.db = new BetterSQLiteWrapper(DB_SCHEME);
        this.db.run(`
            CREATE TABLE IF NOT EXISTS client_session (
                key TEXT PRIMARY KEY,
                value TEXT,
                updated_at TEXT DEFAULT (datetime('now'))
            )
        `);
        this.db.run(`
            CREATE TABLE IF NOT EXISTS client_message (
                id TEXT PRIMARY KEY,
                type TEXT DEFAULT 'MESSAGE',
                title TEXT,
                body TEXT,
                payload TEXT,
                created_at TEXT,
                received_at TEXT DEFAULT (datetime('now')),
                read_at TEXT
            )
        `);
    }

    /** better-sqlite3 gốc (dùng cho backup()/ATTACH khi khôi phục) */
    raw() {
        return this.db.getRawDB();
    }

    get(key, def = null) {
        const row = this.db.get('SELECT value FROM client_session WHERE key = ?', [key]);
        if (!row || row.value == null) return def;
        try {
            return JSON.parse(row.value);
        } catch (e) {
            return row.value;
        }
    }

    set(key, value) {
        if (value === undefined) return;
        if (value === null) return this.del(key);
        this.db.run(
            `INSERT INTO client_session (key, value, updated_at) VALUES (?, ?, datetime('now'))
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
            [key, JSON.stringify(value)]
        );
    }

    /** Ghi nhiều key một lần (bỏ qua undefined, null = xoá) */
    setMany(obj = {}) {
        const tx = this.db.transaction((entries) => {
            for (const [k, v] of entries) this.set(k, v);
        });
        tx(Object.entries(obj));
    }

    del(key) {
        this.db.run('DELETE FROM client_session WHERE key = ?', [key]);
    }

    all() {
        const out = {};
        for (const row of this.db.all('SELECT key, value FROM client_session')) {
            try {
                out[row.key] = JSON.parse(row.value);
            } catch (e) {
                out[row.key] = row.value;
            }
        }
        return out;
    }

    // ----- Thông báo -----
    addMessage({ id, type = 'MESSAGE', title, body, payload, createdAt }) {
        const info = this.db.run(
            `INSERT OR IGNORE INTO client_message (id, type, title, body, payload, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [String(id), type, title || null, body || null, payload ? JSON.stringify(payload) : null, createdAt || new Date().toISOString()]
        );
        return info.changes > 0;
    }

    listMessages({ unreadOnly = false, limit = 50 } = {}) {
        const rows = this.db.all(
            `SELECT * FROM client_message ${unreadOnly ? 'WHERE read_at IS NULL' : ''}
             ORDER BY received_at DESC, created_at DESC LIMIT ?`,
            [limit]
        );
        return rows.map((r) => ({
            id: r.id,
            type: r.type,
            title: r.title,
            body: r.body,
            payload: r.payload ? safeParse(r.payload) : null,
            createdAt: r.created_at,
            receivedAt: r.received_at,
            readAt: r.read_at,
        }));
    }

    markMessageRead(id) {
        const info = this.db.run(
            `UPDATE client_message SET read_at = datetime('now') WHERE id = ? AND read_at IS NULL`,
            [String(id)]
        );
        return info.changes > 0;
    }
}

function safeParse(s) {
    try {
        return JSON.parse(s);
    } catch (e) {
        return s;
    }
}

module.exports = new CloudSessionStore();
