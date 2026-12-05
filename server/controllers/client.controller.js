const ClientService = require('../services/client');

class ClientController {

    async clientCheckActive (req, res) {
        try {
            const result  = await ClientService.verify_active(req.body);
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

    async clientRegisterReferrer (req, res) {
        try {
            const result  = await ClientService.register_referrer(req.body);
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

    // Figma app giám định 2B: nhập mã phòng 6 số thay quét QR – trả cùng nội dung với mã QR
    async clientJoinByCode (req, res) {
        try {
            const roomCode = require('../services/admin/room-code');
            const ip = req.ip || req.socket?.remoteAddress;
            const result = roomCode.verify(req.body?.code, ip);
            if (!result.ok) {
                const status = result.reason === 'LOCKED' ? 429 : 404;
                return res.status(status).json({ success: false, code: result.reason, message: result.reason === 'LOCKED' ? 'Nhập sai quá nhiều lần' : 'Mã phòng không đúng hoặc đã hết hạn', data: result });
            }
            res.status(200).json({ success: true, message: 'Thực hiện thành công', data: result.payload });
        } catch (error) {
            console.log('error: ', error);
            res.status(500).json({ success: false, message: 'Hệ thống xử lý lỗi.', data: {} });
        }
    }

    async getInformationSystem (req, res) {
        try {
            const result  = await ClientService.get_config_system();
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
let instances = new ClientController();
module.exports = instances;
