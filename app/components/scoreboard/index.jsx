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
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import brandMark from '../../assets/brand/digisports-mark.png';

const cx = (...c) => c.filter(Boolean).join(' ');

const SERVER = 'http://localhost:6789';
export const resolveAssetUrl = (url) => (!url ? '' : /^(https?:|data:|blob:)/.test(url) ? url : `${SERVER}${url}`);

/** Logo mặc định khi chưa cấu hình logo nào trong Cài đặt → Logo bảng điểm */
export const DEFAULT_LOGO = { id: 'digisports-default', url: brandMark, isDefault: true };
export const withDefaultLogo = (logos) => (Array.isArray(logos) && logos.length ? logos : [DEFAULT_LOGO]);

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

/** Khung thiết kế của bảng điểm (Figma 11:3 · 1920×1080) */
export const DESIGN_W = 1920;
export const DESIGN_H = 1080;

/**
 * Tỉ lệ co giãn để khung thiết kế vừa cửa sổ (không tràn, không cuộn) ở mọi kích thước / tỉ lệ màn hình:
 * s = min(rộng/1920, cao/1080); chiều còn dư (màn 16:10, 4:3…) trả lại cho bố cục thay vì để viền đen.
 */
export const useFitScale = (w = DESIGN_W, h = DESIGN_H) => {
  const read = () => ({ w: window.innerWidth || w, h: window.innerHeight || h });
  const [vp, setVp] = useState(read);
  useEffect(() => {
    const on = () => setVp(read());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const s = Math.min(vp.w / w, vp.h / h) || 1;
  return { s, width: vp.w / s, height: vp.h / s };
};

/**
 * Khung toàn màn hình, vừa khít 1 màn (không cuộn).
 * Lớp ngoài giữ nền (cấu hình bg_*) và đúng kích thước cửa sổ; lớp trong là khung thiết kế 1920×1080 (+ phần dư)
 * được co giãn bằng transform – mọi cỡ chữ / khoảng cách px co theo, không phần nào bị cắt ở 1366×768,
 * 2560×1440 hay cửa sổ không phải 16:9 (yêu cầu "không tràn layout", Figma 11:3).
 */
export const ScoreboardFrame = ({ style, className = '', children }) => {
  const fit = useFitScale();
  return (
    <div className="relative h-screen w-screen overflow-hidden bg-arena-bg" style={style}>
      <div
        data-scoreboard-canvas
        className={cx('relative flex origin-top-left flex-col gap-3 overflow-hidden px-6 pt-4 font-sans text-slate-100', className)}
        style={{ width: fit.width, height: fit.height, transform: fit.s === 1 ? undefined : `scale(${fit.s})` }}
      >
        {children}
      </div>
    </div>
  );
};

/**
 * Hộp thoại của bảng điểm render thẳng vào <body> – không bị co theo khung bảng điểm (giữ cỡ chữ đọc được ở 1366×768).
 */
export const withBodyPortal = (Component) => {
  const Portaled = (props) => (typeof document === 'undefined' ? <Component {...props} /> : createPortal(<Component {...props} />, document.body));
  Portaled.displayName = `BodyPortal(${Component.displayName || Component.name || 'Modal'})`;
  return Portaled;
};

/**
 * Chữ tự co cho vừa ô: thử 1 dòng từ cỡ max xuống ~75%, chưa vừa thì cho xuống 2 dòng và co tiếp tới min;
 * chỉ cắt "…" khi đã ở cỡ min mà vẫn không vừa (tên VĐV Việt đầy đủ tới ~30 ký tự).
 */
export const FitText = ({ text, max = 44, min = 22, lines = 2, lineHeight = 1.12, className = '', as: Tag = 'div', title }) => {
  const ref = useRef(null);
  const [fit, setFit] = useState({ size: max, wrap: false });
  const measure = () => {
    const el = ref.current;
    if (!el || !el.clientWidth) return;
    const apply = (size, wrap) => {
      el.style.fontSize = `${size}px`;
      el.style.whiteSpace = wrap ? 'normal' : 'nowrap';
    };
    const oneLine = (size) => {
      apply(size, false);
      return el.scrollWidth <= el.clientWidth + 1;
    };
    const inLines = (size) => {
      apply(size, true);
      return el.scrollHeight <= Math.ceil(size * lineHeight * lines) + 2 && el.scrollWidth <= el.clientWidth + 1;
    };
    let best = null;
    const floor1 = lines > 1 ? Math.max(min, Math.round(max * 0.75)) : min;
    for (let sz = max; sz >= floor1; sz -= 2) if (oneLine(sz)) { best = { size: sz, wrap: false }; break; }
    if (!best && lines > 1) for (let sz = max; sz >= min; sz -= 2) if (inLines(sz)) { best = { size: sz, wrap: true }; break; }
    if (!best) best = { size: min, wrap: lines > 1 };
    apply(best.size, best.wrap);
    setFit((f) => (f.size === best.size && f.wrap === best.wrap ? f : best));
  };
  useLayoutEffect(measure, [text, max, min, lines]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Tag
      ref={ref}
      title={title ?? (typeof text === 'string' ? text : undefined)}
      className={cx('min-w-0 overflow-hidden break-words', className)}
      style={{
        fontSize: fit.size,
        lineHeight,
        whiteSpace: fit.wrap ? 'normal' : 'nowrap',
        display: '-webkit-box',
        WebkitBoxOrient: 'vertical',
        WebkitLineClamp: fit.wrap ? lines : 1,
        textOverflow: 'ellipsis',
      }}
    >
      {text}
    </Tag>
  );
};

/**
 * Cảnh báo giám định – MỘT dòng nổi bật gần đồng hồ / trạng thái (Figma 19:409, yêu cầu "lỗi phải rõ").
 * judges: [{ no, connected, ready }]. Đủ kết nối và sẵn sàng → không hiện gì.
 */
export const judgeAlertText = (judges = []) => {
  const lost = judges.filter((j) => !j.connected).map((j) => j.no);
  const idle = judges.filter((j) => j.connected && !j.ready).map((j) => j.no);
  const list = (arr) => arr.map((n) => `GĐ${n}`).join(', ');
  const parts = [];
  if (lost.length) parts.push(lost.length === judges.length && lost.length > 1 ? `${lost.length} giám định mất kết nối` : `${list(lost)} mất kết nối`);
  if (idle.length) parts.push(`${list(idle)} chưa sẵn sàng`);
  if (!parts.length) return null;
  return { text: parts.join(' · '), tone: lost.length ? 'red' : 'amber' };
};

export const JudgeAlert = ({ judges = [], hint = 'F1 Kết nối giám định', className = '' }) => {
  const a = judgeAlertText(judges);
  if (!a) return null;
  return (
    <div
      role="alert"
      data-testid="judge-alert"
      className={cx(
        'flex shrink-0 flex-col items-center justify-center gap-1 rounded-lg border-2 px-5 py-3 text-center text-[24px] font-extrabold leading-tight',
        a.tone === 'red' ? 'border-rose-500 bg-rose-950 text-rose-100' : 'border-amber-400 bg-amber-950 text-amber-100',
        className
      )}
    >
      <span>{a.text}</span>
      {hint && <span className="text-[20px] font-bold opacity-90">{hint}</span>}
    </div>
  );
};

/** Đầu bảng điểm 1 dòng */
/**
 * Dòng phụ đầu bảng "Sân A · Vovinam · 36kg -Nam" → [SÂN A] Vovinam | Nam 36kg
 * - Phần "Sân …" thành nhãn viền vàng đứng đầu (đọc từ xa biết ngay sân nào)
 * - Các phần còn lại cách nhau bằng vạch mảnh thay cho dấu "·"
 * - Hạng cân kiểu dữ liệu Excel "36kg -Nam" / "36 kg - Nữ" chuẩn hoá thành "Nam 36kg"
 * Chuỗi vẫn giữ nguyên trong title (tooltip) để đọc đầy đủ.
 */
const GENDER_RE = /^(.*?\d[\d.,]*\s*kg)\s*[-–]\s*(Nam|Nữ|Nu|Hỗn hợp)\s*$/i;
export const formatDivisionPart = (part) => {
  const m = String(part || '').trim().match(GENDER_RE);
  if (!m) return String(part || '').trim();
  const g = /^nu$/i.test(m[2]) ? 'Nữ' : m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase();
  return `${g} ${m[1].replace(/\s+kg/i, 'kg')}`;
};

const HeaderMeta = ({ text, color, big }) => {
  const parts = String(text).split(' · ').map((x) => x.trim()).filter(Boolean);
  const courtIdx = parts.findIndex((x) => /^sân\b/i.test(x));
  const court = courtIdx >= 0 ? parts[courtIdx] : null;
  const rest = parts.filter((_, i) => i !== courtIdx).map(formatDivisionPart);
  return (
    <div
      className={cx('mt-1 flex w-full min-w-0 items-center justify-center gap-3 overflow-hidden whitespace-nowrap', big ? 'text-[24px]' : 'text-[20px]')}
      title={text}
    >
      {court && (
        <span className={cx('shrink-0 rounded border border-arena-accent/70 px-2.5 font-extrabold uppercase leading-snug text-arena-accent', big ? 'text-[20px]' : 'text-[17px]')}>
          {court}
        </span>
      )}
      {rest.map((p, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span aria-hidden="true" className="h-5 w-px shrink-0 bg-white/25" />}
          <span className={cx('min-w-0 truncate font-semibold', !color && 'text-slate-200')} style={color ? { color } : undefined}>
            {p}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
};

/**
 * Dải thông tin dưới tên giải: "Môn | Hình thức | Hạng cân | Vòng" – chữ trên nền trống, ngăn bằng vạch mảnh
 * (không nền, không viền khung). items: [{ key, value, accent? }] – ô trống tự bỏ. accent: vòng tranh huy chương (chữ vàng).
 */
const HeaderInfoStrip = ({ items = [], color, big }) => {
  const list = items.filter((x) => x && x.value !== undefined && x.value !== null && String(x.value).trim() !== '');
  if (!list.length) return null;
  return (
    <div className={cx('mt-1 flex max-w-full min-w-0 items-center overflow-hidden', big ? 'h-10' : 'h-9')}>
      {list.map((x, i) => (
        <span
          key={x.key || i}
          title={String(x.value)}
          className={cx(
            'flex h-full min-w-0 items-center truncate whitespace-nowrap px-4 font-bold first:pl-0 last:pr-0',
            big ? 'text-[22px]' : 'text-[19px]',
            i > 0 && 'border-l border-white/20',
            x.accent ? 'text-amber-300' : !color && 'text-slate-100'
          )}
          style={!x.accent && color ? { color } : undefined}
        >
          {x.value}
        </span>
      ))}
    </div>
  );
};

/** Ô lớn góc phải: nhãn nhỏ trên ("SÂN", "TRẬN"), giá trị to dưới – đọc được từ khán đài */
export const HeaderStatBox = ({ label, value, big }) => (
  <div className={cx('flex shrink-0 flex-col items-center justify-center rounded-md border border-arena-line bg-arena-panel', big ? 'h-[88px] min-w-[112px] px-4' : 'h-[72px] min-w-[92px] px-3')}>
    <span className={cx('font-bold uppercase tracking-[0.18em] text-arena-muted', big ? 'text-[15px]' : 'text-[13px]')}>{label}</span>
    <span className={cx('font-score font-bold leading-none text-white tabular-nums', big ? 'text-[52px]' : 'text-[42px]')}>{value}</span>
  </div>
);

/** "Sân A" / "SÂN 2" → "A" / "2" (ô SÂN đã có nhãn) */
export const courtShort = (court) => (court ? String(court).replace(/^\s*sân\s*/i, '').trim() || String(court) : null);

export const ScoreboardHeader = ({ logos = [], title, subtitle, info, stats, titleColor, subtitleColor, right, size = 'md' }) => {
  const titleText = (title || '').split('\n').filter(Boolean).join(' · ');
  const big = size === 'lg';
  return (
    <header className={cx('flex shrink-0 items-center gap-5 border-b border-white/10', info ? (big ? 'min-h-[112px] py-2' : 'min-h-[96px] py-2') : big ? 'h-24' : 'h-[84px]')}>
      <div className="flex min-w-[64px] items-center gap-3">
        {withDefaultLogo(logos).slice(0, 4).map((logo, i) => (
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
        {/* Tên giải / dòng phụ tự co thay vì cắt "…" (yêu cầu không tràn layout) */}
        <h1
          className={cx('w-full font-extrabold uppercase tracking-wide', !titleColor && 'text-arena-accent')}
          style={titleColor ? { color: titleColor } : undefined}
        >
          <FitText text={titleText} max={big ? 40 : 32} min={big ? 26 : 22} lines={1} lineHeight={1.2} />
        </h1>
        {info ? (
          <HeaderInfoStrip items={info} color={subtitleColor} big={big} />
        ) : (
          subtitle && <HeaderMeta text={subtitle} color={subtitleColor} big={big} />
        )}
      </div>
      <div className={cx('flex min-w-[64px] items-center justify-end', big ? 'gap-3' : 'gap-2')}>
        {right}
        {(stats || []).filter((x) => x && x.value !== undefined && x.value !== null && x.value !== '').map((x) => (
          <HeaderStatBox key={x.label} label={x.label} value={x.value} big={big} />
        ))}
      </div>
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

/**
 * Chip trận tranh huy chương ở góc phải đầu bảng (Figma 11:3 / 19:409 – cùng hàng chip TRẬN · HIỆP).
 * Viền màu huy chương, nền tối – nổi bật vừa phải, đọc được từ xa; không glow / gradient.
 * stage: 'final' (vàng) | 'semi' | 'third' (đồng)
 */
export const RoundChip = ({ stage, children, size = 'md', className = '' }) => {
  if (!children) return null;
  const tone = stage === 'final' ? 'border-amber-400 text-amber-200' : 'border-orange-400 text-orange-200';
  return (
    <span
      data-round-stage={stage || undefined}
      className={cx(
        'whitespace-nowrap rounded-xl border-2 bg-arena-panel font-extrabold',
        size === 'lg' ? 'px-5 py-2 text-[30px]' : 'px-4 py-[6px] text-[22px]',
        tone,
        className
      )}
    >
      {children}
    </span>
  );
};

/** Dòng phụ đầu bảng: các phần nối bằng " · ", bỏ phần rỗng / trùng (Figma 11:2 – "Sân A · Đối kháng · Nam 54 kg · Vòng loại 2") */
export const joinStrap = (...parts) => {
  const seen = new Set();
  return parts
    .map((p) => (p === null || p === undefined ? '' : String(p).trim()))
    .filter((p) => p && !seen.has(p.toLowerCase()) && seen.add(p.toLowerCase()))
    .join(' · ');
};

/** Dải thông tin lượt thi: [{ label, value }] + children (vd. chip VĐV) */
export const InfoStrip = ({ items = [], children }) => (
  <section className="flex shrink-0 flex-wrap items-center gap-x-8 gap-y-2 rounded-md border border-arena-line bg-arena-panel/90 px-6 py-3">
    {items.map((it, i) => (
      <React.Fragment key={i}>
        {i > 0 && <div className="h-10 w-px bg-arena-line" aria-hidden="true" />}
        <div className="min-w-0 max-w-full">
          <div className="text-sm font-bold uppercase tracking-wider text-arena-muted">{it.label}</div>
          {/* Nội dung / đơn vị đầy đủ: tự co, 2 dòng trước khi cắt (yêu cầu không tràn layout) */}
          <FitText className="font-extrabold" text={it.value || '—'} max={28} min={18} lines={2} lineHeight={1.15} />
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
    <div className={cx('flex flex-col items-center gap-1 rounded-lg border border-arena-line bg-arena-panel/90 px-5 py-4', className)}>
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
      'inline-flex select-none items-center justify-center gap-2 rounded-lg font-bold transition-[filter,background-color] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-35',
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
        'flex min-w-0 flex-col items-center justify-between rounded-md px-3',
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
  <div className={cx('flex flex-col items-center justify-center gap-1 rounded-md bg-orange-500 px-6 py-5 text-orange-950', className)}>
    <span className="text-[26px] font-extrabold uppercase tracking-[0.15em]">{label}</span>
    <span className={cx('font-score font-bold leading-[0.9] tabular-nums', size === 'lg' ? 'text-[200px]' : 'text-[150px]')}>{value}</span>
    {note && <span className="text-center text-lg font-semibold">{note}</span>}
  </div>
);
