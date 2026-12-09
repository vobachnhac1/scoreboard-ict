const os = require('os');
const si = require('systeminformation');


// Khởi tạo cấu hình
InitProject = () => {
    // lấy maccaddress | license
    try {
        const networkInterfaces = os.networkInterfaces();
        let macAddress = null;
        for (const name of Object.keys(networkInterfaces)) {
            if (macAddress) break;
            const netInterface = networkInterfaces[name];
            if (netInterface) {
                for (const iface of netInterface) {
                    if (macAddress) break;
                    if (!iface.internal && iface.mac !== '00:00:00:00:00:00') {
                        macAddress = iface.mac
                    }
                }
            }
        }
        return macAddress;
    } catch (error) {
        return null;
    }
};

getMacAddress = () => {
    // lấy maccaddress | license
    try {
        const networkInterfaces = os.networkInterfaces();
        let macAddress = null;
        for (const name of Object.keys(networkInterfaces)) {
            if (macAddress) break;
            const netInterface = networkInterfaces[name];
            if (netInterface) {
                for (const iface of netInterface) {
                    if (macAddress) break;
                    if (!iface.internal && iface.mac !== '00:00:00:00:00:00') {
                        macAddress = iface.mac
                    }
                }
            }
        }
        return macAddress;
    } catch (error) {
        return null;
    }
};

getUUID = async () => {
    try {
        const data = await si.uuid()
        return data.hardware
    } catch (error) {
        return null
    }
}

getIP = async () => {
    // IP LAN để điện thoại giám định kết nối (mã QR / mã phòng).
    // Bản cũ lấy địa chỉ IPv4 cuối cùng tìm thấy, nên máy có VPN (Tailscale 100.x) hoặc Docker/máy ảo
    // đưa cho điện thoại một IP không vào được. Ưu tiên IP mạng nội bộ (192.168/10/172.16–31) trên card thật.
    try {
        const score = (name, addr) => {
            if (/^169\.254\./.test(addr)) return -1;                       // IP tự cấp khi không có DHCP
            const cgnat = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(addr); // VPN kiểu Tailscale
            const lan = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(addr);
            const virtualIf = /^(docker|br-|veth|vmnet|vbox|utun|tun|tap|tailscale|zt|bridge|llw|awdl)/i.test(name);
            return (lan ? 4 : cgnat ? 0 : 2) + (virtualIf ? -2 : 1);
        };
        let best = null;
        for (const [name, iface] of Object.entries(os.networkInterfaces())) {
            for (const info of iface || []) {
                if (info.family !== 'IPv4' || info.internal) continue;
                const sc = score(name, info.address);
                if (!best || sc > best.sc) best = { sc, ip: info.address };
            }
        }
        return best ? best.ip : null;
    } catch (error) {
        return null
    }
}

module.exports = {
    getIP: getIP,
    getUUID: getUUID,
    InitProject: InitProject,
    getMacAddress: getMacAddress,
    API_ENCRYPTION_ENABLED: true,
    API_ENCRYPTION_KEY: 'vohiendai_secret_key_encryption_32',
};