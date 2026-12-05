import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import { SunIcon, MoonIcon, BellIcon, UserCircleIcon } from '@heroicons/react/24/outline';
import { message } from 'antd';
import { useTheme } from '../../contexts/ThemeContext';
import { StatusChip, cx } from '../ui';
import CloudNotifier from './CloudNotifier';
import { cloudApi, openCustomerPortal } from '../../common/cloudApi';
import { getPackageTier } from '../FeatureLock';
import { tierLabel } from '../../views/LicenseActivation/licenseUtils';
import { hasNewUpdate, useUpdateState } from '../../common/updateStore';

/** Figma N2 / N4: "Nhóm sân · 1 / 2 máy" (máy chủ nhóm) / "Nhóm sân · máy chủ Sân A" – chấm màu + chữ */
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
  let tone = chip.role === 'member' || chip.online >= chip.total ? 'success' : 'warning';
  let text = chip.role === 'host'
    ? t('ui.group.chip_host', 'Nhóm sân · {{online}} / {{total}} máy', { online: chip.online, total: chip.total })
    : t('ui.group.chip_member', 'Nhóm sân · máy chủ {{host}}', { host: chip.host });
  if (offline.length) {
    tone = 'warning';
    text = t('ui.sync.chip_offline', 'Mất kết nối {{label}} · {{count}} kết quả chờ gửi', { label: offline.map((p) => p.label).join(', '), count: pending });
  } else if (sync?.conflicts) {
    tone = 'danger';
    text = t('ui.sync.chip_conflict', '{{count}} trận cần đối chiếu', { count: sync.conflicts });
  } else if (lastOk.length) {
    text = `${text} · ${t('ui.sync.chip_synced', 'đồng bộ {{sec}} giây trước', { sec: Math.max(...lastOk) })}`;
  }
  return (
    <Link to="/management/court-group" title={chip.name} className="hover:underline">
      <StatusChip tone={tone}>{text}</StatusChip>
    </Link>
  );
};

