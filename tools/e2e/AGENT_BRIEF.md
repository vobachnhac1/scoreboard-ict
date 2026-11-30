# Quy ước viết suite kiểm thử (tools/e2e)

- Chạy: `node tools/e2e/run.mjs --suite <id>` (từ repo scoreboard-ict). Kết quả: `tools/e2e/reports/latest.json` + `checklist.html`.
- Mỗi suite là 1 file `tools/e2e/suites/NN-ten.mjs`, `export default defineSuite({ id, area, title }, async (t) => { ... })`.
  - `t.test({ id, title, kind: 'happy'|'error', priority: 'P0'|'P1'|'P2', steps: [...], expected: '...' }, async (c) => { ... })`
  - Trong test: `c.check(cond, msg)`, `c.eq(a, b, msg)`, `c.note(text)`; ném lỗi = LỖI; `return 'skip'` = bỏ qua. `t.state` / `c.state` dùng chung trong suite.
  - Phần chuẩn bị trong thân suite (trước các t.test) mà lỗi → 1 case SETUP lỗi.
  - Test chạy tuần tự theo thứ tự khai báo. `steps` + `expected` viết tiếng Việt ngắn gọn để người đọc checklist hiểu case kiểm cái gì.
- Thư viện: `lib/env.mjs` (env, DESKTOP_REPO), `lib/http.mjs` (`api(base)`, `http`, `sleep`, `waitFor`),
  `lib/be.mjs` (backend bản quyền: `createAdminWithPool(tag)`, `createKey(adminToken, opts)`, `activateDevice`, `encryptLikeApp`, `loginSA`, `login`, `runTag`, `be`),
  `lib/desktop.mjs` (`startDesktop({ name, port, licenseApiBase?, extraEnv? })` → `{ base, api, dataDir, dbPath, stop(), tailLog() }`; server desktop chạy độc lập: Electron ở chế độ Node, NODE_ENV=production, DB riêng trong thư mục .run, cổng riêng; runner tự stop sau mỗi suite).
  - socket.io-client có sẵn trong node_modules của repo (import { io } from 'socket.io-client').
  - better-sqlite3 trong repo build cho ABI Electron → KHÔNG require được bằng node thường; muốn đọc DB của desktop thì gọi API của desktop, hoặc spawn `ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron -e "..."`.
- Area (nhóm trong checklist, theo quy trình): `10-license` Bản quyền & kích hoạt · `20-setup` Chuẩn bị giải · `30-connect` Kết nối điện thoại giám định · `40-dk` Đối kháng · `41-quyen` Quyền · `42-vonhac` Võ nhạc · `50-after` Sau giải (kết quả/báo cáo/xuất) · `60-backup` Sao lưu & khôi phục · `70-sync` Đồng bộ LAN · `80-admin` Quản trị khách hàng & lệnh từ xa · `85-portal` Cổng khách hàng · `90-security` Bảo mật & phân quyền.
- Case thủ công (cần mắt người / app thật / điện thoại thật) khai báo trong `tools/e2e/cases/manual-<nhóm>.mjs`:
  `export default [{ id, area, title, kind, priority, tool: 'App desktop'|'Điện thoại'|'Trang quản trị'|'Cổng khách hàng', steps: [...], expected: '...' }]`.
- ID case: tiền tố theo area, vd `SET-01`, `CON-03`, `DK-07`, `QY-02`, `VN-04`, `AFT-01`, `BK-05`, `SYN-02`, `LIC-D-03`, `PH-02`. Không trùng giữa các file.
- Không sửa code sản phẩm. Case phát hiện lỗi thật thì để case LỖI (assert theo hành vi đúng) và ghi rõ trong báo cáo. Không commit (người điều phối sẽ commit).
- Backend local (dựng bằng `./stack.sh up`): `http://127.0.0.1:3092/api/v1`, SUPERADMIN `sysadmin / Audit@12345`, Postgres `127.0.0.1:5441` DB `license_e2e`, MinIO `127.0.0.1:9010`. Không dùng cổng 6789 (dành cho app desktop thật).
- Nhiều "máy" desktop cùng lúc: dùng `startMachine()` trong `lib/cloud-helpers.mjs` (mỗi máy một mã phần cứng giả qua `lib/device-id-preload.cjs`), vì mọi server desktop trên cùng máy thật có chung UUID phần cứng.
- Giả lập giám định / bảng điểm: `lib/judge-sim.mjs` (`JudgeSim`, `ScoreboardSim`); dữ liệu giải từ Excel: `lib/tournament.mjs`.
- Dải cổng đã dùng: smoke 6799 · setup 6810 · judging 6811–6813 · license/backup/sync/phones 6820–6839.
- macOS: chạy qua `./stack.sh test` (tự `caffeinate`) – máy ngủ giữa chừng làm socket.io ngắt và case thi đấu rớt hàng loạt.
