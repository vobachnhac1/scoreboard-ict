/**
 * Quản lý logo hiển thị trên bảng điểm.
 * Logo được lưu NGAY qua API /api/config/logos (không đi qua nút "Lưu cấu hình").
 */
import React, { useEffect, useRef, useState } from 'react';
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
import { cx, ui, Btn, IconBtn, EmptyState } from '../../../../components/ui';
import { SettingSection } from './parts';

const API = 'http://localhost:6789/api/config/logos';
const SERVER = 'http://localhost:6789';
const NO_IMAGE =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="100" height="100"%3E%3Ctext x="50%25" y="50%25" text-anchor="middle" dy=".3em" fill="%23999"%3ENo Image%3C/text%3E%3C/svg%3E';

const logoSrc = (url = '') => (url.startsWith('http') ? url : `${SERVER}${url.startsWith('/') ? url : '/' + url}`);

export default function LogoSection({ t, title, hidden }) {
  const { modalProps, showDanger } = useConfirmModal();
  const [logos, setLogos] = useState([]);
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
        setLogos(response.data.data || []);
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

  const handleAddLogo = async () => {
    try {
      if (uploadMode === 'url') {
        if (!logoInput.trim()) {
          message.error(t('config_system.error_enter_url'));
          return;
        }
        const response = await axios.post(API, { url: logoInput, position: logos.length });
        if (response.data.success) {
          await fetchLogos();
          setLogoInput('');
        }
      } else {
        if (!selectedFile) {
          message.error(t('config_system.error_select_file'));
          return;
        }
        const formData = new FormData();
        formData.append('logo', selectedFile);
        formData.append('position', logos.length);
        const response = await axios.post(`${API}/upload`, formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        if (response.data.success) {
          await fetchLogos();
          setSelectedFile(null);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      }
    } catch (error) {
      console.error(t('config_system.error_add_logo'), error);
      message.error(error.response?.data?.message || t('config_system.error_add_logo'));
    }
  };

  const handleUpdateLogo = async (id, newUrl) => {
    try {
      const response = await axios.put(`${API}/${id}`, { url: newUrl });
      if (response.data.success) {
        await fetchLogos();
        setEditingIndex(null);
        setLogoInput('');
      }
    } catch (error) {
      console.error(t('config_system.error_update_logo'), error);
      message.error(t('config_system.error_update_logo'));
    }
  };

  const handleDeleteLogo = async (id) => {
    // Figma M7: hộp xác nhận chung thay cho confirm() của trình duyệt
    if (!(await showDanger(t('config_system.confirm_delete_logo'), { confirmText: t('common.delete', 'Xoá') }))) return;
    try {
      const response = await axios.delete(`${API}/${id}`);
      if (response.data.success) {
        await fetchLogos();
      }
    } catch (error) {
      console.error(t('config_system.error_delete_logo'), error);
      message.error(t('config_system.error_delete_logo'));
    }
  };

  const handleReorderLogos = async (fromIndex, toIndex) => {
    const newLogos = [...logos];
    const [movedItem] = newLogos.splice(fromIndex, 1);
    newLogos.splice(toIndex, 0, movedItem);
    // Cập nhật giao diện ngay (optimistic)
    setLogos(newLogos.map((logo, index) => ({ ...logo, position: index })));
    try {
      const updates = newLogos.map((logo, index) => ({ id: logo.id, position: index }));
      await axios.put(`${API}/reorder`, { logos: updates });
    } catch (error) {
      console.error(' Lỗi khi sắp xếp logos:', error);
      await fetchLogos();
      message.error(t('config_system.error_reorder_logo') + ': ' + (error.response?.data?.message || error.message));
    }
  };

  return (
    <>
    <ConfirmModal {...modalProps} />
    <SettingSection
      id="logo"
      title={title}
      description={t('ui.config.logo_desc', 'Logo hiển thị trên đầu các bảng điểm theo thứ tự. Thay đổi logo được lưu ngay.')}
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
        <EmptyState icon={PhotoIcon} title={t('config_system.no_logos')} className="py-8" />
      ) : (
        <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
          {logos.map((logo, index) => (
            <li key={logo.id} className="flex flex-wrap items-center gap-3 p-3">
              <span className="w-6 text-center text-sm font-bold text-slate-500 dark:text-slate-400">{index + 1}</span>
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-600 dark:bg-slate-900">
                <img
                  src={logoSrc(logo.url)}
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
                  onBlur={(e) => handleUpdateLogo(logo.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleUpdateLogo(logo.id, e.target.value);
                    }
                  }}
                  className={cx(ui.input, 'min-w-[180px] flex-1')}
                  autoFocus
                />
              ) : (
                <span className={cx('min-w-[180px] flex-1 truncate font-mono text-xs', ui.muted)} title={logo.url}>
                  {logo.url}
                </span>
              )}

              <div className="flex items-center gap-1">
                <IconBtn
                  icon={ArrowUpIcon}
                  size="sm"
                  variant="ghost"
                  label={t('config_system.move_up')}
                  disabled={index === 0}
                  onClick={() => index > 0 && handleReorderLogos(index, index - 1)}
                />
                <IconBtn
                  icon={ArrowDownIcon}
                  size="sm"
                  variant="ghost"
                  label={t('config_system.move_down')}
                  disabled={index === logos.length - 1}
                  onClick={() => index < logos.length - 1 && handleReorderLogos(index, index + 1)}
                />
                <IconBtn
                  icon={editingIndex === index ? XMarkIcon : PencilSquareIcon}
                  size="sm"
                  variant="ghost"
                  label={editingIndex === index ? t('config_system.cancel') : t('config_system.edit')}
                  onMouseDown={(e) => editingIndex === index && e.preventDefault()}
                  onClick={() => setEditingIndex(editingIndex === index ? null : index)}
                />
                <IconBtn
                  icon={TrashIcon}
                  size="sm"
                  variant="danger-outline"
                  label={t('config_system.delete')}
                  onClick={() => handleDeleteLogo(logo.id)}
                />
              </div>
            </li>
          ))}
        </ol>
      )}

      {/* Xem trước dải logo */}
      {logos.length > 0 && (
        <div className="mt-4">
          <div className={cx('mb-2 text-sm font-semibold', ui.text)}>
            {t('config_system.preview')} · {logos.length} logo
          </div>
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-arena-bg p-3">
            {logos.map((logo, index) => (
              <img
                key={logo.id}
                src={logoSrc(logo.url)}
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
}
