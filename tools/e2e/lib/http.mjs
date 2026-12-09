// fetch JSON tiện dụng: trả { status, body, headers }
export async function http(method, url, { token, body, headers = {}, raw = false } = {}) {
  const r = await fetch(url, {
    method,
    headers: {
      ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: r.status, body: json, headers: r.headers };
}

export const api = (base) => ({
  get: (p, o) => http('GET', base + p, o),
  post: (p, body, o = {}) => http('POST', base + p, { ...o, body }),
  put: (p, body, o = {}) => http('PUT', base + p, { ...o, body }),
  patch: (p, body, o = {}) => http('PATCH', base + p, { ...o, body }),
  del: (p, o) => http('DELETE', base + p, o),
});

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function waitFor(fn, { timeout = 30000, interval = 300, label = 'điều kiện' } = {}) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await sleep(interval);
  }
  throw new Error(`Hết thời gian chờ ${label}: ${last?.message || JSON.stringify(last)?.slice(0, 120)}`);
}
