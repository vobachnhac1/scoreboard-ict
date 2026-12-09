// Chấm điểm qua socket: giả lập N điện thoại giám định (giao thức scoreboard-mobile) + bảng điểm (renderer)
// trên server desktop độc lập. Areas: 30-connect, 40-dk, 41-quyen, 42-vonhac, 50-after.
// Quy tắc nghiệp vụ suy ra từ server/config/socket.js, app/views/BangDiem*/ và app/views/Management/Connect.
import http from 'node:http';
import { defineSuite } from '../lib/harness.mjs';
import { startDesktop } from '../lib/desktop.mjs';
import { createAdminWithPool, createKey, runTag } from '../lib/be.mjs';
import { sleep } from '../lib/http.mjs';
import { JudgeSim, ScoreboardSim } from '../lib/judge-sim.mjs';
import { SAMPLE_CONFIG, SAMPLE_SHEETS, importSheet } from '../lib/tournament.mjs';

const WINDOW = 1000; // thoi_gian_tinh_diem (ms) dùng trong suite
const ok = (r) => r.status >= 200 && r.status < 300 && r.body?.success !== false;

// Quy tắc tổng điểm Quyền của bảng điểm (BangDiemQuyen.jsx handleCaculator)
function quyenTotal(scores, soGiamDinh) {
  const vals = Array.from({ length: soGiamDinh }, (_, i) => Number(scores['judge' + (i + 1)] || 0));
  if (soGiamDinh === 3) return vals.reduce((a, b) => a + b, 0);
  const nz = vals.filter((v) => v !== 0).sort((a, b) => a - b);
  return nz.length >= 3 ? nz.slice(1, -1).reduce((a, b) => a + b, 0) : 0;
}
// Võ nhạc (shared/PerformanceBoard.jsx computeVoNhac): 0.3·tb(GĐ1,2)+0.3·tb(GĐ3,4)+0.3·tb(GĐ5,6)+0.1·GĐ7
function voNhacTotal(s) {
  const g = (i) => Number(s['judge' + i] || 0);
  return 0.3 * ((g(1) + g(2)) / 2) + 0.3 * ((g(3) + g(4)) / 2) + 0.3 * ((g(5) + g(6)) / 2) + 0.1 * g(7);
}

/** Máy chủ bản quyền giả: activate trả license đã hết hạn (để kiểm tra check-active EXP) */
function startMockLicenseServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        if (req.method === 'POST' && req.url.endsWith('/device-activations/activate')) {
          const yesterday = new Date(Date.now() - 2 * 86400000).toISOString();
          res.writeHead(201, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ isActive: true, activatedAt: new Date(Date.now() - 40 * 86400000).toISOString(), expiredDate: yesterday, licenseKeyId: 'MOCK-EXP', packageName: 'BASIC', maxDevices: 1, maxPhones: 5, features: {} }));
        } else { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end('{"message":"not found"}'); }
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, base: `http://127.0.0.1:${srv.address().port}/api/v1` }));
  });
}

