#!/usr/bin/env node
/*
 * GIẢ LẬP ĐIỆN THOẠI GIÁM ĐỊNH (dùng khi kiểm thử thủ công với app desktop thật)
 * ---------------------------------------------------------------------------
 * Chạy (từ thư mục repo scoreboard-ict):
 *   node tools/e2e/sim/judges.mjs --url http://localhost:6789 --n 5 [--room ABCDEFGHIJ] [--prefix sim] [--no-check]
 *
 *   --url     địa chỉ server desktop (mặc định http://localhost:6789)
 *   --n       số giám định giả lập (mặc định 5, tối đa 10)
 *   --room    mã phòng (10 ký tự, thấy ở màn Kết nối / trong QR). Bỏ trống → tự tìm phòng của bảng điểm
 *             đang mở (server phát danh sách kết nối khi có thiết bị mới).
 *   --prefix  tiền tố device_id (mặc định "sim-<tên máy>"; giữ cố định để không chiếm thêm chỗ maxPhones)
 *   --no-check  không gọi check-active (giả lập điện thoại bản cũ)
 *
 * Giao thức giống app scoreboard-mobile: kết nối socket → GET_INFO_DEVICE → POST /api/config/client/check-active
 * (license dùng chung, cấp chỗ theo maxPhones) → REGISTER vào phòng → chờ bảng điểm DUYỆT + phân ghế ở màn
 * "Kết nối" (hoặc F1 trên bảng điểm) → sau khi duyệt gửi GET_CONFIG → chấm điểm bằng SCORE_RED/SCORE_BLUE/
 * SCORE_QUYEN/SCORE_VONHAC {score}.
 *
 * Lệnh (gõ rồi Enter; i là số thứ tự giám định giả lập 1..n, KHÔNG phải số ghế):
 *   score <i> <SCORE_RED|SCORE_BLUE|SCORE_QUYEN|SCORE_VONHAC> <điểm>   1 giám định chấm
 *   all <EVENT> <điểm> [gap_ms]       tất cả giám định đã duyệt chấm cùng lúc (cách nhau gap_ms, mặc định 30)
 *   some <i,j,k> <EVENT> <điểm>       vài giám định cùng chấm, vd: some 1,2 SCORE_RED 1
 *   each <EVENT> <đ1> <đ2> …          giám định thứ k chấm điểm thứ k (tiện cho Quyền/Võ nhạc)
 *   status                            bảng trạng thái: kết nối, duyệt, ghế, license/chỗ
 *   reconnect <i|all>                 ngắt rồi kết nối + đăng ký lại (phải duyệt lại trên bảng điểm)
 *   drop <i>                          mất mạng đột ngột (không kết nối lại)
 *   register <i|all>                  gửi lại REGISTER (khi bị từ chối/để chờ duyệt lại)
 *   check <i|all>                     gọi lại check-active
 *   config <i>                        gửi GET_CONFIG
 *   raw <i> <EVENT> <json>            gửi gói tuỳ ý, vd: raw 1 SCORE_RED {"score":"abc"}
 *   help | quit
 * Viết tắt sự kiện: red|blue|quyen|vonhac (hoặc r|b|q|v).
 */
import readline from 'node:readline';
import { JudgeSim, hostTag } from '../lib/judge-sim.mjs';

const args = process.argv.slice(2);
const opt = (k, d = null) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const URL_ = (opt('--url', 'http://localhost:6789')).replace(/\/+$/, '');
const N = Math.max(1, Math.min(10, Number(opt('--n', 5)) || 5));
let ROOM = opt('--room');
const PREFIX = opt('--prefix', 'sim-' + hostTag());
const CHECK = !args.includes('--no-check');

const ts = () => new Date().toTimeString().slice(0, 8) + '.' + String(new Date().getMilliseconds()).padStart(3, '0');
const log = (...a) => console.log(`[${ts()}]`, ...a);
const EVENTS = { red: 'SCORE_RED', r: 'SCORE_RED', blue: 'SCORE_BLUE', b: 'SCORE_BLUE', quyen: 'SCORE_QUYEN', q: 'SCORE_QUYEN', vonhac: 'SCORE_VONHAC', v: 'SCORE_VONHAC' };
const ev = (s) => { const e = EVENTS[String(s || '').toLowerCase()] || String(s || '').toUpperCase(); if (!/^SCORE_(RED|BLUE|QUYEN|VONHAC)$/.test(e)) throw new Error('Sự kiện không hợp lệ: ' + s); return e; };
const num = (s) => { const n = Number(s); return Number.isFinite(n) ? n : s; };

