/**
 * Bộ thành phần giao diện dùng chung cho các màn quản lý.
 * Mục tiêu: 1 kiểu nút, 1 kiểu thẻ, 1 kiểu tab/bộ lọc, 1 kiểu nhãn trạng thái
 * trên toàn ứng dụng, hỗ trợ sáng/tối.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { Dropdown, Modal as AntModal, Popconfirm, Tooltip } from 'antd';
import { Dialog as HDialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react';
import { ArrowPathIcon, ChevronRightIcon, EllipsisHorizontalIcon, MagnifyingGlassIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useErp } from './ErpScope';

export { default as ErpScope, useErp } from './ErpScope';

export const cx = (...classes) => classes.filter(Boolean).join(' ');

/* ------------------------------------------------------------------ */
/* Lớp CSS dùng lại                                                     */
/* ------------------------------------------------------------------ */
// Chuẩn ERP: chiều cao / bo góc ô nhập và bo góc thẻ đọc từ biến (.ws-ctl / .ws-card trong index.css)
// → khu quản lý 32px / 6px / 8px, nơi khác (bảng điểm) giữ 40px / 8px / 12px.
// Bảng: header 13/600 không xuống dòng, ô 10/12, số dạng tabular.
export const ui = {
  text: 'text-ws-text',
  muted: 'text-ws-muted',
  card: 'ws-card border border-ws-line bg-ws-surface',
  input:
    'ws-ctl w-full border border-ws-control bg-ws-surface px-3 text-sm text-ws-text placeholder:text-ws-muted focus:border-ws-primary focus:ring-1 focus:ring-ws-primary',
  select:
    'ws-ctl w-full border border-ws-control bg-ws-surface pl-3 pr-8 text-sm text-ws-text focus:border-ws-primary focus:ring-1 focus:ring-ws-primary',
  tableWrap: 'ws-card overflow-x-auto border border-ws-line bg-ws-surface',
  table: 'w-full border-collapse text-sm tabular-nums',
  th: 'whitespace-nowrap px-3 py-2.5 text-left text-[13px] font-semibold text-ws-muted bg-ws-subtle',
  td: 'px-3 py-2.5 align-middle text-ws-text',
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
  // Figma không có kiểu "mềm": dùng như nút Phụ
  soft: 'bg-ws-surface text-ws-text border border-ws-control hover:bg-ws-subtle',
};
const BTN_SIZES = {
  xs: 'h-7 px-2.5 text-xs gap-1',
  // Figma Button: S 32px chữ 12, M 40px chữ 14
  sm: 'h-8 px-3 text-xs gap-2',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-11 px-5 text-base gap-2',
};
// Chuẩn ERP (khu quản lý): control 32px, nhỏ 28 / rất nhỏ 24, lớn 40; chữ 14 (nhỏ 13); bo 6px
const BTN_SIZES_ERP = {
  xs: 'h-6 px-2 text-xs gap-1',
  sm: 'h-7 px-2.5 text-[13px] gap-1.5',
  md: 'h-8 px-3.5 text-sm gap-2',
  lg: 'h-10 px-4 text-sm gap-2',
};

export const Btn = React.forwardRef(function Btn(
  { variant = 'secondary', size = 'md', icon: Icon, loading = false, disabled = false, className = '', children, type = 'button', ...props },
  ref
) {
  const erp = useErp();
  const sizes = erp ? BTN_SIZES_ERP : BTN_SIZES;
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cx(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary disabled:cursor-not-allowed disabled:opacity-50',
        erp ? 'rounded-md' : 'rounded-lg',
        BTN_VARIANTS[variant] || BTN_VARIANTS.secondary,
        sizes[size] || sizes.md,
        className
      )}
      {...props}
    >
      {loading ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : Icon ? <Icon className="h-4 w-4 shrink-0" /> : null}
      {children}
    </button>
  );
});

/**
 * Nút chỉ có biểu tượng – luôn cần `label` để đọc màn hình & tooltip.
 * Chuẩn ERP: chỉ dùng cho điều khiển khung (đóng hộp thoại, thu gọn…), KHÔNG dùng cho thao tác trên dòng
 * – thao tác trên dòng dùng <RowActions> (nhãn chữ + icon).
 */
