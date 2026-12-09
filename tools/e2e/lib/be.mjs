// Helper cho backend bản quyền (NestJS) – tạo dữ liệu thử độc lập cho từng lần chạy.
import crypto from 'node:crypto';
import { env } from './env.mjs';
import { api } from './http.mjs';

export const be = api(env.BE_URL);
export const runTag = () => Date.now().toString(36) + crypto.randomBytes(2).toString('hex');

/** Đăng nhập; tự xử lý đổi mật khẩu lần đầu (giữ nguyên mật khẩu) */
export async function login(user, password) {
  let r = await be.post('/auth/login', { emailOrUsername: user, password });
  if (r.body?.requirePasswordChange) {
    r = await be.post('/auth/first-login-change-password', { changePasswordToken: r.body.changePasswordToken, newPassword: password });
  }
  if (!r.body?.access_token) throw new Error(`Đăng nhập ${user} thất bại: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  return r.body.access_token;
}

export const loginSA = () => login(env.SA_USER, env.SA_PASSWORD);

/** Tạo gói + admin (đại lý) + pool. Trả { sa, admin, adminId, planId, email } */
export async function createAdminWithPool(tag, { packageName = 'BASIC', computers = 20, phones = 50 } = {}) {
  const sa = await loginSA();
  const plan = await be.post('/subscription-plans', {
    name: `E2E ${packageName} ${tag}`, code: `E2E_${tag}_${packageName}`.toUpperCase().slice(0, 40), totalComputers: computers, totalPhones: phones,
    maxDurationDays: 365, price: 1000, billingCycle: 'YEARLY', packageName,
  }, { token: sa });
  if (!plan.body?.id) throw new Error('Tạo gói thất bại: ' + JSON.stringify(plan.body).slice(0, 150));
  const email = `e2e-admin-${tag}-${crypto.randomBytes(2).toString('hex')}@test.local`;
  const adm = await be.post('/users/admin', { email, password: 'Admin@12345' }, { token: sa });
  if (!adm.body?.id) throw new Error('Tạo admin thất bại: ' + JSON.stringify(adm.body).slice(0, 150));
  const pool = await be.post('/license-pools', {
    adminId: adm.body.id, totalComputers: computers, totalPhones: phones, maxDurationDays: 365, planId: plan.body.id, price: 0, requirePayment: false,
  }, { token: sa });
  if (pool.status >= 300) throw new Error('Tạo pool thất bại: ' + JSON.stringify(pool.body).slice(0, 150));
  const admin = await login(email, 'Admin@12345');
  return { sa, admin, adminId: adm.body.id, planId: plan.body.id, email };
}

/** Tạo license key (admin token). opts: maxComputers, maxPhones, durationDays, userEmail, userOrganization... */
export async function createKey(adminToken, opts = {}) {
  const r = await be.post('/license-keys', { maxComputers: 1, maxPhones: 3, durationDays: 30, ...opts }, { token: adminToken });
  if (!r.body?.licenseKey) throw new Error('Tạo key thất bại: ' + JSON.stringify(r.body).slice(0, 150));
  return r.body;
}

const LEGACY_KEY = Buffer.from('vohiendai_secret_key_encryption_32'.substring(0, 32));
/** Mã hoá body giống app desktop/mobile đã cài */
export function encryptLikeApp(obj) {
  const iv = crypto.randomBytes(16);
  const c = crypto.createCipheriv('aes-256-cbc', LEGACY_KEY, iv);
  return { iv: iv.toString('hex'), data: c.update(JSON.stringify(obj), 'utf8', 'hex') + c.final('hex'), algo: 'aes-256-cbc' };
}

export async function activateDevice(licenseKey, deviceId, { type = 'COMPUTER', info = {}, encrypted = false } = {}) {
  const payload = { licenseKey, deviceId, deviceType: type, deviceInfo: { app_version: '9.9.9-e2e', platform: 'e2e', ...info } };
  return encrypted
    ? be.post('/device-activations/activate', encryptLikeApp(payload), { headers: { 'x-encrypted': 'true' } })
    : be.post('/device-activations/activate', payload);
}

export async function beHealthy() {
  try { const r = await fetch(env.BE_URL.replace(/\/api\/v1$/, '') + '/api/docs'); return r.ok; } catch { return false; }
}
