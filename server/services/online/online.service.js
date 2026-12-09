/**
 * Nạp gói "Giải trực tuyến" về máy chấm (hợp đồng docs/dang-ky-giai-truc-tuyen.md mục 5–6).
 *
 * - Tạo nội dung/trận/đội GIỐNG HỆT nhập Excel (DK, DOL/SOL/TUV/DAL/VON) hoặc màn "Tạo sơ đồ tự động"
 *   (DK chưa bốc thăm → máy tự bốc thăm bằng server/shared/bracket.js, vị trí BYE mặc định của màn đó),
 *   dùng chung logic với renderer (server/shared/*) và các hàm ghi của service sẵn có.
 * - Ghi online_link (nội dung ↔ competition_dk) + online_link_rows (trận/bài ↔ entry trên cổng).
 * - Nạp lại (package_version mới): nội dung chưa có trận/bài nào khác WAI → thay toàn bộ;
 *   đã có → chỉ cập nhật dòng WAI, giữ IN/FIN, báo danh sách bị bỏ qua. Cùng version → không làm gì.
 * - Mọi thay đổi của 1 lần nạp chạy trong MỘT transaction (lỗi giữa chừng → không để dữ liệu dở dang).
 */
const { BetterSQLiteWrapper } = require('../common/db_better_sqlite3');
const { DB_SCHEME } = require('../common/constant_sql');
// Nạp các service để chắc chắn bảng competition_* đã được tạo + dùng lại hàm ghi của chúng
const dkService = require('../common/db_competition_dk');
const matchService = require('../common/db_competition_match');
const teamService = require('../common/db_competition_match_team');
const bracket = require('../../shared/bracket');
const sheets = require('../../shared/import-sheets');
const { PackageError } = require('./package');

const normNo = matchService.normalizeMatchNo;
const isWai = (s) => !s || s === 'WAI';
const str = (v) => (v === null || v === undefined ? '' : String(v));
const rowKey = (row, width) => JSON.stringify(Array.from({ length: width }, (_, i) => str(row?.[i])));
const WIN_RE = /^win\.(\d+)$/i;

const SIDES = [
    { name: 3, unit: 4, flag: 5 },
    { name: 6, unit: 7, flag: 8 },
];

/**
 * Dòng DK mới (từ gói) gộp với dòng hiện có trên máy: nếu gói còn ghi "win.N" mà trận N trên máy đã FIN
 * (màn chi tiết đã thay win.N bằng tên người thắng) → giữ tên/đơn vị đang có trên máy.
 */
function mergeDkRow(newRow, curRow, finishedNos) {
    const merged = newRow.slice();
    if (!curRow) return merged;
    for (const s of SIDES) {
        const m = WIN_RE.exec(str(newRow[s.name]).trim());
        if (m && finishedNos.has(normNo(m[1])) && str(curRow[s.name]) !== str(newRow[s.name])) {
            merged[s.name] = curRow[s.name];
            merged[s.unit] = curRow[s.unit];
        }
    }
    return merged;
}

const teamKey = (t) =>
    JSON.stringify([
        str(t.match_name),
        str(t.team_name),
        str(t.match_type),
        (t.athletes || []).map((a) => [str(a.name ?? a.athlete_name), str(a.unit ?? a.athlete_unit)]),
    ]);

const dkLabel = (row) => `${str(row?.[3]) || '?'} – ${str(row?.[6]) || '?'}`;
const teamLabel = (t) => {
    const names = (t.athletes || []).map((a) => str(a.name ?? a.athlete_name)).filter(Boolean).join(', ');
    return [str(t.team_name), names].filter(Boolean).join(': ');
};

class OnlineEventService {
    constructor() {
        this.db = new BetterSQLiteWrapper(DB_SCHEME);
        this.raw = this.db.getRawDB();
        this.raw.exec(`
            CREATE TABLE IF NOT EXISTS online_link (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              online_event_id TEXT NOT NULL, online_division_id TEXT NOT NULL UNIQUE,
              kind TEXT, package_version INTEGER, court_no INTEGER,
              competition_dk_id INTEGER NOT NULL, imported_at TEXT);
            CREATE TABLE IF NOT EXISTS online_link_rows (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              competition_dk_id INTEGER NOT NULL, match_no INTEGER NOT NULL,
              red_entry_id TEXT, blue_entry_id TEXT, entry_id TEXT,
              UNIQUE (competition_dk_id, match_no));
        `);
    }

