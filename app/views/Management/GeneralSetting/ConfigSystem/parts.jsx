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
    className={cx(ui.card, 'scroll-mt-4 !px-5 !pb-5 !pt-6', hidden && 'hidden', className)}
  >
    <SectionTitle title={title} description={description} actions={actions} className="mb-4 [&_p]:mt-2" />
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

/** Ô nhập (Figma M7): nhãn · ô · chú thích đơn vị bên dưới (vd "giây", "ms, 100–10000") */
export const UnitInput = ({ id, label, unit, inputProps, readOnly, locked, lockText, error, hidden, type = 'number', placeholder }) => (
  <div className={cx('flex flex-col gap-1', hidden && 'hidden')}>
    <label htmlFor={id} className={cx('text-sm font-medium', ui.text)}>
      {label}
    </label>
    <input
      id={id}
      type={type}
      inputMode={type === 'number' ? 'decimal' : undefined}
      readOnly={readOnly}
      placeholder={placeholder}
      aria-invalid={!!error}
      aria-describedby={unit || error || locked ? `${id}-hint` : undefined}
      className={cx(ui.input, error && '!border-status-danger', locked && 'cursor-not-allowed bg-ws-subtle')}
      {...inputProps}
    />
    {(error || locked || unit) && (
    <span id={`${id}-hint`} className="text-xs">
      {error ? (
        <span className="font-medium text-status-danger">{error}</span>
      ) : locked ? (
        <LockNote>{lockText}</LockNote>
      ) : unit ? (
        <span className={ui.muted}>{unit}</span>
      ) : null}
    </span>
    )}
  </div>
);

/** Hàng công tắc bật/tắt (Figma M7: công tắc bên trái, nhãn bên phải) */
export const ToggleRow = ({ id, label, checked, disabled, locked, lockText, onChange, hidden }) => (
  <div className={cx('flex items-start gap-3 py-1.5', hidden && 'hidden')}>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={`${id}-label`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative mt-px inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary/50 disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-ws-primary' : 'bg-ws-control'
      )}
    >
      <span
        aria-hidden="true"
        className={cx('inline-block h-4 w-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[18px]' : 'translate-x-0.5')}
      />
    </button>
    <div className="min-w-0">
      <span id={`${id}-label`} className={cx('text-sm', ui.text)}>
        {label}
      </span>
      {locked && (
        <div className="mt-0.5">
          <LockNote>{lockText}</LockNote>
        </div>
      )}
    </div>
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
      'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ws-primary/50 disabled:cursor-not-allowed disabled:opacity-60',
      checked
        ? 'border-ws-primary bg-ws-primary text-ws-on-primary hover:bg-ws-primary-hover'
        : 'border-dashed border-ws-control bg-ws-surface text-ws-muted hover:bg-ws-subtle',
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
