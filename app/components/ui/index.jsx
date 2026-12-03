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
  text: 'text-slate-900 dark:text-slate-100',
  muted: 'text-slate-500 dark:text-slate-400',
  card: 'rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800',
  input:
    'h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100',
  select:
    'h-9 w-full rounded-lg border border-slate-300 bg-white pl-3 pr-8 text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100',
  tableWrap: 'overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800',
  table: 'w-full border-collapse text-sm',
  th: 'px-3.5 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/40',
  td: 'px-3.5 py-2.5 align-middle text-slate-700 dark:text-slate-200',
  tr: 'border-t border-slate-100 dark:border-slate-700/70',
};

/* ------------------------------------------------------------------ */
/* Nút                                                                  */
/* ------------------------------------------------------------------ */
const BTN_VARIANTS = {
  primary: 'bg-blue-600 text-white hover:bg-blue-700 border border-transparent',
  secondary:
    'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600 dark:hover:bg-slate-700',
  ghost: 'bg-transparent text-slate-600 border border-transparent hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 border border-transparent',
  warning: 'bg-amber-500 text-amber-950 hover:bg-amber-400 border border-transparent',
  danger: 'bg-red-600 text-white hover:bg-red-700 border border-transparent',
  'danger-outline':
    'bg-white text-red-700 border border-red-200 hover:bg-red-50 dark:bg-slate-800 dark:text-red-300 dark:border-red-900 dark:hover:bg-red-950/40',
  soft: 'bg-blue-50 text-blue-700 border border-transparent hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/50',
};
const BTN_SIZES = {
  xs: 'h-7 px-2.5 text-xs gap-1',
  sm: 'h-8 px-3 text-sm gap-1.5',
  md: 'h-9 px-3.5 text-sm gap-2',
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
      'inline-flex shrink-0 items-center justify-center rounded-lg font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 disabled:cursor-not-allowed disabled:opacity-50',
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
      size === 'sm' ? 'h-8 w-8' : 'h-9 w-9',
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
      <h2 className={cx('text-[15px] font-semibold', ui.text)}>{title}</h2>
      {description && <p className={cx('mt-0.5 text-sm', ui.muted)}>{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

/**
 * Đầu trang: breadcrumb + tiêu đề + hành động + (tuỳ chọn) tab.
 * breadcrumb: [{ label, to? }]
 */
export const PageHeader = ({ breadcrumb, title, subtitle, actions, tabs, className = '' }) => (
  <div className={cx('mb-4', className)}>
    {breadcrumb && breadcrumb.length > 0 && (
      <nav aria-label="Breadcrumb" className={cx('mb-1 flex flex-wrap items-center gap-1 text-[13px]', ui.muted)}>
        {breadcrumb.map((b, i) => (
          <React.Fragment key={i}>
            {i > 0 && <ChevronRightIcon className="h-3.5 w-3.5" aria-hidden="true" />}
            {b.to ? (
              <Link to={b.to} className="hover:text-blue-600 dark:hover:text-blue-400">
                {b.label}
              </Link>
            ) : b.onClick ? (
              <button type="button" onClick={b.onClick} className="hover:text-blue-600 dark:hover:text-blue-400">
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
          {title && <h1 className={cx('text-xl font-bold', ui.text)}>{title}</h1>}
          {subtitle && <p className={cx('mt-0.5 text-sm', ui.muted)}>{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    )}
    {tabs && <div className="mt-3">{tabs}</div>}
  </div>
);

/* ------------------------------------------------------------------ */
/* Tab gạch chân & bộ lọc dạng chip                                      */
/* ------------------------------------------------------------------ */
export const Tabs = ({ items, value, onChange, className = '' }) => (
  <div role="tablist" className={cx('flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200 dark:border-slate-700', className)}>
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
            '-mb-px inline-flex h-10 items-center gap-2 whitespace-nowrap border-b-2 px-3.5 text-sm font-semibold transition-colors',
            active
              ? 'border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-300'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
          )}
        >
          {it.icon && <it.icon className="h-4 w-4" />}
          {it.label}
          {it.count != null && (
            <span className="rounded-full bg-slate-100 px-1.5 text-xs font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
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
            'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition-colors',
            active
              ? 'border-blue-600 bg-blue-600 text-white'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
          )}
        >
          {it.label}
          {it.count != null && <b className={active ? 'text-white' : 'text-slate-900 dark:text-white'}>{it.count}</b>}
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
      <label htmlFor={htmlFor} className="text-sm font-semibold text-slate-700 dark:text-slate-300">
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
    className={cx('h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700', className)}
  >
    <div className="h-full rounded-full bg-blue-600" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
  </div>
);

export const EmptyState = ({ icon: Icon, title, description, action, className = '' }) => (
  <div className={cx('flex flex-col items-center justify-center gap-2 px-6 py-12 text-center', className)}>
    {Icon && <Icon className="h-10 w-10 text-slate-300 dark:text-slate-600" aria-hidden="true" />}
    <div className={cx('font-semibold', ui.text)}>{title}</div>
    {description && <p className={cx('max-w-md text-sm', ui.muted)}>{description}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>
);

export const Kbd = ({ children, className = '' }) => (
  <kbd className={cx('inline-flex min-w-[1.5rem] items-center justify-center rounded border border-slate-300 bg-slate-100 px-1.5 font-sans text-xs font-bold text-slate-700 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200', className)}>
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