    /* -------------------------------------------------------------- */
    /* Gói → dữ liệu đích (giống hệt nhập Excel / Tạo sơ đồ tự động)   */
    /* -------------------------------------------------------------- */

    /**
     * Nội dung trong gói → { family: 'DK'|'TEAM', format, sheetName, data, items[] }
     * items: { no, rec (bản ghi trận/đội như nhập Excel, chưa có competition_dk_id), rowData?, link }
     */
    buildTarget(div) {
        const meta = Array.isArray(div.rows) ? div.rows.filter((r) => r && typeof r === 'object') : [];
        const sheetName = div.sheetName;
        let target;
        if (div.kind === 'DK' && div.drawn) {
            const data = div.data;
            const recs = sheets.dkMatchesFromRows(data, null);
            const links = new Map(meta.filter((r) => r.matchNo != null).map((r) => [normNo(r.matchNo), r]));
            target = {
                family: 'DK',
                format: 'DK',
                sheetName,
                data,
                items: recs.map((rec, i) => {
                    const no = normNo(rec.match_no);
                    const l = links.get(no) || {};
                    return { no, rec, rowData: data[i + 1], link: { red: l.redEntryId || null, blue: l.blueEntryId || null, entry: null } };
                }),
            };
        } else if (div.kind === 'DK') {
            // Chưa bốc thăm: danh sách HC → máy tự bốc thăm (như màn "Tạo sơ đồ tự động", 1 hạng cân)
            const hcRows = div.data;
            const athletes = bracket.athletesFromHCRows(sheetName, hcRows);
            const byStt = new Map(meta.filter((r) => r.stt != null).map((r) => [str(r.stt), r.entryId || null]));
            const entryOf = (src) => (src === null || src === undefined || src < 0 ? null : byStt.get(str(hcRows[src + 1]?.[0])) ?? null);
            const generated = bracket.generateKnockoutMatches(athletes, bracket.DEFAULT_BYE_POSITION);
            const merged = bracket.mergeSheetMatches([{ sheetName, matches: generated, weight: bracket.sheetWeight(sheetName, athletes) }]);
            const table = bracket.bracketTableData(merged);
            const recs = bracket.bracketMatchRows(merged, null);
            target = {
                family: 'DK',
                format: 'HC',
                sheetName,
                data: table,
                items: recs.map((rec, i) => ({
                    no: normNo(rec.match_no),
                    rec,
                    rowData: table[i + 1],
                    link: { red: entryOf(merged[i].red_src), blue: entryOf(merged[i].blue_src), entry: null },
                })),
            };
        } else {
            // Số người/đội theo quy định nội dung trên cổng → tách đội theo ô thứ tự (đội 2/4 người: giống hệt nhập Excel)
            const recs = sheets.teamsFromRows(div.kind, div.data, null, { groupByOrder: true });
            const links = new Map(meta.filter((r) => r.matchNo != null).map((r) => [normNo(r.matchNo), r.entryId || null]));
            target = {
                family: 'TEAM',
                format: div.kind,
                sheetName,
                data: div.data,
                items: recs.map((rec) => {
                    const no = normNo(rec.match_no);
                    return { no, rec, link: { red: null, blue: null, entry: links.get(no) ?? null } };
                }),
            };
        }
        const seen = new Set();
        for (const it of target.items) {
            if (it.no === '0' || seen.has(it.no)) {
                throw new PackageError(`Nội dung ${div.name || div.id}: số trận/thứ tự thi bị thiếu hoặc trùng (${it.rec.match_no}).`);
            }
            seen.add(it.no);
        }
        return target;
    }

    /* -------------------------------------------------------------- */
    /* Dữ liệu đang có trên máy                                        */
    /* -------------------------------------------------------------- */

    _link(divisionId) {
        return this.raw.prepare('SELECT * FROM online_link WHERE online_division_id = ?').get(divisionId) || null;
    }