export const IconBtn = React.forwardRef(function IconBtn({ icon: Icon, label, variant = 'secondary', size = 'md', className = '', ...props }, ref) {
  const erp = useErp();
  const dim = erp ? (size === 'sm' ? 'h-7 w-7' : 'h-8 w-8') : size === 'sm' ? 'h-8 w-8' : 'h-10 w-10';
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex shrink-0 items-center justify-center transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        erp ? 'rounded-md' : 'rounded-lg',
        BTN_VARIANTS[variant] || BTN_VARIANTS.secondary,
        dim,
        className
      )}
      {...props}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
});

/* ------------------------------------------------------------------ */
/* Thẻ & bố cục                                                          */
/* ------------------------------------------------------------------ */
export const Card = ({ as: Tag = 'section', className = '', padded = true, children, ...props }) => (
  <Tag className={cx(ui.card, padded && 'p-4', className)} {...props}>
    {children}
  </Tag>
);

export const SectionTitle = ({ title, description, actions, className = '' }) => {
  const erp = useErp();
  return (
    <div className={cx('flex flex-wrap items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        {/* Chuẩn ERP: tiêu đề khối 16/600 (tiêu đề trang 20/700) */}
        <h2 className={cx(erp ? 'text-base font-semibold leading-6' : 'text-[20px] font-semibold leading-7', ui.text)}>{title}</h2>
        {description && <p className={cx('mt-0.5', erp ? 'text-[13px]' : 'text-sm', ui.muted)}>{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
};

/**
 * Đầu trang: breadcrumb + tiêu đề + hành động + (tuỳ chọn) tab.
 * breadcrumb: [{ label, to? }]
 */
export const PageHeader = ({ breadcrumb, eyebrow, title, subtitle, actions, tabs, className = '' }) => (
  <div className={cx('mb-5', className)}>
    <div className="flex flex-wrap items-center gap-3">
      <div className="min-w-[200px] flex-1">
        {eyebrow && !(breadcrumb && breadcrumb.length) && <div className="text-xs font-medium leading-4 text-ws-muted">{eyebrow}</div>}
        {breadcrumb && breadcrumb.length > 0 && (
          <nav aria-label="Breadcrumb" className={cx('flex flex-wrap items-center gap-1 text-xs font-medium leading-4', ui.muted)}>
            {breadcrumb.map((b, i) => (
              <React.Fragment key={i}>
                {i > 0 && <ChevronRightIcon className="h-3 w-3" aria-hidden="true" />}
                {b.to ? (
                  <Link to={b.to} className="hover:text-ws-primary">
                    {b.label}
                  </Link>
                ) : b.onClick ? (
                  <button type="button" onClick={b.onClick} className="hover:text-ws-primary">
                    {b.label}
                  </button>
                ) : (
                  <span>{b.label}</span>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}
        {/* Chuẩn ERP: tiêu đề trang 20/700, mô tả 13 */}
        {title && <h1 className={cx('mt-0.5 text-[20px] font-bold leading-[26px] tracking-[-0.01em]', ui.text)}>{title}</h1>}
        {subtitle && <p className={cx('mt-0.5 text-[13px]', ui.muted)}>{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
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
            <span className="text-xs tabular-nums text-ws-muted">
              {it.count}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

/** Lọc nhanh (Figma SegmentedItem): các mục trong khung nền ws/subtle, mục chọn nền surface + bóng nhẹ */
export const FilterChips = ({ items, value, onChange, className = '', label }) => (
  <div role="group" aria-label={label} className={cx('inline-flex max-w-full flex-wrap items-center gap-1 rounded-md bg-ws-subtle p-[3px]', className)}>
    {items.map((it) => {
      const active = it.key === value;
      return (
        <button
          key={it.key}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(it.key)}
          className={cx(
            'inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-1 text-sm leading-5 transition-colors',
            active ? 'bg-ws-surface font-medium text-ws-text shadow-[0_1px_1px_rgba(0,0,0,0.08)]' : 'text-ws-muted hover:text-ws-text'
          )}
        >
          {it.label}
          {it.count != null && <span className="text-xs tabular-nums text-ws-muted">{it.count}</span>}
        </button>
      );
    })}
  </div>
);

/** Ô tìm trong danh sách (Figma SearchField): kính lúp + phím / để focus */
export const SearchField = ({ id, value, onChange, placeholder, label, className = '', hotkey = true }) => {
  const ref = React.useRef(null);
  React.useEffect(() => {
    if (!hotkey) return undefined;
    const onKey = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (['input', 'textarea', 'select'].includes(tag) || document.activeElement?.isContentEditable) return;
      e.preventDefault();
      ref.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hotkey]);
  return (
    <div className={cx('relative w-[360px] max-w-full', className)}>
      {label && (
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
      )}
      <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ws-muted" aria-hidden="true" />
      <input
        ref={ref}
        id={id}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={cx(ui.input, 'pl-9', hotkey && 'pr-10')}
      />
      {hotkey && !value && <Kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">/</Kbd>}
    </div>
  );
};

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

export const Pill = ({ tone = 'slate', dot = false, className = '', children }) => {
  const erp = useErp();
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 whitespace-nowrap text-xs',
        // Chuẩn ERP: tag bo 4px, chữ 12/500, cao 20px – không dạng viên thuốc
        erp ? 'rounded px-2 py-0.5 font-medium leading-4' : 'rounded-full px-2.5 py-0.5 font-semibold',
        PILL_TONES[tone] || PILL_TONES.slate,
        className
      )}
    >
      {dot && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
};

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

export const ProgressBar = ({ value = 0, className = '', label, barClassName = 'bg-ws-primary' }) => (
  <div
    role="progressbar"
    aria-valuenow={Math.round(value)}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-label={label}
    className={cx('h-1.5 overflow-hidden rounded-full bg-ws-subtle', className)}
  >
    <div className={cx('h-full rounded-full', barClassName)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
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

/** Phân trang (Figma Pagination): "x–y / N" · ‹ 1 2 3 › (+ chọn số dòng mỗi trang nếu có onPageSize) */
const pageWindow = (page, pages) => {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(pages - 1, page + 1);
  if (start > 2) out.push('…');
  for (let i = start; i <= end; i += 1) out.push(i);
  if (end < pages - 1) out.push('…');
  out.push(pages);
  return out;
};
export const Pagination = ({ page, pageSize, total, onPage, onPageSize, sizes = [10, 20, 50], labels = {}, className = '' }) => {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  // Chuẩn ERP: ô trang 28px bo 4px, số tabular
  const cell = 'inline-flex h-7 min-w-7 items-center justify-center rounded px-2 text-sm leading-5 tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <nav aria-label={labels.aria || 'Phân trang'} className={cx('mt-3 flex flex-wrap items-center gap-1.5 text-[13px] text-ws-muted', className)}>
      <span className="mr-1 tabular-nums">{labels.showing ? labels.showing(from, to, total) : `${from}–${to} / ${total}`}</span>
      <button type="button" className={cx(cell, 'hover:bg-ws-subtle')} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={labels.prev || 'Trang trước'}>
        ‹
      </button>
      {pageWindow(page, pages).map((n, i) =>
        n === '…' ? (
          <span key={`gap-${i}`} className="px-1">
            …
          </span>
        ) : (
          <button
            key={n}
            type="button"
            aria-current={n === page ? 'page' : undefined}
            onClick={() => onPage(n)}
            className={cx(cell, n === page ? 'border border-ws-primary font-medium text-ws-primary' : 'hover:bg-ws-subtle hover:text-ws-text')}
          >
            {n}
          </button>
        )
      )}
      <button type="button" className={cx(cell, 'hover:bg-ws-subtle')} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={labels.next || 'Trang sau'}>
        ›
      </button>
      {onPageSize && (
        <span className="ml-auto flex items-center gap-2">
          <label htmlFor="ui-page-size">{labels.perPage || 'Mỗi trang'}</label>
          <select id="ui-page-size" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} className={cx(ui.select, '!h-8 !w-auto py-0')}>
            {sizes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </span>
      )}
    </nav>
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
export const StatCard = ({ label, value, note, tone, className = '' }) => {
  const erp = useErp();
  return (
    <div className={cx(ui.card, 'flex min-w-0 flex-col gap-1', erp ? 'px-5 py-4' : 'px-6 py-4', className)}>
      <div className={cx('flex items-center gap-2 text-ws-text', erp ? 'text-[13px] font-medium text-ws-muted' : 'text-sm')}>
        {tone && <span aria-hidden="true" className={cx('h-2 w-2 shrink-0 rounded-full', CHIP_DOT[tone] || CHIP_DOT.neutral)} />}
        <span className="truncate">{label}</span>
      </div>
      {/* Chuẩn ERP: số liệu 32px (bảng điểm / bản cũ 44px) */}
      <div className={cx('font-score font-semibold text-ws-text tabular-nums', erp ? 'text-[32px] leading-[38px]' : 'text-[44px] leading-[50px]')}>{value}</div>
      {note && <div className="truncate text-xs leading-4 text-ws-muted">{note}</div>}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Figma Workspace: Dialog (nền surface, bo 12, tiêu đề h3, mô tả mờ)    */
/* ------------------------------------------------------------------ */
/* Chuẩn ERP: header (tiêu đề 16/600 + mô tả 13) và chân (nền kem) tách bằng vạch; nút căn phải, tự xuống dòng */
export const WsDialog = ({ open, onClose, title, description, headerAction, children, footer, width = 560, className = '' }) => (
  <HDialog open={!!open} onClose={onClose} className="relative z-50">
    <DialogBackdrop transition className="fixed inset-0 bg-slate-900/40 transition-opacity duration-150 data-[closed]:opacity-0" />
    <div className="fixed inset-0 flex items-center justify-center p-4">
      <DialogPanel
        transition
        style={{ width, maxWidth: '100%' }}
        className={cx(
          'flex max-h-[90vh] flex-col overflow-hidden rounded-lg border border-ws-line bg-ws-surface shadow-2xl transition duration-150 data-[closed]:scale-95 data-[closed]:opacity-0',
          className
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-ws-line px-5 py-3.5">
          <div className="min-w-0">
            <DialogTitle className="text-base font-semibold leading-6 text-ws-text">{title}</DialogTitle>
            {description && <p className="mt-0.5 text-[13px] text-ws-muted">{description}</p>}
          </div>
          {headerAction}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ws-line bg-[var(--erp-footer-bg)] px-5 py-3">{footer}</div>}
      </DialogPanel>
    </div>
  </HDialog>
);

/** Ô chọn (Figma Checkbox): ô 20px bo 4, nhãn body */
export const Checkbox = ({ id, checked, onChange, label, className = '', ...props }) => (
  <label htmlFor={id} className={cx('inline-flex cursor-pointer items-center gap-3 text-sm leading-5 text-ws-text', className)}>
    <input
      id={id}
      type="checkbox"
      checked={!!checked}
      onChange={(e) => onChange(e.target.checked)}
      className="h-5 w-5 rounded border-[1.5px] border-ws-control bg-ws-surface text-ws-primary focus:ring-ws-primary"
      {...props}
    />
    {label}
  </label>
);

/** Danh sách nhãn – giá trị, mỗi dòng có đường kẻ trên (Figma M10/M11/M12 InfoRow) */
export const InfoList = ({ rows, className = '' }) => (
  <dl className={cx('flex flex-col', className)}>
    {rows.filter(Boolean).map((r, i) => (
      <div key={r.key || i} className="flex items-center justify-between gap-4 border-t border-ws-line py-2.5 text-sm">
        <dt className={ui.muted}>{r.label}</dt>
        <dd className={cx('min-w-0 text-right font-medium', ui.text, r.mono && 'font-mono')} title={r.title}>
          {r.value ?? '—'}
        </dd>
      </div>
    ))}
  </dl>
);

/* ------------------------------------------------------------------ */
/* Thao tác TƯỜNG MINH (chuẩn ERP)                                      */
/* ------------------------------------------------------------------ */
/*
 * - <RowActions>: thao tác trên dòng luôn có NHÃN CHỮ + icon (không dùng icon trơn); tối đa `max` nút
 *   hiện ra, phần còn lại vào menu "Thêm". Nút bị khoá có lý do (tooltip `disabledReason`);
 *   thao tác nguy hiểm màu đỏ + `confirm` (Popconfirm / hộp xác nhận).
 * - <ActionBar>: chân hộp thoại – nhóm NGUY HIỂM bên trái (viền đỏ), bên phải thao tác phụ + ĐÚNG MỘT
 *   thao tác chính (nhãn gọi tên hành động: "Lưu thay đổi", "Tạo nội dung"…). Tự xuống dòng, không bị cắt.
 * Mỗi action: { key, label, icon (component heroicons hoặc element), onClick, danger, disabled, disabledReason,
 *               loading, confirm: { title, description, okText }, props: { data-action, data-testid, aria-label… } }
 */
const actIcon = (I, cls = 'h-4 w-4 shrink-0') => (!I ? null : React.isValidElement(I) ? I : <I className={cls} aria-hidden="true" />);

const withReason = (node, a) =>
  a.disabled && a.disabledReason ? (
    <Tooltip key={a.key} title={a.disabledReason}>
      <span className="ws-act-disabled">{node}</span>
    </Tooltip>
  ) : (
    node
  );

const withConfirm = (node, a) =>
  a.confirm && !a.disabled ? (
    <Popconfirm
      key={a.key}
      title={a.confirm.title}
      description={a.confirm.description}
      okText={a.confirm.okText || 'Đồng ý'}
      cancelText={a.confirm.cancelText || 'Huỷ'}
      okButtonProps={{ danger: !!a.danger }}
      onConfirm={() => a.onClick?.()}
    >
      {node}
    </Popconfirm>
  ) : (
    node
  );

/** Nút thao tác dạng liên kết trên dòng bảng: icon + nhãn, cao 28px */
const LinkAct = React.forwardRef(function LinkAct({ a, className = '', ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      disabled={a.disabled || a.loading}
      className={cx(
        'inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary disabled:cursor-not-allowed disabled:opacity-50',
        a.danger ? 'text-status-danger hover:bg-red-50 dark:hover:bg-red-950/40' : 'text-ws-primary hover:bg-ws-subtle',
        className
      )}
      {...rest}
      {...(a.props || {})}
    >
      {a.loading ? <ArrowPathIcon className="h-4 w-4 animate-spin" /> : actIcon(a.icon)}
      {a.label}
    </button>
  );
});

const stopThen = (fn) => (e) => {
  e.stopPropagation();
  fn?.(e);
};

export function RowActions({ actions = [], max = 2, className = '', moreLabel = 'Thêm' }) {
  const [modal, modalCtx] = AntModal.useModal();
  const list = actions.filter(Boolean);
  // Hiện đủ nếu chỉ dư 1 (không tạo menu "Thêm" cho đúng 1 mục)
  const shown = list.length > max + 1 ? list.slice(0, max) : list;
  const rest = list.length > max + 1 ? list.slice(max) : [];
  return (
    <span
      className={cx('inline-flex flex-nowrap items-center justify-end gap-0.5', className)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {modalCtx}
      {shown.map((a) => (
        <React.Fragment key={a.key}>
          {withReason(withConfirm(<LinkAct a={a} onClick={a.confirm ? (e) => e.stopPropagation() : stopThen(a.onClick)} />, a), a)}
        </React.Fragment>
      ))}
      {rest.length > 0 && (
        <Dropdown
          trigger={['click']}
          placement="bottomRight"
          menu={{
            items: rest.map((a) => ({
              key: a.key,
              label: a.disabled && a.disabledReason ? `${a.label} – ${a.disabledReason}` : a.label,
              icon: actIcon(a.icon),
              danger: !!a.danger,
              disabled: a.disabled,
            })),
            onClick: ({ key, domEvent }) => {
              domEvent?.stopPropagation?.();
              const a = rest.find((x) => x.key === key);
              if (!a) return;
              if (a.confirm) {
                modal.confirm({
                  title: a.confirm.title,
                  content: a.confirm.description,
                  okText: a.confirm.okText || 'Đồng ý',
                  cancelText: a.confirm.cancelText || 'Huỷ',
                  okButtonProps: { danger: !!a.danger },
                  onOk: () => a.onClick?.(),
                });
              } else a.onClick?.();
            },
          }}
        >
          <LinkAct a={{ key: '__more', label: moreLabel, icon: EllipsisHorizontalIcon, props: { 'aria-label': 'Thao tác khác', title: 'Thao tác khác' } }} onClick={(e) => e.stopPropagation()} />
        </Dropdown>
      )}
    </span>
  );
}

/** Nút trong chân hộp thoại (ActionBar) */
function BarBtn({ a, variant }) {
  const btn = (
    <Btn
      variant={variant}
      icon={React.isValidElement(a.icon) ? undefined : a.icon}
      loading={a.loading}
      disabled={a.disabled}
      onClick={a.confirm ? undefined : a.onClick}
      type={a.type || 'button'}
      {...(a.props || {})}
    >
      {React.isValidElement(a.icon) ? a.icon : null}
      {a.label}
    </Btn>
  );
  return withReason(withConfirm(btn, a), a);
}

/** Chân hộp thoại: nguy hiểm bên trái · phụ + MỘT chính bên phải */
export function ActionBar({ danger = [], secondary = [], primary, className = '' }) {
  const d = danger.filter(Boolean);
  const s = secondary.filter(Boolean);
  return (
    <div className={cx('flex w-full flex-wrap items-center gap-2', className)}>
      <div className="flex flex-wrap items-center gap-2">
        {d.map((a) => (
          <React.Fragment key={a.key}>
            <BarBtn a={{ ...a, danger: true }} variant="danger-outline" />
          </React.Fragment>
        ))}
      </div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        {s.map((a) => (
          <React.Fragment key={a.key}>
            <BarBtn a={a} variant="secondary" />
          </React.Fragment>
        ))}
        {primary && <BarBtn a={primary} variant={primary.danger ? 'danger' : 'primary'} />}
      </div>
    </div>
  );
}

/** Nút đóng ở góc hộp thoại (điều khiển khung – được phép chỉ có icon, luôn có aria-label) */
export const DialogClose = ({ onClose, label = 'Đóng' }) => <IconBtn icon={XMarkIcon} label={label} variant="ghost" size="sm" onClick={onClose} />;

/**
 * Nút mở menu thao tác còn lại – chuẩn ERP: có NHÃN "Thêm" + icon (không dùng "⋯" trơn).
 * Tên truy cập giữ "Thao tác khác" (aria-label) cho trình đọc màn hình và kiểm thử tự động.
 * Dùng làm con của antd <Dropdown> hoặc headlessui <MenuButton as={MoreButton}>.
 */
export const MoreButton = React.forwardRef(function MoreButton({ label = 'Thêm', ariaLabel = 'Thao tác khác', className = '', ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={ariaLabel}
      title={ariaLabel}
      className={cx(
        'inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[13px] font-medium text-ws-primary transition-colors hover:bg-ws-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary',
        className
      )}
      {...props}
    >
      <EllipsisHorizontalIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {label}
    </button>
  );
});

/**
 * Chuẩn ERP: nút bị khoá phải nói rõ lý do. Bọc nút trong span có tooltip (nút disabled không nhận chuột).
 * reason rỗng → trả nguyên nút.
 */
export const WithReason = ({ reason, children }) =>
  reason ? (
    <Tooltip title={reason}>
      <span className="inline-flex cursor-not-allowed">{children}</span>
    </Tooltip>
  ) : (
    children
  );
