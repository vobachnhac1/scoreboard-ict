import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LockClosedIcon, ChevronDoubleLeftIcon, ChevronDoubleRightIcon } from '@heroicons/react/24/outline';
import logoApp from '../../assets/logo_nhacvb_light.png';

const cx = (...c) => c.filter(Boolean).join(' ');

/**
 * Menu trái chia nhóm theo quy trình tổ chức giải.
 * groups: [{ key, label, step?, items: [{ name, href, icon, locked?, lockLabel?, match?: string[] }] }]
 * Mục bị khoá vẫn hiển thị (kèm khoá) thay vì biến mất – bấm vào sẽ tới trang License.
 */
const Sidebar = ({ groups, collapsed = false, onToggle }) => {
  const { t } = useTranslation();
  const location = useLocation();

  const isActive = (item) => {
    const paths = [item.href, ...(item.match || [])];
    return paths.some((p) => (p === '/' ? location.pathname === '/' : location.pathname === p || location.pathname.startsWith(p + '/')));
  };

  return (
    <nav
      aria-label={t('ui.nav.aria', 'Điều hướng chính')}
      className={cx(
        'fixed left-0 top-0 z-30 flex h-screen flex-col bg-slate-900 text-slate-300 transition-[width] duration-200',
        collapsed ? 'w-[72px]' : 'w-[232px]'
      )}
    >
      <div className={cx('flex h-16 shrink-0 items-center gap-2.5 border-b border-white/10', collapsed ? 'justify-center px-2' : 'px-4')}>
        <img src={logoApp} alt="" className="h-9 w-9 shrink-0 object-contain" />
        {!collapsed && (
          <div className="min-w-0">
            <div className="truncate font-extrabold tracking-wide text-white">DIGISPORTS</div>
            <div className="truncate text-xs text-slate-400">{t('dashboard.competition_management')}</div>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto overflow-x-hidden px-2.5 py-2" style={{ scrollbarWidth: 'thin' }}>
        {groups.map((g) => (
          <div key={g.key} className="mb-1">
            {g.label &&
              (collapsed ? (
                <div className="mx-2 my-2 h-px bg-white/10" aria-hidden="true" />
              ) : (
                <div className="flex items-center gap-2 px-2 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {g.step && <span className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-700 text-[10px] text-slate-200">{g.step}</span>}
                  {g.label}
                </div>
              ))}
            <ul className="flex flex-col gap-0.5">
              {g.items.map((item) => {
                const active = isActive(item);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      to={item.locked ? '/license-activation' : item.href}
                      title={collapsed ? item.name : item.locked ? item.lockLabel : undefined}
                      aria-current={active ? 'page' : undefined}
                      className={cx(
                        'group flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors',
                        collapsed && 'justify-center px-0',
                        active ? 'bg-blue-900/80 font-semibold text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white',
                        item.locked && 'text-slate-500'
                      )}
                    >
                      {Icon && <Icon className={cx('h-[18px] w-[18px] shrink-0', active ? 'text-blue-300' : 'text-slate-400 group-hover:text-slate-200')} />}
                      {!collapsed && <span className="min-w-0 flex-1 truncate">{item.name}</span>}
                      {!collapsed && item.locked && (
                        <span className="flex items-center gap-1 text-[11px] text-slate-500">
                          <LockClosedIcon className="h-3.5 w-3.5" aria-hidden="true" />
                          {item.lockShort}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      {onToggle && (
        <div className="shrink-0 border-t border-white/10 p-2.5">
          <button
            type="button"
            onClick={onToggle}
            className={cx('flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-sm text-slate-400 hover:bg-white/5 hover:text-white', collapsed && 'justify-center px-0')}
            aria-label={collapsed ? t('common.expand', 'Mở rộng') : t('common.collapse', 'Thu gọn')}
          >
            {collapsed ? <ChevronDoubleRightIcon className="h-4 w-4" /> : <ChevronDoubleLeftIcon className="h-4 w-4" />}
            {!collapsed && t('common.collapse', 'Thu gọn')}
          </button>
        </div>
      )}
    </nav>
  );
};

export default Sidebar;
