// Đăng ký giải trực tuyến (backend): giải/nội dung → tài khoản đơn vị + mã mời → VĐV (số định danh mã hoá) → đăng ký
// (mọi mã lỗi) → đồng ý dữ liệu → lệ phí → nộp/duyệt → bốc thăm (so khớp bộ tạo sơ đồ desktop) → gói nạp → thiết bị
// → kết quả từ bản sao lưu (SQLite thật qua đường upload sao lưu) → công khai → kết thúc giải → phân quyền chéo.
// Hợp đồng: 2026-quanly-banquyen-be/docs/dang-ky-giai-truc-tuyen.md. Mỗi lần chạy tạo admin/khách/giải mới (tag riêng).
import crypto from 'node:crypto';
import { defineSuite } from '../lib/harness.mjs';
import { be, createAdminWithPool, login, runTag } from '../lib/be.mjs';
import { beSql } from '../lib/cloud-helpers.mjs';
import {
  completeBackup, expectCode, loadDesktopBracket, makeBackupSqlite, packageShaOk, setupCustomer, sha256, startBackup, waitImport,
} from '../lib/registration-helpers.mjs';

const MB = 1048576;
const randIp = () => `10.${crypto.randomInt(1, 250)}.${crypto.randomInt(1, 250)}.${crypto.randomInt(1, 250)}`;
const sqlq = (s) => String(s).replace(/'/g, "''");

export default defineSuite({ id: 'registration', area: '86-registration', title: 'Đăng ký giải trực tuyến · gói nạp · kết quả công khai (backend)' }, async (t) => {
  const S = t.state;
  const tag = runTag();
  S.tag = tag;
  const A = await createAdminWithPool(`r${tag}`);
  S.cA = await setupCustomer(A.admin, `a${tag}`);
  S.cB = await setupCustomer(A.admin, `b${tag}`);
  S.ip = randIp();
  S.gen = await loadDesktopBracket();

  const pt = () => ({ token: S.cA.pt });
  const ptB = () => ({ token: S.cB.pt });
  const redeem = (body, ip = S.ip) => be.post('/auth/unit/redeem', body, { headers: { 'X-Real-IP': ip } });
  const u = (k) => ({ token: S.units[k].token });
  S.units = {};

  const R = (m) => ({ area: '86-registration', ...m });
  const SEC = (m) => ({ area: '90-security', kind: 'error', ...m });

  // ═════════════ Giải & nội dung ═════════════

  t.test(R({ id: 'REG-01', title: 'BTC tạo giải → DRAFT, slug tự sinh, luật mặc định', priority: 'P0',
    steps: ['Khách hàng (USER) POST /portal/events { name, location, startsAt, endsAt }'], expected: '201; status DRAFT; slug từ tên; rules.maxEntriesPerAthlete=3; packageVersion=0; feeEnabled=false; resultsPublic=true' }), async (c) => {
    const r = await be.post('/portal/events', { name: `Giải Vovinam E2E ${tag}`, location: 'Nhà thi đấu Q1', startsAt: '2026-12-20', endsAt: '2026-12-22' }, pt());
    c.eq(r.status, 201, 'HTTP');
    const e = r.body;
    c.eq(e.status, 'DRAFT', 'status');
    c.check(/^giai-vovinam-e2e-/.test(e.slug), `slug ${e.slug}`);
    c.eq(e.rules?.maxEntriesPerAthlete, 3, 'rules');
    c.eq(e.packageVersion, 0, 'packageVersion');
    c.eq(e.feeEnabled, false, 'feeEnabled');
    c.eq(e.resultsPublic, true, 'resultsPublic');
    c.eq(e.startsAt, '2026-12-20', 'startsAt');
    S.E = e;
    const list = await be.get('/portal/events', pt());
    c.check(list.body.items.some((x) => x.id === e.id && x.counts), 'danh sách giải');
  });

  t.test(R({ id: 'REG-02', title: 'Tạo giải sai dữ liệu → 400; slug trùng → 409', kind: 'error',
    expected: 'Thiếu tên 400; ngày kết thúc < bắt đầu 400; slug trùng 409' }), async (c) => {
    c.eq((await be.post('/portal/events', { location: 'x' }, pt())).status, 400, 'thiếu tên');
    c.eq((await be.post('/portal/events', { name: 'Giải lỗi ngày', startsAt: '2026-12-20', endsAt: '2026-12-01' }, pt())).status, 400, 'ngày');
    c.eq((await be.post('/portal/events', { name: 'Giải trùng slug', slug: S.E.slug }, pt())).status, 409, 'slug trùng');
    c.eq((await be.post('/portal/events', { name: 'Giải field lạ', customerId: crypto.randomUUID() }, pt())).status, 400, 'không nhận customerId từ client');
    // Giải phụ cho phần công khai: 1 giải DRAFT, 1 giải ẩn kết quả
    S.Edraft = (await be.post('/portal/events', { name: `Giải nháp ${tag}` }, pt())).body;
    S.Ehidden = (await be.post('/portal/events', { name: `Giải ẩn ${tag}`, resultsPublic: false }, pt())).body;
    c.eq((await be.post(`/portal/events/${S.Ehidden.id}/open`, undefined, pt())).status, 200, 'mở giải ẩn');
  });

  t.test(R({ id: 'REG-03', title: 'Sửa giải: số sân, luật số nội dung/VĐV, thông tin lệ phí', priority: 'P1',
    steps: ['PATCH /portal/events/:id { courts: 2, rules.maxEntriesPerAthlete: 2, feeMode, feeAmount, feeBank }'], expected: 'Lưu đúng; feeEnabled vẫn false' }), async (c) => {
    const r = await be.patch(`/portal/events/${S.E.id}`, {
      courts: 2, rules: { maxEntriesPerAthlete: 2 }, feeMode: 'PER_ATHLETE', feeAmount: 150000,
      feeBank: { bankBin: '970436', accountNo: '0123456789', accountName: 'BTC GIAI E2E' },
    }, pt());
    c.eq(r.status, 200, 'HTTP');
    c.eq(r.body.courts, 2, 'courts');
    c.eq(r.body.rules.maxEntriesPerAthlete, 2, 'rules');
    c.eq(r.body.feeAmount, 150000, 'feeAmount');
    c.eq(r.body.feeBank?.accountNo, '0123456789', 'feeBank');
    c.eq(r.body.feeEnabled, false, 'feeEnabled');
    S.E = r.body;
  });

  t.test(R({ id: 'REG-04', title: 'Tạo nội dung DK/HC/Song luyện/Đơn luyện; cỡ đội mặc định theo loại', priority: 'P0',
    steps: ['POST /portal/events/:id/divisions × 4 (DK Nam 45kg sân 1, DK Nữ 42kg, SOL, DOL sân 2)'], expected: '201; SOL teamSize 2-2; DK 1-1; GET giải trả 4 nội dung entryCount=0' }), async (c) => {
    const mk = async (b) => { const r = await be.post(`/portal/events/${S.E.id}/divisions`, b, pt()); c.eq(r.status, 201, `tạo ${b.name}: ${JSON.stringify(r.body).slice(0, 120)}`); return r.body; };
    S.dDK = await mk({ kind: 'DK', name: 'Nam 45kg 12-16t', gender: 'M', birthYearFrom: 2010, birthYearTo: 2014, weightFrom: 42, weightTo: 45, maxPerUnit: 3, courtNo: 1, sortOrder: 1 });
    S.dDKF = await mk({ kind: 'DK', name: 'Nữ 42kg', gender: 'F', weightFrom: 39, weightTo: 42, courtNo: 1, sortOrder: 2 });
    S.dSOL = await mk({ kind: 'SOL', name: 'Song luyện 1', courtNo: 1, sortOrder: 3 });
    S.dDOL = await mk({ kind: 'DOL', name: 'Đơn luyện', courtNo: 2, sortOrder: 4 });
    c.eq(S.dSOL.teamSizeMin, 2, 'SOL min'); c.eq(S.dSOL.teamSizeMax, 2, 'SOL max');
    c.eq(S.dDK.teamSizeMax, 1, 'DK max'); c.eq(S.dDK.weightTo, 45, 'weightTo là số');
    c.eq(S.dSOL.gender, 'MIXED', 'gender mặc định');
    const g = await be.get(`/portal/events/${S.E.id}`, pt());
    c.eq(g.body.divisions.length, 4, 'số nội dung');
    c.check(g.body.divisions.every((d) => d.entryCount === 0 && d.status === 'OPEN'), 'entryCount/status');
  });

  t.test(R({ id: 'REG-05', title: 'Nội dung sai: loại lạ, sân vượt số sân, hạng cân ngược; chuyển trạng thái giải sai', kind: 'error',
    expected: '400 cho từng trường hợp; close khi DRAFT → 400 INVALID_STATUS' }), async (c) => {
    c.eq((await be.post(`/portal/events/${S.E.id}/divisions`, { kind: 'XX', name: 'Lạ' }, pt())).status, 400, 'kind');
    c.eq((await be.post(`/portal/events/${S.E.id}/divisions`, { kind: 'DOL', name: 'Sân 3', courtNo: 3 }, pt())).status, 400, 'courtNo > courts');
    expectCode(c, await be.post(`/portal/events/${S.E.id}/divisions`, { kind: 'DK', name: 'Ngược', weightFrom: 50, weightTo: 45 }, pt()), 'WEIGHT', 'hạng cân ngược');
    expectCode(c, await be.post(`/portal/events/${S.E.id}/close`, undefined, pt()), 'INVALID_STATUS', 'close khi DRAFT');
  });

  // ═════════════ Đơn vị & mã mời ═════════════

  t.test(R({ id: 'REG-10', title: 'Mời đơn vị theo tên → tài khoản UNIT + mã mời một lần (7 ngày); DB chỉ lưu hash', priority: 'P0',
    steps: ['POST /portal/events/:id/units { name, email, phone }', 'GET /portal/events/:id/units'],
    expected: 'account.username, inviteCode dạng XXXXX-XXXXX, hạn ≈ 7 ngày; danh sách không chứa mã; unit_accounts.invite_code_hash = sha256(mã chuẩn hoá)' }), async (c) => {
    const r = await be.post(`/portal/events/${S.E.id}/units`, { name: `CLB Quận 1 ${tag}`, email: `dv1-${tag}@test.local`, phone: '0909123456', contactName: 'Thầy Một' }, pt());
    c.eq(r.status, 201, `HTTP ${JSON.stringify(r.body).slice(0, 150)}`);
    const acc = r.body.account;
    c.check(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/.test(acc.inviteCode), `mã ${acc.inviteCode}`);
    const days = (new Date(acc.inviteExpiresAt) - Date.now()) / 86400000;
    c.check(days > 6.9 && days < 7.1, `hạn mã ${days}`);
    c.eq(r.body.eventUnit.status, 'INVITED', 'status');
    S.units.u1 = { eu: r.body.eventUnit, code: acc.inviteCode, username: acc.username, unit: r.body.eventUnit.unit };
    const list = await be.get(`/portal/events/${S.E.id}/units`, pt());
    const row = list.body.items.find((x) => x.id === r.body.eventUnit.id);
    c.check(row && row.account.redeemed === false && row.account.username === acc.username, 'danh sách đơn vị');
    c.check(!JSON.stringify(list.body).includes(acc.inviteCode), 'danh sách lộ mã mời');
    const h = beSql(`SELECT invite_code_hash FROM unit_accounts WHERE event_unit_id = '${r.body.eventUnit.id}'`);
    c.eq(h, sha256(acc.inviteCode.replace('-', '')), 'hash mã mời');
  });

  t.test(R({ id: 'REG-11', title: 'Tạo đơn vị riêng rồi mời theo unitId; đơn vị trùng tên / mời trùng → 409', kind: 'happy',
    expected: 'POST /portal/units 201; trùng tên 409; mời theo unitId 201; mời lại 409' }), async (c) => {
    const unit = await be.post('/portal/units', { name: `CLB Quận 7 ${tag}`, shortName: 'Q7', province: 'TP.HCM' }, pt());
    c.eq(unit.status, 201, 'tạo đơn vị');
    c.eq((await be.post('/portal/units', { name: `CLB Quận 7 ${tag}` }, pt())).status, 409, 'trùng tên');
    const r = await be.post(`/portal/events/${S.E.id}/units`, { unitId: unit.body.id }, pt());
    c.eq(r.status, 201, 'mời');
    c.eq((await be.post(`/portal/events/${S.E.id}/units`, { unitId: unit.body.id }, pt())).status, 409, 'mời trùng');
    S.units.u2 = { eu: r.body.eventUnit, code: r.body.account.inviteCode, username: r.body.account.username };
    const units = await be.get('/portal/units', pt());
    c.check(units.body.items.some((x) => x.id === unit.body.id), 'GET /portal/units');
    for (const k of ['u3', 'u4', 'u5']) {
      const x = await be.post(`/portal/events/${S.E.id}/units`, { name: `Đơn vị ${k} ${tag}` }, pt());
      c.eq(x.status, 201, `mời ${k}`);
      S.units[k] = { eu: x.body.eventUnit, code: x.body.account.inviteCode, username: x.body.account.username };
    }
  });

  t.test(R({ id: 'REG-12', title: 'Đổi mã mời: sai mã → INVITE_INVALID; đúng → phiên UNIT; dùng lại → INVITE_INVALID', priority: 'P0',
    steps: ['POST /auth/unit/redeem { code sai }', '… { code đúng, username, password }', 'Gửi lại mã đã dùng'],
    expected: '400 INVITE_INVALID · 200 { access_token, user.role=UNIT } · 400 INVITE_INVALID' }), async (c) => {
    expectCode(c, await redeem({ code: 'ZZZZZ-ZZZZZ', password: 'DonVi@12345' }), 'INVITE_INVALID', 'mã sai');
    const u1 = S.units.u1;
    u1.username = `dv1-${tag}`;
    const r = await redeem({ code: u1.code.toLowerCase(), username: u1.username, password: 'DonVi@12345' });
    c.eq(r.status, 200, `HTTP ${JSON.stringify(r.body).slice(0, 150)}`);
    c.eq(r.body.user?.role, 'UNIT', 'role');
    c.eq(r.body.user?.username, u1.username, 'username tự chọn');
    u1.token = r.body.access_token;
    expectCode(c, await redeem({ code: u1.code, password: 'DonVi@12345' }), 'INVITE_INVALID', 'dùng lại');
    const r2 = await redeem({ code: S.units.u2.code, password: 'DonVi2@12345' });
    c.eq(r2.status, 200, 'đơn vị 2 (giữ username cấp sẵn)');
    c.eq(r2.body.user.username, S.units.u2.username, 'username cấp sẵn');
    S.units.u2.token = r2.body.access_token;
    const list = await be.get(`/portal/events/${S.E.id}/units`, pt());
    const row = list.body.items.find((x) => x.id === u1.eu.id);
    c.check(row.account.redeemed && row.status === 'DRAFT', `sau khi đổi mã: ${row.status}`);
  });

  t.test(R({ id: 'REG-13', title: 'Mã mời hết hạn → INVITE_INVALID', kind: 'error', priority: 'P1',
    steps: ['Đặt invite_expires_at về quá khứ (DB)', 'POST /auth/unit/redeem'], expected: '400 INVITE_INVALID' }), async (c) => {
    beSql(`UPDATE unit_accounts SET invite_expires_at = now() - interval '1 hour' WHERE event_unit_id = '${S.units.u3.eu.id}'`);
    expectCode(c, await redeem({ code: S.units.u3.code, password: 'DonVi3@12345' }), 'INVITE_INVALID', 'hết hạn');
  });

  t.test(R({ id: 'REG-14', title: 'Gửi lại mã mời → mã cũ hết hiệu lực, mã mới dùng được', priority: 'P1',
    steps: ['POST /portal/event-units/:id/resend-invite', 'Redeem mã cũ', 'Redeem mã mới'], expected: 'Mã cũ 400 INVITE_INVALID; mã mới 200' }), async (c) => {
    const r = await be.post(`/portal/event-units/${S.units.u3.eu.id}/resend-invite`, undefined, pt());
    c.eq(r.status, 200, 'resend');
    c.check(r.body.account.inviteCode !== S.units.u3.code, 'mã mới khác mã cũ');
    expectCode(c, await redeem({ code: S.units.u3.code, password: 'DonVi3@12345' }), 'INVITE_INVALID', 'mã cũ');
    const ok = await redeem({ code: r.body.account.inviteCode, password: 'DonVi3@12345' });
    c.eq(ok.status, 200, 'mã mới');
    S.units.u3.token = ok.body.access_token;
  });

  t.test(R({ id: 'REG-15', title: 'Đơn vị đăng nhập lại bằng /auth/login; /unit/me đủ trường; giải DRAFT → chưa cho đăng ký', priority: 'P0',
    expected: 'login 200 role UNIT; me: event/unit/eventUnit/divisions(4)/consentRequired/termsVersion/fee=null/registrationOpen=false; tạo VĐV → 400 REG_CLOSED' }), async (c) => {
    const tok = await login(S.units.u1.username, 'DonVi@12345');
    S.units.u1.token = tok;
    const me = await be.get('/unit/me', { token: tok });
    c.eq(me.status, 200, 'me');
    c.eq(me.body.event?.id, S.E.id, 'event');
    c.eq(me.body.unit?.name, `CLB Quận 1 ${tag}`, 'unit');
    c.eq(me.body.eventUnit?.status, 'DRAFT', 'eventUnit');
    c.eq(me.body.divisions?.length, 4, 'divisions');
    c.eq(me.body.consentRequired, true, 'consentRequired');
    c.check(me.body.termsVersion, 'termsVersion');
    c.eq(me.body.fee, null, 'fee khi tắt thu phí');
    c.eq(me.body.registrationOpen, false, 'registrationOpen khi DRAFT');
    expectCode(c, await be.post('/unit/athletes', { fullName: 'Thử', gender: 'M', birthDate: '2012-01-01' }, u('u1')), 'REG_CLOSED', 'DRAFT');
  });

  t.test(SEC({ id: 'REG-16', title: 'Giới hạn tần suất đổi mã mời: quá 10 lần sai/IP → 429; IP khác không bị ảnh hưởng', priority: 'P0',
    steps: ['Gửi 10 mã sai từ 1 IP', 'Lần 11'], expected: '10 lần 400 INVITE_INVALID, lần 11 → 429 RATE_LIMITED; IP khác vẫn 400' }), async (c) => {
    const ip = randIp();
    for (let i = 0; i < 10; i++) c.eq((await redeem({ code: `SAI${i}-ABCDE`, password: 'Abcd@12345' }, ip)).status, 400, `lần ${i + 1}`);
    const r = await redeem({ code: 'SAI99-ABCDE', password: 'Abcd@12345' }, ip);
    c.eq(r.status, 429, 'lần 11');
    c.eq(r.body?.code, 'RATE_LIMITED', 'code');
    c.eq((await redeem({ code: 'SAI99-ABCDE', password: 'Abcd@12345' }, randIp())).status, 400, 'IP khác');
  });

  t.test(R({ id: 'REG-17', title: 'Mở đăng ký (DRAFT→OPEN) → đơn vị nhập được VĐV', priority: 'P0',
    expected: 'open 200 status OPEN; me.registrationOpen=true' }), async (c) => {
    const r = await be.post(`/portal/events/${S.E.id}/open`, undefined, pt());
    c.eq(r.status, 200, 'open');
    c.eq(r.body.status, 'OPEN', 'status');
    c.eq((await be.get('/unit/me', u('u1'))).body.registrationOpen, true, 'registrationOpen');
  });

  // ═════════════ VĐV ═════════════

  t.test(R({ id: 'REG-20', title: 'Nhập VĐV có số định danh → API chỉ trả 4 số cuối', priority: 'P0',
    steps: ['POST /unit/athletes { …, idNumber }', 'POST /unit/athletes/bulk', 'GET /unit/athletes'],
    expected: 'idNumberLast4="5678"; không có idNumber/idNumberEnc trong phản hồi' }), async (c) => {
    const a1 = await be.post('/unit/athletes', { fullName: 'Nguyễn Văn An', gender: 'M', birthDate: '2012-03-04', weightKg: 44, belt: 'Lam đai', idNumber: '079212345678' }, u('u1'));
    c.eq(a1.status, 201, `HTTP ${JSON.stringify(a1.body).slice(0, 150)}`);
    c.eq(a1.body.idNumberLast4, '5678', 'last4');
    c.check(!('idNumber' in a1.body) && !('idNumberEnc' in a1.body), 'lộ trường số định danh');
    const bulk = await be.post('/unit/athletes/bulk', { athletes: [
      { fullName: 'Trần Bình', gender: 'M', birthDate: '2011-05-06', weightKg: 43.5 },
      { fullName: 'Lê Cường', gender: 'M', birthDate: '2013-01-01', weightKg: 45 },
      { fullName: 'Phạm Duy', gender: 'M', birthDate: '2012-02-02', weightKg: 44 },
      { fullName: 'Võ Thị Em', gender: 'F', birthDate: '2012-07-07', weightKg: 41 },
      { fullName: 'Hồ Gia Huy', gender: 'M', birthDate: '2005-01-01', weightKg: 44 },
      { fullName: 'Đỗ Khang', gender: 'M', birthDate: '2012-01-01' },
      { fullName: 'Mai Lâm', gender: 'M', birthDate: '2012-01-01', weightKg: 42 },
    ] }, u('u1'));
    c.eq(bulk.status, 201, 'bulk');
    c.eq(bulk.body.items.length, 7, 'bulk count');
    const [a2, a3, a4, a5, a6, a7, a8] = bulk.body.items;
    S.a = { a1: a1.body, a2, a3, a4, a5, a6, a7, a8 };
    const list = await be.get('/unit/athletes', u('u1'));
    c.eq(list.body.items.length, 8, 'GET athletes');
    c.check(!JSON.stringify(list.body).includes('079212345678'), 'danh sách lộ số định danh');
    c.eq(list.body.items.find((x) => x.id === a1.body.id).idNumberLast4, '5678', 'last4 trong danh sách');
  });

  t.test(SEC({ id: 'REG-21', title: 'DB không chứa số định danh dạng rõ (AES-256-GCM)', priority: 'P0',
    steps: ['Đọc bảng athletes trong Postgres'], expected: 'id_number_enc dạng v1:iv:tag:ct, không chứa số gốc; không cột nào chứa số gốc' }), async (c) => {
    const enc = beSql(`SELECT id_number_enc FROM athletes WHERE id = '${S.a.a1.id}'`);
    c.check(/^v1:[^:]+:[^:]+:[^:]+$/.test(enc), `định dạng ${enc.slice(0, 20)}`);
    c.check(!enc.includes('079212345678'), 'enc chứa số gốc');
    const row = beSql(`SELECT row_to_json(a)::text FROM athletes a WHERE id = '${S.a.a1.id}'`);
    c.check(!row.includes('079212345678'), 'dòng athletes chứa số gốc');
    const enc2 = beSql(`SELECT id_number_enc FROM athletes WHERE id = '${S.a.a1.id}'`);
    c.eq(enc2, enc, 'đọc lại ổn định');
  });

  t.test(R({ id: 'REG-22', title: 'Nhập VĐV sai dữ liệu → 400, cả lô không lưu', kind: 'error',
    expected: 'giới tính lạ / thiếu ngày sinh / số định danh có ký tự lạ → 400; số VĐV không đổi' }), async (c) => {
    c.eq((await be.post('/unit/athletes/bulk', { athletes: [{ fullName: 'Hợp lệ', gender: 'M', birthDate: '2012-01-01' }, { fullName: 'Sai', gender: 'X', birthDate: '2012-01-01' }] }, u('u1'))).status, 400, 'bulk 1 dòng lỗi');
    c.eq((await be.post('/unit/athletes', { fullName: 'Thiếu ngày sinh', gender: 'M' }, u('u1'))).status, 400, 'thiếu ngày sinh');
    c.eq((await be.post('/unit/athletes', { fullName: 'Định danh lạ', gender: 'M', birthDate: '2012-01-01', idNumber: '12 34;--' }, u('u1'))).status, 400, 'idNumber lạ');
    c.eq((await be.get('/unit/athletes', u('u1'))).body.items.length, 8, 'số VĐV không đổi');
  });

  t.test(R({ id: 'REG-23', title: 'Sửa VĐV (cân, số định danh) và xoá VĐV chưa đăng ký', expected: 'PATCH 200 last4 mới; DELETE 200' }), async (c) => {
    const p = await be.patch(`/unit/athletes/${S.a.a8.id}`, { weightKg: 46, idNumber: 'B1234567' }, u('u1'));
    c.eq(p.status, 200, 'PATCH');
    c.eq(p.body.weightKg, 46, 'weightKg');
    c.eq(p.body.idNumberLast4, '4567', 'last4');
    const tmp = await be.post('/unit/athletes', { fullName: 'Xoá Tạm', gender: 'M', birthDate: '2012-01-01' }, u('u1'));
    c.eq((await be.del(`/unit/athletes/${tmp.body.id}`, u('u1'))).status, 200, 'DELETE');
    c.eq((await be.del(`/unit/athletes/${tmp.body.id}`, u('u1'))).status, 404, 'xoá lại');
  });

  t.test(R({ id: 'REG-24', title: 'Ảnh VĐV: URL tải lên ký sẵn → PUT MinIO → URL xem; vượt hạn mức 500 MB → QUOTA_EXCEEDED', priority: 'P1',
    steps: ['POST /unit/athletes/:id/photo-upload-url', 'PUT ảnh', 'GET /unit/athletes/:id/photo-url', 'Xin 600 MB', 'Giữ chỗ 300 MB + xin thêm 300 MB'],
    expected: 'PUT 200; tải lại đúng nội dung; 400 QUOTA_EXCEEDED; contentType lạ 400' }), async (c) => {
    const img = crypto.randomBytes(2048);
    const up = await be.post(`/unit/athletes/${S.a.a1.id}/photo-upload-url`, { sizeBytes: img.length, contentType: 'image/jpeg' }, u('u1'));
    c.eq(up.status, 201, `upload-url ${JSON.stringify(up.body).slice(0, 120)}`);
    c.eq((await fetch(up.body.uploadUrl, { method: 'PUT', headers: up.body.uploadHeaders, body: img })).status, 200, 'PUT');
    const view = await be.get(`/unit/athletes/${S.a.a1.id}/photo-url`, u('u1'));
    c.eq(view.status, 200, 'photo-url');
    const got = Buffer.from(await (await fetch(view.body.url)).arrayBuffer());
    c.check(got.equals(img), 'nội dung ảnh');
    expectCode(c, await be.post(`/unit/athletes/${S.a.a2.id}/photo-upload-url`, { sizeBytes: 600 * MB, contentType: 'image/png' }, u('u1')), 'QUOTA_EXCEEDED', '600 MB');
    c.eq((await be.post(`/unit/athletes/${S.a.a2.id}/photo-upload-url`, { sizeBytes: 300 * MB, contentType: 'image/png' }, u('u1'))).status, 201, 'giữ chỗ 300 MB');
    expectCode(c, await be.post(`/unit/athletes/${S.a.a3.id}/photo-upload-url`, { sizeBytes: 300 * MB, contentType: 'image/png' }, u('u1')), 'QUOTA_EXCEEDED', 'cộng dồn 600 MB');
    c.eq((await be.post(`/unit/athletes/${S.a.a2.id}/photo-upload-url`, { sizeBytes: 1000, contentType: 'image/png' }, u('u1'))).status, 201, 'thay ảnh nhỏ (trả chỗ)');
    c.eq((await be.post(`/unit/athletes/${S.a.a3.id}/photo-upload-url`, { sizeBytes: 1000, contentType: 'application/pdf' }, u('u1'))).status, 400, 'contentType lạ');
    c.eq((await be.get(`/unit/athletes/${S.a.a4.id}/photo-url`, u('u1'))).status, 404, 'chưa có ảnh');
  });

  // ═════════════ Đăng ký nội dung: từng mã lỗi ═════════════

  const entry = (k, divisionId, athleteIds) => be.post('/unit/entries', { divisionId, athleteIds }, u(k));

  t.test(R({ id: 'REG-30', title: 'Đăng ký hợp lệ: 3 VĐV vào DK Nam 45kg (cận trên 45 tính vào hạng)', priority: 'P0',
    expected: '201 × 3; GET /unit/entries trả 3 suất kèm VĐV' }), async (c) => {
    S.e = {};
    for (const k of ['a1', 'a2', 'a3']) {
      const r = await entry('u1', S.dDK.id, [S.a[k].id]);
      c.eq(r.status, 201, `${k}: ${JSON.stringify(r.body).slice(0, 150)}`);
      S.e[`dk_${k}`] = r.body.id;
    }
    const list = await be.get('/unit/entries', u('u1'));
    c.eq(list.body.items.length, 3, 'số suất');
    c.check(list.body.items[0].athletes[0].fullName, 'kèm VĐV');
  });

  t.test(R({ id: 'REG-31', title: 'Sai giới tính → GENDER', kind: 'error', priority: 'P0' }), async (c) => {
    expectCode(c, await entry('u1', S.dDK.id, [S.a.a5.id]), 'GENDER');
  });

  t.test(R({ id: 'REG-32', title: 'Ngoài độ tuổi (năm sinh 2005, nội dung 2010-2014) → AGE', kind: 'error', priority: 'P0' }), async (c) => {
    expectCode(c, await entry('u1', S.dDK.id, [S.a.a6.id]), 'AGE');
  });

  t.test(R({ id: 'REG-33', title: 'Hạng cân: thiếu cân / đúng cận dưới 42 (không tính) / 46 > 45 → WEIGHT', kind: 'error', priority: 'P0' }), async (c) => {
    expectCode(c, await entry('u1', S.dDK.id, [S.a.a7.id]), 'WEIGHT', 'thiếu cân');
    expectCode(c, await entry('u1', S.dDK.id, [S.a.a8.id]), 'WEIGHT', '46kg');
    const tmp = await be.post('/unit/athletes', { fullName: 'Cận Dưới', gender: 'M', birthDate: '2012-01-01', weightKg: 42 }, u('u1'));
    expectCode(c, await entry('u1', S.dDK.id, [tmp.body.id]), 'WEIGHT', 'đúng 42kg (cận dưới không tính)');
    await be.del(`/unit/athletes/${tmp.body.id}`, u('u1'));
  });

  t.test(R({ id: 'REG-34', title: 'Sai số người: Song luyện 1 người / DK 2 người → TEAM_SIZE', kind: 'error', priority: 'P1' }), async (c) => {
    expectCode(c, await entry('u1', S.dSOL.id, [S.a.a1.id]), 'TEAM_SIZE', 'SOL 1 người');
    expectCode(c, await entry('u1', S.dDK.id, [S.a.a4.id, S.a.a1.id]), 'TEAM_SIZE', 'DK 2 người');
  });

  t.test(R({ id: 'REG-35', title: 'VĐV đã có trong nội dung / chọn 1 VĐV 2 lần → DUPLICATE', kind: 'error', priority: 'P0' }), async (c) => {
    expectCode(c, await entry('u1', S.dDK.id, [S.a.a1.id]), 'DUPLICATE', 'đăng ký lại');
    expectCode(c, await entry('u1', S.dSOL.id, [S.a.a2.id, S.a.a2.id]), 'DUPLICATE', 'trùng trong đội');
  });

  t.test(R({ id: 'REG-36', title: 'Vượt số suất/đơn vị (tối đa 3) → MAX_PER_UNIT', kind: 'error', priority: 'P1' }), async (c) => {
    expectCode(c, await entry('u1', S.dDK.id, [S.a.a4.id]), 'MAX_PER_UNIT');
  });

  t.test(R({ id: 'REG-37', title: 'VĐV vượt số nội dung (luật giải = 2) → MAX_ENTRIES_PER_ATHLETE', kind: 'error', priority: 'P1',
    steps: ['An + Em vào Song luyện (An có 2 nội dung)', 'An vào Đơn luyện'], expected: 'SOL 201; DOL 400 MAX_ENTRIES_PER_ATHLETE' }), async (c) => {
    const sol = await entry('u1', S.dSOL.id, [S.a.a1.id, S.a.a5.id]);
    c.eq(sol.status, 201, `SOL ${JSON.stringify(sol.body).slice(0, 120)}`);
    S.e.sol_u1 = sol.body.id;
    expectCode(c, await entry('u1', S.dDOL.id, [S.a.a1.id]), 'MAX_ENTRIES_PER_ATHLETE');
  });

  t.test(R({ id: 'REG-38', title: 'Nội dung đã khoá → DIVISION_LOCKED; mở khoá lại đăng ký được', kind: 'error', priority: 'P1' }), async (c) => {
    c.eq((await be.post(`/portal/divisions/${S.dDOL.id}/lock`, undefined, pt())).body.status, 'LOCKED', 'lock');
    expectCode(c, await entry('u1', S.dDOL.id, [S.a.a4.id]), 'DIVISION_LOCKED');
    c.eq((await be.post(`/portal/divisions/${S.dDOL.id}/unlock`, undefined, pt())).body.status, 'OPEN', 'unlock');
    const r = await entry('u1', S.dDOL.id, [S.a.a4.id]);
    c.eq(r.status, 201, 'sau khi mở khoá');
    S.e.dol_u1 = r.body.id;
    const f = await entry('u1', S.dDKF.id, [S.a.a5.id]);
    c.eq(f.status, 201, 'Nữ 42kg');
  });

  t.test(R({ id: 'REG-39', title: 'Hết hạn đăng ký (reg_close_at quá khứ) → REG_CLOSED; bỏ hạn → đăng ký lại được', kind: 'error', priority: 'P0' }), async (c) => {
    await be.patch(`/portal/events/${S.E.id}`, { regCloseAt: new Date(Date.now() - 60000).toISOString() }, pt());
    expectCode(c, await entry('u1', S.dDKF.id, [S.a.a5.id]), 'REG_CLOSED', 'đã đóng');
    c.eq((await be.get('/unit/me', u('u1'))).body.registrationOpen, false, 'registrationOpen');
    await be.patch(`/portal/events/${S.E.id}`, { regOpenAt: new Date(Date.now() + 3600000).toISOString(), regCloseAt: null }, pt());
    expectCode(c, await entry('u1', S.dDKF.id, [S.a.a5.id]), 'REG_CLOSED', 'chưa mở');
    await be.patch(`/portal/events/${S.E.id}`, { regOpenAt: null }, pt());
    expectCode(c, await entry('u1', S.dDKF.id, [S.a.a5.id]), 'DUPLICATE', 'mở lại → kiểm tra tiếp các luật');
  });

  t.test(R({ id: 'REG-40', title: 'Đơn vị 2, 3 đăng ký (VĐV trùng họ tên + ngày sinh với đơn vị 1)', priority: 'P1',
    expected: 'Các suất 201; dùng VĐV của đơn vị khác → 404' }), async (c) => {
    const b = await be.post('/unit/athletes/bulk', { athletes: [
      { fullName: 'Ngô Tuấn', gender: 'M', birthDate: '2012-09-09', weightKg: 44 },
      { fullName: 'Đặng Phúc', gender: 'M', birthDate: '2011-10-10', weightKg: 42.5 },
      { fullName: 'NGUYỄN  văn An', gender: 'M', birthDate: '2012-03-04', weightKg: 44.5 },
      { fullName: 'Lý Mai', gender: 'F', birthDate: '2013-11-11', weightKg: 40 },
    ] }, u('u2'));
    c.eq(b.status, 201, 'VĐV đơn vị 2');
    const [b1, b2, b3, b4] = b.body.items;
    S.b = { b1, b2, b3, b4 };
    for (const [k, x] of Object.entries({ b1, b2, b3 })) {
      const r = await entry('u2', S.dDK.id, [x.id]);
      c.eq(r.status, 201, `DK ${k}`);
      S.e[`dk_${k}`] = r.body.id;
    }
    const sol = await entry('u2', S.dSOL.id, [b4.id, b1.id]);
    c.eq(sol.status, 201, 'SOL');
    S.e.sol_u2 = sol.body.id;
    c.eq((await entry('u2', S.dDKF.id, [b4.id])).status, 201, 'Nữ 42kg');
    c.eq((await entry('u2', S.dDK.id, [S.a.a4.id])).status, 404, 'VĐV của đơn vị khác');
    const c1 = await be.post('/unit/athletes', { fullName: 'Trịnh Cao', gender: 'M', birthDate: '2012-12-12', weightKg: 44 }, u('u3'));
    c.eq((await entry('u3', S.dDK.id, [c1.body.id])).status, 201, 'đơn vị 3 (sẽ không được duyệt)');
  });

  // ═════════════ Đồng ý dữ liệu · lệ phí · nộp · duyệt ═════════════

  t.test(R({ id: 'REG-41', title: 'Nộp khi chưa đồng ý → CONSENT_REQUIRED; sai phiên bản điều khoản → TERMS_OUTDATED; thêm VĐV → phải đồng ý lại', priority: 'P0',
    steps: ['POST /unit/submit', 'GET /unit/terms', 'POST /unit/consent { termsVersion sai / đúng }', 'Thêm VĐV mới → GET /unit/me'],
    expected: '400 CONSENT_REQUIRED · 400 TERMS_OUTDATED · 200 athleteCount=8 · consentRequired=true sau khi thêm VĐV · đồng ý lại 200' }), async (c) => {
    expectCode(c, await be.post('/unit/submit', undefined, u('u1')), 'CONSENT_REQUIRED');
    const terms = await be.get('/unit/terms', u('u1'));
    c.check(terms.body.version && terms.body.text.length > 50, 'terms');
    expectCode(c, await be.post('/unit/consent', { termsVersion: '1999-01-01' }, u('u1')), 'TERMS_OUTDATED');
    const ok = await be.post('/unit/consent', { termsVersion: terms.body.version }, u('u1'));
    c.eq(ok.status, 200, 'consent');
    c.eq(ok.body.athleteCount, 8, 'athleteCount');
    c.eq((await be.get('/unit/me', u('u1'))).body.consentRequired, false, 'sau khi đồng ý');
    await be.post('/unit/athletes', { fullName: 'Thêm Sau', gender: 'M', birthDate: '2012-01-01' }, u('u1'));
    c.eq((await be.get('/unit/me', u('u1'))).body.consentRequired, true, 'thêm VĐV → đồng ý lại');
    expectCode(c, await be.post('/unit/submit', undefined, u('u1')), 'CONSENT_REQUIRED', 'nộp khi chưa đồng ý lại');
    c.eq((await be.post('/unit/consent', { termsVersion: terms.body.version }, u('u1'))).body.athleteCount, 9, 'đồng ý lại');
    S.terms = terms.body.version;
    const ip = beSql(`SELECT ip FROM data_consents WHERE event_unit_id = '${S.units.u1.eu.id}' LIMIT 1`);
    c.check(ip.length > 0, 'consent ghi IP');
  });

  t.test(R({ id: 'REG-42', title: 'Lệ phí: tắt → không có; bật + bắt buộc → tính theo VĐV, VietQR, nộp khi chưa đóng → FEE_REQUIRED', priority: 'P0',
    steps: ['PATCH giải feeEnabled=true, feeRequiredBeforeSubmit=true', 'GET /unit/me', 'POST /unit/submit'],
    expected: 'fee.amount = 5 VĐV × 150.000 = 750.000; transferNote "DGS …"; qrUrl VietQR; submit 400 FEE_REQUIRED' }), async (c) => {
    await be.patch(`/portal/events/${S.E.id}`, { feeEnabled: true, feeRequiredBeforeSubmit: true }, pt());
    const me = (await be.get('/unit/me', u('u1'))).body;
    c.check(me.fee, 'fee');
    c.eq(me.fee.amount, 750000, 'amount');
    c.eq(me.fee.status, 'UNPAID', 'status');
    c.check(/^DGS [A-Z0-9]+ [A-Z0-9]{6}$/.test(me.fee.transferNote), `transferNote ${me.fee.transferNote}`);
    c.check(me.fee.qrUrl?.startsWith('https://img.vietqr.io/image/970436-0123456789') && me.fee.qrUrl.includes('amount=750000'), `qrUrl ${me.fee.qrUrl}`);
    const r = await be.post('/unit/submit', undefined, u('u1'));
    expectCode(c, r, 'FEE_REQUIRED');
    c.eq(r.body.details?.amount, 750000, 'details.amount');
  });

  t.test(R({ id: 'REG-43', title: 'Lệ phí tự tính lại khi đổi đăng ký (chưa xác nhận)', priority: 'P1',
    expected: 'Xoá suất Đơn luyện (Duy) → 600.000; đăng ký lại → 750.000' }), async (c) => {
    c.eq((await be.del(`/unit/entries/${S.e.dol_u1}`, u('u1'))).status, 200, 'xoá suất');
    c.eq((await be.get('/unit/me', u('u1'))).body.fee.amount, 600000, 'sau khi xoá');
    const r = await entry('u1', S.dDOL.id, [S.a.a4.id]);
    S.e.dol_u1 = r.body.id;
    c.eq((await be.get('/unit/me', u('u1'))).body.fee.amount, 750000, 'sau khi thêm lại');
    const fees = await be.get(`/portal/events/${S.E.id}/fees`, pt());
    const f = fees.body.items.find((x) => x.eventUnitId === S.units.u1.eu.id);
    c.eq(f?.amount, 750000, 'BTC thấy lệ phí');
    S.feeU1 = f.id;
    S.feeU2 = fees.body.items.find((x) => x.eventUnitId === S.units.u2.eu.id).id;
  });

  t.test(R({ id: 'REG-44', title: 'BTC xác nhận lệ phí → nộp → trả lại → sửa → nộp lại → duyệt; đã duyệt thì khoá đăng ký', priority: 'P0',
    steps: ['PATCH /portal/fees/:id PAID', 'POST /unit/submit', 'PATCH review RETURNED', 'Đơn vị sửa VĐV + nộp lại', 'PATCH review APPROVED', 'Đơn vị thêm suất'],
    expected: 'SUBMITTED → RETURNED (note) → SUBMITTED → APPROVED; packageVersion tăng; thêm suất → 400 REG_CLOSED' }), async (c) => {
    const paid = await be.patch(`/portal/fees/${S.feeU1}`, { status: 'PAID', note: 'Đã nhận CK' }, pt());
    c.eq(paid.body.status, 'PAID', 'PAID');
    c.check(paid.body.paidAt, 'paidAt');
    const sub = await be.post('/unit/submit', undefined, u('u1'));
    c.eq(sub.status, 200, `submit ${JSON.stringify(sub.body).slice(0, 150)}`);
    c.eq(sub.body.status, 'SUBMITTED', 'SUBMITTED');
    const ret = await be.patch(`/portal/event-units/${S.units.u1.eu.id}/review`, { status: 'RETURNED', note: 'Bổ sung đai' }, pt());
    c.eq(ret.body.status, 'RETURNED', 'RETURNED');
    const me = (await be.get('/unit/me', u('u1'))).body;
    c.eq(me.eventUnit.note, 'Bổ sung đai', 'note');
    c.eq((await be.patch(`/unit/athletes/${S.a.a2.id}`, { belt: 'Hoàng đai' }, u('u1'))).status, 200, 'sửa khi bị trả lại');
    c.eq((await be.post('/unit/submit', undefined, u('u1'))).body.status, 'SUBMITTED', 'nộp lại');
    const v0 = (await be.get(`/portal/events/${S.E.id}`, pt())).body.packageVersion;
    const ap = await be.patch(`/portal/event-units/${S.units.u1.eu.id}/review`, { status: 'APPROVED' }, pt());
    c.eq(ap.body.status, 'APPROVED', 'APPROVED');
    c.check((await be.get(`/portal/events/${S.E.id}`, pt())).body.packageVersion > v0, 'packageVersion tăng khi duyệt');
    expectCode(c, await entry('u1', S.dDKF.id, [S.a.a5.id]), 'REG_CLOSED', 'đã duyệt');
    expectCode(c, await be.patch(`/unit/athletes/${S.a.a2.id}`, { belt: 'x' }, u('u1')), 'REG_CLOSED', 'sửa VĐV khi đã duyệt');
  });

  t.test(R({ id: 'REG-45', title: 'Duyệt sai trạng thái (đơn vị chưa nộp) → INVALID_STATUS; đơn vị 2: miễn phí → nộp → duyệt', kind: 'error',
    expected: 'review APPROVED khi DRAFT → 400 INVALID_STATUS; WAIVED cho phép nộp' }), async (c) => {
    expectCode(c, await be.patch(`/portal/event-units/${S.units.u3.eu.id}/review`, { status: 'APPROVED' }, pt()), 'INVALID_STATUS');
    c.eq((await be.post('/unit/consent', { termsVersion: S.terms }, u('u2'))).status, 200, 'consent đơn vị 2');
    expectCode(c, await be.post('/unit/submit', undefined, u('u2')), 'FEE_REQUIRED', 'chưa đóng phí');
    c.eq((await be.patch(`/portal/fees/${S.feeU2}`, { status: 'WAIVED' }, pt())).body.status, 'WAIVED', 'miễn phí');
    c.eq((await be.post('/unit/submit', undefined, u('u2'))).body.status, 'SUBMITTED', 'nộp');
    c.eq((await be.patch(`/portal/event-units/${S.units.u2.eu.id}/review`, { status: 'APPROVED' }, pt())).body.status, 'APPROVED', 'duyệt');
    expectCode(c, await be.post('/unit/submit', undefined, u('u3')), 'CONSENT_REQUIRED', 'đơn vị 3 chưa đồng ý');
  });

  t.test(R({ id: 'REG-46', title: 'BTC xem đăng ký: không có số định danh đầy đủ; cảnh báo VĐV trùng giữa 2 đơn vị; lọc theo nội dung', priority: 'P1',
    expected: 'items có athletes.idNumberLast4, không có số đầy đủ; warnings[DUPLICATE_ACROSS_UNITS] gồm An (Q1) và An (Q7)' }), async (c) => {
    const r = await be.get(`/portal/events/${S.E.id}/entries`, pt());
    c.eq(r.status, 200, 'HTTP');
    c.check(!JSON.stringify(r.body).includes('079212345678'), 'lộ số định danh');
    const an = r.body.items.flatMap((i) => i.athletes).find((a) => a.id === S.a.a1.id);
    c.eq(an?.idNumberLast4, '5678', 'last4');
    const w = r.body.warnings.find((x) => x.code === 'DUPLICATE_ACROSS_UNITS');
    c.check(w && w.athletes.length === 2 && w.athletes.some((a) => a.id === S.b.b3.id), `warnings ${JSON.stringify(r.body.warnings).slice(0, 200)}`);
    const f = await be.get(`/portal/events/${S.E.id}/entries?divisionId=${S.dDK.id}`, pt());
    c.eq(f.body.items.length, 7, 'lọc DK (3 + 3 + 1)');
    c.check(f.body.items.every((x) => x.divisionId === S.dDK.id), 'lọc đúng nội dung');
  });

  t.test(R({ id: 'REG-47', title: 'BTC xem số định danh đầy đủ → ghi nhật ký truy cập', priority: 'P0',
    expected: 'idNumber = 079212345678; pii_access_logs có 1 dòng cho VĐV' }), async (c) => {
    const r = await be.get(`/portal/athletes/${S.a.a1.id}/id-number`, pt());
    c.eq(r.status, 200, 'HTTP');
    c.eq(r.body.idNumber, '079212345678', 'idNumber');
    c.eq(beSql(`SELECT COUNT(*) FROM pii_access_logs WHERE athlete_id = '${S.a.a1.id}'`), '1', 'nhật ký');
  });

  // ═════════════ Bốc thăm ═════════════

  const draw = (body) => be.post(`/portal/divisions/${S.dDK.id}/draw`, body, pt());
  const nonPriority = (d) => d.slots.filter((s) => s.seed === null).map((s) => s.entryId).join(',');

  t.test(R({ id: 'REG-50', title: 'Bốc thăm khi nội dung còn mở → INVALID_STATUS; nội dung trống → NOT_ENOUGH_ENTRIES; xoá nội dung có đăng ký → HAS_ENTRIES', kind: 'error' }), async (c) => {
    expectCode(c, await draw({ seed: 'x' }), 'INVALID_STATUS', 'chưa khoá');
    const empty = (await be.post(`/portal/events/${S.E.id}/divisions`, { kind: 'DK', name: 'Trống' }, pt())).body;
    await be.post(`/portal/divisions/${empty.id}/lock`, undefined, pt());
    expectCode(c, await be.post(`/portal/divisions/${empty.id}/draw`, {}, pt()), 'NOT_ENOUGH_ENTRIES', 'trống');
    c.eq((await be.del(`/portal/divisions/${empty.id}`, pt())).status, 200, 'xoá nội dung trống');
    expectCode(c, await be.del(`/portal/divisions/${S.dDK.id}`, pt()), 'HAS_ENTRIES', 'xoá nội dung có đăng ký');
  });

  t.test(R({ id: 'REG-51', title: 'Cùng seed → cùng sơ đồ; khác seed → khác thứ tự; VĐV ưu tiên giữ vị trí hạt giống; chỉ đơn vị đã duyệt', priority: 'P0',
    steps: ['BTC đặt priority=1 cho Trần Bình', 'Khoá nội dung', 'Bốc thăm seed A ×2, seed B'],
    expected: 'v1/v2 giống hệt (slots + data); seed B khác thứ tự; slots[0] là VĐV ưu tiên; 6 suất (đơn vị 3 chưa duyệt bị loại)' }), async (c) => {
    c.eq((await be.patch(`/portal/entries/${S.e.dk_a2}`, { priority: 1 }, pt())).body.priority, 1, 'priority');
    c.eq((await be.post(`/portal/divisions/${S.dDK.id}/lock`, undefined, pt())).body.status, 'LOCKED', 'lock');
    const d1 = await draw({ seed: 'seed-A', byePosition: 'BOTTOM' });
    c.eq(d1.status, 201, `draw ${JSON.stringify(d1.body).slice(0, 150)}`);
    const d2 = (await draw({ seed: 'seed-A', byePosition: 'BOTTOM' })).body;
    const d3 = (await draw({ seed: 'seed-B', byePosition: 'BOTTOM' })).body;
    c.eq(d1.body.version, 1, 'version 1'); c.eq(d2.version, 2, 'version 2'); c.eq(d3.version, 3, 'version 3');
    c.eq(d1.body.slots.length, 6, 'số suất (chỉ đơn vị đã duyệt)');
    c.eq(JSON.stringify(d2.slots), JSON.stringify(d1.body.slots), 'cùng seed – slots');
    c.eq(JSON.stringify(d2.data), JSON.stringify(d1.body.data), 'cùng seed – sơ đồ');
    c.check(nonPriority(d3) !== nonPriority(d1.body), 'khác seed phải khác thứ tự');
    for (const d of [d1.body, d2, d3]) c.eq(d.slots[0].entryId, S.e.dk_a2, `v${d.version}: VĐV ưu tiên đứng đầu`);
    S.drawA = d1.body;
  });

  t.test(R({ id: 'REG-52', title: 'Sơ đồ khớp đúng bracketGenerator.js của app desktop (BOTTOM và TOP) + đánh số lại kiểu BracketMergeTab', priority: 'P0',
    steps: ['Nạp app/utils/bracketGenerator.js của desktop', 'generateKnockoutMatches(cùng thứ tự đầu vào) → bỏ trận ảo, đánh số lại', 'So từng dòng sheet DK'],
    expected: 'Số trận, số thứ tự, loại trận, tên/đơn vị đỏ-xanh, win.N trùng khớp 100%' }), async (c) => {
    const dTop = (await draw({ seed: 'seed-T', byePosition: 'TOP' })).body;
    for (const d of [S.drawA, dTop]) {
      const label = d.data[1][1];
      const athletes = d.slots.map((s) => ({ name: s.name, unit: s.unit, weight: label, country: 'Việt Nam', seed: s.seed }));
      const exp = S.gen.mergeOne(S.gen.generateKnockoutMatches(athletes, d.byePosition.toLowerCase()), d.sheetName, label);
      const rows = d.data.slice(1);
      c.eq(rows.length, exp.length, `${d.byePosition}: số trận`);
      exp.forEach((m, i) => {
        const r = rows[i];
        c.eq(JSON.stringify([r[0], r[2], r[3], r[4], r[6], r[7]]), JSON.stringify([m.matchNo, m.roundType, m.red_name, m.red_unit, m.blue_name, m.blue_unit]), `${d.byePosition}: trận ${i + 1}`);
      });
      c.eq(JSON.stringify(d.data[0]), JSON.stringify(['DK', 'Hạng Cân', 'Loại Trận', 'VĐV Giáp Đỏ', 'Tên CLB Đỏ', 'Quốc kỳ Đỏ', 'VĐV Giáp Xanh', 'Tên CLB Xanh', 'Quốc kỳ Xanh', 'CẤP BẬC']), 'header DK');
      c.eq(label, '45kg - Nam', 'Hạng Cân');
      c.eq(d.data[1][9], '12-16t', 'CẤP BẬC');
    }
    c.note(`6 VĐV → ${S.drawA.data.length - 1} trận; bộ tạo desktop: ${S.gen.source}`);
  });

  t.test(R({ id: 'REG-53', title: 'Bốc thăm hạn chế 2 VĐV cùng đơn vị gặp nhau ở vòng đầu', priority: 'P2',
    expected: 'Mọi trận vòng đầu (2 VĐV thật) có 2 đơn vị khác nhau, với nhiều seed' }), async (c) => {
    for (const seed of ['s1', 's2', 's3', 's4', 's5']) {
      const d = (await draw({ seed })).body;
      const firsts = d.data.slice(1).filter((r) => !String(r[3]).startsWith('win.') && !String(r[6]).startsWith('win.'));
      c.check(firsts.length > 0, 'có trận vòng đầu');
      for (const r of firsts) c.check(r[4] !== r[7], `seed ${seed}: trận ${r[0]} cùng đơn vị ${r[4]}`);
    }
  });

  t.test(R({ id: 'REG-54', title: 'Chốt sơ đồ → DRAWN, tăng packageVersion; bốc lại/mở khoá khi đã chốt → 400; huỷ bốc thăm → LOCKED', priority: 'P0',
    expected: 'draw/lock 200 locked=true; packageVersion tăng; draw 400; unlock 400; DELETE draw 200 → LOCKED; bốc + chốt lại seed A' }), async (c) => {
    const v0 = (await be.get(`/portal/events/${S.E.id}`, pt())).body.packageVersion;
    await draw({ seed: 'seed-A', byePosition: 'BOTTOM' });
    const l = await be.post(`/portal/divisions/${S.dDK.id}/draw/lock`, undefined, pt());
    c.eq(l.body.locked, true, 'locked');
    const ev = (await be.get(`/portal/events/${S.E.id}`, pt())).body;
    c.check(ev.packageVersion > v0, 'packageVersion tăng');
    c.eq(ev.divisions.find((d) => d.id === S.dDK.id).status, 'DRAWN', 'DRAWN');
    expectCode(c, await draw({ seed: 'z' }), 'INVALID_STATUS', 'bốc lại khi đã chốt');
    expectCode(c, await be.post(`/portal/divisions/${S.dDK.id}/unlock`, undefined, pt()), 'INVALID_STATUS', 'mở khoá khi đã chốt');
    expectCode(c, await be.patch(`/portal/entries/${S.e.dk_a1}`, { priority: 2 }, pt()), 'DIVISION_LOCKED', 'đổi ưu tiên khi đã chốt');
    const del = await be.del(`/portal/divisions/${S.dDK.id}/draw`, pt());
    c.eq(del.status, 200, 'huỷ bốc thăm');
    c.eq(del.body.division.status, 'LOCKED', 'về LOCKED');
    c.eq((await be.get(`/portal/divisions/${S.dDK.id}/draw`, pt())).status, 404, 'không còn sơ đồ');
    const again = (await draw({ seed: 'seed-A', byePosition: 'BOTTOM' })).body;
    c.eq(JSON.stringify(again.slots), JSON.stringify(S.drawA.slots), 'bốc lại seed A ra cùng sơ đồ');
    c.eq((await be.post(`/portal/divisions/${S.dDK.id}/draw/lock`, undefined, pt())).body.locked, true, 'chốt lại');
    // Song luyện: bốc thăm thứ tự thi + chốt
    await be.post(`/portal/divisions/${S.dSOL.id}/lock`, undefined, pt());
    const sol = await be.post(`/portal/divisions/${S.dSOL.id}/draw`, { seed: 'sol' }, pt());
    c.eq(sol.status, 201, 'bốc thăm SOL');
    c.eq(sol.body.slots.length, 2, 'SOL 2 đội');
    await be.post(`/portal/divisions/${S.dSOL.id}/draw/lock`, undefined, pt());
  });

  // ═════════════ Gói nạp ═════════════

  t.test(R({ id: 'REG-60', title: 'Gói nạp (USB): định dạng digisports.event-package/1, sha256 đúng', priority: 'P0',
    steps: ['GET /portal/events/:id/package'], expected: 'format, event.packageVersion, sha256 = sha256(JSON.stringify(gói bỏ sha256)); có DK (drawn), HC, SOL, DOL' }), async (c) => {
    const r = await be.get(`/portal/events/${S.E.id}/package`, pt());
    c.eq(r.status, 200, 'HTTP');
    const p = r.body;
    c.eq(p.format, 'digisports.event-package/1', 'format');
    c.eq(p.event.id, S.E.id, 'event.id');
    c.check(Number.isInteger(p.event.packageVersion) && p.event.packageVersion > 0, 'packageVersion');
    c.eq(JSON.stringify(Object.keys(p)), JSON.stringify(['format', 'event', 'courtNo', 'generatedAt', 'divisions', 'sha256']), 'thứ tự khoá');
    c.check(packageShaOk(p), 'sha256');
    const tampered = JSON.parse(JSON.stringify(p));
    tampered.divisions[0].data[1][3] = 'Sửa tay';
    c.check(!packageShaOk(tampered), 'sửa nội dung phải sai sha256');
    c.eq(p.divisions.length, 4, 'số nội dung có đăng ký');
    S.pkgAll = p;
  });

  t.test(SEC({ id: 'REG-61', title: 'Gói nạp không lộ thông tin cá nhân', priority: 'P0',
    expected: 'Không có số định danh, 4 số cuối, ngày sinh đầy đủ, email, SĐT, ảnh, mã mời; HC chỉ có năm sinh' }), async (c) => {
    const s = JSON.stringify(S.pkgAll);
    for (const bad of ['079212345678', 'idNumber', 'Last4', '2012-03-04', '2013-11-11', '@test.local', '0909123456', 'photo', 'birthDate', 'inviteCode', S.units.u1.code]) {
      c.check(!s.includes(bad), `gói chứa "${bad}"`);
    }
  });

  t.test(R({ id: 'REG-62', title: 'Sheet trong gói: DK đã bốc thăm = sơ đồ; DK chưa bốc thăm = HC; Song luyện có dòng nối; chỉ đơn vị đã duyệt', priority: 'P0',
    expected: 'DK-… drawn=true khớp sơ đồ đã chốt, rows matchNo→entryId; HC-Nữ 42kg drawn=false 2 VĐV + năm sinh; SOL-… [null,"SOL",tên,đơn vị]; không có VĐV đơn vị 3' }), async (c) => {
    const p = S.pkgAll;
    const dk = p.divisions.find((d) => d.id === S.dDK.id);
    c.eq(dk.sheetName, 'DK-Nam 45kg 12-16t', 'sheetName DK');
    c.eq(dk.drawn, true, 'drawn');
    c.eq(JSON.stringify(dk.data), JSON.stringify(S.drawA.data), 'DK = sơ đồ đã chốt');
    c.check(dk.rows.every((r) => Number.isInteger(r.matchNo) && (r.redEntryId || r.blueEntryId)), 'rows DK');
    const ids = new Set(dk.rows.flatMap((r) => [r.redEntryId, r.blueEntryId]).filter(Boolean));
    c.eq(ids.size, 6, 'mọi VĐV có trong rows');
    const hc = p.divisions.find((d) => d.id === S.dDKF.id);
    c.eq(hc.sheetName, 'HC-Nữ 42kg', 'sheetName HC');
    c.eq(hc.drawn, false, 'HC drawn=false');
    c.eq(JSON.stringify(hc.data[0]), JSON.stringify(['STT', 'HẠNG CÂN', 'NHÓM THI', 'HỌ TÊN', 'ĐƠN VỊ', 'NĂM SINH', 'THỨ TỰ ƯU TIÊN']), 'header HC');
    c.eq(hc.data.length, 3, 'HC 2 VĐV');
    c.eq(hc.data[1][1], '42kg - Nữ', 'HẠNG CÂN');
    c.check(hc.data.slice(1).some((r) => r[3] === 'Võ Thị Em' && r[5] === 2012), 'HC năm sinh');
    c.eq(hc.rows.length, 2, 'rows HC');
    const sol = p.divisions.find((d) => d.id === S.dSOL.id);
    c.eq(sol.drawn, true, 'SOL drawn');
    c.eq(JSON.stringify(sol.data[0]), JSON.stringify(['SOL', 'Mã', 'Họ tên', 'Đơn vị', 'Nội dung thi']), 'header SOL');
    c.eq(sol.data.length, 5, 'SOL 2 đội × 2 dòng');
    c.check(sol.data[1][0] === 1 && sol.data[1][1] === 'SOL' && sol.data[1][4] === 'Song luyện 1', 'dòng đầu đội');
    c.check(sol.data[2][0] === null && sol.data[2][1] === 'SOL' && sol.data[2].length === 4, 'dòng nối');
    c.eq(JSON.stringify(sol.rows.map((r) => r.matchNo)), '[1,2]', 'rows SOL');
    const all = JSON.stringify(p);
    c.check(!all.includes('Trịnh Cao'), 'gói có VĐV của đơn vị chưa duyệt');
  });

  t.test(R({ id: 'REG-63', title: 'Gói theo sân: sân 2 chỉ có Đơn luyện; sân 1 không có', priority: 'P1',
    expected: '?court=2 → [Đơn luyện]; ?court=1 → DK, HC, SOL; courtNo trong gói' }), async (c) => {
    const p2 = (await be.get(`/portal/events/${S.E.id}/package?court=2`, pt())).body;
    c.eq(JSON.stringify(p2.divisions.map((d) => d.id)), JSON.stringify([S.dDOL.id]), 'sân 2');
    c.eq(p2.courtNo, 2, 'courtNo');
    c.check(packageShaOk(p2), 'sha256 sân 2');
    const p1 = (await be.get(`/portal/events/${S.E.id}/package?court=1`, pt())).body;
    c.eq(p1.divisions.length, 3, 'sân 1');
    c.check(!p1.divisions.some((d) => d.id === S.dDOL.id), 'sân 1 có Đơn luyện');
    c.eq((await be.get(`/portal/events/${S.E.id}/package?court=abc`, pt())).status, 400, 'court sai');
  });

  // ═════════════ Thiết bị ═════════════

  t.test(R({ id: 'REG-70', title: 'Máy desktop: danh sách giải → tải gói theo sân → ack; BTC thấy máy đã cập nhật', priority: 'P0',
    steps: ['GET /client/v1/events', 'GET /client/v1/events/:id/package?court=1', 'POST /client/v1/events/:id/ack', 'GET /portal/events/:id/devices'],
    expected: 'Giải OPEN có trong danh sách, giải DRAFT không; gói = gói của cổng; ack → upToDate=true, myCourtNo=1' }), async (c) => {
    const list = await be.get('/client/v1/events', { token: S.cA.dev });
    c.eq(list.status, 200, 'events');
    const ev = list.body.find((x) => x.id === S.E.id);
    c.check(ev && ev.packageVersion > 0 && ev.slug === S.E.slug, 'giải trong danh sách');
    c.check(!list.body.some((x) => x.id === S.Edraft.id), 'giải DRAFT không hiện cho máy');
    const pkg = (await be.get(`/client/v1/events/${S.E.id}/package?court=1`, { token: S.cA.dev })).body;
    c.check(packageShaOk(pkg), 'sha256');
    const portalPkg = (await be.get(`/portal/events/${S.E.id}/package?court=1`, pt())).body;
    c.eq(JSON.stringify(pkg.divisions), JSON.stringify(portalPkg.divisions), 'cùng nội dung với gói cổng');
    const ack = await be.post(`/client/v1/events/${S.E.id}/ack`, { packageVersion: pkg.event.packageVersion, courtNo: 1 }, { token: S.cA.dev });
    c.eq(ack.status, 200, 'ack');
    c.eq(ack.body.upToDate, true, 'ack upToDate');
    const devs = (await be.get(`/portal/events/${S.E.id}/devices`, pt())).body;
    const d = devs.items.find((x) => x.deviceId === S.cA.deviceId);
    c.check(d && d.upToDate && d.courtNo === 1 && d.downloadedAt && d.ackedAt, `devices ${JSON.stringify(devs).slice(0, 200)}`);
    const again = (await be.get('/client/v1/events', { token: S.cA.dev })).body.find((x) => x.id === S.E.id);
    c.eq(again.myCourtNo, 1, 'myCourtNo');
    c.eq(again.myPackageVersion, pkg.event.packageVersion, 'myPackageVersion');
    S.pkg1 = pkg;
  });

  t.test(R({ id: 'REG-71', title: 'BTC đổi sân nội dung → packageVersion tăng → máy hiện "chưa cập nhật"', priority: 'P1',
    expected: 'devices.upToDate=false sau khi đổi court_no' }), async (c) => {
    c.eq((await be.patch(`/portal/divisions/${S.dDKF.id}`, { courtNo: 2 }, pt())).status, 200, 'đổi sân');
    const devs = (await be.get(`/portal/events/${S.E.id}/devices`, pt())).body;
    c.check(devs.packageVersion > S.pkg1.event.packageVersion, 'packageVersion tăng');
    c.eq(devs.items.find((x) => x.deviceId === S.cA.deviceId).upToDate, false, 'upToDate');
    expectCode(c, await be.patch(`/portal/divisions/${S.dDK.id}`, { weightTo: 48 }, pt()), 'DIVISION_LOCKED', 'đổi luật nội dung đã khoá');
  });

  // ═════════════ Kết quả từ bản sao lưu ═════════════

  /** Giả lập máy chấm: mọi trận DK đỏ thắng, Song luyện chấm điểm; trả spec SQLite + kết quả mong đợi */
  function simulate({ finalWinner = 'red', finalRedScore = 5 } = {}) {
    const dk = S.pkgAll.divisions.find((d) => d.id === S.dDK.id);
    const sol = S.pkgAll.divisions.find((d) => d.id === S.dSOL.id);
    const win = {};
    const resolve = (n, unit) => (String(n).startsWith('win.') ? win[Number(String(n).slice(4))] : { name: n, unit });
    const rows = dk.data.slice(1);
    const matches = [];
    const history = [];
    rows.forEach((r, i) => {
      const red = resolve(r[3], r[4]);
      const blue = resolve(r[6], r[7]);
      const isFinal = i === rows.length - 1;
      const w = isFinal ? finalWinner : 'red';
      win[r[0]] = w === 'red' ? red : blue;
      const id = 100 + r[0];
      matches.push([id, 11, r[0], red.name, red.unit, blue.name, blue.unit, w, 'FIN']);
      history.push([id, 1, 0], [id, isFinal ? finalRedScore : 5, 3]);
    });
    const final = rows[rows.length - 1];
    const semis = [final[3], final[6]].filter((n) => String(n).startsWith('win.')).map((n) => Number(n.slice(4)));
    const lose = (no) => { const m = matches.find((x) => x[2] === no); return m[7] === 'red' ? { name: m[5], unit: m[6] } : { name: m[3], unit: m[4] }; };
    const solUnit = Object.fromEntries(sol.data.filter((r) => r[0] !== null && r[0] !== 'SOL').map((r) => [r[0], r[3]]));
    const totals = {};
    const teams = sol.rows.map((r) => {
      const isU2 = r.entryId === S.e.sol_u2;
      totals[r.matchNo] = isU2 ? 260 : 250.5;
      return [12, r.matchNo, `Đội ${r.matchNo}`, 'FIN', isU2 ? { judge1: 85, judge2: 88, judge3: 87, total: 260 } : { judge1: 83, judge2: 84, judge3: 83.5 }];
    });
    const spec = {
      links: [
        [S.E.id, S.dDK.id, 'DK', S.pkgAll.event.packageVersion, 1, 11],
        [S.E.id, S.dSOL.id, 'SOL', S.pkgAll.event.packageVersion, 1, 12],
        [S.E.id, crypto.randomUUID(), 'DK', 1, 1, 13],
      ],
      linkRows: [
        ...dk.rows.map((r) => [11, r.matchNo, r.redEntryId, r.blueEntryId, null]),
        ...sol.rows.map((r) => [12, r.matchNo, null, null, r.entryId]),
      ],
      matches,
      history,
      teams,
    };
    const finalNo = final[0];
    const gold = win[finalNo];
    const silver = lose(finalNo);
    return { spec, rows, finalNo, gold, silver, bronze: semis.map(lose), solUnit, totals };
  }

  t.test(R({ id: 'REG-80', title: 'Bản sao lưu READY → backend đọc SQLite (sql.js) → event_results + bảng huy chương', priority: 'P0',
    steps: ['Tạo SQLite giả lập (online_link, online_link_rows, competition_match, …)', 'POST /client/v1/backups → PUT MinIO → complete', 'Chờ /portal/backups/:id/import', 'GET /portal/events/:id/results'],
    expected: 'import DONE (2 nội dung, 1 nội dung lạ bị bỏ qua); DK: winner/điểm hiệp mới nhất/tên thật thay win.N; SOL: tổng điểm, hạng theo tổng; huy chương đúng' }), async (c) => {
    const sim = simulate();
    S.sim = sim;
    const buf = await makeBackupSqlite(sim.spec);
    const id = await startBackup(S.cA.dev, buf);
    const t0 = Date.now();
    const done = await completeBackup(S.cA.dev, id);
    c.eq(done.status, 200, 'complete');
    c.eq(done.body.status, 'READY', 'READY');
    c.check(Date.now() - t0 < 3000, 'complete không chờ xử lý kết quả');
    const imp = await waitImport(S.cA.pt, id);
    c.eq(imp.status, 'DONE', `import ${JSON.stringify(imp)}`);
    c.eq(imp.counts.divisions, 2, 'counts.divisions');
    c.eq(imp.counts.ignoredDivisions, 1, 'nội dung không thuộc khách bị bỏ qua');
    const res = (await be.get(`/portal/events/${S.E.id}/results`, pt())).body;
    const dk = res.divisions.find((d) => d.id === S.dDK.id);
    c.eq(dk.results.length, sim.rows.length, 'số trận DK');
    const fin = dk.results.find((r) => r.matchNo === sim.finalNo);
    c.check(fin.status === 'FIN' && fin.winner === 'red' && fin.redScore === 5 && fin.blueScore === 3, `chung kết ${JSON.stringify(fin)}`);
    c.eq(fin.redName, sim.gold.name, 'tên thật thay win.N');
    c.eq(fin.sourceBackupId, id, 'sourceBackupId');
    c.check(dk.results.every((r) => !String(r.redName).startsWith('win.')), 'còn win.N');
    const sol = res.divisions.find((d) => d.id === S.dSOL.id);
    const first = sol.results.find((r) => r.rank === 1);
    const second = sol.results.find((r) => r.rank === 2);
    c.eq(first?.totalScore, 260, 'hạng 1 tổng điểm');
    c.eq(first?.entryId, S.e.sol_u2, 'hạng 1 là đội Q7');
    c.eq(second?.totalScore, 250.5, 'hạng 2 = tổng điểm giám định');
    c.check(first.redName.includes('Lý Mai') && first.redUnit === `CLB Quận 7 ${tag}`, `tên/đơn vị đội: ${first.redName} / ${first.redUnit}`);
    c.check(!JSON.stringify(res).includes('BÍ MẬT'), 'đọc bảng không được phép');
    // Huy chương
    const exp = {};
    const add = (unit, k) => { exp[unit] = exp[unit] || { gold: 0, silver: 0, bronze: 0 }; exp[unit][k]++; };
    add(sim.gold.unit, 'gold'); add(sim.silver.unit, 'silver'); sim.bronze.forEach((b) => add(b.unit, 'bronze'));
    add(`CLB Quận 7 ${tag}`, 'gold'); add(`CLB Quận 1 ${tag}`, 'silver');
    for (const [unit, m] of Object.entries(exp)) {
      const row = res.medals.find((x) => x.unit === unit);
      c.check(row && row.gold === m.gold && row.silver === m.silver && row.bronze === m.bronze, `huy chương ${unit}: ${JSON.stringify(row)} ≠ ${JSON.stringify(m)}`);
    }
    c.eq(dk.podium.length, 2 + sim.bronze.length, 'bục DK');
    S.bk1 = id;
  });

  t.test(R({ id: 'REG-81', title: 'Bản sao lưu cũ hơn của cùng máy không ghi đè kết quả mới hơn', priority: 'P0',
    steps: ['Tạo phiên sao lưu CŨ (chung kết xanh thắng) rồi phiên MỚI (đỏ thắng 7-3)', 'Complete bản MỚI → DONE', 'Complete bản CŨ'],
    expected: 'Bản cũ SKIPPED (NEWER_IMPORTED); chung kết vẫn đỏ thắng 7-3' }), async (c) => {
    const oldBuf = await makeBackupSqlite(simulate({ finalWinner: 'blue', finalRedScore: 1 }).spec);
    const newBuf = await makeBackupSqlite(simulate({ finalRedScore: 7 }).spec);
    const oldId = await startBackup(S.cA.dev, oldBuf);
    await new Promise((r) => setTimeout(r, 20));
    const newId = await startBackup(S.cA.dev, newBuf);
    await completeBackup(S.cA.dev, newId);
    c.eq((await waitImport(S.cA.pt, newId)).status, 'DONE', 'bản mới');
    await completeBackup(S.cA.dev, oldId);
    const imp = await waitImport(S.cA.pt, oldId);
    c.eq(imp.status, 'SKIPPED', `bản cũ ${JSON.stringify(imp)}`);
    c.eq(imp.counts.reason, 'NEWER_IMPORTED', 'reason');
    const fin = (await be.get(`/portal/events/${S.E.id}/results`, pt())).body.divisions.find((d) => d.id === S.dDK.id).results.find((r) => r.matchNo === S.sim.finalNo);
    c.check(fin.winner === 'red' && fin.redScore === 7 && fin.sourceBackupId === newId, `chung kết ${JSON.stringify(fin)}`);
  });

  t.test(R({ id: 'REG-82', title: 'File sao lưu hỏng → import FAILED, bản sao lưu vẫn READY; không có online_link → SKIPPED', kind: 'error', priority: 'P1',
    expected: 'FAILED có error; READY trong danh sách sao lưu; SQLite thường → SKIPPED NO_ONLINE_LINK' }), async (c) => {
    const bad = Buffer.from('day khong phai sqlite '.repeat(50));
    const id = await startBackup(S.cA.dev, bad, { kind: 'MANUAL' });
    c.eq((await completeBackup(S.cA.dev, id)).body.status, 'READY', 'READY');
    const imp = await waitImport(S.cA.pt, id);
    c.eq(imp.status, 'FAILED', 'FAILED');
    c.check(imp.error, 'có error');
    c.check((await be.get('/client/v1/backups', { token: S.cA.dev })).body.items.some((b) => b.id === id), 'bản sao lưu vẫn còn');
    const gzBad = (await import('node:zlib')).gzipSync(Buffer.from('SQLite format 3\u0000' + 'x'.repeat(5000)));
    const id2 = await startBackup(S.cA.dev, gzBad, { kind: 'MANUAL' });
    await completeBackup(S.cA.dev, id2);
    c.eq((await waitImport(S.cA.pt, id2)).status, 'FAILED', 'header SQLite nhưng nội dung hỏng');
    const plain = await makeBackupSqlite({}, { withOnlineLink: false });
    const id3 = await startBackup(S.cA.dev, plain, { kind: 'SCHEDULED' });
    await completeBackup(S.cA.dev, id3);
    const imp3 = await waitImport(S.cA.pt, id3);
    c.eq(imp3.status, 'SKIPPED', 'không có online_link');
    c.eq(imp3.counts.reason, 'NO_ONLINE_LINK', 'reason');
  });

  t.test(SEC({ id: 'REG-83', title: 'Bản sao lưu của khách khác trỏ online_link vào nội dung của khách A → bị bỏ qua', priority: 'P0',
    expected: 'Import của máy B: DONE nhưng divisions=0, ignoredDivisions=3; kết quả của A không đổi' }), async (c) => {
    const buf = await makeBackupSqlite(simulate({ finalWinner: 'blue', finalRedScore: 0 }).spec);
    const id = await startBackup(S.cB.dev, buf);
    await completeBackup(S.cB.dev, id);
    const imp = await waitImport(S.cB.pt, id);
    c.eq(imp.status, 'DONE', 'status');
    c.eq(imp.counts.divisions, 0, 'divisions');
    c.eq(imp.counts.ignoredDivisions, 3, 'ignoredDivisions');
    const fin = (await be.get(`/portal/events/${S.E.id}/results`, pt())).body.divisions.find((d) => d.id === S.dDK.id).results.find((r) => r.matchNo === S.sim.finalNo);
    c.check(fin.winner === 'red' && fin.redScore === 7, 'kết quả A bị ghi đè');
    c.eq((await be.get(`/portal/backups/${id}/import`, pt())).status, 404, 'khách A xem import của khách B');
  });

  // ═════════════ Công khai ═════════════

  const pub = (p, ip) => be.get(`/public${p}`, ip ? { headers: { 'X-Real-IP': ip } } : undefined);
  const NO_PII = ['079212345678', 'birthDate', '2012-03-04', '@test.local', '0909123456', 'photo', 'idNumber', 'inviteCode', 'weightKg', 'email', 'phone', 'entryId', 'sourceBackup', 'BÍ MẬT'];

  t.test(R({ id: 'REG-90', title: 'Trang chủ: danh sách giải công khai (không đăng nhập) – không có giải DRAFT / ẩn kết quả', priority: 'P0',
    expected: 'GET /public/events có giải OPEN; không có giải DRAFT và giải resultsPublic=false; có Cache-Control' }), async (c) => {
    const r = await pub('/events');
    c.eq(r.status, 200, 'HTTP');
    c.check(r.body.items.some((x) => x.slug === S.E.slug), 'giải công khai');
    c.check(!r.body.items.some((x) => x.slug === S.Edraft.slug), 'giải DRAFT hiện');
    c.check(!r.body.items.some((x) => x.slug === S.Ehidden.slug), 'giải ẩn kết quả hiện');
    c.check(/max-age=\d+/.test(r.headers.get('cache-control') || ''), 'Cache-Control');
  });

  t.test(R({ id: 'REG-91', title: 'Trang giải công khai: nội dung + sơ đồ đã chốt, chỉ tên/đơn vị', priority: 'P0',
    expected: 'DK có bracket.matches (tên, đơn vị) khớp sơ đồ; SOL có thứ tự thi; nội dung chưa chốt bracket=null; không lộ PII' }), async (c) => {
    const r = await pub(`/events/${S.E.slug}`);
    c.eq(r.status, 200, 'HTTP');
    const dk = r.body.divisions.find((d) => d.id === S.dDK.id);
    c.eq(dk.bracket?.type, 'knockout', 'bracket DK');
    c.eq(dk.bracket.matches.length, S.drawA.data.length - 1, 'số trận');
    c.eq(dk.bracket.matches[0].redName, S.drawA.data[1][3], 'tên đỏ trận 1');
    c.eq(r.body.divisions.find((d) => d.id === S.dSOL.id).bracket?.type, 'order', 'SOL');
    c.eq(r.body.divisions.find((d) => d.id === S.dDKF.id).bracket, null, 'chưa chốt');
    const s = JSON.stringify(r.body);
    for (const bad of NO_PII) c.check(!s.includes(bad), `trang giải chứa "${bad}"`);
  });

  t.test(R({ id: 'REG-92', title: 'Kết quả công khai + bảng huy chương; không lộ PII', priority: 'P0',
    expected: 'results theo nội dung, medals theo đơn vị; không có entryId/sourceBackupId/ngày sinh/số định danh' }), async (c) => {
    const r = await pub(`/events/${S.E.slug}/results`);
    c.eq(r.status, 200, 'HTTP');
    c.check(r.body.divisions.some((d) => d.id === S.dDK.id && d.results.length > 0), 'kết quả DK');
    c.check(r.body.medals.length >= 2 && r.body.medals[0].gold >= 1, 'bảng huy chương');
    const s = JSON.stringify(r.body);
    for (const bad of NO_PII) c.check(!s.includes(bad), `kết quả chứa "${bad}"`);
  });

  t.test(R({ id: 'REG-93', title: 'Giải DRAFT / ẩn kết quả / slug lạ → 404 ở mọi API công khai', kind: 'error', priority: 'P0' }), async (c) => {
    for (const slug of [S.Edraft.slug, S.Ehidden.slug, `khong-co-${tag}`]) {
      c.eq((await pub(`/events/${slug}`)).status, 404, `${slug}`);
      c.eq((await pub(`/events/${slug}/results`)).status, 404, `${slug}/results`);
    }
  });

  t.test(SEC({ id: 'REG-94', title: 'Giới hạn tần suất API công khai (120/phút/IP) → 429', priority: 'P1',
    expected: '120 request đầu 200, request 121 → 429 RATE_LIMITED; IP khác vẫn 200' }), async (c) => {
    const ip = randIp();
    let first429 = 0;
    for (let i = 1; i <= 125; i++) {
      const r = await pub('/events', ip);
      if (r.status === 429 && !first429) first429 = i;
      if (first429) { c.eq(r.body?.code, 'RATE_LIMITED', 'code'); break; }
      c.eq(r.status, 200, `request ${i}`);
    }
    c.eq(first429, 121, 'request bị chặn đầu tiên');
    c.eq((await pub('/events', randIp())).status, 200, 'IP khác');
  });

  // ═════════════ Thu hồi / phân quyền chéo ═════════════

  t.test(R({ id: 'REG-95', title: 'Thu hồi tài khoản đơn vị → token cũ bị chặn ngay; gửi lại mã → dùng lại được', priority: 'P1',
    steps: ['Đơn vị 5 đổi mã', 'BTC POST /portal/event-units/:id/revoke', 'Token cũ gọi /unit/me', 'Đăng nhập', 'resend-invite + redeem'],
    expected: '403 UNIT_LOCKED cho token cũ và đăng nhập; sau khi cấp mã mới → 200' }), async (c) => {
    const r = await redeem({ code: S.units.u5.code, password: 'DonVi5@12345' });
    const tok = r.body.access_token;
    c.eq((await be.get('/unit/me', { token: tok })).status, 200, 'trước khi thu hồi');
    c.eq((await be.post(`/portal/event-units/${S.units.u5.eu.id}/revoke`, undefined, pt())).body.locked, true, 'revoke');
    const me = await be.get('/unit/me', { token: tok });
    c.eq(me.status, 403, 'token cũ');
    c.eq(me.body?.code, 'UNIT_LOCKED', 'code');
    const l = await be.post('/auth/login', { emailOrUsername: S.units.u5.username, password: 'DonVi5@12345' });
    c.eq(l.status, 403, 'đăng nhập');
    c.eq(l.body?.code, 'UNIT_LOCKED', 'code đăng nhập');
    const re = await be.post(`/portal/event-units/${S.units.u5.eu.id}/resend-invite`, undefined, pt());
    const ok = await redeem({ code: re.body.account.inviteCode, password: 'DonVi5@99999' });
    c.eq(ok.status, 200, 'redeem mã mới');
    c.eq((await be.get('/unit/me', { token: ok.body.access_token })).status, 200, 'mở lại');
  });

  t.test(SEC({ id: 'REG-96', title: 'Khách B không đụng được giải / nội dung / đơn vị / VĐV / lệ phí / gói / kết quả của khách A', priority: 'P0',
    expected: 'Mọi API /portal của B với id của A → 404; danh sách của B không có dữ liệu A' }), async (c) => {
    const E = S.E.id;
    const checks = [
      ['GET', `/portal/events/${E}`], ['PATCH', `/portal/events/${E}`, { name: 'Hack' }], ['POST', `/portal/events/${E}/finish`],
      ['GET', `/portal/events/${E}/divisions`], ['POST', `/portal/events/${E}/divisions`, { kind: 'DOL', name: 'x' }],
      ['PATCH', `/portal/divisions/${S.dDOL.id}`, { name: 'x' }], ['DELETE', `/portal/divisions/${S.dDOL.id}`],
      ['POST', `/portal/divisions/${S.dDOL.id}/lock`], ['POST', `/portal/divisions/${S.dDK.id}/draw`, {}], ['GET', `/portal/divisions/${S.dDK.id}/draw`],
      ['DELETE', `/portal/divisions/${S.dDK.id}/draw`], ['GET', `/portal/events/${E}/units`], ['POST', `/portal/events/${E}/units`, { name: 'Đơn vị lạ' }],
      ['POST', `/portal/event-units/${S.units.u1.eu.id}/resend-invite`], ['POST', `/portal/event-units/${S.units.u1.eu.id}/revoke`],
      ['PATCH', `/portal/event-units/${S.units.u3.eu.id}/review`, { status: 'RETURNED' }], ['GET', `/portal/events/${E}/entries`],
      ['PATCH', `/portal/entries/${S.e.dol_u1}`, { priority: 1 }], ['GET', `/portal/athletes/${S.a.a1.id}/id-number`],
      ['GET', `/portal/events/${E}/fees`], ['PATCH', `/portal/fees/${S.feeU1}`, { status: 'UNPAID' }], ['GET', `/portal/events/${E}/package`],
      ['GET', `/portal/events/${E}/devices`], ['GET', `/portal/events/${E}/results`], ['GET', `/portal/backups/${S.bk1}/import`],
    ];
    for (const [m, p, body] of checks) {
      const r = await (m === 'GET' ? be.get(p, ptB()) : m === 'DELETE' ? be.del(p, ptB()) : m === 'PATCH' ? be.patch(p, body, ptB()) : be.post(p, body, ptB()));
      c.eq(r.status, 404, `${m} ${p}`);
    }
    c.eq((await be.get('/portal/events', ptB())).body.items.length, 0, 'danh sách giải B');
    c.check(!(await be.get('/portal/units', ptB())).body.items.length, 'danh sách đơn vị B');
    c.eq(beSql(`SELECT COUNT(*) FROM pii_access_logs WHERE athlete_id = '${S.a.a1.id}'`), '1', 'B không tạo được nhật ký xem số định danh');
  });

  t.test(SEC({ id: 'REG-97', title: 'Máy của khách B không thấy / không tải được gói / không ack được giải của khách A', priority: 'P0',
    expected: 'events của máy B không có giải A; package 404; ack 404; không có token → 401' }), async (c) => {
    const list = await be.get('/client/v1/events', { token: S.cB.dev });
    c.check(!list.body.some((x) => x.id === S.E.id), 'thấy giải A');
    c.eq((await be.get(`/client/v1/events/${S.E.id}/package`, { token: S.cB.dev })).status, 404, 'package');
    c.eq((await be.post(`/client/v1/events/${S.E.id}/ack`, { packageVersion: 1 }, { token: S.cB.dev })).status, 404, 'ack');
    c.eq((await be.get('/client/v1/events')).status, 401, 'không token');
    c.eq((await be.get(`/client/v1/events/${S.E.id}/package`, pt())).status, 401, 'token USER làm token máy');
  });

  t.test(SEC({ id: 'REG-98', title: 'Tách vai trò: UNIT không gọi /portal/* hay API khác; USER/ADMIN không gọi /unit/*; đơn vị không đụng dữ liệu đơn vị khác', priority: 'P0',
    expected: 'UNIT → /portal/events, /portal/overview, /notifications: 403; USER/ADMIN → /unit/me 403; đơn vị 1 sửa/xoá VĐV/suất của đơn vị 2 → 404; không token → 401' }), async (c) => {
    const t2 = u('u2');
    for (const p of ['/portal/events', '/portal/overview', `/portal/events/${S.E.id}`, '/notifications', '/customers']) {
      c.eq((await be.get(p, t2)).status, 403, `UNIT ${p}`);
    }
    c.eq((await be.post('/portal/events', { name: 'UNIT tạo giải' }, t2)).status, 403, 'UNIT tạo giải');
    c.eq((await be.get('/unit/me', pt())).status, 403, 'USER /unit/me');
    c.eq((await be.post('/unit/athletes', { fullName: 'x', gender: 'M', birthDate: '2012-01-01' }, pt())).status, 403, 'USER /unit/athletes');
    c.eq((await be.get('/unit/me', { token: A.admin })).status, 403, 'ADMIN /unit/me');
    c.eq((await be.patch(`/unit/athletes/${S.b.b1.id}`, { fullName: 'Hack' }, u('u3'))).status, 404, 'sửa VĐV đơn vị khác');
    c.eq((await be.del(`/unit/athletes/${S.b.b1.id}`, u('u3'))).status, 404, 'xoá VĐV đơn vị khác');
    c.eq((await be.get(`/unit/athletes/${S.b.b1.id}/photo-url`, u('u3'))).status, 404, 'ảnh VĐV đơn vị khác');
    c.eq((await be.del(`/unit/entries/${S.e.dk_b1}`, u('u3'))).status, 404, 'xoá suất đơn vị khác');
    c.check(!(await be.get('/unit/athletes', u('u3'))).body.items.some((a) => a.id === S.b.b1.id), 'thấy VĐV đơn vị khác');
    c.eq((await be.get('/unit/me')).status, 401, 'không token');
    c.eq((await be.get('/portal/events')).status, 401, 'không token portal');
  });

  // ═════════════ Kết thúc giải ═════════════

  t.test(R({ id: 'REG-99', title: 'Kết thúc giải → khoá ngay mọi tài khoản đơn vị (kể cả token cũ), đăng nhập 403 UNIT_LOCKED, mã mời chưa dùng vô hiệu', priority: 'P0',
    steps: ['POST /portal/events/:id/finish', 'Token cũ của đơn vị gọi /unit/me', 'POST /auth/login', 'Redeem mã của đơn vị 4 (chưa dùng)', 'BTC sửa giải'],
    expected: 'FINISHED, finishedAt; lockedAccounts = 5; 403 { code: UNIT_LOCKED }; login 403 UNIT_LOCKED; INVITE_INVALID; PATCH 400 INVALID_STATUS; kết quả công khai vẫn xem được' }), async (c) => {
    const f = await be.post(`/portal/events/${S.E.id}/finish`, undefined, pt());
    c.eq(f.status, 200, 'finish');
    c.eq(f.body.status, 'FINISHED', 'status');
    c.check(f.body.finishedAt, 'finishedAt');
    c.eq(f.body.lockedAccounts, 5, 'lockedAccounts');
    for (const k of ['u1', 'u2']) {
      const me = await be.get('/unit/me', u(k));
      c.eq(me.status, 403, `${k} token cũ`);
      c.eq(me.body?.code, 'UNIT_LOCKED', `${k} code`);
    }
    const l = await be.post('/auth/login', { emailOrUsername: S.units.u1.username, password: 'DonVi@12345' });
    c.eq(l.status, 403, 'login');
    c.eq(l.body?.code, 'UNIT_LOCKED', 'login code');
    c.eq(l.body?.message, 'Giải đã kết thúc, tài khoản đã khoá', 'login message');
    c.eq(l.body?.details?.eventSlug, S.E.slug, 'login details.eventSlug (web dẫn sang trang kết quả công khai)');
    expectCode(c, await redeem({ code: S.units.u4.code, password: 'DonVi4@12345' }), 'INVITE_INVALID', 'mã chưa dùng');
    expectCode(c, await be.patch(`/portal/events/${S.E.id}`, { name: 'Sửa sau kết thúc' }, pt()), 'INVALID_STATUS', 'sửa giải');
    expectCode(c, await be.post(`/portal/events/${S.E.id}/finish`, undefined, pt()), 'INVALID_STATUS', 'kết thúc lần 2');
    c.eq(beSql(`SELECT COUNT(*) FROM unit_accounts ua JOIN event_units eu ON eu.id = ua.event_unit_id WHERE eu.event_id = '${S.E.id}' AND ua.locked_at IS NULL`), '0', 'DB còn tài khoản chưa khoá');
    c.eq((await pub(`/events/${S.E.slug}/results`)).status, 200, 'kết quả công khai sau khi kết thúc');
    c.check(!(await be.get('/client/v1/events', { token: S.cA.dev })).body.some((x) => x.id === S.E.id), 'máy không còn thấy giải đã kết thúc');
  });
});
