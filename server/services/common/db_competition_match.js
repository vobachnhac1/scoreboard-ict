const { BetterSQLiteWrapper } = require('./db_better_sqlite3');
const { DB_SCHEME } = require('./constant_sql');

/**
 * Service quản lý trận đấu từ competition_dk
 * - Lưu thông tin cặp đấu
 * - Lưu lịch sử kết quả thi đấu
 * - Lưu config system cho mỗi cặp thi đấu
 */
// Số trận lưu ở cột TEXT: better-sqlite3 ghi số JS dạng số thực ("1.0") → luôn ghi chuỗi số nguyên
const normalizeMatchNo = (v) => String(parseInt(v, 10) || 0);

const MATCH_INSERT_COLS = `competition_dk_id, match_no, row_index, red_name, blue_name, match_name, team_name, match_type, config_system, referrers`;
const matchInsertValues = (match) => [
    match.competition_dk_id,
    normalizeMatchNo(match.match_no),
    match.row_index,
    match.red_name || null,
    match.blue_name || null,
    match.match_name || null,
    match.team_name || null,
    match.match_type || 'DK',
    JSON.stringify(match.config_system || {}),
    JSON.stringify(match.referrers || [])
];

/**
 * Ghi nhiều trận (competition_match) – đồng bộ, trên kết nối better-sqlite3 `rawDb` bất kỳ
 * (chạy được trong transaction của nơi gọi). Chia lô để không vượt giới hạn tham số của SQLite.
 */
function bulkInsertMatchesSync(rawDb, matches) {
    const CHUNK = 500;
    let count = 0;
    let lastID = 0;
    // Tất cả hoặc không (lồng được trong transaction của nơi gọi – better-sqlite3 dùng savepoint)
    rawDb.transaction(() => {
        for (let i = 0; i < matches.length; i += CHUNK) {
            const part = matches.slice(i, i + CHUNK);
            const placeholders = part.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
            const values = [];
            part.forEach((match) => values.push(...matchInsertValues(match)));
            const info = rawDb.prepare(`INSERT INTO competition_match (${MATCH_INSERT_COLS}) VALUES ${placeholders}`).run(...values);
            count += info.changes;
            lastID = Number(info.lastInsertRowid);
        }
    })();
    return { count, lastID };
}

class DBCompetitionMatchService {
    constructor() {
        this.db = new BetterSQLiteWrapper(DB_SCHEME);
        this.db.serialize(() => {
            // Bảng competition_match - Thông tin cặp đấu
            this.db.run(`
                CREATE TABLE IF NOT EXISTS competition_match (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    competition_dk_id INTEGER NOT NULL,
                    match_no TEXT NOT NULL,
                    row_index INTEGER NOT NULL,
                    red_name TEXT,
                    red_team TEXT,
                    blue_name TEXT,
                    blue_team TEXT,
                    team_name TEXT,
                    match_name TEXT,
                    match_type TEXT DEFAULT 'DK',
                    winner TEXT,
                    match_status TEXT DEFAULT 'WAI',
                    config_system TEXT,
                    referrers TEXT,
                    created_at TEXT DEFAULT (datetime('now')),
                    updated_at TEXT DEFAULT (datetime('now')),
                    FOREIGN KEY (competition_dk_id) REFERENCES competition_dk(id) ON DELETE CASCADE
                )
            `);

            // Migration: match_no từng bị lưu dạng số thực ("1.0") → chuẩn hoá về "1"
            try {
                this.db.run(`UPDATE competition_match SET match_no = CAST(CAST(match_no AS REAL) AS INTEGER) WHERE match_no GLOB '*[0-9].0'`);
            } catch (e) { }

            // Migration: Add referrers column if missing
            const columns = this.db.all("PRAGMA table_info(competition_match)");
            const colNames = columns.map(c => c.name);
            if (!colNames.includes('referrers')) {
                try { this.db.run("ALTER TABLE competition_match ADD COLUMN referrers TEXT"); } catch (e) { }
            }

            // Migration: Thêm cột match_name nếu chưa có (better-sqlite3 style)
            // try {
            //     this.db.run(`ALTER TABLE competition_match ADD COLUMN match_name TEXT`);
            // } catch (err) {
            //     if (!err.message.includes('duplicate column name')) {
            //         console.error('Error adding match_name column:', err);
            //     }
            // }

            // Migration: Thêm cột team_name nếu chưa có (better-sqlite3 style)
            // try {
            //     this.db.run(`ALTER TABLE competition_match ADD COLUMN team_name TEXT`);
            // } catch (err) {
            //     if (!err.message.includes('duplicate column name')) {
            //         console.error('Error adding team_name column:', err);
            //     }
            // }

            // Bảng competition_match_history - Lịch sử kết quả thi đấu
            this.db.run(`
                CREATE TABLE IF NOT EXISTS competition_match_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    match_id INTEGER NOT NULL,
                    red_score INTEGER DEFAULT 0,
                    blue_score INTEGER DEFAULT 0,
                    red_remind INTEGER DEFAULT 0,
                    blue_remind INTEGER DEFAULT 0,
                    red_warn INTEGER DEFAULT 0,
                    blue_warn INTEGER DEFAULT 0,
                    red_mins INTEGER DEFAULT 0,
                    blue_mins INTEGER DEFAULT 0,
                    red_incr INTEGER DEFAULT 0,
                    blue_incr INTEGER DEFAULT 0,
                    round INTEGER DEFAULT 1,
                    round_type TEXT DEFAULT 'NORMAL',
                    confirm_attack INTEGER DEFAULT 0,
                    status TEXT DEFAULT 'WAI',
                    action_type TEXT,
                    action_by TEXT,
                    notes TEXT,
                    logs TEXT,
                    round_history TEXT,
                    created_at TEXT DEFAULT (datetime('now')),
                    FOREIGN KEY (match_id) REFERENCES competition_match(id) ON DELETE CASCADE
                )
            `);
        });
    }

