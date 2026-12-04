import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import { SunIcon, MoonIcon, UserCircleIcon } from '@heroicons/react/24/outline';
import { message } from 'antd';
import { useTheme } from '../../contexts/ThemeContext';
import { Pill } from '../ui';
import CloudNotifier from './CloudNotifier';
import { openCustomerPortal } from '../../common/cloudApi';

/** Figma N2 / N4: chip trên thanh đầu "Nhóm sân · 1 / 2 máy" (máy chủ nhóm) / "Sân B · nhóm của Sân A" */
const GroupChip = () => {
  const { t } = useTranslation();
  const [chip, setChip] = useState(null);
  const [sync, setSync] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => {
      fetch('http://localhost:6789/api/court/group/chip')
        .then((r) => r.json())
        .then((d) => alive && setChip(d?.data || null))
        .catch(() => alive && setChip(null));
      // N5: trạng thái đồng bộ – mất kết nối / kết quả chờ gửi / trận cần đối chiếu
      fetch('http://localhost:6789/api/court/sync/status')
        .then((r) => r.json())
        .then((d) => alive && setSync(d?.data || null))
        .catch(() => alive && setSync(null));
    };
    load();
    const id = setInterval(load, 5000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  if (!chip) return null;
  const peers = sync?.in_group ? sync.peers || [] : [];
  const offline = peers.filter((p) => !p.online && p.offline_since);
  const pending = peers.reduce((n, p) => n + (p.pending || 0), 0);
  const lastOk = peers.filter((p) => p.online && p.last_ok_sec != null).map((p) => p.last_ok_sec);
  let tone = chip.role === 'member' || chip.online >= chip.total ? 'green' : 'amber';
  let text = chip.role === 'host'
    ? t('ui.group.chip_host', 'Nhóm sân · {{online}} / {{total}} máy', { online: chip.online, total: chip.total })
    : t('ui.group.chip_member', 'Nhóm sân · máy chủ {{host}}', { host: chip.host });
  if (offline.length) {
    tone = 'amber';
    text = t('ui.sync.chip_offline', 'Mất kết nối {{label}} · {{count}} kết quả chờ gửi', { label: offline.map((p) => p.label).join(', '), count: pending });
  } else if (sync?.conflicts) {
    tone = 'red';
    text = t('ui.sync.chip_conflict', '{{count}} trận cần đối chiếu', { count: sync.conflicts });
  } else if (lastOk.length) {
    text = `${text} · ${t('ui.sync.chip_synced', 'đồng bộ {{sec}} giây trước', { sec: Math.max(...lastOk) })}`;
  }
  return (
    <Link to="/management/court-group" title={chip.name}>
      <Pill tone={tone} dot>{text}</Pill>
    </Link>
  );
};

const fmtDate = (d) => {
  try {
    return new Date(d).toLocaleDateString('vi-VN');
  } catch (e) {
    return '';
  }
};

/** Thanh trên cùng: tiêu đề trang + license + máy chủ + đồng hồ + giao diện + ngôn ngữ */
const TopBar = ({ title }) => {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const { isDark, toggleTheme } = useTheme();
  const { language } = useSelector((s) => s.language);
  const connected = useSelector((s) => s.socket?.connected);
  const { valid, revoked, packageName, expirationDate, daysRemaining, requireOnline } = useSelector((s) => s.license);
  const activated = valid && !revoked;
  const [portalBusy, setPortalBusy] = useState(false);

  const handlePortal = async () => {
    setPortalBusy(true);
    try {
      await openCustomerPortal();
    } catch (e) {
      message.error(e.message);
    } finally {
      setPortalBusy(false);
    }
  };

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const nextLang = language === 'EN' ? 'VI' : 'EN';

  return (
    <header className="sticky top-0 z-20 flex min-h-[56px] flex-wrap items-center gap-2.5 border-b border-slate-200 bg-white/95 px-5 py-2 backdrop-blur dark:border-slate-700 dark:bg-slate-800/95">
      <h1 className="min-w-[160px] flex-1 truncate text-[17px] font-bold text-slate-900 dark:text-slate-100">{title}</h1>

      <GroupChip />

      {activated ? (
        <Link to="/license-activation" title={t('ui.topbar.license_hint', 'Xem gói & license')}>
          <Pill tone={daysRemaining != null && daysRemaining <= 7 ? 'amber' : 'blue'}>
            {packageName ? `${t('ui.topbar.package', 'Gói')} ${packageName}` : t('ui.topbar.activated', 'Đã kích hoạt')}
            {expirationDate ? ` · ${t('ui.topbar.expires', 'hết hạn')} ${fmtDate(expirationDate)}` : ''}
          </Pill>
        </Link>
      ) : requireOnline ? (
        <Link to="/license-activation" title={t('ui.cloud.require_online', 'Cần kết nối internet để xác thực bản quyền')}>
          <Pill tone="amber" dot>
            {t('ui.topbar.need_online', 'Cần internet để xác thực')}
          </Pill>
        </Link>
      ) : (
        <Link to="/license-activation">
          <Pill tone="red" dot>
            {t('ui.topbar.not_activated', 'Chưa kích hoạt')}
          </Pill>
        </Link>
      )}

      {activated && (
        <button
          type="button"
          onClick={handlePortal}
          disabled={portalBusy}
          aria-label={t('ui.cloud.portal', 'Cổng khách hàng')}
          title={t('ui.cloud.portal', 'Cổng khách hàng')}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          <UserCircleIcon className={portalBusy ? 'h-4 w-4 animate-pulse' : 'h-4 w-4'} />
        </button>
      )}
      <CloudNotifier />

      <Pill tone={connected ? 'green' : 'red'} dot>
        {connected ? t('ui.topbar.server_online', 'Máy chủ trực tuyến') : t('ui.topbar.server_offline', 'Mất kết nối máy chủ')}
      </Pill>

      <span className="hidden w-[64px] text-right text-sm font-semibold tabular-nums text-slate-600 dark:text-slate-300 sm:inline">
        {now.toLocaleTimeString('vi-VN', { hour12: false })}
      </span>

      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? t('ui.topbar.light', 'Giao diện sáng') : t('ui.topbar.dark', 'Giao diện tối')}
        title={isDark ? t('ui.topbar.light', 'Giao diện sáng') : t('ui.topbar.dark', 'Giao diện tối')}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
      >
        {isDark ? <SunIcon className="h-4 w-4" /> : <MoonIcon className="h-4 w-4" />}
      </button>
      <button
        type="button"
        onClick={() => dispatch({ type: 'SET_LANGUAGE', payload: nextLang })}
        aria-label={t('ui.topbar.language', 'Đổi ngôn ngữ')}
        title={t('ui.topbar.language', 'Đổi ngôn ngữ')}
        className="inline-flex h-8 items-center rounded-lg border border-slate-200 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
      >
        {language === 'EN' ? 'EN' : 'VI'}
      </button>
    </header>
  );
};

export default TopBar;
