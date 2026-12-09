# Bàn giao – DigiSports desktop (scoreboard-ict), giai đoạn 2

> Dán toàn bộ file này vào phiên Claude Code mới (mở tại thư mục `scoreboard-ict`) để làm tiếp.
> Cập nhật lần cuối: 06/12/2026, sau commit `17a149e`.

---

## Prompt

Bạn tiếp tục dự án **DigiSports desktop** (app chấm điểm Vovinam, giao diện tiếng Việt). Bạn đang ở repo `scoreboard-ict`, nhánh `feat/ict-ui-figma`, PR #6 (https://github.com/vobachnhac1/scoreboard-ict/pull/6, base `feat/client-cloud`, cần merge sau PR #5).

Giai đoạn 1 (đã xong, xem "Hiện trạng") là đưa giao diện về theo Figma và làm luồng Kết quả & In. Giai đoạn 2 là các việc ở mục "Kế hoạch giai đoạn 2". Trước khi sửa, hãy đọc mục "Hiện trạng" và "Quy ước bắt buộc", rồi đề xuất thứ tự làm và hỏi lại những điểm cần chốt quy tắc (đánh dấu ❓).

Luôn trả lời người dùng bằng tiếng Việt.

---

## Quy ước bắt buộc

- **Chỉ commit / push khi người dùng bảo.** Làm xong một phần thì báo kết quả e2e rồi hỏi có commit không.
- Commit message kết thúc bằng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Mô tả PR kết thúc bằng `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- `git add` từng đường dẫn cụ thể, không dùng `git add .` / `-A`.
- **Không bao giờ commit:** `database.sqlite`, `database.sqlite-shm`, `database.sqlite-wal`, `public/app/assets/logo_nhacvb_dark.png`, thư mục chưa track `public/app/assets/brand/` và `public/assets/brand/`, `tools/e2e/.run/`, `reports/`, các file bí mật (`.env.test`, khoá / chứng chỉ nginx).
- Sau mỗi commit lớn: cập nhật mô tả PR #6, thêm một mục `### <tên> (commit \`xxxx\`)` trước dòng 🤖, ghi việc đã làm, chỗ còn khác Figma và kết quả e2e.
- Repo trang quản trị (admin): chờ dev phụ trách admin, không tự merge.
- Có một điện thoại Samsung thật đang cắm máy. **Không dùng khi chưa hỏi.** Lệnh adb dùng `ANDROID_SERIAL=emulator-5554`.
- Không đưa logo thử vào `server/uploads`. Script tạm `tools/e2e/_shot-*.mjs` phải xoá sau khi dùng.
- Quy tắc giao diện: khối có viền trái nhấn (`border-l-4`) **không** dùng `rounded-*`.
- Mỗi chỗ sửa theo Figma có chú thích mã màn (M1, S3b, R6b, D4…).

## Môi trường và lệnh

- Electron 30 + React (HashRouter) + Express cổng **6789** + better-sqlite3. Server: `app.js`; route trong `server/routes`; service trong `server/services`; giao diện trong `app/views`; component dùng chung trong `app/components/ui`.
- Build giao diện: `npx webpack --mode development`. Có 35 cảnh báo là bình thường; có lúc build mất khoảng 5 phút.
- Script đụng DB phải chạy bằng Node của Electron: `ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron -e "…"`.
- Server thử trên DB riêng: chép `database.sqlite` sang một thư mục tạm, `cd` vào đó rồi chạy `ELECTRON_RUN_AS_NODE=1 NODE_ENV=development <repo>/node_modules/.bin/electron <repo>/app.js > server.log 2>&1 &`. Tắt bằng `pkill -f "scoreboard-ict/app.js"`. **Không chạy cùng lúc với e2e** vì cả hai dùng cổng 6789; kiểm tra trước bằng `lsof -iTCP:6789 -sTCP:LISTEN`.
- E2E: `cd tools/e2e && node run.mjs [--suite id1,id2] [--grep MÃ]`. `--grep` khớp theo chuỗi con. Suite giao diện: `ui-setup-data`, `ui-license-cloud`, `ui-scoreboard`; suite khác: `setup`, `backup`… (xem `defineSuite({ id })` trong `tools/e2e/suites`).
  - Runner **không tự thoát** sau khi in `Checklist:`. Chạy nền, đợi dòng `Checklist:` trong log, rồi `pkill -f "^node run.mjs"`. Đừng dùng mẫu pkill khớp với chính lệnh đang chờ.
  - Chụp màn hình bằng `launchBrowser()` trong `tools/e2e/lib/browser.mjs`. Lần mở đầu tiên app chuyển sang trang License: vào `/` một lần trước. Có thể giả trạng thái bản quyền bằng `page.route('**/api/license/status', …)`.
- zsh: biến không quote không tự tách từ (`set -- $x` không chạy); glob không khớp sẽ báo lỗi (quote `--include='*.js'`). macOS không có lệnh `timeout`.
- Figma: file `953GVI639oaD7hc0TBglJV` (DigiSports Design System). Trang Kết quả & In: node `71:2`; R6b: `184:4944` (sáng) và `184:5362` (tối). Muốn đọc Figma thì nạp skill `figma:figma-design-to-code` trước khi gọi `get_design_context`.

## Hiện trạng (giai đoạn 1 đã xong, tất cả nằm trong PR #6)

