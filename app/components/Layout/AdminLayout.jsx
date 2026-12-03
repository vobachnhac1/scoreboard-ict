import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useLocation } from 'react-router-dom';
import {
  HomeIcon,
  TrophyIcon,
  AdjustmentsHorizontalIcon,
  LinkIcon,
  BookOpenIcon,
  ArrowUpCircleIcon,
  KeyIcon,
  ArrowPathIcon,
  InformationCircleIcon,
} from '@heroicons/react/24/outline';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import PageErrorBoundary from '../ErrorBoundary/PageErrorBoundary';
import { usePackageAccess, PACKAGE_TIERS } from '../FeatureLock';

const COLLAPSE_KEY = 'ui.sidebarCollapsed';

/**
 * Khung ứng dụng cho các màn quản lý.
 * Menu được sắp theo quy trình tổ chức giải:
 *   1. Chuẩn bị giải  → License, Cấu hình thi đấu, Giải & nội dung (nhập Excel, trọng tài)
 *   2. Thi đấu        → Kết nối giám định (rồi vào trận từ danh sách trận)
 *   3. Sau giải       → Đồng bộ & sao lưu
 *   Hệ thống          → Cập nhật, Hướng dẫn, Giới thiệu
 */
const AdminLayout = ({ children, title }) => {
  const { t } = useTranslation();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch (e) {
      return false;
    }
  });
  const { valid, revoked } = useSelector((state) => state.license);
  const { hasAccess } = usePackageAccess();
  const activated = valid && !revoked;

  const needActivation = !activated;
  const lockAct = { locked: needActivation, lockShort: t('ui.nav.lock_activate', 'Kích hoạt'), lockLabel: t('ui.nav.lock_activate_hint', 'Cần kích hoạt license') };
  const syncLocked = needActivation || !hasAccess(PACKAGE_TIERS.ENTERPRISE, '/management/data-sync');

  const groups = [
    {
      key: 'home',
      items: [{ name: t('ui.nav.overview', 'Tổng quan'), href: '/', icon: HomeIcon }],
    },
    {
      key: 'prepare',
      step: 1,
      label: t('ui.nav.group_prepare', 'Chuẩn bị giải'),
      items: [
        { name: t('ui.nav.license', 'License & gói'), href: '/license-activation', icon: KeyIcon },
        { name: t('ui.nav.config', 'Cấu hình thi đấu'), href: '/management/general-setting/config-system', icon: AdjustmentsHorizontalIcon, ...lockAct },
        {
          name: t('ui.nav.competition', 'Giải & nội dung'),
          href: '/management/general-setting/competition-management',
          match: ['/management/competition-data', '/management/competition-data-other'],
          icon: TrophyIcon,
          ...lockAct,
        },
      ],
    },
    {
      key: 'compete',
      step: 2,
      label: t('ui.nav.group_compete', 'Thi đấu'),
      items: [{ name: t('ui.nav.connect', 'Kết nối giám định'), href: '/management/connect', icon: LinkIcon, ...lockAct }],
    },
    {
      key: 'after',
      step: 3,
      label: t('ui.nav.group_after', 'Sau giải'),
      items: [
        {
          name: t('ui.nav.sync', 'Đồng bộ & sao lưu'),
          href: '/management/data-sync',
          icon: ArrowPathIcon,
          locked: syncLocked,
          lockShort: needActivation ? t('ui.nav.lock_activate', 'Kích hoạt') : t('ui.nav.lock_enterprise', 'Gói DN'),
          lockLabel: needActivation ? t('ui.nav.lock_activate_hint', 'Cần kích hoạt license') : t('ui.nav.lock_enterprise_hint', 'Cần gói Doanh nghiệp'),
        },
      ],
    },
    {
      key: 'system',
      label: t('ui.nav.group_system', 'Hệ thống'),
      items: [
        { name: t('ui.nav.update', 'Cập nhật phần mềm'), href: '/update-manager', icon: ArrowUpCircleIcon },
        { name: t('ui.nav.guide', 'Hướng dẫn'), href: '/user-guide', icon: BookOpenIcon },
        { name: t('ui.nav.about', 'Giới thiệu & liên hệ'), href: '/about-us', icon: InformationCircleIcon },
      ],
    },
  ];

  // Tiêu đề thanh trên cùng: lấy theo mục menu đang mở (nếu trang không truyền)
  const matchItem = groups
    .flatMap((g) => g.items)
    .find((it) => [it.href, ...(it.match || [])].some((p) => (p === '/' ? location.pathname === '/' : location.pathname === p || location.pathname.startsWith(p + '/'))));
  const pageTitle = title || matchItem?.name || 'DigiSports';

  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch (e) {
        /* bỏ qua */
      }
      return !c;
    });
  };

  return (
    <div className="h-screen overflow-hidden bg-surface font-sans text-slate-900 dark:bg-slate-900 dark:text-slate-100">
      <Sidebar groups={groups} collapsed={collapsed} onToggle={toggle} />
      <div className={`flex h-screen flex-col overflow-hidden transition-[margin] duration-200 ${collapsed ? 'ml-[72px]' : 'ml-[232px]'}`}>
        <TopBar title={pageTitle} />
        <main className="flex-1 overflow-auto p-5">
          <PageErrorBoundary resetKey={location.pathname}>{children}</PageErrorBoundary>
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;
