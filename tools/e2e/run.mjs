#!/usr/bin/env node
// Chạy toàn bộ kiểm thử tự động → reports/latest.json + reports/checklist.html
//   node tools/e2e/run.mjs                    (tất cả suite)
//   node tools/e2e/run.mjs --suite be,match   (chỉ một số suite)
//   node tools/e2e/run.mjs --grep backup      (lọc theo id/tiêu đề case)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { env, E2E_DIR } from './lib/env.mjs';
import { runSuite } from './lib/harness.mjs';
import { stopAllDesktops } from './lib/desktop.mjs';
import { manualCases } from './cases/manual.mjs';
import { renderChecklist } from './lib/report.mjs';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const only = opt('--suite')?.split(',');
const grep = opt('--grep');

const suiteFiles = fs.readdirSync(path.join(E2E_DIR, 'suites')).filter((f) => f.endsWith('.mjs')).sort();
const startedAt = new Date();
const all = [];
const suitesRun = [];
for (const f of suiteFiles) {
  const suite = (await import(pathToFileURL(path.join(E2E_DIR, 'suites', f)).href)).default;
  if (!suite || (only && !only.includes(suite.id))) continue;
  console.log(`\n▶ ${suite.title} (${suite.id})`);
  const t0 = Date.now();
  const res = await runSuite(suite, {
    filter: grep ? (m) => `${m.id} ${m.title}`.toLowerCase().includes(grep.toLowerCase()) : null,
  });
  suitesRun.push({ id: suite.id, title: suite.title, area: suite.area, durationMs: Date.now() - t0 });
  all.push(...res.map((r) => ({ ...r, type: 'auto' })));
  await stopAllDesktops();
}

// Case thủ công đã có case tự động CÙNG MÃ (trong bất kỳ suite nào) → bỏ khỏi danh sách thủ công
const suiteDir = path.join(path.dirname(new URL(import.meta.url).pathname), 'suites');
const automatedIds = new Set(all.map((r) => r.id));
for (const f of fs.readdirSync(suiteDir).filter((x) => x.endsWith('.mjs'))) {
  for (const m of fs.readFileSync(path.join(suiteDir, f), 'utf8').matchAll(/\bid:\s*'([A-Z][A-Za-z0-9-]*)'/g)) automatedIds.add(m[1]);
}
const manualLeft = manualCases.filter((m) => !automatedIds.has(m.id));

const report = {
  startedAt: startedAt.toISOString(),
  finishedAt: new Date().toISOString(),
  env: { BE_URL: env.BE_URL, PORTAL_URL: env.PORTAL_URL },
  suites: suitesRun,
  results: all,
  manual: manualLeft,
};
fs.mkdirSync(env.REPORT_DIR, { recursive: true });
fs.writeFileSync(path.join(env.REPORT_DIR, 'latest.json'), JSON.stringify(report, null, 2));
const html = renderChecklist(report);
const htmlPath = path.join(env.REPORT_DIR, 'checklist.html');
fs.writeFileSync(htmlPath, html);
const stamp = startedAt.toISOString().replace(/[:.]/g, '-').slice(0, 19);
fs.writeFileSync(path.join(env.REPORT_DIR, `checklist-${stamp}.html`), html);

const count = (s) => all.filter((r) => r.status === s).length;
console.log(`\nTự động: ${count('pass')} đạt · ${count('fail')} lỗi · ${count('skip')} bỏ qua · ${manualLeft.length} case thủ công (${manualCases.length - manualLeft.length} case thủ công đã được tự động hoá)`);
console.log(`Checklist: ${htmlPath}`);
process.exitCode = count('fail') ? 1 : 0;
