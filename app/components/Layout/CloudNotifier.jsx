import React, { useEffect, useRef } from 'react';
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
            // Giữ xuống dòng của nội dung quản trị gửi
            description: <span style={{ whiteSpace: 'pre-line' }}>{m.body || ''}</span>,
            duration: 0,
            placement: 'topRight',
            onClose: () => {
              cloudApi.markRead(m.id).catch(() => {});
            },
          });
        });
    };
    // Màn License vừa gửi heartbeat ("Làm mới") → hỏi ngay và hỏi lại sau ít giây (lệnh được xử lý nền)
    const timers = [];
    const pollSoon = () => {
      poll();
      timers.push(setTimeout(poll, 2500));
    };
    poll();
    const id = setInterval(poll, POLL_MS);
    window.addEventListener('focus', poll);
    window.addEventListener('cloud:refresh', pollSoon);
    return () => {
      alive = false;
      clearInterval(id);
      timers.forEach(clearTimeout);
      window.removeEventListener('focus', poll);
      window.removeEventListener('cloud:refresh', pollSoon);
    };
  }, []);

  return null;
};

export default CloudNotifier;
