const express = require('express');
const court = require('../services/court');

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
    res.status(e.status || 500).json({ success: false, message: e.message || 'Hệ thống xử lý lỗi.', data: null });
  }
};

router.get('/self', wrap(() => court.self()));
router.put('/self', wrap((req) => ({ label: court.setLabel(req.body?.label) })));
router.get('/outbox', wrap(() => ({ pending: court.outboxCount() })));
router.post('/transfer-out', wrap((req) => court.transferOut(req.body || {})));
router.post('/transfer-in', wrap((req) => court.transferIn(req.body || {})));
router.post('/take-over', wrap((req) => court.takeOver(req.body || {})));
router.post('/taken-notice', wrap((req) => court.takenNotice(req.body || {})));
router.post('/reset', wrap((req) => court.resetTransfer(req.body || {})));

module.exports = router;
