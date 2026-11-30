// Nạp trước (NODE_OPTIONS=--require) khi chạy server desktop để kiểm thử:
// giả lập "máy khác" bằng cách đổi mã phần cứng (si.uuid().hardware) theo biến E2E_DEVICE_UUID.
// Lý do: mọi server desktop chạy trên cùng 1 máy thật có chung UUID phần cứng → backend coi là 1 thiết bị.
// Chỉ dùng trong tools/e2e, KHÔNG ảnh hưởng mã sản phẩm.
const path = require('path');
const fake = process.env.E2E_DEVICE_UUID;
if (fake) {
  try {
    const repo = process.env.E2E_DESKTOP_REPO || process.cwd();
    const si = require(require.resolve('systeminformation', { paths: [repo] }));
    const orig = si.uuid.bind(si);
    si.uuid = async (...a) => {
      let r = {};
      try { r = (await orig(...a)) || {}; } catch (e) { r = {}; }
      return { ...r, hardware: fake, os: fake };
    };
  } catch (e) {
    console.error('[e2e preload] không giả lập được UUID:', e.message);
  }
}
