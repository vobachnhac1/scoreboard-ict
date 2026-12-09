#!/usr/bin/env node
/**
 * Ghi ghi chú phát hành vào dist/latest.yml và dist/latest-mac.yml trước khi đưa lên máy chủ tải.
 * Nguồn: server/config/release-notes.json (mục "desktop"). Thiết kế: docs/release-notes.md
 *
 *   node scripts/release-notes.js [thư mục dist]
 *
 * Ghi hai trường:
 *   notes         { vi: [...], en: [...] } – app từ 2.0.3 chọn theo ngôn ngữ giao diện
 *   releaseNotes  chuỗi tiếng Việt, dòng "English", rồi tiếng Anh – cho app 2.0.2 trở về trước
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const root = path.join(__dirname, '..');
const dist = path.resolve(process.argv[2] || path.join(root, 'dist'));
const pkgVersion = require(path.join(root, 'package.json')).version;
const source = JSON.parse(fs.readFileSync(path.join(root, 'server/config/release-notes.json'), 'utf8'));
const desktop = source.desktop || {};

const fail = (msg) => {
  console.error(`❌ ${msg}`);
  process.exit(1);
};

if (desktop.version !== pkgVersion) {
  fail(`release-notes.json ghi desktop.version=${desktop.version} nhưng package.json là ${pkgVersion}. Cập nhật ghi chú cho bản mới trước.`);
}
const vi = (desktop.notes?.vi || []).filter(Boolean);
const en = (desktop.notes?.en || []).filter(Boolean);
if (!vi.length) fail('Thiếu ghi chú tiếng Việt (desktop.notes.vi).');

const legacy = [...vi, ...(en.length ? ['English', ...en] : [])].join('\n');
let done = 0;
for (const name of ['latest.yml', 'latest-mac.yml']) {
  const file = path.join(dist, name);
  if (!fs.existsSync(file)) continue;
  const info = yaml.load(fs.readFileSync(file, 'utf8'));
  if (info.version !== pkgVersion) fail(`${name} là bản ${info.version}, không phải ${pkgVersion}.`);
  info.releaseNotes = legacy;
  info.notes = { vi, ...(en.length ? { en } : {}) };
  fs.writeFileSync(file, yaml.dump(info, { lineWidth: -1 }));
  done += 1;
  console.log(`✓ ${name}: ${vi.length} dòng VI, ${en.length} dòng EN`);
}
if (!done) fail(`Không thấy latest.yml / latest-mac.yml trong ${dist}.`);
