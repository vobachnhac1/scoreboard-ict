// Cấu hình môi trường kiểm thử local – mọi giá trị đều override được bằng biến môi trường.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const E2E_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DESKTOP_REPO = path.resolve(E2E_DIR, '../..');
const DOCS = path.resolve(DESKTOP_REPO, '..');

export const env = {
  BE_REPO: process.env.BE_REPO || path.join(DOCS, '2026-quanly-banquyen-be'),
  ADMIN_REPO: process.env.ADMIN_REPO || path.join(DOCS, '2026-quanly-banquyen-admin'),
  MOBILE_REPO: process.env.MOBILE_REPO || path.join(DOCS, 'scoreboard-mobile'),
  BE_PORT: Number(process.env.BE_PORT || 3092),
  ADMIN_PORT: Number(process.env.ADMIN_PORT || 5173),
  WEB_PORT: Number(process.env.WEB_PORT || 5174),
  PG_PORT: Number(process.env.PG_PORT || 5441),
  PG_DB: process.env.PG_DB || 'license_e2e',
  PG_NAME: process.env.PG_NAME || 'sb-e2e-pg',
  MINIO_PORT: Number(process.env.MINIO_PORT || 9010),
  SA_USER: process.env.SA_USER || 'sysadmin',
  SA_PASSWORD: process.env.SA_PASSWORD || 'Audit@12345',
  RUN_DIR: process.env.E2E_RUN_DIR || path.join(E2E_DIR, '.run'),
  REPORT_DIR: process.env.E2E_REPORT_DIR || path.join(E2E_DIR, 'reports'),
  ELECTRON_BIN: path.join(DESKTOP_REPO, 'node_modules/.bin/electron'),
};
env.BE_URL = process.env.BE_URL || `http://127.0.0.1:${env.BE_PORT}/api/v1`;
env.PORTAL_URL = process.env.PORTAL_URL || `http://127.0.0.1:${env.ADMIN_PORT}`;
// Trang chủ + cổng khách hàng (repo 2026-digisports-web)
env.WEB_URL = process.env.WEB_URL || `http://127.0.0.1:${env.WEB_PORT}`;