    _existing(dkId, family) {
        const dk = this.raw.prepare('SELECT * FROM competition_dk WHERE id = ?').get(dkId);
        if (!dk) return null;
        let data = [];
        try {
            data = JSON.parse(dk.data || '[]');
        } catch (e) {
            data = [];
        }
        const matches = this.raw
            .prepare('SELECT id, match_no, row_index, red_name, blue_name, match_status, winner FROM competition_match WHERE competition_dk_id = ?')
            .all(dkId);
        const teams = this.raw
            .prepare('SELECT id, match_no, row_index, match_name, team_name, match_type, match_status FROM competition_match_team WHERE competition_dk_id = ?')
            .all(dkId);
        const athStmt = this.raw.prepare('SELECT athlete_name, athlete_unit FROM competition_match_team_athlete WHERE team_id = ? ORDER BY athlete_order');
        for (const t of teams) t.athletes = athStmt.all(t.id);
        const entities = family === 'DK' ? matches : teams;
        const other = family === 'DK' ? teams : matches;
        return {
            dk,
            data: Array.isArray(data) ? data : [],
            entities,
            other,
            played: [...matches, ...teams].some((m) => !isWai(m.match_status)),
        };
    }

    /* -------------------------------------------------------------- */
    /* Lập kế hoạch (xem trước) cho 1 nội dung                         */
    /* -------------------------------------------------------------- */

    _diff(target, ex) {
        const changes = [];
        const byNo = new Map();
        for (const e of ex.entities) byNo.set(normNo(e.match_no), e);
        const used = new Set();
        if (target.family === 'DK') {
            const finished = new Set(ex.entities.filter((m) => m.match_status === 'FIN').map((m) => normNo(m.match_no)));
            const width = target.data[0]?.length || 0;
            for (const item of target.items) {
                const e = byNo.get(item.no);
                if (!e) {
                    changes.push({ no: item.no, action: 'add', item, label: dkLabel(item.rowData) });
                    continue;
                }
                used.add(item.no);
                const curRow = ex.data[e.row_index + 1];
                const mergedRow = mergeDkRow(item.rowData, curRow, finished);
                // Tên trên trận: như gói (win.N) hoặc tên hiện tại của dòng (đã thay win.N – xem syncDkMatchNames)
                const nameOk = (cur, fromPkg, fromRow) => [str(fromPkg), str(fromRow)].includes(str(cur));
                const differ =
                    rowKey(mergedRow, width) !== rowKey(curRow, width) ||
                    !nameOk(e.red_name, item.rec.red_name, mergedRow[3]) ||
                    !nameOk(e.blue_name, item.rec.blue_name, mergedRow[6]);
                const action = !differ ? 'same' : isWai(e.match_status) ? 'update' : 'skip';
                changes.push({ no: item.no, action, item, ex: e, mergedRow, status: e.match_status || 'WAI', label: dkLabel(mergedRow), before: curRow ? dkLabel(curRow) : null });
            }
            for (const e of ex.entities) {
                const no = normNo(e.match_no);
                if (used.has(no)) continue;
                const action = isWai(e.match_status) ? 'remove' : 'skip';
                changes.push({ no, action, ex: e, status: e.match_status || 'WAI', removed: true, label: dkLabel(ex.data[e.row_index + 1]) });
            }
        } else {
            for (const item of target.items) {
                const e = byNo.get(item.no);
                if (!e) {
                    changes.push({ no: item.no, action: 'add', item, label: teamLabel(item.rec) });
                    continue;
                }
                used.add(item.no);
                const differ = teamKey(e) !== teamKey(item.rec);
                const action = !differ ? 'same' : isWai(e.match_status) ? 'update' : 'skip';
                changes.push({ no: item.no, action, item, ex: e, status: e.match_status || 'WAI', label: teamLabel(item.rec), before: teamLabel(e) });
            }
            for (const e of ex.entities) {
                const no = normNo(e.match_no);
                if (used.has(no)) continue;
                const action = isWai(e.match_status) ? 'remove' : 'skip';
                changes.push({ no, action, ex: e, status: e.match_status || 'WAI', removed: true, label: teamLabel(e) });
            }
        }
        changes.sort((a, b) => Number(a.no) - Number(b.no));
        return changes;
    }

