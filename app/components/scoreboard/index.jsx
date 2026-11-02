/**
 * Khung bảng điểm dùng chung cho Đối kháng, Quyền, Võ nhạc và Màn hình phụ.
 *
 *  ┌ ScoreboardHeader (1 dòng: logo · tên giải · môn · chip bên phải) ┐
 *  │ InfoStrip (tuỳ chọn: Nội dung / Đơn vị / VĐV)                     │
 *  │ <khu vực điểm – mỗi hình thức tự dựng>                            │
 *  │ ControlBar (chỉ máy điều hành)                                    │
 *  └ JudgeStatusBar (chỉ máy điều hành)                                ┘
 *  StatusBanner: băng thông báo nghỉ / y tế / tạm dừng thống nhất.
 */
import React from 'react';

const cx = (...c) => c.filter(Boolean).join(' ');

const SERVER = 'http://localhost:6789';
export const resolveAssetUrl = (url) => (!url ? '' : url.startsWith('http') ? url : `${SERVER}${url}`);

/**
 * Nền bảng điểm từ cấu hình hệ thống.
 * type: 'doikhang' | 'quyen' | 'vonhac'
 */
export const getScoreboardBackground = (configSystem = {}, type = 'doikhang', fallbackColor = '#0a1020') => {
  const bgType = configSystem[`bg_${type}_type`] || 'color';
  const color = configSystem[`bg_${type}_color`] || fallbackColor;
  const image = configSystem[`bg_${type}_image`] || '';
  const opacity = configSystem[`bg_${type}_opacity`] ?? 100;
  if (bgType === 'image' && image) {
    const shade = 1 - opacity / 100;
    return {
      backgroundImage: `linear-gradient(rgba(0,0,0,${shade}), rgba(0,0,0,${shade})), url("${resolveAssetUrl(image)}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
      backgroundColor: '#000000',
    };
  }
  return { backgroundColor: color };
};

/** Khung toàn màn hình, vừa khít 1 màn (không cuộn) */
export const ScoreboardFrame = ({ style, className = '', children }) => (
  <div
    className={cx('relative flex h-screen w-screen flex-col gap-3 overflow-hidden bg-arena-bg px-6 pt-4 font-sans text-slate-100', className)}
    style={style}
  >
    {children}
  </div>
);

/** Đầu bảng điểm 1 dòng */
export const ScoreboardHeader = ({ logos = [], title, subtitle, titleColor, subtitleColor, right, size = 'md' }) => {
  const titleText = (title || '').split('\n').filter(Boolean).join(' · ');
  const big = size === 'lg';
  return (
    <header className={cx('flex shrink-0 items-center gap-5 border-b border-white/10', big ? 'h-24' : 'h-[84px]')}>
      <div className="flex min-w-[64px] items-center gap-3">
        {logos.slice(0, 4).map((logo, i) => (
          <img
            key={logo.id || i}
            src={resolveAssetUrl(logo.url)}
            alt=""
            className={cx('w-auto object-contain', big ? 'h-[72px]' : 'h-14')}
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-center text-center">
        <h1
          className={cx('truncate font-extrabold uppercase tracking-wide', big ? 'text-[40px]' : 'text-[32px]', !titleColor && 'text-arena-accent')}
          style={titleColor ? { color: titleColor } : undefined}
          title={titleText}
        >
          {titleText}
        </h1>
        {subtitle && (
          <p className={cx('truncate font-medium', big ? 'text-2xl' : 'text-xl', !subtitleColor && 'text-slate-300')} style={subtitleColor ? { color: subtitleColor } : undefined}>
            {subtitle}
          </p>
        )}
      </div>
      <div className="flex min-w-[64px] items-center justify-end gap-2">{right}</div>
    </header>
  );
};

/** Chip thông tin ở góc phải đầu bảng (TRẬN 12, HIỆP 2/3…) */
export const HeaderChip = ({ children, accent = false, className = '' }) => (
  <span
    className={cx(
      'whitespace-nowrap rounded-xl px-4 py-2 text-[22px] font-extrabold',
      accent ? 'bg-arena-accent text-amber-950' : 'border border-arena-line bg-arena-panel text-slate-100',
      className
    )}
  >
    {children}
  </span>
);

/** Dải thông tin lượt thi: [{ label, value }] + children (vd. chip VĐV) */
export const InfoStrip = ({ items = [], children }) => (
  <section className="flex shrink-0 flex-wrap items-center gap-x-8 gap-y-2 rounded-2xl border border-arena-line bg-arena-panel/90 px-6 py-3">
    {items.map((it, i) => (
      <React.Fragment key={i}>
        {i > 0 && <div className="h-10 w-px bg-arena-line" aria-hidden="true" />}
        <div className="min-w-0">
          <div className="text-sm font-bold uppercase tracking-wider text-arena-muted">{it.label}</div>
          <div className="truncate text-[28px] font-extrabold leading-tight">{it.value || '—'}</div>
        </div>
      </React.Fragment>
    ))}
    {children && (
      <>
        {items.length > 0 && <div className="h-10 w-px bg-arena-line" aria-hidden="true" />}
        <div className="flex flex-wrap gap-2">{children}</div>
      </>
    )}
  </section>
);

/** Đồng hồ số lớn */
export const TimerDisplay = ({ label, main, decimal, statusText, statusTone = 'green', className = '', size = 'lg' }) => {
  const tones = {
    green: 'bg-emerald-950 text-emerald-300',
    amber: 'bg-amber-950 text-amber-200',
    red: 'bg-rose-950 text-rose-200',
    slate: 'bg-slate-800 text-slate-300',
  };
  return (
    <div className={cx('flex flex-col items-center gap-1 rounded-2xl border border-arena-line bg-arena-panel/90 px-5 py-4', className)}>
      {label && <span className="text-base font-bold uppercase tracking-[0.2em] text-arena-muted">{label}</span>}
      <div className="flex items-baseline font-score font-bold leading-none tabular-nums">
        <span className={cx('text-arena-accent', size === 'lg' ? 'text-[150px]' : 'text-[72px]')}>{main}</span>
        {decimal != null && <span className={cx('text-amber-300', size === 'lg' ? 'text-[64px]' : 'text-[36px]')}>{decimal}</span>}
      </div>
      {statusText && <span className={cx('rounded-full px-4 py-1 text-base font-bold', tones[statusTone] || tones.slate)}>{statusText}</span>}
    </div>
  );
};

/** Hàng đối xứng: [đỏ] NHÃN [xanh] */
export const StatPairRow = ({ label, red, blue }) => (
  <div className="grid grid-cols-[80px_1fr_80px] items-center border-b border-white/10 py-1.5 last:border-b-0">
    <span className="text-center font-score text-[56px] font-bold leading-none text-rose-400 tabular-nums">{red}</span>
    <span className="text-center text-[22px] font-bold uppercase text-slate-200">{label}</span>
    <span className="text-center font-score text-[56px] font-bold leading-none text-blue-400 tabular-nums">{blue}</span>
  </div>
);

/* ------------------------------------------------------------------ */
/* Thanh điều khiển                                                      */
/* ------------------------------------------------------------------ */
const CTRL_VARIANTS = {
  default: 'border border-arena-line bg-arena-panel text-slate-100 hover:bg-[#18233c]',
  primary: 'bg-arena-accent text-amber-950 hover:bg-amber-300',
  success: 'bg-emerald-600 text-white hover:bg-emerald-500',
  danger: 'bg-rose-700 text-white hover:bg-rose-600',
  red: 'border border-red-900 bg-side-red text-rose-50 hover:brightness-110',
  redSoft: 'border border-red-900 bg-[#7a0c1d] text-rose-100 hover:brightness-110',
  redDark: 'border border-red-950 bg-[#4a0a14] text-rose-100 hover:brightness-125',
  blue: 'border border-blue-900 bg-side-blue text-blue-50 hover:brightness-110',
  blueSoft: 'border border-blue-900 bg-[#12348f] text-blue-100 hover:brightness-110',
  blueDark: 'border border-blue-950 bg-[#0b2160] text-blue-100 hover:brightness-125',
  win: 'border border-emerald-900 bg-emerald-800 text-emerald-50 hover:bg-emerald-700',
};

/** Nút điều khiển có in sẵn phím tắt */
export const ControlButton = ({ label, hint, variant = 'default', size = 'md', active = false, disabled = false, className = '', onClick, title, children }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={title || (hint ? `${label} (${hint})` : undefined)}
    className={cx(
      'inline-flex select-none items-center justify-center gap-2 rounded-xl font-bold transition-[filter,background-color] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-35',
      size === 'lg' ? 'h-16 px-6 text-[22px]' : size === 'sm' ? 'h-11 px-3 text-[15px]' : 'h-[52px] px-3 text-[17px]',
      CTRL_VARIANTS[variant] || CTRL_VARIANTS.default,
      active && 'ring-2 ring-amber-300',
      className
    )}
  >
    {children}
    <span className="min-w-0 text-center leading-tight">{label}</span>
    {hint && <kbd className="rounded bg-black/25 px-1.5 py-0.5 font-sans text-xs font-semibold opacity-90">{hint}</kbd>}
  </button>
);

export const ControlBar = ({ children, className = '' }) => (
  <section aria-label="Điều khiển" className={cx('flex shrink-0 flex-wrap items-stretch gap-2.5', className)}>
    {children}
  </section>
);

/* ------------------------------------------------------------------ */
/* Dải trạng thái giám định                                              */
/* ------------------------------------------------------------------ */
/**
 * judges: [{ no, ready: bool, connected: bool, label? }]
 * labels: { title, ready(x,n), lost }
 */
export const JudgeStatusBar = ({ judges = [], labels = {}, left, right, className = '' }) => {
  const readyCount = judges.filter((j) => j.ready).length;
  return (
    <footer className={cx('-mx-6 mt-auto flex h-[52px] shrink-0 items-center gap-2.5 overflow-x-auto border-t border-white/10 bg-arena-deep px-6 text-[15px]', className)}>
      {left}
      <span className="font-bold uppercase text-arena-muted">{labels.title || 'Giám định'}</span>
      {judges.map((j) =>
        j.ready ? (
          <span key={j.no} className="whitespace-nowrap rounded-full bg-emerald-950 px-3 py-1 font-bold text-emerald-200">
            ● {j.label || `GĐ${j.no}`}
          </span>
        ) : j.connected ? (
          <span key={j.no} className="whitespace-nowrap rounded-full bg-amber-950 px-3 py-1 font-bold text-amber-200">
            ◐ {j.label || `GĐ${j.no}`}
          </span>
        ) : (
          <span key={j.no} className="whitespace-nowrap rounded-full bg-rose-950 px-3 py-1 font-bold text-rose-200">
            ○ {j.label || `GĐ${j.no}`}
            {labels.lost ? ` · ${labels.lost}` : ''}
          </span>
        )
      )}
      <span className="whitespace-nowrap font-semibold text-slate-300">
        {labels.ready ? labels.ready(readyCount, judges.length) : `${readyCount}/${judges.length}`}
      </span>
      <span className="flex-1" />
      {right}
    </footer>
  );
};

/* ------------------------------------------------------------------ */
/* Băng thông báo: nghỉ / y tế / tạm dừng                                */
/* ------------------------------------------------------------------ */
const BANNER_TONES = {
  amber: 'bg-arena-accent text-amber-950',
  red: 'bg-side-red text-white',
  blue: 'bg-side-blue text-white',
  slate: 'bg-slate-200 text-slate-900',
};

export const StatusBanner = ({ title, subtitle, time, tone = 'amber', children, onClick }) => (
  <div className="pointer-events-none absolute inset-0 z-40 flex items-center">
    <div
      role="status"
      onClick={onClick}
      className={cx('pointer-events-auto flex min-h-[240px] w-full flex-wrap items-center justify-center gap-x-16 gap-y-4 px-10 py-8 shadow-2xl', BANNER_TONES[tone] || BANNER_TONES.amber)}
    >
      <div className="flex flex-col items-start">
        <span className="text-[56px] font-extrabold uppercase leading-tight tracking-wide">{title}</span>
        {subtitle && <span className="text-[28px] font-semibold">{subtitle}</span>}
      </div>
      {time != null && <span className="font-score text-[200px] font-bold leading-none tabular-nums">{time}</span>}
      {children}
    </div>
  </div>
);

/** Thẻ điểm 1 giám định (Quyền / Võ nhạc) */
export const JudgeScoreCard = ({ title, score, state = 'counted', tag, compact = false }) => {
  const dropped = state === 'dropped';
  const empty = state === 'empty';
  return (
    <div
      className={cx(
        'flex min-w-0 flex-col items-center justify-between rounded-2xl px-3',
        compact ? 'py-3' : 'py-6',
        dropped
          ? 'border-2 border-dashed border-[#3b4a6b] bg-[#161e31] text-arena-muted'
          : empty
            ? 'border-2 border-arena-line bg-arena-panel/80 text-slate-400'
            : 'border-2 border-[#1d6fb8] bg-[#0f3a66] text-white'
      )}
    >
      <span className={cx('font-extrabold uppercase tracking-wide', compact ? 'text-lg' : 'text-2xl')}>{title}</span>
      <span
        className={cx('font-score font-bold leading-none tabular-nums', compact ? 'text-[96px]' : 'text-[150px]', dropped && 'line-through decoration-[6px]')}
      >
        {empty ? '—' : score}
      </span>
      <span className={cx('rounded-full px-3 py-0.5 text-base font-bold', dropped ? 'bg-arena-line text-slate-200' : 'text-blue-200')}>{tag || ' '}</span>
    </div>
  );
};

/** Ô tổng điểm cam */
export const TotalScorePanel = ({ label, value, note, className = '', size = 'lg' }) => (
  <div className={cx('flex flex-col items-center justify-center gap-1 rounded-2xl bg-orange-500 px-6 py-5 text-orange-950', className)}>
    <span className="text-[26px] font-extrabold uppercase tracking-[0.15em]">{label}</span>
    <span className={cx('font-score font-bold leading-[0.9] tabular-nums', size === 'lg' ? 'text-[200px]' : 'text-[150px]')}>{value}</span>
    {note && <span className="text-center text-lg font-semibold">{note}</span>}
  </div>
);
