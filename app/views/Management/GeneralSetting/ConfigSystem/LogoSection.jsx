/**
 * Quản lý logo hiển thị trên bảng điểm.
 * Figma M7: thêm / sửa / xoá / đổi thứ tự logo chỉ là bản nháp; lưu cùng nút "Lưu cấu hình"
 * (cha gọi ref.commit()), "Huỷ thay đổi" gọi ref.revert().
 */
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CloudArrowUpIcon,
  PencilSquareIcon,
  PhotoIcon,
  TrashIcon,
  XMarkIcon,
  ArrowPathIcon,
} from '@heroicons/react/24/outline';
import axios from 'axios';
import { message } from 'antd';
import useConfirmModal from '../../../../hooks/useConfirmModal';
import ConfirmModal from '../../../../components/ConfirmModal';
import { cx, ui, Btn, RowActions } from '../../../../components/ui';
import { SettingSection } from './parts';
import { DEFAULT_LOGO } from '../../../../components/scoreboard';

const API = 'http://localhost:6789/api/config/logos';
const SERVER = 'http://localhost:6789';
const NO_IMAGE =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="100" height="100"%3E%3Ctext x="50%25" y="50%25" text-anchor="middle" dy=".3em" fill="%23999"%3ENo Image%3C/text%3E%3C/svg%3E';

const logoSrc = (url = '') => (url.startsWith('http') ? url : `${SERVER}${url.startsWith('/') ? url : '/' + url}`);

let tmpSeq = 0;
const sig = (list) => JSON.stringify(list.map((l) => [l.id ?? l.key, l.url]));

