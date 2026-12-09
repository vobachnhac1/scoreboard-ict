import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { message } from 'antd';

/**
 * Custom hook để sử dụng ConfirmModal
 * @returns {Object} { modalProps, showConfirm, showAlert, showWarning, showError, showSuccess }
 */
const useConfirmModal = () => {
  const { t } = useTranslation();

  const [modalState, setModalState] = useState({
    isOpen: false,
    title: '',
    message: '',
    type: 'confirm',
    confirmText: 'OK',
    cancelText: 'Hủy',
    showCancel: true,
    onConfirm: () => { },
    onCancel: () => { }
  });

  /**
   * Đóng modal
   */
  const closeModal = () => {
    setModalState(prev => ({ ...prev, isOpen: false }));
  };

  /**
   * Hiển thị modal confirm
   * @param {string} message - Nội dung thông báo
   * @param {Object} options - Tùy chọn
   * @returns {Promise<boolean>} - true nếu user click OK, false nếu click Cancel
   */
  const showConfirm = (message, options = {}) => {
    return new Promise((resolve) => {
      setModalState({
        isOpen: true,
        title: options.title || t('common.confirm'),
        message,
        type: 'confirm',
        confirmText: options.confirmText || t('common.ok'),
        cancelText: options.cancelText || t('common.cancel'),
        showCancel: true,
        // Figma A6/B5: tuỳ chọn thêm (xem ConfirmModal) – không truyền thì như cũ
        note: options.note,
        detail: options.detail,
        safePrimary: !!options.safePrimary,
        cancelKey: options.cancelKey,
        confirmKey: options.confirmKey,
        onConfirm: () => {
          closeModal();
          resolve(true);
        },
        onCancel: () => {
          closeModal();
          resolve(false);
        }
      });
    });
  };

  /**
   * Hộp Nguy hiểm chuẩn (Figma D18): dùng cho xoá, ghi đè, huỷ kích hoạt, khởi động lại kết nối.
   * Nói rõ hậu quả trong `message`, dòng phụ (vd. "Phần mềm tự sao lưu trước") trong options.note.
   * @returns {Promise<boolean>}
   */
  const showDanger = (message, options = {}) => {
    return new Promise((resolve) => {
      setModalState({
        isOpen: true,
        title: options.title || t('common.confirm'),
        message,
        note: options.note,
        type: 'danger',
        confirmText: options.confirmText || t('common.ok'),
        cancelText: options.cancelText || t('common.cancel'),
        showCancel: true,
        // Figma B5/B6: safePrimary = nút an toàn là nút chính (Esc/Enter), nút mất dữ liệu chỉ viền đỏ, không phím
        detail: options.detail,
        safePrimary: !!options.safePrimary,
        cancelKey: options.cancelKey,
        confirmKey: options.confirmKey,
        onConfirm: () => {
          closeModal();
          resolve(true);
        },
        onCancel: () => {
          closeModal();
          resolve(false);
        }
      });
    });
  };

  /**
   * Hiển thị modal alert
   * @param {string} message - Nội dung thông báo
   * @param {Object} options - Tùy chọn
   * @returns {Promise<void>}
   */
  const showAlert = (message, options = {}) => {
    return new Promise((resolve) => {
      setModalState({
        isOpen: true,
        title: options.title || t('common.notification'),
        message,
        type: 'alert',
        confirmText: options.confirmText || t('common.ok'),
        cancelText: '',
        showCancel: false,
        onConfirm: () => {
          closeModal();
          resolve();
        },
        onCancel: () => {
          closeModal();
          resolve();
        }
      });
    });
  };

  /**
   * Hiển thị modal warning
   * @param {string} message - Nội dung thông báo
   * @param {Object} options - Tùy chọn
   * @returns {Promise<boolean>}
   */
  const showWarning = (msg, options = {}) => {
    return new Promise((resolve) => {
      message.warning({
        content: msg,
        duration: options.duration || 4,
      });
      resolve(true); // Always resolve to true since there's no "Cancel" button in a toast
    });
  };

  /**
   * Hiển thị modal error
   * @param {string} message - Nội dung thông báo
   * @param {Object} options - Tùy chọn
   * @returns {Promise<void>}
   */
  /**
   * Figma C4: lỗi có thể kèm nút hành động (options.action = { label, onClick }).
   * Có nút hành động thì thông báo không tự tắt (bản cũ: mọi lỗi tự tắt sau 5 giây, kể cả mất kết nối).
   */
  const showError = (msg, options = {}) => {
    return new Promise((resolve) => {
      const { action, key } = options;
      const k = key || (action ? `err-${action.label}` : undefined);
      message.error({
        key: k,
        content: action
          ? React.createElement(
              'span',
              { className: 'inline-flex flex-wrap items-center gap-2' },
              React.createElement('span', null, msg),
              React.createElement(
                'button',
                {
                  type: 'button',
                  className: 'rounded-md border border-current px-2 py-0.5 text-xs font-semibold',
                  onClick: () => {
                    message.destroy(k);
                    action.onClick?.();
                  },
                },
                action.label,
              ),
            )
          : msg,
        duration: options.duration ?? (action ? 0 : 5),
      });
      resolve();
    });
  };

  /**
   * Hiển thị modal success
   * @param {string} message - Nội dung thông báo
   * @param {Object} options - Tùy chọn
   * @returns {Promise<void>}
   */
  const showSuccess = (msg, options = {}) => {
    return new Promise((resolve) => {
      message.success({
        content: msg,
        duration: options.duration || 3,
        className: 'custom-toast-success'
      });
      resolve();
    });
  };

  return {
    modalProps: modalState,
    showConfirm,
    showDanger,
    showAlert,
    showWarning,
    showError,
    showSuccess,
    closeModal
  };
};

export default useConfirmModal;

