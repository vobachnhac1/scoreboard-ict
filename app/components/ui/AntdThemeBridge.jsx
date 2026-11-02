import React from 'react';
import { ConfigProvider, theme as antdTheme } from 'antd';
import { useTheme } from '../../contexts/ThemeContext';

/**
 * Cho các component antd (Modal, DatePicker, message…) dùng chung
 * màu chính, font và chế độ sáng/tối với phần còn lại của ứng dụng.
 */
const AntdThemeBridge = ({ children }) => {
  const { isDark } = useTheme();
  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: '#2563eb',
          borderRadius: 8,
          fontFamily: '"Be Vietnam Pro", system-ui, sans-serif',
        },
      }}
    >
      {children}
    </ConfigProvider>
  );
};

export default AntdThemeBridge;
