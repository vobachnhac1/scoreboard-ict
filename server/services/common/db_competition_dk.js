const { BetterSQLiteWrapper } = require('./db_better_sqlite3');
const { DB_SCHEME } = require('./constant_sql');

/**
 * Ghi 1 nội dung (competition_dk) – đồng bộ, trên kết nối better-sqlite3 `rawDb` bất kỳ
 * (để chạy được trong transaction của nơi gọi, vd nạp gói Giải trực tuyến).
 */
function insertCompetitionDKSync(rawDb, body) {
    const { sheet_name, file_name, data, referrers } = body;
    const info = rawDb
        .prepare(`INSERT INTO competition_dk (sheet_name, file_name, data, referrers) VALUES (?, ?, ?, ?)`)
        .run(sheet_name, file_name, JSON.stringify(data), JSON.stringify(referrers || []));
    return { id: Number(info.lastInsertRowid), sheet_name, file_name, data, referrers: referrers || [] };
}

class DBCompetitionDKService {
    constructor() {
        this.db = new BetterSQLiteWrapper(DB_SCHEME);
        this.db.serialize(() => {
            this.db.run(`
                CREATE TABLE IF NOT EXISTS competition_dk (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    sheet_name TEXT NOT NULL,
                    file_name TEXT,
                    data TEXT NOT NULL,
                    referrers TEXT,
                    created_at TEXT DEFAULT (datetime('now')),
                    updated_at TEXT DEFAULT (datetime('now'))
                )
            `);

            // Migration: Add referrers column if missing
            const columns = this.db.all("PRAGMA table_info(competition_dk)");
            const colNames = columns.map(c => c.name);
            if (!colNames.includes('referrers')) {
                try { this.db.run("ALTER TABLE competition_dk ADD COLUMN referrers TEXT"); } catch (e) { }
            }
        });
    }

    // Lấy tất cả dữ liệu
    getAllCompetitionDK() {
        return new Promise((resolve, reject) => {
            // match_count / match_done: số trận (Đối kháng) + lượt (Quyền, Võ nhạc) và số đã thi xong –
            // màn Nhập Excel dùng để báo "Thay … (xoá N trận)" và chặn thay nội dung đã có kết quả (Figma S5a)
            this.db.all(`SELECT d.*,
                    (SELECT COUNT(*) FROM competition_match m WHERE m.competition_dk_id = d.id)
                  + (SELECT COUNT(*) FROM competition_match_team t WHERE t.competition_dk_id = d.id) AS match_count,
                    (SELECT COUNT(*) FROM competition_match m WHERE m.competition_dk_id = d.id AND (m.winner IN ('red', 'blue') OR m.match_status = 'FIN'))
                  + (SELECT COUNT(*) FROM competition_match_team t WHERE t.competition_dk_id = d.id AND t.match_status = 'FIN') AS match_done
                 FROM competition_dk d ORDER BY d.created_at DESC`, [], (err, rows) => {
                if (err) {
                    reject(err);
                } else {
                    // Parse JSON data
                    const parsedRows = rows.map(row => {
                        try {
                            return {
                                ...row,
                                data: row.data ? JSON.parse(row.data) : {},
                                referrers: row.referrers ? JSON.parse(row.referrers) : []
                            };
                        } catch (e) {
                            console.error(`Lỗi parse dữ liệu JSON ở ID ${row.id}:`, e.message);
                            return { ...row, data: {}, referrers: [] };
                        }
                    });
                    resolve(parsedRows);
                }
            });
        });
    }

    // Lấy theo ID
    getCompetitionDKById(id) {
        return new Promise((resolve, reject) => {
            this.db.get("SELECT * FROM competition_dk WHERE id = ?", [id], (err, row) => {
                if (err) {
                    reject(err);
                } else {
                    if (row) {
                        try {
                            row.data = row.data ? JSON.parse(row.data) : {};
                            row.referrers = row.referrers ? JSON.parse(row.referrers) : [];
                        } catch (e) {
                            console.error(`Lỗi parse dữ liệu JSON ở ID ${row.id}:`, e.message);
                            row.data = {};
                            row.referrers = [];
                        }
                    }
                    resolve(row);
                }
            });
        });
    }

    // Thêm mới
    insertCompetitionDK(body) {
        return new Promise((resolve, reject) => {
            try {
                resolve(insertCompetitionDKSync(this.db.getRawDB(), body));
            } catch (err) {
                reject(err);
            }
        });
    }

    // Cập nhật
    updateCompetitionDK(id, body) {
        const { sheet_name, file_name, data, referrers } = body;
        return new Promise((resolve, reject) => {
            const query = `
                UPDATE competition_dk 
                SET sheet_name = ?, file_name = ?, data = ?, referrers = ?, updated_at = datetime('now')
                WHERE id = ?
            `;
            this.db.run(query, [sheet_name, file_name, JSON.stringify(data), JSON.stringify(referrers || []), id], function (err) {
                if (err) {
                    reject(err);
                } else {
                    resolve({ id, changes: this.changes });
                }
            });
        });
    }

    // Xóa
    deleteCompetitionDK(id) {
        return new Promise((resolve, reject) => {
            this.db.run("DELETE FROM competition_dk WHERE id = ?", [id], function (err) {
                if (err) {
                    reject(err);
                } else {
                    resolve({ id, changes: this.changes });
                }
            });
        });
    }

    // Xóa theo sheet_name
    deleteBySheetName(sheet_name) {
        return new Promise((resolve, reject) => {
            this.db.run("DELETE FROM competition_dk WHERE sheet_name = ?", [sheet_name], function (err) {
                if (err) {
                    reject(err);
                } else {
                    resolve({ sheet_name, changes: this.changes });
                }
            });
        });
    }

    // Kiểm tra sheet_name đã tồn tại chưa
    checkSheetNameExists(sheet_name) {
        return new Promise((resolve, reject) => {
            this.db.get("SELECT id FROM competition_dk WHERE sheet_name = ?", [sheet_name], (err, row) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(!!row);
                }
            });
        });
    }

    // Lấy competition_dk theo sheet_name
    getBySheetName(sheet_name) {
        return new Promise((resolve, reject) => {
            this.db.get("SELECT * FROM competition_dk WHERE sheet_name = ?", [sheet_name], (err, row) => {
                if (err) {
                    reject(err);
                } else {
                    if (row) {
                        try {
                            row.data = row.data ? JSON.parse(row.data) : {};
                            row.referrers = row.referrers ? JSON.parse(row.referrers) : [];
                        } catch (e) {
                            console.error(`Lỗi parse dữ liệu JSON ở sheet_name ${sheet_name}:`, e.message);
                            row.data = {};
                            row.referrers = [];
                        }
                    }
                    resolve(row);
                }
            });
        });
    }
}

const instance = new DBCompetitionDKService();
instance.insertCompetitionDKSync = insertCompetitionDKSync;
module.exports = instance;

