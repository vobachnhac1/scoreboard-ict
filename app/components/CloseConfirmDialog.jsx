import React, { useEffect, useState } from 'react';
import { Btn, Kbd, WsDialog, cx, ui } from './ui';

/**
 * Figma M19 – Thoát khi đang có trận. Tiến trình chính hỏi khi người dùng bấm nút đóng cửa sổ (hoặc Alt F4)
 * lúc bảng điểm còn việc dở; hộp nêu đúng việc đang dở, nút an toàn "Ở lại" là nút chính.
 * Màn đang mở có thể đăng ký window.__dsCloseItems() → [{ title, note }] để mô tả chi tiết.
 */
export default function CloseConfirmDialog() {
  const [info, setInfo] = useState(null);

  useEffect(() => {
    if (!window.electron?.onConfirmClose) return undefined;
    window.electron.onConfirmClose((guard) => {
      window.electron.closeAck?.();
      let items = [];
      try {
        items = (window.__dsCloseItems && window.__dsCloseItems()) || [];
      } catch (e) {
        items = [];
      }
      if (!items.length && guard?.detail) items = [{ title: guard.title || 'Đang có trận chưa kết thúc', note: guard.detail }];
      setInfo({ items });
    });
    return undefined;
  }, []);

  const decide = (quit) => {
    setInfo(null);
    window.electron?.closeDecision?.(quit);
  };

  return (
    <WsDialog
      open={!!info}
      onClose={() => decide(false)}
      width={500}
      title={<span className="text-status-danger">Thoát DigiSports?</span>}
      description={
        <span className={cx('text-base', ui.muted)}>
          Máy này đang có việc dở. Thoát vẫn giữ dữ liệu, nhưng sân sẽ dừng cho tới khi mở lại.
        </span>
      }
      footer={
        <>
          <Btn variant="danger-outline" onClick={() => decide(true)}>
            Thoát
          </Btn>
          <Btn variant="primary" autoFocus onClick={() => decide(false)}>
            Ở lại
            <span aria-hidden="true">
              <Kbd className="border-ws-on-primary text-ws-on-primary">Esc</Kbd>
            </span>
          </Btn>
        </>
      }
    >
      {info?.items?.length > 0 && (
        <ul className="border-t border-ws-line">
          {info.items.map((it, i) => (
            <li key={i} className="border-b border-ws-line py-2.5 last:border-b-0">
              <div className={cx('text-sm', ui.text)}>{it.title}</div>
              {it.note && <div className={cx('mt-0.5 text-xs', ui.muted)}>{it.note}</div>}
            </li>
          ))}
        </ul>
      )}
    </WsDialog>
  );
}
