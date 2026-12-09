import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Btn, Kbd, WsDialog, cx, ui } from '../ui';

/** Một cột phím tắt: tiêu đề + các dòng "việc · phím" */
const Column = ({ title, rows }) => (
  <section>
    <h3 className={cx('text-sm font-medium', ui.text)}>{title}</h3>
    <dl className="mt-1">
      {rows.map(([label, keys]) => (
        <div key={label} className="flex items-center justify-between gap-3 border-b border-ws-line py-2 text-sm last:border-b-0">
          <dt className={ui.text}>{label}</dt>
          <dd className="flex shrink-0 gap-1">
            {keys.map((k) => (
              <Kbd key={k}>{k}</Kbd>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  </section>
);

/**
 * Figma M13 – Bảng phím tắt. Mở bằng phím "?" ở mọi màn quản lý
 * (bỏ qua khi đang gõ trong ô nhập hoặc khi đang mở hộp thoại khác).
 */
export default function ShortcutsDialog() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement;
      const tag = (el?.tagName || '').toLowerCase();
      if (['input', 'textarea', 'select'].includes(tag) || el?.isContentEditable) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      setOpen(true);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('shortcuts:open', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('shortcuts:open', onOpen);
    };
  }, []);

  const close = () => setOpen(false);

  const manage = [
    [t('ui.shortcuts.open', 'Mở bảng phím tắt'), ['?']],
    [t('ui.shortcuts.search', 'Tìm trong danh sách'), ['/']],
    [t('ui.shortcuts.enter', 'Vào trận / lượt tiếp theo'), ['Enter']],
    [t('ui.shortcuts.save', 'Lưu (cấu hình, phân bổ)'), ['Ctrl+S']],
    [t('ui.shortcuts.print', 'In / xuất'), ['Ctrl+P']],
    [t('ui.shortcuts.close', 'Đóng hộp thoại'), ['Esc']],
  ];
  const board = [
    [t('ui.shortcuts.timer', 'Bắt đầu / tạm dừng'), ['Space']],
    [t('ui.shortcuts.f1', 'Kết nối giám định'), ['F1']],
    [t('ui.shortcuts.f2', 'Màn hình phụ'), ['F2']],
    [t('ui.shortcuts.f3', 'Cấu hình trận'), ['F3']],
    [t('ui.shortcuts.f4', 'Lịch sử'), ['F4']],
    [t('ui.shortcuts.f6', 'Danh sách trận'), ['F6']],
    [t('ui.shortcuts.f8', 'Đổi bộ phím'), ['F8']],
    [t('ui.shortcuts.undo', 'Hoàn tác'), ['Ctrl+Z']],
  ];

  return (
    <WsDialog
      open={open}
      onClose={close}
      width={866}
      title={t('ui.shortcuts.title', 'Phím tắt')}
      headerAction={
        <Btn size="sm" onClick={close}>
          {t('ui.common.close', 'Đóng')}
          <span aria-hidden="true">
            <Kbd>Esc</Kbd>
          </span>
        </Btn>
      }
    >
      <div className="grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2">
        <Column title={t('ui.shortcuts.manage', 'Màn quản lý')} rows={manage} />
        <Column title={t('ui.shortcuts.board', 'Bảng điểm · bộ phím Vovinam')} rows={board} />
      </div>
      <p className={cx('mt-4 text-xs', ui.muted)}>
        {t('ui.shortcuts.note', 'Phím giáp đỏ / giáp xanh thay đổi theo bộ phím (F8). Xem đủ trong Hướng dẫn › Phím tắt')}
      </p>
    </WsDialog>
  );
}
