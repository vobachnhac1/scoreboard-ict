const { BetterSQLiteWrapper } = require('./db_better_sqlite3');
const { DB_SCHEME } = require('./constant_sql');

/** Số thứ tự đọc từ Excel có thể là 1.0 / "1.0" → "1" (giữ nguyên giá trị không phải số) */
const normalizeTeamNo = (v) => (v === null || v === undefined ? v : String(v).trim().replace(/^(\d+)\.0+$/, '$1'));

/**
 * Ghi 1 đội/bài (competition_match_team) kèm VĐV – đồng bộ, trên kết nối better-sqlite3 `rawDb` bất kỳ
 * (chạy được trong transaction của nơi gọi). Trả về id đội.
 */
function insertTeamSync(rawDb, body) {
    const { competition_dk_id, match_no, row_index, match_name, team_name, match_type, config_system, athletes, referrers } = body;
    const info = rawDb
        .prepare(`
            INSERT INTO competition_match_team (competition_dk_id, match_no, row_index, match_name, team_name, match_type, config_system, referrers)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
            competition_dk_id,
            normalizeTeamNo(match_no),
            row_index,
            match_name,
            team_name,
            match_type,
            JSON.stringify(config_system || {}),
            JSON.stringify(referrers || [])
        );
    const teamId = Number(info.lastInsertRowid);
    if (athletes && athletes.length > 0) {
        insertTeamAthletesSync(rawDb, teamId, athletes);
    }
    return teamId;
}

/** Ghi danh sách VĐV của 1 đội (thứ tự = athlete_order 1..n) */
function insertTeamAthletesSync(rawDb, teamId, athletes) {
    const stmt = rawDb.prepare(`
        INSERT INTO competition_match_team_athlete (team_id, athlete_name, athlete_unit, athlete_order)
        VALUES (?, ?, ?, ?)
    `);
    athletes.forEach((athlete, index) => {
        stmt.run(teamId, athlete.name || '', athlete.unit || '', index + 1);
    });
}

/**
 * Service quản lý team matches (SOL/TUV/DAL/DOL/ORTHER)
 * - Lưu thông tin team
 * - Lưu thông tin VĐV trong team
 * - Lưu lịch sử kết quả thi đấu
 */
class DBCompetitionMatchTeamService {
    constructor() {
        this.db = new BetterSQLiteWrapper(DB_SCHEME);
        this.db.serialize(() => {
            // Bảng competition_match_team - Thông tin team
            this.db.run(`
                CREATE TABLE IF NOT EXISTS competition_match_team (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    competition_dk_id INTEGER NOT NULL,
                    match_no TEXT NOT NULL,
                    row_index INTEGER NOT NULL,
                    match_name TEXT,
                    team_name TEXT,
                    match_type TEXT NOT NULL,
                    match_status TEXT DEFAULT 'WAI',
                    scores TEXT,
                    config_system TEXT,
                    referrers TEXT,
                    created_at TEXT DEFAULT (datetime('now')),
                    updated_at TEXT DEFAULT (datetime('now')),
                    FOREIGN KEY (competition_dk_id) REFERENCES competition_dk(id) ON DELETE CASCADE
                )
            `);

            // Migration: Thêm cột scores nếu chưa có
            try {
                // Sử dụng getRawDB để gọi sync pragma/all chính xác
                const cols = this.db.getRawDB().pragma("table_info(competition_match_team)");
                if (cols && !cols.some((c) => c.name === "scores")) {
                    this.db.getRawDB().exec("ALTER TABLE competition_match_team ADD COLUMN scores TEXT");
                    console.log(" MIGRATION: Đã thêm cột 'scores' vào bảng 'competition_match_team'");
                }
                if (cols && !cols.some((c) => c.name === "referrers")) {
                    this.db.getRawDB().exec("ALTER TABLE competition_match_team ADD COLUMN referrers TEXT");
                    console.log(" MIGRATION: Đã thêm cột 'referrers' vào bảng 'competition_match_team'");
                }
            } catch (err) {
                console.error(" MIGRATION ERROR:", err.message);
            }

            // Bảng competition_match_team_athlete - Thông tin VĐV trong team
            this.db.run(`
                CREATE TABLE IF NOT EXISTS competition_match_team_athlete (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    team_id INTEGER NOT NULL,
                    athlete_name TEXT NOT NULL,
                    athlete_unit TEXT,
                    athlete_order INTEGER DEFAULT 1,
                    created_at TEXT DEFAULT (datetime('now')),
                    FOREIGN KEY (team_id) REFERENCES competition_match_team(id) ON DELETE CASCADE
                )
            `);

            // Bảng competition_match_team_history - Lịch sử kết quả thi đấu
            this.db.run(`
                CREATE TABLE IF NOT EXISTS competition_match_team_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    team_id INTEGER NOT NULL,
                    score INTEGER DEFAULT 0,
                    rank INTEGER,
                    time_result TEXT,
                    notes TEXT,
                    status TEXT DEFAULT 'WAI',
                    action_type TEXT,
                    action_by TEXT,
                    created_at TEXT DEFAULT (datetime('now')),
                    FOREIGN KEY (team_id) REFERENCES competition_match_team(id) ON DELETE CASCADE
                )
            `);
        });
    }

    // Tạo team với athletes
    createTeam(body) {
        return new Promise((resolve, reject) => {
            try {
                resolve(insertTeamSync(this.db.getRawDB(), body));
            } catch (err) {
                console.error('Error creating team:', err);
                reject(err);
            }
        });
    }

    // Bulk create teams
    bulkCreateTeams(teams) {
        return new Promise((resolve, reject) => {
            if (!teams || teams.length === 0) {
                return resolve({ count: 0 });
            }

            let successCount = 0;
            const errors = [];

            // Xử lý tuần tự từng team để tránh database locked
            const processTeam = async (index) => {
                if (index >= teams.length) {
                    if (errors.length > 0) {
                        console.error('Errors creating teams:', errors);
                    }
                    return resolve({ count: successCount, errors });
                }

                try {
                    await this.createTeam(teams[index]);
                    successCount++;
                } catch (err) {
                    console.error(`Error creating team ${index}:`, err);
                    errors.push({ index, error: err.message });
                }

                // Đợi một chút trước khi xử lý team tiếp theo
                setTimeout(() => processTeam(index + 1), 10);
            };

            processTeam(0);
        });
    }

    // Lấy team theo id (kèm athletes)
    getTeamById(id) {
        return new Promise((resolve, reject) => {
            const query = `SELECT * FROM competition_match_team WHERE id = ?`;
            this.db.get(query, [id], (err, team) => {
                if (err) return reject(err);
                if (!team) return resolve(null);

                // Parse config_system
                if (team.config_system) {
                    team.config_system = JSON.parse(team.config_system);
                }
                team.scores = team.scores ? JSON.parse(team.scores) : {};
                team.referrers = team.referrers ? JSON.parse(team.referrers) : [];

                // Convert match_no to number
                if (team.match_no !== null && team.match_no !== undefined) {
                    team.match_no = Number(team.match_no);
                }

                // Lấy athletes
                const athleteQuery = `SELECT * FROM competition_match_team_athlete WHERE team_id = ? ORDER BY athlete_order`;
                this.db.all(athleteQuery, [id], (err, athletes) => {
                    if (err) return reject(err);
                    team.athletes = athletes || [];
                    resolve(team);
                });
            });
        });
    }

    // Lấy tất cả teams theo competition_dk_id (kèm athletes)
    getTeamsByCompetitionDKId(competition_dk_id) {
        return new Promise((resolve, reject) => {
            const query = `SELECT * FROM competition_match_team WHERE competition_dk_id = ? ORDER BY row_index`;
            this.db.all(query, [competition_dk_id], (err, teams) => {
                if (err) return reject(err);

                if (!teams || teams.length === 0) {
                    return resolve([]);
                }

                // Parse config_system và lấy athletes cho từng team
                let processed = 0;
                teams.forEach((team, index) => {
                    if (team.config_system) {
                        team.config_system = JSON.parse(team.config_system);
                    }
                    team.scores = team.scores ? JSON.parse(team.scores) : {};
                    team.referrers = team.referrers ? JSON.parse(team.referrers) : [];

                    // Convert match_no to number
                    if (team.match_no !== null && team.match_no !== undefined) {
                        team.match_no = Number(team.match_no);
                    }

                    const athleteQuery = `SELECT * FROM competition_match_team_athlete WHERE team_id = ? ORDER BY athlete_order`;
                    this.db.all(athleteQuery, [team.id], (err, athletes) => {
                        if (err) return reject(err);
                        teams[index].athletes = athletes || [];

                        processed++;
                        if (processed === teams.length) {
                            resolve(teams);
                        }
                    });
                });
            });
        });
    }

    // Cập nhật status
    updateTeamStatus(id, status) {
        return new Promise((resolve, reject) => {
            const query = `
                UPDATE competition_match_team
                SET match_status = ?, updated_at = datetime('now')
                WHERE id = ?
            `;
            this.db.run(query, [status, id], function (err) {
                if (err) return reject(err);
                resolve({ changes: this.changes });
            });
        });
    }

    // Cập nhật config_system
    updateConfigSystem(id, config_system) {
        return new Promise((resolve, reject) => {
            const query = `
                UPDATE competition_match_team
                SET config_system = ?, updated_at = datetime('now')
                WHERE id = ?
            `;
            this.db.run(query, [JSON.stringify(config_system), id], function (err) {
                if (err) return reject(err);
                resolve({ changes: this.changes });
            });
        });
    }

    // Xóa team
    deleteTeam(id) {
        return new Promise((resolve, reject) => {
            const query = `DELETE FROM competition_match_team WHERE id = ?`;
            this.db.run(query, [id], function (err) {
                if (err) return reject(err);
                resolve({ changes: this.changes });
            });
        });
    }

    /**
     * Xoá 1 đội/VĐV KÈM các dòng của nó trong sheet (competition_dk.data) và dồn row_index của các đội phía sau
     * – trong 1 transaction. Số dòng của đội = từ row_index của nó tới row_index của đội kế tiếp (hoặc hết sheet),
     * đúng với mọi định dạng (DOL 1 dòng, SOL/TUV 2, DAL/VON theo số người).
     * Trả { changes, removedRows } (changes = 0 nếu không có đội).
     */
    deleteTeamWithSheetRows(id) {
        const raw = this.db.getRawDB();
        const run = raw.transaction(() => {
            const team = raw.prepare('SELECT id, competition_dk_id, row_index FROM competition_match_team WHERE id = ?').get(id);
            if (!team) return { changes: 0, removedRows: 0 };
            let removedRows = 0;
            const start = Number(team.row_index);
            const dk = raw.prepare('SELECT id, data FROM competition_dk WHERE id = ?').get(team.competition_dk_id);
            if (dk && Number.isInteger(start) && start >= 0) {
                let rows = [];
                try { rows = typeof dk.data === 'string' ? JSON.parse(dk.data) : dk.data; } catch { rows = []; }
                if (Array.isArray(rows) && rows.length > 1 + start) {
                    const next = raw.prepare('SELECT MIN(row_index) AS n FROM competition_match_team WHERE competition_dk_id = ? AND row_index > ? AND id <> ?')
                        .get(team.competition_dk_id, start, team.id)?.n;
                    const end = next != null ? Number(next) : rows.length - 1;
                    removedRows = Math.max(1, end - start);
                    rows.splice(1 + start, removedRows);
                    raw.prepare('UPDATE competition_dk SET data = ? WHERE id = ?').run(JSON.stringify(rows), dk.id);
                    raw.prepare('UPDATE competition_match_team SET row_index = row_index - ? WHERE competition_dk_id = ? AND row_index > ? AND id <> ?')
                        .run(removedRows, team.competition_dk_id, start, team.id);
                }
            }
            raw.prepare('DELETE FROM competition_match_team_athlete WHERE team_id = ?').run(team.id);
            const info = raw.prepare('DELETE FROM competition_match_team WHERE id = ?').run(team.id);
            return { changes: info.changes, removedRows };
        });
        return run();
    }

    /**
     * Thay các dòng của 1 đội trong sheet (competition_dk.data) bằng `rows` và thay danh sách VĐV của đội – trong 1 transaction.
     * Số dòng cũ = từ row_index của đội tới đội kế tiếp (như deleteTeamWithSheetRows); số dòng đổi → dồn row_index các đội sau.
     * `teamName` (tuỳ chọn) ghi vào team_name. Trả { changes, delta } (changes = 0 nếu không có đội).
     */
    replaceTeamSheetRows(id, rows, athletes, teamName) {
        const raw = this.db.getRawDB();
        const run = raw.transaction(() => {
            const team = raw.prepare('SELECT id, competition_dk_id, row_index FROM competition_match_team WHERE id = ?').get(id);
            if (!team) return { changes: 0, delta: 0 };
            const start = Number(team.row_index);
            let delta = 0;
            const dk = raw.prepare('SELECT id, data FROM competition_dk WHERE id = ?').get(team.competition_dk_id);
            if (dk && Number.isInteger(start) && start >= 0) {
                let sheet = [];
                try { sheet = typeof dk.data === 'string' ? JSON.parse(dk.data) : dk.data; } catch { sheet = []; }
                if (Array.isArray(sheet) && sheet.length > start) {
                    const next = raw.prepare('SELECT MIN(row_index) AS n FROM competition_match_team WHERE competition_dk_id = ? AND row_index > ? AND id <> ?')
                        .get(team.competition_dk_id, start, team.id)?.n;
                    const end = next != null ? Number(next) : Math.max(start + 1, sheet.length - 1);
                    const oldCount = Math.max(1, end - start);
                    sheet.splice(1 + start, oldCount, ...rows);
                    delta = rows.length - oldCount;
                    raw.prepare('UPDATE competition_dk SET data = ? WHERE id = ?').run(JSON.stringify(sheet), dk.id);
                    if (delta !== 0) {
                        raw.prepare('UPDATE competition_match_team SET row_index = row_index + ? WHERE competition_dk_id = ? AND row_index > ? AND id <> ?')
                            .run(delta, team.competition_dk_id, start, team.id);
                    }
                }
            }
            if (Array.isArray(athletes)) {
                raw.prepare('DELETE FROM competition_match_team_athlete WHERE team_id = ?').run(team.id);
                insertTeamAthletesSync(raw, team.id, athletes);
            }
            const info = typeof teamName === 'string'
                ? raw.prepare("UPDATE competition_match_team SET team_name = ?, updated_at = datetime('now') WHERE id = ?").run(teamName, team.id)
                : { changes: 1 };
            return { changes: info.changes, delta };
        });
        return run();
    }

    // Xóa tất cả teams theo competition_dk_id
    deleteTeamsByCompetitionDKId(competition_dk_id) {
        return new Promise((resolve, reject) => {
            const query = `DELETE FROM competition_match_team WHERE competition_dk_id = ?`;
            this.db.run(query, [competition_dk_id], function (err) {
                if (err) return reject(err);
                resolve({ changes: this.changes });
            });
        });
    }

    // Thêm history record
    addHistory(body) {
        return new Promise((resolve, reject) => {
            const { team_id, score, rank, time_result, notes, status, action_type, action_by } = body;

            const query = `
                INSERT INTO competition_match_team_history (
                    team_id, score, rank, time_result, notes, status, action_type, action_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `;

            this.db.run(query, [
                team_id, score || 0, rank, time_result, notes, status || 'WAI', action_type, action_by
            ], function (err) {
                if (err) return reject(err);
                resolve(this.lastID);
            });
        });
    }

    // Lấy history theo team_id
    getHistoryByTeamId(team_id) {
        return new Promise((resolve, reject) => {
            const query = `SELECT * FROM competition_match_team_history WHERE team_id = ? ORDER BY created_at DESC`;
            this.db.all(query, [team_id], (err, rows) => {
                if (err) return reject(err);
                resolve(rows);
            });
        });
    }
    // Cập nhật điểm tay không đổi các giá trị khác
    updateScores(id, scores) {
        return new Promise((resolve, reject) => {
            const query = `
                UPDATE competition_match_team
                SET scores = ?, updated_at = datetime('now')
                WHERE id = ?
            `;
            this.db.run(query, [JSON.stringify(scores), id], function (err) {
                if (err) return reject(err);
                resolve({ changes: this.changes });
            });
        });
    }

    // thực hiện lưu kết quả thi đấu  
    saveResultTeam(match_id, scores, config_system, referrers) {
        // scores là một object
        return new Promise((resolve, reject) => {
            const query = `UPDATE competition_match_team SET scores = ?, match_status = 'FIN', config_system = ?, referrers = ?, updated_at = datetime('now') WHERE id = ?`;
            this.db.run(query, [
                JSON.stringify(scores),
                JSON.stringify(config_system),
                JSON.stringify(referrers || []),
                match_id
            ], function (err) {
                if (err) return reject(err);
                resolve(this.changes);
            });
        });
    }
}

const instance = new DBCompetitionMatchTeamService();
instance.insertTeamSync = insertTeamSync;
instance.insertTeamAthletesSync = insertTeamAthletesSync;
module.exports = instance;
