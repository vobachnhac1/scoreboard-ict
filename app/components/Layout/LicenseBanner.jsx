import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { Btn, cx } from '../ui';
import { cloudApi, fmtDateTime } from '../../common/cloudApi';
import { checkLicenseStatus } from '../../config/redux/controller/licenseSlice';

const WARN_DAYS = 3;

/**
 * Figma S3c: dải báo trên mọi màn quản lý khi bản quyền cần xác thực online.
 *  - Hết thời gian dùng ngoại tuyến (đỏ) · đồng hồ máy bị lùi (đỏ) · còn ≤ 3 ngày ngoại tuyến (vàng).
 * Màn License & gói đã có thông báo riêng nên không hiện ở đó.
 */
export default function LicenseBanner() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { valid, requireOnline, offlineReason } = useSelector((s) => s.license);
  const [off, setOff] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    cloudApi
      .status()
      .then((s) => setOff(s?.license ? s.offline || null : null))
      .catch(() => setOff(null));
  }, []);

  useEffect(() => {
    load();
  }, [load, location.pathname, valid, requireOnline]);

  const recheck = async () => {
    setBusy(true);
    try {
      await cloudApi.heartbeat().catch(() => null);
      await dispatch(checkLicenseStatus());
      load();
      window.dispatchEvent(new Event('cloud:refresh'));
    } finally {
      setBusy(false);
    }
  };

  if (location.pathname === '/license-activation') return null;

  const reason = requireOnline ? offlineReason || off?.reason : off?.requireOnline ? off.reason : null;
  let tone = null;
  let text = null;
  let action = null;

  if (reason === 'CLOCK_ROLLBACK') {
    tone = 'danger';
    text = t('ui.license.banner_clock', {
      when: off?.lastOnlineAt ? fmtDateTime(off.lastOnlineAt) : '—',
      defaultValue: 'Ngày giờ trên máy đang lùi so với lần xác thực trước ({{when}}). Chỉnh lại ngày giờ Windows rồi bấm Kiểm tra lại.',
    });
    action = (
      <Btn size="sm" onClick={recheck} loading={busy}>
        {t('ui.cloud.recheck', 'Kiểm tra lại')}
      </Btn>
    );
  } else if (reason) {
    tone = 'danger';
    text = t('ui.license.banner_offline', {
      days: off?.graceDays ?? 30,
      defaultValue:
        'Cần kết nối internet để xác thực bản quyền. Máy đã dùng ngoại tuyến {{days}} / {{days}} ngày. Các mục cần bản quyền tạm khoá cho tới khi xác thực lại; dữ liệu giải vẫn giữ nguyên.',
    });
    action = (
      <Btn size="sm" onClick={() => navigate('/license-activation')}>
        {t('ui.license.banner_fix', 'Xem cách khắc phục')}
      </Btn>
    );
  } else if (valid && off && off.daysLeft != null && off.graceDays > 0 && off.daysLeft <= WARN_DAYS) {
    tone = 'warning';
    text = t('ui.license.banner_offline_soon', {
      left: off.daysLeft,
      used: off.graceDays - off.daysLeft,
      days: off.graceDays,
      defaultValue: 'Máy đã dùng ngoại tuyến {{used}} / {{days}} ngày, còn {{left}} ngày. Kết nối internet để bản quyền được xác thực lại.',
    });
    action = (
      <Btn size="sm" onClick={recheck} loading={busy}>
        {t('ui.cloud.recheck', 'Kiểm tra lại')}
      </Btn>
    );
  }

  if (!tone) return null;
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      data-testid="license-banner"
      className={cx(
        'mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border-l-4 bg-ws-surface px-4 py-2.5 text-sm text-ws-text',
        tone === 'danger' ? 'border-status-danger' : 'border-status-warning'
      )}
    >
      <p className="min-w-[240px] flex-1">{text}</p>
      {action}
    </div>
  );
}
