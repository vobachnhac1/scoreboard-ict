/**
 * Figma S4: trạng thái cập nhật phần mềm dùng chung cho toàn app.
 * Nguồn là main process (electron.js → 'update:state'); ngoài Electron (trình duyệt dev) luôn là 'idle'.
 */
import { useEffect, useState } from 'react';

let state = { status: 'idle', currentVersion: null };
const subs = new Set();
let started = false;

const emit = (next) => {
  state = next || state;
  subs.forEach((fn) => fn(state));
};

function start() {
  if (started) return;
  started = true;
  const api = typeof window !== 'undefined' ? window.electron : null;
  if (!api?.getUpdateState) return;
  api.getUpdateState().then(emit).catch(() => {});
  if (api.onUpdateState) api.onUpdateState(emit);
}

export const getUpdateState = () => state;

export function useUpdateState() {
  const [s, setS] = useState(state);
  useEffect(() => {
    start();
    subs.add(setS);
    setS(state);
    return () => subs.delete(setS);
  }, []);
  return s;
}

/** Có bản mới mà người dùng chưa bỏ qua */
export const hasNewUpdate = (s) =>
  !!s && ['available', 'downloading', 'downloaded'].includes(s.status) && !!s.version && s.version !== s.skippedVersion;

export const updateApi = {
  check: () => window.electron?.checkForUpdates?.(),
  download: () => window.electron?.downloadUpdate?.(),
  cancel: () => window.electron?.cancelUpdateDownload?.(),
  skip: (v) => window.electron?.skipUpdateVersion?.(v),
  installNow: () => window.electron?.quitAndInstall?.(),
  installOnQuit: () => window.electron?.installUpdateOnQuit?.(),
};