    /**
     * Kế hoạch nạp 1 nội dung.
     * mode: new | same_version | replace | partial | conflict
     */
    planDivision(pkg, div) {
        const version = Number(pkg.event.packageVersion);
        const target = this.buildTarget(div);
        const link = this._link(div.id);
        const base = { div, target, link, version };
        const ex = link ? this._existing(link.competition_dk_id, target.family) : null;
        if (!link || !ex) {
            return { ...base, mode: 'new', ex: null, changes: target.items.map((item) => ({ no: item.no, action: 'add', item, label: target.family === 'DK' ? dkLabel(item.rowData) : teamLabel(item.rec) })) };
        }
        if (Number(link.package_version) === version) {
            return { ...base, mode: 'same_version', ex, changes: [] };
        }
        // Nội dung đã chốt kết quả (R4): không nạp đè – mở khoá ở Kết quả & In rồi nạp lại
        if (require('../results').lockedContents(link.competition_dk_id).length) {
            return { ...base, mode: 'locked', ex, changes: [] };
        }
        if (ex.other.length > 0) {
            // Loại nội dung đổi giữa Đối kháng ↔ Quyền: chỉ thay được khi chưa thi
            if (ex.played) return { ...base, mode: 'conflict', ex, changes: [] };
            return { ...base, mode: 'replace', ex, changes: target.items.map((item) => ({ no: item.no, action: 'add', item, label: target.family === 'DK' ? dkLabel(item.rowData) : teamLabel(item.rec) })) };
        }
        const changes = this._diff(target, ex);
        // Nội dung không đổi (chỉ tăng version) → giữ nguyên trận/đội (không đổi id), chỉ cập nhật liên kết
        if (changes.every((c) => c.action === 'same')) return { ...base, mode: 'version_only', ex, changes };
        return { ...base, mode: ex.played ? 'partial' : 'replace', ex, changes };
    }

    /** Tóm tắt kế hoạch cho API/giao diện (không kèm dữ liệu nội bộ) */
    summarize(plan) {
        const counts = { add: 0, update: 0, same: 0, skip: 0, remove: 0 };
        for (const c of plan.changes) counts[c.action] += 1;
        if (plan.mode === 'same_version') counts.same = plan.target.items.length;
        return {
            id: plan.div.id,
            name: plan.div.name || plan.div.sheetName,
            kind: plan.div.kind,
            drawn: plan.div.kind === 'DK' ? !!plan.div.drawn : true,
            sheetName: plan.div.sheetName,
            mode: plan.mode,
            localVersion: plan.link ? Number(plan.link.package_version) : null,
            competitionDkId: plan.ex?.dk?.id ?? null,
            total: plan.target.items.length,
            counts,
            changes: plan.changes
                .filter((c) => c.action !== 'same')
                .map((c) => ({
                    matchNo: Number(c.no),
                    action: c.action,
                    status: c.status || null,
                    label: c.label,
                    before: c.before || null,
                    reason:
                        c.action === 'skip'
                            ? c.removed
                                ? 'Đã thi – gói mới không còn trận/bài này, giữ nguyên trên máy'
                                : 'Đã thi – giữ nguyên kết quả trên máy'
                            : undefined,
                })),
        };
    }

    _selectDivisions(pkg, divisionIds) {
        let list = pkg.divisions;
        if (Array.isArray(divisionIds) && divisionIds.length) {
            const want = new Set(divisionIds.map(String));
            list = list.filter((d) => want.has(String(d.id)));
            const missing = [...want].filter((id) => !pkg.divisions.some((d) => String(d.id) === id));
            if (missing.length) throw Object.assign(new Error(`Gói không có nội dung: ${missing.join(', ')}`), { status: 400, code: 'DIVISION_NOT_FOUND' });
        }
        return list;
    }

