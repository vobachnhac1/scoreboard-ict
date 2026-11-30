// Khung kiểm thử tối giản: suite → test case (happy/lỗi) → kết quả JSON cho checklist HTML.
export class CheckError extends Error {}

/**
 * defineSuite({ id, area, title }, async (t) => { t.test({...}, async (c) => {...}) })
 * meta của test: { id, title, kind: 'happy'|'error', priority: 'P0'|'P1'|'P2', steps?: string[], expected?: string }
 */
export function defineSuite(meta, body) {
  return { ...meta, body };
}

export async function runSuite(suite, { filter, log = console.log } = {}) {
  const results = [];
  const queue = [];
  const t = {
    test(meta, fn) { queue.push({ meta, fn }); },
    skip(meta, reason) { queue.push({ meta, fn: null, reason }); },
    /** Dữ liệu dùng chung giữa các test trong suite */
    state: {},
  };
  let setupError = null;
  try {
    await suite.body(t);
  } catch (e) {
    setupError = e;
  }
  if (setupError) {
    results.push({
      id: `${suite.id}-SETUP`, area: suite.area, suite: suite.id, title: `Chuẩn bị suite "${suite.title}"`, kind: 'error',
      priority: 'P0', status: 'fail', detail: setupError.stack?.split('\n').slice(0, 3).join(' | ') || String(setupError), durationMs: 0,
    });
    return results;
  }
  for (const { meta, fn, reason } of queue) {
    if (filter && !filter(meta)) continue;
    const base = { area: suite.area, suite: suite.id, kind: 'happy', priority: 'P1', ...meta };
    if (!fn) { results.push({ ...base, status: 'skip', detail: reason || '' }); continue; }
    const notes = [];
    const c = {
      check(cond, msg) { if (!cond) throw new CheckError(msg || 'Điều kiện không đúng'); },
      eq(a, b, msg) { if (a !== b) throw new CheckError(`${msg || 'Giá trị khác mong đợi'}: nhận ${JSON.stringify(a)}, cần ${JSON.stringify(b)}`); },
      note(s) { notes.push(String(s)); },
      state: t.state,
    };
    const t0 = Date.now();
    let status = 'pass', detail = '';
    try {
      const r = await fn(c);
      if (r === 'skip') status = 'skip';
    } catch (e) {
      status = 'fail';
      detail = e instanceof CheckError ? e.message : (e?.stack?.split('\n').slice(0, 3).join(' | ') || String(e));
    }
    const res = { ...base, status, detail: [detail, ...notes].filter(Boolean).join(' · ').slice(0, 600), durationMs: Date.now() - t0 };
    results.push(res);
    log(`  ${status === 'pass' ? '✔' : status === 'skip' ? '○' : '✘'} ${res.id} ${res.title}${status === 'fail' ? '  → ' + res.detail : ''}`);
  }
  return results;
}
