/**
 * HTTP client cho API thiết bị `/client/v1/*` (hợp đồng A1–A4).
 * Xác thực bằng `Authorization: Bearer <deviceToken>`.
 * 401 → xoá deviceToken, đánh dấu cần kích hoạt lại (KHÔNG xoá dữ liệu giải).
 */
const axios = require('axios');
const store = require('./session.store');
const { apiUrl, REQUEST_TIMEOUT_MS } = require('../../config/cloud');

class CloudApiError extends Error {
    constructor(message, { status = 0, code = null, data = null } = {}) {
        super(message);
        this.name = 'CloudApiError';
        this.status = status;
        this.code = code;
        this.data = data;
    }
}

const friendly = (err) => {
    const status = err.response?.status;
    let msg = err.response?.data?.message || err.response?.data?.error;
    if (Array.isArray(msg)) msg = msg.join(' ');
    if (status === 401 && err.response?.data?.code === 'LICENSE_REVOKED') return msg || 'Bản quyền đã bị thu hồi. Vui lòng liên hệ nhà cung cấp để được hỗ trợ.';
    if (status === 401) return 'Máy này chưa được xác thực với máy chủ (cần kích hoạt lại bản quyền).';
    if (status === 413) return msg || 'Bản sao lưu vượt quá dung lượng lưu trữ cho phép.';
    if (status >= 500) return 'Máy chủ đang gặp sự cố tạm thời. Vui lòng thử lại sau.';
    if (status) return msg || `Máy chủ trả lỗi ${status}.`;
    if (err.code === 'ECONNABORTED') return 'Hết thời gian chờ máy chủ phản hồi.';
    return 'Không kết nối được máy chủ. Vui lòng kiểm tra internet.';
};

function handleUnauthorized(err) {
    store.del('deviceToken');
    store.set('needReactivation', true);
    store.set('needReactivationAt', new Date().toISOString());
    // Lý do do máy chủ báo: LICENSE_REVOKED (bản quyền bị thu hồi) | DEVICE_REMOVED (máy bị gỡ/cấm) | không rõ
    const code = err?.response?.data?.code || null;
    if (code) store.set('needReactivationReason', code);
    else store.del('needReactivationReason');
    console.warn('[cloud] 401 từ máy chủ → đã xoá deviceToken, cần kích hoạt lại bản quyền.');
}

/**
 * Gọi API thiết bị.
 * @param {'GET'|'POST'|'PATCH'|'DELETE'} method
 * @param {string} path  vd '/heartbeat' (tự thêm tiền tố /client/v1)
 */
async function request(method, path, { data, timeout = REQUEST_TIMEOUT_MS } = {}) {
    const token = store.get('deviceToken');
    if (!token) {
        throw new CloudApiError('Máy này chưa có mã thiết bị (deviceToken). Cần kết nối internet và kích hoạt bản quyền.', {
            code: 'NO_TOKEN',
        });
    }
    try {
        const res = await axios({
            method,
            url: apiUrl(`/client/v1${path}`),
            data,
            timeout,
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        });
        return res.data;
    } catch (err) {
        const status = err.response?.status || 0;
        if (status === 401) handleUnauthorized(err);
        throw new CloudApiError(friendly(err), {
            status,
            code: status ? `HTTP_${status}` : err.code || 'NETWORK_ERROR',
            data: err.response?.data,
        });
    }
}

const isNetworkError = (err) => err instanceof CloudApiError && !err.status && err.code !== 'NO_TOKEN';

module.exports = { request, CloudApiError, isNetworkError, friendly };