const judges = [];
const label = (j) => `GĐ#${judges.indexOf(j) + 1}${j.referrer ? `(ghế ${j.referrer})` : ''}`;

function attachLogs(j) {
  const s = j.socket;
  s.on('RES_MSG', (p) => {
    if (p?.type === 'APPROVE_CONNECT') log(`${label(j)} ✔ ĐƯỢC DUYỆT – ghế ${p.data?.referrer ?? 0}${Number(p.data?.referrer) ? '' : ' (chưa phân ghế: chưa chấm Quyền/Võ nhạc được)'}`);
    else if (p?.type === 'REJECT_CONNECT') log(`${label(j)} ✘ bị từ chối/tạm ngưng (${p.data?.register_status_code})`);
    else if (p?.type === 'REGISTER') log(`${label(j)} REGISTER → ${p.status} ${p.message}`);
    else if (p?.type === 'INIT') log(`${label(j)} kết nối OK (socket ${p.data?.socket_id})`);
    else log(`${label(j)} RES_MSG ${p?.status} ${p?.message}`);
    if (p?.type === 'APPROVE_CONNECT' && p.data?.token) j.getConfig();
  });
  s.on('GET_CONFIG', (p) => {
    const txt = `giải "${p?.data?.ten_giai_dau}", thời gian tính điểm ${p?.data?.thoi_gian_tinh_diem}ms, hệ điểm ${p?.data?.he_diem}, room ${p?.data?.room_id}`;
    if (j._lastCfg === txt) return; // server phát GET_CONFIG cho mọi máy → chỉ in khi thay đổi
    j._lastCfg = txt;
    log(`${label(j)} GET_CONFIG: ${txt}`);
  });
  s.on('INFO_REF', (p) => log(`${label(j)} INFO_REF: vị trí ${p?.data?.referrer}`));
  s.on('DK_INFO', (p) => log(`${label(j)} DK_INFO: ${p?.data?.match_no || ''} ${p?.data?.red?.name || ''} vs ${p?.data?.blue?.name || ''} ${p?.data?.round || ''}`));
  s.on('QUYEN_INFO', (p) => log(`${label(j)} QUYEN_INFO: ${p?.data?.match_name || ''} – ${p?.data?.team_name || ''}`));
  s.on('RES_ROOM_ADMIN', (p) => {
    if (ROOM) return;
    const admin = Object.values(p?.data?.ls_conn || {}).find((c) => c?.register_status_code === 'ADMIN' && c.room_id);
    if (admin) { ROOM = admin.room_id; log(`Tìm thấy phòng của bảng điểm: ${ROOM}`); }
  });
  s.on('disconnect', (r) => log(`${label(j)} mất kết nối (${r})`));
}

async function bringUp(j, { reconnect = false } = {}) {
  if (reconnect) { j.close(); await new Promise((r) => setTimeout(r, 200)); j.token = null; j.referrer = 0; }
  await j.connect();
  attachLogs(j);
  if (CHECK) await check(j);
  if (!ROOM) await new Promise((r) => setTimeout(r, 500));
  if (ROOM) { j.register(ROOM, { wait: false }); }
  else log(`${label(j)} chưa biết mã phòng – mở màn Kết nối trên app rồi gõ: register all (hoặc chạy lại với --room)`);
}

async function check(j) {
  try {
    const r = await j.checkActive();
    const d = r.body?.data || {};
    log(`${label(j)} check-active: active=${d.active} seat_granted=${d.seat_granted} ${d.phones_in_use ?? '?'}/${d.max_phones ?? '∞'} điện thoại${d.message ? ' – ' + d.message : ''}`);
    if (d.seat_granted === false) log(`${label(j)} ⚠ app mobile thật sẽ CHẶN màn chấm điểm (không được cấp chỗ / license không hợp lệ)`);
  } catch (e) { log(`${label(j)} check-active lỗi: ${e.message}`); }
}

