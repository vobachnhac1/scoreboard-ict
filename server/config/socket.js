const { CONSTANT, RES_TYPE, STATE_SOCKET, STATE_REG_CONN } = require('../constants');
const crypto = require('crypto');
const init_config_db = require('../services/init-config');
const { getIP } = require('./config');

// Wrapper function để bọc socket handlers với try/catch
const safeSocketHandler = (handlerName, handler) => {
    return async function(...args) {
        try {
            await handler.apply(this, args);
        } catch (error) {
            console.error(` Error in socket handler [${handlerName}]:`, {
                error: error.message,
                stack: error.stack,
                timestamp: new Date().toISOString()
            });

            // Không crash server, chỉ log error
            // Có thể emit error về client nếu cần
            try {
                if (this && this.emit) {
                    this.emit('RES_MSG', {
                        status: 500,
                        message: `Lỗi server khi xử lý ${handlerName}`,
                        error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
                    });
                }
            } catch (emitError) {
                console.error(` Error khi emit error message:`, emitError);
            }
        }
    };
};

// Danh sách điện thoại giám định đang kết nối (chờ duyệt/đã duyệt) – dùng cho giới hạn số điện thoại & heartbeat
let connectedPhonesGetter = null;
const getConnectedPhones = () => (connectedPhonesGetter ? connectedPhonesGetter() : null);
// Nạp lại cấu hình chấm điểm (gọi sau khi lưu Cấu hình hệ thống để áp dụng ngay)
let scoringConfigReloader = null;
const reloadScoringConfig = () => (scoringConfigReloader ? scoringConfigReloader() : Promise.resolve(null));

