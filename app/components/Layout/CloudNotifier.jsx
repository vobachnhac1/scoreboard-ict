import { useEffect, useRef } from 'react';
import { notification } from 'antd';
import { cloudApi } from '../../common/cloudApi';

const POLL_MS = 60 * 1000;

/**
 * Hiện thông báo (lệnh MESSAGE) do quản trị DigiSports gửi tới máy này.
 * Máy chủ nội bộ nhận qua heartbeat và lưu hàng đợi; ở đây hỏi định kỳ & khi cửa sổ được focus.
 * Đóng thông báo = đánh dấu đã đọc.
 */
const CloudNotifier = () => {
  const shown = useRef(new Set());

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      let list = [];
      try {
        list = await cloudApi.messages(true);
      } catch (e) {
        return;
      }
      if (!alive || !Array.isArray(list)) return;
      list
        .slice()
        .reverse()
        .forEach((m) => {
          if (shown.current.has(m.id)) return;
          shown.current.add(m.id);
          notification.info({
            key: `cloud-msg-${m.id}`,
            message: m.title || 'Thông báo từ DigiSports',
            description: m.body || '',
            duration: 0,
            placement: 'topRight',
            onClose: () => {
              cloudApi.markRead(m.id).catch(() => {});
            },
          });
        });
    };
    poll();
    const id = setInterval(poll, POLL_MS);
    window.addEventListener('focus', poll);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener('focus', poll);
    };
  }, []);

  return null;
};

export default CloudNotifier;
