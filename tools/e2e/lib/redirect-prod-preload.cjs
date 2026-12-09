// Nạp trước (NODE_OPTIONS=--require) khi chạy server desktop của MỘT BẢN CŨ (vd. nhánh master) để kiểm thử
// tương thích với backend local (DEP-03). Bản cũ gọi cứng https://digisports.com.vn → chuyển sang backend local
// (giống trỏ DNS), và CHẶN mọi kết nối HTTP(S) ra ngoài máy để chắc chắn không đụng máy chủ thật.
// Chỉ dùng trong tools/e2e, KHÔNG ảnh hưởng mã sản phẩm.
const http = require('http');
const https = require('https');

const target = new URL(process.env.E2E_REDIRECT_TO || 'http://127.0.0.1:3092');
const PROD = /(^|\.)digisports\.com\.vn$/i;
const LOCAL = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const blocked = [];

function rewrite(mod, args) {
  // Dạng (url, options?, cb?) hoặc (options, cb?)
  let [a, b] = args;
  let opts;
  if (typeof a === 'string' || a instanceof URL) {
    const u = new URL(String(a));
    opts = { protocol: u.protocol, hostname: u.hostname, port: u.port, path: u.pathname + u.search, ...(b && typeof b === 'object' ? b : {}) };
    args = [opts, ...(typeof b === 'function' ? [b] : args.slice(2))];
  } else {
    opts = a || {};
  }
  const host = String(opts.hostname || opts.host || '').replace(/:\d+$/, '');
  if (PROD.test(host)) {
    opts.protocol = target.protocol;
    opts.hostname = target.hostname;
    opts.host = target.hostname;
    opts.port = target.port || (target.protocol === 'https:' ? 443 : 80);
    if (opts.headers) opts.headers = { ...opts.headers, host: target.host };
    delete opts.agent;
    return { mod: target.protocol === 'https:' ? https : http, args, ok: true };
  }
  if (host && !LOCAL.has(host)) {
    blocked.push(host);
    return { mod, args, ok: false, host };
  }
  return { mod, args, ok: true };
}

for (const [name, mod] of [['http', http], ['https', https]]) {
  const origReq = mod.request;
  const origGet = mod.get;
  const make = (orig) => function (...args) {
    const r = rewrite(mod, args);
    if (!r.ok) {
      const err = new Error(`[e2e] chặn kết nối ra ngoài: ${r.host}`);
      err.code = 'ECONNREFUSED';
      const req = new http.ClientRequest({ host: '127.0.0.1', port: 9, path: '/' });
      req.on('error', () => {});
      process.nextTick(() => req.emit('error', err));
      return req;
    }
    const fn = r.mod === mod ? orig : (orig === origGet ? r.mod.get : r.mod.request);
    return fn.apply(r.mod, r.args);
  };
  mod.request = make(origReq);
  mod.get = make(origGet);
  void name;
}

process.on('exit', () => {
  if (blocked.length) console.error('[e2e] đã chặn kết nối ra ngoài:', [...new Set(blocked)].join(', '));
});
