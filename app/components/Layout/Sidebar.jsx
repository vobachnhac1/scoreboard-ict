import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LockClosedIcon, ChevronDoubleLeftIcon, ChevronDoubleRightIcon } from '@heroicons/react/24/outline';
import brandMark from '../../assets/brand/digisports-mark.png';
import wordmarkMask from '../../assets/brand/digisports-wordmark-mask.png';

const cx = (...c) => c.filter(Boolean).join(' ');

/** Chữ "DigiSports" của logo: dùng làm mặt nạ, màu theo ws/text nên tự đổi navy / trắng theo sáng tối */
export const BrandWordmark = ({ className = 'h-[21px] w-[102px]' }) => (
  <span
    role="img"
    aria-label="DigiSports"
    className={cx('block shrink-0 bg-ws-text', className)}
    style={{
      WebkitMaskImage: `url(${wordmarkMask})`,
      maskImage: `url(${wordmarkMask})`,
      WebkitMaskSize: '100% 100%',
      maskSize: '100% 100%',
      WebkitMaskRepeat: 'no-repeat',
      maskRepeat: 'no-repeat',
    }}
  />
);

export const BrandMark = ({ className = 'h-8 w-8' }) => <img src={brandMark} alt="" className={cx('shrink-0 object-contain', className)} />;

/** Logo sản phẩm theo hệ logo ứng dụng: "DigiSports" nhỏ ở trên, tên công cụ "Bảng Điểm" màu xanh thương hiệu ở dưới */
export const BrandProduct = () => (
  <span className="flex flex-col gap-0.5">
    <BrandWordmark className="h-[13px] w-[63px]" />
    <span className="whitespace-nowrap text-lg font-extrabold leading-5 tracking-[-0.01em] text-[#0A5CFF] dark:text-[#38B6FF]">Bảng Điểm</span>
  </span>
);

/**
 * Thanh bên 260px chia theo quy trình (Figma Sidebar): Tổng quan · 1 Chuẩn bị giải · 2 Thi đấu · 3 Sau giải · Hệ thống.
 * groups: [{ key, label, step?, items: [{ name, href, icon, locked?, lockLabel?, isActive?: (location) => bool, match?: string[] }] }]
 * Mục bị khoá vẫn hiện kèm ổ khoá; bấm vào mở License & gói và nói rõ cần gói nào.
 */
const Sidebar = ({ groups, collapsed = false, onToggle, tournamentName }) => {
  const { t } = useTranslation();
  const location = useLocation();

  const isActive = (item) => {
    if (item.isActive) return item.isActive(location);
    const paths = [item.href, ...(item.match || [])];
    return paths.some((p) => (p === '/' ? location.pathname === '/' : location.pathname === p || location.pathname.startsWith(p + '/')));
  };

  return (
    <nav
      aria-label={t('ui.nav.aria', 'Điều hướng chính')}
      className={cx(
        'fixed left-0 top-0 z-30 flex h-screen flex-col border-r border-ws-line bg-ws-surface transition-[width] duration-200',
        collapsed ? 'w-[72px]' : 'w-[260px]'
      )}
    >
      <div className={cx('shrink-0 pb-5 pt-6', collapsed ? 'flex justify-center px-2' : 'pl-7 pr-4')}>
        <Link to="/" className="flex items-center gap-2.5" aria-label="DigiSports Bảng Điểm – Tổng quan">
          <BrandMark className="h-9 w-9" />
          {!collapsed && <BrandProduct />}
        </Link>
        {!collapsed && tournamentName && (
          <div className="mt-2 truncate text-xs font-medium leading-4 text-ws-muted" title={tournamentName}>
            {tournamentName}
          </div>
        )}
      </div>

      <div className={cx('flex-1 overflow-y-auto overflow-x-hidden pb-4', collapsed ? 'px-3' : 'px-4')} style={{ scrollbarWidth: 'thin' }}>
        {groups.map((g, gi) => (
          <div key={g.key} className={gi > 0 ? 'mt-3' : ''}>
            {g.label &&
              (collapsed ? (
                <div className="mx-2 my-2 h-px bg-ws-line" aria-hidden="true" />
              ) : (
                <div className="mb-1 text-xs font-medium leading-4 text-ws-muted">{g.step ? `${g.step} · ${g.label}` : g.label}</div>
              ))}
            <ul className="flex flex-col gap-1">
              {g.items.map((item) => {
                const active = isActive(item);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      to={item.locked ? '/license-activation' : item.href}
                      state={item.locked ? { lockedFrom: item.name } : undefined}
                      title={collapsed ? item.name : item.locked ? item.lockLabel : undefined}
                      aria-current={active ? 'page' : undefined}
                      className={cx(
                        'group flex h-10 items-center gap-3 rounded-lg px-3 text-sm leading-5 transition-colors',
                        collapsed && 'justify-center px-0',
                        active ? 'bg-ws-subtle font-medium text-ws-text' : 'text-ws-muted hover:bg-ws-subtle hover:text-ws-text'
                      )}
                    >
                      {Icon && <Icon className={cx('h-5 w-5 shrink-0', active ? 'text-ws-text' : 'text-ws-muted group-hover:text-ws-text')} aria-hidden="true" />}
                      {!collapsed && <span className="min-w-0 flex-1 truncate">{item.name}</span>}
                      {!collapsed && item.locked && <LockClosedIcon className="h-4 w-4 shrink-0 text-ws-muted" aria-label={item.lockLabel} />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      {onToggle && (
        <div className="shrink-0 border-t border-ws-line p-3">
          <button
            type="button"
            onClick={onToggle}
            className={cx('flex h-9 w-full items-center gap-2 rounded-lg px-3 text-xs font-medium text-ws-muted hover:bg-ws-subtle hover:text-ws-text', collapsed && 'justify-center px-0')}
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
