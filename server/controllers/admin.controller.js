const AdminService = require('../services/admin');
const { reloadScoringConfig } = require('../config/socket');

// Ràng buộc giá trị Cấu hình hệ thống (chỉ kiểm tra các khoá có gửi lên)
const CONFIG_RULES = {
    thoi_gian_tinh_diem: { int: true, min: 100, max: 10000, label: 'Thời gian tính điểm (ms)' },
    so_giam_dinh: { int: true, min: 1, max: 10, label: 'Số giám định' },
    he_diem: { int: true, min: 1, max: 3, label: 'Hệ điểm' },
    so_hiep: { int: true, min: 1, max: 5, label: 'Số hiệp' },
    so_hiep_phu: { int: true, min: 0, max: 5, label: 'Số hiệp phụ' },
    thoi_gian_thi_dau: { min: 0, label: 'Thời gian thi đấu' },
    thoi_gian_nghi: { min: 0, label: 'Thời gian nghỉ' },
    thoi_gian_hiep_phu: { min: 0, label: 'Thời gian hiệp phụ' },
    thoi_gian_y_te: { min: 0, label: 'Thời gian y tế' },
    khoang_diem_tuyet_toi: { min: 0, label: 'Khoảng điểm tuyệt đối' },
    diem_don_chan: { label: 'Điểm đòn chân' },
    diem_nga: { label: 'Điểm ngã' },
    diem_bien_tru: { label: 'Điểm biên trừ' },
    diem_bien_cong: { label: 'Điểm biên cộng' },
};

const validateSystemConfig = (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return 'Dữ liệu cấu hình không hợp lệ';
    for (const [key, rule] of Object.entries(CONFIG_RULES)) {
        if (!(key in body)) continue;
        const raw = body[key];
        const n = typeof raw === 'number' ? raw : (typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN);
        if (!Number.isFinite(n) || (rule.int && !Number.isInteger(n))
            || (rule.min !== undefined && n < rule.min) || (rule.max !== undefined && n > rule.max)) {
            const range = rule.min !== undefined && rule.max !== undefined ? ` (${rule.min}–${rule.max})`
                : rule.min !== undefined ? ` (≥ ${rule.min})` : '';
            return `${rule.label} không hợp lệ: "${raw}"${range}`;
        }
    }
    return null;
};
const multer = require('multer');
const XLSX = require('xlsx');
const path = require('path');


class AdminController {

    async getDevicesInformation(req, res){  
        try {
            const result  = await AdminService.get_information_device();
            res.status(200).json({
                success: true,
                message: "Thực hiện thành công",
                data: result
            });

        } catch (error) {
            console.log('error: ', error);
            res.status(500).json({
                success: false,
                message: "Hệ thống xử lý lỗi.",
                data: {}
            });
        }
    }

    async checkExpiredLicense (req, res) {
        try {
            const result  = await AdminService.check_expired_license();
            res.status(200).json({
                success: true,
                message: "Thực hiện thành công",
                data: result
            });

        } catch (error) {
            console.log('error: ', error);
            res.status(500).json({
                success: false,
                message: "Hệ thống xử lý lỗi.",
                data: {}
            });
        }
    }

    async getInformationSystem (req, res) {
        try {
            const result  = await AdminService.get_information_system();
            res.status(200).json({
                success: true,
                message: "Thực hiện thành công",
                data: result
            });

        } catch (error) {
            console.log('error: ', error);
            res.status(500).json({
                success: false,
                message: "Hệ thống xử lý lỗi.",
                data: {}
            });
        }
    }    
    
    async updateInformationSystem (req, res) {
        try {
            const invalid = validateSystemConfig(req.body);
            if (invalid) {
                return res.status(400).json({ success: false, message: invalid, data: false });
            }
            const result  = await AdminService.update_information_system(req.body);
            // Áp dụng ngay cho server chấm điểm (số giám định, thời gian tính điểm, lấy điểm thấp...)
            if (result) await reloadScoringConfig().catch((e) => console.error('[config] reload lỗi:', e));
            res.status(200).json({
                success: true,
                message: "Thực hiện thành công",
                data: result
            });

        } catch (error) {
            console.log('error: ', error);
            res.status(500).json({
                success: false,
                message: "Hệ thống xử lý lỗi.",
                data: {}
            });
        }
    }    

    async getQRActiveDevice (req, res) {
        try {
            const room_id = req.query.room_id;
            const result  = await AdminService.connect_active_device(room_id);
            res.status(200).json({
                success: true,
                message: "Thực hiện thành công",
                data: result
            });

        } catch (error) {
            console.log('error: ', error);
            res.status(500).json({
                success: false,
                message: "Hệ thống xử lý lỗi.",
                data: {}
            });
        }
    }

    async getQRRegisterReferrer (req, res) {
        try {
            const room_id = req.query.room_id;
            const result  = await AdminService.connect_register_device(room_id);
            res.status(200).json({
                success: true,
                message: "Thực hiện thành công",
                data: result
            });

        } catch (error) {
            console.log('error: ', error);
            res.status(500).json({
                success: false,
                message: "Hệ thống xử lý lỗi.",
                data: {}
            });
        }
    }
}
let instances = new AdminController();
module.exports = instances;
