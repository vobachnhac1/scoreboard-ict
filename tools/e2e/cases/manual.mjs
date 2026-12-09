// Gom mọi case thủ công: manual-core (điều phối) + manual-*.mjs do từng nhóm viết.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const files = fs.readdirSync(dir).filter((f) => /^manual-.+\.mjs$/.test(f)).sort();
const all = [];
for (const f of files) {
  const mod = await import(pathToFileURL(path.join(dir, f)).href);
  for (const c of mod.default || []) all.push({ ...c, source: f });
}
const seen = new Set();
export const manualCases = all.filter((c) => (seen.has(c.id) ? (console.warn(`[manual] trùng mã ${c.id} (${c.source})`), false) : (seen.add(c.id), true)));