    _report(pkg, plans, extra = {}) {
        const divisions = plans.map((p) => this.summarize(p));
        const totals = { add: 0, update: 0, same: 0, skip: 0, remove: 0 };
        for (const d of divisions) for (const k of Object.keys(totals)) totals[k] += d.counts[k];
        const skipped = [];
        for (const d of divisions) for (const c of d.changes) if (c.action === 'skip') skipped.push({ divisionId: d.id, divisionName: d.name, matchNo: c.matchNo, status: c.status, label: c.label, reason: c.reason });
        const ev = pkg.event;
        return {
            event: { id: ev.id, name: ev.name, slug: ev.slug, startsAt: ev.startsAt, endsAt: ev.endsAt, location: ev.location, packageVersion: Number(ev.packageVersion) },
            courtNo: pkg.courtNo ?? null,
            generatedAt: pkg.generatedAt || null,
            packageVersion: Number(ev.packageVersion),
            divisions,
            totals,
            skipped,
            conflicts: divisions.filter((d) => d.mode === 'conflict').map((d) => ({ divisionId: d.id, divisionName: d.name })),
            locked: divisions.filter((d) => d.mode === 'locked').map((d) => ({ divisionId: d.id, divisionName: d.name })),
            ...extra,
        };
    }

    /** Xem trước: so sánh gói với dữ liệu đang có trên máy (không ghi gì) */
    preview(pkg, { divisionIds } = {}) {
        const plans = this._selectDivisions(pkg, divisionIds).map((d) => this.planDivision(pkg, d));
        return this._report(pkg, plans);
    }

    /* -------------------------------------------------------------- */
    /* Ghi                                                              */
    /* -------------------------------------------------------------- */

    _deleteMatches(ids) {
        if (!ids.length) return;
        const delH = this.raw.prepare('DELETE FROM competition_match_history WHERE match_id = ?');
        const delM = this.raw.prepare('DELETE FROM competition_match WHERE id = ?');
        for (const id of ids) {
            delH.run(id);
            delM.run(id);
        }
    }

    _deleteTeams(ids) {
        if (!ids.length) return;
        const delA = this.raw.prepare('DELETE FROM competition_match_team_athlete WHERE team_id = ?');
        const delH = this.raw.prepare('DELETE FROM competition_match_team_history WHERE team_id = ?');
        const delT = this.raw.prepare('DELETE FROM competition_match_team WHERE id = ?');
        for (const id of ids) {
            delA.run(id);
            delH.run(id);
            delT.run(id);
        }
    }

    _insertItems(target, dkId, items) {
        if (target.family === 'DK') {
            const recs = items.map((it) => ({ ...it.rec, competition_dk_id: dkId }));
            if (recs.length) matchService.bulkInsertMatchesSync(this.raw, recs);
        } else {
            for (const it of items) teamService.insertTeamSync(this.raw, { ...it.rec, competition_dk_id: dkId });
        }
    }

    _upsertLinkRow(dkId, item) {
        this.raw
            .prepare(
                `INSERT INTO online_link_rows (competition_dk_id, match_no, red_entry_id, blue_entry_id, entry_id) VALUES (?, ?, ?, ?, ?)
                 ON CONFLICT(competition_dk_id, match_no) DO UPDATE SET red_entry_id = excluded.red_entry_id,
                   blue_entry_id = excluded.blue_entry_id, entry_id = excluded.entry_id`
            )
            .run(dkId, Number(item.no), item.link.red, item.link.blue, item.link.entry);
    }

    _upsertLink(pkg, div, dkId) {
        this.raw
            .prepare(
                `INSERT INTO online_link (online_event_id, online_division_id, kind, package_version, court_no, competition_dk_id, imported_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(online_division_id) DO UPDATE SET online_event_id = excluded.online_event_id, kind = excluded.kind,
                   package_version = excluded.package_version, court_no = excluded.court_no,
                   competition_dk_id = excluded.competition_dk_id, imported_at = excluded.imported_at`
            )
            .run(
                String(pkg.event.id),
                String(div.id),
                div.kind,
                Number(pkg.event.packageVersion),
                pkg.courtNo ?? div.courtNo ?? null,
                dkId,
                new Date().toISOString()
            );
    }

