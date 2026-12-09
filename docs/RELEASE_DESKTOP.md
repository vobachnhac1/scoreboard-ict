# Phát hành app Bảng Điểm (desktop)

App desktop phát hành qua hai kênh:

| Kênh | Người dùng nhận bản mới | Lệnh build |
|---|---|---|
| Tải trực tiếp (Windows, Mac) | App tự cập nhật từ `digisports.com.vn/downloads` | `npm run dist:mac:release` + build Windows |
| Mac App Store | Qua App Store, sau khi Apple duyệt | `npm run release:mas` |

## Chuẩn bị chung

1. Đứng trên `master` đã cập nhật: `git checkout master && git pull --ff-only`.
2. Nâng `version` trong `package.json` (ví dụ `2.0.3` lên `2.0.4`).
3. Viết ghi chú phát hành tiếng Việt và tiếng Anh trong `server/config/release-notes.json`, mục `desktop`, và đặt `desktop.version` trùng với `package.json`. Quy ước viết ghi chú xem trong [release-notes.md](release-notes.md).
4. Commit hai file trên vào một nhánh `release/<phiên bản>` rồi mở PR vào `master`.

## Kênh tải trực tiếp

Cần có:

- Chứng chỉ `Developer ID Application: Nhac Vo Bach (9594ARL667)` trong Keychain.
- Hồ sơ notarize lưu trong Keychain với tên `notary`. Kiểm tra bằng `xcrun notarytool history --keychain-profile notary`.
- SSH vào máy chủ `vmadmin@103.147.123.95`.

Bước build xoá cả thư mục `public/`, nên trước khi build phải lưu tạm các file chưa commit trong đó (thư mục `brand/`), xong thì chép trả lại.

```bash
# 1. Build Mac (ký, notarize, DMG và ZIP cho Intel, Apple Silicon) và Windows (bộ cài và Portable)
npm run dist:mac:release && npm run build && npx electron-builder --win --publish never

# 2. Trả máy dev về như cũ
git checkout -- public
npm run rebuild:native

# 3. Ghi ghi chú phát hành vào dist/latest.yml và dist/latest-mac.yml
npm run release:notes

# 4. Đưa lên máy chủ: bộ cài trước, latest*.yml sau cùng
#    Máy đang chạy chỉ thấy bản mới khi latest*.yml đã đổi
V=2.0.4
H=vmadmin@103.147.123.95
D=deploy/management-license-customer/downloads
ssh $H "cd ~/$D && cp latest.yml latest.yml.bak-prev && cp latest-mac.yml latest-mac.yml.bak-prev"
cd dist
rsync -a --partial DigiSports-Setup-$V.exe* DigiSports-$V-Portable.exe DigiSports-$V-mac-* $H:$D/
rsync -a latest.yml latest-mac.yml $H:$D/

# 5. Kiểm tra qua tên miền
curl -sI https://digisports.com.vn/downloads/DigiSports-Setup-$V.exe | head -1
curl -s https://digisports.com.vn/downloads/latest.yml | grep ^version
```

Sau khi phát hành:

- Sửa `APP_VERSION` trong `src/public/pages/IntroductionPage.jsx` của repo `2026-quanly-khachhang` cho nút tải trên trang chủ, rồi chạy `./scripts/deploy.sh`.
- Trên máy chủ chỉ giữ bản mới nhất và một bản trước đó. Xoá các bản cũ hơn khỏi thư mục `downloads`.
- Muốn quay lại bản trước: chép `latest.yml.bak-prev` và `latest-mac.yml.bak-prev` đè lên `latest.yml` và `latest-mac.yml`.

## Kênh Mac App Store (Transporter)

Cần có:

- Hai chứng chỉ trong Keychain: `3rd Party Mac Developer Application` và `3rd Party Mac Developer Installer` (Nhac Vo Bach, 9594ARL667).
- File `build/mas.provisionprofile`, bản dành cho Mac App Store, tải từ Apple Developer. File này không nằm trong git.
- Ứng dụng Transporter, cài từ App Store.

### Lệnh

```bash
npm run release:mas -- --check          # chỉ kiểm tra điều kiện, không build
npm run release:mas                     # build, số build bằng version trong package.json
npm run release:mas -- --open           # build xong mở sẵn Transporter với gói vừa build
npm run release:mas -- --build 2.0.30   # nộp lại cùng phiên bản, số build phải lớn hơn lần trước
```

Script `scripts/build-mas.sh` tự làm:

1. Kiểm tra chứng chỉ, provisioning profile và Transporter. Cảnh báo nếu còn thay đổi chưa commit.
2. Lưu tạm các file chưa commit trong `public/`.
3. Build gói universal, chạy được trên cả Intel và Apple Silicon. Số build (`CFBundleVersion`) đặt theo version hoặc theo `--build`.
4. Kiểm tra chữ ký gói, chữ ký app, phiên bản, số build và kiến trúc.
5. Trả máy dev về như cũ: chép lại file trong `public/` và build lại module native. Bước này vẫn chạy cả khi build lỗi.

Gói tạo ra: `dist/mas-universal/DigiSports-<version>-mac-universal.pkg`. Log build nằm ở `dist/build-mas.log`.

### Nộp lên App Store Connect

1. Mở Transporter (hoặc dùng `--open`), kéo gói vào, bấm **Deliver**.
2. Trên App Store Connect, chọn build vừa tải lên cho phiên bản mới.
3. Trong **App Review Notes**, giải thích quyền `com.apple.security.network.server`: máy chấm chạy máy chủ trong mạng nội bộ để điện thoại của giám định kết nối và gửi điểm. App chỉ nhận kết nối trong mạng LAN của sân thi đấu, không mở dịch vụ ra internet.
4. Gửi duyệt.

### Lỗi hay gặp

| Lỗi | Cách xử lý |
|---|---|
| Transporter báo số build đã tồn tại | Build lại với `--build` lớn hơn lần trước, ví dụ `2.0.30` |
| Thiếu chứng chỉ trong Keychain | Tải chứng chỉ từ Apple Developer, mở file `.cer` để thêm vào Keychain |
| Thiếu `build/mas.provisionprofile` | Tải profile "Mac App Store" của `com.digisports.desktop` về, đổi tên thành `build/mas.provisionprofile` |
| Build lỗi giữa chừng | Xem `dist/build-mas.log`. Script đã tự trả máy dev về như cũ |
