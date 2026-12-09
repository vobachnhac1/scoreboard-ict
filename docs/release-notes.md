# Ghi chú phát hành đa ngôn ngữ: kênh desktop và điện thoại

## Mục tiêu

- Người dùng đọc ghi chú phát hành bằng đúng ngôn ngữ giao diện đang chọn (VI hoặc EN).
- Một nguồn duy nhất cho cả app Bảng Điểm (desktop) và app Chấm Điểm (điện thoại).
- App bản cũ vẫn đọc được, không lỗi.
- Điện thoại ở sân không có internet vẫn nhận được ghi chú.

## Nguồn ghi chú

`server/config/release-notes.json`, đi kèm trong bộ cài desktop:

```json
{
  "desktop": { "version": "2.0.2", "notes": { "vi": ["..."], "en": ["..."] } },
  "judge":   { "version": "1.0.1", "notes": { "vi": ["..."], "en": ["..."] } }
}
```

Quy ước viết:

- Mỗi phần tử là một dòng, không có dấu đầu dòng và không có dấu chấm cuối câu.
- Dòng đầu là câu tóm tắt. Thông báo nhỏ của desktop chỉ hiện dòng này.
- Tiếng Việt là bắt buộc. Tiếng Anh nên có, nếu thiếu thì app hiện tiếng Việt.
- Thêm ngôn ngữ mới chỉ cần thêm khoá (ví dụ `"th"`), không phải sửa định dạng.

## Kênh desktop (bộ tự cập nhật)

```
release-notes.json ──scripts/release-notes.js──▶ dist/latest.yml, latest-mac.yml ──▶ digisports.com.vn/downloads
                                                        │
                                   electron-updater (giữ nguyên mọi trường của yml)
                                                        │
                                electron.js updateState.notes ──▶ UpdateToast / UpdateManager
```

Mỗi file `latest*.yml` có hai trường:

| Trường | Dạng | Ai đọc |
|---|---|---|
| `notes` | `{ vi: [...], en: [...] }` | App từ 2.0.3 |
| `releaseNotes` | Chuỗi: dòng tiếng Việt, dòng `English`, rồi dòng tiếng Anh | App 2.0.2 trở về trước |

App chọn ghi chú trong `app/common/releaseNotes.js`, hàm `pickReleaseNotes`, theo thứ tự:

1. `notes[ngôn ngữ giao diện]`
2. `notes.vi`, rồi `notes.en`
3. `releaseNotes`, tách theo dòng `English` nếu có

Ngôn ngữ giao diện lấy từ redux `state.language.language` (`VI` hoặc `EN`). Đổi ngôn ngữ thì ghi chú đổi theo ngay.

## Kênh điện thoại (qua máy chủ trên desktop, mạng LAN)

```
release-notes.json (mục judge) ──▶ check-active trả app_release { version, notes } ──▶ app Chấm Điểm
```

- Desktop gửi `app_release` cùng `min_app_version` trong phản hồi `POST /api/config/client/check-active`.
- Điện thoại tự chọn ngôn ngữ, theo cùng thứ tự lùi như desktop. App hiện chỉ có giao diện tiếng Việt, nên dùng `vi`. Khi app có đa ngôn ngữ, chỉ cần truyền ngôn ngữ hiện tại vào.
- Điện thoại chỉ hiện ghi chú khi bản đang cài cũ hơn `app_release.version`. Ghi chú hiện ở màn "Cần cập nhật app" và trong thẻ phiên bản.
- Desktop bản cũ không gửi `app_release`, điện thoại không hiện gì thêm.

## Quy trình phát hành

1. Sửa `server/config/release-notes.json`:
   - Desktop: `desktop.version` phải trùng `package.json`, script sẽ dừng nếu lệch.
   - Điện thoại: khi phát hành app Chấm Điểm mới, sửa `judge.version` và `judge.notes`. Bản desktop kế tiếp sẽ mang ghi chú này tới các sân.
2. Build desktop như thường lệ.
3. Chạy `node scripts/release-notes.js` để ghi ghi chú vào `dist/latest*.yml`.
4. Đưa bộ cài và `latest*.yml` lên `~/deploy/management-license-customer/downloads`.