    // Tạo match từ competition_dk row
    createMatch(body) {
        return new Promise((resolve, reject) => {
            const {
                competition_dk_id,
                match_no,
                row_index,
                red_name,
                blue_name,
                match_name,
                team_name,
                match_type,
                config_system,
                referrers
            } = body;

            const query = `
                INSERT INTO competition_match (
                    competition_dk_id,
                    match_no,
                    row_index,
                    red_name,
                    blue_name,
                    match_name,
                    team_name,
                    match_type,
                    config_system,
                    referrers
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `;

            this.db.run(query, [
                competition_dk_id,
                normalizeMatchNo(match_no),
                row_index,
                red_name || null,
                blue_name || null,
                match_name || null,
                team_name || null,
                match_type || 'DK',
                JSON.stringify(config_system || {}),
                JSON.stringify(referrers || [])
            ], function (err) {
                if (err) return reject(err);
                resolve(this.lastID);
            });
        });
    }

    // Bulk create matches
    bulkCreateMatches(matches) {
        return new Promise((resolve, reject) => {
            try {
                resolve(bulkInsertMatchesSync(this.db.getRawDB(), matches));
            } catch (err) {
                reject(err);
            }
        });
    }

    // Cập nhật gộp re-index match_no và win.X
    bulkUpdateReindex(matches) {
        return new Promise(async (resolve, reject) => {
            try {
                let count = 0;
                for (const match of matches) {
                    const query = `
                        UPDATE competition_match 
                        SET match_no = ?, red_name = ?, blue_name = ?, updated_at = datetime('now')
                        WHERE id = ?
                    `;
                    await new Promise((res, rej) => {
                        this.db.run(query, [normalizeMatchNo(match.match_no), match.red_name, match.blue_name, match.id], function (err) {
                            if (err) return rej(err);
                            count++;
                            res();
                        });
                    });
                }
                resolve({ count });
            } catch (err) {
                reject(err);
            }
        });
    }

    // Lấy match theo competition_dk_id
    getMatchesByCompetitionDKId(competition_dk_id) {
        return new Promise((resolve, reject) => {
            // Figma A4: danh sách trận ghi "Đỏ thắng 7–5" → kèm điểm cuối (bản ghi lịch sử mới nhất, như results/index.js)
            const query = `SELECT m.*, h.red_score AS final_red_score, h.blue_score AS final_blue_score
                FROM competition_match m
                LEFT JOIN competition_match_history h ON h.id = (SELECT MAX(id) FROM competition_match_history WHERE match_id = m.id)
                WHERE m.competition_dk_id = ? ORDER BY CAST(m.match_no AS INTEGER), m.row_index`;
            this.db.all(query, [competition_dk_id], (err, rows) => {
                if (err) return reject(err);
                const parsedRows = rows.map(row => ({
                    ...row,
                    config_system: row.config_system ? JSON.parse(row.config_system) : {},
                    referrers: row.referrers ? JSON.parse(row.referrers) : []
                }));
                resolve(parsedRows);
            });
        });
    }

    // Lấy match theo id
    getMatchById(id) {
        return new Promise((resolve, reject) => {
            const query = `SELECT * FROM competition_match WHERE id = ?`;
            this.db.get(query, [id], (err, row) => {
                if (err) return reject(err);
                if (row) {
                    if (row.config_system) row.config_system = JSON.parse(row.config_system);
                    if (row.referrers) row.referrers = JSON.parse(row.referrers);
                }
                resolve(row);
            });
        });
    }

    // Cập nhật referrers
    updateReferrers(id, referrers) {
        return new Promise((resolve, reject) => {
            const query = `
                UPDATE competition_match
                SET referrers = ?, updated_at = datetime('now')
                WHERE id = ?
            `;
            this.db.run(query, [JSON.stringify(referrers), id], function (err) {
                if (err) return reject(err);
                resolve(this.changes);
            });
        });
    }

