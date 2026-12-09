/**
 * Thông tin liên hệ / hỗ trợ dùng chung toàn ứng dụng.
 * Mọi màn hình hiển thị số điện thoại, email, website, Zalo… phải lấy từ đây.
 */

// TODO(xác nhận): trước đây có 2 số khác nhau — 0815 192 759 (Dashboard) và 0906 918 738 (Giới thiệu).
// Tạm dùng số của Dashboard; cần chủ sản phẩm xác nhận số hỗ trợ chính thức.
export const SUPPORT_PHONE = '0815 192 759';
export const SUPPORT_PHONE_TEL = 'tel:' + SUPPORT_PHONE.replace(/\s+/g, '');

export const SUPPORT_EMAIL = 'digisports.ict@gmail.com';

export const WEBSITE_URL = 'https://digisports.com.vn';
export const WEBSITE_LABEL = 'digisports.com.vn';
// Trang đăng nhập cổng khách hàng (dùng khi máy chưa kích hoạt nên chưa lấy được link đăng nhập sẵn)
export const PORTAL_LOGIN_URL = WEBSITE_URL + '/khach-hang/dang-nhap';

// Zalo hỗ trợ dùng chung số điện thoại hỗ trợ (theo Dashboard cũ: "Liên hệ Zalo trực tiếp").
export const ZALO_PHONE = SUPPORT_PHONE;
export const ZALO_URL = 'https://zalo.me/' + SUPPORT_PHONE.replace(/\s+/g, '');

// Chưa có đường dẫn tải APK chính thức → chỉ hiển thị mã QR (để null cho tới khi có link).
export const ANDROID_APK_URL = null;

export default {
  SUPPORT_PHONE,
  SUPPORT_PHONE_TEL,
  SUPPORT_EMAIL,
  WEBSITE_URL,
  WEBSITE_LABEL,
  ZALO_PHONE,
  ZALO_URL,
  ANDROID_APK_URL,
};
