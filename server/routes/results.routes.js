const express = require('express');
const results = require('../services/results');
const { recordsOf } = require('../services/results/records');

/**
 * /api/results – Kết quả, xếp hạng, chốt, tổng sắp (Figma R1–R5)
 * GET  /                         – R1: mọi nội dung thi, tiến độ, trạng thái, người nhất
 * GET  /rules · PUT /rules       – quy tắc phụ, số HCĐ, thứ tự tổng sắp, người ký bản in
 * GET  /ranking/:dkId?content    – R2 (Quyền / Võ nhạc) · R3 (Đối kháng)
 * POST /ranking/:dkId/lock       – R4: { content?, confirmer, verified }
 * POST /ranking/:dkId/unlock     – { content?, reason, by? }
 * PUT  /ranking/:dkId/decision   – Tổng trọng tài quyết: { content?, ids: [id lượt trên → dưới] }
 * GET  /tally?discipline         – R5: tổng sắp huy chương (chỉ nội dung đã chốt)
 * GET  /records/:dkId?content&id – R8 · R11 · R12: biên bản trận / lượt đã thi (id: chỉ một trận / lượt)
 */
const router = express.Router();

const wrap = (fn) => async (req, res) => {
  try {
    res.json({ success: true, message: 'Thực hiện thành công', data: await fn(req) });
  } catch (e) {
    res.status(e.status || 500).json({ success: false, message: e.message || 'Hệ thống xử lý lỗi.', code: e.code || null, data: null });
  }
};

router.get('/', wrap(() => results.list()));
router.get('/rules', wrap(() => results.getRules()));
router.put('/rules', wrap((req) => results.saveRules(req.body || {})));
router.get('/tally', wrap((req) => results.tally({ discipline: req.query.discipline })));
router.get('/details', wrap(() => results.allDetails().map(({ d, dk }) => ({ dk_id: dk.id, ...d }))));
router.get('/ranking/:dkId', wrap((req) => results.rankingOf(req.params.dkId, req.query.content)));
router.get('/records/:dkId', wrap((req) => {
  const d = results.detailOf(req.params.dkId, req.query.content);
  return { detail: d, records: recordsOf(d, { only: req.query.id }) };
}));
router.post('/ranking/:dkId/lock', wrap((req) => results.lock(req.params.dkId, req.body?.content, req.body || {})));
router.post('/ranking/:dkId/unlock', wrap((req) => results.unlock(req.params.dkId, req.body?.content, req.body || {})));
router.put('/ranking/:dkId/decision', wrap((req) => results.decide(req.params.dkId, req.body?.content, req.body || {})));

/** Middleware chặn sửa điểm của nội dung đã chốt (HTTP 423) */
router.guard = (pick) => (req, res, next) => {
  try {
    const lock = results.lockedFor(pick(req));
    if (!lock) return next();
    return res.status(423).json({
      success: false,
      code: 'RESULT_LOCKED',
      message: 'Nội dung đã chốt kết quả. Mở khoá (ghi lý do) ở màn Kết quả & In trước khi sửa điểm.',
      data: null,
    });
  } catch {
    return next();
  }
};

module.exports = router;
