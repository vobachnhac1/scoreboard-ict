/**
 * Bộ thành phần giao diện dùng chung cho các màn quản lý.
 * Mục tiêu: 1 kiểu nút, 1 kiểu thẻ, 1 kiểu tab/bộ lọc, 1 kiểu nhãn trạng thái
 * trên toàn ứng dụng, hỗ trợ sáng/tối.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowPathIcon, ChevronRightIcon } from '@heroicons/react/24/outline';

export const cx = (...classes) => classes.filter(Boolean).join(' ');

/* ------------------------------------------------------------------ */
/* Lớp CSS dùng lại                                                     */
/* ------------------------------------------------------------------ */
export const ui = {
  text: 'text-ws-text',
  muted: 'text-ws-muted',
  card: 'rounded-xl border border-ws-line bg-ws-surface',
  input:
    'h-10 w-full rounded-lg border border-ws-control bg-ws-surface px-3 text-sm text-ws-text placeholder:text-ws-muted focus:border-ws-primary focus:ring-1 focus:ring-ws-primary',
  select:
    'h-10 w-full rounded-lg border border-ws-control bg-ws-surface pl-3 pr-8 text-sm text-ws-text focus:border-ws-primary focus:ring-1 focus:ring-ws-primary',
  tableWrap: 'overflow-x-auto rounded-xl border border-ws-line bg-ws-surface',
  table: 'w-full border-collapse text-sm',
  th: 'px-4 py-2.5 text-left text-xs font-medium text-ws-muted bg-ws-subtle',
  td: 'px-4 py-3 align-middle text-ws-text',
  tr: 'border-t border-ws-line',
};

/* ------------------------------------------------------------------ */
/* Nút                                                                  */
/* ------------------------------------------------------------------ */
const BTN_VARIANTS = {
  primary: 'bg-ws-primary text-ws-on-primary hover:bg-ws-primary-hover border border-transparent',
  secondary: 'bg-ws-surface text-ws-text border border-ws-control hover:bg-ws-subtle',
  ghost: 'bg-transparent text-ws-text border border-transparent hover:bg-ws-subtle',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 border border-transparent',
  warning: 'bg-amber-500 text-amber-950 hover:bg-amber-400 border border-transparent',
  danger: 'bg-red-600 text-white hover:bg-red-700 border border-transparent',
  // Figma: nút Nguy hiểm chỉ viền đỏ, không gán phím Enter
  'danger-outline': 'bg-ws-surface text-status-danger border border-status-danger hover:bg-red-50 dark:hover:bg-red-950/40',
  soft: 'bg-blue-50 text-blue-700 border border-transparent hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/50',
};
const BTN_SIZES = {
  xs: 'h-7 px-2.5 text-xs gap-1',
  // Figma Button: S 32px chữ 12, M 40px chữ 14
  sm: 'h-8 px-3 text-xs gap-2',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-11 px-5 text-base gap-2',
};

export const Btn = ({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  loading = false,
  disabled = false,
  className = '',
  children,
  type = 'button',
  ...props
}) => (
  <button
    type={type}
    disabled={disabled || loading}
    className={cx(
      'inline-flex shrink-0 items-center justify-center rounded-lg font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary disabled:cursor-not-allowed disabled:opacity-50',
      BTN_VARIANTS[variant] || BTN_VARIANTS.secondary,
      BTN_SIZES[size] || BTN_SIZES.md,
      className
    )}
    {...props}
  >
    {loading ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : Icon ? <Icon className="h-4 w-4" /> : null}
    {children}
  </button>
);

/** Nút chỉ có biểu tượng – luôn cần `label` để đọc màn hình & tooltip */
export const IconBtn = ({ icon: Icon, label, variant = 'secondary', size = 'md', className = '', ...props }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    className={cx(
      'inline-flex items-center justify-center rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-50',
      BTN_VARIANTS[variant] || BTN_VARIANTS.secondary,
      size === 'sm' ? 'h-8 w-8' : 'h-10 w-10',
      className
    )}
    {...props}
  >
    <Icon className="h-4 w-4" />
  </button>
);

/* ------------------------------------------------------------------ */
/* Thẻ & bố cục                                                          */
/* ------------------------------------------------------------------ */
export const Card = ({ as: Tag = 'section', className = '', padded = true, children, ...props }) => (
  <Tag className={cx(ui.card, padded && 'p-4', className)} {...props}>
    {children}
  </Tag>
);

