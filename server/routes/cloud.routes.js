/**
 * Cloud Routes – mount tại /api/cloud
 *
 * GET    /status                 - license + khách hàng + hạn mức + lần online cuối + trạng thái offline + thông báo
 * POST   /heartbeat              - gửi heartbeat ngay
 * GET    /backups                - danh sách bản sao lưu đám mây (của khách hàng)
 * POST   /backups                - sao lưu ngay { label? }
 * POST   /backups/:id/restore    - khôi phục (tự sao lưu PRE_RESTORE trước)
 * POST   /portal-link            - lấy link đăng nhập tự động cổng khách hàng (renderer tự mở trình duyệt)
 * GET    /messages               - thông báo từ quản trị (?unread=1)
 * POST   /messages/:id/read      - đánh dấu đã đọc
 *        /events/*               - Giải trực tuyến (xem online-event.routes.js)
 */
const express = require('express');
const router = express.Router();
const cloud = require('../services/cloud');
const onlineEventRoutes = require('./online-event.routes');

const fail = (res, error, fallbackStatus = 500) => {
    const status = error?.code === 'NO_TOKEN' ? 409 : error?.status === 401 ? 401 : error?.status === 413 ? 413 : error?.status ? 502 : fallbackStatus;
    return res.status(status).json({
        success: false,
        message: error?.message || 'Đã xảy ra lỗi',
        code: error?.code || null,
        needReactivation: !!cloud.store.get('needReactivation'),
    });
};

router.get('/status', async (req, res) => {
    try {
        res.json({ success: true, data: await cloud.getStatus() });
    } catch (e) {
        fail(res, e);
    }
});

router.post('/heartbeat', async (req, res) => {
    try {
        const result = await cloud.heartbeat.run('manual');
        res.json({ success: !!result?.ok, data: { result, status: await cloud.getStatus() }, message: result?.error || null });
    } catch (e) {
        fail(res, e);
    }
});

router.get('/backups', async (req, res) => {
    try {
        res.json({ success: true, data: await cloud.backup.listBackups() });
    } catch (e) {
        fail(res, e);
    }
});

router.post('/backups', async (req, res) => {
    try {
        const label = typeof req.body?.label === 'string' ? req.body.label.slice(0, 200) : undefined;
        const backup = await cloud.backup.createBackup({ kind: 'MANUAL', label });
        res.json({ success: true, data: backup, message: 'Sao lưu lên đám mây thành công' });
    } catch (e) {
        fail(res, e);
    }
});

router.post('/backups/:id/restore', async (req, res) => {
    try {
        const result = await cloud.backup.restoreBackup(req.params.id);
        res.json({ success: true, data: result, message: 'Khôi phục dữ liệu thành công' });
    } catch (e) {
        fail(res, e);
    }
});

router.post('/portal-link', async (req, res) => {
    try {
        res.json({ success: true, data: await cloud.getPortalLink() });
    } catch (e) {
        fail(res, e);
    }
});

router.get('/messages', (req, res) => {
    try {
        const unreadOnly = req.query.unread === '1' || req.query.unread === 'true';
        res.json({ success: true, data: cloud.store.listMessages({ unreadOnly }) });
    } catch (e) {
        fail(res, e);
    }
});

router.post('/messages/:id/read', (req, res) => {
    try {
        res.json({ success: true, data: { updated: cloud.store.markMessageRead(req.params.id) } });
    } catch (e) {
        fail(res, e);
    }
});

// Giải trực tuyến: liệt kê / xem trước / nạp gói về máy
router.use('/events', onlineEventRoutes);

module.exports = router;
