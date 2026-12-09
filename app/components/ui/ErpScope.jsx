/**
 * Chuẩn ERP cho KHU QUẢN LÝ (mọi màn nằm trong AdminLayout / ErrorShell).
 * Đồng bộ với 2 web quản trị (2026-quanly-banquyen-admin): cỡ chữ 14, control 32/40/24,
 * bo góc 6 (nút, ô nhập) / 8 (thẻ, modal) / 4 (tag), nút không bóng – không dạng viên thuốc,
 * bảng header 13/600, ô 10/12.
 *
 * Chỉ áp trong khu quản lý – bảng điểm (toàn màn hình, chữ lớn, nền tối) KHÔNG đổi:
 *  - ConfigProvider lồng (token antd) – context đi qua cả portal (Modal, Dropdown, Popconfirm…);
 *  - lớp `erp` trên <html> khi khung quản lý đang hiển thị → CSS trong app/styles/erp.css
 *    (modal/dialog vẽ qua portal ra <body> vẫn nhận được);
 *  - ErpContext để bộ thành phần app/components/ui chọn kích thước ERP (Btn, IconBtn…).
 */
import React, { createContext, useContext, useEffect } from 'react';
import { ConfigProvider, theme as antdTheme } from 'antd';
import { useTheme } from '../../contexts/ThemeContext';
import '../../styles/erp.css';

export const ErpContext = createContext(false);
/** true khi đang ở trong khu quản lý (chuẩn ERP) */
export const useErp = () => useContext(ErpContext);

const FONT_FAMILY = '"Be Vietnam Pro", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const FONT_MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

// Chuẩn ERP: token dùng chung sáng / tối
const sharedToken = {
  fontFamily: FONT_FAMILY,
  fontFamilyCode: FONT_MONO,
  fontSize: 14,
  fontSizeSM: 12,
  fontSizeLG: 15,
  fontSizeHeading1: 24,
  fontSizeHeading2: 20,
  fontSizeHeading3: 18,
  fontSizeHeading4: 16,
  fontSizeHeading5: 14,
  lineHeight: 1.5715,
  borderRadius: 6,
  borderRadiusLG: 8,
  borderRadiusSM: 4,
  borderRadiusXS: 2,
  controlHeight: 32,
  controlHeightLG: 40,
  controlHeightSM: 24,
  wireframe: false,
};

const sharedComponents = {
  Button: { fontWeight: 500, primaryShadow: 'none', defaultShadow: 'none', dangerShadow: 'none', paddingInline: 14, paddingInlineSM: 8 },
  Input: { paddingInline: 10 },
  Select: { optionHeight: 32 },
  Card: { headerFontSize: 15, headerHeight: 48, paddingLG: 20 },
  Tabs: { titleFontSize: 14, horizontalItemPadding: '10px 0' },
  Table: {
    headerSplitColor: 'transparent',
    cellPaddingBlock: 10,
    cellPaddingInline: 12,
    cellPaddingBlockMD: 9,
    cellPaddingInlineMD: 12,
    cellPaddingBlockSM: 6,
    cellPaddingInlineSM: 8,
    cellFontSizeMD: 14,
    headerBorderRadius: 0,
  },
  Modal: { titleFontSize: 16, headerBg: 'transparent' },
  Drawer: { footerPaddingBlock: 12, footerPaddingInline: 20 },
  Form: { itemMarginBottom: 16, verticalLabelPadding: '0 0 4px', labelFontSize: 13 },
  Notification: { width: 360 },
  Pagination: { itemSize: 28 },
};

// Màu bám theo biến --ws-* (app/index.css) để antd khớp với bộ thành phần Tailwind
const light = {
  token: {
    ...sharedToken,
    colorPrimary: '#1847c2',
    colorInfo: '#1847c2',
    colorLink: '#1847c2',
    colorSuccess: '#16a34a',
    colorWarning: '#d97706',
    colorError: '#dc2626',
    colorBgLayout: '#f8fafc',
    colorText: '#0f172a',
    colorTextSecondary: '#475569',
    colorBorder: '#cbd5e1',
    colorBorderSecondary: '#e2e8f0',
  },
  components: {
    ...sharedComponents,
    Table: { ...sharedComponents.Table, headerBg: '#f1f5f9', headerColor: '#475569', rowHoverBg: '#f8fafc', borderColor: '#e2e8f0' },
    Descriptions: { labelBg: '#f1f5f9', itemPaddingBottom: 8 },
  },
};

const dark = {
  token: {
    ...sharedToken,
    // antd vẽ chữ trắng trên nút chính → dùng xanh đậm hơn --ws-primary tối để đủ tương phản
    colorPrimary: '#3b6fe0',
    colorInfo: '#3b6fe0',
    colorLink: '#7aa2f7',
    colorSuccess: '#22c55e',
    colorWarning: '#eab308',
    colorError: '#f87171',
    colorBgContainer: '#1e293b',
    colorBgElevated: '#1e293b',
    colorBgLayout: '#0f172a',
    colorText: '#f1f5f9',
    colorTextSecondary: '#94a3b8',
    colorBorder: '#334155',
    colorBorderSecondary: '#334155',
  },
  components: {
    ...sharedComponents,
    Table: { ...sharedComponents.Table, headerBg: '#273449', headerColor: '#cbd5e1', rowHoverBg: '#273449', borderColor: '#334155' },
    Descriptions: { labelBg: '#273449', itemPaddingBottom: 8 },
    Dropdown: { colorBgElevated: '#1e293b', controlItemBgHover: '#334155', controlItemBgActive: '#334155' },
  },
};

const ErpScope = ({ children }) => {
  const { isDark } = useTheme();

  // Lớp `erp` trên <html>: CSS chuẩn ERP chỉ áp khi khung quản lý đang mở (đếm số khung để an toàn khi lồng)
  useEffect(() => {
    const root = document.documentElement;
    const n = Number(root.dataset.erpScopes || 0) + 1;
    root.dataset.erpScopes = String(n);
    root.classList.add('erp');
    return () => {
      const left = Math.max(0, Number(root.dataset.erpScopes || 1) - 1);
      root.dataset.erpScopes = String(left);
      if (!left) root.classList.remove('erp');
    };
  }, []);

  const cfg = isDark ? dark : light;
  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: cfg.token,
        components: cfg.components,
      }}
    >
      <ErpContext.Provider value>{children}</ErpContext.Provider>
    </ConfigProvider>
  );
};

export default ErpScope;
