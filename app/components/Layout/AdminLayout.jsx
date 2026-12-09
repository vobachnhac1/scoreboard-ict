import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useLocation } from 'react-router-dom';
import {
  HomeIcon,
  TrophyIcon,
  AdjustmentsHorizontalIcon,
  SignalIcon,
  QuestionMarkCircleIcon,
  ArrowDownTrayIcon,
  KeyIcon,
  ArrowPathIcon,
  InformationCircleIcon,
  QueueListIcon,
  ChartBarIcon,
} from '@heroicons/react/24/outline';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import ShortcutsDialog from './ShortcutsDialog';
import LicenseBanner from './LicenseBanner';
import UpdateToast from './UpdateToast';
import PageErrorBoundary from '../ErrorBoundary/PageErrorBoundary';
import { usePackageAccess, PACKAGE_TIERS } from '../FeatureLock';
import ErpScope from '../ui/ErpScope';
import { IS_MAS } from '../../common/storeBuild';

const COLLAPSE_KEY = 'ui.sidebarCollapsed';
const COMPETITION_PATH = '/management/general-setting/competition-management';

/** Giải đang mở (tên, ngày) cho thanh bên & thanh trên – hỏi lại khi đổi trang và mỗi 30 giây */
const useTournament = (pathname) => {
  const [tournament, setTournament] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch('http://localhost:6789/api/overview')
        .then((r) => r.json())
        .then((d) => alive && d?.data?.tournament && setTournament(d.data.tournament))
        .catch(() => {});
    load();
    const id = setInterval(load, 30000);
    window.addEventListener('overview:refresh', load);
    return () => { alive = false; clearInterval(id); window.removeEventListener('overview:refresh', load); };
  }, [pathname]);
  return tournament;
};

/**
 * Khung ứng dụng cho các màn quản lý.
 * Menu được sắp theo quy trình tổ chức giải:
 *   1. Chuẩn bị giải  → License, Cấu hình thi đấu, Giải & nội dung (nhập Excel, trọng tài)
 *   2. Thi đấu        → Kết nối giám định (rồi vào trận từ danh sách trận)
 *   3. Sau giải       → Đồng bộ & sao lưu
 *   Hệ thống          → Cập nhật, Hướng dẫn, Giới thiệu
 */
const AdminLayout = ({ children }) => {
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
  const tournament = useTournament(location.pathname);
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
          href: COMPETITION_PATH,
          icon: TrophyIcon,
          isActive: (loc) =>
            (loc.pathname === COMPETITION_PATH && !/[?&]view=bracket/.test(loc.search)) ||
            ['/management/competition-data/', '/management/competition-data-other/', '/management/court-split', '/management/court-group'].some((p) => loc.pathname.startsWith(p)),
          ...lockAct,
        },
        {
          name: t('ui.nav.draw', 'Bốc thăm'),
          href: '/management/draw',
          icon: QueueListIcon,
          isActive: (loc) => loc.pathname.startsWith('/management/draw') || (loc.pathname === COMPETITION_PATH && /[?&]view=bracket/.test(loc.search)),
          ...lockAct,
        },
      ],
    },
    {
      key: 'compete',
      step: 2,
      label: t('ui.nav.group_compete', 'Thi đấu'),
      items: [{ name: t('ui.nav.connect', 'Kết nối giám định'), href: '/management/connect', icon: SignalIcon, ...lockAct }],
    },
    {
      key: 'after',
      step: 3,
      label: t('ui.nav.group_after', 'Sau giải'),
      items: [
        { name: t('ui.nav.results', 'Kết quả & In'), href: '/management/results', icon: ChartBarIcon, ...lockAct },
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
        ...(IS_MAS ? [] : [{ name: t('ui.nav.update', 'Cập nhật phần mềm'), href: '/update-manager', icon: ArrowDownTrayIcon }]),
        { name: t('ui.nav.guide', 'Hướng dẫn'), href: '/user-guide', icon: QuestionMarkCircleIcon },
        { name: t('ui.nav.about', 'Giới thiệu & liên hệ'), href: '/about-us', icon: InformationCircleIcon },
      ],
    },
  ];

  // Tên màn hiện tại (cho trang lỗi M16)
  const pageName = groups
    .flatMap((g) => g.items)
    .find((it) => (it.isActive ? it.isActive(location) : it.href === '/' ? location.pathname === '/' : location.pathname.startsWith(it.href.split('?')[0])))?.name;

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

  // Chuẩn ERP: token antd + kích thước bộ thành phần chỉ áp trong khung quản lý (bảng điểm không đổi)
  return (
    <ErpScope>
    <div className="h-screen overflow-hidden bg-ws-bg font-sans text-ws-text">
      <Sidebar groups={groups} collapsed={collapsed} onToggle={toggle} tournamentName={tournament?.name} />
      <div className={`h-screen overflow-auto transition-[margin] duration-200 ${collapsed ? 'ml-[72px]' : 'ml-[260px]'}`}>
        <main className="flex min-h-full flex-col px-12 pb-8">
          <TopBar tournament={tournament} />
          <div className="mt-6 flex min-h-0 flex-1 flex-col">
            <LicenseBanner />
            <PageErrorBoundary resetKey={location.pathname} pageName={pageName}>{children}</PageErrorBoundary>
          </div>
        </main>
        <ShortcutsDialog />
        <UpdateToast />
      </div>
    </div>
    </ErpScope>
  );
};

export default AdminLayout;
