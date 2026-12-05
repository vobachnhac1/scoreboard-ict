const express = require('express');
const draw = require('../services/draw');

/** /api/draw – bốc thăm trong app (Figma D1–D6) */
const router = express.Router();

const wrap = (fn) => async (req, res) => {
  try {
    const data = await fn(req);
    res.json({ success: true, message: 'Thực hiện thành công', data });
  } catch (e) {
    res.status(e.status || 500).json({ success: false, message: e.message || 'Hệ thống xử lý lỗi.', code: e.code || null, data: e.data ?? null });
  }
};

router.get('/', wrap(() => draw.list()));
router.post('/import', wrap((req) => draw.importSheets(req.body || {})));
router.get('/by-dk/:dkId', wrap((req) => draw.byDk(req.params.dkId)));
router.get('/:id', wrap((req) => draw.get(req.params.id)));
router.put('/:id/settings', wrap((req) => draw.saveSettings(req.params.id, req.body || {})));
router.put('/:id/meta', wrap((req) => draw.saveMeta(req.params.id, req.body || {})));
router.post('/:id/draw', wrap((req) => draw.doDraw(req.params.id, req.body || {})));
router.post('/:id/create', wrap((req) => draw.create(req.params.id)));
router.post('/:id/cancel', wrap((req) => draw.cancel(req.params.id, req.body || {})));
router.delete('/:id', wrap((req) => draw.remove(req.params.id)));

module.exports = router;
