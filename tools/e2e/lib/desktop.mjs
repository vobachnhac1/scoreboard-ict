// Khởi chạy server desktop (Express + Socket.IO của app Electron) ở chế độ độc lập để kiểm thử:
// mỗi phiên có cổng riêng (DESKTOP_PORT) và thư mục dữ liệu riêng (USER_DATA_PATH → database.sqlite),
// KHÔNG đụng app đang mở ở cổng 6789 hay database.sqlite trong repo.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { env, DESKTOP_REPO } from './env.mjs';
import { api, waitFor } from './http.mjs';

const running = new Set();

export async function startDesktop({ name = 'desktop', port, licenseApiBase = env.BE_URL, extraEnv = {}, dataDir } = {}) {
  if (!port) throw new Error('startDesktop: cần port');
  const dir = dataDir || path.join(env.RUN_DIR, `${name}-${port}-${Date.now().toString(36)}`);
  fs.mkdirSync(dir, { recursive: true });
  const logFile = path.join(dir, 'server.log');
  const out = fs.openSync(logFile, 'a');
  const childEnv = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
    USER_DATA_PATH: dir,
    DESKTOP_PORT: String(port),
    LICENSE_API_BASE: licenseApiBase,
    ...extraEnv,
  };
  const child = spawn(env.ELECTRON_BIN, ['app.js'], { cwd: DESKTOP_REPO, env: childEnv, stdio: ['ignore', out, out] });
  const base = `http://127.0.0.1:${port}`;
  const inst = {
    name, port, base, dataDir: dir, logFile, child,
    api: api(base + '/api'),
    dbPath: path.join(dir, 'database.sqlite'),
    async stop() {
      running.delete(inst);
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      await new Promise((r) => { child.once('exit', r); setTimeout(r, 4000); });
    },
    tailLog(n = 30) { try { return fs.readFileSync(logFile, 'utf8').split('\n').slice(-n).join('\n'); } catch { return ''; } },
  };
  running.add(inst);
  try {
    await waitFor(async () => {
      if (child.exitCode !== null) throw new Error('server desktop đã thoát: ' + inst.tailLog(15));
      const r = await fetch(base + '/api/cloud/status').catch(() => null);
      return r && r.status < 500;
    }, { timeout: 45000, label: `server desktop :${port}` });
  } catch (e) {
    await inst.stop();
    throw e;
  }
  return inst;
}

export async function stopAllDesktops() {
  await Promise.all([...running].map((d) => d.stop()));
}
process.on('exit', () => { for (const d of running) try { d.child.kill('SIGKILL'); } catch {} });
