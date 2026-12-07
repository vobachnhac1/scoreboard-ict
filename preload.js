const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  // true khi chạy bản Mac App Store (sandbox, cập nhật qua App Store)
  isMas: process.mas === true,
  // File system APIs
  openFolder: () => ipcRenderer.invoke('dialog:openFolder'),
  getFiles: (folderPath) => ipcRenderer.invoke('folder:getFiles', folderPath),
  // Xuất PDF trang đang in (Kết quả & In)
  printToPdf: (opt) => ipcRenderer.invoke('print:pdf', opt),

  // Auto-update APIs
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  downloadUpdate: () => ipcRenderer.invoke('download-update'),
  quitAndInstall: () => ipcRenderer.invoke('quit-and-install'),
  getCurrentVersion: () => ipcRenderer.invoke('get-current-version'),
  // Figma S4: trạng thái cập nhật dùng chung (toast, chấm chuông, màn Cập nhật)
  getUpdateState: () => ipcRenderer.invoke('update:get-state'),
  cancelUpdateDownload: () => ipcRenderer.invoke('update:cancel-download'),
  skipUpdateVersion: (version) => ipcRenderer.invoke('update:skip-version', version),
  installUpdateOnQuit: () => ipcRenderer.invoke('update:install-on-quit'),
  onUpdateState: (callback) => {
    const fn = (event, state) => callback(state);
    ipcRenderer.on('update:state', fn);
    return () => ipcRenderer.removeListener('update:state', fn);
  },

  // Update event listeners
  onUpdateAvailable: (callback) => {
    ipcRenderer.on('update-available', (event, info) => callback(info));
  },
  onUpdateNotAvailable: (callback) => {
    ipcRenderer.on('update-not-available', (event, info) => callback(info));
  },
  onDownloadProgress: (callback) => {
    ipcRenderer.on('download-progress', (event, progress) => callback(progress));
  },
  onUpdateDownloaded: (callback) => {
    ipcRenderer.on('update-downloaded', (event, info) => callback(info));
  },
  onUpdateError: (callback) => {
    ipcRenderer.on('update-error', (event, error) => callback(error));
  },

  // Cleanup listeners
  removeUpdateListeners: () => {
    ipcRenderer.removeAllListeners('update-available');
    ipcRenderer.removeAllListeners('update-not-available');
    ipcRenderer.removeAllListeners('download-progress');
    ipcRenderer.removeAllListeners('update-downloaded');
    ipcRenderer.removeAllListeners('update-error');
  },

  // Mở liên kết ngoài bằng trình duyệt mặc định
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),

  // License APIs
  checkLicenseStatus: () => ipcRenderer.invoke('license:check-status'),
  activateLicense: (licenseKey) => ipcRenderer.invoke('license:activate', licenseKey),
  revokeDeviceLicense: () => ipcRenderer.invoke('license:revoke-device'),

  // License event listeners
  onLicenseStatus: (callback) => {
    ipcRenderer.on('license-status', (event, data) => callback(data));
  },
  removeLicenseListeners: () => {
    ipcRenderer.removeAllListeners('license-status');
  },

  // Figma M18: màn không khởi động được
  startupRetry: () => ipcRenderer.send('startup:retry'),
  startupOpenLogs: () => ipcRenderer.send('startup:open-logs'),
  startupCopyInfo: () => ipcRenderer.send('startup:copy-info'),

  // Figma M19: bảng điểm báo việc đang dở để hỏi lại khi đóng cửa sổ ({ active, title, detail } | null)
  setCloseGuard: (info) => ipcRenderer.send('app:close-guard', info || null),
  onConfirmClose: (callback) => {
    ipcRenderer.removeAllListeners('app:confirm-close');
    ipcRenderer.on('app:confirm-close', (event, info) => callback(info));
  },
  closeAck: () => ipcRenderer.send('app:close-ack'),
  closeDecision: (quit) => ipcRenderer.send('app:close-decision', !!quit),

  // Secondary Display APIs
  openSecondaryDisplay: (data) => ipcRenderer.invoke('secondary-display:open', data),
  closeSecondaryDisplay: () => ipcRenderer.invoke('secondary-display:close'),
  updateSecondaryDisplay: (data) => ipcRenderer.invoke('secondary-display:update', data),
  getSecondaryDisplayData: () => ipcRenderer.invoke('secondary-display:last'),

  // Secondary Display event listeners
  onUpdateScoreData: (callback) => {
    ipcRenderer.on('update-score-data', (event, data) => callback(data));
  },
  removeSecondaryDisplayListeners: () => {
    ipcRenderer.removeAllListeners('update-score-data');
  }
});
