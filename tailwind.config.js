module.exports = {
  content: ['./app/**/*.{js,jsx,ts,tsx}', './public/index.html'],
  darkMode: 'class', // Enable dark mode with class strategy
  theme: {
    extend: {
      fontFamily: {
        // Font giao diện chung (hỗ trợ đầy đủ tiếng Việt)
        sans: ['"Be Vietnam Pro"', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        // Font số lớn trên bảng điểm (điểm, đồng hồ)
        score: ['"Barlow Condensed"', '"Be Vietnam Pro"', 'sans-serif'],
        // Phím tắt, số thứ tự, giờ (Figma: JetBrains Mono)
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        // Workspace (Figma): đổi theo sáng/tối qua biến CSS trong app/index.css
        ws: {
          bg: 'var(--ws-bg)',
          surface: 'var(--ws-surface)',
          subtle: 'var(--ws-subtle)',
          line: 'var(--ws-line)',
          control: 'var(--ws-control-border)',
          text: 'var(--ws-text)',
          muted: 'var(--ws-text-muted)',
          primary: 'var(--ws-primary)',
          'primary-hover': 'var(--ws-primary-hover)',
          'on-primary': 'var(--ws-on-primary)',
        },
        status: {
          success: 'var(--status-success)',
          warning: 'var(--status-warning)',
          info: 'var(--status-info)',
          danger: 'var(--status-danger)',
        },
        primary: '#2563eb', // Blue-600 – hành động chính
        secondary: '#64748b', // Slate-500
        danger: '#dc2626', //Red
        warning: '#f59e0b', //Yellow,
        success: '#16a34a', //Green
        // Nền & đường kẻ khu vực quản lý
        surface: {
          DEFAULT: '#f4f6fa',
          card: '#ffffff',
          line: '#e2e8f0',
        },
        // Bảng màu bảng điểm (nền tối, đọc từ xa)
        arena: {
          bg: '#0a1020',
          deep: '#070c18',
          panel: '#111a2e',
          line: '#2a3756',
          muted: '#94a3b8',
          accent: '#fbbf24',
        },
        // Hai giáp thi đấu
        side: {
          red: '#b3122b',
          'red-deep': '#8e0e22',
          'red-dark': '#6e0a1a',
          blue: '#1847c2',
          'blue-deep': '#12379a',
          'blue-dark': '#0e2b7a',
        },
      },
      backgroundColor: {
        'dark-primary': '#1a1a1a',
        'dark-secondary': '#2d2d2d',
        'dark-tertiary': '#3a3a3a',
      },
      textColor: {
        'dark-primary': '#e5e5e5',
        'dark-secondary': '#b3b3b3',
      },
      borderColor: {
        'dark-primary': '#404040',
        'dark-secondary': '#525252',
      },
    },
  },
  plugins: [require('@tailwindcss/forms')]
};
