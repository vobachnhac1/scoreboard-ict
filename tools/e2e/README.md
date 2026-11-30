# Kiểm thử toàn luồng (local)

Quy trình được kiểm: bản quyền → chuẩn bị giải → kết nối giám định → thi đấu (Đối kháng, Quyền, Võ nhạc) → sau giải → sao lưu/khôi phục → đồng bộ LAN → quản trị khách hàng → cổng khách hàng → bảo mật → triển khai.

Mọi thứ chạy trên máy bạn (Docker + Node), **không đụng máy chủ thật**.

## Cần có
- Docker, Node 20+.
- Các repo đặt cạnh nhau: `scoreboard-ict`, `2026-quanly-banquyen-be`, `2026-quanly-banquyen-admin`, `2026-quanly-khachhang` (web khách hàng, tên cũ `2026-digisports-web`). Nếu để chỗ khác thì đặt `BE_REPO` / `ADMIN_REPO` / `WEB_REPO`.
- `scoreboard-ict` đã `npm install` và better-sqlite3 đã build cho Electron.

## Dùng nhanh
```bash
cd tools/e2e
./stack.sh up          # Postgres + MinIO + backend :3092 + trang quản trị :5173 + trang chủ/cổng khách hàng :5174 + dữ liệu demo
./stack.sh test        # chạy kiểm thử tự động → reports/checklist.html
open reports/checklist.html
```

Kiểm thử thủ công với app thật:
```bash
./stack.sh desktop     # mở app desktop thật trỏ vào backend local (cổng 6789 phải trống)
./stack.sh judges 5    # giả lập 5 điện thoại giám định nối vào app (gõ "help" để xem lệnh)
./stack.sh status      # xem các thành phần đang chạy
./stack.sh logs be     # log backend (be | admin | web | desktop)
./stack.sh down        # dừng (giữ dữ liệu)  ·  ./stack.sh down --purge  xoá sạch
```
Tài khoản và key demo nằm ở `.run/credentials.txt`. Muốn tạo lại thì chạy `./stack.sh seed`.

## Checklist HTML
- Mỗi case có mã, nhóm theo quy trình, **Happy case / Case lỗi**, mức ưu tiên P0–P2, các bước và kết quả mong đợi.
- Case **tự động** có sẵn kết quả (Đạt / Lỗi / Bỏ qua) kèm chi tiết lỗi. Bạn vẫn có thể xác nhận lại bằng tay (✓ / ✗).
- Case **thủ công**: bấm Đạt / Lỗi / Bỏ qua và ghi chú. Dữ liệu này lưu trong trình duyệt (localStorage) theo từng lần chạy.
- Lọc theo trạng thái, loại, mức ưu tiên, hoặc tìm theo nội dung. Nút "Xuất kết quả (CSV)" để gửi báo cáo.
- Mỗi lần chạy lưu thêm một bản `reports/checklist-<thời gian>.html` để đối chiếu.

## Chạy chọn lọc
```bash
node tools/e2e/run.mjs --suite backend,web     # theo suite
node tools/e2e/run.mjs --grep "sao lưu"        # theo mã / tiêu đề case
```
Các suite có trong `suites/`:
- `smoke`: môi trường.
- `backend`: bản quyền, khách hàng, sao lưu MinIO, cổng khách hàng, phân quyền.
- `web`: giao diện trang quản trị (và cổng cũ còn trong app quản trị), trình duyệt headless.
- `web-customer`: trang chủ + cổng khách hàng ở web riêng (`2026-quanly-khachhang`), trình duyệt headless.
- Các suite desktop: chuẩn bị giải, chấm điểm qua giả lập giám định, license desktop, sao lưu/khôi phục, đồng bộ LAN, điện thoại dùng chung.

## Cách hoạt động
- Server desktop được chạy độc lập cho từng suite: Electron ở chế độ Node, cổng riêng qua `DESKTOP_PORT`, DB riêng trong `.run/`. Nhờ vậy test chạy song song được với app bạn đang mở mà không đụng nhau.
- Backend local dùng Postgres trong Docker. Schema được tạo từ entity, rồi chạy `migration:client-portal` (cùng script dùng cho production).
- MinIO local thay cho kho sao lưu thật, hạn mức mặc định 300 MB mỗi khách hàng.
- Viết thêm case: xem `AGENT_BRIEF.md` (quy ước suite) và `cases/manual-*.mjs` (case thủ công).

## Biến môi trường
| Biến | Mặc định |
|---|---|
| `BE_PORT` / `ADMIN_PORT` / `WEB_PORT` | 3092 / 5173 / 5174 |
| `PG_PORT` / `MINIO_PORT` | 5441 / 9010 |
| `SA_PASSWORD` | `Audit@12345` (superadmin `sysadmin`) |
| `MINIO_IMAGE` | `minio/minio:latest`, nếu không có thì dùng `bitnamilegacy/minio` |
| `CHROME_PATH` | tự tìm Chromium của Playwright hoặc Google Chrome |