    // Cập nhật match status
    updateMatchStatus(id, status, winner) {
        return new Promise((resolve, reject) => {
            let query = `
                UPDATE competition_match 
                SET match_status = ?, updated_at = datetime('now')
                WHERE id = ?
            `;

            if (winner == 'none') {
                query = `
                    UPDATE competition_match 
                    SET match_status = ?, updated_at = datetime('now'), winner = null
                    WHERE id = ?
                `;

            }

            this.db.run(query, [status, id], function (err) {
                if (err) return reject(err);
                resolve(this.changes);
            });
        });
    }

    // Cập nhật winner
    updateWinner(id, winner) {
        return new Promise((resolve, reject) => {
            const query = `
                UPDATE competition_match 
                SET winner = ?, match_status = 'FIN', updated_at = datetime('now')
                WHERE id = ?
            `;
            this.db.run(query, [winner, id], function (err) {
                if (err) return reject(err);
                resolve(this.changes);
            });
        });
    }

    // Cập nhật config system
    updateConfigSystem(id, config_system) {
        return new Promise((resolve, reject) => {
            const query = `
                UPDATE competition_match
                SET config_system = ?, updated_at = datetime('now')
                WHERE id = ?
            `;
            this.db.run(query, [JSON.stringify(config_system), id], function (err) {
                if (err) return reject(err);
                resolve(this.changes);
            });
        });
    }

    // Thêm history record
    addHistory(body) {
        return new Promise((resolve, reject) => {
            const {
                match_id, red_score, blue_score, red_remind, blue_remind,
                red_warn, blue_warn, red_mins, blue_mins, red_incr, blue_incr,
                round, round_type, confirm_attack, status, action_type, action_by,
                notes, logs, roundHistory
            } = body;

            const query = `
                INSERT INTO competition_match_history (
                    match_id, red_score, blue_score, red_remind, blue_remind,
                    red_warn, blue_warn, red_mins, blue_mins, red_incr, blue_incr,
                    round, round_type, confirm_attack, status, action_type, action_by,
                    notes, logs, round_history
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `;

            // Chuyển logs và roundHistory (array) thành JSON string
            const logsJson = logs ? JSON.stringify(logs) : null;
            const roundHistoryJson = roundHistory ? JSON.stringify(roundHistory) : null;

            this.db.run(query, [
                match_id,
                red_score || 0, blue_score || 0,
                red_remind || 0, blue_remind || 0,
                red_warn || 0, blue_warn || 0,
                red_mins || 0, blue_mins || 0,
                red_incr || 0, blue_incr || 0,
                round || 1,
                round_type || 'NORMAL',
                confirm_attack || 0,
                status || 'WAI',
                action_type || null,
                action_by || null,
                notes || null,
                logsJson,
                roundHistoryJson
            ], function (err) {
                if (err) return reject(err);
                resolve(this.lastID);
            });
        });
    }

    // Lấy history theo match_id
    getHistoryByMatchId(match_id) {
        return new Promise((resolve, reject) => {
            const query = `SELECT * FROM competition_match_history WHERE match_id = ? ORDER BY created_at DESC`;
            this.db.all(query, [match_id], (err, rows) => {
                if (err) return reject(err);

                // Parse logs và round_history từ JSON string thành array
                const parsedRows = rows.map(row => ({
                    ...row,
                    logs: row.logs ? JSON.parse(row.logs) : null,
                    round_history: row.round_history ? JSON.parse(row.round_history) : null
                }));

                resolve(parsedRows);
            });
        });
    }

    // Lấy history mới nhất
    getLatestHistory(match_id) {
        return new Promise((resolve, reject) => {
            const query = `SELECT * FROM competition_match_history WHERE match_id = ? ORDER BY created_at DESC LIMIT 1`;
            this.db.get(query, [match_id], (err, row) => {
                if (err) return reject(err);

                // Parse logs và round_history từ JSON string thành array
                if (row) {
                    if (row.logs) {
                        row.logs = JSON.parse(row.logs);
                    }
                    if (row.round_history) {
                        row.round_history = JSON.parse(row.round_history);
                    }
                }

                resolve(row);
            });
        });
    }

    // Xóa match
    deleteMatch(id) {
        return new Promise((resolve, reject) => {
            const query = `DELETE FROM competition_match WHERE id = ?`;
            this.db.run(query, [id], function (err) {
                if (err) return reject(err);
                resolve(this.changes);
            });
        });
    }

    // Xóa tất cả match của competition_dk
    deleteMatchesByCompetitionDKId(competition_dk_id) {
        return new Promise((resolve, reject) => {
            const query = `DELETE FROM competition_match WHERE competition_dk_id = ?`;
            this.db.run(query, [competition_dk_id], function (err) {
                if (err) return reject(err);
                resolve(this.changes);
            });
        });
    }
}

const instance = new DBCompetitionMatchService();
instance.bulkInsertMatchesSync = bulkInsertMatchesSync;
instance.normalizeMatchNo = normalizeMatchNo;
module.exports = instance;

