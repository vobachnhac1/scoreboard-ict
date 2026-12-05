const crypto = require('crypto');

/**
 * Mã phòng 6 số để giám định nhập tay khi không quét được QR (Figma app giám định bước 2B).
 *
 * - Một mã cho mỗi phòng, giữ nguyên tới khi hết hạn (bảng điểm và màn F1 cùng gọi get-qr-active,
 *   đổi mã mỗi lần gọi thì mã đang hiện trên F1 sẽ sai).
 * - Đổi mã khi hết hạn hoặc khi tạo lại phòng.
 * - Nội dung trả về giống mã QR (có key_license) nên chặn đoán mò: tối đa 5 lần sai / 5 phút mỗi IP.
 */
const CODE_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_FAILS = 5;
const FAIL_WINDOW_MS = 5 * 60 * 1000;

const byRoom = new Map(); // room_id -> { code, payload, expiresAt }
const fails = new Map(); // ip -> [timestamps]

const newCode = () => {
  const used = new Set([...byRoom.values()].map((r) => r.code));
  let code;
  do {
    code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  } while (used.has(code));
  return code;
};

/** Lấy (hoặc tạo) mã của phòng; payload là nội dung giống mã QR, cập nhật mỗi lần gọi */
const issue = (roomId, payload) => {
  const now = Date.now();
  const cur = byRoom.get(roomId);
  if (cur && cur.expiresAt > now) {
    cur.payload = payload;
    return cur.code;
  }
  const code = newCode();
  byRoom.set(roomId, { code, payload, expiresAt: now + CODE_TTL_MS });
  return code;
};

/** Bỏ mã cũ của phòng (khi tạo lại phòng) */
const revoke = (roomId) => byRoom.delete(roomId);

const recentFails = (ip) => {
  const now = Date.now();
  const list = (fails.get(ip) || []).filter((t) => now - t < FAIL_WINDOW_MS);
  fails.set(ip, list);
  return list;
};

/**
 * Kiểm tra mã. Trả { ok: true, payload } | { ok: false, reason: 'LOCKED' | 'INVALID', retry_after_sec? }
 */
const verify = (rawCode, ip) => {
  const ipKey = ip || 'unknown';
  const list = recentFails(ipKey);
  if (list.length >= MAX_FAILS) {
    return { ok: false, reason: 'LOCKED', retry_after_sec: Math.ceil((FAIL_WINDOW_MS - (Date.now() - list[0])) / 1000) };
  }
  const code = String(rawCode || '').replace(/\D/g, '');
  const now = Date.now();
  for (const entry of byRoom.values()) {
    if (entry.code === code && entry.expiresAt > now) {
      fails.delete(ipKey);
      return { ok: true, payload: entry.payload };
    }
  }
  list.push(now);
  fails.set(ipKey, list);
  return { ok: false, reason: 'INVALID', attempts_left: Math.max(0, MAX_FAILS - list.length) };
};

module.exports = { issue, revoke, verify };
