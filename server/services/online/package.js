/**
 * Gói nạp "Giải trực tuyến" (format digisports.event-package/1) – hợp đồng mục 5.
 * Kiểm tra cấu trúc + sha256 trước khi nạp.
 */
const crypto = require('crypto');

const PACKAGE_FORMAT = 'digisports.event-package/1';
const KINDS = ['DK', 'DOL', 'SOL', 'DAL', 'TUV', 'VON'];
const BAD_PACKAGE_MESSAGE = 'Gói dữ liệu bị lỗi';

class PackageError extends Error {
    constructor(detail) {
        super(BAD_PACKAGE_MESSAGE);
        this.name = 'PackageError';
        this.status = 400;
        this.code = 'BAD_PACKAGE';
        this.detail = detail;
    }
}

/** sha256 hex của JSON.stringify(gói bỏ khoá sha256) – giữ nguyên thứ tự khoá như đã phát */
function packageSha256(pkg) {
    const rest = {};
    for (const k of Object.keys(pkg)) if (k !== 'sha256') rest[k] = pkg[k];
    return crypto.createHash('sha256').update(JSON.stringify(rest), 'utf8').digest('hex');
}

/**
 * Nhận gói ở dạng object hoặc chuỗi JSON (file USB). Trả về object đã kiểm tra.
 * Lỗi → PackageError (HTTP 400 "Gói dữ liệu bị lỗi", kèm detail).
 */
function verifyPackage(input) {
    let pkg = input;
    if (typeof pkg === 'string') {
        try {
            pkg = JSON.parse(pkg.replace(/^﻿/, ''));
        } catch (e) {
            throw new PackageError('Không đọc được nội dung gói (không phải JSON).');
        }
    }
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) throw new PackageError('Gói rỗng hoặc sai định dạng.');
    if (pkg.format !== PACKAGE_FORMAT) throw new PackageError(`Sai định dạng gói (cần ${PACKAGE_FORMAT}).`);
    if (typeof pkg.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(pkg.sha256)) throw new PackageError('Gói thiếu mã kiểm tra sha256.');
    if (packageSha256(pkg) !== pkg.sha256.toLowerCase()) throw new PackageError('Sai mã kiểm tra sha256 (gói bị sửa hoặc tải về không trọn vẹn).');

    const ev = pkg.event;
    if (!ev || typeof ev !== 'object' || !ev.id) throw new PackageError('Gói thiếu thông tin giải.');
    const version = Number(ev.packageVersion);
    if (!Number.isInteger(version) || version < 0) throw new PackageError('Gói thiếu phiên bản (packageVersion).');
    if (!Array.isArray(pkg.divisions)) throw new PackageError('Gói thiếu danh sách nội dung.');

    const seen = new Set();
    for (const d of pkg.divisions) {
        const label = d?.name || d?.id || '?';
        if (!d || typeof d !== 'object' || !d.id) throw new PackageError('Nội dung thiếu id.');
        if (seen.has(d.id)) throw new PackageError(`Nội dung ${label} bị lặp.`);
        seen.add(d.id);
        if (!KINDS.includes(d.kind)) throw new PackageError(`Nội dung ${label}: loại "${d.kind}" không hỗ trợ.`);
        if (!Array.isArray(d.data) || !Array.isArray(d.data[0])) throw new PackageError(`Nội dung ${label}: thiếu bảng dữ liệu.`);
        if (!d.data.every((r) => Array.isArray(r))) throw new PackageError(`Nội dung ${label}: dòng dữ liệu không hợp lệ.`);
        if (d.rows !== undefined && !Array.isArray(d.rows)) throw new PackageError(`Nội dung ${label}: rows không hợp lệ.`);
        if (typeof d.sheetName !== 'string' || !d.sheetName.trim()) throw new PackageError(`Nội dung ${label}: thiếu tên sheet.`);
        const head = String(d.data[0][0] ?? '').trim().toUpperCase();
        if (d.kind === 'DK') {
            if (d.drawn && head !== 'DK') throw new PackageError(`Nội dung ${label}: sơ đồ đối kháng phải có tiêu đề DK.`);
            if (!d.drawn && head !== 'STT') throw new PackageError(`Nội dung ${label}: danh sách chưa bốc thăm phải có tiêu đề HC (STT…).`);
        } else if (head !== d.kind) {
            throw new PackageError(`Nội dung ${label}: tiêu đề sheet phải là ${d.kind}.`);
        }
    }
    return pkg;
}

module.exports = { PACKAGE_FORMAT, KINDS, BAD_PACKAGE_MESSAGE, PackageError, packageSha256, verifyPackage };
