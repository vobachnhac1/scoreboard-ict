import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { Btn } from '../ui';
import { useSelector } from 'react-redux';
import { hasNewUpdate, useUpdateState } from '../../common/updateStore';
import { pickReleaseNotes } from '../../common/releaseNotes';

const DISMISS_KEY = 'ds.update.toastDismissed';

/**
 * Figma S4a: thông báo nhỏ góc phải khi có bản mới (kiểm tra 3 giây sau khi mở và mỗi 6 giờ).
 * Đang có trận thi (overview.resume) → không bật toast, chỉ còn chấm ở chuông.
 * Bấm × → không hiện lại cho bản đó trong phiên này.
 */
export default function UpdateToast() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const upd = useUpdateState();
  const language = useSelector((s) => s.language?.language);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY);
    } catch (e) {
      return null;
    }
  });
  const [matchLive, setMatchLive] = useState(null);
  const show = upd.status === 'available' && hasNewUpdate(upd) && dismissed !== upd.version && location.pathname !== '/update-manager';

  useEffect(() => {
    if (!show) return undefined;
    let alive = true;
    fetch('http://localhost:6789/api/overview')
      .then((r) => r.json())
      .then((j) => alive && setMatchLive(!!(j?.data || j)?.resume))
      .catch(() => alive && setMatchLive(false));
    return () => {
      alive = false;
    };
  }, [show, upd.version]);

  if (!show || matchLive !== false) return null;

  const dismiss = () => {
    setDismissed(upd.version);
    try {
      sessionStorage.setItem(DISMISS_KEY, upd.version);
    } catch (e) {
      /* bỏ qua */
    }
  };
  // Dòng đầu của ghi chú theo ngôn ngữ giao diện (dòng đầu là câu tóm tắt)
  const note = pickReleaseNotes(upd, language)[0] || '';

  return (
    <div
      role="status"
      data-testid="update-toast"
      className="fixed right-6 top-[68px] z-40 flex w-[352px] items-center gap-3 border-l-4 border-status-info bg-ws-surface py-2.5 pl-4 pr-2 shadow-lg"
    >
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-status-info" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ws-text">{t('ui.update.toast_title', 'Có bản cập nhật {{version}}', { version: upd.version })}</p>
        <p className="truncate text-xs text-ws-muted">{note || t('ui.update.toast_open', 'Mở Cập nhật phần mềm để xem có gì mới')}</p>
      </div>
      <Btn
        size="sm"
        onClick={() => {
          dismiss();
          navigate('/update-manager');
        }}
      >
        {t('ui.update.toast_view', 'Xem')}
      </Btn>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('ui.common.close', 'Đóng')}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ws-muted hover:bg-ws-subtle hover:text-ws-text"
      >
        <XMarkIcon className="h-4 w-4" />
      </button>
    </div>
  );
}