    _fileName(pkg) {
        return String(pkg.event.name || pkg.event.slug || pkg.event.id);
    }

    _applyNew(pkg, plan) {
        const { div, target, link } = plan;
        if (link) this.raw.prepare('DELETE FROM online_link_rows WHERE competition_dk_id = ?').run(link.competition_dk_id);
        const dk = dkService.insertCompetitionDKSync(this.raw, { sheet_name: target.sheetName, file_name: this._fileName(pkg), data: target.data });
        this._insertItems(target, dk.id, target.items);
        for (const it of target.items) this._upsertLinkRow(dk.id, it);
        this._upsertLink(pkg, div, dk.id);
        return dk.id;
    }

    _applyReplace(pkg, plan) {
        const { div, target, ex } = plan;
        const dkId = ex.dk.id;
        this._deleteMatches(this.raw.prepare('SELECT id FROM competition_match WHERE competition_dk_id = ?').all(dkId).map((r) => r.id));
        this._deleteTeams(this.raw.prepare('SELECT id FROM competition_match_team WHERE competition_dk_id = ?').all(dkId).map((r) => r.id));
        this.raw
            .prepare(`UPDATE competition_dk SET sheet_name = ?, file_name = ?, data = ?, updated_at = datetime('now') WHERE id = ?`)
            .run(target.sheetName, this._fileName(pkg), JSON.stringify(target.data), dkId);
        this._insertItems(target, dkId, target.items);
        this.raw.prepare('DELETE FROM online_link_rows WHERE competition_dk_id = ?').run(dkId);
        for (const it of target.items) this._upsertLinkRow(dkId, it);
        this._upsertLink(pkg, div, dkId);
        return dkId;
    }

    _applyPartial(pkg, plan) {
        const { div, target, ex, changes } = plan;
        const dkId = ex.dk.id;
        const byNo = new Map(changes.map((c) => [c.no, c]));
        const delLinkRow = this.raw.prepare('DELETE FROM online_link_rows WHERE competition_dk_id = ? AND match_no = ?');
        let newData;
        if (target.family === 'DK') {
            const header = target.data[0];
            const final = [header];
            const byRow = new Map();
            for (const m of ex.entities) if (!byRow.has(m.row_index)) byRow.set(m.row_index, m);
            const setRowIndex = this.raw.prepare(`UPDATE competition_match SET row_index = ?, updated_at = datetime('now') WHERE id = ?`);
            // Tên/đơn vị theo dòng đã gộp; đơn vị chỉ ghi khi trận đã từng được đồng bộ (nhập Excel không ghi red_team)
            const setNames = this.raw.prepare(`UPDATE competition_match SET red_name = ?, blue_name = ?,
                red_team = CASE WHEN red_team IS NULL THEN NULL ELSE ? END, blue_team = CASE WHEN blue_team IS NULL THEN NULL ELSE ? END,
                updated_at = datetime('now') WHERE id = ?`);
            const removed = [];
            for (let r = 0; r < ex.data.length - 1; r++) {
                const m = byRow.get(r);
                const curRow = ex.data[r + 1];
                if (!m) {
                    final.push(curRow);
                    continue;
                }
                const c = byNo.get(normNo(m.match_no));
                if (c && c.action === 'remove') {
                    removed.push(m.id);
                    continue;
                }
                if (c && c.action === 'update') {
                    final.push(c.mergedRow);
                    const mr = c.mergedRow;
                    setNames.run(mr[3] || null, mr[6] || null, mr[4] || null, mr[7] || null, m.id);
                } else {
                    final.push(curRow);
                }
                const idx = final.length - 2;
                if (idx !== m.row_index) setRowIndex.run(idx, m.id);
            }
            this._deleteMatches(removed);
            // Trận mới: thêm dòng vào cuối bảng, row_index = vị trí dòng mới
            const added = changes
                .filter((c) => c.action === 'add')
                .map((c) => {
                    final.push(c.item.rowData);
                    return { ...c.item, rec: { ...c.item.rec, row_index: final.length - 2 } };
                });
            this._insertItems(target, dkId, added);
            newData = final;
        } else {
            const upd = this.raw.prepare(
                `UPDATE competition_match_team SET match_name = ?, team_name = ?, match_type = ?, row_index = ?, updated_at = datetime('now') WHERE id = ?`
            );
            const setRowIndex = this.raw.prepare(`UPDATE competition_match_team SET row_index = ?, updated_at = datetime('now') WHERE id = ?`);
            const delAth = this.raw.prepare('DELETE FROM competition_match_team_athlete WHERE team_id = ?');
            for (const c of changes) {
                if (c.action === 'update') {
                    const r = c.item.rec;
                    upd.run(r.match_name, r.team_name, r.match_type, r.row_index, c.ex.id);
                    delAth.run(c.ex.id);
                    if (r.athletes?.length) teamService.insertTeamAthletesSync(this.raw, c.ex.id, r.athletes);
                } else if (c.action === 'same' && isWai(c.ex.match_status) && c.ex.row_index !== c.item.rec.row_index) {
                    setRowIndex.run(c.item.rec.row_index, c.ex.id);
                }
            }
            this._deleteTeams(changes.filter((c) => c.action === 'remove').map((c) => c.ex.id));
            this._insertItems(target, dkId, changes.filter((c) => c.action === 'add').map((c) => c.item));
            newData = target.data;
        }
        this.raw
            .prepare(`UPDATE competition_dk SET sheet_name = ?, file_name = ?, data = ?, updated_at = datetime('now') WHERE id = ?`)
            .run(target.sheetName, this._fileName(pkg), JSON.stringify(newData), dkId);
        for (const c of changes) {
            if (c.action === 'remove') delLinkRow.run(dkId, Number(c.no));
            else if (c.action !== 'skip') this._upsertLinkRow(dkId, c.item);
        }
        this._upsertLink(pkg, div, dkId);
        return dkId;
    }

