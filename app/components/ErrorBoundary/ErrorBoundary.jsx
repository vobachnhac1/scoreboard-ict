import React from 'react';
import { useNavigate } from 'react-router-dom';

class ErrorBoundaryClass extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      errorCount: 0
    };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Error caught by boundary:', error, errorInfo);

    this.setState(prevState => ({
      error,
      errorInfo,
      errorCount: prevState.errorCount + 1
    }));

    // Log to error reporting service (e.g., Sentry)
    // logErrorToService(error, errorInfo);
  }

  resetError = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null
    });
  };

  render() {
    if (this.state.hasError) {
      return (
        <ErrorFallback
          error={this.state.error}
          errorInfo={this.state.errorInfo}
          errorCount={this.state.errorCount}
          resetError={this.resetError}
          navigate={this.props.navigate}
        />
      );
    }

    return this.props.children;
  }
}

/** Màn đang mở → tên hiển thị + tiền tố mã lỗi */
const screenOf = () => {
  const h = (typeof window !== 'undefined' && (window.location.hash || window.location.pathname)) || '';
  if (h.includes('/bang-diem/doi-khang')) return { title: 'Bảng điểm gặp lỗi', code: 'DK', board: true };
  if (h.includes('/bang-diem/quyen')) return { title: 'Bảng điểm gặp lỗi', code: 'QU', board: true };
  if (h.includes('/bang-diem/vo-nhac')) return { title: 'Bảng điểm gặp lỗi', code: 'VN', board: true };
  if (h.includes('/secondary-display')) return { title: 'Màn hình phụ gặp lỗi', code: 'SP', board: true };
  return { title: 'Ứng dụng gặp lỗi', code: 'APP', board: false };
};

/** Mã lỗi ngắn để báo kỹ thuật: ERR-<màn>-<giờ phút>-<4 ký tự băm từ thông báo lỗi> */
const errorCode = (prefix, error, at) => {
  const msg = String(error?.message || error || '');
  let h = 0;
  for (let i = 0; i < msg.length; i += 1) h = (h * 31 + msg.charCodeAt(i)) >>> 0;
  const hhmm = `${String(at.getHours()).padStart(2, '0')}${String(at.getMinutes()).padStart(2, '0')}`;
  return `ERR-${prefix}-${hhmm}-${(h & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
};

/** Dòng "at X (file:dòng)" gần nhất trong componentStack */
const firstFrame = (info) => {
  const line = (info?.componentStack || '').split('\n').map((x) => x.trim()).find(Boolean);
  return line || '';
};

/**
 * Figma C3 – Bảng điểm gặp lỗi: nói rõ màn nào bị ảnh hưởng, việc cần làm (Tải lại / Về màn quản lý)
 * và mã lỗi để báo kỹ thuật. Bỏ "Oops! Có lỗi xảy ra" và khối "Cần trợ giúp?" chung chung.
 * Chưa có dòng "Đã khôi phục điểm" vì app chưa lưu tạm trận sau mỗi thao tác.
 */
const ErrorFallback = ({ error, errorInfo, errorCount, resetError, navigate }) => {
  const [at] = React.useState(() => new Date());
  const [copied, setCopied] = React.useState(false);
  const screen = React.useMemo(screenOf, []);
  const code = React.useMemo(() => errorCode(screen.code, error, at), [screen.code, error, at]);

  const handleReload = () => {
    window.location.reload();
  };

  const handleGoHome = () => {
    resetError();
    navigate('/');
  };

  // Figma C3: F5 tải lại ngay trên màn lỗi
  React.useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'F5') {
        e.preventDefault();
        handleReload();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const detail = [String(error?.stack ? String(error.stack).split('\n')[0] : error?.message || error || 'Unknown error'), firstFrame(errorInfo)]
    .filter(Boolean)
    .join('\n  ');

  const copy = async () => {
    const text = [
      `Mã lỗi: ${code}`,
      `Màn: ${window.location.hash || window.location.pathname}`,
      `Thời điểm: ${at.toLocaleString('vi-VN')}`,
      `Phiên bản: ${window.electron?.appVersion || '-'}`,
      errorCount > 1 ? `Số lần: ${errorCount}` : '',
      `Lỗi: ${error?.stack || String(error)}`,
      errorInfo?.componentStack ? `Thành phần:${errorInfo.componentStack}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div role="alert" data-testid="app-error" className="flex min-h-screen items-center justify-center bg-arena-bg p-6 font-sans text-slate-100">
      <div className="w-full max-w-[720px]">
        <h1 className="flex items-center gap-3 text-[40px] font-bold leading-tight">
          <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full bg-rose-500" />
          {screen.title}
        </h1>
        <p className="mt-3 text-xl leading-relaxed text-slate-300">
          {screen.board
            ? 'Tải lại để mở lại bảng điểm. Nếu trận đang đấu, ghi lại điểm và lỗi đang hiện trước khi tải lại vì thao tác chưa lưu có thể mất.'
            : 'Tải lại để tiếp tục. Dữ liệu giải đã lưu không bị ảnh hưởng.'}
        </p>

        <div className="mt-5 flex items-center gap-4 rounded-lg bg-[#1a2540] px-4 py-3">
          <span className="font-mono text-base text-slate-300">Mã lỗi</span>
          <span className="min-w-0 flex-1 truncate font-mono text-base text-slate-100">{code}</span>
          <button
            type="button"
            onClick={copy}
            className="shrink-0 rounded-md border border-slate-500 px-3 py-1.5 text-sm font-semibold text-slate-100 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            {copied ? 'Đã sao chép' : 'Sao chép chi tiết'}
          </button>
        </div>

        <div className="mt-3 rounded-lg border border-[#2a3756] px-4 py-3">
          <div className="text-sm text-slate-400">Chi tiết lỗi{errorCount > 1 ? ` · đã xảy ra ${errorCount} lần` : ''}</div>
          <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-sm text-slate-300">{detail}</pre>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleReload}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 font-semibold text-white hover:bg-blue-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            Tải lại
            <kbd className="rounded border border-white/40 px-1.5 py-0.5 font-sans text-xs">F5</kbd>
          </button>
          {!window.location.hash.includes('/secondary-display') && (
            <button
              type="button"
              onClick={handleGoHome}
              className="rounded-lg bg-[#1f2a44] px-5 py-2.5 font-semibold text-slate-100 hover:bg-[#2a3756] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              Về màn quản lý
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

// Wrapper component to use hooks
const ErrorBoundary = ({ children }) => {
  const navigate = useNavigate();
  return <ErrorBoundaryClass navigate={navigate}>{children}</ErrorBoundaryClass>;
};

export default ErrorBoundary;

