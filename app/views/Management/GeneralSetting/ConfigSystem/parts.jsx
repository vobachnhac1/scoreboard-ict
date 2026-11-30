/**
 * Thành phần nhỏ dùng riêng cho màn "Cấu hình thi đấu".
 */
import React from 'react';
import { CheckIcon, LockClosedIcon } from '@heroicons/react/24/outline';
import { cx, ui, SectionTitle } from '../../../../components/ui';

/** Một nhóm cài đặt (thẻ) – id dùng cho mục lục bên trái. */
export const SettingSection = ({ id, title, description, actions, hidden, children, className = '' }) => (
  <section
    id={`cfg-${id}`}
    data-cfg-section={id}
    aria-label={title}
    className={cx(ui.card, 'scroll-mt-4 p-5', hidden && 'hidden', className)}
  >
    <SectionTitle title={title} description={description} actions={actions} className="mb-4" />
    {children}
  </section>
);

/** Ghi chú "bị khoá theo gói" */
export const LockNote = ({ children }) => (
  <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
    <LockClosedIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    {children}
  </span>
);

/** Ô nhập có đơn vị (giây, ms, điểm…) */
export const UnitInput = ({ id, label, unit, inputProps, readOnly, locked, lockText, error, hidden, type = 'number', placeholder }) => (
  <div className={cx('flex flex-col gap-1', hidden && 'hidden')}>
    <label htmlFor={id} className="text-sm font-semibold text-slate-700 dark:text-slate-300">
      {label}
    </label>
    <div
      className={cx(
        'flex h-9 overflow-hidden rounded-lg border focus-within:ring-2 focus-within:ring-blue-500/30',
        error ? 'border-red-400 dark:border-red-500' : 'border-slate-300 focus-within:border-blue-500 dark:border-slate-600',
        locked ? 'bg-slate-100 dark:bg-slate-800' : 'bg-white dark:bg-slate-900'
      )}
    >
      <input
        id={id}
        type={type}
        inputMode={type === 'number' ? 'decimal' : undefined}
        readOnly={readOnly}
        placeholder={placeholder}
        aria-invalid={!!error}
        className={cx(
          'min-w-0 flex-1 border-0 bg-transparent px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-0 dark:text-slate-100',
          locked && 'cursor-not-allowed'
        )}
        {...inputProps}
      />
      {unit && (
        <span className="flex items-center border-l border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-400">
          {unit}
        </span>
      )}
    </div>
    {error ? (
      <span className="text-xs font-medium text-red-600 dark:text-red-400">{error}</span>
    ) : locked ? (
      <LockNote>{lockText}</LockNote>
    ) : null}
  </div>
);

/** Hàng công tắc bật/tắt */
export const ToggleRow = ({ id, label, checked, disabled, locked, lockText, onChange, hidden }) => (
  <div className={cx('flex items-center justify-between gap-3 py-2.5', hidden && 'hidden')}>
    <div className="min-w-0">
      <span id={`${id}-label`} className="text-sm text-slate-700 dark:text-slate-200">
        {label}
      </span>
      {locked && (
        <div className="mt-0.5">
          <LockNote>{lockText}</LockNote>
        </div>
      )}
    </div>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={`${id}-label`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-blue-600 dark:bg-blue-500' : 'bg-slate-300 dark:bg-slate-600'
      )}
    >
      <span
        aria-hidden="true"
        className={cx('inline-block h-4 w-4 rounded-full bg-white transition-transform', checked ? 'translate-x-6' : 'translate-x-1')}
      />
    </button>
  </div>
);

/** Chip bật/tắt cho nút bảng điểm */
export const ToggleChip = ({ label, title, checked, disabled, locked, onChange, hidden }) => (
  <button
    type="button"
    aria-pressed={checked}
    title={title}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={cx(
      'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 disabled:cursor-not-allowed disabled:opacity-60',
      checked
        ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
        : 'border-dashed border-slate-400 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-500 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700',
      hidden && 'hidden'
    )}
  >
    {locked ? (
      <LockClosedIcon className="h-3.5 w-3.5" aria-hidden="true" />
    ) : checked ? (
      <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />
    ) : null}
    {label}
  </button>
);
