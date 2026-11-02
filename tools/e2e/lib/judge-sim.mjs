// Giả lập 2 phía của socket chấm điểm (server/config/socket.js):
//  - JudgeSim: điện thoại giám định (theo đúng giao thức app scoreboard-mobile: src/background/index.tsx,
//    src/screens/settings/register-device, competition-screen/show-screen/vonhac-screen)
//  - ScoreboardSim: bảng điểm/renderer (phía "admin": app/views/Management/Connect, BangDiem*)
// Dùng chung cho suite tự động (suites/30-judging.mjs) và CLI thủ công (sim/judges.mjs).
import os from 'node:os';
import crypto from 'node:crypto';
import { io } from 'socket.io-client';
import { http, sleep } from './http.mjs';

const randCode = (n = 10) => Array.from(crypto.randomBytes(n)).map((b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[b % 36]).join('');

class Recorder {
  constructor() { this.events = []; this.listeners = new Set(); }
  attach(socket) {
    socket.onAny((ev, payload) => {
      const e = { ev, payload, t: Date.now() };
      this.events.push(e);
      for (const l of this.listeners) try { l(e); } catch {}
    });
  }
  mark() { return this.events.length; }
  since(mark, ev, pred = () => true) {
    return this.events.slice(mark).filter((e) => (!ev || e.ev === ev) && pred(e.payload, e));
  }
  /** Chờ sự kiện ev (thoả pred) xuất hiện sau mốc mark */
  wait(ev, { mark = 0, pred = () => true, timeout = 5000 } = {}) {
    const found = this.since(mark, ev, pred)[0];
    if (found) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const l = (e) => {
        if (e.ev === ev && pred(e.payload, e)) { clearTimeout(timer); this.listeners.delete(l); resolve(e); }
      };
      const timer = setTimeout(() => { this.listeners.delete(l); reject(new Error(`Hết ${timeout}ms chờ sự kiện ${ev}`)); }, timeout);
      this.listeners.add(l);
    });
  }
}

function connectSocket(base, opts = {}) {
  const socket = io(base, { transports: ['websocket'], reconnection: false, forceNew: true, timeout: 8000, ...opts });
  return socket;
}

/** Bảng điểm (renderer) – tạo phòng, duyệt/từ chối/ngắt giám định, nhận điểm */
export class ScoreboardSim {
  constructor(base, { roomId = randCode(), uuidDesktop = randCode(), log = null } = {}) {
    this.base = base; this.roomId = roomId; this.uuidDesktop = uuidDesktop; this.rec = new Recorder(); this.log = log;
  }
  async connect() {
    this.socket = connectSocket(this.base, { query: { role: 'admin' } });
    this.rec.attach(this.socket);
    await new Promise((res, rej) => { this.socket.once('connect', res); this.socket.once('connect_error', rej); });
    await this.registerRoom();
    return this;
  }
  /** Như BangDiem* và Connect khi mount: REGISTER_ROOM_ADMIN {room_id, uuid_desktop, permission:9} */
  async registerRoom() {
    const m = this.rec.mark();
    this.socket.emit('REGISTER_ROOM_ADMIN', { room_id: this.roomId, uuid_desktop: this.uuidDesktop, permission: 9 });
    await this.rec.wait('RES_ROOM_ADMIN', { mark: m, pred: (p) => p?.path === 'REGISTER_ROOM_ADMIN' });
  }
  get id() { return this.socket?.id; }
  /** Danh sách kết nối hiện tại (ADMIN_FETCH_CONN) */
  async fetchConn() {
    const m = this.rec.mark();
    this.socket.emit('ADMIN_FETCH_CONN', {});
    const e = await this.rec.wait('RES_ROOM_ADMIN', { mark: m, pred: (p) => p?.path === 'ADMIN_FETCH_CONN' && p?.data?.ls_conn });
    return e.payload.data.ls_conn;
  }
  /** Duyệt như màn Kết nối (Connect/index.jsx approveToSeat): APPROVED rồi REQ_MSG_ADMIN gán vị trí */
  async approve(judge, seat, { wait = true } = {}) {
    const m = judge.rec.mark();
    this.socket.emit('APPROVED', { socket_id: judge.id, room_id: this.roomId });
    if (seat) {
      await sleep(50);
      this.socket.emit('REQ_MSG_ADMIN', {
        referrer: Number(seat), socket_id: judge.id, room_id: this.roomId, device_name: judge.deviceName, accepted: 'approved', status: 'active',
      });
    }
    if (wait) {
      await judge.rec.wait('RES_MSG', { mark: m, pred: (p) => p?.type === 'APPROVE_CONNECT' && p?.data?.token && Number(p.data.referrer) === Number(seat || 0) });
    }
  }
  /** Phân/đổi vị trí từ bảng điểm (F1 ConnectionManagerModal): SET_PERMISSION_REF */
  async setPermission(judge, seat) {
    const m = judge.rec.mark();
    this.socket.emit('SET_PERMISSION_REF', {
      room_id: this.roomId, socket_id: judge.id, referrer: String(seat), accepted: Number(seat) === 0 ? 'pending' : 'approved', status: 'active',
    });
    await judge.rec.wait('RES_MSG', { mark: m, pred: (p) => p?.type === 'APPROVE_CONNECT' });
  }
  /** Từ chối (Connect: REQ_MSG_ADMIN accepted='rejected') */
  async reject(judge) {
    const m = judge.rec.mark();
    this.socket.emit('REQ_MSG_ADMIN', { referrer: judge.referrer || 0, socket_id: judge.id, room_id: this.roomId, device_name: judge.deviceName, accepted: 'rejected', status: 'active' });
    await judge.rec.wait('RES_MSG', { mark: m, pred: (p) => p?.type === 'REJECT_CONNECT' });
  }
  /** Ngắt kết nối (Connect/DisconnectForm: DISCONNECT_CLIENT) */
  disconnectJudge(judge) {
    this.socket.emit('DISCONNECT_CLIENT', { socket_id: judge.id, room_id: this.roomId });
  }
  /** Thông tin trận gửi giám định */
  sendDkInfo(info = {}) { this.socket.emit('DK_INFO', { match_id: 1, match_no: 1, ten_giai_dau: 'E2E', ten_mon_thi: 'Đối kháng', match_name: 'Trận 1', red: { name: 'Đỏ', unit: 'A' }, blue: { name: 'Xanh', unit: 'B' }, round: 'Hiệp 1', ...info }); }
  sendQuyenInfo(info = {}) { this.socket.emit('QUYEN_INFO', { match_id: 1, ten_giai_dau: 'E2E', ten_mon_thi: 'Quyền', match_name: 'Bài 1', team_name: 'Đơn vị A', ...info }); }
  close() { try { this.socket?.disconnect(); } catch {} }
}

