// Tìm trình duyệt Chromium/Chrome có sẵn trên máy cho playwright-core (không tải thêm).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = [];
  const cache = path.join(os.homedir(), 'Library/Caches/ms-playwright');
  const linuxCache = path.join(os.homedir(), '.cache/ms-playwright');
  for (const dir of [cache, linuxCache]) {
    if (!fs.existsSync(dir)) continue;
    for (const d of fs.readdirSync(dir).filter((x) => /^chromium(_headless_shell)?-\d+$/.test(x)).sort().reverse()) {
      candidates.push(
        path.join(dir, d, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
        path.join(dir, d, 'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
        path.join(dir, d, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'),
        path.join(dir, d, 'chrome-linux/chrome'),
      );
    }
  }
  candidates.push(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  );
  return candidates.find((p) => fs.existsSync(p)) || null;
}

export async function launchBrowser() {
  let pw;
  try { pw = await import('playwright-core'); } catch { return null; }
  const exe = findChrome();
  if (!exe) return null;
  return pw.chromium.launch({ headless: true, executablePath: exe });
}
