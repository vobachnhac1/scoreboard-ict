const express = require('express');
const court = require('../services/court');
const group = require('../services/court/group');

/**
 * /api/court – chuyển trận giữa các máy (bản gọn "Nhóm sân": Figma N6, N9; app giám định 8B).
 * transfer-in / taken-notice do máy khác trong mạng LAN gọi (cùng mức mở như API đồng bộ).
 */
const router = express.Router();

const wrap = (fn) => async (req, res) => {
  try {
    const data = await fn(req);
    res.json({ success: true, message: 'Thực hiện thành công', data });
  } catch (e) {
    res.status(e.status || 500).json({ success: false, message: e.message || 'Hệ thống xử lý lỗi.', code: e.code || null, data: e.data ?? null });
  }
};

router.get('/self', wrap(() => court.self()));
router.put('/self', wrap((req) => ({ label: court.setLabel(req.body?.label) })));
router.get('/courts', wrap(() => ({ courts: court.getCourts(), self: court.getLabel() })));
router.put('/courts', wrap((req) => ({ courts: court.setCourts(req.body?.courts) })));
router.get('/split', wrap(() => court.getSplit()));
router.put('/split', wrap((req) => court.saveSplit(req.body || {})));
router.get('/outbox', wrap(() => ({ pending: court.outboxCount() })));
router.post('/transfer-out', wrap((req) => court.transferOut(req.body || {})));
router.post('/transfer-in', wrap((req) => court.transferIn(req.body || {})));
router.post('/take-over', wrap((req) => court.takeOver(req.body || {})));
router.post('/taken-notice', wrap((req) => court.takenNotice(req.body || {})));
router.post('/reset', wrap((req) => court.resetTransfer(req.body || {})));

// Nhóm sân (Figma N2 / N3)
router.get('/group', wrap(() => group.status()));
router.get('/group/chip', wrap(() => group.chip()));
router.post('/group/create', wrap(() => group.create()));
router.post('/group/leave', wrap(() => group.leave()));
router.get('/group/discover', wrap(() => group.discover()));
router.post('/group/join', wrap((req) => group.join(req.body || {})));
// Máy khác trong LAN gọi
router.get('/group/announce', wrap(() => group.announce()));
router.get('/group/members', wrap((req) => group.members(req.query || {})));
router.post('/group/request-join', wrap((req) => group.requestJoin(req.body || {}, req.ip || req.socket?.remoteAddress)));
router.get('/group/package', wrap((req) => group.pkg(req.query || {})));
router.post('/group/heartbeat', wrap((req) => group.memberHeartbeat(req.body || {})));
router.post('/group/left', wrap((req) => group.memberLeft(req.body || {})));

// Tự đồng bộ kết quả (Figma N5)
const sync = require('../services/court/sync');
router.get('/sync/status', wrap(() => sync.status()));
router.post('/sync/push', wrap((req) => sync.push(req.body || {})));
// Đối chiếu (N8) và nhập tay (N7)
router.get('/sync/conflicts', wrap(() => ({ conflicts: sync.conflicts() })));
router.post('/sync/conflicts/:id/resolve', wrap((req) => sync.resolveConflict(req.params.id, req.body || {})));
router.post('/sync/manual-winner', wrap((req) => sync.manualWinner(req.body || {})));
// Gói kết quả qua USB (N11 · N12)
const usb = require('../services/court/usb');
router.get('/usb/export-info', wrap((req) => usb.exportInfo({ all: req.query.all === '1' })));
router.post('/usb/export', wrap((req) => usb.exportPackage(req.body || {})));
router.post('/usb/preview', wrap((req) => usb.preview(req.body || {})));
router.post('/usb/import', wrap((req) => usb.importPackage(req.body || {})));
// Đưa kết quả lên web (N10) · gắn giải từ Excel với web (N13)
const web = require('../services/court/web');
router.get('/web/status', wrap(() => web.status()));
router.post('/web/upload', wrap(() => web.upload()));
router.get('/web/link-options', wrap((req) => web.linkOptions(req.query || {})));
router.post('/web/link', wrap((req) => web.link(req.body || {})));

module.exports = router;