    /**
     * Nạp gói (đã kiểm sha256) vào CSDL trong 1 transaction.
     * @returns báo cáo giống preview + competitionDkId của từng nội dung
     */
    apply(pkg, { divisionIds } = {}) {
        const divs = this._selectDivisions(pkg, divisionIds);
        let plans = [];
        const tx = this.raw.transaction(() => {
            // Lập kế hoạch bên trong transaction để không lệch với dữ liệu đang được chấm song song
            plans = divs.map((d) => this.planDivision(pkg, d));
            for (const p of plans) {
                if (p.mode === 'new') p.dkId = this._applyNew(pkg, p);
                else if (p.mode === 'replace') p.dkId = this._applyReplace(pkg, p);
                else if (p.mode === 'partial' || p.mode === 'version_only') p.dkId = this._applyPartial(pkg, p);
            }
        });
        tx.immediate();
        const report = this._report(pkg, plans, { importedAt: new Date().toISOString() });
        report.divisions.forEach((d, i) => {
            if (plans[i].dkId) d.competitionDkId = plans[i].dkId;
        });
        return report;
    }

    /* -------------------------------------------------------------- */
    /* Tra cứu                                                          */
    /* -------------------------------------------------------------- */

    /** Các giải đã nạp trên máy: [{ eventId, eventName, packageVersion, courts[], divisions[] }] */
    listLocal() {
        const rows = this.raw
            .prepare(
                `SELECT l.*, d.sheet_name, d.file_name FROM online_link l
                 LEFT JOIN competition_dk d ON d.id = l.competition_dk_id ORDER BY l.online_event_id, l.id`
            )
            .all();
        const map = new Map();
        for (const r of rows) {
            if (!map.has(r.online_event_id)) {
                map.set(r.online_event_id, { eventId: r.online_event_id, eventName: r.file_name || null, packageVersion: 0, courts: [], importedAt: null, divisions: [] });
            }
            const e = map.get(r.online_event_id);
            e.packageVersion = Math.max(e.packageVersion, Number(r.package_version) || 0);
            if (r.court_no != null && !e.courts.includes(r.court_no)) e.courts.push(r.court_no);
            if (!e.importedAt || (r.imported_at && r.imported_at > e.importedAt)) e.importedAt = r.imported_at;
            if (!e.eventName && r.file_name) e.eventName = r.file_name;
            e.divisions.push({
                onlineDivisionId: r.online_division_id,
                kind: r.kind,
                packageVersion: r.package_version,
                courtNo: r.court_no,
                competitionDkId: r.competition_dk_id,
                sheetName: r.sheet_name,
                exists: r.sheet_name != null,
                importedAt: r.imported_at,
            });
        }
        return [...map.values()];
    }

