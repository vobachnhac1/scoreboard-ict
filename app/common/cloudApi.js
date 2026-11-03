/**
 * Gọi API đám mây của máy chủ nội bộ (/api/cloud) + tiện ích hiển thị.
 */
export const CLOUD_API = 'http://localhost:6789/api/cloud';

async function request(method, path, body) {
  let res;
  try {
    res = await fetch(`${CLOUD_API}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new Error('Không kết nối được máy chủ nội bộ của phần mềm.');
  }
  let json = null;
  try {
    json = await res.json();
  } catch (e) {
    json = null;
  }
  if (!res.ok || !json || json.success === false) {
    const err = new Error(json?.message || `Lỗi ${res.status}`);
    err.status = res.status;
    err.code = json?.code;
    err.needReactivation = json?.needReactivation;
    err.detail = json?.detail;
    throw err;
  }
  return json.data;
}

export const cloudApi = {
  status: () => request('GET', '/status'),
  heartbeat: () => request('POST', '/heartbeat'),
  listBackups: () => request('GET', '/backups'),
  createBackup: (label) => request('POST', '/backups', { label }),
  restoreBackup: (id) => request('POST', `/backups/${encodeURIComponent(id)}/restore`),
  portalLink: () => request('POST', '/portal-link'),
  messages: (unread = true) => request('GET', `/messages${unread ? '?unread=1' : ''}`),
  markRead: (id) => request('POST', `/messages/${encodeURIComponent(id)}/read`),
  // Giải trực tuyến
  onlineEvents: () => request('GET', '/events'),
  onlineLocal: () => request('GET', '/events/local'),
  onlinePreview: (id, court) => request('GET', `/events/${encodeURIComponent(id)}/preview${court ? `?court=${court}` : ''}`),
  onlineImport: (id, courtNo, divisionIds) => request('POST', `/events/${encodeURIComponent(id)}/import`, { courtNo, divisionIds }),
  onlinePreviewFile: (text) => request('POST', '/events/preview-file', { text }),
  onlineImportFile: (text, divisionIds) => request('POST', '/events/import-file', { text, divisionIds }),
};

/** Mở cổng khách hàng: lấy link đăng nhập một lần rồi mở bằng trình duyệt mặc định */
export async function openCustomerPortal() {
  const { url } = await cloudApi.portalLink();
  if (window.electron?.openExternal) {
    const r = await window.electron.openExternal(url);
    if (r && r.success === false) throw new Error(r.error || 'Không mở được trình duyệt');
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return url;
}

export const fmtBytes = (n) => {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  if (v < 1024 * 1024 * 1024) return `${(v / 1024 / 1024).toFixed(1)} MB`;
  return `${(v / 1024 / 1024 / 1024).toFixed(2)} GB`;
};

export const fmtDateTime = (d) => {
  if (!d) return '—';
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? '—' : t.toLocaleString('vi-VN', { hour12: false });
};