InitSocket = async (io) => {
/// ---------------------- SOCKET IO ---------------------- ///
    // permission: 1: cho phép gửi tin nhắn, 9: admin | 8: view client
    let list_connect = []; // danh sách kết nối
    let list_room = []; //  danh sách phòng
    // Thông tin trận gần nhất theo phòng (DK_INFO / QUYEN_INFO, có `discipline`): gửi lại cho điện thoại
    // vừa được xếp ghế để app giám định tự mở đúng bảng chấm (Figma app giám định – bước 4)
    let lastMatchInfo = {};
    let isCounting = false; // biến kiểm tra trạng thái đếm

    // đỏ (cho REQ_MSG - legacy)
    let socketSetDo1 = new Set();
    let socketSetDo2 = new Set();
    let socketSetDo3 = new Set();

    // xanh (cho REQ_MSG - legacy)
    let socketSetXanh1 = new Set();
    let socketSetXanh2 = new Set();
    let socketSetXanh3 = new Set();

    // Mới: Sets cho SCORE_RED và SCORE_BLUE
    // Structure: Map<referrer, Map<score, Set<socket_id>>>
    let redScoreSets = {
        1: new Set(), // score = 1 (vàng)
        2: new Set(), // score = 2 (xanh lá)
        3: new Set()  // score = 3 (đỏ)
    };
    let blueScoreSets = {
        1: new Set(), // score = 1 (vàng)
        2: new Set(), // score = 2 (xanh lá)
        3: new Set()  // score = 3 (đỏ)
    };
    let isCountingRed = false;
    let isCountingBlue = false;

    let config = {
        cau_hinh_lay_diem_thap : true, // 3 giám định: 1 giám định cho điểm 1 và 1 giám định cho điểm 2 => lấy điểm 1
        thoi_gian_tinh_diem:        1000, // miliseconds
        thoi_gian_hiep:             90, // giây
        thoi_gian_nghi_giua_hiep:   30, // giây
        thoi_gian_y_te:             120, // giây
        so_hiep:                    3, // 1 -> 5
        so_giam_dinh:               3, // 3|5
        tran_so : 1,
        vdv_xanh: {
            diem_tong: 0,
            diem_tru: 0,
            diem_cong: 0,
            so_lan_nhac_nho: 0,
            so_lan_canh_cao: 0,
            thang_cuoc: false
        },
        vdv_do: {
            diem_tong: 0,
            diem_tru: 0,
            diem_cong: 0,
            so_lan_nhac_nho: 0,
            so_lan_canh_cao: 0,
            thang_cuoc: false
        }
    }

    // Lưu danh sách kết nối hiện tại permission = 6(Admin) | permission = 0(Client)
    let MapConn ={};
    let MapConnAll = {}
    let connAdmin = {}
    // Ghế của giám định vừa rớt mạng, theo device_id: nối lại trong SEAT_RESTORE_MS thì tự trả ghế + quyền chấm.
    // Bị thư ký chủ động Ngắt thì không lưu (token đã bị xoá trước khi socket đóng).
    let LostSeats = {}
    const SEAT_RESTORE_MS = 10 * 60 * 1000;
    // Chuyển trận giữa các máy (N6/N9): gửi MATCH_MOVED cho điện thoại trong phòng hiện tại (app giám định 8B)
    require('../services/court').init({
        notify: (event, data) => {
            const room = connAdmin?.room_id;
            if (room) io.to(room).emit(event, { type: event, status: 200, message: 'Thực hiện thành công', data });
        },
        getRoomId: () => connAdmin?.room_id || null,
    });
    connectedPhonesGetter = () => Object.values(MapConn)
        .filter((c) => c && c.device_id && c.register_status_code !== 'ADMIN' &&
            [STATE_REG_CONN.PROCESSING.CODE, STATE_REG_CONN.CONNECTED.CODE].includes(c.register_status_code))
        .map((c) => ({ device_id: c.device_id, device_name: c.device_name, register_status_code: c.register_status_code }));
    // thực hiện gọi API lấy cấu hình admin 
    const fetchAdminConfig = async () => {
        try {
            const res_config  = await init_config_db.getAllKeyValueByKey('system');
            let config = {};
            res_config.forEach(element => {
                config[`${element.child_key}`] = element.value;
            });
            return config
        } catch (error) {
            console.log('[fetchAdminConfig] error: ', error);
            return {}
        }
    }
    // gán vào cấu hình 
    // Giá trị cấu hình lưu dạng chuỗi ('0'/'1'/'true'/'false')
    const toBool = (v, def) => {
        if (v === undefined || v === null || v === '') return def;
        return !['0', 'false', 'off', 'no'].includes(String(v).trim().toLowerCase());
    };
    const toPositiveInt = (v, def) => {
        const n = Number(v);
        return Number.isInteger(n) && n > 0 ? n : def;
    };
    // Nạp cấu hình hệ thống và chuẩn hoá các khoá server dùng để tính điểm.
    // Màn Cấu hình lưu "lấy điểm thấp" ở khoá cau_hinh_doi_khang_diem_thap.
    const reloadConfig = async () => {
        const res = await fetchAdminConfig();
        config = {
            ...config,
            ...res,
            cau_hinh_lay_diem_thap: toBool(res.cau_hinh_doi_khang_diem_thap ?? res.cau_hinh_lay_diem_thap, true),
            so_giam_dinh: toPositiveInt(res.so_giam_dinh, 3),
            thoi_gian_tinh_diem: toPositiveInt(res.thoi_gian_tinh_diem, 1000),
        };
        console.log('[socket] cấu hình chấm điểm: ', {
            so_giam_dinh: config.so_giam_dinh,
            thoi_gian_tinh_diem: config.thoi_gian_tinh_diem,
            cau_hinh_lay_diem_thap: config.cau_hinh_lay_diem_thap,
        });
        return config;
    };
    scoringConfigReloader = reloadConfig;
    reloadConfig();

    // Danh sách kết nối gửi cho giao diện: KHÔNG kèm token của giám định (chỉ server cần token)
    const publicConn = () => Object.fromEntries(
        Object.entries(MapConn).map(([k, v]) => [k, v ? { ...v, token: null, has_token: !!v.token } : v])
    );
    // Phòng riêng của các socket bảng điểm (desktop) để nhận danh sách kết nối
    const ADMIN_ROOM = '__scoreboard_admins__';
    const MAX_PERF_SCORE = 100;
    const LOOPBACK_RE = /^(127\.|::1$|::ffff:127\.)/;

    io.on('connection', (socket) => {
        console.log('\nMột client đã kết nối:', socket.id);
        // admin
        const admin = MapConn[`${socket.id}`];        
        const init = { 
            room_id: admin?.room_id ?? null,
            client_ip: socket.handshake.address.split('::ffff:').pop(),
            uuid_desktop: null,
            device_id: null,
            device_name: null,

            connect_status_code: STATE_SOCKET.CONNECTED.CODE,
            connect_status_name: STATE_SOCKET.CONNECTED.NAME,
            register_status_code: STATE_SOCKET.DISCONNECT.CODE,
            register_status_name: STATE_SOCKET.DISCONNECT.NAME,
            referrer: 0,
            socket_id: socket.id,
            permission: 0,
            token: null,
        }   
        list_connect.push(init);
        MapConn[`${socket.id}`] = init
        console.log('MapConn: ', MapConn);

        // Bảng điểm (giao diện desktop) luôn nối socket qua localhost; điện thoại nối qua LAN.
        const isLocalSocket = () =>
            LOOPBACK_RE.test(socket.handshake.address || '') || process.env.SCOREBOARD_ALLOW_REMOTE_ADMIN === '1';
        // Socket đã đăng ký làm giám định (REGISTER / gửi thông tin thiết bị) thì không được làm bảng điểm
        const isJudgeSocket = () => {
            const c = MapConn[`${socket.id}`];
            return !!c && c.register_status_code !== 'ADMIN' && (!!c.device_id ||
                [STATE_REG_CONN.PROCESSING.CODE, STATE_REG_CONN.CONNECTED.CODE].includes(c.register_status_code));
        };
        const canActAsAdmin = () =>
            MapConn[`${socket.id}`]?.register_status_code === 'ADMIN' || (isLocalSocket() && !isJudgeSocket());
        // Chặn lệnh quản trị (duyệt/từ chối/ngắt/phân giám định...) từ thiết bị không phải bảng điểm
        const requireAdmin = (eventName) => {
            if (canActAsAdmin()) return true;
            console.warn(`[socket] Từ chối ${eventName} từ ${socket.id} (${socket.handshake.address}): không phải bảng điểm`);
            socket.emit('RES_MSG', {
                type: eventName,
                status: 403,
                message: 'Không có quyền thực hiện thao tác quản trị',
                data: null
            });
            return false;
        };

        // Giao diện desktop (localhost) nhận danh sách kết nối như trước; thiết bị trong LAN thì không
        if (isLocalSocket()) socket.join(ADMIN_ROOM);
        io.to(ADMIN_ROOM).emit('RES_ROOM_ADMIN', {
            status: 200,
            message: 'Thực hiện thành công',
            path:  "ADMIN_FETCH_CONN",
            data: {
                ls_conn: publicConn()
            }
        });

        io.to(socket.id).emit('RES_MSG', {
            type: RES_TYPE.INIT,
            status: 200,
            message: 'Kết nối thành công',
            data: init
        })
        // GET_INFO_DEVICE: nhận thông tin thiết bị gửi về cập nhât vào mapConn
        socket.on(CONSTANT.GET_INFO_DEVICE, safeSocketHandler('GET_INFO_DEVICE', (input) => {
            console.log('GET_INFO_DEVICE: ', input);
            const {device_id, device_name} = input;
            const client = MapConn[`${socket.id}`];
            if(!client){
                return;
            }
            MapConn[`${socket.id}`] = {
                ...client,
                device_id: device_id,
                device_name: device_name
            }

            // Điện thoại vừa rớt mạng nối lại → tự trả ghế cũ nếu còn hạn, cùng phòng và ghế chưa có máy khác
            if (restoreLostSeat(socket, device_id)) return;

            // gửi thông tin thiết bị về cho admin
            io.to(client?.room_id).emit('RES_ROOM_ADMIN', {
                status: 200,
                message: 'Thực hiện thành công',
                path:  "ADMIN_FETCH_CONN",
                data: {
                    ls_conn: publicConn()
                }
            });
        }))

        // 1. Admin tạo một phòng để kết nối
        socket.on(CONSTANT.REGISTER_ROOM_ADMIN, safeSocketHandler('REGISTER_ROOM_ADMIN', async (input) => {
            console.log('|------ INPUT REGISTER_ROOM_ADMIN: ', input);
            if (!isLocalSocket() || isJudgeSocket()) {
                requireAdmin(CONSTANT.REGISTER_ROOM_ADMIN);
                return;
            }
            if(input?.room_id){
                socket.join(input?.room_id);
                socket.join(ADMIN_ROOM);
                console.log(`${socket.id}(Admin) đã tham gia phòng ${input?.room_id}`);
                // Mở bảng điểm → nạp lại cấu hình (số giám định, lấy điểm thấp... có thể vừa đổi)
                reloadConfig();
                // cập nhật dữ liệu (gán ADMIN ngay – các lệnh quản trị gửi liền sau không bị từ chối)
                const admin = MapConn[`${socket.id}`];
                MapConn[`${socket.id}`] = { ...admin, register_status_code: 'ADMIN', register_status_name: 'ADMIN', room_id: input?.room_id };
                // IP admin
                const ip = await getIP();

                MapConn[`${socket.id}`] = {
                    ...MapConn[`${socket.id}`],
                    admin_ip: ip,
                    connect_status_code: getConnectStatusCode('active'),
                    connect_status_name: getConnectStatusName('active'),
                    register_status_code: 'ADMIN',
                    register_status_name: 'ADMIN',
                    referrer: 6,
                    socket_id: socket.id,
                    room_id: input?.room_id,
                    uuid_desktop: input?.uuid_desktop,
                    token: null
                }
                connAdmin = MapConn[`${socket.id}`]
                // Phản hồi Admin
                io.to(input?.room_id).emit('RES_ROOM_ADMIN', {
                    path: CONSTANT.REGISTER_ROOM_ADMIN,
                    status: 200,
                    message: 'Thực hiện thành công',
                    data: {
                        room_id: input?.room_id,
                        ls_conn: publicConn()
                    }
                });
            }
        }));

        // 2. client gửi thông tin sau khi kết nối đến phòng bước 1
        socket.on(CONSTANT.REGISTER, safeSocketHandler('REGISTER', (input) => {
            console.log('|------ INPUT REGISTER: ', input);
            const roomExists = io.sockets.adapter.rooms.has(input.room_id);
            const client = MapConn[`${socket.id}`]
            if (!roomExists) {
                socket.emit('RES_MSG', {
                    type: RES_TYPE.REGISTER,
                    status: 400,
                    message: 'Đăng ký không thành công. Vui lòng scanQR để tíếp tục',
                    data: client
                });
                return
            }
            if(client?.token){
                socket.emit('RES_MSG', {
                    status: 200,
                    message: 'Đã phê duyệt kết nối',
                    type: RES_TYPE.APPROVE_CONNECT, 
                    data: client
                }); 
                return;
            }
            const upt_client = {
                ...client,  
                client_ip: input.ip ?? client?.client_ip,
                room_id: input.room_id,
                referrer: input.referrer,
                // App mobile không gửi device_name khi REGISTER → giữ tên đã nhận qua GET_INFO_DEVICE
                device_id: input.device_id ?? client?.device_id,
                device_name: input.device_name ?? client?.device_name,
                socket_id: socket.id,
                permission: 1,
                connect_status_code: getConnectStatusCode('active'), 
                connect_status_name: getConnectStatusName('active'), 
                register_status_code: getRegisterStatusCode('pending'),
                register_status_name: getRegisterStatusName('pending'),
                socket_id: socket.id, 
                token: null
            }

            socket.join(input?.room_id);
            console.log(`MOBILE ${socket.id} đã tham gia phòng ${input?.room_id}`);

            MapConn[`${socket.id}`] = upt_client
            io.to(input?.room_id).emit('RES_ROOM_ADMIN', {
                status: 200,
                message: 'Thực hiện thành công',
                data: {
                    room_id: input?.room_id,
                    ls_conn: publicConn()
                }
            });

            socket.emit('RES_MSG', {
                type: RES_TYPE.REGISTER,
                status: 200,
                message: 'Đăng ký thành công, chờ phê duyệt',
                data: upt_client
            });

        }));

        // 3. Admin phê duyệt kết nối
        socket.on(CONSTANT.APPROVED, safeSocketHandler('APPROVED', (input) => {
            if (!requireAdmin(CONSTANT.APPROVED)) return;
            console.log('|------ INPUT APPROVED: ', input);
            const token = crypto.randomBytes(32).toString('hex');
            const client = MapConn[`${input.socket_id}`]
            if(!client){
                io.to(input?.room_id).emit('RES_ROOM_ADMIN', {
                    status: 400,
                    message: 'Thực hiện lỗi',
                    data: {
                        room_id: input?.room_id,
                        ls_conn: publicConn()
                    }
                });
                return;
            }else{
                if(client?.token){
                    console.log('client.token: ', client?.token);
                    io.to(input?.socket_id).emit('RES_MSG', {
                        status: 200,
                        message: 'Đã phê duyệt kết nối',
                        type: RES_TYPE.APPROVE_CONNECT, 
                        data: client
                    }); 
                    return;
                }
                const upt_client ={
                    ...client,
                    referrer: 0, // chưa gán vị trí giám định | chờ phân công
                    connect_status_code: getConnectStatusCode('active'), 
                    connect_status_name: getConnectStatusName('active'), 
                    register_status_code: getRegisterStatusCode('approved'),
                    register_status_name: getRegisterStatusName('approved'),
                    token: token
                }
                MapConn[`${input.socket_id}`] = upt_client
                io.to(input?.socket_id).emit('RES_MSG', {
                    status: 200,
                    message: 'Đã phê duyệt kết nối',
                    type: RES_TYPE.APPROVE_CONNECT, 
                    data: upt_client
                }); 

                io.to(input?.room_id).emit('RES_ROOM_ADMIN', {
                    status: 200,
                    message: 'Thực hiện thành công',
                    data: {
                        room_id: input?.room_id,
                        ls_conn: publicConn()
                    }
                });
            }
        }));

        // 4. Admin từ chối kết nối
        socket.on(CONSTANT.REJECTED, safeSocketHandler('REJECTED', (input) => {
            if (!requireAdmin(CONSTANT.REJECTED)) return;
            console.log('|------ INPUT REJECTED: ', input);
            const client = MapConn[`${input.socket_id}`];
            if(!client){
                io.to(input?.room_id).emit('RES_ROOM_ADMIN', {
                    status: 400,
                    message: 'Thực hiện lỗi',
                    data: {
                        room_id: input?.room_id,
                        ls_conn: publicConn()
                    }
                });
                return;
            }
            const upt_client ={
                ...client,
                connect_status_code: getConnectStatusCode('active'), 
                connect_status_name: getConnectStatusCode('active'), 
                register_status_code: getRegisterStatusCode('pending'),
                register_status_name: getRegisterStatusCode('pending'),
                permission: 0,
                token: null
            }
            MapConn[`${input.socket_id}`] = upt_client
            io.to(input.socket_id).emit('RES_MSG', {
                status: 200,
                message: 'Đã từ chối kết nối',
                type: RES_TYPE.APPROVE_CONNECT,
                data: upt_client
            });
            io.to(input?.room_id).emit('RES_ROOM_ADMIN', {
                status: 200,
                message: 'Thực hiện thành công',
                data: {
                    room_id: input?.room_id,
                    ls_conn: publicConn()
                }
            });
        }));

        // 5. Admin ngắt kết nối client
        socket.on(CONSTANT.DISCONNECT_CLIENT, safeSocketHandler('DISCONNECT_CLIENT', (input) => {
            if (!requireAdmin(CONSTANT.DISCONNECT_CLIENT)) return;
            console.log('|------ INPUT DISCONNECT_CLIENT: ', input);
            // Điện thoại chưa đăng ký chưa có room_id → dùng phòng của bảng điểm để báo lại danh sách
            input = { ...input, room_id: input?.room_id || connAdmin?.room_id || null };
            const client = MapConn[`${input.socket_id}`];
            // Thư ký chủ động gỡ → không tự trả ghế khi máy này nối lại
            if (client?.device_id) delete LostSeats[client.device_id];
            if(!client){
                io.to(input?.room_id).emit('RES_ROOM_ADMIN', {
                    status: 400,
                    message: 'Thực hiện lỗi',
                    data: {
                        room_id: input?.room_id,
                        ls_conn: publicConn()
                    }
                });
                return;
            }
            const upt_client ={
                ...client,
                connect_status_code: getConnectStatusCode('inactive'), 
                connect_status_name: getConnectStatusCode('inactive'), 
                register_status_code: getRegisterStatusCode('rejected'),
                register_status_name: getRegisterStatusName('rejected'),
                permission: 0,
                token: null
            }
            MapConn[`${input.socket_id}`] = upt_client


            // Ngắt kết nối client
            io.to(input.socket_id).emit('RES_MSG', {
                status: 200,
                message: 'Đã ngắt kết nối client',
                type: RES_TYPE.DISCONNECT_CLIENT,
                data: null
            });

            setTimeout(() => {
                disconnectBySocketId(input.socket_id);
            }, 1000);

            io.to(input?.room_id).emit('RES_ROOM_ADMIN', {
                status: 200,
                message: 'Thực hiện thành công',
                data: {
                    room_id: input?.room_id,
                        ls_conn: publicConn()
                }
            });

            socket.emit('RES_MSG', {
                status: 200,
                message: 'Đã ngắt kết nối',
                data: upt_client
            });
        }));

        // Trả ghế cho điện thoại nối lại sau khi rớt mạng (không cần app gửi gì thêm – chạy cả với app bản cũ)
        function restoreLostSeat(sock, deviceId) {
            if (!deviceId) return false;
            let lost = LostSeats[deviceId];
            // Máy chủ chưa kịp nhận ra kết nối cũ đã chết (ping timeout 20–45 giây) mà điện thoại đã nối lại:
            // phiên cũ cùng device_id vẫn giữ ghế → coi như vừa rớt, gỡ phiên cũ để chuyển ghế sang phiên mới
            const stale = Object.values(MapConn).find((c) => c && c.socket_id !== sock.id && c.device_id === deviceId &&
                c.token && Number(c.referrer) > 0 && c.register_status_code === STATE_REG_CONN.CONNECTED.CODE);
            if (stale) {
                lost = { referrer: stale.referrer, room_id: stale.room_id, at: Date.now() };
                delete MapConn[`${stale.socket_id}`];
                disconnectBySocketId(stale.socket_id);
            }
            if (!lost) return false;
            delete LostSeats[deviceId];
            const referrer = Number(lost.referrer);
            const roomId = connAdmin?.room_id;
            const fresh = Date.now() - lost.at <= SEAT_RESTORE_MS;
            const sameRoom = !!roomId && lost.room_id === roomId;
            const taken = Object.values(MapConn).some((c) => c && c.socket_id !== sock.id && c.device_id !== deviceId &&
                c.register_status_code === STATE_REG_CONN.CONNECTED.CODE && Number(c.referrer) === referrer);
            if (!fresh || !sameRoom || taken || !(referrer > 0)) {
                console.log(`[restore] Không trả ghế GĐ${referrer} cho ${deviceId}: fresh=${fresh} sameRoom=${sameRoom} taken=${taken}`);
                return false;
            }
            sock.join(roomId);
            MapConn[`${sock.id}`] = {
                ...MapConn[`${sock.id}`],
                room_id: roomId,
                referrer: lost.referrer,
                permission: 1,
                connect_status_code: getConnectStatusCode('active'),
                connect_status_name: getConnectStatusName('active'),
                register_status_code: getRegisterStatusCode('approved'),
                register_status_name: getRegisterStatusName('approved'),
                token: crypto.randomBytes(32).toString('hex'),
            };
            const upd = MapConn[`${sock.id}`];
            console.log(`[restore] Trả lại ghế GĐ${referrer} cho ${deviceId} (${sock.id})`);
            sock.emit('RES_MSG', {
                status: 200,
                message: 'Đã kết nối lại vị trí giám định',
                type: RES_TYPE.APPROVE_CONNECT,
                data: upd,
            });
            sock.emit(CONSTANT.INFO_REF, {
                type: CONSTANT.INFO_REF,
                status: 200,
                message: 'Thực hiện thành công',
                data: { referrer: upd.referrer },
            });
            io.to(ADMIN_ROOM).emit('RES_ROOM_ADMIN', {
                status: 200,
                message: `Giám định ${referrer} đã kết nối lại`,
                path: CONSTANT.ADMIN_FETCH_CONN,
                data: {
                    ls_conn: publicConn(),
                    restored: { socket_id: sock.id, device_id: deviceId, referrer: upd.referrer },
                },
            });
            return true;
        }

        // 5b. Admin "Kết nối lại" 1 giám định (F1 trên bảng điểm Quyền/Võ nhạc):
        //     làm mới phiên của điện thoại – gửi lại trạng thái (đã duyệt: APPROVE_CONNECT; chờ duyệt: REGISTER)
        //     + vị trí (INFO_REF) để app mobile cập nhật lại màn hình. Điện thoại đã rớt thì báo lỗi rõ cho bảng điểm.
        //     (Trước đây máy chủ không xử lý sự kiện này nhưng bảng điểm vẫn báo "thành công".)
        socket.on('RECONNECT_CLIENT', safeSocketHandler('RECONNECT_CLIENT', (input) => {
            if (!requireAdmin('RECONNECT_CLIENT')) return;
            const socketId = input?.socket_id;
            const client = socketId ? MapConn[`${socketId}`] : null;
            const live = socketId ? io.sockets.sockets.get(socketId) : null;
            const reply = (status, message, extra = {}) => socket.emit('RES_ROOM_ADMIN', {
                path: 'RECONNECT_CLIENT',
                status,
                message,
                data: { socket_id: socketId ?? null, referrer: client?.referrer ?? input?.referrer ?? null, ...extra, ls_conn: publicConn() },
            });
            if (!client || !live || client.register_status_code === 'ADMIN') {
                return reply(404, 'Giám định đã mất kết nối – mở lại ứng dụng trên điện thoại, đăng ký lại và duyệt lại vị trí');
            }
            const roomId = client.room_id ?? input?.room_id ?? MapConn[`${socket.id}`]?.room_id;
            if (roomId) live.join(roomId);
            MapConn[`${socketId}`] = {
                ...client,
                room_id: roomId,
                connect_status_code: getConnectStatusCode('active'),
                connect_status_name: getConnectStatusName('active'),
            };
            const upd = MapConn[`${socketId}`];
            const approved = !!upd.token && upd.register_status_code === STATE_REG_CONN.CONNECTED.CODE;
            // Đã duyệt → gửi lại quyền chấm; đang chờ duyệt → gửi lại trạng thái "chờ phê duyệt" để app cập nhật màn hình
            io.to(socketId).emit('RES_MSG', approved ? {
                status: 200,
                message: 'Đã làm mới kết nối',
                type: RES_TYPE.APPROVE_CONNECT,
                data: upd,
            } : {
                status: 200,
                message: 'Đã làm mới kết nối, chờ phê duyệt',
                type: RES_TYPE.REGISTER,
                data: { ...upd, token: null },
            });
            io.to(socketId).emit(CONSTANT.INFO_REF, {
                type: CONSTANT.INFO_REF,
                status: 200,
                message: 'Thực hiện thành công',
                data: { referrer: upd.referrer },
            });
            reply(200, approved ? `Đã làm mới kết nối giám định ${upd.referrer}` : 'Đã làm mới kết nối – thiết bị đang chờ duyệt vị trí');
        }));

        // 7. Nhận tin nhắn từ client
        socket.on(CONSTANT.REQ_MSG, safeSocketHandler('REQ_MSG', (input) => {
            // Nếu chưa đếm thì bắt đầu đếm
            const {score:{blue,red}, key} = input;
            if(!key){
                socket.emit('RES_MSG', {
                    status: 'error',
                    message: 'Thiết bị chưa được xác thực',
                });
                return
            }
            if (!isCounting) {
                isCounting = true;
                // điểm xanh
                if(blue == 1){
                    socketSetXanh1.add(socket.id);
                }else if(blue == 2){
                    socketSetXanh2.add(socket.id);
                }else if(blue == 3){
                    socketSetXanh3.add(socket.id);
                }

                // điểm đỏ  
                if(red == 1){
                    socketSetDo1.add(socket.id);

                }else if(red == 2){
                    socketSetDo2.add(socket.id);

                }else if(red == 3){
                    socketSetDo3.add(socket.id);
                }

                // Bắt đầu đếm trong 1 giây
                setTimeout(() => {
                    console.log(`Số lượng socketSetXanh1 trong 1s: ${socketSetXanh1.size}`);
                    console.log(`Số lượng socketSetXanh2 trong 1s: ${socketSetXanh2.size}`);
                    console.log(`Số lượng socketSetXanh3 trong 1s: ${socketSetXanh3.size}`);
                    console.log(`Số lượng socketSetDo1 trong 1s: ${socketSetDo1.size}`);
                    console.log(`Số lượng socketSetDo2 trong 1s: ${socketSetDo2.size}`);
                    console.log(`Số lượng socketSetDo3 trong 1s: ${socketSetDo3.size}`);
                    if(config.so_giam_dinh == 3){
                        // Nếu có 2 socket trở lên thì cộng điểm
                        // Xanh cộng 1
                        if(socketSetXanh1.size >= 2 ){
                            config.vdv_xanh.diem_cong += 1;
                            console.log(` Xanh được +1 điểm! Tổng điểm: ${config.vdv_xanh.diem_cong}`);
                        }

                        // Xanh cộng 2
                        if(socketSetXanh2.size >= 2 ){
                            config.vdv_xanh.diem_cong += 2;
                            console.log(` Xanh được +2 điểm! Tổng điểm: ${config.vdv_xanh.diem_cong}`);
                        }

                        // Xanh cộng 3
                        if(socketSetXanh3.size >= 2 ){
                            config.vdv_xanh.diem_cong += 3;
                            console.log(` Xanh được +3 điểm! Tổng điểm: ${config.vdv_xanh.diem_cong}`);
                        }
                        // Đỏ cộng 1
                        if(socketSetDo1.size >= 2 ){
                            config.vdv_do.diem_cong += 1;
                            console.log(` Đỏ được +1 điểm! Tổng điểm: ${config.vdv_do.diem_cong}`);
                        }
                        // Đỏ cộng 2
                        if(socketSetDo2.size >= 2 ){
                            config.vdv_do.diem_cong += 2;
                            console.log(` Đỏ được +2 điểm! Tổng điểm: ${config.vdv_do.diem_cong}`);
                        }
                        // Đỏ cộng 3
                        if(socketSetDo3.size >= 2 ){
                            config.vdv_do.diem_cong += 3;
                            console.log(` Đỏ được +3 điểm! Tổng điểm: ${config.vdv_do.diem_cong}`);
                        }

                        // thực hiện điểm thấp
                        if(config.cau_hinh_lay_diem_thap){
                            // Xanh cộng 1
                            if((socketSetXanh1.size == 1 && socketSetXanh2.size == 1 && socketSetXanh3.size == 0) 
                                || (socketSetXanh1.size == 1 && socketSetXanh2.size == 1 && socketSetXanh3.size == 1) ){
                                config.vdv_xanh.diem_cong += 1;
                                console.log(` Xanh được +1 điểm! Tổng điểm: ${config.vdv_xanh.diem_cong}`);
                            }

                            // Xanh cộng 2
                            if(socketSetXanh1.size == 0 && socketSetXanh2.size == 1 && socketSetXanh3.size == 1 ){
                                config.vdv_xanh.diem_cong += 2;
                                console.log(` Xanh được +2 điểm! Tổng điểm: ${config.vdv_xanh.diem_cong}`);
                            }

                            // Đỏ cộng 1
                            if((socketSetDo1.size == 1 && socketSetDo2.size == 1 && socketSetDo3.size == 0) 
                                || (socketSetDo1.size == 1 && socketSetDo2.size == 1 && socketSetDo3.size == 1) ){
                                config.vdv_do.diem_cong += 1;
                                console.log(` Đỏ được +1 điểm! Tổng điểm: ${config.vdv_do.diem_cong}`);
                            }

                            // Đỏ cộng 2
                            if(socketSetDo1.size == 0 && socketSetDo2.size == 1 && socketSetDo3.size == 1 ){
                                config.vdv_do.diem_cong += 2;
                                console.log(` Đỏ được +2 điểm! Tổng điểm: ${config.vdv_do.diem_cong}`);
                            }
                        }
                    }else if(config.so_giam_dinh == 5){
                        // Nếu có 3 socket trở lên thì cộng điểm
                        // Xanh cộng 1
                        if(socketSetXanh1.size >= 3 ){
                            config.vdv_xanh.diem_cong += 1;
                            console.log(` Xanh được +1 điểm! Tổng điểm: ${config.vdv_xanh.diem_cong}`);
                        }

                        // Xanh cộng 2
                        if(socketSetXanh2.size >= 3 ){
                            config.vdv_xanh.diem_cong += 2;
                            console.log(` Xanh được +2 điểm! Tổng điểm: ${config.vdv_xanh.diem_cong}`);
                        }

                        // Xanh cộng 3
                        if(socketSetXanh3.size >= 3 ){
                            config.vdv_xanh.diem_cong += 3;
                            console.log(` Xanh được +3 điểm! Tổng điểm: ${config.vdv_xanh.diem_cong}`);
                        }
                        // Đỏ cộng 1
                        if(socketSetDo1.size >= 3 ){
                            config.vdv_do.diem_cong += 1;
                            console.log(` Đỏ được +1 điểm! Tổng điểm: ${config.vdv_do.diem_cong}`);
                        }
                        // Đỏ cộng 2
                        if(socketSetDo2.size >= 3 ){
                            config.vdv_do.diem_cong += 2;
                            console.log(` Đỏ được +2 điểm! Tổng điểm: ${config.vdv_do.diem_cong}`);
                        }
                        // Đỏ cộng 3
                        if(socketSetDo3.size >= 3 ){
                            config.vdv_do.diem_cong += 3;
                            console.log(` Đỏ được +3 điểm! Tổng điểm: ${config.vdv_do.diem_cong}`);
                        }
                        // thực hiện điểm thấp
                        if(config.cau_hinh_lay_diem_thap){
                            // Xanh cộng 1
                            if((socketSetXanh1.size == 2 && socketSetXanh2.size == 1 && socketSetXanh3.size == 0) 
                                || (socketSetXanh1.size == 1 && socketSetXanh2.size == 1 && socketSetXanh3.size == 1)
                                ){
                                config.vdv_xanh.diem_cong += 1;
                                console.log(` Xanh được +1 điểm! Tổng điểm: ${config.vdv_xanh.diem_cong}`);
                            }

                            // Xanh cộng 2
                            if((socketSetXanh1.size == 0 && socketSetXanh2.size == 2 && socketSetXanh3.size == 1) 
                                || (socketSetXanh1.size == 1 && socketSetXanh2.size == 2 && socketSetXanh3.size == 0) 
                                || (socketSetXanh1.size == 1 && socketSetXanh2.size == 1 && socketSetXanh3.size == 2) 
                            ){
                                config.vdv_xanh.diem_cong += 2;
                                console.log(` Xanh được +2 điểm! Tổng điểm: ${config.vdv_xanh.diem_cong}`);
                            }

                            // Đỏ cộng 1
                            if((socketSetDo1.size == 2 && socketSetDo2.size == 1 && socketSetDo3.size == 0) 
                                || (socketSetDo1.size == 1 && socketSetDo2.size == 1 && socketSetDo3.size == 1)
                                ){
                                config.vdv_do.diem_cong += 1;
                                console.log(` Đỏ được +1 điểm! Tổng điểm: ${config.vdv_do.diem_cong}`);
                            }

                            // Đỏ cộng 2
                            if((socketSetDo1.size == 0 && socketSetDo2.size == 2 && socketSetDo3.size == 1) 
                                || (socketSetDo1.size == 1 && socketSetDo2.size == 2 && socketSetDo3.size == 0) 
                                || (socketSetDo1.size == 1 && socketSetDo2.size == 1 && socketSetDo3.size == 2) 
                            ){
                                config.vdv_do.diem_cong += 2;
                                console.log(` Đỏ được +2 điểm! Tổng điểm: ${config.vdv_do.diem_cong}`);
                            }
                        }
                    }
                    
                    // Reset lại vòng đếm mới
                    socketSetXanh1.clear();
                    socketSetXanh2.clear();
                    socketSetXanh3.clear();
                    socketSetDo1.clear();
                    socketSetDo2.clear();
                    socketSetDo3.clear();
                    isCounting = false;
                }, config.thoi_gian_tinh_diem);
            }else{
                // Nếu đang đếm thì chỉ thêm socket.id
                if(blue == 1){
                    socketSetXanh1.add(socket.id);

                }else if(blue == 2){
                    socketSetXanh2.add(socket.id);

                }else if(blue == 3){
                    socketSetXanh3.add(socket.id);
                }

                if(red == 1){
                    socketSetDo1.add(socket.id);

                }else if(red == 2){
                    socketSetDo2.add(socket.id);

                }else if(red == 3){
                    socketSetDo3.add(socket.id);
                }
            }
        }));

        // 8. Nhận tin nhắn từ admin
        socket.on(CONSTANT.REQ_MSG_ADMIN, safeSocketHandler('REQ_MSG_ADMIN', (input) => {
            if (!requireAdmin(CONSTANT.REQ_MSG_ADMIN)) return;
            // cập nhật thông tin | vị trí giám định
            const {referrer, socket_id, room_id } = input;
            const rc_socket = MapConn[`${socket_id}`];
            if(rc_socket){
                console.log('Cập nhật thông tin giám định');
                const token = crypto.randomBytes(32).toString('hex');
                MapConn[`${socket_id}`] = {
                    ...MapConn[`${socket_id}`],
                    referrer: referrer,
                    device_name: input.device_name ?? rc_socket.device_name,
                    register_status_code: getRegisterStatusCode(input.accepted) ?? rc_socket.register_status_code,
                    register_status_name: getRegisterStatusName(input.accepted) ?? rc_socket.register_status_name,
                    connect_status_code: getConnectStatusCode(input.status) ?? rc_socket.connect_status_code,
                    connect_status_name: getConnectStatusName(input.status) ?? rc_socket.connect_status_name,
                    token: input.accepted == 'approved' ? token : null,
                    room_id: room_id
                  }
                
                // gửi Admin
                io.to(room_id).emit('RES_ROOM_ADMIN', {
                    status: 200,
                    message: 'Thực hiện thành công',
                    data: {
                        room_id: room_id,
                        ls_conn: publicConn()
                    }
                });
                // gửi Mobile
                let sendTp = null;
                if(input.accepted == 'approved'){
                    sendTp = RES_TYPE.APPROVE_CONNECT;
                }else if(input.accepted == 'rejected'){
                    sendTp = RES_TYPE.REJECT_CONNECT;
                }else if(input.accepted == 'pending'){
                    sendTp = RES_TYPE.REJECT_CONNECT;
                }

                io.to(socket_id).emit('RES_MSG', {
                    status: 200,
                    message: 'Thực hiện thành công',
                    data: MapConn[`${socket_id}`],
                    type: sendTp
                });
            }
        }));

        // 9. Admin:  Lấy thông tin kết nối socket
        socket.on(CONSTANT.ADMIN_FETCH_CONN, safeSocketHandler('ADMIN_FETCH_CONN', () => {
            if (!requireAdmin(CONSTANT.ADMIN_FETCH_CONN)) return;
            socket.emit('RES_ROOM_ADMIN',{
                path: CONSTANT.ADMIN_FETCH_CONN,
                status: 200,
                message: 'Thực hiện thành công',
                data: {
                    ls_conn: publicConn()
                }
            })
        }))

        // Helper function: Tính điểm dựa trên Sets
        const calculateScore = (scoreSets, soGiamDinh, cauHinhLayDiemThap) => {
            let finalScore = 0;
            let finalRowIndex = -1; // -1 = không có điểm, 0 = vàng, 1 = xanh lá, 2 = đỏ

            const size1 = scoreSets[1].size; // điểm hệ 1
            const size2 = scoreSets[2].size; // điểm hệ 2
            const size3 = scoreSets[3].size; // điểm hệ 3
            // Đa số: 2/3 giám định hoặc 3/5 giám định
            const majority = soGiamDinh == 3 ? 2 : soGiamDinh == 5 ? 3 : null;

            console.log(` Tính điểm: size1=${size1}, size2=${size2}, size3=${size3}, soGiamDinh=${soGiamDinh}`);
            if (!majority) {
                console.log(` Số giám định ${soGiamDinh} không hỗ trợ tính điểm Đối kháng (chỉ 3 hoặc 5)`);
                return { point: 0, rowIndex: -1 };
            }

            // 1. Đa số cùng một mức điểm
            for (const level of [1, 2, 3]) {
                if (scoreSets[level].size >= majority) {
                    finalScore = level;
                    finalRowIndex = level - 1;
                    console.log(` Đạt đa số: +${level} điểm`);
                    break;
                }
            }

            // 2. Lấy điểm thấp: giám định chấm mức cao được coi là đồng ý cả các mức thấp hơn.
            //    Lấy mức cao nhất mà số giám định (khác nhau) chấm từ mức đó trở lên đạt đa số.
            //    3 GĐ: (1,2)→1, (2,3)→2, (1,3)→1 · 5 GĐ: (1,2,3)→1, (1,1,2)→1, (2,2,3)→2
            //    Mỗi giám định chỉ đếm 1 lần (1 GĐ bấm 1 rồi 2 không thành 2 giám định).
            if (cauHinhLayDiemThap && finalScore === 0) {
                for (const level of [3, 2, 1]) {
                    const judges = new Set();
                    for (let lv = level; lv <= 3; lv++) scoreSets[lv].forEach((id) => judges.add(id));
                    if (judges.size >= majority) {
                        finalScore = level;
                        finalRowIndex = level - 1;
                        console.log(` Điểm thấp: +${level} điểm (${judges.size} GĐ chấm từ mức ${level} trở lên)`);
                        break;
                    }
                }
            }
            return { point: finalScore, rowIndex: finalRowIndex };
        };

        // 10. RED: lắng nghe điểm đỏ
        socket.on(CONSTANT.SCORE_RED, safeSocketHandler('SCORE_RED', (input) => {
            console.log('🔴 Điểm đỏ nhận được: ', input);
            const client = MapConn[`${socket.id}`];
            if (!client || !client.token) {
                console.log(' Client chưa được xác thực');
                return;
            }
            const referrer = Number(client.referrer); // 1-5
            if (client.register_status_code === 'ADMIN' || !Number.isInteger(referrer) || referrer < 1) {
                console.log(` [SCORE_RED] ${socket.id} chưa được phân công vị trí giám định`);
                return;
            }
            const score = Number(input?.score); // score: 1, 2, hoặc 3
            if (![1, 2, 3].includes(score)) {
                console.log(` [SCORE_RED] Điểm không hợp lệ từ GĐ${referrer}:`, input?.score);
                return;
            }
            const room_id = client.room_id ?? connAdmin?.room_id;
            console.log(`📥 RF${referrer} cho ĐỎ ${score} điểm`);
            // Emit ngay để hiển thị hiệu ứng nháy
            io.to(room_id).emit(CONSTANT.SCORE_RED, {
                type: CONSTANT.SCORE_RED,
                status: 200,
                message: 'Nhận tín hiệu từ giám định',
                data: {
                    score: score,
                    referrer: referrer,
                    point: 0 // Chưa tính điểm, chỉ hiển thị nháy
                }
            });

            // Thêm vào Set tương ứng
            if (score >= 1 && score <= 3) {
                redScoreSets[score].add(socket.id);
            }

            // Nếu chưa đếm thì bắt đầu đếm
            if (!isCountingRed) {
                isCountingRed = true;
                console.log(`⏱️ Bắt đầu đếm ĐỎ trong ${config.thoi_gian_tinh_diem}ms`);

                setTimeout(() => {
                    console.log(`\n Kết thúc đếm ĐỎ:`);
                    console.log(`   - Điểm 1 (vàng): ${redScoreSets[1].size} GĐ`);
                    console.log(`   - Điểm 2 (xanh lá): ${redScoreSets[2].size} GĐ`);
                    console.log(`   - Điểm 3 (đỏ): ${redScoreSets[3].size} GĐ`);

                    // Tính điểm
                    const result = calculateScore(
                        redScoreSets,
                        config.so_giam_dinh,
                        config.cau_hinh_lay_diem_thap
                    );

                    console.log(`🎯 Kết quả: ${result.point} điểm (row ${result.rowIndex})`);

                    // Nếu có điểm thì emit kết quả
                    if (result.point > 0) {

                        // Emit SCORE_RESULT về tất cả client trong room
                        io.to(room_id).emit('SCORE_RESULT', {
                            type: 'SCORE_RESULT',
                            status: 200,
                            message: `ĐỎ được +${result.point} điểm`,
                            data: {
                                team: 'red',
                                point: result.point,
                                details: {
                                    size1: redScoreSets[1].size,
                                    size2: redScoreSets[2].size,
                                    size3: redScoreSets[3].size
                                }
                            }
                        });

                        console.log(` ĐỎ: +${result.point} điểm`);
                    } else {
                        console.log(` ĐỎ: Không đủ điều kiện cộng điểm`);
                    }

                    // Reset
                    redScoreSets[1].clear();
                    redScoreSets[2].clear();
                    redScoreSets[3].clear();
                    isCountingRed = false;
                    console.log(`🔄 Reset ĐỎ, sẵn sàng chu kỳ mới\n`);
                }, config.thoi_gian_tinh_diem);
            } else {
                console.log(`⏳ Đang đếm ĐỎ, thêm vào Set hiện tại`);
            }
        }))

        // 11. BLUE: lắng nghe điểm xanh
        socket.on(CONSTANT.SCORE_BLUE, safeSocketHandler('SCORE_BLUE', (input) => {
            console.log('🔵 Điểm xanh nhận được: ', input);

            const client = MapConn[`${socket.id}`];
            if (!client || !client.token) {
                console.log(' Client chưa được xác thực');
                return;
            }

            const referrer = Number(client.referrer); // 1-5
            if (client.register_status_code === 'ADMIN' || !Number.isInteger(referrer) || referrer < 1) {
                console.log(` [SCORE_BLUE] ${socket.id} chưa được phân công vị trí giám định`);
                return;
            }
            const score = Number(input?.score); // score: 1, 2, hoặc 3
            if (![1, 2, 3].includes(score)) {
                console.log(` [SCORE_BLUE] Điểm không hợp lệ từ GĐ${referrer}:`, input?.score);
                return;
            }
            const room_id = client.room_id ?? connAdmin?.room_id;

            console.log(`📥 RF${referrer} cho XANH ${score} điểm`);

            // Emit ngay để hiển thị hiệu ứng nháy
            io.to(room_id).emit(CONSTANT.SCORE_BLUE, {
                type: CONSTANT.SCORE_BLUE,
                status: 200,
                message: 'Nhận tín hiệu từ giám định',
                data: {
                    score: score,
                    referrer: referrer,
                    point: 0 // Chưa tính điểm, chỉ hiển thị nháy
                }
            });

            // Thêm vào Set tương ứng
            if (score >= 1 && score <= 3) {
                blueScoreSets[score].add(socket.id);
            }

            // Nếu chưa đếm thì bắt đầu đếm
            if (!isCountingBlue) {
                isCountingBlue = true;
                console.log(`⏱️ Bắt đầu đếm XANH trong ${config.thoi_gian_tinh_diem}ms`);

                setTimeout(() => {
                    console.log(`\n Kết thúc đếm XANH:`);
                    console.log(`   - Điểm 1 (vàng): ${blueScoreSets[1].size} GĐ`);
                    console.log(`   - Điểm 2 (xanh lá): ${blueScoreSets[2].size} GĐ`);
                    console.log(`   - Điểm 3 (đỏ): ${blueScoreSets[3].size} GĐ`);

                    // Tính điểm
                    const result = calculateScore(
                        blueScoreSets,
                        config.so_giam_dinh,
                        config.cau_hinh_lay_diem_thap
                    );

                    console.log(`🎯 Kết quả: ${result.point} điểm (row ${result.rowIndex})`);

                    // Nếu có điểm thì emit kết quả
                    if (result.point > 0) {
                        // Emit SCORE_RESULT về tất cả client trong room
                        io.to(room_id).emit('SCORE_RESULT', {
                            type: 'SCORE_RESULT',
                            status: 200,
                            message: `XANH được +${result.point} điểm`,
                            data: {
                                team: 'blue',
                                point: result.point,
                                details: {
                                    size1: blueScoreSets[1].size,
                                    size2: blueScoreSets[2].size,
                                    size3: blueScoreSets[3].size
                                }
                            }
                        });
                        console.log(` XANH: +${result.point} điểm.`);
                    } else {
                        console.log(` XANH: Không đủ điều kiện cộng điểm`);
                    }

                    // Reset
                    blueScoreSets[1].clear();
                    blueScoreSets[2].clear();
                    blueScoreSets[3].clear();
                    isCountingBlue = false;
                    console.log(`🔄 Reset XANH, sẵn sàng chu kỳ mới\n`);
                }, config.thoi_gian_tinh_diem);
            } else {
                console.log(`⏳ Đang đếm XANH, thêm vào Set hiện tại`);
            }
        }))

        // Gửi điểm của 1 giám định (Quyền / Võ nhạc) về phòng thi đấu.
        // Điểm luôn gắn với vị trí giám định (referrer) do admin phân công,
        // lấy từ MapConn phía server — không tin referrer do client tự gửi.
        const emitJudgeScore = (eventName, input) => {
            const client = MapConn[`${socket.id}`];
            if (!client || !client.token) {
                console.log(` [${eventName}] Client ${socket.id} chưa được xác thực`);
                return;
            }
            const referrer = Number(client.referrer);
            if (client.register_status_code === 'ADMIN' || !Number.isInteger(referrer) || referrer < 1) {
                console.log(` [${eventName}] ${socket.id} chưa được phân công vị trí giám định`);
                return;
            }
            const score = Number(input?.score);
            // Điểm Quyền/Võ nhạc: 0–100 (cùng giới hạn với form nhập điểm tay của bảng điểm)
            if (!Number.isFinite(score) || score < 0 || score > MAX_PERF_SCORE) {
                console.log(` [${eventName}] Điểm không hợp lệ từ GĐ${referrer}:`, input?.score);
                return;
            }
            const room_id = client.room_id ?? connAdmin?.room_id;
            console.log(`📥 [${eventName}] GĐ${referrer} chấm ${score} điểm`);
            io.to(room_id).emit(eventName, {
                type: eventName,
                status: 200,
                message: 'Thực hiện thành công',
                data: {
                    score: score,
                    referrer: referrer,
                }
            });
        };

        // 12. QUYEN: lắng nghe điểm quyền
        socket.on(CONSTANT.SCORE_QUYEN, safeSocketHandler('SCORE_QUYEN', (input) => {
            emitJudgeScore(CONSTANT.SCORE_QUYEN, input);
        }))

        // 12b. VONHAC: lắng nghe điểm võ nhạc (tách riêng với quyền để
        // bảng điểm Võ nhạc chỉ nhận điểm từ màn hình Võ nhạc của giám định)
        socket.on(CONSTANT.SCORE_VONHAC, safeSocketHandler('SCORE_VONHAC', (input) => {
            emitJudgeScore(CONSTANT.SCORE_VONHAC, input);
        }))

        // 13. DK_INFO: lắng nghe thông tin đk
        socket.on(CONSTANT.DK_INFO, safeSocketHandler('DK_INFO', (input) => {
            if (!requireAdmin(CONSTANT.DK_INFO)) return;
            console.log('DK_INFO: ', input);
            // io.to(client.room_id).emit(CONSTANT.DK_INFO, input);
            const client = MapConn[`${socket.id}`];
            // Tên sân của máy này (Cài đặt › Chuyển trận) cho điện thoại hiện "Sân A · Trận 12 · Hiệp 2"
            if (input && typeof input === 'object' && !input.location_name) {
                try { input = { ...input, location_name: require('../services/court').getLabel() }; } catch (e) { }
            }
            if (client?.room_id) lastMatchInfo[client.room_id] = { event: CONSTANT.DK_INFO, data: input };
            // gửi Admin
            io.to(client?.room_id).emit(CONSTANT.DK_INFO, {
                type: CONSTANT.DK_INFO,
                status: 200,
                message: 'Thực hiện thành công',
                data: input
            });

            // gửi cho từng client
            Object.values(MapConn).forEach((item) => {
                if(item.room_id == client.room_id){
                    io.to(item.socket_id).emit(CONSTANT.INFO_REF, {
                        type: CONSTANT.INFO_REF,
                        status: 200,
                        message: 'Thực hiện thành công',
                        data: {
                            referrer: item.referrer,
                        }
                    });
                }
            })
        }))

        // 14. QUYEN_INFO: lắng nghe thông tin quyền
        socket.on(CONSTANT.QUYEN_INFO, safeSocketHandler('QUYEN_INFO', (input) => {
            if (!requireAdmin(CONSTANT.QUYEN_INFO)) return;
            console.log('QUYEN_INFO: ', input);
            // io.to(client.room_id).emit(CONSTANT.QUYEN_INFO, input);
            const client = MapConn[`${socket.id}`];
            if (client?.room_id) lastMatchInfo[client.room_id] = { event: CONSTANT.QUYEN_INFO, data: input };
            // gửi Admin
            io.to(client?.room_id).emit(CONSTANT.QUYEN_INFO, {
                type: CONSTANT.QUYEN_INFO,
                status: 200,
                message: 'Thực hiện thành công',
                data: input
            });
            
            // gửi cho từng client
            Object.values(MapConn).forEach((item) => {
                if(item.room_id == client.room_id){
                    io.to(item.socket_id).emit(CONSTANT.INFO_REF, {
                        type: CONSTANT.INFO_REF,
                        status: 200,
                        message: 'Thực hiện thành công',
                        data: {
                            referrer: item.referrer,
                        }
                    });
                }
            })

        }))

        // 15. SET_PERMISSION_REF: cấp quyền chấm điểm, và phân luôn giám định
        socket.on(CONSTANT.SET_PERMISSION_REF, safeSocketHandler('SET_PERMISSION_REF', (input) => {
            if (!requireAdmin(CONSTANT.SET_PERMISSION_REF)) return;
            reloadConfig();
            console.log('SET_PERMISSION_REF: ', input);
            const {room_id, socket_id, referrer, accepted, status} = input;
            const client = MapConn[`${input.socket_id}`];
            const admin = MapConn[`${socket.id}`];
            const __room_id = room_id ?? admin.room_id ?? client.room_id;


            // // kiểm tra room_id trong socket 
            // const token = crypto.randomBytes(32).toString('hex');
            // const client = MapConn[`${input.socket_id}`]
            socket.join(__room_id);
            
            // kiểm tra admin có join room hay chưa
            if(admin.room_id != room_id){
                admin.room_id = room_id;
                admin.register_status_code = 'ADMIN';
                admin.register_status_name = 'ADMIN';
                admin.connect_status_code = 'CONNECTED';
                admin.connect_status_name = 'Đã kết nối';
                admin.referrer = 6;
                admin.permission = 9;
                admin.token = null;
                socket.join(room_id);
                socket.join(ADMIN_ROOM);
                MapConn[`${socket.id}`] = admin
                connAdmin = admin
                console.log(`[SET_PERMISSION_REF] - ADMIN ${socket.id} đã tham gia phòng ${room_id}`);
            }
            if(!client){
                io.to(__room_id).emit('RES_ROOM_ADMIN', {
                    status: 400,
                    message: 'Thực hiện lỗi',
                    data: {
                        room_id: __room_id,
                        ls_conn: publicConn()
                    }
                });
                return;
            }
            console.log('Cập nhật thông tin giám định');
            const token = crypto.randomBytes(32).toString('hex');
            const upt_client ={
                ...client,
                referrer: referrer,
                permission: 1,
                register_status_code: getRegisterStatusCode(accepted),
                register_status_name: getRegisterStatusName(accepted),
                connect_status_code: getConnectStatusCode(status), 
                connect_status_name: getConnectStatusName(status),
                token: token,
                room_id: __room_id
            }
            MapConn[`${socket_id}`] = upt_client

            // gửi admin
            io.to(__room_id).emit('RES_ROOM_ADMIN', {
                path: CONSTANT.ADMIN_FETCH_CONN,
                status: 200,
                message: 'Thực hiện thành công',
                data: {
                    room_id: __room_id,
                    ls_conn: publicConn()
                }
            });   

            // gửi client
            io.to(socket_id).emit('RES_MSG', {
                status: 200,
                message: 'Đã phê duyệt kết nối',
                type: RES_TYPE.APPROVE_CONNECT, 
                data: upt_client
            });

            // Điện thoại vừa được xếp ghế: gửi thông tin trận đang mở (kèm môn) để app tự mở đúng bảng chấm
            const lastInfo = lastMatchInfo[__room_id];
            if (accepted === 'approved' && lastInfo) {
                io.to(socket_id).emit(lastInfo.event, {
                    type: lastInfo.event,
                    status: 200,
                    message: 'Thực hiện thành công',
                    data: lastInfo.data
                });
            }
        }));

        // 16. lấy thông tin cấu hình: gửi all client
        socket.on(CONSTANT.GET_CONFIG, safeSocketHandler('GET_CONFIG', (input) => {
            reloadConfig();
            const cfgRoom = connAdmin?.room_id;
            if (cfgRoom) socket.join(cfgRoom);
            (cfgRoom ? io.to(cfgRoom) : socket).emit(CONSTANT.GET_CONFIG, {
                type: CONSTANT.GET_CONFIG,
                status: 200,
                message: 'Thực hiện thành công',
                data: {
                    he_diem: Number(config.he_diem),
                    room_id: cfgRoom ?? null,
                    thoi_gian_tinh_diem: Number(config.thoi_gian_tinh_diem),
                    cau_hinh_hinh_thuc_quyen: Number(config.cau_hinh_hinh_thuc_quyen),
                    cau_hinh_hinh_thuc_doikhang: Number(config.cau_hinh_hinh_thuc_doikhang),
                    ten_giai_dau: config.ten_giai_dau,
                    mo_ta_giai_dau: config.mo_ta_giai_dau,
                }
            });
        }))

        // ==================== DATA SYNC EVENTS ====================

        // 17. SYNC_REQUEST - Yêu cầu đồng bộ dữ liệu
        socket.on('SYNC_REQUEST', safeSocketHandler('SYNC_REQUEST', (input) => {
            console.log('|------ SYNC_REQUEST:', input);
            const { room_id, source_device, tables, metadata, target_socket_id } = input;

            // Broadcast đến máy đích trong room
            if (target_socket_id) {
                io.to(target_socket_id).emit('SYNC_OFFER', {
                    status: 200,
                    message: 'Có yêu cầu đồng bộ dữ liệu',
                    data: {
                        source_socket_id: socket.id,
                        source_device,
                        tables,
                        metadata
                    }
                });
            } else {
                // Broadcast đến tất cả admin trong room (trừ người gửi)
                socket.to(room_id).emit('SYNC_OFFER', {
                    status: 200,
                    message: 'Có yêu cầu đồng bộ dữ liệu',
                    data: {
                        source_socket_id: socket.id,
                        source_device,
                        tables,
                        metadata
                    }
                });
            }
        }));

        // 18. SYNC_ACCEPT - Chấp nhận đồng bộ
        socket.on('SYNC_ACCEPT', safeSocketHandler('SYNC_ACCEPT', (input) => {
            console.log('|------ SYNC_ACCEPT:', input);
            const { source_socket_id, target_device } = input;

            // Thông báo cho máy nguồn rằng đã được chấp nhận
            io.to(source_socket_id).emit('SYNC_READY', {
                status: 200,
                message: 'Máy đích đã chấp nhận đồng bộ',
                data: {
                    target_socket_id: socket.id,
                    target_device
                }
            });
        }));

        // 19. SYNC_REJECT - Từ chối đồng bộ
        socket.on('SYNC_REJECT', safeSocketHandler('SYNC_REJECT', (input) => {
            console.log('|------ SYNC_REJECT:', input);
            const { source_socket_id, target_device, reason } = input;

            // Thông báo cho máy nguồn rằng bị từ chối
            io.to(source_socket_id).emit('SYNC_REJECTED', {
                status: 400,
                message: 'Máy đích đã từ chối đồng bộ',
                data: {
                    target_device,
                    reason: reason || 'Người dùng từ chối'
                }
            });
        }));

        // 20. SYNC_DATA - Gửi dữ liệu (chunks)
        socket.on('SYNC_DATA', safeSocketHandler('SYNC_DATA', (input) => {
            console.log('|------ SYNC_DATA:', {
                table: input.table,
                chunk: `${input.chunk_index + 1}/${input.total_chunks}`,
                records: input.data?.length || 0
            });
            const { target_socket_id, table, chunk_index, total_chunks, data } = input;

            // Forward dữ liệu đến máy đích
            io.to(target_socket_id).emit('SYNC_DATA', {
                status: 200,
                message: 'Nhận dữ liệu đồng bộ',
                data: {
                    table,
                    chunk_index,
                    total_chunks,
                    data
                }
            });
        }));

        // 21. SYNC_PROGRESS - Cập nhật tiến trình
        socket.on('SYNC_PROGRESS', safeSocketHandler('SYNC_PROGRESS', (input) => {
            const { target_socket_id, table, progress, imported_records } = input;

            // Gửi progress về máy nguồn
            io.to(target_socket_id).emit('SYNC_PROGRESS', {
                status: 200,
                data: {
                    table,
                    progress,
                    imported_records
                }
            });
        }));

        // 22. SYNC_COMPLETE - Hoàn thành đồng bộ
        socket.on('SYNC_COMPLETE', safeSocketHandler('SYNC_COMPLETE', (input) => {
            console.log('|------ SYNC_COMPLETE:', input);
            const { target_socket_id, source_socket_id, success, imported_records, errors } = input;

            // Thông báo cho cả 2 máy
            if (target_socket_id) {
                io.to(target_socket_id).emit('SYNC_COMPLETE', {
                    status: success ? 200 : 400,
                    message: success ? 'Đồng bộ dữ liệu thành công' : 'Đồng bộ dữ liệu thất bại',
                    data: {
                        success,
                        imported_records,
                        errors
                    }
                });
            }

            if (source_socket_id) {
                io.to(source_socket_id).emit('SYNC_COMPLETE', {
                    status: success ? 200 : 400,
                    message: success ? 'Đồng bộ dữ liệu thành công' : 'Đồng bộ dữ liệu thất bại',
                    data: {
                        success,
                        imported_records,
                        errors
                    }
                });
            }
        }));

        // 23. SYNC_ERROR - Lỗi trong quá trình đồng bộ
        socket.on('SYNC_ERROR', safeSocketHandler('SYNC_ERROR', (input) => {
            console.error('|------ SYNC_ERROR:', input);
            const { target_socket_id, source_socket_id, error, table } = input;

            // Thông báo lỗi cho cả 2 máy
            const errorData = {
                status: 500,
                message: 'Lỗi trong quá trình đồng bộ',
                data: {
                    error,
                    table
                }
            };

            if (target_socket_id) {
                io.to(target_socket_id).emit('SYNC_ERROR', errorData);
            }

            if (source_socket_id) {
                io.to(source_socket_id).emit('SYNC_ERROR', errorData);
            }
        }));


        // 6. Khi client ngắt kết nối
        socket.on('disconnect', safeSocketHandler('disconnect', () => {
            const client = MapConn[`${socket.id}`];
            if(!client){
                disconnectBySocketId(socket.id);
                return
            }
            if(client.register_status_code == 'ADMIN'){
                console.log('Chủ host ngắt kết nối: ', socket.id);
                disconnectRoom(client.room_id);
                MapConn = {}
                LostSeats = {}
            }else{
                disconnectBySocketId(socket.id)
                console.log('Mobile ngắt kết nối: ', socket.id);
                // Đang giữ ghế và được duyệt mà rớt (không phải bị Ngắt) → nhớ ghế để trả lại khi nối lại
                if (client.device_id && client.token && Number(client.referrer) > 0 &&
                    client.register_status_code === STATE_REG_CONN.CONNECTED.CODE) {
                    LostSeats[client.device_id] = { referrer: client.referrer, room_id: client.room_id, at: Date.now() };
                }
                delete  MapConn[`${socket.id}`];
                // Báo ngay cho bảng điểm/màn Kết nối: giám định này đã mất kết nối
                // (trước đây bảng điểm chỉ biết khi tự làm mới danh sách)
                if (client.device_id || client.register_status_code !== STATE_SOCKET.DISCONNECT.CODE) {
                    io.to(ADMIN_ROOM).emit('RES_ROOM_ADMIN', {
                        status: 200,
                        message: 'Giám định mất kết nối',
                        path: CONSTANT.ADMIN_FETCH_CONN,
                        data: {
                            ls_conn: publicConn(),
                            lost: { socket_id: socket.id, device_id: client.device_id ?? null, referrer: client.referrer ?? 0 },
                        }
                    });
                }
            }
            console.log('MapConn: ', MapConn);
        }));

    });
    // hàm common register_status_code
    const getRegisterStatusCode = (code) => {
        switch (code) {
            case 'approved':
                return STATE_REG_CONN.CONNECTED.CODE;
            case 'pending':
                return STATE_REG_CONN.PROCESSING.CODE;
            case 'rejected':
                return STATE_REG_CONN.DISCONNECT.CODE;
            default:
                return STATE_REG_CONN.PAUSED.CODE;
        }
    }

    const getRegisterStatusName = (code) => {
        switch (code) { 
            case 'approved':
                return STATE_REG_CONN.CONNECTED.NAME;
            case 'pending':
                return STATE_REG_CONN.PROCESSING.NAME;
            case 'rejected':
                return STATE_REG_CONN.DISCONNECT.NAME;
            default:
                return STATE_REG_CONN.PAUSED.NAME;
        }
    }

    // hàm common connect_status_code
    const getConnectStatusCode = (code) => {
        switch (code) {
            case 'active':
                return STATE_SOCKET.CONNECTED.CODE;
            case 'inactive':
                return STATE_SOCKET.DISCONNECT.CODE;
            default:
                return STATE_SOCKET.DISCONNECT.CODE;
        }
    }

    const getConnectStatusName = (code) => {
        switch (code) { 
            case 'active':
                return STATE_SOCKET.CONNECTED.NAME;
            case 'inactive':
                return STATE_SOCKET.DISCONNECT.NAME;
            default:
                return STATE_SOCKET.DISCONNECT.NAME;
        }
    }

    // Ngắt kết nối một socket theo socketId
    const disconnectBySocketId = (socketId) => {
        const socket = io.sockets.sockets.get(socketId);
        if (socket) {
        socket.disconnect(true); // true = ngắt hoàn toàn
        console.log(`Đã ngắt kết nối socket: ${socketId}`);
        } else {
        console.log(`Không tìm thấy socketId: ${socketId}`);
        }
    };

    // Ngắt kết nối tất cả socket trong một phòng
    const disconnectRoom = async (room_id) => {
        const sockets = await io.in(room_id).fetchSockets();
        for (const socket of sockets) {
            console.log(`Ngắt kết nối socket ${socket.id} trong phòng ${room_id}`);
            socket.disconnect(true); // hoặc socket.leave(roomName) nếu chỉ muốn rời phòng
        }
        console.log(`Đã ngắt kết nối tất cả socket trong phòng: ${room_id}`);
    };
}

module.exports = {
    getConnectedPhones,
    reloadScoringConfig,
    InitSocket
};