/** Điện thoại giám định */
export class JudgeSim {
  constructor(base, { deviceId, deviceName, log = null } = {}) {
    this.base = base;
    this.deviceId = deviceId || `e2e-judge-${randCode(6)}`;
    this.deviceName = deviceName || this.deviceId;
    this.rec = new Recorder();
    this.token = null; this.referrer = 0; this.status = 'NEW'; this.roomId = null; this.license = null; this.log = log;
  }
  get id() { return this.socket?.id; }
  get connected() { return !!this.socket?.connected; }
  /** Kết nối socket + GET_INFO_DEVICE (như mobile khi 'connect') */
  async connect({ checkActive = false } = {}) {
    this.socket = connectSocket(this.base);
    this.rec.attach(this.socket);
    this.socket.on('RES_MSG', (p) => {
      if (p?.type === 'APPROVE_CONNECT' && p?.data) { this.token = p.data.token || null; this.referrer = Number(p.data.referrer) || 0; this.status = this.token ? 'APPROVED' : 'PENDING'; }
      else if (p?.type === 'REJECT_CONNECT') { this.token = null; this.status = p?.data?.register_status_code === 'PROCESSING' ? 'PENDING' : 'REJECTED'; }
      else if (p?.type === 'REGISTER') this.status = p.status === 200 ? 'PENDING' : 'REGISTER_FAILED';
      else if (p?.type === 'DISCONNECT_CLIENT' || (!p?.type && /ngắt kết nối client/i.test(p?.message || ''))) this.status = 'KICKED';
      this.log?.(this, `RES_MSG ${p?.type || ''} ${p?.status || ''} ${p?.message || ''}`);
    });
    this.socket.on('disconnect', (reason) => { this.token = null; if (this.status !== 'KICKED') this.status = 'DISCONNECTED'; this.log?.(this, `mất kết nối (${reason})`); });
    await new Promise((res, rej) => { this.socket.once('connect', res); this.socket.once('connect_error', rej); });
    this.status = 'CONNECTED';
    this.socket.emit('GET_INFO_DEVICE', { device_id: this.deviceId, device_name: this.deviceName });
    if (checkActive) await this.checkActive();
    return this;
  }
  /** Như mobile (common.service.ts checkSharedLicense) */
  async checkActive(extra = {}) {
    const r = await http('POST', this.base + '/api/config/client/check-active', {
      body: { device_id: this.deviceId, device_name: this.deviceName, device_model: 'E2E-SIM', platform: 'e2e', app_version: '9.9.9-sim', ...extra },
    });
    this.license = r.body?.data || null;
    return r;
  }
  /** Đăng ký giám định vào phòng (register-device: REGISTER {referrer:0, device_id, room_id, ip, ipGateway}) */
  async register(roomId, { wait = true } = {}) {
    this.roomId = roomId;
    const m = this.rec.mark();
    this.socket.emit('REGISTER', { referrer: 0, device_id: this.deviceId, room_id: roomId, ip: '127.0.0.1', ipGateway: '127.0.0.1' });
    if (!wait) return null;
    const e = await this.rec.wait('RES_MSG', { mark: m, pred: (p) => p?.type === 'REGISTER' || p?.type === 'APPROVE_CONNECT' });
    return e.payload;
  }
  /** Mobile gửi GET_CONFIG sau khi được duyệt */
  getConfig() { this.socket.emit('GET_CONFIG', {}); }
  /** event: SCORE_RED | SCORE_BLUE | SCORE_QUYEN | SCORE_VONHAC */
  score(event, score) {
    const payload = arguments.length < 2 ? undefined : (score !== null && typeof score === 'object' ? score : { score });
    this.socket.emit(event, payload);
  }
  async reconnect(roomId = this.roomId, opts = {}) {
    this.close();
    await sleep(200);
    this.rec = new Recorder();
    this.token = null; this.referrer = 0;
    await this.connect(opts);
    if (roomId) await this.register(roomId);
    return this;
  }
  /** Ngắt mạng đột ngột (không đóng phiên lịch sự) */
  drop() { try { this.socket?.io?.engine?.close(); } catch {} }
  close() { try { this.socket?.disconnect(); } catch {} }
}

export const hostTag = () => os.hostname().replace(/[^A-Za-z0-9]/g, '').slice(0, 12) || 'host';
export { randCode };