/** Chuông: tin quản trị DigiSports gửi tới máy này (CloudNotifier hiện ngay khi có tin mới) */
const NotificationBell = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const upd = useUpdateState();
  const newUpdate = hasNewUpdate(upd);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState([]);
  const [unread, setUnread] = useState(0);
  const ref = useRef(null);

  const load = async () => {
    try {
      const all = await cloudApi.messages(false);
      if (Array.isArray(all)) {
        setList(all.slice(0, 10));
        setUnread(all.filter((m) => !m.read_at).length);
      }
    } catch (e) {
      /* không có phiên đám mây: chuông trống */
    }
  };

  useEffect(() => {
    load();
    const id = setInterval(load, 60000);
    window.addEventListener('cloud:refresh', load);
    return () => { clearInterval(id); window.removeEventListener('cloud:refresh', load); };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const label = t('ui.topbar.notifications', 'Thông báo');
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => { setOpen((o) => !o); if (!open) load(); }}
        aria-label={unread || newUpdate ? `${label} (${unread + (newUpdate ? 1 : 0)})` : label}
        title={label}
        aria-expanded={open}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-ws-muted hover:bg-ws-subtle hover:text-ws-text"
      >
        <BellIcon className="h-5 w-5" />
        {(unread > 0 || newUpdate) && (
          <span aria-hidden="true" data-testid="bell-dot" className={`absolute right-2 top-2 h-2 w-2 rounded-full ${unread > 0 ? 'bg-status-danger' : 'bg-status-info'}`} />
        )}
      </button>
      {open && (
        <div role="dialog" aria-label={label} className="absolute right-0 top-11 z-40 w-[360px] rounded-xl border border-ws-line bg-ws-surface p-2 shadow-lg">
          {/* Figma S4a: bản cập nhật mới cũng vào chuông (khi đang thi chỉ hiện chấm, không bật toast) */}
          {newUpdate && (
            <button
              type="button"
              onClick={() => { setOpen(false); navigate('/update-manager'); }}
              className="mb-1 flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left hover:bg-ws-subtle"
            >
              <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-status-info" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-ws-text">{t('ui.update.toast_title', 'Có bản cập nhật {{version}}', { version: upd.version })}</span>
                <span className="block text-sm text-ws-muted">
                  {upd.status === 'downloaded'
                    ? t('ui.update.toast_downloaded', 'Đã tải xong – cài ngay hoặc khi tắt phần mềm')
                    : upd.status === 'downloading'
                      ? t('ui.update.toast_downloading', 'Đang tải {{p}}%', { p: upd.percent || 0 })
                      : t('ui.update.toast_open', 'Mở Cập nhật phần mềm để xem có gì mới')}
                </span>
              </span>
            </button>
          )}
          {list.length === 0 && !newUpdate ? (
            <p className="px-3 py-6 text-center text-sm text-ws-muted">{t('ui.topbar.no_notifications', 'Chưa có thông báo nào')}</p>
          ) : list.length === 0 ? null : (
            <ul className="max-h-[360px] overflow-y-auto">
              {list.map((m) => (
                <li key={m.id} className="rounded-lg px-3 py-2 hover:bg-ws-subtle">
                  <div className="flex items-center gap-2">
                    {!m.read_at && <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-status-info" />}
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-ws-text">{m.title || t('ui.topbar.message_default', 'Thông báo từ DigiSports')}</span>
                  </div>
                  {m.body && <p className="mt-0.5 line-clamp-3 whitespace-pre-line text-sm text-ws-muted">{m.body}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

const pad = (n) => String(n).padStart(2, '0');
const parseDay = (s) => {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};
/** "28–30/11" · "28/11–02/12" · "28/11/2026" */
export const formatRange = (from, to) => {
  const a = parseDay(from);
  const b = parseDay(to);
  if (!a && !b) return '';
  if (a && b && a.toDateString() !== b.toDateString()) {
    if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return `${pad(a.getDate())}–${pad(b.getDate())}/${pad(b.getMonth() + 1)}`;
    return `${pad(a.getDate())}/${pad(a.getMonth() + 1)}–${pad(b.getDate())}/${pad(b.getMonth() + 1)}`;
  }
  const d = a || b;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};

const fmtDate = (d) => {
  try {
    return new Date(d).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch (e) {
    return '';
  }
};

/**
 * Thanh trên 48px (Figma TopBar) – không lặp tiêu đề trang.
 * Trái: giải đang mở. Phải: bản quyền, máy chủ, giờ, thông báo, sáng/tối, ngôn ngữ.
 */
const TopBar = ({ tournament }) => {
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
  const range = tournament ? formatRange(tournament.starts_at, tournament.ends_at) : '';
  const context = tournament?.name ? [tournament.name, range].filter(Boolean).join(' · ') : tournament ? t('ui.topbar.no_tournament', 'Chưa có giải') : '';
  const pkg = packageName ? `${t('ui.topbar.package', 'Gói')} ${tierLabel(t, getPackageTier(packageName))}` : t('ui.topbar.activated', 'Đã kích hoạt');

  const iconBtn = 'inline-flex h-9 w-9 items-center justify-center rounded-lg text-ws-muted hover:bg-ws-subtle hover:text-ws-text disabled:opacity-50';

  return (
    <header className="sticky top-0 z-20 -mx-12 flex min-h-[48px] flex-wrap items-center gap-x-5 gap-y-1 bg-ws-bg px-12 pb-1 pt-3">
      <p className="min-w-[200px] flex-1 truncate text-sm text-ws-muted" title={context}>
        {context}
      </p>

      <GroupChip />

      <Link to="/license-activation" title={t('ui.topbar.license_hint', 'Xem gói & license')} className="hover:underline">
        {activated ? (
          <StatusChip tone={daysRemaining != null && daysRemaining <= 7 ? 'warning' : 'success'}>
            {pkg}
            {expirationDate ? ` · ${t('ui.topbar.expires', 'hết hạn')} ${fmtDate(expirationDate)}` : ''}
          </StatusChip>
        ) : requireOnline ? (
          <StatusChip tone="warning">{t('ui.topbar.need_online', 'Cần internet để xác thực')}</StatusChip>
        ) : (
          <StatusChip tone="danger">{t('ui.topbar.not_activated', 'Chưa kích hoạt')}</StatusChip>
        )}
      </Link>

      <StatusChip tone={connected ? 'success' : 'danger'}>
        {connected ? t('ui.topbar.server_online', 'Máy chủ trực tuyến') : t('ui.topbar.server_offline', 'Mất kết nối máy chủ')}
      </StatusChip>

      <span className="hidden font-mono text-sm tabular-nums text-ws-muted sm:inline">{now.toLocaleTimeString('vi-VN', { hour12: false })}</span>

      <div className="flex items-center gap-1">
        {activated && (
          <button
            type="button"
            onClick={handlePortal}
            disabled={portalBusy}
            aria-label={t('ui.cloud.portal', 'Cổng khách hàng')}
            title={t('ui.cloud.portal', 'Cổng khách hàng')}
            className={iconBtn}
          >
            <UserCircleIcon className={cx('h-5 w-5', portalBusy && 'animate-pulse')} />
          </button>
        )}
        <NotificationBell />
        <CloudNotifier />
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? t('ui.topbar.light', 'Giao diện sáng') : t('ui.topbar.dark', 'Giao diện tối')}
          title={isDark ? t('ui.topbar.light', 'Giao diện sáng') : t('ui.topbar.dark', 'Giao diện tối')}
          className={iconBtn}
        >
          {isDark ? <MoonIcon className="h-5 w-5" /> : <SunIcon className="h-5 w-5" />}
        </button>
        <button
          type="button"
          onClick={() => dispatch({ type: 'SET_LANGUAGE', payload: nextLang })}
          aria-label={t('ui.topbar.language', 'Đổi ngôn ngữ')}
          title={t('ui.topbar.language', 'Đổi ngôn ngữ')}
          className="inline-flex h-9 min-w-[36px] items-center justify-center rounded-lg px-2 text-sm font-medium text-ws-text hover:bg-ws-subtle"
        >
          {language === 'EN' ? 'EN' : 'VI'}
        </button>
      </div>
    </header>
  );
};

export default TopBar;