    /**
     * Nội dung đối kháng của Giải trực tuyến: chép tên/đơn vị HIỆN TẠI của từng dòng (competition_dk.data – nơi
     * màn chi tiết/bảng điểm thay "win.N" bằng người thắng) sang competition_match (red/blue_name, red/blue_team).
     * Backend chỉ đọc competition_match khi đưa kết quả lên cổng (hợp đồng mục 7: "tên/đơn vị hiện tại, đã thay win.N").
     * Chỉ chạy cho nội dung có online_link; KHÔNG chạy lúc nạp (dữ liệu nạp giữ giống hệt nhập Excel).
     * @returns số trận được cập nhật
     */
    syncDkMatchNames(dkId) {
        const link = this.raw.prepare('SELECT kind FROM online_link WHERE competition_dk_id = ? LIMIT 1').get(dkId);
        if (!link || link.kind !== 'DK') return 0;
        const dk = this.raw.prepare('SELECT data FROM competition_dk WHERE id = ?').get(dkId);
        if (!dk) return 0;
        let data;
        try {
            data = JSON.parse(dk.data || '[]');
        } catch (e) {
            return 0;
        }
        if (!Array.isArray(data)) return 0;
        const matches = this.raw
            .prepare('SELECT id, row_index, red_name, red_team, blue_name, blue_team FROM competition_match WHERE competition_dk_id = ?')
            .all(dkId);
        const upd = this.raw.prepare(
            `UPDATE competition_match SET red_name = ?, red_team = ?, blue_name = ?, blue_team = ?, updated_at = datetime('now') WHERE id = ?`
        );
        let n = 0;
        const tx = this.raw.transaction(() => {
            for (const m of matches) {
                const row = data[m.row_index + 1];
                if (!Array.isArray(row)) continue;
                const v = [row[3] || null, row[4] || null, row[6] || null, row[7] || null].map((x) => (x === null ? null : String(x)));
                const cur = [m.red_name, m.red_team, m.blue_name, m.blue_team].map((x) => (x === null || x === undefined ? null : String(x)));
                if (v.every((x, i) => x === cur[i])) continue;
                upd.run(...v, m.id);
                n += 1;
            }
        });
        tx();
        return n;
    }

    /** Đồng bộ tên/đơn vị cho mọi nội dung đối kháng của Giải trực tuyến (trước khi sao lưu kết quả) */
    syncAllLinkedDk() {
        let n = 0;
        for (const r of this.raw.prepare(`SELECT DISTINCT competition_dk_id AS id FROM online_link WHERE kind = 'DK'`).all()) {
            n += this.syncDkMatchNames(r.id);
        }
        return n;
    }

    /** Gọi sau khi dữ liệu dòng của 1 nội dung thay đổi (không chặn, không ném lỗi) */
    syncLater(dkId) {
        setImmediate(() => {
            try {
                if (this.isLinkedDk(dkId)) this.syncDkMatchNames(dkId);
            } catch (e) {
                console.error('[online] đồng bộ tên trận lỗi:', e.message);
            }
        });
    }

    /** competition_dk_id có thuộc nội dung Giải trực tuyến không */
    isLinkedDk(dkId) {
        if (!dkId) return false;
        return !!this.raw.prepare('SELECT 1 FROM online_link WHERE competition_dk_id = ? LIMIT 1').get(dkId);
    }

    /** competition_dk_id của 1 trận (match) hoặc bài (team) */
    dkIdOf(type, id) {
        const table = type === 'team' ? 'competition_match_team' : 'competition_match';
        return this.raw.prepare(`SELECT competition_dk_id FROM ${table} WHERE id = ?`).get(id)?.competition_dk_id || null;
    }
}

module.exports = new OnlineEventService();
module.exports.mergeDkRow = mergeDkRow;
