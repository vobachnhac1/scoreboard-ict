const {getMacAddress, getUUID} = require('../../config/config')
const { STATE_ACTIVE } = require('../../constants');

const init_config_db = require('../init-config')

// cho phép hiển thị
const allow = ['thoi_gian_tinh_diem', 'he_diem','cau_hinh_hinh_thuc_quyen', 'cau_hinh_hinh_thuc_doikhang', 'ten_giai_dau', 'mo_ta_giai_dau'];

class Client {
    /**
     * Mobile kiểm tra với desktop (hợp đồng D): trả trạng thái license THẬT của desktop
     * + giới hạn số điện thoại giám định dùng chung (maxPhones).
     */
    verify_active = async ( body )=>{
        const licenseService = require('../license/license.service');
        const cloudStore = require('../cloud/session.store');
        const cloudOffline = require('../cloud/offline');
        const phones = require('../cloud/phones');
        const deviceId = body?.device_id ? String(body.device_id) : null;
        try {
            const uuid_desktop = await getUUID();
            const row = await licenseService.getCurrentLicenseFromDB();

            // 1. Trạng thái license của desktop
            let active = false;
            let state = STATE_ACTIVE.NOT_ACT;
            let message = null;
            if (row) {
                const daysRemaining = Math.ceil((new Date(row.expiration_date) - new Date()) / 86400000);
                const licenseOk = row.status === 'active' && daysRemaining > 0;
                const offlineState = cloudOffline.evaluate();
                const needReactivation = !!cloudStore.get('needReactivation');
                active = licenseOk && !offlineState.requireOnline && !needReactivation;
                if (active) state = STATE_ACTIVE.ACT;
                else if (!licenseOk) state = STATE_ACTIVE.EXP;
                if (offlineState.requireOnline && licenseOk) message = offlineState.message;
                if (needReactivation) message = 'Máy chủ chấm điểm cần kích hoạt lại bản quyền.';
            } else {
                message = 'Máy chủ chấm điểm chưa kích hoạt bản quyền.';
            }

            // 2. Giới hạn số điện thoại (không có thông tin maxPhones → không giới hạn)
            const rawMax = cloudStore.get('maxPhones');
            const maxPhones = rawMax !== null && rawMax !== undefined && rawMax !== '' && Number.isFinite(Number(rawMax)) ? Number(rawMax) : null;
            const inUse = await phones.getPhonesInUse(deviceId);
            const seatGranted = active && (maxPhones === null || inUse.length < maxPhones);
            if (active && !seatGranted) {
                message = `Đã đủ số điện thoại giám định được phép (${inUse.length}/${maxPhones}).`;
            }

            // 3. Ghi nhận điện thoại (chỉ khi được cấp chỗ, để không chiếm chỗ khi bị từ chối)
            if (seatGranted && deviceId) {
                const data = {
                    key_license: body?.key_license || row.license_key,
                    uuid_desktop: body?.uuid_desktop || uuid_desktop,
                    device_id: deviceId,
                    expired_date: row.expiration_date,
                    device_name: body?.device_name || null,
                    device_model: body?.device_model || null,
                    platform: body?.platform || null,
                    app_version: body?.app_version || null,
                    last_seen_at: new Date().toISOString(),
                };
                const all = (await init_config_db.getAllLicenseChild()) || [];
                const existing = all.filter((r) => r.device_id === deviceId).sort((a, b) => b.id - a.id)[0];
                if (existing) await init_config_db.updateLicenseChild(existing.id, data);
                else await init_config_db.insertLicenseChild(data);
            }

            return {
                active,
                expired_date: row?.expiration_date || '',
                license_key: row?.license_key || body?.key_license || '',
                license_name: row?.package_name || null,
                active_status_code: state.code,
                active_status_name: state.name,
                shared: true,
                max_phones: maxPhones,
                phones_in_use: inUse.length,
                seat_granted: seatGranted,
                message,
                // Figma app giám định 9C: bản app tối thiểu + APK tải qua LAN
                ...require('../../config/judge-app').judgeAppRequirement(body?.app_version),
            }
        } catch (error) {
            console.log('[verify_active] error: ', error);
            return {
                active: false,
                expired_date: '',
                license_key: body?.key_license || '',
                license_name: null,
                active_status_code: STATE_ACTIVE.NOT_ACT.code,
                active_status_name: STATE_ACTIVE.NOT_ACT.name,
                shared: true,
                max_phones: null,
                phones_in_use: 0,
                seat_granted: false,
                ...require('../../config/judge-app').judgeAppRequirement(body?.app_version),
            }
        }
    }

    register_referrer = async (body)=>{
        try {
            const param = {
                device_id:      body?.device_id,
                key_license:    body?.key_license,
                uuid_desktop:   body?.uuid_desktop,
            }
            // 1. kiểm tra key_license / device_id /uuid_desktop => nếu không tồn tại báo lỗi | thành công
            const uuid_desktop = await getUUID();
            const license_info = await init_config_db.getConfigByUUID(uuid_desktop);
            if(license_info.uuid_desktop != body?.uuid_desktop || license_info.key_license!= license_info?.key_license ){
                return false
            }
            const license_child  = await init_config_db.getLicenseChildByConndition(param);
            if(!license_child) return false
            return true
        } catch (error) {
            return false
        }
    }

    get_config_system = async ()=>{
        try {
            const res_config  = await init_config_db.getAllKeyValueByKey('system');
            // Danh sách các trường là string (không convert sang number)
            const stringFields = [
                'ten_giai_dau',
                'mo_ta_giai_dau'
            ];
            let config = {};
            res_config.filter((ele)=> allow.includes(ele.child_key)).forEach(element => {
                // Nếu là string field thì giữ nguyên, còn lại convert sang number
                if (stringFields.includes(element.child_key)) {
                    config[`${element.child_key}`] = element.value;
                } else {
                    config[`${element.child_key}`] = Number(element.value);
                }
            });
            return config
        } catch (error) {
            console.log('[get_information_system] error: ', error);
            return {}
        }
    }
}
const instances = new Client()
module.exports = instances;
