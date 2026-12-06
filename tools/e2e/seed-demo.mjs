// Tạo dữ liệu demo cố định cho kiểm thử thủ công (chạy lại được – dùng lại admin/khách đã có).
import { env } from './lib/env.mjs';
import { be, loginSA, login } from './lib/be.mjs';

const ADMIN_EMAIL = 'demo-admin@test.local';
const ADMIN_PASS = 'Admin@12345';
const CUSTOMER_PASS = 'Khach@12345';

const sa = await loginSA();
let admin;
try {
  admin = await login(ADMIN_EMAIL, ADMIN_PASS);
} catch {
  const plan = await be.post('/subscription-plans', {
    name: 'Demo Nâng cao', code: `DEMO_${Date.now().toString(36)}`.toUpperCase(), totalComputers: 20, totalPhones: 60,
    maxDurationDays: 365, price: 1000, billingCycle: 'YEARLY', packageName: 'ADVANCED',
  }, { token: sa });
  const adm = await be.post('/users/admin', { email: ADMIN_EMAIL, password: ADMIN_PASS }, { token: sa });
  await be.post('/license-pools', { adminId: adm.body.id, totalComputers: 20, totalPhones: 60, maxDurationDays: 365, planId: plan.body.id, price: 0, requirePayment: false }, { token: sa });
  admin = await login(ADMIN_EMAIL, ADMIN_PASS);
}

// Khách demo + key desktop (dùng chung cho điện thoại giám định)
const org = 'CLB BTA Võ Thuật Demo';
let customer = (await be.get(`/customers?search=${encodeURIComponent(org)}`, { token: admin })).body.items?.[0];
const key = (await be.post('/license-keys', {
  maxComputers: 2, maxPhones: 5, durationDays: 365, userFullName: 'Nguyễn Văn Demo', userOrganization: org,
  userEmail: 'khach-demo@test.local', userPhone: '0900000001', ...(customer ? { customerId: customer.id } : {}),
}, { token: admin })).body;
customer = customer || (await be.get(`/customers?search=${encodeURIComponent(org)}`, { token: admin })).body.items[0];

// Đặt mật khẩu cố định cho tài khoản cổng của khách demo
const inv = (await be.post(`/customers/${customer.id}/invite`, undefined, { token: admin })).body;
const l1 = await be.post('/auth/login', { emailOrUsername: inv.username, password: inv.tempPassword });
if (l1.body?.changePasswordToken) {
  await be.post('/auth/first-login-change-password', { changePasswordToken: l1.body.changePasswordToken, newPassword: CUSTOMER_PASS });
}

// Key dự phòng: key ngắn hạn + key 1 máy để thử lỗi vượt số máy
const spare = (await be.post('/license-keys', { maxComputers: 1, maxPhones: 2, durationDays: 30, userOrganization: 'Liên đoàn Demo 2', userEmail: 'khach-demo2@test.local' }, { token: admin })).body;

console.log(`
══════════ DỮ LIỆU DEMO (local) ══════════
Trang quản trị       ${env.PORTAL_URL}/admin
  SUPERADMIN         ${env.SA_USER} / ${env.SA_PASSWORD}
  ADMIN (đại lý)     ${ADMIN_EMAIL} / ${ADMIN_PASS}
Trang chủ (công khai) ${env.WEB_URL}
Cổng khách hàng      ${env.WEB_URL}/khach-hang/dang-nhap
  Khách "${org}"  ${inv.username} / ${CUSTOMER_PASS}
Key desktop          ${key.licenseKey}   (2 máy, 5 điện thoại, 365 ngày – nhập trong app desktop)
Key dự phòng         ${spare.licenseKey}   (1 máy, 2 điện thoại, 30 ngày)
Backend API          ${env.BE_URL}   Swagger: ${env.BE_URL.replace(/\/api\/v1$/, '')}/api/docs
MinIO                http://127.0.0.1:${env.MINIO_PORT}
══════════════════════════════════════════`);