export const SectionTitle = ({ title, description, actions, className = '' }) => (
  <div className={cx('flex flex-wrap items-start justify-between gap-3', className)}>
    <div className="min-w-0">
      <h2 className={cx('text-[20px] font-semibold leading-7', ui.text)}>{title}</h2>
      {description && <p className={cx('mt-0.5 text-sm', ui.muted)}>{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

/**
 * Đầu trang: breadcrumb + tiêu đề + hành động + (tuỳ chọn) tab.
 * breadcrumb: [{ label, to? }]
 */
export const PageHeader = ({ breadcrumb, eyebrow, title, subtitle, actions, tabs, className = '' }) => (
  <div className={cx('mb-6', className)}>
    {eyebrow && !(breadcrumb && breadcrumb.length) && <div className="text-xs font-medium leading-4 text-ws-muted">{eyebrow}</div>}
    {breadcrumb && breadcrumb.length > 0 && (
      <nav aria-label="Breadcrumb" className={cx('flex flex-wrap items-center gap-1 text-xs font-medium leading-4', ui.muted)}>
        {breadcrumb.map((b, i) => (
          <React.Fragment key={i}>
            {i > 0 && <ChevronRightIcon className="h-3.5 w-3.5" aria-hidden="true" />}
            {b.to ? (
              <Link to={b.to} className="hover:text-ws-primary">
                {b.label}
              </Link>
            ) : b.onClick ? (
              <button type="button" onClick={b.onClick} className="hover:text-ws-primary">
                {b.label}
              </button>
            ) : (
              <span className={ui.text}>{b.label}</span>
            )}
          </React.Fragment>
        ))}
      </nav>
    )}
    {(title || actions) && (
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[200px] flex-1">
          {title && <h1 className={cx('text-[30px] font-semibold leading-9', ui.text)}>{title}</h1>}
          {subtitle && <p className={cx('mt-0.5 text-sm', ui.muted)}>{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
      </div>
    )}
    {tabs && <div className="mt-3">{tabs}</div>}
  </div>
);

/* ------------------------------------------------------------------ */
/* Tab gạch chân & bộ lọc dạng chip                                      */
/* ------------------------------------------------------------------ */
export const Tabs = ({ items, value, onChange, className = '' }) => (
  <div role="tablist" className={cx('flex gap-1 overflow-x-auto overflow-y-hidden border-b border-ws-line', className)}>
    {items.map((it) => {
      const active = it.key === value;
      return (
        <button
          key={it.key}
          type="button"
          role="tab"
          aria-selected={active}
          onClick={() => onChange(it.key)}
          className={cx(
            '-mb-px inline-flex h-10 items-center gap-2 whitespace-nowrap border-b-2 px-3.5 text-sm font-medium transition-colors',
            active ? 'border-ws-primary text-ws-text' : 'border-transparent text-ws-muted hover:text-ws-text'
          )}
        >
          {it.icon && <it.icon className="h-4 w-4" />}
          {it.label}
          {it.count != null && (
            <span className="font-mono text-xs text-ws-muted">
              {it.count}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

export const FilterChips = ({ items, value, onChange, className = '' }) => (
  <div className={cx('flex flex-wrap items-center gap-2', className)}>
    {items.map((it) => {
      const active = it.key === value;
      return (
        <button
          key={it.key}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(it.key)}
          className={cx(
            'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors',
            active ? 'border-ws-primary bg-ws-primary text-ws-on-primary' : 'border-ws-line bg-ws-surface text-ws-text hover:bg-ws-subtle'
          )}
        >
          {it.label}
          {it.count != null && <span className="font-mono text-xs">{it.count}</span>}
        </button>
      );
    })}
  </div>
);

/* ------------------------------------------------------------------ */
/* Nhãn trạng thái                                                       */
/* ------------------------------------------------------------------ */
const PILL_TONES = {
  slate: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
  blue: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300',
  green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  amber: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300',
  red: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
  purple: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300',
};

export const Pill = ({ tone = 'slate', dot = false, className = '', children }) => (
  <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', PILL_TONES[tone] || PILL_TONES.slate, className)}>
    {dot && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />}
    {children}
  </span>
);

/** Trạng thái trận dùng chung: WAI / IN / FIN / CAN / PEN / RAN */
export const MATCH_STATUS_TONE = { WAI: 'amber', IN: 'blue', FIN: 'green', CAN: 'slate', PEN: 'purple', RAN: 'slate' };

/** Loại nội dung thi */
export const EVENT_TYPE_TONE = { DK: 'red', QUYEN: 'blue', VONHAC: 'purple', REF: 'slate' };

/* ------------------------------------------------------------------ */
/* Khác                                                                  */
/* ------------------------------------------------------------------ */
export const Field = ({ label, htmlFor, hint, error, required, children, className = '' }) => (
  <div className={cx('flex flex-col gap-1', className)}>
    {label && (
      <label htmlFor={htmlFor} className="text-sm font-medium text-ws-text">
        {label}
        {required && <span className="ml-0.5 text-red-600">*</span>}
      </label>
    )}
    {children}
    {error ? (
      <span role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">{error}</span>
    ) : hint ? (
      <span className={cx('text-xs', ui.muted)}>{hint}</span>
    ) : null}
  </div>
);

export const Stat = ({ label, value, className = '' }) => (
  <div className={cx('min-w-[88px]', className)}>
    <div className={cx('text-2xl font-extrabold leading-tight', ui.text)}>{value}</div>
    <div className={cx('text-[13px]', ui.muted)}>{label}</div>
  </div>
);

export const ProgressBar = ({ value = 0, className = '', label }) => (
  <div
    role="progressbar"
    aria-valuenow={Math.round(value)}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-label={label}
    className={cx('h-1.5 overflow-hidden rounded-full bg-ws-subtle', className)}
  >
    <div className="h-full rounded-full bg-ws-primary" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
  </div>
);

export const EmptyState = ({ icon: Icon, title, description, action, className = '' }) => (
  <div className={cx('flex flex-col items-center justify-center gap-2 px-6 py-12 text-center', className)}>
    {Icon && <Icon className="h-10 w-10 text-ws-line" aria-hidden="true" />}
    <div className={cx('font-semibold', ui.text)}>{title}</div>
    {description && <p className={cx('max-w-md text-sm', ui.muted)}>{description}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>
);

export const Kbd = ({ children, className = '' }) => (
  <kbd className={cx('inline-flex items-center justify-center rounded border border-ws-line px-1.5 py-px font-mono text-xs font-medium leading-4 text-ws-muted', className)}>
    {children}
  </kbd>
);

/** Thanh dính đáy: "N thay đổi chưa lưu" + Huỷ / Lưu */
export const StickyActionBar = ({ children, className = '' }) => (
  <div role="status" className={cx('sticky bottom-0 z-20 -mx-4 mt-4 flex flex-wrap items-center gap-3 bg-slate-900 px-4 py-3 text-slate-100 shadow-lg', className)}>
    {children}
  </div>
);

/** Phân trang gọn: "Hiển thị x–y / N" + mỗi trang + trước/sau */
export const Pagination = ({ page, pageSize, total, onPage, onPageSize, sizes = [10, 20, 50], labels = {} }) => {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className={cx('mt-3 flex flex-wrap items-center justify-between gap-2 text-sm', ui.muted)}>
      <span>{labels.showing ? labels.showing(from, to, total) : `${from}–${to} / ${total}`}</span>
      <div className="flex items-center gap-2">
        {onPageSize && (
          <>
            <label htmlFor="ui-page-size">{labels.perPage || 'Mỗi trang'}</label>
            <select id="ui-page-size" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} className={cx(ui.select, '!h-8 !w-auto')}>
              {sizes.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </>
        )}
        <Btn size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          ‹ {labels.prev || 'Trước'}
        </Btn>
        <span className="tabular-nums">
          {page}/{pages}
        </span>
        <Btn size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          {labels.next || 'Sau'} ›
        </Btn>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Figma Workspace: StatusChip, StatCard                                 */
/* ------------------------------------------------------------------ */
const CHIP_DOT = {
  success: 'bg-status-success',
  warning: 'bg-status-warning',
  info: 'bg-status-info',
  danger: 'bg-status-danger',
  neutral: 'bg-ws-control',
};

/** Trạng thái = chấm màu + chữ thường, không tô nền (Figma StatusChip) */
export const StatusChip = ({ tone = 'neutral', className = '', children }) => (
  <span className={cx('inline-flex items-center gap-2 whitespace-nowrap text-sm text-ws-text', className)}>
    <span aria-hidden="true" className={cx('h-2 w-2 shrink-0 rounded-full', CHIP_DOT[tone] || CHIP_DOT.neutral)} />
    {children}
  </span>
);

/** Ô số liệu: nhãn, số lớn, dòng so sánh (Figma StatCard) */
export const StatCard = ({ label, value, note, tone, className = '' }) => (
  <div className={cx(ui.card, 'flex min-w-0 flex-col gap-1 px-6 py-4', className)}>
    <div className="flex items-center gap-2 text-sm text-ws-text">
      {tone && <span aria-hidden="true" className={cx('h-2 w-2 shrink-0 rounded-full', CHIP_DOT[tone] || CHIP_DOT.neutral)} />}
      <span className="truncate">{label}</span>
    </div>
    <div className="font-score text-[44px] font-semibold leading-[50px] text-ws-text tabular-nums">{value}</div>
    {note && <div className="truncate text-xs font-medium leading-4 text-ws-muted">{note}</div>}
  </div>
);