const pick = (s) => {
  if (s === 'all') return judges;
  const j = judges[Number(s) - 1];
  if (!j) throw new Error(`Không có giám định #${s} (1..${judges.length})`);
  return [j];
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function scoreList(list, e, p, gap = 30) {
  for (const j of list) {
    if (!j.connected) { log(`${label(j)} chưa kết nối – bỏ qua`); continue; }
    if (!j.token) log(`${label(j)} (chưa được duyệt – server sẽ bỏ qua)`);
    j.score(e, p);
    log(`${label(j)} → ${e} ${p}`);
    if (gap) await sleep(gap);
  }
}

function status() {
  const rows = judges.map((j, i) => ({
    '#': i + 1, device_id: j.deviceId, socket: j.connected ? 'ON' : 'OFF', trạng_thái: j.status, ghế: j.referrer || '-', token: j.token ? 'có' : '-',
    license: j.license ? `${j.license.active ? 'active' : 'INACTIVE'}/${j.license.seat_granted ? 'có chỗ' : 'KHÔNG chỗ'}` : '-',
  }));
  console.table(rows);
  log(`Phòng: ${ROOM || '(chưa biết)'} · Server: ${URL_}`);
}

const HELP = `Lệnh: score <i> <EVENT> <điểm> | all <EVENT> <điểm> [gap] | some <i,j> <EVENT> <điểm> | each <EVENT> <đ1> <đ2>… |
      status | reconnect <i|all> | drop <i> | register <i|all> | check <i|all> | config <i> | raw <i> <EVENT> <json> | help | quit
      EVENT: SCORE_RED|SCORE_BLUE|SCORE_QUYEN|SCORE_VONHAC (hoặc red|blue|quyen|vonhac)`;

async function handle(line) {
  const [cmd, ...a] = line.trim().split(/\s+/);
  switch ((cmd || '').toLowerCase()) {
    case '': return;
    case 'help': case 'h': case '?': console.log(HELP); return;
    case 'quit': case 'exit': case 'q':
      judges.forEach((j) => j.close()); log('Đã đóng tất cả giám định.'); process.exit(0); return;
    case 'status': case 's': status(); return;
    case 'score': return scoreList(pick(a[0]), ev(a[1]), num(a[2]), 0);
    case 'all': return scoreList(judges.filter((j) => j.token), ev(a[0]), num(a[1]), Number(a[2] ?? 30));
    case 'some': return scoreList(a[0].split(',').map((x) => pick(x)[0]), ev(a[1]), num(a[2]));
    case 'each': { const e = ev(a[0]); for (let k = 0; k < judges.length && k < a.length - 1; k++) await scoreList([judges[k]], e, num(a[k + 1]), 20); return; }
    case 'reconnect': for (const j of pick(a[0])) { log(`${label(j)} kết nối lại…`); await bringUp(j, { reconnect: true }); } return;
    case 'drop': for (const j of pick(a[0])) { j.drop(); log(`${label(j)} giả lập mất mạng`); } return;
    case 'register':
      if (!ROOM) { log('Chưa có mã phòng: dùng --room hoặc mở màn Kết nối trên app'); return; }
      for (const j of pick(a[0] || 'all')) j.register(ROOM, { wait: false });
      return;
    case 'check': for (const j of pick(a[0] || 'all')) await check(j); return;
    case 'config': for (const j of pick(a[0] || '1')) j.getConfig(); return;
    case 'raw': { const j = pick(a[0])[0]; const payload = a.slice(2).join(' '); j.socket.emit(a[1], payload ? JSON.parse(payload) : undefined); log(`${label(j)} → ${a[1]} ${payload}`); return; }
    default: console.log('Lệnh không hợp lệ. ' + HELP);
  }
}

log(`Server ${URL_} · ${N} giám định · phòng ${ROOM || '(tự tìm)'} · check-active ${CHECK ? 'BẬT' : 'TẮT'}`);
for (let i = 1; i <= N; i++) {
  const j = new JudgeSim(URL_, { deviceId: `${PREFIX}-${i}`, deviceName: `Giả lập GĐ ${i}` });
  judges.push(j);
  try { await bringUp(j); } catch (e) { log(`GĐ#${i} không kết nối được: ${e.message}`); }
}
log('Sẵn sàng. Duyệt + phân ghế trên màn "Kết nối" của app, rồi gõ lệnh (help để xem).');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'judges> ' });
rl.prompt();
rl.on('line', async (line) => { try { await handle(line); } catch (e) { console.log('Lỗi: ' + e.message); } rl.prompt(); });
rl.on('close', () => { judges.forEach((j) => j.close()); process.exit(0); });
