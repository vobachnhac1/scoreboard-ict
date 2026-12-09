import { defineSuite } from '../lib/harness.mjs';
import { startDesktop } from '../lib/desktop.mjs';
import { beHealthy } from '../lib/be.mjs';

export default defineSuite({ id: 'smoke', area: '00-env', title: 'Môi trường kiểm thử' }, async (t) => {
  t.test({ id: 'ENV-01', title: 'Backend bản quyền local phản hồi', kind: 'happy', priority: 'P0' }, async (c) => {
    c.check(await beHealthy(), 'Backend không chạy – chạy: tools/e2e/stack.sh up');
  });
  t.test({ id: 'ENV-02', title: 'Server desktop khởi động độc lập (cổng + DB riêng)', kind: 'happy', priority: 'P0' }, async (c) => {
    const d = await startDesktop({ name: 'smoke', port: 6799 });
    try {
      const r = await d.api.get('/cloud/status');
      c.check(r.status < 500, 'GET /api/cloud/status lỗi ' + r.status);
      c.note(`DB: ${d.dbPath}`);
    } finally { await d.stop(); }
  });
});