| Commit | Nội dung |
|---|---|
| `1e15650` → `411afa5` | Khung Workspace mới và các màn GĐ1–GĐ5 theo Figma (M1–M19, C1–C4, A7, B5, B6) |
| `1028508`, `3bd008b` | Luồng S1–S6: license, cập nhật, nhập Excel, giải trực tuyến, sao lưu, gửi / duyệt dữ liệu LAN |
| `f7564cf`, `a87a633` | Bốc thăm trong app D1–D7 |
| `4e2cafb` | Kết quả & In R1–R6: xếp hạng, quy tắc phụ, Tổng trọng tài quyết, chốt / mở khoá, tổng sắp, in / Excel / PDF |
| `c9a1a46` | Biên bản trận / lượt R8, R11, R12 và giấy chứng nhận R9 |
| `17a149e` | 1 hay 2 HCĐ Đối kháng, khổ A5, R6b "Tạm tính" khi còn sân chưa đồng bộ, giờ nhận / nguồn điểm Quyền & Võ nhạc, chặn đồng bộ ghi đè nội dung đã chốt |

File chính của Kết quả & In:
- Server: `server/services/results/index.js` (xếp hạng, chốt, quyết định, tổng sắp, `courtGaps`, `lockedContents`), `records.js` (biên bản), `server/shared/bracket-result.js` (nhánh, huy chương, 1 HCĐ), `server/shared/ranking.js`.
- Giao diện: `app/views/Management/Results/` (`ResultList`, `RankingDetail`, `MedalTally`, `PrintCenter`, `ResultPrintPages`, `ResultRecordPages`, `CourtGapBanner`, `LockDialogs`, `resultsUtils`).

Dữ liệu cần biết:
- Chốt kết quả: `config_values` key `result_lock`, child_key `'<dkId>|<nội dung>'`. Nhật ký: `result_log`. Quyết định: `result_decision`; với Đối kháng là `{ bronze: tên }`. Quy tắc: `ranking/rules` (`quyen`, `vonhac`, `bronze`, `dkBronze`, `tallyOrder`, `signers`).
- Điểm lượt Quyền / Võ nhạc: `competition_match_team.scores = { judge1..7, total, hidden, meta: { judgeN: { at, src: 'phone'|'manual' } } }`.
- Ba đường đồng bộ ghi kết quả, đều đã chặn nội dung đã chốt: `server/services/court/sync.js` (`decideMatch`, dùng cho LAN và USB), `server/services/sync/index.js` (`applyStagingChanges`, S1), `server/services/online/online.service.js` (S6).

E2E lần cuối (sau `17a149e`): toàn bộ **403 đạt / 5 lỗi**. RES-UI-01..06 đạt.
- Lỗi chập chờn đã biết: POR-M-04, BK-M-07, DK-M-08, DK-M-10, DK-M-11, QY-M-04, SYN-M-05, SET-02 (đạt khi chạy lại).
- Lỗi do môi trường, chưa xử lý: SEC-M-01 (electron-builder / devDependencies), DEP-04-A (build trang quản trị không theo base `/admin/`).

## Kế hoạch giai đoạn 2

Thứ tự gợi ý; ước lượng là tương đối. ❓ = cần người dùng hoặc dev chốt trước khi code.

1. **Việc nhỏ còn sót của Kết quả & In**
   - Trận tranh hạng ba (cấu hình 1 HCĐ) đang vẽ ở cột đầu của sơ đồ nhánh: cho nó một vị trí riêng cạnh chung kết (`ResultBracket.jsx`, `layoutBracket`).
   - R6b: hiện máy coi mọi trận chưa có kết quả của sân khác là "thiếu", kể cả trận chưa thi. ❓ Có cần trao đổi trạng thái trận (IN/FIN) giữa các máy để chỉ báo trận đã thi mà chưa gửi không? Muốn vậy phải thêm vào gói đồng bộ ở `court/sync.js`.
2. **Quy tắc cần chốt rồi mới làm**
   - ❓ Bước nhập điểm tay Quyền: Figma ghi số nguyên, còn code và test QY-M-03 đang dùng bước 0.01.
   - ❓ S3: định dạng mã bản quyền khác Figma; phạm vi khoá khi `requireOnline`; số "máy đã dùng"; ghim / bỏ ghim máy từ app.
   - ❓ S2: thứ tự bước khôi phục khác Figma; API dọn dữ liệu vẫn cho xoá bảng cấu hình.
3. **Thay đổi vừa / logic mới**
   - Nhập thời gian dạng phút:giây (M7, B2).
   - Tách loại Quyền (M2).
   - A3 / BUG-23.
   - Làm lại trận (B1b).
4. **Tính năng mới: lịch thi đấu theo sân.** Đánh số trận liên tục cho từng sân (D4 Figma: "Sân A, trận 37–46"), nối với Chia sân (`/management/court-split`) và Nhóm sân.
5. **Lệch Figma ở luồng S (ghi trong PR #6)**
   - S5: chưa đếm số trận chưa đấu.
   - S6: báo nhận (ack) chưa có thử lại; vị trí banner khác Figma.
   - S1: tên máy và tên sân; mã máy quá dài; cột Khác biệt chỉ đếm số dòng; "Gửi tiếp" có thể gửi lặp lô đã lưu một phần; trang duyệt vẫn hiện mục đã áp dụng; chỉ liệt kê gói đang chờ duyệt.
6. **S7 (gửi tin / tạm ngưng giám định qua socket).** Chờ phía app mobile (`docs/MOBILE_CLIENT_PROTOCOL.md`).
7. **Ổn định e2e.** Làm các case chập chờn ở trên chạy ổn định (thường do chờ hộp thoại hoặc màn phụ chưa đủ lâu); xử lý SEC-M-01 và DEP-04-A nếu dev xác nhận thuộc phạm vi.

Mỗi hạng mục làm theo nhịp: đọc Figma / code → sửa → build → chụp màn hình kiểm tra → thêm hoặc cập nhật case e2e → chạy suite liên quan rồi chạy toàn bộ → báo kết quả và hỏi trước khi commit.
