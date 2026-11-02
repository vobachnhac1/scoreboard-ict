/**
 * Thẻ cấu hình hình nền + màu chữ tiêu đề cho 1 bảng điểm, kèm xem trước.
 * Khoá cấu hình: bg_<key>_type | _color | _image | _opacity, header_title_color_<key>, header_desc_color_<key>.
 */
import React, { useRef } from 'react';
import { PhotoIcon, SparklesIcon, TrashIcon } from '@heroicons/react/24/outline';
import { cx, ui, Btn, IconBtn } from '../../../../components/ui';
import { suggestHeaderTextColor } from './fields';

const SERVER = 'http://localhost:6789';
const resolveUrl = (url) => (url.startsWith('http') ? url : `${SERVER}${url}`);

const Segmented = ({ value, options, onChange, label }) => (
  <div role="group" aria-label={label} className="inline-flex rounded-lg border border-slate-300 p-0.5 dark:border-slate-600">
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        aria-pressed={value === o.value}
        onClick={() => onChange(o.value)}
        className={cx(
          'h-8 rounded-md px-3 text-sm font-semibold transition-colors',
          value === o.value
            ? 'bg-blue-600 text-white'
            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700'
        )}
      >
        {o.label}
      </button>
    ))}
  </div>
);

const ColorRow = ({ id, label, value, fallback, onPick, inputProps, suggestions, t }) => (
  <div className="flex flex-col gap-1.5">
    <label htmlFor={id} className="text-sm font-semibold text-slate-700 dark:text-slate-300">
      {label}
    </label>
    <div className="flex items-center gap-2">
      <input
        type="color"
        aria-label={label}
        value={value || fallback}
        onChange={(e) => onPick(e.target.value)}
        className="h-9 w-11 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white p-0.5 dark:border-slate-600 dark:bg-slate-900"
      />
      <input id={id} type="text" placeholder={fallback} className={ui.input} {...inputProps} />
    </div>
    <div className="flex flex-wrap gap-1.5" aria-label={t('ui.config.suggested_colors', 'Màu gợi ý')}>
      {suggestions.map((s) => (
        <button
          key={s.hex}
          type="button"
          onClick={() => onPick(s.hex)}
          aria-label={`${s.name} (${s.contrast.toFixed(1)}:1)`}
          title={`${s.name} (${s.contrast.toFixed(1)}:1)`}
          className={cx(
            'h-6 w-6 rounded-full border border-slate-300 dark:border-slate-600',
            String(value || '').toLowerCase() === s.hex.toLowerCase() && 'ring-2 ring-blue-500 ring-offset-1 dark:ring-offset-slate-800'
          )}
          style={{ backgroundColor: s.hex }}
        />
      ))}
    </div>
  </div>
);

