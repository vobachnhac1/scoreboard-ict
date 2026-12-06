import React from 'react';
import { ConfigProvider, message, theme as antdTheme } from 'antd';
import { useTheme } from '../../contexts/ThemeContext';

// Figma C4: tối đa 3 thông báo cùng lúc, ở giữa phía trên (không che điểm)
message.config({ maxCount: 3, top: 72 });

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
