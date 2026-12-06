/**
 * Màn "Cấu hình thi đấu" (cấu hình hệ thống).
 * Bố cục: mục lục nhóm bên trái + nội dung cuộn bên phải + thanh lưu dính đáy.
 * Dữ liệu: redux configSystem (fetchConfigSystem / updateConfigSystem); quyền theo license (preset tier).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import axios from 'axios';
import { message } from 'antd';
import useConfirmModal from '../../../../hooks/useConfirmModal';
import ConfirmModal from '../../../../components/ConfirmModal';
import { ChevronDownIcon, ChevronRightIcon, MagnifyingGlassIcon, XCircleIcon } from '@heroicons/react/24/outline';
import useLeaveGuard from '../../Draw/components/useLeaveGuard';
import { useAppDispatch, useAppSelector } from '../../../../config/redux/store';
import { fetchConfigSystem, updateConfigSystem } from '../../../../config/redux/controller/configSystemSlice';
import { KEYBOARD_MODES, getConfigPresetsByTier } from '../../../BangDiemDoiKhang/keyboardConfig';
import { cx, ui, Btn, PageHeader, EmptyState, Field, Kbd, SearchField, WithReason, WsDialog } from '../../../../components/ui';
import {
  norm,
  getInfoFields,
  getTimeFields,
  getScoreFields,
  getSelectFields,
  getModeGroups,
  getButtonGroups,
  getBackgroundScreens,
  getFieldLabelMap,
} from './fields';
import { SettingSection, UnitInput, ToggleRow, ToggleChip, LockNote } from './parts';
import BackgroundCard from './BackgroundCard';
import LogoSection from './LogoSection';

// FLAG: Bật true để mở toàn bộ quyền cấu hình (Bỏ qua giới hạn License/Preset)
const DEBUG_UNLOCK_ALL_CONFIG = false;

const PRESET_META_KEYS = ['disabledFields', 'hiddenGroups', 'hiddenFields'];

// Helper: chuỗi "a,b" hoặc mảng → mảng
const parseStoreConfig = (value) => {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') return value.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
};

// Khoảng hợp lệ của các ô số – GIỐNG ràng buộc server (server/controllers/admin.controller.js CONFIG_RULES)
// để báo lỗi ngay dưới ô thay vì gửi lên rồi mới bị từ chối.
// Figma M7: thời gian nhập phút:giây (lưu vẫn bằng giây). Nhập số trơn vẫn hiểu là giây.
const TIME_FIELDS = ['thoi_gian_thi_dau', 'thoi_gian_nghi', 'thoi_gian_hiep_phu', 'thoi_gian_y_te'];
const secToMinSec = (v) => {
  if (v === '' || v === null || v === undefined) return '';
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return String(v);
  const sec = Math.round(n);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};
const parseMinSec = (raw) => {
  const v = String(raw ?? '').trim();
  if (/^\d+$/.test(v)) return Number(v);
  const m = /^(\d+):([0-5]\d)$/.exec(v);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};
const timesToForm = (obj) => {
  const o = { ...obj };
  TIME_FIELDS.forEach((k) => { if (k in o) o[k] = secToMinSec(o[k]); });
  return o;
};

const NUMBER_RULES = {
  thoi_gian_tinh_diem: { int: true, min: 100, max: 10000 },
  thoi_gian_thi_dau: { min: 0 },
  thoi_gian_nghi: { min: 0 },
  thoi_gian_hiep_phu: { min: 0 },
  thoi_gian_y_te: { min: 0 },
  khoang_diem_tuyet_toi: { min: 0 },
  diem_don_chan: {},
  diem_nga: {},
  diem_bien_tru: {},
  diem_bien_cong: {},
};

// So sánh giá trị "lỏng" (input trả về chuỗi, server trả về số)
const valueKey = (v) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export default function ConfigSystem() {
  const { modalProps } = useConfirmModal();
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  // @ts-ignore
  const { data, loading } = useAppSelector((state) => state.configSystem);
  // @ts-ignore
  const { packageName: originalPackageName, features: originalFeatures, config_presets } = useAppSelector((state) => state.license);

  const packageName = DEBUG_UNLOCK_ALL_CONFIG ? 'enterprise' : originalPackageName;
  const features = useMemo(
    () => ({
      ...(DEBUG_UNLOCK_ALL_CONFIG
        ? { ...originalFeatures, forced_keyboard_mode: null, allowed_keyboard_modes: Object.keys(KEYBOARD_MODES) }
        : originalFeatures),
      config_presets,
    }),
    [originalFeatures, config_presets]
  );

  const {
    register,
    handleSubmit,
    formState: { errors },
    watch,
    setValue,
    getValues,
    reset,
  } = useForm({
    defaultValues: { keyboard_mode: 'default', ...data },
  });

  // Ảnh chụp giá trị form sau khi tải (để đếm "thay đổi chưa lưu" và khôi phục)
  const [baseline, setBaseline] = useState(null);
  const [uploadingBg, setUploadingBg] = useState(null); // 'quyen' | 'doikhang' | 'vonhac'
  const [query, setQuery] = useState('');
  const [activeSection, setActiveSection] = useState('info');
  const [submitError, setSubmitError] = useState('');
  // Chuẩn ERP: nhóm ít dùng (nút bảng điểm, hình nền) thu gọn mặc định – mở khi bấm mục lục / tìm kiếm
  const [openAdvanced, setOpenAdvanced] = useState({ buttons: false, background: false });
  const isOpen = (id) => !(id in openAdvanced) || openAdvanced[id] || !!query;
  const toggleSection = (id) => setOpenAdvanced((m) => ({ ...m, [id]: !m[id] }));

  useEffect(() => {
    dispatch(fetchConfigSystem());
  }, [dispatch]);

  const initialPresetApplied = useRef(false);
  const lastResetData = useRef(null);

  useEffect(() => {
    if (!data) return;
    // Chỉ nạp lại form khi DỮ LIỆU cấu hình đổi (mở màn / lưu / tải lại). Trạng thái license được làm mới
    // định kỳ (features là object mới) KHÔNG được xoá những gì người dùng đang nhập dở.
    if (lastResetData.current === data) {
      if (features?.forced_keyboard_mode && getValues('keyboard_mode') !== features.forced_keyboard_mode) {
        setValue('keyboard_mode', features.forced_keyboard_mode);
      }
      return;
    }
    lastResetData.current = data;
    {
      // Nếu server không có keyboard_mode → mặc định
      const mergedData = { keyboard_mode: 'default', ...data };
      // Online Server ép cứng keyboard_mode
      if (features?.forced_keyboard_mode) {
        mergedData.keyboard_mode = features.forced_keyboard_mode;
      }
      reset(timesToForm(mergedData));

      // Áp dụng preset lần đầu
      if (!initialPresetApplied.current) {
        const preset = getConfigPresetsByTier(packageName, 'default', features);
        Object.entries(preset).forEach(([key, value]) => {
          if (!PRESET_META_KEYS.includes(key)) setValue(key, TIME_FIELDS.includes(key) ? secToMinSec(value) : value);
        });
        initialPresetApplied.current = true;
      }
      // Chụp mốc sau khi ô màu (input type=color) đồng bộ giá trị DOM (rỗng → #000000) – nếu chụp ngay,
      // vừa mở màn đã báo "6 thay đổi chưa lưu" dù người dùng chưa sửa gì
      setBaseline(getValues());
      requestAnimationFrame(() => requestAnimationFrame(() => setBaseline(getValues())));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, reset, packageName, features]);

  // Chế độ bàn phím theo license → tự áp preset khi thay đổi
  const selectedKeyboardMode = features?.allowed_keyboard_modes?.length > 0 ? features.allowed_keyboard_modes[0] : 'default';
  const prevKeyboardMode = useRef(selectedKeyboardMode);
  useEffect(() => {
    if (selectedKeyboardMode && prevKeyboardMode.current !== selectedKeyboardMode) {
      const preset = getConfigPresetsByTier(packageName, selectedKeyboardMode, features);
      Object.entries(preset).forEach(([key, value]) => {
        if (!PRESET_META_KEYS.includes(key)) setValue(key, TIME_FIELDS.includes(key) ? secToMinSec(value) : value);
      });
    }
    prevKeyboardMode.current = selectedKeyboardMode;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKeyboardMode, packageName, features]);

  // Quy tắc theo tier/license
  const currentMergedConfig = useMemo(() => getConfigPresetsByTier(packageName, 'default', features), [packageName, features]);

  const disabledFields = DEBUG_UNLOCK_ALL_CONFIG
    ? []
    : [...new Set([...(currentMergedConfig?.disabledFields || []), ...parseStoreConfig(data?.disabledFields)])];
  const hiddenFields = DEBUG_UNLOCK_ALL_CONFIG
    ? []
    : [...new Set([...(currentMergedConfig?.hiddenFields || []), ...parseStoreConfig(data?.hiddenFields)])];
  const allowedOptions = DEBUG_UNLOCK_ALL_CONFIG
    ? {}
    : {
        ...(currentMergedConfig?.allowedOptions || {}),
        ...(typeof data?.allowedOptions === 'object' ? data.allowedOptions : {}),
      };

  // Figma M7: nói rõ gói cần thiết
  const lockText = t('ui.config.locked_plan', 'Cần gói Nâng cao');

  /* ---------------- Định nghĩa trường ---------------- */
  const infoFields = getInfoFields(t);
  const timeFields = getTimeFields(t);
  const scoreFields = getScoreFields(t);
  const selectFields = getSelectFields(t, allowedOptions);
  const modeGroups = getModeGroups(t);
  const buttonGroups = getButtonGroups(t);
  const backgroundScreens = getBackgroundScreens(t);
  const labelMap = useMemo(() => getFieldLabelMap(t), [t]);

  const SECTIONS = [
    { id: 'info', title: t('ui.config.sec_info', 'Thông tin giải') },
    { id: 'time', title: t('ui.config.sec_time', 'Thời gian & luật') },
    { id: 'scoring', title: t('ui.config.sec_scoring', 'Hệ điểm & giám định') },
    { id: 'modes', title: t('ui.config.sec_modes', 'Chế độ áp dụng') },
    { id: 'buttons', title: t('ui.config.sec_buttons', 'Nút trên bảng điểm') },
    { id: 'background', title: t('ui.config.sec_background', 'Hình nền & màu chữ') },
    { id: 'logo', title: t('ui.config.sec_logo', 'Logo') },
  ];
  const sectionTitle = (id) => SECTIONS.find((s) => s.id === id)?.title;

  /* ---------------- Tìm cài đặt ---------------- */
  const q = norm(query);
  const matches = (...texts) => !q || texts.some((s) => norm(s).includes(q));
  const notHidden = (f) => f.alwaysShow || !hiddenFields.includes(f.name);

  const sectionItems = {
    info: infoFields.filter(notHidden).map((f) => f.label),
    time: timeFields.filter(notHidden).map((f) => f.label),
    scoring: [...selectFields, ...scoreFields].filter(notHidden).map((f) => f.label),
    modes: modeGroups.flatMap((g) => [g.title, ...g.items.filter(notHidden).map((f) => f.label)]),
    buttons: buttonGroups.flatMap((g) => [g.title, ...g.items.filter(notHidden).flatMap((f) => [f.label, f.long])]),
    background: [
      ...backgroundScreens.map((s) => s.label),
      t('config_system.color'),
      t('config_system.image'),
      t('config_system.opacity'),
      t('ui.config.title_color', 'Màu tiêu đề'),
      t('ui.config.desc_color', 'Màu mô tả'),
    ],
    logo: [t('config_system.logo_management_title')],
  };
  const titleHit = (id) => matches(sectionTitle(id));
  const sectionVisible = (id) => !q || titleHit(id) || sectionItems[id].some((s) => matches(s));
  // Ô có khớp tìm kiếm không (khi tiêu đề nhóm khớp → hiện cả nhóm)
  const itemHidden = (sectionId, ...texts) => !!q && !titleHit(sectionId) && !matches(...texts);
  const visibleSections = SECTIONS.filter((s) => sectionVisible(s.id));

  /* ---------------- Theo dõi thay đổi ---------------- */
  const values = watch();
  const changedKeys = useMemo(() => {
    if (!baseline) return [];
    const keys = new Set([...Object.keys(baseline), ...Object.keys(values || {})]);
    return [...keys].filter((k) => valueKey(baseline[k]) !== valueKey(values?.[k]));
  }, [baseline, values]);
  // Figma M7: logo là bản nháp, lưu cùng nút "Lưu cấu hình"
  const logoRef = useRef(null);
  const [logoDirty, setLogoDirty] = useState(false);
  const changedLabels = [
    ...new Set([...changedKeys.map((k) => labelMap[k] || k), ...(logoDirty ? [sectionTitle('logo')] : [])]),
  ];
  const dirty = changedKeys.length > 0 || logoDirty;

  const revertChanges = () => {
    if (baseline) reset(baseline);
    logoRef.current?.revert();
    setSubmitError('');
  };

  /* ---------------- Mục lục: cuộn tới mục & theo dõi mục đang xem ---------------- */
  const goToSection = (id) => {
    setActiveSection(id);
    if (id in openAdvanced) setOpenAdvanced((m) => ({ ...m, [id]: true }));
    document.getElementById(`cfg-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const nodes = document.querySelectorAll('[data-cfg-section]');
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveSection(visible[0].target.getAttribute('data-cfg-section'));
      },
      { rootMargin: '0px 0px -65% 0px', threshold: 0 }
    );
    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [query]);

  /* ---------------- Lưu / tải lại ---------------- */
  const onSubmit = (formData) => {
    if (!formData) return;
    setSubmitError('');
    // Đảm bảo keyboard_mode luôn có giá trị
    if (!formData.keyboard_mode) {
      formData.keyboard_mode = 'vovinam';
    }
    TIME_FIELDS.forEach((k) => { if (k in formData) formData[k] = parseMinSec(formData[k]); });
    // Chuẩn ERP: thông báo thành công nói rõ đã đổi gì
    const savedLabels = changedLabels.slice();
    const saveConfig = changedKeys.length > 0 || !logoDirty
      ? dispatch(updateConfigSystem(formData)).unwrap()
      : Promise.resolve();
    saveConfig
      .then(() => logoRef.current?.commit())
      .then(() => {
        const what = savedLabels.length
          ? ` ${t('ui.config.saved_what', 'Đã đổi')}: ${savedLabels.slice(0, 4).join(', ')}${savedLabels.length > 4 ? ` +${savedLabels.length - 4}` : ''}.`
          : '';
        message.success(`${t('ui.config.saved', 'Đã lưu cấu hình.')}${what}`);
        dispatch(fetchConfigSystem());
      })
      .catch((error) => {
        console.error(t('config_system.error_save'), error);
        setSubmitError(
          typeof error === 'string' && error ? error : t('ui.config.save_failed', 'Lưu cấu hình thất bại. Vui lòng thử lại.')
        );
      });
  };

  // Trường bắt buộc bị trống → báo & cuộn tới ô lỗi đầu tiên
  const onInvalid = (errs) => {
    const first = Object.keys(errs || {})[0];
    const list = Object.values(errs || {});
    const missing = list.filter((e) => e?.type === 'required').length;
    const invalid = list.length - missing;
    const parts = [];
    if (missing) parts.push(t('ui.config.invalid', { defaultValue: 'Còn {{count}} ô bắt buộc chưa nhập.', count: missing }));
    if (invalid) parts.push(t('ui.config.invalid_values', { defaultValue: '{{count}} ô có giá trị không hợp lệ.', count: invalid }));
    setSubmitError(parts.join(' '));
    if (first) {
      setQuery('');
      setTimeout(() => {
        const el = document.getElementById(first);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el?.focus?.({ preventScroll: true });
      }, 0);
    }
  };

  const save = handleSubmit(onSubmit, onInvalid);
  const invalidCount = Object.keys(errors || {}).length;
  const goToFirstError = () => {
    const first = Object.keys(errors || {})[0];
    if (!first) return;
    setQuery('');
    setTimeout(() => {
      const el = document.getElementById(first);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus?.({ preventScroll: true });
    }, 0);
  };

  // Rời màn khi còn thay đổi chưa lưu → hỏi lại (menu trái, liên kết nội bộ)
  const guard = useLeaveGuard(dirty && !loading);

  // Ctrl/⌘ S → lưu cấu hình
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 's' || e.key === 'S')) {
        if (document.querySelector('[role="dialog"]')) return;
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /* ---------------- Ảnh nền ---------------- */
  const handleUploadBackgroundImage = async (screenKey, file) => {
    if (!file) return;
    setUploadingBg(screenKey);
    try {
      const formData = new FormData();
      formData.append('image', file);
      const response = await axios.post('http://localhost:6789/api/config/upload/background', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (response.data.success) {
        setValue(`bg_${screenKey}_image`, response.data.url);
        setValue(`bg_${screenKey}_type`, 'image');
      }
    } catch (error) {
      console.error(` Lỗi khi upload background ${screenKey}:`, error);
      message.error(`${t('config_system.error_upload_bg')}: ${error.response?.data?.message || error.message}`);
    } finally {
      setUploadingBg(null);
    }
  };

  const handleBgFileChange = (screenKey, event) => {
    const file = event.target.files[0];
    event.target.value = ''; // cho phép chọn lại cùng 1 tệp
    if (!file) return;
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      message.error(t('config_system.error_image_format'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      message.error(t('config_system.error_file_size'));
      return;
    }
    handleUploadBackgroundImage(screenKey, file);
  };

  /* ---------------- Render helpers ---------------- */
  const requiredRule = (label, name) => {
    const rule = { required: `${label} ${t('config_system.required')}` };
    const num = NUMBER_RULES[name];
    if (TIME_FIELDS.includes(name)) {
      rule.validate = (raw) => {
        if (raw === '' || raw == null) return true;
        return Number.isFinite(parseMinSec(raw)) || t('ui.config.invalid_minsec', {
          defaultValue: '{{label}} không hợp lệ (nhập phút:giây, ví dụ 2:00)',
          label,
        });
      };
      return rule;
    }
    if (num) {
      rule.validate = (raw) => {
        if (raw === '' || raw == null) return true; // để "required" báo
        const n = Number(raw);
        const bad = !Number.isFinite(n) || (num.int && !Number.isInteger(n))
          || (num.min !== undefined && n < num.min) || (num.max !== undefined && n > num.max);
        if (!bad) return true;
        const range = num.min !== undefined && num.max !== undefined ? `${num.min}–${num.max}`
          : num.min !== undefined ? `≥ ${num.min}` : '';
        return t('ui.config.invalid_number', {
          defaultValue: '{{label}} không hợp lệ{{range}}',
          label,
          range: range ? ` (${range})` : '',
        });
      };
    }
    return rule;
  };

  const renderUnitInput = (sectionId, f, type = 'number') => {
    const locked = disabledFields.includes(f.name);
    return (
      <UnitInput
        key={f.name}
        id={f.name}
        label={f.label}
        unit={TIME_FIELDS.includes(f.name) ? t('ui.config.unit_minsec', 'phút:giây') : NUMBER_RULES[f.name]?.min !== undefined && NUMBER_RULES[f.name]?.max !== undefined
          ? `${f.unit}, ${NUMBER_RULES[f.name].min}–${NUMBER_RULES[f.name].max}` : f.unit}
        type={TIME_FIELDS.includes(f.name) ? 'text' : type}
        placeholder={TIME_FIELDS.includes(f.name) ? '3:00' : f.placeholder}
        readOnly={loading || locked}
        locked={locked}
        lockText={lockText}
        error={errors[f.name]?.message}
        hidden={itemHidden(sectionId, f.label)}
        inputProps={register(f.name, requiredRule(f.label, f.name))}
      />
    );
  };

  const setSwitch = useCallback((name, on) => setValue(name, on ? 1 : 0), [setValue]);

  const previewTitle = values?.ten_giai_dau || t('ui.config.preview_title', 'Tên giải đấu');

  return (
    <div>
      <ConfirmModal {...modalProps} />
      <PageHeader
        eyebrow={t('ui.nav.group_prepare', 'Chuẩn bị giải')}
        title={t('ui.config.title', 'Cấu hình thi đấu')}
        actions={
          <SearchField
            id="cfg-search"
            label={t('ui.config.search', 'Tìm cài đặt')}
            value={query}
            onChange={setQuery}
            placeholder={t('ui.config.search_placeholder', 'Tìm cài đặt (vd: hiệp phụ, cảnh cáo)')}
            className="w-[300px]"
          />
        }
      />

      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        {/* Mục lục */}
        <nav aria-label={t('ui.config.nav', 'Nhóm cài đặt')} className="lg:sticky lg:top-0 lg:w-[200px] lg:shrink-0">
          <ul className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
            {visibleSections.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  aria-current={activeSection === s.id ? 'true' : undefined}
                  onClick={() => goToSection(s.id)}
                  className={cx(
                    'w-full whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm transition-colors',
                    activeSection === s.id
                      ? 'bg-ws-subtle font-medium text-ws-text'
                      : 'text-ws-muted hover:bg-ws-subtle hover:text-ws-text'
                  )}
                >
                  {s.title}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {/* Nội dung */}
        <form onSubmit={save} className="flex min-w-0 flex-1 flex-col gap-4" noValidate>
          {visibleSections.length === 0 && (
            <div className={ui.card}>
              <EmptyState
                icon={MagnifyingGlassIcon}
                title={t('ui.config.no_match', 'Không tìm thấy cài đặt phù hợp')}
                action={
                  <Btn size="sm" onClick={() => setQuery('')}>
                    {t('ui.config.clear_search', 'Xoá tìm kiếm')}
                  </Btn>
                }
              />
            </div>
          )}

          {/* 1. Thông tin giải */}
          <SettingSection id="info" title={sectionTitle('info')} hidden={!sectionVisible('info')}>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {infoFields.filter(notHidden).map((f) => {
                const hide = itemHidden('info', f.label);
                if (f.type === 'textarea') {
                  return (
                    <Field key={f.name} label={f.label} htmlFor={f.name} error={errors[f.name]?.message} className={cx('sm:col-span-2 xl:col-span-3', hide && 'hidden')}>
                      <textarea
                        id={f.name}
                        readOnly={loading}
                        rows={f.rows}
                        placeholder={f.placeholder}
                        className={cx(ui.input, 'h-auto resize-y py-2')}
                        {...register(f.name)}
                      />
                    </Field>
                  );
                }
                if (f.optional) {
                  return (
                    <Field key={f.name} label={f.label} htmlFor={f.name} error={errors[f.name]?.message} className={cx(f.wide && 'sm:col-span-2 xl:col-span-3', hide && 'hidden')}>
                      <input id={f.name} type="text" readOnly={loading} placeholder={f.placeholder} className={ui.input} {...register(f.name)} />
                    </Field>
                  );
                }
                return renderUnitInput('info', f, f.type || 'text');
              })}
            </div>
          </SettingSection>

          {/* 2. Thời gian & luật */}
          <SettingSection
            id="time"
            title={sectionTitle('time')}
            description={t('ui.config.sec_time_desc', 'Áp dụng mặc định cho mọi trận đấu.')}
            hidden={!sectionVisible('time')}
          >
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {timeFields.filter(notHidden).map((f) => renderUnitInput('time', f))}
            </div>
          </SettingSection>

          {/* 3. Hệ điểm & giám định */}
          <SettingSection id="scoring" title={sectionTitle('scoring')} hidden={!sectionVisible('scoring')}>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {selectFields.filter(notHidden).map(({ name, label, options }) => {
                const locked = disabledFields.includes(name);
                const allowed = Array.isArray(allowedOptions[name]) ? allowedOptions[name].map(String) : null;
                return (
                  <div key={name} className={cx('flex flex-col gap-1', itemHidden('scoring', label) && 'hidden')}>
                    <label htmlFor={name} className={cx('text-sm font-medium', ui.text)}>
                      {label}
                    </label>
                    <select
                      id={name}
                      disabled={loading || locked}
                      className={cx(ui.select, errors[name] && '!border-status-danger', locked && 'cursor-not-allowed bg-ws-subtle')}
                      {...register(name, requiredRule(label))}
                    >
                      <option value="">
                        -- {t('config_system.select')} {label.toLowerCase()} --
                      </option>
                      {options
                        .filter((option) => (allowed ? allowed.includes(option.value) : true))
                        .map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                    </select>
                    {errors[name] ? (
                      <span className="text-xs font-medium text-status-danger">{errors[name].message}</span>
                    ) : locked ? (
                      <LockNote>{lockText}</LockNote>
                    ) : allowed ? (
                      <LockNote>
                        {t('ui.config.allowed_only', { defaultValue: 'Gói hiện tại chỉ cho phép: {{values}}', values: allowed.join(', ') })}
                      </LockNote>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <div className="mt-4">
              <h3 className="sr-only">{t('ui.config.score_values', 'Giá trị điểm')}</h3>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {scoreFields.filter(notHidden).map((f) => renderUnitInput('scoring', f))}
              </div>
            </div>
          </SettingSection>

          {/* 4. Chế độ áp dụng */}
          <SettingSection id="modes" title={sectionTitle('modes')} hidden={!sectionVisible('modes')}>
            <div className="flex flex-wrap gap-x-12 gap-y-4">
              {modeGroups.map((g) => {
                const items = g.items.filter(notHidden);
                const groupHit = matches(g.title);
                const allHidden = items.every((f) => itemHidden('modes', f.label) && !groupHit);
                return (
                  <div key={g.key} className={cx(allHidden && 'hidden')}>
                    <h3 className={cx('mb-1.5 text-xs', ui.muted)}>{g.title}</h3>
                    <div className="flex flex-col">
                      {items.map((f) => {
                        const locked = disabledFields.includes(f.name);
                        return (
                          <ToggleRow
                            key={f.name}
                            id={`sw-${f.name}`}
                            label={f.label}
                            checked={values?.[f.name] === 1}
                            disabled={loading || locked}
                            locked={locked}
                            lockText={lockText}
                            hidden={!groupHit && itemHidden('modes', f.label)}
                            onChange={(on) => {
                              if (!locked) setSwitch(f.name, on);
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </SettingSection>

          {/* 5. Nút trên bảng điểm */}
          <SettingSection
            id="buttons"
            title={sectionTitle('buttons')}
            description={t('ui.config.sec_buttons_desc', 'Bấm để bật / tắt. Nút tắt sẽ không hiện trên bảng điểm.')}
            hidden={!sectionVisible('buttons')}
            actions={<CollapseBtn id="buttons" open={isOpen('buttons')} onToggle={toggleSection} t={t} />}
          >
            <div id="cfg-body-buttons" className={cx('flex flex-col gap-4', !isOpen('buttons') && 'hidden')}>
              {buttonGroups.map((g) => {
                const items = g.items.filter(notHidden);
                const groupHit = matches(g.title);
                const hiddenOf = (f) => !groupHit && itemHidden('buttons', f.label, f.long);
                if (items.length === 0 || items.every(hiddenOf)) return null;
                const editable = items.filter((f) => !disabledFields.includes(f.name));
                const allOn = editable.every((f) => values?.[f.name] === 1);
                return (
                  <div key={g.key} className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4">
                    <div className="flex items-center justify-between gap-2 sm:w-40 sm:shrink-0 sm:flex-col sm:items-start sm:pt-1">
                      <span className={cx('text-sm font-medium', ui.text)}>{g.title}</span>
                      <Btn
                        size="xs"
                        variant="ghost"
                        className="-ml-2.5"
                        disabled={loading || editable.length === 0 || allOn}
                        onClick={() => editable.forEach((f) => setSwitch(f.name, true))}
                      >
                        {t('ui.config.enable_all', 'Bật tất cả')}
                      </Btn>
                    </div>
                    <div className="flex flex-1 flex-wrap gap-2">
                      {items.map((f) => {
                        const locked = disabledFields.includes(f.name);
                        return (
                          <ToggleChip
                            key={f.name}
                            label={f.label}
                            title={locked ? `${f.long} – ${lockText}` : f.long}
                            checked={values?.[f.name] === 1}
                            disabled={loading || locked}
                            locked={locked}
                            hidden={hiddenOf(f)}
                            onChange={(on) => {
                              if (!locked) setSwitch(f.name, on);
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </SettingSection>

          {/* 6. Hình nền & màu chữ */}
          <SettingSection
            id="background"
            title={sectionTitle('background')}
            description={t('ui.config.sec_background_desc', 'Nền và màu chữ tiêu đề cho từng bảng điểm.')}
            hidden={!sectionVisible('background')}
            actions={<CollapseBtn id="background" open={isOpen('background')} onToggle={toggleSection} t={t} />}
          >
            <div id="cfg-body-background" className={cx('flex flex-col gap-4', !isOpen('background') && 'hidden')}>
              {backgroundScreens.map((screen) => (
                <BackgroundCard
                  key={screen.key}
                  screen={screen}
                  watch={watch}
                  setValue={setValue}
                  register={register}
                  uploading={uploadingBg === screen.key}
                  onFileChange={handleBgFileChange}
                  previewTitle={previewTitle}
                  t={t}
                />
              ))}
            </div>
          </SettingSection>

          {/* 7. Logo (lưu ngay qua API riêng) */}
          <LogoSection ref={logoRef} onDirtyChange={setLogoDirty} t={t} title={sectionTitle('logo')} hidden={!sectionVisible('logo')} />

          {/* Thanh lưu (Figma M7: thẻ nổi sáng ở đáy) – luôn thấy, lỗi lưu hiện thành 1 dòng nổi bật */}
          <div
            role="status"
            className={cx(ui.card, 'sticky bottom-4 z-20 mt-2 flex flex-wrap items-center gap-3 px-4 py-3 shadow-[0_8px_24px_rgba(0,0,0,0.08)]', submitError && '!border-status-danger')}
          >
            <div className="min-w-[240px] flex-1 text-sm">
              {submitError ? (
                // Chuẩn ERP: dải nhấn viền trái → không bo góc
                <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-l-4 border-l-status-danger bg-red-50 px-3 py-2 text-red-900 dark:bg-red-950/40 dark:text-red-100">
                  <XCircleIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <p className="min-w-0 flex-1 break-words">
                    <b className="font-semibold">{t('ui.config.not_saved', 'Chưa lưu được cấu hình')}</b>
                    {' · '}
                    <span>{submitError}</span>
                  </p>
                  {invalidCount > 0 && (
                    <Btn size="sm" onClick={goToFirstError}>
                      {t('ui.config.go_first_error', 'Tới ô lỗi')}
                    </Btn>
                  )}
                </div>
              ) : dirty ? (
                <span className={cx('font-medium', ui.text)}>
                  {t('ui.config.unsaved', { defaultValue: '{{count}} thay đổi chưa lưu', count: changedLabels.length })}
                  <span className="font-normal">
                    {' · '}
                    {changedLabels.slice(0, 3).join(', ')}
                    {changedLabels.length > 3 ? ` +${changedLabels.length - 3}` : ''}
                  </span>
                </span>
              ) : (
                <span className={ui.muted}>{t('ui.config.no_changes', 'Không có thay đổi chưa lưu')}</span>
              )}
            </div>
            <Btn variant="secondary" onClick={revertChanges} disabled={!dirty || loading}>
              {t('ui.config.revert', 'Huỷ thay đổi')}
            </Btn>
            {/* Chuẩn ERP: nút chính khoá khi chưa có gì để lưu – có lý do */}
            <WithReason reason={!dirty && !submitError && !loading ? t('ui.config.save_disabled', 'Chưa có thay đổi nào để lưu') : null}>
              <Btn variant="primary" onClick={save} loading={loading} disabled={!dirty && !submitError}>
                {loading ? t('config_system.saving') : t('config_system.save_config')}
                <span aria-hidden="true">
                  <Kbd className="border-ws-on-primary text-ws-on-primary">Ctrl S</Kbd>
                </span>
              </Btn>
            </WithReason>
          </div>
        </form>
      </div>

      {/* Rời màn khi chưa lưu */}
      <WsDialog
        open={!!guard.pending}
        onClose={guard.stay}
        width={480}
        title={t('ui.config.leave_title', 'Rời màn khi chưa lưu cấu hình?')}
        footer={
          <>
            <Btn onClick={guard.stay}>{t('ui.config.stay', 'Ở lại')}</Btn>
            <Btn variant="danger" onClick={guard.leave} data-testid="cfg-leave-confirm">
              {t('ui.config.leave', 'Rời màn, bỏ thay đổi')}
            </Btn>
          </>
        }
      >
        <p className={cx('text-sm', ui.text)}>
          {t('ui.config.leave_desc', { defaultValue: '{{count}} thay đổi chưa lưu sẽ mất: {{list}}.', count: changedLabels.length, list: changedLabels.slice(0, 5).join(', ') })}
        </p>
      </WsDialog>
    </div>
  );
}

/** Nút thu gọn / mở một nhóm cài đặt ít dùng */
function CollapseBtn({ id, open, onToggle, t }) {
  return (
    <Btn size="sm" variant="ghost" aria-expanded={open} aria-controls={`cfg-body-${id}`} onClick={() => onToggle(id)}>
      {open ? <ChevronDownIcon className="h-4 w-4" aria-hidden="true" /> : <ChevronRightIcon className="h-4 w-4" aria-hidden="true" />}
      {open ? t('ui.config.collapse', 'Thu gọn') : t('ui.config.expand', 'Mở')}
    </Btn>
  );
}