export default function BackgroundCard({ screen, watch, setValue, register, uploading, onFileChange, previewTitle, t }) {
  const { key, label } = screen;
  const fileRef = useRef(null);

  const bgType = watch(`bg_${key}_type`) || 'color';
  const bgColor = watch(`bg_${key}_color`) || '#1a1a2e';
  const bgOpacity = watch(`bg_${key}_opacity`) || 100;
  const bgImage = watch(`bg_${key}_image`) || '';
  const titleColor = watch(`header_title_color_${key}`);
  const descColor = watch(`header_desc_color_${key}`);
  const suggestions = suggestHeaderTextColor(bgColor, bgType);

  const autoSuggest = () => {
    if (suggestions.length >= 2) {
      // Ngẫu nhiên tiêu đề trong top 6, mô tả trong top 10 (khác tiêu đề)
      const titleIdx = Math.floor(Math.random() * Math.min(6, suggestions.length));
      setValue(`header_title_color_${key}`, suggestions[titleIdx].hex);
      let descIdx = Math.floor(Math.random() * Math.min(10, suggestions.length));
      while (descIdx === titleIdx) {
        descIdx = Math.floor(Math.random() * Math.min(10, suggestions.length));
      }
      setValue(`header_desc_color_${key}`, suggestions[descIdx].hex);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className={cx('text-sm font-bold', ui.text)}>{label}</h3>
        <Btn size="xs" variant="soft" icon={SparklesIcon} onClick={autoSuggest} title={t('config_system.auto_suggest_tooltip')}>
          {t('config_system.auto_suggest')}
        </Btn>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_240px]">
        {/* Điều khiển */}
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t('config_system.background_type')}</span>
            <Segmented
              label={t('config_system.background_type')}
              value={bgType}
              onChange={(v) => setValue(`bg_${key}_type`, v)}
              options={[
                { value: 'color', label: t('config_system.color') },
                { value: 'image', label: t('config_system.image') },
              ]}
            />
          </div>

          {bgType === 'color' && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`bg_${key}_color_text`} className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                {t('config_system.choose_color')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label={t('config_system.choose_color')}
                  value={bgColor}
                  onChange={(e) => setValue(`bg_${key}_color`, e.target.value)}
                  className="h-9 w-11 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white p-0.5 dark:border-slate-600 dark:bg-slate-900"
                />
                <input
                  id={`bg_${key}_color_text`}
                  type="text"
                  value={bgColor}
                  onChange={(e) => setValue(`bg_${key}_color`, e.target.value)}
                  placeholder="#1a1a2e"
                  className={ui.input}
                />
              </div>
            </div>
          )}

          {bgType === 'image' && (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t('config_system.upload_image')}</span>
              <div className="flex items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/jpg,image/png,image/gif,image/webp"
                  onChange={(e) => onFileChange(key, e)}
                  className="hidden"
                />
                <Btn
                  icon={PhotoIcon}
                  loading={uploading}
                  onClick={() => fileRef.current?.click()}
                >
                  {uploading ? t('config_system.uploading') : t('config_system.choose_image')}
                </Btn>
                {bgImage && (
                  <IconBtn
                    icon={TrashIcon}
                    variant="danger-outline"
                    label={t('config_system.delete_image')}
                    onClick={() => setValue(`bg_${key}_image`, '')}
                  />
                )}
              </div>
              {bgImage && <p className={cx('truncate text-xs', ui.muted)} title={bgImage}>{bgImage}</p>}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor={`bg_${key}_opacity`} className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              {t('config_system.opacity')}: {bgOpacity}%
            </label>
            <input
              id={`bg_${key}_opacity`}
              type="range"
              min="0"
              max="100"
              value={bgOpacity}
              onChange={(e) => setValue(`bg_${key}_opacity`, parseInt(e.target.value))}
              className="h-2 w-full cursor-pointer accent-blue-600"
            />
          </div>

          <div className="grid gap-4 border-t border-slate-200 pt-4 dark:border-slate-700 sm:grid-cols-2">
            <ColorRow
              id={`header_title_color_${key}`}
              label={t('ui.config.title_color', 'Màu tiêu đề')}
              value={titleColor}
              fallback="#FFFFFF"
              onPick={(hex) => setValue(`header_title_color_${key}`, hex)}
              inputProps={register(`header_title_color_${key}`)}
              suggestions={suggestions.slice(0, 8)}
              t={t}
            />
            <ColorRow
              id={`header_desc_color_${key}`}
              label={t('ui.config.desc_color', 'Màu mô tả')}
              value={descColor}
              fallback="#FDE047"
              onPick={(hex) => setValue(`header_desc_color_${key}`, hex)}
              inputProps={register(`header_desc_color_${key}`)}
              suggestions={suggestions.slice(0, 16)}
              t={t}
            />
          </div>
        </div>

        {/* Xem trước */}
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">{t('config_system.preview')}</span>
          <div
            className="relative flex aspect-video w-full flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border border-slate-300 px-3 text-center dark:border-slate-600"
            style={{
              backgroundColor: '#000000',
              backgroundImage:
                bgType === 'image' && bgImage
                  ? `linear-gradient(rgba(0,0,0,${1 - bgOpacity / 100}), rgba(0,0,0,${1 - bgOpacity / 100})), url(${resolveUrl(bgImage)})`
                  : 'none',
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          >
            {bgType === 'color' && <div className="absolute inset-0" style={{ backgroundColor: bgColor, opacity: bgOpacity / 100 }} />}
            <p className="relative z-10 line-clamp-2 text-base font-bold uppercase leading-tight" style={{ color: titleColor || '#FFFFFF' }}>
              {previewTitle}
            </p>
            <div className="relative z-10 h-0.5 w-16" style={{ backgroundColor: titleColor || '#FFFFFF' }} />
            <p className="relative z-10 text-xs font-semibold uppercase" style={{ color: descColor || '#FDE047' }}>
              {t('ui.config.preview_desc', 'Nội dung thi đấu')}
            </p>
            {bgType === 'image' && !bgImage && (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-900/60 text-xs text-slate-300">
                {t('ui.config.no_image', 'Chưa có hình ảnh')}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