export default defineSuite({ id: 'judging', area: '30-connect', title: 'Kết nối giám định & chấm điểm (Đối kháng/Quyền/Võ nhạc)' }, async (t) => {
  const S = t.state;
  const tag = runTag();
  S.A = await createAdminWithPool('jd' + tag, { computers: 10, phones: 60 });
  S.keyMain = await createKey(S.A.admin, { maxComputers: 1, maxPhones: 20 });
  S.keyLimit = await createKey(S.A.admin, { maxComputers: 1, maxPhones: 2 });

  const d = await startDesktop({ name: 'judging', port: 6811 });
  S.d = d;
  const act = await d.api.post('/license/activate', { license_key: S.keyMain.licenseKey });
  if (!act.body?.success) throw new Error('Kích hoạt desktop lỗi: ' + JSON.stringify(act.body).slice(0, 200));
  const cfg = await d.api.post('/config/update-config-system', { ...SAMPLE_CONFIG, so_giam_dinh: '3', thoi_gian_tinh_diem: String(WINDOW), cau_hinh_doi_khang_diem_thap: 1 });
  if (!cfg.body?.data) throw new Error('Cập nhật cấu hình lỗi');
  S.dk = await importSheet(d.api, 'DK-Chấm điểm E2E', SAMPLE_SHEETS['DK-Nhóm E2E']);
  S.dol = await importSheet(d.api, 'DOL-Chấm điểm E2E', SAMPLE_SHEETS['DOL-Thập tự quyền E2E']);
  S.von = await importSheet(d.api, 'VON-Chấm điểm E2E', SAMPLE_SHEETS['VON-Võ nhạc E2E']);

  const board = new ScoreboardSim(d.base);
  await board.connect();
  S.board = board;
  const J = []; // J[1..7] giám định chính, ngồi ghế 1..7
  const extras = [];
  const newJudge = async (name, opts = {}) => {
    const j = new JudgeSim(d.base, { deviceId: `e2e-${tag}-${name}`, deviceName: `GĐ ${name}` });
    await j.connect(opts);
    extras.push(j);
    return j;
  };
  for (let i = 1; i <= 7; i++) {
    J[i] = new JudgeSim(d.base, { deviceId: `e2e-${tag}-gd${i}`, deviceName: `GĐ ${i}` });
    await J[i].connect({ checkActive: true });
    await J[i].register(board.roomId);
    await board.approve(J[i], i);
  }
  // Mobile gửi GET_CONFIG sau khi được duyệt → server nạp lại cấu hình (so_giam_dinh, thoi_gian_tinh_diem…)
  const refreshConfig = async () => { J[1].getConfig(); await sleep(400); };
  const setConfig = async (patch, { refresh = true } = {}) => {
    const r = await d.api.post('/config/update-config-system', patch);
    if (!r.body?.data) throw new Error('Cập nhật cấu hình lỗi');
    if (refresh) await refreshConfig();
  };
  await refreshConfig();

  // ---- helpers chấm Đối kháng ----
  const press = async (list, gap = 40) => {
    for (const [j, ev, score] of list) { j.score(ev, score); if (gap) await sleep(gap); }
  };
  /** Thực hiện fn, chờ hết cửa sổ tính điểm, trả các SCORE_RESULT nhận được */
  const results = async (fn, extraWait = 700) => {
    if (!board.socket.connected) throw new Error('Bảng điểm giả lập đã mất kết nối socket (máy ngủ/treo tiến trình?) – kết quả không tin cậy, chạy lại suite');
    const m = board.rec.mark();
    await fn();
    await sleep(WINDOW + extraWait);
    return board.rec.since(m, 'SCORE_RESULT').map((e) => e.payload?.data);
  };
  const fmt = (rs) => JSON.stringify(rs.map((r) => ({ team: r.team, point: r.point })));
  S.redTotal = 0; S.blueTotal = 0;

  // ======================== 30-connect ========================
  t.test({
    id: 'CON-01', area: '30-connect', title: 'Điện thoại kết nối socket, gửi thông tin thiết bị, check-active và hiện trong danh sách bảng điểm', kind: 'happy', priority: 'P0',
    steps: ['Điện thoại kết nối socket server desktop', 'Gửi GET_INFO_DEVICE {device_id, device_name}', 'POST /api/config/client/check-active', 'Bảng điểm gửi ADMIN_FETCH_CONN'],
    expected: 'Điện thoại nhận RES_MSG INIT 200; check-active active=true, seat_granted=true; danh sách kết nối có device_id/tên điện thoại',
  }, async (c) => {
    const j = await newJudge('con01');
    const init = await j.rec.wait('RES_MSG', { pred: (p) => p?.type === 'INIT' });
    c.eq(init.payload.status, 200, 'INIT status');
    const ca = await j.checkActive();
    c.check(ca.body?.data?.active === true && ca.body?.data?.seat_granted === true, 'check-active: ' + JSON.stringify(ca.body?.data));
    await sleep(150);
    const conn = await board.fetchConn();
    const row = conn[j.id];
    c.check(row, 'Không thấy điện thoại trong danh sách kết nối');
    c.eq(row.device_id, j.deviceId, 'device_id');
    c.eq(row.device_name, j.deviceName, 'device_name');
    S.j01 = j;
  });

  t.test({
    id: 'CON-02', area: '30-connect', title: 'Đăng ký giám định vào phòng không tồn tại (QR cũ/sai phòng) bị từ chối', kind: 'error', priority: 'P1',
    steps: ['Điện thoại gửi REGISTER với room_id không tồn tại'],
    expected: 'RES_MSG REGISTER status 400 "Đăng ký không thành công. Vui lòng scanQR…"; không vào danh sách chờ duyệt',
  }, async (c) => {
    const j = S.j01;
    const r = await j.register('PHONG-KHONG-CO');
    c.eq(r?.status, 400, 'REGISTER status');
    const conn = await board.fetchConn();
    c.check(conn[j.id]?.register_status_code !== 'PROCESSING', 'Điện thoại vẫn vào trạng thái chờ duyệt');
  });

  t.test({
    id: 'CON-03', area: '30-connect', title: 'Đăng ký đúng phòng → chờ duyệt, bảng điểm thấy thiết bị (giữ tên thiết bị)', kind: 'happy', priority: 'P0',
    steps: ['Điện thoại (đã gửi GET_INFO_DEVICE) gửi REGISTER {referrer:0, device_id, room_id, ip} như app mobile (không kèm device_name)', 'Bảng điểm lấy danh sách kết nối'],
    expected: 'RES_MSG REGISTER 200 "chờ phê duyệt"; danh sách: PROCESSING, đúng device_id, vẫn hiển thị tên thiết bị',
  }, async (c) => {
    const j = S.j01;
    const r = await j.register(board.roomId);
    c.eq(r?.status, 200, 'REGISTER status');
    const row = (await board.fetchConn())[j.id];
    c.eq(row?.register_status_code, 'PROCESSING', 'Trạng thái đăng ký');
    c.eq(row?.device_id, j.deviceId, 'device_id');
    c.eq(row?.device_name, j.deviceName, 'Tên thiết bị bị mất sau REGISTER (server/config/socket.js:258 ghi đè device_name bằng input.device_name – app mobile không gửi trường này)');
  });

  t.test({
    id: 'CON-04', area: '30-connect', title: 'Bảng điểm duyệt và gán vị trí giám định', kind: 'happy', priority: 'P0',
    steps: ['Màn Kết nối: APPROVED {socket_id, room_id} rồi REQ_MSG_ADMIN {referrer:5, accepted:"approved", status:"active"}'],
    expected: 'Điện thoại nhận RES_MSG APPROVE_CONNECT có token và referrer=5; danh sách: CONNECTED, referrer 5',
  }, async (c) => {
    const j = S.j01;
    await board.approve(j, 5);
    c.check(j.token && j.referrer === 5, `token=${!!j.token} referrer=${j.referrer}`);
    const row = (await board.fetchConn())[j.id];
    c.eq(row?.register_status_code, 'CONNECTED', 'Trạng thái');
    c.eq(Number(row?.referrer), 5, 'Vị trí');
  });

  t.test({
    id: 'CON-05', area: '30-connect', title: 'Giám định vừa được duyệt nhận cấu hình giải (GET_CONFIG)', kind: 'happy', priority: 'P1',
    steps: ['Có thêm 1 điện thoại khác kết nối sau bảng điểm (bình thường khi nhiều giám định)', 'Điện thoại đã duyệt gửi GET_CONFIG {} (như app mobile sau APPROVE_CONNECT)'],
    expected: 'Điện thoại nhận sự kiện GET_CONFIG có ten_giai_dau, thoi_gian_tinh_diem, room_id của phòng',
  }, async (c) => {
    const j = S.j01;
    const m = j.rec.mark();
    j.getConfig();
    let e = null;
    try { e = await j.rec.wait('GET_CONFIG', { mark: m, timeout: 2500 }); } catch {}
    c.check(e, 'Điện thoại không nhận GET_CONFIG: server gửi vào phòng của connAdmin – biến này bị ghi đè bởi MỌI kết nối mới (server/config/socket.js:148, 1156-1157) nên trỏ sai phòng');
    c.eq(e.payload?.data?.ten_giai_dau, SAMPLE_CONFIG.ten_giai_dau, 'Tên giải');
    c.eq(e.payload?.data?.room_id, board.roomId, 'room_id trong GET_CONFIG sai – server gửi theo connAdmin bị ghi đè bởi mọi kết nối mới (server/config/socket.js:148, 1156-1163); app mobile dispatch(setActiveScreenAll(resp.data)) nên room_id của điện thoại bị thay bằng giá trị này');
  });

  t.test({
    id: 'CON-06', area: '30-connect', title: 'Từ chối giám định: mất quyền chấm, duyệt lại thì chấm được', kind: 'happy', priority: 'P0',
    steps: ['Bảng điểm REQ_MSG_ADMIN accepted="rejected"', 'Giám định bị từ chối gửi SCORE_QUYEN 9', 'Duyệt lại ghế 5, gửi SCORE_QUYEN 8.5'],
    expected: 'Điện thoại nhận REJECT_CONNECT (token=null); điểm khi bị từ chối không tới bảng điểm; sau khi duyệt lại điểm 8.5 tới với referrer 5',
  }, async (c) => {
    const j = S.j01;
    await board.reject(j);
    c.check(!j.token, 'Vẫn còn token sau khi bị từ chối');
    let m = board.rec.mark();
    j.score('SCORE_QUYEN', 9);
    await sleep(400);
    c.eq(board.rec.since(m, 'SCORE_QUYEN').length, 0, 'Điểm từ giám định bị từ chối vẫn tới bảng điểm');
    await board.approve(j, 5);
    m = board.rec.mark();
    j.score('SCORE_QUYEN', 8.5);
    const e = await board.rec.wait('SCORE_QUYEN', { mark: m, timeout: 2000 });
    c.eq(e.payload.data.referrer, 5, 'referrer');
    c.eq(e.payload.data.score, 8.5, 'score');
  });

  t.test({
    id: 'CON-07', area: '30-connect', title: 'Bảng điểm ngắt kết nối 1 giám định', kind: 'happy', priority: 'P1',
    steps: ['Bảng điểm DISCONNECT_CLIENT {socket_id, room_id}', 'Chờ 2 giây', 'Lấy danh sách kết nối'],
    expected: 'Điện thoại nhận RES_MSG DISCONNECT_CLIENT và bị ngắt socket; không còn trong danh sách',
  }, async (c) => {
    const j = S.j01;
    const id = j.id;
    board.disconnectJudge(j);
    const msg = await j.rec.wait('RES_MSG', { pred: (p) => /ngắt kết nối/i.test(p?.message || ''), timeout: 2000 });
    if (!msg.payload.type) c.note('RES_MSG báo ngắt kết nối không có type (RES_TYPE.DISCONNECT_CLIENT không được định nghĩa trong server/constants.js) – app mobile không nhận diện được');
    await sleep(1800);
    c.check(!j.connected, 'Socket điện thoại chưa bị ngắt');
    c.check(!(await board.fetchConn())[id], 'Điện thoại vẫn còn trong danh sách');
  });

  t.test({
    id: 'CON-08', area: '30-connect', title: 'Mất mạng giữa chừng rồi kết nối lại: đăng ký lại, được duyệt lại thì chấm tiếp', kind: 'happy', priority: 'P0',
    steps: ['Giám định ghế 6 mất kết nối đột ngột', 'Kiểm tra danh sách', 'Điện thoại kết nối lại + REGISTER', 'Bảng điểm duyệt lại ghế 6', 'Gửi SCORE_QUYEN 7'],
    expected: 'Kết nối cũ biến khỏi danh sách (không có "bóng ma"); sau kết nối lại ở trạng thái chờ duyệt; duyệt lại → điểm 7 tới bảng với referrer 6',
  }, async (c) => {
    const j = J[6];
    const oldId = j.id;
    j.drop();
    await sleep(1500);
    const conn = await board.fetchConn();
    c.check(!conn[oldId], 'Kết nối cũ còn trong danh sách');
    await j.reconnect(board.roomId);
    c.eq((await board.fetchConn())[j.id]?.register_status_code, 'PROCESSING', 'Trạng thái sau kết nối lại');
    await board.approve(j, 6);
    const m = board.rec.mark();
    j.score('SCORE_QUYEN', 7);
    const e = await board.rec.wait('SCORE_QUYEN', { mark: m, timeout: 2000 });
    c.eq(e.payload.data.referrer, 6, 'referrer');
  });

  t.test({
    id: 'CON-09', area: '30-connect', title: 'Duyệt/ngắt một kết nối không tồn tại báo lỗi cho bảng điểm', kind: 'error', priority: 'P2',
    steps: ['Bảng điểm gửi APPROVED với socket_id không tồn tại', 'Gửi DISCONNECT_CLIENT với socket_id không tồn tại'],
    expected: 'Bảng điểm nhận RES_ROOM_ADMIN status 400; server không lỗi',
  }, async (c) => {
    let m = board.rec.mark();
    board.socket.emit('APPROVED', { socket_id: 'khong-ton-tai', room_id: board.roomId });
    await board.rec.wait('RES_ROOM_ADMIN', { mark: m, pred: (p) => p?.status === 400, timeout: 2000 });
    m = board.rec.mark();
    board.socket.emit('DISCONNECT_CLIENT', { socket_id: 'khong-ton-tai', room_id: board.roomId });
    await board.rec.wait('RES_ROOM_ADMIN', { mark: m, pred: (p) => p?.status === 400, timeout: 2000 });
    c.check(Object.keys(await board.fetchConn()).length > 0, 'Server không phản hồi danh sách');
  });

  t.test({
    id: 'CON-10', area: '30-connect', title: 'Điện thoại chưa được duyệt tự gửi lệnh duyệt (REQ_MSG_ADMIN/APPROVED) cho chính nó bị từ chối', kind: 'error', priority: 'P1',
    steps: ['Thiết bị lạ kết nối, REGISTER (chờ duyệt)', 'Thiết bị tự emit REQ_MSG_ADMIN {socket_id: chính nó, referrer:2, accepted:"approved"}', 'Gửi SCORE_QUYEN 10'],
    expected: 'Không nhận token, vẫn ở trạng thái chờ duyệt; điểm không tới bảng điểm (chỉ bảng điểm mới được duyệt)',
  }, async (c) => {
    const rogue = await newJudge('rogue');
    await rogue.register(board.roomId);
    rogue.socket.emit('REQ_MSG_ADMIN', { referrer: 2, socket_id: rogue.id, room_id: board.roomId, device_name: 'rogue', accepted: 'approved', status: 'active' });
    await sleep(400);
    const m = board.rec.mark();
    rogue.score('SCORE_QUYEN', 10);
    await sleep(400);
    const got = board.rec.since(m, 'SCORE_QUYEN');
    board.disconnectJudge(rogue);
    await sleep(300);
    c.check(!rogue.token && got.length === 0, `Thiết bị tự duyệt được: token=${!!rogue.token}, điểm tới bảng=${JSON.stringify(got.map((e) => e.payload.data))} – các sự kiện quản trị (REQ_MSG_ADMIN/APPROVED/DISCONNECT_CLIENT/SET_PERMISSION_REF) không kiểm tra người gửi là bảng điểm (server/config/socket.js:292, 651, 1073)`);
  });

  t.test({
    id: 'CON-11', area: '30-connect', title: 'Kết nối chưa xác thực không nhận được token/danh sách thiết bị của giám định khác', kind: 'error', priority: 'P2',
    steps: ['Một client bất kỳ kết nối socket (chưa đăng ký)', 'Xem gói RES_ROOM_ADMIN nhận được ngay khi kết nối'],
    expected: 'Không nhận danh sách kết nối kèm token của giám định đã duyệt (chỉ bảng điểm mới cần)',
  }, async (c) => {
    const spy = new JudgeSim(d.base, { deviceId: 'spy-' + tag });
    await spy.connect();
    await sleep(300);
    const leaked = spy.rec.since(0, 'RES_ROOM_ADMIN').flatMap((e) => Object.values(e.payload?.data?.ls_conn || {})).filter((x) => x?.token);
    spy.close();
    c.eq(leaked.length, 0, 'Số token giám định lộ cho client lạ (server/config/socket.js:150 io.emit RES_ROOM_ADMIN tới MỌI kết nối)');
  });

  t.test({
    id: 'CON-12', area: '30-connect', title: 'Điện thoại bản cũ chỉ kết nối socket (không check-active) vẫn được tính vào giới hạn maxPhones', kind: 'happy', priority: 'P1',
    steps: ['Desktop B kích hoạt key maxPhones=2', 'Bảng điểm tạo phòng; 2 điện thoại kết nối + REGISTER (không gọi check-active)', 'Điện thoại thứ 3 gọi check-active'],
    expected: 'Điện thoại thứ 3: active=true, seat_granted=false, phones_in_use=2, có thông báo đủ số điện thoại',
  }, async (c) => {
    const d2 = await startDesktop({ name: 'judging-limit', port: 6812 });
    const a = await d2.api.post('/license/activate', { license_key: S.keyLimit.licenseKey });
    c.check(a.body?.success, 'Kích hoạt desktop B lỗi');
    const b2 = await new ScoreboardSim(d2.base).connect();
    const phones = [];
    for (let i = 0; i < 2; i++) {
      const p = new JudgeSim(d2.base, { deviceId: `old-${tag}-${i}` });
      await p.connect();
      await p.register(b2.roomId);
      phones.push(p);
    }
    const third = new JudgeSim(d2.base, { deviceId: `new-${tag}-3` });
    await third.connect();
    const r = (await third.checkActive()).body?.data;
    [...phones, third].forEach((p) => p.close()); b2.close();
    await d2.stop();
    c.check(r?.active === true && r?.seat_granted === false && r?.phones_in_use === 2, 'check-active: ' + JSON.stringify(r));
    c.check(r?.message, 'Thiếu thông báo cho người dùng');
  });

  t.test({
    id: 'CON-13', area: '30-connect', title: 'License desktop đã hết hạn → điện thoại check-active nhận active=false (EXP)', kind: 'error', priority: 'P1',
    steps: ['Desktop C trỏ tới máy chủ bản quyền giả trả expiredDate là 2 ngày trước', 'POST /api/license/activate', 'Điện thoại POST /api/config/client/check-active'],
    expected: 'active=false, active_status_code=EXP, seat_granted=false (màn chấm điểm của điện thoại bị chặn)',
  }, async (c) => {
    const mock = await startMockLicenseServer();
    const d3 = await startDesktop({ name: 'judging-exp', port: 6813, licenseApiBase: mock.base });
    try {
      const a = await d3.api.post('/license/activate', { license_key: 'MOCK-EXP-KEY' });
      c.check(a.status === 200, 'Kích hoạt với máy chủ giả lỗi: ' + JSON.stringify(a.body).slice(0, 200));
      const p = new JudgeSim(d3.base, { deviceId: `exp-${tag}` });
      await p.connect();
      const r = (await p.checkActive()).body?.data;
      p.close();
      c.check(r?.active === false && r?.active_status_code === 'EXP' && r?.seat_granted === false, 'check-active: ' + JSON.stringify(r));
    } finally { await d3.stop(); mock.srv.close(); }
  });

  // ======================== 40-dk ========================
  const R = 'SCORE_RED', B = 'SCORE_BLUE';
  t.test({
    id: 'DK-01', area: '40-dk', title: '3 giám định: 2 GĐ cùng bấm Đỏ 1 trong thời gian tính điểm → Đỏ +1', kind: 'happy', priority: 'P0',
    steps: ['Cấu hình so_giam_dinh=3, thoi_gian_tinh_diem=1000ms', 'GĐ1, GĐ2 gửi SCORE_RED {score:1} cách nhau 40ms'],
    expected: 'Bảng điểm nhận SCORE_RED nháy cho GĐ1, GĐ2 (đúng referrer) và đúng 1 SCORE_RESULT {team:"red", point:1}',
  }, async (c) => {
    const m = board.rec.mark();
    const rs = await results(() => press([[J[1], R, 1], [J[2], R, 1]]));
    c.eq(fmt(rs), fmt([{ team: 'red', point: 1 }]), 'SCORE_RESULT');
    const flashes = board.rec.since(m, R).map((e) => e.payload.data.referrer).sort().join(',');
    c.eq(flashes, '1,2', 'Nháy theo giám định');
  });

  t.test({
    id: 'DK-02', area: '40-dk', title: '3 GĐ cùng bấm Xanh 2 → Xanh +2 (chỉ 1 lần)', kind: 'happy', priority: 'P0',
    steps: ['GĐ1, GĐ2, GĐ3 gửi SCORE_BLUE {score:2}'], expected: 'Đúng 1 SCORE_RESULT {team:"blue", point:2}',
  }, async (c) => {
    c.eq(fmt(await results(() => press([[J[1], B, 2], [J[2], B, 2], [J[3], B, 2]]))), fmt([{ team: 'blue', point: 2 }]), 'SCORE_RESULT');
  });

  t.test({
    id: 'DK-03', area: '40-dk', title: '2 GĐ bấm Đỏ 3 → Đỏ +3', kind: 'happy', priority: 'P1',
    steps: ['GĐ2, GĐ3 gửi SCORE_RED {score:3}'], expected: 'SCORE_RESULT {team:"red", point:3}',
  }, async (c) => {
    c.eq(fmt(await results(() => press([[J[2], R, 3], [J[3], R, 3]]))), fmt([{ team: 'red', point: 3 }]), 'SCORE_RESULT');
  });

  t.test({
    id: 'DK-04', area: '40-dk', title: 'Chỉ 1 GĐ bấm (không đủ đa số) → không ghi điểm', kind: 'error', priority: 'P0',
    steps: ['GĐ1 gửi SCORE_RED {score:2}'], expected: 'Có nháy GĐ1 nhưng không có SCORE_RESULT',
  }, async (c) => {
    c.eq(fmt(await results(() => press([[J[1], R, 2]]))), '[]', 'SCORE_RESULT');
  });

  t.test({
    id: 'DK-05', area: '40-dk', title: '1 GĐ bấm liên tục 2 lần cùng mức (bấm đúp) → không tính là đa số', kind: 'error', priority: 'P0',
    steps: ['GĐ1 gửi SCORE_BLUE {score:1} hai lần trong 1 giây'], expected: 'Không có SCORE_RESULT',
  }, async (c) => {
    c.eq(fmt(await results(() => press([[J[1], B, 1], [J[1], B, 1]]))), '[]', 'SCORE_RESULT');
  });

  t.test({
    id: 'DK-06', area: '40-dk', title: 'Lấy điểm thấp (3 GĐ): 1 GĐ cho 1, 1 GĐ khác cho 2 → +1', kind: 'happy', priority: 'P0',
    steps: ['cau_hinh_doi_khang_diem_thap=1', 'GĐ1 SCORE_RED 1, GĐ2 SCORE_RED 2'], expected: 'SCORE_RESULT {team:"red", point:1}',
  }, async (c) => {
    c.eq(fmt(await results(() => press([[J[1], R, 1], [J[2], R, 2]]))), fmt([{ team: 'red', point: 1 }]), 'SCORE_RESULT');
  });

  t.test({
    id: 'DK-07', area: '40-dk', title: 'Cùng 1 GĐ bấm 1 rồi 2 → không được coi là 2 giám định', kind: 'error', priority: 'P1',
    steps: ['GĐ1 SCORE_RED 1 rồi SCORE_RED 2 trong cùng cửa sổ'], expected: 'Không có SCORE_RESULT',
  }, async (c) => {
    c.eq(fmt(await results(() => press([[J[1], R, 1], [J[1], R, 2]]))), '[]', 'SCORE_RESULT');
  });

  t.test({
    id: 'DK-08', area: '40-dk', title: 'Lấy điểm thấp (3 GĐ): 1 GĐ cho 2, 1 GĐ khác cho 3 → +2', kind: 'error', priority: 'P1',
    steps: ['cau_hinh_doi_khang_diem_thap=1, hệ điểm 3', 'GĐ1 SCORE_BLUE 2, GĐ2 SCORE_BLUE 3'],
    expected: 'SCORE_RESULT {team:"blue", point:2} (2 GĐ cùng công nhận đòn trúng, lấy mức thấp hơn)',
  }, async (c) => {
    const rs = await results(() => press([[J[1], B, 2], [J[2], B, 3]]));
    c.eq(fmt(rs), fmt([{ team: 'blue', point: 2 }]), 'SCORE_RESULT – calculateScore chỉ xử lý cặp (1,2) (server/config/socket.js:738-755); bản cũ REQ_MSG có xử lý (2,3)→2 (socket.js:527)');
  });

  t.test({
    id: 'DK-08B', area: '40-dk', title: 'Lấy điểm thấp (3 GĐ): 1 GĐ cho 1, 1 GĐ khác cho 3 → +1', kind: 'happy', priority: 'P2',
    steps: ['cau_hinh_doi_khang_diem_thap=1', 'GĐ1 SCORE_RED 1, GĐ3 SCORE_RED 3'],
    expected: 'SCORE_RESULT {team:"red", point:1} – quy tắc: GĐ chấm mức cao cũng công nhận các mức thấp hơn, lấy mức cao nhất mà đa số cùng đạt',
  }, async (c) => {
    const rs = await results(() => press([[J[1], R, 1], [J[3], R, 3]]));
    c.eq(fmt(rs), fmt([{ team: 'red', point: 1 }]), 'SCORE_RESULT');
  });

  t.test({
    id: 'DK-09', area: '40-dk', title: 'Tắt "lấy điểm thấp" trong cấu hình → 1 GĐ cho 1 + 1 GĐ cho 2 không được điểm', kind: 'error', priority: 'P1',
    steps: ['Cấu hình hệ thống: cau_hinh_doi_khang_diem_thap=0, giám định gửi GET_CONFIG để server nạp lại', 'GĐ1 SCORE_RED 1, GĐ2 SCORE_RED 2'],
    expected: 'Không có SCORE_RESULT',
  }, async (c) => {
    await setConfig({ cau_hinh_doi_khang_diem_thap: 0 });
    try {
      const rs = await results(() => press([[J[1], R, 1], [J[2], R, 2]]));
      c.eq(fmt(rs), '[]', 'Vẫn ghi điểm khi đã tắt lấy điểm thấp – server đọc khoá cau_hinh_lay_diem_thap (luôn true, server/config/socket.js:122,1075,1153) thay vì cau_hinh_doi_khang_diem_thap của màn cấu hình');
    } finally { await setConfig({ cau_hinh_doi_khang_diem_thap: 1 }); }
  });

  t.test({
    id: 'DK-10', area: '40-dk', title: 'Bấm ngoài thời gian tính điểm (cách nhau > 1 giây) → không ghi điểm', kind: 'error', priority: 'P0',
    steps: ['GĐ1 SCORE_RED 1', 'Chờ 1.4 giây', 'GĐ2 SCORE_RED 1'], expected: 'Không có SCORE_RESULT (2 lần bấm thuộc 2 cửa sổ khác nhau)',
  }, async (c) => {
    const rs = await results(async () => { J[1].score(R, 1); await sleep(WINDOW + 400); J[2].score(R, 1); });
    c.eq(fmt(rs), '[]', 'SCORE_RESULT');
  });

  t.test({
    id: 'DK-11', area: '40-dk', title: 'Đỏ và Xanh cùng lúc được tính độc lập', kind: 'happy', priority: 'P1',
    steps: ['GĐ1, GĐ2 SCORE_RED 2; đồng thời GĐ2, GĐ3 SCORE_BLUE 1'], expected: '2 SCORE_RESULT: red +2 và blue +1',
  }, async (c) => {
    const rs = await results(() => press([[J[1], R, 2], [J[2], B, 1], [J[2], R, 2], [J[3], B, 1]]));
    c.eq(fmt(rs.sort((a, b) => a.team.localeCompare(b.team))), fmt([{ team: 'blue', point: 1 }, { team: 'red', point: 2 }]), 'SCORE_RESULT');
  });

  t.test({
    id: 'DK-12', area: '40-dk', title: 'Giám định chưa duyệt (đang chờ) bấm điểm → bị bỏ qua', kind: 'error', priority: 'P0',
    steps: ['Điện thoại mới REGISTER (chưa duyệt)', 'Điện thoại đó + GĐ1 cùng SCORE_RED 1'],
    expected: 'Không có nháy của điện thoại chưa duyệt; không có SCORE_RESULT (chỉ 1 GĐ hợp lệ)',
  }, async (c) => {
    const p = await newJudge('pending');
    await p.register(board.roomId);
    S.pending = p;
    const m = board.rec.mark();
    const rs = await results(() => press([[p, R, 1], [J[1], R, 1]]));
    c.eq(board.rec.since(m, R).length, 1, 'Số lần nháy');
    c.eq(fmt(rs), '[]', 'SCORE_RESULT');
  });

  t.test({
    id: 'DK-13', area: '40-dk', title: 'Giám định đã bị từ chối bấm điểm → bị bỏ qua', kind: 'error', priority: 'P1',
    steps: ['Duyệt ghế 7 cho 1 điện thoại rồi từ chối', 'Điện thoại đó + GĐ2 cùng SCORE_BLUE 3'], expected: 'Không có SCORE_RESULT',
  }, async (c) => {
    const r = await newJudge('rejected');
    await r.register(board.roomId);
    await board.approve(r, 7);
    await board.reject(r);
    c.eq(fmt(await results(() => press([[r, B, 3], [J[2], B, 3]]))), '[]', 'SCORE_RESULT');
    board.disconnectJudge(r);
  });

  t.test({
    id: 'DK-14', area: '40-dk', title: 'Điện thoại đã duyệt nhưng CHƯA được phân vị trí giám định (ghế 0) → điểm không được tính', kind: 'error', priority: 'P1',
    steps: ['Màn Kết nối bấm "Duyệt" (chỉ APPROVED, chưa chọn ghế) cho 1 điện thoại', 'Điện thoại đó + GĐ1 cùng SCORE_RED 1'],
    expected: 'Không có SCORE_RESULT – chỉ giám định có vị trí mới được tính đa số (giống Quyền/Võ nhạc)',
  }, async (c) => {
    const u = await newJudge('unseated');
    await u.register(board.roomId);
    await board.approve(u, 0);
    S.unseated = u;
    const rs = await results(() => press([[u, R, 1], [J[1], R, 1]]));
    c.eq(fmt(rs), '[]', 'Điểm từ điện thoại chưa phân ghế vẫn được tính – SCORE_RED/BLUE chỉ kiểm tra token, không kiểm tra referrer≥1 (server/config/socket.js:804, 890; so với emitJudgeScore 982)');
  });

  t.test({
    id: 'DK-15', area: '40-dk', title: 'Payload sai (điểm âm, chữ, thiếu, số lẻ, quá lớn, null) không làm hỏng trạng thái chấm', kind: 'error', priority: 'P0',
    steps: ['GĐ1, GĐ2 gửi SCORE_RED với score -1, "abc", 1.5, 99, thiếu score, payload null', 'Sau đó GĐ1, GĐ2 gửi SCORE_RED 2 hợp lệ'],
    expected: 'Không có SCORE_RESULT cho payload sai; lượt hợp lệ sau đó vẫn được +2; server không treo',
  }, async (c) => {
    const bad = await results(() => press([
      [J[1], R, -1], [J[2], R, -1], [J[1], R, 'abc'], [J[2], R, 'abc'], [J[1], R, 1.5], [J[2], R, 1.5], [J[1], R, 99], [J[2], R, 99],
      [J[1], R, {}], [J[2], R, {}],
    ], 20));
    J[1].socket.emit(R, null); J[2].socket.emit(R);
    await sleep(WINDOW + 300);
    c.eq(fmt(bad), '[]', 'SCORE_RESULT với payload sai');
    c.eq(fmt(await results(() => press([[J[1], R, 2], [J[2], R, 2]]))), fmt([{ team: 'red', point: 2 }]), 'Lượt hợp lệ sau payload sai');
  });

  t.test({
    id: 'DK-16', area: '40-dk', title: '5 giám định: 3 GĐ bấm Xanh 2 → +2; chỉ 2 GĐ cùng mức → không điểm', kind: 'happy', priority: 'P0',
    steps: ['Cấu hình so_giam_dinh=5 (GĐ gửi GET_CONFIG để nạp lại)', 'GĐ1,3,5 SCORE_BLUE 2', 'Sau đó GĐ2,4 SCORE_BLUE 3'],
    expected: 'Lượt 1: blue +2; lượt 2: không có SCORE_RESULT',
  }, async (c) => {
    await setConfig({ so_giam_dinh: '5' });
    c.eq(fmt(await results(() => press([[J[1], B, 2], [J[3], B, 2], [J[5], B, 2]]))), fmt([{ team: 'blue', point: 2 }]), '3/5 đồng ý');
    c.eq(fmt(await results(() => press([[J[2], B, 3], [J[4], B, 3]]))), '[]', '2/5 đồng ý');
  });

  t.test({
    id: 'DK-17', area: '40-dk', title: 'Lấy điểm thấp (5 GĐ): 2 GĐ cho 1 + 1 GĐ cho 2 → +1', kind: 'happy', priority: 'P1',
    steps: ['so_giam_dinh=5', 'GĐ1, GĐ2 SCORE_RED 1; GĐ3 SCORE_RED 2'], expected: 'SCORE_RESULT red +1',
  }, async (c) => {
    c.eq(fmt(await results(() => press([[J[1], R, 1], [J[2], R, 1], [J[3], R, 2]]))), fmt([{ team: 'red', point: 1 }]), 'SCORE_RESULT');
  });

  t.test({
    id: 'DK-18', area: '40-dk', title: 'Lấy điểm thấp (5 GĐ): 3 GĐ khác nhau cho 1, 2, 3 → +1', kind: 'error', priority: 'P1',
    steps: ['so_giam_dinh=5', 'GĐ1 SCORE_RED 1, GĐ2 SCORE_RED 2, GĐ3 SCORE_RED 3'],
    expected: 'SCORE_RESULT red +1 (3/5 giám định công nhận đòn trúng, lấy mức thấp nhất)',
  }, async (c) => {
    const rs = await results(() => press([[J[1], R, 1], [J[2], R, 2], [J[3], R, 3]]));
    c.eq(fmt(rs), fmt([{ team: 'red', point: 1 }]), 'SCORE_RESULT – điểm thấp 5 GĐ chỉ đếm GĐ ở mức 1 và 2 (server/config/socket.js:776-793), bỏ qua GĐ chấm 3; bản cũ REQ_MSG có tính (1,1,1)→+1 (socket.js:583)');
  });

  t.test({
    id: 'DK-19', area: '40-dk', title: 'Đổi số giám định 5→3 trong Cấu hình khi giám định đang kết nối → áp dụng ngay khi vào bảng điểm', kind: 'error', priority: 'P1',
    steps: ['Đang chạy với 5 GĐ', 'Màn Cấu hình hệ thống lưu so_giam_dinh=3', 'Mở lại bảng điểm Đối kháng (REGISTER_ROOM_ADMIN + ADMIN_FETCH_CONN như khi mount)', 'GĐ1, GĐ2 SCORE_RED 1'],
    expected: 'SCORE_RESULT red +1 theo quy tắc 3 giám định (2/3)',
  }, async (c) => {
    await setConfig({ so_giam_dinh: '3' }, { refresh: false });
    await board.registerRoom();
    await board.fetchConn();
    let rs;
    try { rs = await results(() => press([[J[1], R, 1], [J[2], R, 1]])); } finally { await refreshConfig(); }
    c.eq(fmt(rs), fmt([{ team: 'red', point: 1 }]), 'Server vẫn dùng cấu hình cũ (5 GĐ) – chỉ nạp lại cấu hình khi có GET_CONFIG/SET_PERMISSION_REF (server/config/socket.js:121, 1074, 1152)');
  });

  t.test({
    id: 'DK-20', area: '40-dk', title: 'Thời gian tính điểm cấu hình 2000ms: 2 lần bấm cách 1.5 giây vẫn được tính, kết quả trả sau ~2 giây', kind: 'happy', priority: 'P2',
    steps: ['thoi_gian_tinh_diem=2000 (nạp lại cấu hình)', 'GĐ1 SCORE_BLUE 1; 1.5 giây sau GĐ2 SCORE_BLUE 1'],
    expected: 'SCORE_RESULT blue +1, đến sau lần bấm đầu khoảng 2 giây (≥1.9s)',
  }, async (c) => {
    await setConfig({ thoi_gian_tinh_diem: '2000' });
    try {
      const m = board.rec.mark();
      const t0 = Date.now();
      J[1].score(B, 1); await sleep(1500); J[2].score(B, 1);
      const e = await board.rec.wait('SCORE_RESULT', { mark: m, timeout: 3000 });
      c.eq(fmt([e.payload.data]), fmt([{ team: 'blue', point: 1 }]), 'SCORE_RESULT');
      c.check(e.t - t0 >= 1900, 'Kết quả đến sau ' + (e.t - t0) + 'ms');
    } finally { await setConfig({ thoi_gian_tinh_diem: String(WINDOW) }); await sleep(800); }
  });

  // ======================== 41-quyen ========================
  t.test({
    id: 'QY-01', area: '41-quyen', title: 'Điểm Quyền của từng giám định tới bảng điểm đúng vị trí (không tin referrer do điện thoại gửi)', kind: 'happy', priority: 'P0',
    steps: ['so_giam_dinh=5; bảng điểm gửi QUYEN_INFO', 'GĐ1..GĐ5 gửi SCORE_QUYEN 8.5, 9, 7.5, 8, 9.5 (GĐ3 cố tình gửi kèm referrer:1)'],
    expected: 'Bảng điểm nhận 5 SCORE_QUYEN, mỗi gói referrer = ghế được phân (1..5), điểm đúng; gói của GĐ3 vẫn mang referrer 3',
  }, async (c) => {
    await setConfig({ so_giam_dinh: '5' });
    board.sendQuyenInfo({ match_id: S.dol.dkId });
    const scores = { 1: 8.5, 2: 9, 3: 7.5, 4: 8, 5: 9.5 };
    const m = board.rec.mark();
    for (let i = 1; i <= 5; i++) J[i].score('SCORE_QUYEN', i === 3 ? { score: scores[i], referrer: 1 } : scores[i]);
    await sleep(500);
    const got = Object.fromEntries(board.rec.since(m, 'SCORE_QUYEN').map((e) => [e.payload.data.referrer, e.payload.data.score]));
    c.eq(JSON.stringify(got), JSON.stringify(scores), 'Điểm theo vị trí');
    S.quyenScores = Object.fromEntries(Object.entries(got).map(([k, v]) => ['judge' + k, v]));
  });

  t.test({
    id: 'QY-02', area: '41-quyen', title: 'Giám định chấm lại → bảng điểm nhận điểm mới cho đúng vị trí', kind: 'happy', priority: 'P1',
    steps: ['GĐ2 gửi lại SCORE_QUYEN 8.8'], expected: 'Bảng điểm nhận SCORE_QUYEN {referrer:2, score:8.8}; điểm của GĐ2 được thay',
  }, async (c) => {
    const m = board.rec.mark();
    J[2].score('SCORE_QUYEN', 8.8);
    const e = await board.rec.wait('SCORE_QUYEN', { mark: m, timeout: 2000 });
    c.eq(e.payload.data.referrer, 2, 'referrer'); c.eq(e.payload.data.score, 8.8, 'score');
    if (S.quyenScores) S.quyenScores.judge2 = 8.8;
  });

  t.test({
    id: 'QY-03', area: '41-quyen', title: 'Tính điểm cuối 5 GĐ (bỏ cao nhất + thấp nhất) và lưu kết quả bài Quyền', kind: 'happy', priority: 'P0',
    steps: ['Bảng điểm tính tổng theo quy tắc app: bỏ 1 cao nhất, 1 thấp nhất, cộng 3 điểm còn lại', 'POST /api/competition-match-team/save-score {match_id, scores, config_system, referrers}', 'GET /api/competition-match-team/:id'],
    expected: 'Tổng = 8+8.5+8.8 = 25.3; đội chuyển FIN; điểm từng giám định & tổng lưu đúng',
  }, async (c) => {
    if (!S.quyenScores) return 'skip';
    const total = Number(quyenTotal(S.quyenScores, 5).toFixed(2));
    c.eq(total, 25.3, 'Tổng theo quy tắc');
    const team = ((await d.api.get('/competition-match-team/by-dk/' + S.dol.dkId)).body?.data || [])[0];
    const r = await d.api.post('/competition-match-team/save-score', { match_id: team.id, scores: { ...S.quyenScores, total }, config_system: { so_giam_dinh: 5 }, referrers: [] });
    c.check(ok(r), 'save-score lỗi ' + JSON.stringify(r.body));
    const saved = (await d.api.get('/competition-match-team/' + team.id)).body?.data;
    c.eq(saved?.match_status, 'FIN', 'Trạng thái');
    c.eq(saved?.scores?.judge2, 8.8, 'Điểm GĐ2');
    c.eq(saved?.scores?.total, 25.3, 'Tổng');
    S.quyenTeam = team.id;
  });

  t.test({
    id: 'QY-04', area: '41-quyen', title: 'Tính điểm 3 GĐ (cộng tổng) và lưu kết quả', kind: 'happy', priority: 'P1',
    steps: ['so_giam_dinh=3', 'GĐ1..3 gửi SCORE_QUYEN 8, 8.5, 9', 'Tổng = cộng 3 điểm; save-score cho đội DOL thứ 2'],
    expected: 'Bảng điểm nhận đủ 3 điểm đúng vị trí; tổng 25.5 lưu đúng, đội FIN',
  }, async (c) => {
    await setConfig({ so_giam_dinh: '3' });
    const m = board.rec.mark();
    [8, 8.5, 9].forEach((v, i) => J[i + 1].score('SCORE_QUYEN', v));
    await sleep(500);
    const sc = Object.fromEntries(board.rec.since(m, 'SCORE_QUYEN').map((e) => ['judge' + e.payload.data.referrer, e.payload.data.score]));
    const total = quyenTotal(sc, 3);
    c.eq(total, 25.5, 'Tổng 3 GĐ');
    const team = ((await d.api.get('/competition-match-team/by-dk/' + S.dol.dkId)).body?.data || [])[1];
    c.check(ok(await d.api.post('/competition-match-team/save-score', { match_id: team.id, scores: { ...sc, total }, config_system: { so_giam_dinh: 3 } })), 'save-score lỗi');
    c.eq((await d.api.get('/competition-match-team/' + team.id)).body?.data?.scores?.total, 25.5, 'Tổng đã lưu');
  });

  t.test({
    id: 'QY-05', area: '41-quyen', title: 'Điểm Quyền từ điện thoại chờ duyệt / chưa phân ghế bị bỏ qua', kind: 'error', priority: 'P0',
    steps: ['Điện thoại đang chờ duyệt gửi SCORE_QUYEN 9', 'Điện thoại đã duyệt nhưng ghế 0 gửi SCORE_QUYEN 9'], expected: 'Bảng điểm không nhận SCORE_QUYEN nào',
  }, async (c) => {
    const m = board.rec.mark();
    S.pending?.score('SCORE_QUYEN', 9);
    S.unseated?.score('SCORE_QUYEN', 9);
    await sleep(500);
    c.eq(board.rec.since(m, 'SCORE_QUYEN').length, 0, 'Số điểm lọt vào bảng');
  });

  t.test({
    id: 'QY-06', area: '41-quyen', title: 'Payload Quyền sai (chữ, thiếu, null) bị bỏ qua; điểm hợp lệ sau đó vẫn nhận', kind: 'error', priority: 'P1',
    steps: ['GĐ1 gửi SCORE_QUYEN "abc", {}, null', 'GĐ1 gửi SCORE_QUYEN 9.2'], expected: 'Chỉ nhận đúng 1 gói 9.2 (referrer 1)',
  }, async (c) => {
    const m = board.rec.mark();
    J[1].score('SCORE_QUYEN', 'abc'); J[1].score('SCORE_QUYEN', {}); J[1].socket.emit('SCORE_QUYEN', null);
    await sleep(200);
    J[1].score('SCORE_QUYEN', 9.2);
    await sleep(500);
    const got = board.rec.since(m, 'SCORE_QUYEN').map((e) => e.payload.data);
    c.eq(JSON.stringify(got), JSON.stringify([{ score: 9.2, referrer: 1 }]), 'Gói nhận được');
  });

  t.test({
    id: 'QY-07', area: '41-quyen', title: 'Điểm Quyền âm bị từ chối', kind: 'error', priority: 'P2',
    steps: ['GĐ1 gửi SCORE_QUYEN -5'], expected: 'Bảng điểm không nhận điểm âm (bảng điểm Quyền không tự kiểm tra khoảng điểm)',
  }, async (c) => {
    const m = board.rec.mark();
    J[1].score('SCORE_QUYEN', -5);
    await sleep(500);
    const got = board.rec.since(m, 'SCORE_QUYEN').map((e) => e.payload.data);
    c.eq(got.length, 0, 'Điểm âm được chuyển tới bảng điểm ' + JSON.stringify(got) + ' – emitJudgeScore chỉ kiểm tra Number.isFinite (server/config/socket.js:986-990), BangDiemQuyen.jsx nhận mọi giá trị');
  });

  t.test({
    id: 'QY-08', area: '41-quyen', title: 'Điểm Quyền và Võ nhạc tách kênh (không lẫn sang bảng điểm khác)', kind: 'happy', priority: 'P1',
    steps: ['GĐ1 gửi SCORE_QUYEN 8', 'GĐ2 gửi SCORE_VONHAC 7'], expected: 'Chỉ 1 SCORE_QUYEN (GĐ1) và 1 SCORE_VONHAC (GĐ2)',
  }, async (c) => {
    const m = board.rec.mark();
    J[1].score('SCORE_QUYEN', 8); J[2].score('SCORE_VONHAC', 7);
    await sleep(500);
    c.eq(JSON.stringify(board.rec.since(m, 'SCORE_QUYEN').map((e) => e.payload.data)), JSON.stringify([{ score: 8, referrer: 1 }]), 'SCORE_QUYEN');
    c.eq(JSON.stringify(board.rec.since(m, 'SCORE_VONHAC').map((e) => e.payload.data)), JSON.stringify([{ score: 7, referrer: 2 }]), 'SCORE_VONHAC');
  });

  // ======================== 42-vonhac ========================
  t.test({
    id: 'VN-01', area: '42-vonhac', title: 'Võ nhạc 7 giám định: điểm thập phân của từng GĐ tới đúng vị trí', kind: 'happy', priority: 'P0',
    steps: ['GĐ1..GĐ7 gửi SCORE_VONHAC 8.25, 8.5, 9, 8.75, 7.5, 8, 9.5'], expected: 'Bảng điểm nhận 7 SCORE_VONHAC, referrer 1..7 đúng điểm',
  }, async (c) => {
    const scores = { 1: 8.25, 2: 8.5, 3: 9, 4: 8.75, 5: 7.5, 6: 8, 7: 9.5 };
    const m = board.rec.mark();
    for (let i = 1; i <= 7; i++) J[i].score('SCORE_VONHAC', scores[i]);
    await sleep(600);
    const got = Object.fromEntries(board.rec.since(m, 'SCORE_VONHAC').map((e) => [e.payload.data.referrer, e.payload.data.score]));
    c.eq(JSON.stringify(got), JSON.stringify(scores), 'Điểm theo vị trí');
    S.vnScores = Object.fromEntries(Object.entries(got).map(([k, v]) => ['judge' + k, v]));
  });

  t.test({
    id: 'VN-02', area: '42-vonhac', title: 'Tính tổng Võ nhạc (30/30/30/10) và lưu kết quả', kind: 'happy', priority: 'P0',
    steps: ['Tổng = 0.3·TB(GĐ1,2)+0.3·TB(GĐ3,4)+0.3·TB(GĐ5,6)+0.1·GĐ7 (làm tròn 2 số)', 'POST save-score cho đội VON', 'GET đội'],
    expected: 'Tổng 8.45 (0.3·8.375+0.3·8.875+0.3·7.75+0.1·9.5); đội FIN; điểm 7 GĐ + tổng lưu đúng',
  }, async (c) => {
    if (!S.vnScores) return 'skip';
    const total = Number(voNhacTotal(S.vnScores).toFixed(2));
    c.eq(total, 8.45, 'Tổng theo công thức');
    const team = ((await d.api.get('/competition-match-team/by-dk/' + S.von.dkId)).body?.data || [])[0];
    c.check(ok(await d.api.post('/competition-match-team/save-score', { match_id: team.id, scores: { ...S.vnScores, total }, config_system: { so_giam_dinh: 7 } })), 'save-score lỗi');
    const saved = (await d.api.get('/competition-match-team/' + team.id)).body?.data;
    c.eq(saved?.match_status, 'FIN', 'Trạng thái');
    c.eq(saved?.scores?.judge7, 9.5, 'GĐ7');
    c.eq(saved?.scores?.total, 8.45, 'Tổng');
    S.vnTeam = team.id;
  });

  t.test({
    id: 'VN-03', area: '42-vonhac', title: 'Đổi vị trí giám định từ bảng điểm (F1) → điểm sau đó mang vị trí mới', kind: 'happy', priority: 'P1',
    steps: ['Bảng điểm SET_PERMISSION_REF đổi GĐ ghế 7 sang ghế 4 tạm thời', 'Điện thoại đó gửi SCORE_VONHAC 6.5', 'Trả lại ghế 7'],
    expected: 'Điện thoại nhận APPROVE_CONNECT referrer 4; bảng điểm nhận {referrer:4, score:6.5}',
  }, async (c) => {
    await board.setPermission(J[7], 4);
    c.eq(J[7].referrer, 4, 'referrer trên điện thoại');
    const m = board.rec.mark();
    J[7].score('SCORE_VONHAC', 6.5);
    const e = await board.rec.wait('SCORE_VONHAC', { mark: m, timeout: 2000 });
    await board.setPermission(J[7], 7);
    c.eq(e.payload.data.referrer, 4, 'referrer trên bảng điểm');
  });

  t.test({
    id: 'VN-04', area: '42-vonhac', title: 'Võ nhạc: điện thoại chưa duyệt / payload sai bị bỏ qua', kind: 'error', priority: 'P1',
    steps: ['Điện thoại chờ duyệt gửi SCORE_VONHAC 9', 'GĐ1 gửi SCORE_VONHAC "x" và {}'], expected: 'Bảng điểm không nhận SCORE_VONHAC nào',
  }, async (c) => {
    const m = board.rec.mark();
    S.pending?.score('SCORE_VONHAC', 9); J[1].score('SCORE_VONHAC', 'x'); J[1].score('SCORE_VONHAC', {});
    await sleep(500);
    c.eq(board.rec.since(m, 'SCORE_VONHAC').length, 0, 'Số gói lọt');
  });

  // ======================== 50-after ========================
  t.test({
    id: 'AFT-01', area: '50-after', title: 'Trận Đối kháng trọn vẹn: điểm giám định cộng dồn → kết thúc → lưu người thắng + lịch sử', kind: 'happy', priority: 'P0',
    steps: ['PUT /competition-match/:id/status {status:"IN"} (bắt đầu trận)', 'Bảng điểm gửi DK_INFO; GĐ chấm: Đỏ +2, Xanh +1, Đỏ +1 (cộng dồn SCORE_RESULT như bảng điểm)', 'PUT /:id/winner {winner:"red"}', 'POST /:id/history (điểm, nhắc nhở, logs, roundHistory)', 'GET /:id và /:id/history'],
    expected: 'Trận FIN, winner=red; lịch sử có red_score=3, blue_score=1, logs và round_history đọc lại đúng',
  }, async (c) => {
    const match = ((await d.api.get('/competition-match/by-dk/' + S.dk.dkId)).body?.data || []).find((m) => Number(m.match_no) === 1);
    c.check(match, 'Không thấy trận 1');
    c.check(ok(await d.api.put(`/competition-match/${match.id}/status`, { status: 'IN' })), 'Bắt đầu trận lỗi');
    board.sendDkInfo({ match_id: match.id, red: { name: match.red_name, unit: 'CLB BTA A' }, blue: { name: match.blue_name, unit: 'CLB BTA B' } });
    const logs = []; let red = 0, blue = 0;
    for (const [team, pt, judges] of [['red', 2, [1, 2]], ['blue', 1, [2, 3]], ['red', 1, [1, 3]]]) {
      const rs = await results(() => press(judges.map((i) => [J[i], team === 'red' ? R : B, pt])), 400);
      for (const r of rs) { if (r.team === 'red') red += r.point; else blue += r.point; logs.push({ actionType: 'score', team: r.team, value: r.point, redScore: red, blueScore: blue }); }
    }
    c.eq(`${red}-${blue}`, '3-1', 'Điểm cộng dồn từ giám định');
    c.check(ok(await d.api.put(`/competition-match/${match.id}/winner`, { winner: 'red' })), 'Lưu người thắng lỗi');
    const roundHistory = [{ red: { ten: match.red_name, round: { score: red } }, blue: { ten: match.blue_name, round: { score: blue } } }];
    const h = await d.api.post(`/competition-match/${match.id}/history`, {
      match_id: match.id, red_score: red, blue_score: blue, red_remind: 1, blue_remind: 0, red_warn: 0, blue_warn: 1, round: 3, round_type: 'NORMAL', status: 'FIN', action_type: 'finish', action_by: 'red', notes: 'Kết thúc trận đấu', logs, roundHistory,
    });
    c.check(ok(h), 'Lưu lịch sử lỗi');
    const m2 = (await d.api.get('/competition-match/' + match.id)).body?.data;
    c.eq(m2?.match_status, 'FIN', 'Trạng thái'); c.eq(m2?.winner, 'red', 'Người thắng');
    const hist = (await d.api.get(`/competition-match/${match.id}/history`)).body?.data || [];
    c.eq(hist[0]?.red_score, 3, 'red_score'); c.eq(hist[0]?.blue_score, 1, 'blue_score'); c.eq(hist[0]?.red_remind, 1, 'red_remind');
    c.eq(hist[0]?.logs?.length, logs.length, 'Số log'); c.eq(hist[0]?.round_history?.[0]?.red?.round?.score, 3, 'round_history');
    S.finMatch = match;
  });

  t.test({
    id: 'AFT-02', area: '50-after', title: 'Người thắng được đưa vào trận sau (thay win.N trong sheet)', kind: 'happy', priority: 'P1',
    steps: ['Tìm ô "win.1" trong sheet ĐK', 'PUT /api/competition-dk/:id/row/:i với tên người thắng', 'GET sheet'],
    expected: 'Dòng trận 3 hiển thị tên VĐV thắng trận 1 thay cho win.1',
  }, async (c) => {
    if (!S.finMatch) return 'skip';
    const sheet = (await d.api.get('/competition-dk/' + S.dk.dkId)).body?.data;
    const idx = sheet.data.slice(1).findIndex((r) => r.includes('win.1'));
    c.check(idx >= 0, 'Không tìm thấy win.1');
    const row = sheet.data[idx + 1].map((v) => (v === 'win.1' ? S.finMatch.red_name : v));
    c.check(ok(await d.api.put(`/competition-dk/${S.dk.dkId}/row/${idx}`, { data: row })), 'PUT row lỗi');
    const after = (await d.api.get('/competition-dk/' + S.dk.dkId)).body?.data;
    c.eq(after.data[idx + 1][3], S.finMatch.red_name, 'Tên ở trận sau');
  });

  t.test({
    id: 'AFT-03', area: '50-after', title: 'Dữ liệu báo cáo kết quả: danh sách trận/đội có trạng thái, người thắng, điểm', kind: 'happy', priority: 'P1',
    steps: ['GET /api/competition-match/by-dk/:id (báo cáo Đối kháng)', 'GET /api/competition-match-team/by-dk/:id (báo cáo Quyền/Võ nhạc)'],
    expected: 'Trận 1: FIN/red; đội Quyền & Võ nhạc đã chấm: FIN kèm tổng điểm',
  }, async (c) => {
    const ms = (await d.api.get('/competition-match/by-dk/' + S.dk.dkId)).body?.data || [];
    const m1 = ms.find((m) => Number(m.match_no) === 1);
    c.eq(`${m1?.match_status}/${m1?.winner}`, 'FIN/red', 'Trận 1');
    c.check(ms.filter((m) => m.match_status === 'FIN').length === 1, 'Chỉ trận 1 kết thúc');
    const teams = (await d.api.get('/competition-match-team/by-dk/' + S.dol.dkId)).body?.data || [];
    const q = teams.find((x) => x.id === S.quyenTeam);
    const qs = typeof q?.scores === 'string' ? JSON.parse(q.scores) : q?.scores;
    c.eq(q?.match_status, 'FIN', 'Đội Quyền'); c.eq(qs?.total, 25.3, 'Tổng Quyền trong danh sách');
    const vt = ((await d.api.get('/competition-match-team/by-dk/' + S.von.dkId)).body?.data || [])[0];
    c.eq(vt?.match_status, 'FIN', 'Đội Võ nhạc');
  });

  t.test({
    id: 'AFT-04', area: '50-after', title: 'Mở lại trận đã kết thúc để thi lại → xoá người thắng cũ', kind: 'happy', priority: 'P2',
    steps: ['PUT /competition-match/:id/status {status:"IN", winner:"none"} (Space trên trận FIN)'], expected: 'Trận về IN, winner=null; lịch sử cũ vẫn giữ',
  }, async (c) => {
    if (!S.finMatch) return 'skip';
    c.check(ok(await d.api.put(`/competition-match/${S.finMatch.id}/status`, { status: 'IN', winner: 'none' })), 'Lỗi');
    const m = (await d.api.get('/competition-match/' + S.finMatch.id)).body?.data;
    c.eq(`${m?.match_status}/${m?.winner}`, 'IN/null', 'Trạng thái/người thắng');
    c.check(((await d.api.get(`/competition-match/${S.finMatch.id}/history`)).body?.data || []).length >= 1, 'Mất lịch sử');
    await d.api.put(`/competition-match/${S.finMatch.id}/winner`, { winner: 'red' });
  });

  t.test({
    id: 'AFT-05', area: '50-after', title: 'Lưu kết quả cho trận/đội không tồn tại bị từ chối', kind: 'error', priority: 'P2',
    steps: ['POST /api/competition-match/999999/history', 'POST /api/competition-match-team/save-score {match_id:999999,…}'],
    expected: 'Báo lỗi (4xx/success=false), không báo "lưu thành công" khi không có gì được lưu',
  }, async (c) => {
    const h = await d.api.post('/competition-match/999999/history', { red_score: 1, blue_score: 0 });
    const s = await d.api.post('/competition-match-team/save-score', { match_id: 999999, scores: { judge1: 1 }, config_system: {} });
    const bad = [];
    if (ok(h)) bad.push(`history: HTTP ${h.status} id=${JSON.stringify(h.body?.data)}`);
    if (ok(s)) bad.push(`save-score: HTTP ${s.status} data=${JSON.stringify(s.body?.data)}`);
    c.check(!bad.length, 'Báo thành công cho bản ghi không tồn tại → ' + bad.join(' | ') + ' (server/controllers/competition_match_team.controller.js:278 không kiểm tra changes=0)');
  });

  t.test({
    id: 'AFT-06', area: '50-after', title: 'Server chấm điểm vẫn ổn định sau toàn bộ phiên (kết nối, payload lỗi, đổi cấu hình)', kind: 'happy', priority: 'P1',
    steps: ['Bảng điểm lấy danh sách kết nối', '2 GĐ bấm Xanh 1'], expected: '7 giám định vẫn CONNECTED đúng ghế; vẫn ghi điểm bình thường',
  }, async (c) => {
    try {
      const conn = await board.fetchConn();
      for (let i = 1; i <= 7; i++) c.eq(Number(conn[J[i].id]?.referrer), i, `Ghế GĐ${i}`);
      c.eq(fmt(await results(() => press([[J[1], B, 1], [J[2], B, 1]]))), fmt([{ team: 'blue', point: 1 }]), 'SCORE_RESULT');
    } finally {
      [...J.slice(1), ...extras].forEach((j) => j.close());
      board.close();
    }
  });
});
