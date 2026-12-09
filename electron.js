const { app, globalShortcut, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');

// Figma M19: việc đang dở do các màn báo lên, theo nguồn (key): 'board' (bảng điểm đang đếm giờ),
// 'sync' (kết quả sân chưa gửi về máy chủ nhóm)… closeGuard gộp tất cả, mỗi nguồn một dòng trong hộp hỏi.
let closeGuard = null;
let allowQuit = false;
const closeGuards = new Map();
ipcMain.on('app:close-guard', (_e, info) => {
  const key = (info && info.key) || 'board';
  if (info && info.active) closeGuards.set(key, info);
  else closeGuards.delete(key);
  const list = [...closeGuards.entries()].map(([k, g]) => ({ key: k, title: g.title, note: g.detail }));
  closeGuard = list.length
    ? {
        active: true,
        title: list[0].title,
        detail: list.map((g) => (list.length > 1 ? `• ${g.title} ${g.note || ''}` : g.note)).join('\n'),
        items: list,
      }
    : null;
});
app.on('before-quit', () => { allowQuit = true; });
// const { default: installExtension, REACT_DEVELOPER_TOOLS } = require('electron-devtools-assembler');
const { fork } = require('child_process');
const { autoUpdater } = require('electron-updater');

const path = require('path');
const url = require('url');
const fs = require('fs');

// --- SINGLE INSTANCE LOCK ---
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  // Nếu đã có một instance khác đang chạy, thông báo và thoát
  app.whenReady().then(() => {
    dialog.showErrorBox(
      'Thông báo ứng dụng',
      'Ứng dụng đang được mở. Vui lòng tắt ứng dụng trước khi mở lại.'
    );
    app.quit();
  });
  return; // Dừng thực thi script ở instance thứ 2 để không khởi chạy server
} else {
  app.on('second-instance', (event, commandLine, workingDirectory) => {
    // Focus vào cửa sổ chính khi user cố gắng mở thêm instance
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  // Configure electron-log for auto-updater
  const log = require('electron-log');
  log.transports.file.level = 'info';
  autoUpdater.logger = log;
  autoUpdater.logger.transports.file.level = 'info';

  // Bản Mac App Store: Apple cấm app tự tải và cài bản mới, App Store lo việc cập nhật
  const IS_MAS = process.mas === true;

  // Configure auto-updater
  autoUpdater.autoDownload = false; // Không tự động download, để user quyết định
  autoUpdater.autoInstallOnAppQuit = true; // Tự động install khi quit app

  // ===== Figma S4: trạng thái cập nhật (một nguồn duy nhất, đẩy về renderer qua 'update:state') =====
  const UPDATE_RECHECK_MS = 6 * 60 * 60 * 1000; // kiểm tra lại mỗi 6 giờ
  let updateCancelToken = null;
  const skipFile = () => path.join(app.getPath('userData'), 'update-skip.json');
  const readSkippedVersion = () => {
    try {
      return JSON.parse(fs.readFileSync(skipFile(), 'utf8')).version || null;
    } catch (e) {
      return null;
    }
  };
  const writeSkippedVersion = (version) => {
    try {
      fs.writeFileSync(skipFile(), JSON.stringify({ version, at: new Date().toISOString() }));
    } catch (e) {
      log.warn('Không ghi được update-skip.json:', e.message);
    }
  };
  let updateState = {
    status: 'idle', // idle | checking | latest | available | downloading | downloaded | error
    currentVersion: app.getVersion(),
    version: null,
    releaseDate: null,
    size: null,
    releaseNotes: null,
    notes: null, // { vi: [...], en: [...] } – ghi chú theo ngôn ngữ (docs/release-notes.md)
    percent: 0,
    transferred: 0,
    total: 0,
    bytesPerSecond: 0,
    error: null,
    checkedAt: null,
    skippedVersion: readSkippedVersion(),
    installOnQuit: false,
  };
  function setUpdateState(patch) {
    updateState = { ...updateState, ...patch };
    try {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update:state', updateState);
    } catch (e) {
      /* cửa sổ đã đóng */
    }
  }
  const runUpdateCheck = () => {
    if (updateState.status === 'downloading') return;
    setUpdateState({ status: 'checking', error: null });
    autoUpdater.checkForUpdates().catch((error) => {
      log.error('Check for updates error:', error);
      setUpdateState({ status: 'error', error: { code: error.code || 'ERR_UPDATE', message: error.message }, checkedAt: new Date().toISOString() });
    });
  };

  // Set userData path cho server code TRƯỚC KHI require app.js
  // Đảm bảo app.getPath('userData') luôn hoạt động
  const userDataPath = app.getPath('userData');

  // Tạo thư mục userData nếu chưa tồn tại
  if (!fs.existsSync(userDataPath)) {
    fs.mkdirSync(userDataPath, { recursive: true });
  }

  process.env.USER_DATA_PATH = userDataPath;
  console.log('Electron userData path:', process.env.USER_DATA_PATH);

  // Log ra file để debug khi chạy từ /Applications
  const logPath = path.join(userDataPath, 'electron.log');
  fs.appendFileSync(logPath, `\n[${new Date().toISOString()}] App started\n`);
  fs.appendFileSync(logPath, `[${new Date().toISOString()}] userData: ${userDataPath}\n`);

  const server = require('./app');

  // Tạm thời tắt electron-reloader để test migration
  try {
    require('electron-reloader')(module);
  } catch (err) {
    console.log('Reload failed:', err);
  }

  let mainWindow;
  let secondaryDisplayWindow = null; // Cửa sổ hiển thị điểm phụ
  let lastSecondaryData = null; // gói dữ liệu gần nhất gửi màn phụ

  // Kết quả & In (Figma R6): "Xuất PDF" – in phần .ds-print-root của trang đang mở ra PDF (A4 hoặc A5, theo CSS @page)
  ipcMain.handle('print:pdf', async (event, opt = {}) => {
    const data = await event.sender.printToPDF({
      pageSize: opt.pageSize === 'A5' ? 'A5' : 'A4',
      landscape: !!opt.landscape,
      printBackground: true,
      preferCSSPageSize: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });
    return new Uint8Array(data);
  });

  ipcMain.handle('dialog:openFolder', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory']
    });

    if (!result.canceled) {
      return result.filePaths[0];
    }
    return null;
  });

  ipcMain.handle('folder:getFiles', async (event, folderPath) => {
    try {
      const files = await fs.readdir(folderPath);
      return files;
    } catch (error) {
      console.error('Error reading folder:', error);
      return [];
    }
  });

  // Auto-Update IPC Handlers
  ipcMain.handle('check-for-updates', async () => {
    try {
      if (IS_MAS) return { unsupported: true };
      log.info('Manual check for updates triggered');
      if (updateState.status === 'downloading') return { busy: true };
      setUpdateState({ status: 'checking', error: null });
      const result = await autoUpdater.checkForUpdates();
      return { success: true, version: result?.updateInfo?.version || null };
    } catch (error) {
      log.error('Check for updates error:', error);
      setUpdateState({ status: 'error', error: { code: error.code || 'ERR_UPDATE', message: error.message }, checkedAt: new Date().toISOString() });
      return { error: error.message };
    }
  });

  ipcMain.handle('download-update', async () => {
    try {
      if (IS_MAS) return { unsupported: true };
      log.info('Download update triggered');
      const { CancellationToken } = require('electron-updater');
      updateCancelToken = new CancellationToken();
      setUpdateState({ status: 'downloading', percent: 0, transferred: 0, total: updateState.size || 0, bytesPerSecond: 0, error: null });
      await autoUpdater.downloadUpdate(updateCancelToken);
      return { success: true };
    } catch (error) {
      if (updateCancelToken && updateCancelToken.cancelled) {
        // Figma S4b "Huỷ tải": quay về trạng thái "Có bản mới"
        setUpdateState({ status: 'available', percent: 0, error: null });
        return { cancelled: true };
      }
      log.error('Download update error:', error);
      return { error: error.message };
    } finally {
      updateCancelToken = null;
    }
  });

  // Figma S4: trạng thái cập nhật dùng chung cho toàn app (toast, chấm chuông, màn Cập nhật)
  ipcMain.handle('update:get-state', () => updateState);
  ipcMain.handle('update:cancel-download', () => {
    if (updateCancelToken) updateCancelToken.cancel();
    return { success: true };
  });
  ipcMain.handle('update:skip-version', (event, version) => {
    writeSkippedVersion(version || updateState.version || null);
    setUpdateState({ skippedVersion: readSkippedVersion() });
    return { success: true };
  });
  // "Cài khi tắt phần mềm": autoInstallOnAppQuit đã bật – chỉ ghi nhận lựa chọn để màn hình hiển thị
  ipcMain.handle('update:install-on-quit', () => {
    autoUpdater.autoInstallOnAppQuit = true;
    setUpdateState({ installOnQuit: true });
    return { success: true };
  });

  ipcMain.handle('quit-and-install', () => {
    if (IS_MAS) return;
    log.info('Quit and install triggered');
    autoUpdater.quitAndInstall();
  });

  ipcMain.handle('get-current-version', () => {
    const version = app.getVersion();
    log.info('Current version:', version);
    return version;
  });

  // Mở liên kết ngoài bằng trình duyệt mặc định (vd. Cổng khách hàng) – chỉ http/https
  ipcMain.handle('shell:open-external', async (event, targetUrl) => {
    try {
      const parsed = new URL(String(targetUrl));
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        return { success: false, error: 'URL không hợp lệ' };
      }
      await shell.openExternal(parsed.toString());
      return { success: true };
    } catch (error) {
      log.error('Open external error:', error);
      return { success: false, error: error.message };
    }
  });

  // License IPC Handlers
  ipcMain.handle('license:check-status', async () => {
    try {
      const axios = require('axios');
      const response = await axios.get('http://localhost:6789/api/license/status');
      return response.data;
    } catch (error) {
      log.error('License check error:', error);
      return {
        success: false,
        error: error.response?.data?.error || error.message,
        status: error.response?.status
      };
    }
  });

  ipcMain.handle('license:activate', async (event, licenseKey) => {
    const axios = require('axios');
    try {
      const response = await axios.post('http://localhost:6789/api/license/activate', {
        license_key: licenseKey,
      });
      return response.data;
    } catch (error) {
      log.error('License activation error:', error);
      return {
        success: false,
        error: error.response?.data?.error || error.message,
        status: error.response?.status
      };
    }
  });

  ipcMain.handle('license:revoke-device', async () => {
    try {
      const axios = require('axios');
      const response = await axios.delete('http://localhost:6789/api/license/revoke-device');
      return response.data;
    } catch (error) {
      log.error('License revoke device error:', error);
      return {
        success: false,
        error: error.response?.data?.error || error.message
      };
    }
  });

  // Secondary Display Window IPC Handlers
  // Gói dữ liệu gần nhất cho màn phụ: cửa sổ mới mở có thể chưa kịp nghe 'update-score-data' lúc did-finish-load,
  // nên màn phụ tự lấy lại khi mount (secondary-display:last)
  const rememberSecondary = (data) => {
    if (!data) return;
    lastSecondaryData = lastSecondaryData && lastSecondaryData.screenType === data.screenType ? { ...lastSecondaryData, ...data } : { ...data };
  };
  ipcMain.handle('secondary-display:last', async () => lastSecondaryData);

  ipcMain.handle('secondary-display:open', async (event, data) => {
    rememberSecondary(data);
    try {
      if (secondaryDisplayWindow) {
        // Nếu cửa sổ đã tồn tại, focus vào nó
        secondaryDisplayWindow.focus();
        // Gửi dữ liệu mới
        secondaryDisplayWindow.webContents.send('update-score-data', data);
        return { success: true, message: 'Window already exists, focused and updated' };
      }

      // Tạo cửa sổ mới
      secondaryDisplayWindow = new BrowserWindow({
        width: 1920,
        height: 1080,
        title: 'Màn hình phụ - Bảng điểm',
        simpleFullScreen: process.platform === 'darwin', // Use simple full screen for macOS
        webPreferences: {
          preload: path.join(__dirname, 'preload.js'),
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
        },
        backgroundColor: '#1e3a8a' // Blue background
      });

      // Phím tắt F11 cho màn hình phụ
      secondaryDisplayWindow.webContents.on('before-input-event', (event, input) => {
        const isF11 = input.key === 'F11' || input.code === 'F11';
        const isMacFullscreen = process.platform === 'darwin' && input.meta && input.control && input.key.toLowerCase() === 'f';

        // Chỉ toggle khi phím được nhấn (keyDown) và KHÔNG phải là lặp lại (isAutoRepeat)
        if ((isF11 || isMacFullscreen) && input.type === 'keyDown' && !input.isAutoRepeat) {
          secondaryDisplayWindow.setFullScreen(!secondaryDisplayWindow.isFullScreen());
          event.preventDefault();
        }
      });

      // Load URL với hash route
      secondaryDisplayWindow.loadURL('http://localhost:6789/#/secondary-display');

      // Gửi dữ liệu sau khi load xong
      secondaryDisplayWindow.webContents.on('did-finish-load', () => {
        secondaryDisplayWindow.webContents.send('update-score-data', data);
      });

      // Cleanup khi đóng
      secondaryDisplayWindow.on('closed', () => {
        secondaryDisplayWindow = null;
      });

      log.info('Secondary display window opened');
      return { success: true, message: 'Window created' };
    } catch (error) {
      log.error('Secondary display open error:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('secondary-display:close', async () => {
    try {
      if (secondaryDisplayWindow) {
        secondaryDisplayWindow.close();
        secondaryDisplayWindow = null;
        log.info('Secondary display window closed');
        return { success: true };
      }
      return { success: false, message: 'Window does not exist' };
    } catch (error) {
      log.error('Secondary display close error:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('secondary-display:update', async (event, data) => {
    rememberSecondary(data);
    try {
      if (secondaryDisplayWindow) {
        secondaryDisplayWindow.webContents.send('update-score-data', data);
        return { success: true };
      }
      return { success: false, message: 'Window does not exist' };
    } catch (error) {
      log.error('Secondary display update error:', error);
      return { success: false, error: error.message };
    }
  });

  // Setup Auto-Updater
  function setupAutoUpdater() {
    if (IS_MAS) return;
    // Figma S4a: kiểm tra 3 giây sau khi mở và mỗi 6 giờ
    setTimeout(() => {
      log.info('Checking for updates...');
      runUpdateCheck();
    }, 3000);
    setInterval(runUpdateCheck, UPDATE_RECHECK_MS);

    autoUpdater.on('checking-for-update', () => setUpdateState({ status: 'checking', error: null }));

    autoUpdater.on('update-available', (info) => {
      log.info('Update available:', info);
      const size = (info.files || []).reduce((n, f) => n + (Number(f.size) || 0), 0) || null;
      setUpdateState({
        status: updateState.status === 'downloaded' && updateState.version === info.version ? 'downloaded' : 'available',
        version: info.version,
        releaseDate: info.releaseDate || null,
        releaseNotes: info.releaseNotes || null,
        notes: info.notes && typeof info.notes === 'object' ? info.notes : null,
        size,
        checkedAt: new Date().toISOString(),
        error: null,
      });
      // Giữ sự kiện cũ cho tương thích
      if (mainWindow) {
        mainWindow.webContents.send('update-available', {
          version: info.version,
          releaseDate: info.releaseDate,
          releaseNotes: info.releaseNotes,
          notes: info.notes || null,
          files: (info.files || []).map((f) => ({ url: f.url, size: (f.size / 1024 / 1024).toFixed(2) + ' MB' })),
        });
      }
    });

    autoUpdater.on('update-not-available', (info) => {
      log.info('Update not available:', info);
      setUpdateState({ status: 'latest', checkedAt: new Date().toISOString(), error: null });
      if (mainWindow) mainWindow.webContents.send('update-not-available', info);
    });

    autoUpdater.on('download-progress', (p) => {
      setUpdateState({
        status: 'downloading',
        percent: Math.round(p.percent || 0),
        transferred: p.transferred || 0,
        total: p.total || updateState.size || 0,
        bytesPerSecond: p.bytesPerSecond || 0,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      log.info('Update downloaded:', info);
      setUpdateState({ status: 'downloaded', version: info.version || updateState.version, percent: 100, error: null });
      if (mainWindow) mainWindow.webContents.send('update-downloaded', info);
    });

    autoUpdater.on('error', (error) => {
      log.error('Update error:', error);
      if (updateCancelToken && updateCancelToken.cancelled) return;
      setUpdateState({ status: 'error', error: { code: error.code || 'ERR_UPDATE', message: error.message }, checkedAt: new Date().toISOString() });
    });
  }

  // ===== Figma M17/M18: màn khởi động / không khởi động được =====
  const APP_URL = 'http://localhost:6789/';
  const STARTUP_TIMEOUT_MS = 20000;
  let bootTimer = null;
  let bootFailedAt = null;
  const escapeHtml = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const brandImg = (() => {
    const read = (f) => {
      try { return 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'app/assets/brand', f)).toString('base64'); } catch (e) { return ''; }
    };
    return { mark: read('digisports-mark.png'), word: read('digisports-wordmark-mask.png') };
  })();
  const logoHtml = (h) => `<div class="logo" style="height:${h}px"><img src="${brandImg.mark}" alt="" style="height:${h}px;width:${h}px">`
    + `<span class="word" role="img" aria-label="DigiSports" style="height:${Math.round(h * 0.7)}px;width:${Math.round(h * 3.4)}px;-webkit-mask-image:url(${brandImg.word})"></span></div>`;
  const STARTUP_CSS = `
    :root{--bg:#f7f9fc;--surface:#fff;--line:#e3e8f0;--text:#0b1b3f;--muted:#5b6b88;--subtle:#eef2f7;--primary:#1d4ed8;--ok:#16a34a;color-scheme:light}
    @media (prefers-color-scheme:dark){:root{--bg:#0b1324;--surface:#111b2e;--line:#22304a;--text:#e6ecf7;--muted:#93a1bb;--subtle:#1a2640;--primary:#3b82f6;--ok:#22c55e;color-scheme:dark}}
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:var(--bg);color:var(--text);font-family:'Be Vietnam Pro',system-ui,sans-serif}
    .logo{display:flex;align-items:center;gap:8px}.word{display:block;background:var(--text);-webkit-mask-size:100% 100%;-webkit-mask-repeat:no-repeat}
    .boot{display:flex;flex-direction:column;align-items:center;gap:24px}
    .steps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;font-size:13px}
    .steps li{display:flex;align-items:center;gap:10px;color:var(--muted)}
    .steps .n{width:20px;height:20px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:11px;background:var(--subtle);color:var(--muted)}
    .steps li.active{color:var(--text)}.steps li.active .n{background:var(--primary);color:#fff}
    .steps li.done{color:var(--text)}.steps li.done .n{background:var(--ok);color:#fff}
    .ver{font-family:ui-monospace,Menlo,monospace;font-size:12px;color:var(--muted)}
    .card{width:566px;max-width:calc(100vw - 32px);background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:36px 30px 28px}
    h1{font-size:22px;font-weight:600;margin:24px 0 12px}.lead{font-size:15px;line-height:1.5;margin:0 0 14px}
    ol.todo{list-style:none;margin:0 0 14px;padding:0;display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--muted)}
    ol.todo li{display:flex;align-items:center;gap:10px}ol.todo .n{width:20px;height:20px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:11px;background:var(--subtle)}
    pre{margin:0 0 14px;background:var(--subtle);border-radius:8px;padding:9px 12px;font-family:ui-monospace,Menlo,monospace;font-size:12px;white-space:pre-wrap;word-break:break-all}
    .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
    button{height:34px;padding:0 13px;border-radius:8px;border:1px solid var(--line);background:var(--surface);color:var(--text);font:500 13px inherit;font-family:inherit;cursor:pointer;display:inline-flex;align-items:center;gap:8px}
    button.primary{background:var(--primary);border-color:var(--primary);color:#fff}button:focus{outline:none}button:focus-visible{outline:2px solid var(--primary);outline-offset:2px}button.ghost{border-color:transparent;background:transparent}
    kbd{font-family:ui-monospace,Menlo,monospace;font-size:11px;border:1px solid currentColor;border-radius:4px;padding:0 5px;line-height:16px}
    .note{margin:14px 0 0;font-size:11px;color:var(--muted);line-height:1.5}`;
  const STEP_LABELS = ['Khởi động máy chủ nội bộ', 'Mở dữ liệu giải', 'Kiểm tra bản quyền'];
  const startupPage = ({ failed = false, cause = null, detail = '' } = {}) => {
    let body;
    if (failed) {
      const portBusy = cause && cause.code === 'EADDRINUSE';
      body = `<main class="card" data-startup="failed" role="alert">${logoHtml(30)}
        <h1>DigiSports chưa khởi động được</h1>
        <p class="lead">${portBusy
          ? 'Cổng 6789 đang bị một chương trình khác dùng. Thường là một cửa sổ DigiSports cũ chưa tắt hẳn.'
          : 'Máy chủ nội bộ chưa chạy được sau 20 giây. Có thể cổng 6789 đang bị chương trình khác dùng, hoặc file dữ liệu giải bị hỏng.'}</p>
        <ol class="todo">
          <li><span class="n">1</span>Tắt mọi cửa sổ DigiSports đang mở (kể cả ở khay hệ thống)</li>
          <li><span class="n">2</span>Bấm Thử lại</li>
          <li><span class="n">3</span>Vẫn lỗi: khởi động lại máy tính</li>
        </ol>
        <pre>${escapeHtml(detail)}</pre>
        <div class="row">
          <button class="primary" autofocus onclick="window.electron && window.electron.startupRetry()">Thử lại <kbd aria-hidden="true">Enter</kbd></button>
          <button onclick="window.electron && window.electron.startupOpenLogs()">Mở thư mục nhật ký</button>
          <button class="ghost" id="copy" onclick="window.electron && window.electron.startupCopyInfo();this.textContent='Đã sao chép'">Sao chép thông tin lỗi</button>
        </div>
        ${portBusy ? '' : '<p class="note">Nếu file dữ liệu bị hỏng: mở được phần mềm thì vào Đồng bộ &amp; sao lưu › Khôi phục từ tệp để dùng bản sao lưu gần nhất.</p>'}
      </main>
      <script>document.addEventListener('keydown',function(e){if(e.key==='Enter'&&document.activeElement.tagName!=='BUTTON'){window.electron&&window.electron.startupRetry();}});</script>`;
    } else {
      body = `<main class="boot" data-startup="loading" aria-live="polite">${logoHtml(42)}
        <ol class="steps">${STEP_LABELS.map((l, i) => `<li id="s${i + 1}" class="${i === 0 ? 'active' : ''}"><span class="n">${i + 1}</span>${l}</li>`).join('')}</ol>
        <div class="ver">Phiên bản ${escapeHtml(app.getVersion())}</div>
      </main>
      <script>window.__setStep=function(n){for(var i=1;i<=3;i++){var el=document.getElementById('s'+i);if(!el)continue;el.className=i<n?'done':i===n?'active':'';el.querySelector('.n').textContent=i<n?'✓':String(i);}};</script>`;
    }
    const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>DigiSports</title><style>${STARTUP_CSS}</style></head><body>${body}</body></html>`;
    return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
  };
  let lastStartupError = '';
  const httpOk = (u) => new Promise((resolve) => {
    const http = require('http');
    const req = http.get(u, { timeout: 1500 }, (res) => { res.resume(); resolve(res.statusCode < 500); });
    req.on('error', (e) => { lastStartupError = e.code || e.message; resolve(false); });
    req.on('timeout', () => { lastStartupError = 'timeout'; req.destroy(); resolve(false); });
  });
  const serverReady = () => httpOk(APP_URL);
  const startupDetail = () => {
    const c = global.__dsServerStartError;
    const head = c ? `${c.code}: 127.0.0.1:${c.port || 6789}` : `Cổng 6789: ${lastStartupError || 'không phản hồi'}`;
    const at = (bootFailedAt || new Date()).toLocaleTimeString('vi-VN', { hour12: false });
    return `${head} · ${at} · bản ${app.getVersion()}`;
  };
  const setStep = (n) => mainWindow && !mainWindow.isDestroyed()
    && mainWindow.webContents.executeJavaScript(`window.__setStep && window.__setStep(${n})`).catch(() => {});
  const showStartupFailed = () => {
    bootFailedAt = new Date();
    log.error('Startup failed: ' + (global.__dsServerStartError ? global.__dsServerStartError.message : lastStartupError));
    mainWindow.loadURL(startupPage({ failed: true, cause: global.__dsServerStartError, detail: startupDetail() }));
  };
  function bootMainWindow() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    clearTimeout(bootTimer);
    const started = Date.now();
    const timedOut = () => Date.now() - started > STARTUP_TIMEOUT_MS;
    mainWindow.loadURL(startupPage());
    const next = (fn) => { bootTimer = setTimeout(fn, 400); };
    // Bước 1: máy chủ nội bộ trả lời (cổng bận → báo lỗi ngay)
    const step1 = async () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (global.__dsServerStartError && global.__dsServerStartError.code === 'EADDRINUSE') return showStartupFailed();
      if (await serverReady()) { setStep(2); return next(step2); }
      if (timedOut()) return showStartupFailed();
      next(step1);
    };
    // Bước 2: mở dữ liệu giải (API đọc CSDL trả lời)
    const step2 = async () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (await httpOk(APP_URL + 'api/overview')) { setStep(3); return next(step3); }
      if (timedOut()) return showStartupFailed();
      next(step2);
    };
    // Bước 3: kiểm tra bản quyền (không chặn: lỗi bản quyền đã có màn License xử lý)
    const step3 = async () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      await httpOk(APP_URL + 'api/license/status');
      setStep(4);
      mainWindow.loadURL(APP_URL);
    };
    step1();
  }
  ipcMain.on('startup:retry', () => {
    if (global.__dsServerStartError) {
      global.__dsServerStartError = null;
      try { global.__dsServerListen && global.__dsServerListen(); } catch (e) { log.error(e); }
    }
    bootMainWindow();
  });
  ipcMain.on('startup:open-logs', () => {
    try { shell.openPath(path.dirname(log.transports.file.getFile().path)); } catch (e) { log.error(e); }
  });
  ipcMain.on('startup:copy-info', () => {
    const { clipboard } = require('electron');
    const c = global.__dsServerStartError;
    clipboard.writeText(`DigiSports ${app.getVersion()} · ${process.platform} ${process.arch}\nLỗi khởi động: ${c ? `${c.code} ${c.message}` : lastStartupError || 'không phản hồi'}\nThời điểm: ${(bootFailedAt || new Date()).toISOString()}`);
  });

  function createWindow() {
    // Thay đổi icon trên thanh Dock của macOS nếu đây là máy Mac
    if (process.platform === 'darwin') {
      const { nativeImage } = require('electron');
      const appIcon = nativeImage.createFromPath(path.join(__dirname, 'build/icons/256x256.png'));
      if (!appIcon.isEmpty()) {
        app.dock.setIcon(appIcon);
      }
    }

    mainWindow = new BrowserWindow({
      width: 1920,
      height: 1080,
      icon: path.join(__dirname, 'build/icons/256x256.png'), // Thêm icon cho Window chính (Taskbar Windows/Linux)
      autoHideMenuBar: true, // Ẩn hoàn toàn Menu Bar trên Windows (không hiện khi bấm ALT)
      simpleFullScreen: process.platform === 'darwin', // Use simple full screen for macOS to avoid flickering/animations
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      }
    });

    // Vô hiệu hóa tiếp tục Menu nếu vẫn lỡ bị kích hoạt
    mainWindow.setMenu(null);

    // Figma M17/M18: hiện màn khởi động ngay (thay cho cửa sổ trắng), chờ máy chủ nội bộ trả lời rồi mới tải app;
    // quá 20 giây thì hiện màn "Không khởi động được" kèm cách xử lý.
    bootMainWindow();
    // mainWindow.loadURL(url.format({
    //     pathname: path.join(__dirname, 'index.html'),
    //     protocol: 'file:',
    //     slashes: true
    // }));

    // Open the DevTools.
    // mainWindow.webContents.openDevTools();

    // Register shortcuts
    // mainWindow.webContents.on('before-input-event', (event, input) => {
    //   const isF11 = input.key === 'F11' || input.code === 'F11';
    //   const isMacFullscreen = process.platform === 'darwin' && input.meta && input.control && input.key.toLowerCase() === 'f';

    //   // Chỉ toggle khi phím được nhấn (keyDown) và KHÔNG phải là lặp lại (isAutoRepeat)
    //   if ((isF11 || isMacFullscreen) && input.type === 'keyDown' && !input.isAutoRepeat) {
    //     mainWindow.setFullScreen(!mainWindow.isFullScreen());
    //     event.preventDefault();
    //   }
    // });
    // Figma M19: đóng cửa sổ (nút X / Alt F4) khi bảng điểm đang đếm giờ → hỏi lại, nút an toàn "Ở lại" là mặc định.
    // Thoát bằng app.quit() (menu, e2e) đặt allowQuit trước nên không bị hỏi.
    // Figma M19: hộp "Thoát DigiSports?" vẽ trong app (nêu đúng việc đang dở); nếu trang không phản hồi trong 2 giây
    // (đang treo, chưa tải xong) thì dùng hộp thoại hệ thống như cũ.
    let closeAsking = false;
    const nativeCloseConfirm = () => {
      const choice = dialog.showMessageBoxSync(mainWindow, {
        type: 'warning',
        buttons: ['Ở lại', 'Thoát'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        title: 'DigiSports',
        message: closeGuard.items?.length > 1 ? 'Máy này đang có việc dở. Thoát phần mềm?' : closeGuard.title || 'Đang có trận chưa kết thúc. Thoát phần mềm?',
        detail: closeGuard.detail || 'Trận tạm dừng ở thao tác cuối cùng; mở lại phần mềm để thi đấu tiếp.',
      });
      return choice === 1;
    };
    const finishClose = (quit) => {
      closeAsking = false;
      if (quit && mainWindow && !mainWindow.isDestroyed()) {
        allowQuit = true;
        mainWindow.close();
      }
    };
    mainWindow.on('close', (e) => {
      if (allowQuit || !closeGuard || !closeGuard.active) return;
      e.preventDefault();
      if (closeAsking) return;
      closeAsking = true;
      let acked = false;
      const onAck = () => { acked = true; };
      ipcMain.once('app:close-ack', onAck);
      ipcMain.once('app:close-decision', (_ev, quit) => finishClose(quit));
      mainWindow.webContents.send('app:confirm-close', closeGuard);
      setTimeout(() => {
        if (acked || !closeAsking) return;
        ipcMain.removeListener('app:close-ack', onAck);
        ipcMain.removeAllListeners('app:close-decision');
        finishClose(nativeCloseConfirm());
      }, 2000);
    });

    // Emitted when the window is closed.
    mainWindow.on('closed', function () {
      // Dereference the window object, usually you would store windows
      // in an array if your app supports multi windows, this is the time
      // when you should delete the corresponding element.
      mainWindow = null;
    });
  }

  // License check function
  async function checkLicenseOnStartup() {
    try {
      // Đợi server khởi động (3 giây)
      await new Promise(resolve => setTimeout(resolve, 3000));

      const axios = require('axios');
      const response = await axios.get('http://localhost:6789/api/license/status');

      if (response.data && response.data.success) {
        const licenseData = response.data.data;

        if (licenseData.valid) {
          log.info(' License valid. Days remaining:', licenseData.daysRemaining);

          // Gửi thông tin license cho renderer process
          if (mainWindow) {
            mainWindow.webContents.send('license-status', {
              valid: true,
              data: licenseData
            });
          }
        } else {
          log.warn(' License invalid or expired. Require activation.');

          // Gửi thông báo cần kích hoạt
          if (mainWindow) {
            mainWindow.webContents.send('license-status', {
              valid: false,
              requireActivation: true,
              data: licenseData
            });
          }
        }
      }
    } catch (error) {
      log.error(' License check error:', error.message);

      // Gửi thông báo lỗi – không kèm valid: lỗi gọi API (server chưa sẵn sàng/bận) không có nghĩa là mất bản quyền,
      // renderer giữ trạng thái đang có (lúc khởi động vốn là chưa xác thực)
      if (mainWindow) {
        mainWindow.webContents.send('license-status', {
          error: error.message
        });
      }
    }
  }

  // This method will be called when Electron has finished
  // initialization and is ready to create browser windows.
  // Some APIs can only be used after this event occurs.
  app.on('ready', () => {
    // Ẩn Menu Bar mặc định (File | Edit | Window | Help...) của Electron
    Menu.setApplicationMenu(null);

    // Thay đổi cài đặt About Panel của OS (Ví dụ MacOS Menu App > About)
    app.setAboutPanelOptions({
      applicationName: 'DigiSports',
      applicationVersion: app.getVersion(),
      version: 'Production',
      copyright: 'Copyright (C) 2026 NhacVB - DigiSports.',
      credits: 'Phát triển bởi NhacVB',
      authors: ['NhacVB'],
      iconPath: path.join(__dirname, 'build/icons/256x256.png') // Sử dụng bản PNG đã được chuẩn hoá bởi icon-builder cho Mac
    });

    createWindow()
    setupAutoUpdater();
    checkLicenseOnStartup(); // Kiểm tra license khi khởi động
    setupServerWatchdog();    // Giám sát server 6789
  });

  app.whenReady().then(() => {
    // installExtension(REACT_DEVELOPER_TOOLS)
    //   .then((name) => console.log(`Added Extension:  ${name}`))
    //   .catch((err) => console.log('An error occurred: ', err));
    // globalShortcut.register('F2', () => {
    //   mainWindow.loadURL('http://localhost:6789/#/versus');
    // });
  });

  function startServer() {
    const subprocess = fork('./app.js'); // hoặc file Node.js của bạn

    subprocess.on('exit', (code, signal) => {
      console.log(` Node process exited with code ${code} and signal ${signal}. Restarting...`);
      setTimeout(startServer, 1000); // restart sau 1s
    });
  }


  // Quit when all windows are closed.
  app.on('window-all-closed', function () {
    // On OS X it is common for applications and their menu bar
    // to stay active until the user quits explicitly with Cmd + Q
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  // Setup Watchdog cho Server port 6789
  function setupServerWatchdog() {
    const net = require('net');
    const CHECK_INTERVAL = 10000; // 10 giây check 1 lần

    setInterval(() => {
      const socket = new net.Socket();
      socket.setTimeout(3000); // Timeout 3 giây

      socket.on('error', (err) => {
        log.error(`⚠️ Server watchdog: Cổng 6789 không phản hồi (${err.message}). Đang reload lại ứng dụng...`);
        // Đang ở màn khởi động / không khởi động được thì để màn đó tự xử lý
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.getURL().startsWith(APP_URL)) {
          mainWindow.reload();
        }
        socket.destroy();
      });

      socket.on('timeout', () => {
        log.warn('⚠️ Server watchdog: Cổng 6789 bị timeout. Đang reload...');
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.getURL().startsWith(APP_URL)) {
          mainWindow.reload();
        }
        socket.destroy();
      });

      socket.connect(6789, '127.0.0.1', () => {
        socket.end();
        socket.destroy();
      });
    }, CHECK_INTERVAL);
  }

  app.on('activate', function () {
    // On OS X it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (mainWindow === null) {
      createWindow();
    }
  });

  app.on("certificate-error", (event, webContents, url, error) => {
    console.log("CERT ERROR:", url, error);
  });

  // app.commandLine.appendSwitch("ignore-certificate-errors");

  // In this file you can include the rest of your app's specific main process
  // code. You can also put them in separate files and require them here.
}