const LogoSection = forwardRef(function LogoSection({ t, title, hidden, onDirtyChange }, ref) {
  const { modalProps, showDanger } = useConfirmModal();
  const [logos, setLogos] = useState([]); // bản nháp; mục mới có key + file/url, chưa có id
  const [serverLogos, setServerLogos] = useState([]);
  const [logoInput, setLogoInput] = useState('');
  const [editingIndex, setEditingIndex] = useState(null);
  const [loadingLogos, setLoadingLogos] = useState(false);
  const [uploadMode, setUploadMode] = useState('file'); // 'url' | 'file'
  const [selectedFile, setSelectedFile] = useState(null);
  const fileInputRef = useRef(null);

  const fetchLogos = async () => {
    try {
      setLoadingLogos(true);
      const response = await axios.get(API);
      if (response.data.success) {
        const list = response.data.data || [];
        setServerLogos(list);
        setLogos(list);
      }
    } catch (error) {
      console.error(' Lỗi khi lấy danh sách logos:', error);
    } finally {
      setLoadingLogos(false);
    }
  };

  useEffect(() => {
    fetchLogos();
  }, []);

  const dirty = sig(logos) !== sig(serverLogos);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // Ghi bản nháp lên server: xoá → thêm mới → sửa đường dẫn → thứ tự
  const commit = useCallback(async () => {
    if (!dirty) return;
    const keep = new Set(logos.filter((l) => l.id).map((l) => l.id));
    for (const old of serverLogos) {
      if (!keep.has(old.id)) await axios.delete(`${API}/${old.id}`);
    }
    const ids = [];
    for (let i = 0; i < logos.length; i += 1) {
      const l = logos[i];
      if (l.id) {
        const prev = serverLogos.find((x) => x.id === l.id);
        if (prev && prev.url !== l.url) await axios.put(`${API}/${l.id}`, { url: l.url });
        ids.push(l.id);
      } else if (l.file) {
        const fd = new FormData();
        fd.append('logo', l.file);
        fd.append('position', i);
        const res = await axios.post(`${API}/upload`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
        ids.push(res.data?.data?.id);
      } else {
        const res = await axios.post(API, { url: l.url, position: i });
        ids.push(res.data?.data?.id);
      }
    }
    const order = ids.map((id, position) => ({ id, position })).filter((x) => x.id != null);
    if (order.length) await axios.put(`${API}/reorder`, { logos: order });
    logos.forEach((l) => l.preview && URL.revokeObjectURL(l.preview));
    await fetchLogos();
  }, [dirty, logos, serverLogos]);

  const revert = useCallback(() => {
    logos.forEach((l) => l.preview && URL.revokeObjectURL(l.preview));
    setLogos(serverLogos);
    setEditingIndex(null);
  }, [logos, serverLogos]);

  useImperativeHandle(ref, () => ({ commit, revert, dirty }), [commit, revert, dirty]);

  const handleFileSelect = (e) => {
    const file = e.target.files[0];
    if (file) {
      const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml'];
      if (!allowedTypes.includes(file.type)) {
        message.error(t('config_system.error_image_type'));
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        message.error(t('config_system.error_file_size'));
        return;
      }
      setSelectedFile(file);
    }
  };

  const handleAddLogo = () => {
    tmpSeq += 1;
    if (uploadMode === 'url') {
      if (!logoInput.trim()) {
        message.error(t('config_system.error_enter_url'));
        return;
      }
      setLogos((prev) => [...prev, { key: `new-${tmpSeq}`, url: logoInput.trim() }]);
      setLogoInput('');
    } else {
      if (!selectedFile) {
        message.error(t('config_system.error_select_file'));
        return;
      }
      const preview = URL.createObjectURL(selectedFile);
      setLogos((prev) => [...prev, { key: `new-${tmpSeq}`, url: selectedFile.name, file: selectedFile, preview }]);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleUpdateLogo = (index, newUrl) => {
    const v = String(newUrl || '').trim();
    if (v) setLogos((prev) => prev.map((l, i) => (i === index ? { ...l, url: v } : l)));
    setEditingIndex(null);
  };

  const handleDeleteLogo = async (index) => {
    // Figma M7: hộp xác nhận chung thay cho confirm() của trình duyệt
    if (!(await showDanger(t('config_system.confirm_delete_logo'), { confirmText: t('common.delete', 'Xoá') }))) return;
    setLogos((prev) => {
      const l = prev[index];
      if (l?.preview) URL.revokeObjectURL(l.preview);
      return prev.filter((_, i) => i !== index);
    });
    setEditingIndex(null);
  };

  const handleReorderLogos = (fromIndex, toIndex) => {
    setLogos((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const isNew = (l) => !l.id;
  const isChanged = (l) => l.id && serverLogos.find((x) => x.id === l.id)?.url !== l.url;
  const srcOf = (l) => l.preview || logoSrc(l.url);

  return (
    <>
    <ConfirmModal {...modalProps} />
    <SettingSection
      id="logo"
      title={title}
      description={t('ui.config.logo_desc', 'Logo hiển thị trên đầu các bảng điểm theo thứ tự. Thay đổi logo được lưu cùng nút "Lưu cấu hình".')}
      hidden={hidden}
    >
      {/* Thêm logo */}
      <div className="mb-4 flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900/40">
        <div role="group" aria-label={t('config_system.add_logo')} className="inline-flex self-start rounded-lg border border-slate-300 p-0.5 dark:border-slate-600">
          {[
            { value: 'file', label: t('config_system.upload_from_device') },
            { value: 'url', label: t('config_system.enter_url') },
          ].map((o) => (
            <button
              key={o.value}
              type="button"
              aria-pressed={uploadMode === o.value}
              onClick={() => setUploadMode(o.value)}
              className={cx(
                'h-8 rounded-md px-3 text-sm font-semibold transition-colors',
                uploadMode === o.value
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-700'
              )}
            >
              {o.label}
            </button>
          ))}
        </div>

        {uploadMode === 'url' ? (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="cfg-logo-url" className="sr-only">
              {t('config_system.enter_url')}
            </label>
            <input
              id="cfg-logo-url"
              type="text"
              value={logoInput}
              onChange={(e) => setLogoInput(e.target.value)}
              placeholder={t('config_system.enter_url_placeholder')}
              className={cx(ui.input, 'min-w-[200px] flex-1')}
            />
            <Btn icon={CloudArrowUpIcon} variant="soft" onClick={handleAddLogo}>
              {t('config_system.add_logo')}
            </Btn>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/jpg,image/png,image/gif,image/webp,image/svg+xml"
              onChange={handleFileSelect}
              className="hidden"
            />
            <Btn icon={PhotoIcon} onClick={() => fileInputRef.current?.click()}>
              {t('config_system.choose_image')}
            </Btn>
            <span className={cx('min-w-0 flex-1 truncate text-sm', ui.muted)}>
              {selectedFile
                ? `${selectedFile.name} (${(selectedFile.size / 1024).toFixed(2)} KB)`
                : t('ui.config.no_file', 'Chưa chọn tệp (JPG, PNG, GIF, WEBP, SVG – tối đa 5MB)')}
            </span>
            <Btn icon={CloudArrowUpIcon} variant="soft" onClick={handleAddLogo} disabled={!selectedFile}>
              {t('config_system.add_logo')}
            </Btn>
          </div>
        )}
      </div>

      {/* Danh sách */}
      {loadingLogos && logos.length === 0 ? (
        <div className={cx('flex items-center justify-center gap-2 py-8 text-sm', ui.muted)}>
          <ArrowPathIcon className="h-5 w-5 animate-spin" aria-hidden="true" />
          {t('ui.config.loading', 'Đang tải…')}
        </div>
      ) : logos.length === 0 ? (
        <div className="flex items-center gap-3 rounded-lg border border-dashed border-slate-300 p-3 dark:border-slate-600" data-testid="cfg-logo-default">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-600 dark:bg-slate-900">
            <img src={DEFAULT_LOGO.url} alt="DigiSports" className="max-h-full max-w-full object-contain" />
          </div>
          <div className="min-w-0">
            <div className={cx('text-sm font-semibold', ui.text)}>{t('ui.config.logo_default_title', 'Đang dùng logo DigiSports mặc định')}</div>
            <div className={cx('text-xs', ui.muted)}>{t('ui.config.logo_default_desc', 'Thêm logo giải hoặc BTC để thay thế trên bảng điểm và màn hình phụ.')}</div>
          </div>
        </div>
      ) : (
        <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
          {logos.map((logo, index) => (
            <li key={logo.id ?? logo.key} className="flex flex-wrap items-center gap-3 p-3" data-testid="cfg-logo-item">
              <span className="w-6 text-center text-sm font-bold text-slate-500 dark:text-slate-400">{index + 1}</span>
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-600 dark:bg-slate-900">
                <img
                  src={srcOf(logo)}
                  alt={`Logo ${index + 1}`}
                  className="max-h-full max-w-full object-contain"
                  onError={(e) => {
                    e.target.onerror = null;
                    e.target.src = NO_IMAGE;
                  }}
                />
              </div>

              {editingIndex === index ? (
                <input
                  type="text"
                  aria-label={t('config_system.edit')}
                  defaultValue={logo.url}
                  onBlur={(e) => handleUpdateLogo(index, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleUpdateLogo(index, e.target.value);
                    }
                  }}
                  className={cx(ui.input, 'min-w-[180px] flex-1')}
                  autoFocus
                />
              ) : (
                <span className={cx('min-w-[180px] flex-1 truncate font-mono text-xs', ui.muted)} title={logo.url}>
                  {logo.url}
                  {(isNew(logo) || isChanged(logo)) && (
                    <span className="ml-2 font-sans font-semibold text-status-warning">
                      {isNew(logo) ? t('ui.config.logo_new', 'Mới · chưa lưu') : t('ui.config.logo_changed', 'Đã sửa · chưa lưu')}
                    </span>
                  )}
                </span>
              )}

              {/* Chuẩn ERP: thao tác có nhãn chữ + icon; nút bị khoá nói rõ lý do; Xoá màu đỏ (hộp xác nhận ở handleDeleteLogo) */}
              <RowActions
                max={4}
                actions={[
                  {
                    key: 'up',
                    label: t('ui.config.move_up_short', 'Lên'),
                    icon: ArrowUpIcon,
                    disabled: index === 0,
                    disabledReason: t('ui.config.at_top', 'Logo đã ở đầu dải'),
                    onClick: () => index > 0 && handleReorderLogos(index, index - 1),
                    props: { title: t('config_system.move_up') },
                  },
                  {
                    key: 'down',
                    label: t('ui.config.move_down_short', 'Xuống'),
                    icon: ArrowDownIcon,
                    disabled: index === logos.length - 1,
                    disabledReason: t('ui.config.at_bottom', 'Logo đã ở cuối dải'),
                    onClick: () => index < logos.length - 1 && handleReorderLogos(index, index + 1),
                    props: { title: t('config_system.move_down') },
                  },
                  {
                    key: 'edit',
                    label: editingIndex === index ? t('config_system.cancel') : t('config_system.edit'),
                    icon: editingIndex === index ? XMarkIcon : PencilSquareIcon,
                    onClick: () => setEditingIndex(editingIndex === index ? null : index),
                    props: { onMouseDown: (e) => editingIndex === index && e.preventDefault() },
                  },
                  {
                    key: 'delete',
                    label: t('config_system.delete'),
                    icon: TrashIcon,
                    danger: true,
                    onClick: () => handleDeleteLogo(index),
                  },
                ]}
              />
            </li>
          ))}
        </ol>
      )}

      {/* Xem trước dải logo */}
      {!loadingLogos && (
        <div className="mt-4">
          <div className={cx('mb-2 text-sm font-semibold', ui.text)}>
            {t('config_system.preview')} · {logos.length ? `${logos.length} logo` : t('ui.config.logo_default_short', 'mặc định')}
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-arena-bg p-3">
            {(logos.length ? logos : [DEFAULT_LOGO]).map((logo, index) => (
              <img
                key={logo.id ?? logo.key}
                src={logo.isDefault ? logo.url : srcOf(logo)}
                alt={`Logo ${index + 1}`}
                className="h-12 w-12 object-contain"
                onError={(e) => {
                  e.target.onerror = null;
                  e.target.src = NO_IMAGE;
                }}
              />
            ))}
          </div>
        </div>
      )}
    </SettingSection>
    </>
  );
});

export default LogoSection;
