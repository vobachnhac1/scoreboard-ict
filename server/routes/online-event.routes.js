/**
 * Giải trực tuyến – mount tại /api/cloud/events (hợp đồng docs/dang-ky-giai-truc-tuyen.md mục 4.3, 5, 6)
 *
 * GET  /                        - giải của khách hàng (backend GET /client/v1/events) + bản đang có trên máy
 * GET  /local                   - các giải/nội dung đã nạp trên máy (không cần mạng)
 * GET  /result-backup           - trạng thái hẹn sao lưu kết quả (TOURNAMENT_END)
 * GET  /:id/package?court=      - tải gói qua backend (đã kiểm sha256)
 * GET  /:id/preview?court=      - so sánh gói với dữ liệu trên máy: thêm mới / cập nhật / bỏ qua vì đã thi
 * POST /:id/import              - { courtNo, divisionIds? } tải + kiểm + nạp + ack
 * POST /preview-file            - { package | text, divisionIds? } xem trước gói từ file (USB)
 * POST /import-file             - { package | text, divisionIds? } nạp gói từ file (USB) – cùng logic
 */
const express = require('express');
const router = express.Router();
const api = require('../services/cloud/api');
const store = require('../services/cloud/session.store');
const online = require('../services/online/online.service');
const resultBackup = require('../services/online/result-backup');
const { verifyPackage } = require('../services/online/package');

const PACKAGE_TIMEOUT_MS = 60 * 1000;

function fail(res, error) {
    let status = 500;
    let code = error?.code || null;
    let message = error?.message || 'Đã xảy ra lỗi';
    if (error?.code === 'NO_TOKEN') {
        status = 409;
        message = 'Máy chưa kích hoạt bản quyền hoặc chưa kết nối máy chủ. Hãy kích hoạt bản quyền (cần internet) rồi thử lại, hoặc nhập gói từ file.';
    } else if (error instanceof api.CloudApiError) {
        if (!error.status) {
            status = 503;
            code = 'NETWORK_ERROR';
            message = `${error.message} Có thể nhập gói từ file (USB) thay thế.`;
        } else if (error.status === 401) status = 401;
        else if (error.status === 403 || error.status === 404) {
            status = error.status;
            message = error.status === 404 ? 'Không tìm thấy giải trên máy chủ (hoặc máy chủ chưa hỗ trợ Giải trực tuyến).' : error.message;
        } else status = 502;
    } else if (error?.status >= 400 && error?.status < 500) {
        status = error.status;
    }
    if (status === 500) console.error('[online-event]', error);
    return res.status(status).json({
        success: false,
        message,
        code,
        detail: error?.detail || undefined,
        needReactivation: !!store.get('needReactivation'),
    });
}

const courtOf = (v) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
};

async function downloadPackage(eventId, court) {
    const q = court ? `?court=${court}` : '';
    const res = await api.request('GET', `/events/${encodeURIComponent(eventId)}/package${q}`, { timeout: PACKAGE_TIMEOUT_MS });
    // Hợp đồng: trả thẳng gói; chấp nhận thêm dạng bọc { package } / { data }
    const pkg = res && res.format ? res : res?.package || res?.data || res;
    const checked = verifyPackage(pkg);
    if (String(checked.event.id) !== String(eventId)) {
        throw Object.assign(new Error('Gói tải về không đúng giải đã chọn.'), { status: 400, code: 'BAD_PACKAGE' });
    }
    return checked;
}

/** Gói từ body của import-file/preview-file: { package: {...} } | { text: "..." } | chính gói */
function packageFromBody(body) {
    if (!body || typeof body !== 'object') return verifyPackage(null);
    if (typeof body.text === 'string') return verifyPackage(body.text);
    if (body.package !== undefined) return verifyPackage(body.package);
    return verifyPackage(body);
}

const divisionIdsOf = (body) => (Array.isArray(body?.divisionIds) && body.divisionIds.length ? body.divisionIds.map(String) : undefined);

router.get('/', async (req, res) => {
    try {
        const remote = await api.request('GET', '/events');
        const list = Array.isArray(remote) ? remote : Array.isArray(remote?.items) ? remote.items : [];
        const local = new Map(online.listLocal().map((e) => [String(e.eventId), e]));
        const data = list.map((ev) => {
            const l = local.get(String(ev.id));
            return {
                ...ev,
                local: l ? { packageVersion: l.packageVersion, courts: l.courts, importedAt: l.importedAt, divisions: l.divisions.length } : null,
                upToDate: !!l && Number(l.packageVersion) >= Number(ev.packageVersion),
            };
        });
        res.json({ success: true, data });
    } catch (e) {
        fail(res, e);
    }
});

router.get('/local', (req, res) => {
    try {
        res.json({ success: true, data: online.listLocal() });
    } catch (e) {
        fail(res, e);
    }
});

router.get('/result-backup', (req, res) => {
    res.json({ success: true, data: resultBackup.status() });
});

router.post('/preview-file', (req, res) => {
    try {
        const pkg = packageFromBody(req.body);
        res.json({ success: true, data: online.preview(pkg, { divisionIds: divisionIdsOf(req.body) }) });
    } catch (e) {
        fail(res, e);
    }
});

router.post('/import-file', (req, res) => {
    try {
        const pkg = packageFromBody(req.body);
        const result = online.apply(pkg, { divisionIds: divisionIdsOf(req.body) });
        // Báo đã nạp (nếu máy đang online) – không bắt buộc, không chờ
        if (store.get('deviceToken') && pkg.courtNo != null) {
            api.request('POST', `/events/${encodeURIComponent(pkg.event.id)}/ack`, {
                data: { packageVersion: Number(pkg.event.packageVersion), courtNo: pkg.courtNo },
                timeout: 5000,
            }).catch(() => {});
        }
        res.json({ success: true, data: result, message: `Đã nạp gói v${result.packageVersion} về máy` });
    } catch (e) {
        fail(res, e);
    }
});

router.get('/:id/package', async (req, res) => {
    try {
        res.json({ success: true, data: await downloadPackage(req.params.id, courtOf(req.query.court)) });
    } catch (e) {
        fail(res, e);
    }
});

router.get('/:id/preview', async (req, res) => {
    try {
        const pkg = await downloadPackage(req.params.id, courtOf(req.query.court));
        const ids = req.query.divisionIds ? String(req.query.divisionIds).split(',').filter(Boolean) : undefined;
        res.json({ success: true, data: online.preview(pkg, { divisionIds: ids }) });
    } catch (e) {
        fail(res, e);
    }
});

router.post('/:id/import', async (req, res) => {
    try {
        const court = courtOf(req.body?.courtNo);
        const pkg = await downloadPackage(req.params.id, court);
        const result = online.apply(pkg, { divisionIds: divisionIdsOf(req.body) });
        let ack = null;
        try {
            await api.request('POST', `/events/${encodeURIComponent(req.params.id)}/ack`, {
                data: { packageVersion: Number(pkg.event.packageVersion), courtNo: pkg.courtNo ?? court },
            });
            ack = { ok: true };
        } catch (e) {
            ack = { ok: false, error: e.message };
        }
        res.json({ success: true, data: { ...result, ack }, message: `Đã nạp gói v${result.packageVersion} về máy` });
    } catch (e) {
        fail(res, e);
    }
});

module.exports = router;
