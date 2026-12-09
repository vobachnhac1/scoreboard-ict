#!/usr/bin/env bash
# Build bản Mac App Store (.pkg universal) để nộp qua Transporter.
#
#   npm run release:mas                    # số build = version trong package.json
#   npm run release:mas -- --build 2.0.30  # nộp lại cùng phiên bản: số build phải lớn hơn lần trước
#   npm run release:mas -- --open          # build xong mở Transporter với gói vừa build
#   npm run release:mas -- --check         # chỉ kiểm tra điều kiện, không build
#
# Script tự làm:
#   - Kiểm tra chứng chỉ ký, provisioning profile, Transporter
#   - Lưu tạm file chưa commit trong public/ (bước build xoá cả thư mục) và trả lại khi xong, kể cả khi lỗi
#   - Build với CFBundleVersion = số build (package.json đang ghi cố định buildVersion cũ)
#   - Kiểm tra chữ ký gói, chữ ký app, phiên bản, kiến trúc
#   - Build lại module native cho máy dev để `yarn dev:watch` chạy tiếp được
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

TEAM_ID="9594ARL667"
APP_CERT="3rd Party Mac Developer Application: Nhac Vo Bach (${TEAM_ID})"
INSTALLER_CERT="3rd Party Mac Developer Installer: Nhac Vo Bach (${TEAM_ID})"
PROFILE="build/mas.provisionprofile"
OUT_DIR="dist/mas-universal"
LOG="dist/build-mas.log"

VERSION="$(node -p "require('./package.json').version")"
BUILD="$VERSION"
OPEN_TRANSPORTER=0
CHECK_ONLY=0

usage() { sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --build) BUILD="${2:?Thiếu số build sau --build}"; shift 2 ;;
    --open) OPEN_TRANSPORTER=1; shift ;;
    --check) CHECK_ONLY=1; shift ;;
    -h|--help) usage 0 ;;
    *) echo "Không hiểu tham số: $1"; usage 1 ;;
  esac
done

ok()   { printf '  \033[32m✓\033[0m %s\n' "$1"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$1"; }
fail() { printf '  \033[31m✗\033[0m %s\n' "$1"; exit 1; }
step() { printf '\n\033[1m==> %s\033[0m\n' "$1"; }

# ---------------------------------------------------------------- kiểm tra
step "Kiểm tra trước khi build (phiên bản ${VERSION}, số build ${BUILD})"
[ "$(uname -s)" = "Darwin" ] || fail "Chỉ build được trên macOS"
[[ "$BUILD" =~ ^[0-9]+(\.[0-9]+){0,2}$ ]] || fail "Số build phải dạng 1, 1.2 hoặc 1.2.3 (đang là ${BUILD})"
[ -f "$PROFILE" ] && ok "Provisioning profile ${PROFILE}" || fail "Thiếu ${PROFILE} (tải từ Apple Developer, bản Mac App Store)"
IDS="$(security find-identity -v 2>/dev/null)"
grep -qF "$APP_CERT" <<<"$IDS" && ok "Chứng chỉ ký app" || fail "Thiếu chứng chỉ trong Keychain: ${APP_CERT}"
grep -qF "$INSTALLER_CERT" <<<"$IDS" && ok "Chứng chỉ ký gói" || fail "Thiếu chứng chỉ trong Keychain: ${INSTALLER_CERT}"
[ -d /Applications/Transporter.app ] && ok "Transporter đã cài" || warn "Chưa cài Transporter (App Store) – vẫn build được"
BRANCH="$(git branch --show-current)"
DIRTY="$(git status --porcelain --untracked-files=no -- . ':!database.sqlite' ':!public' | head -5)"
[ -z "$DIRTY" ] && ok "Nhánh ${BRANCH}, không có thay đổi chưa commit" || warn "Nhánh ${BRANCH} có thay đổi chưa commit – gói sẽ chứa cả các thay đổi này:"$'\n'"$DIRTY"

[ "$CHECK_ONLY" = 1 ] && { step "Đủ điều kiện build"; exit 0; }

# ---------------------------------------------------------------- lưu public/
BACKUP="$(mktemp -d "${TMPDIR:-/tmp}/build-mas-public.XXXXXX")"
git ls-files --others --exclude-standard public > "$BACKUP/.list"
if [ -s "$BACKUP/.list" ]; then
  rsync -aR --files-from="$BACKUP/.list" ./ "$BACKUP/files/"
fi

restore() {
  local code=$?
  step "Trả máy dev về như cũ"
  git checkout -- public 2>/dev/null || true
  if [ -d "$BACKUP/files" ]; then rsync -a "$BACKUP/files/" ./ && ok "Đã trả $(wc -l < "$BACKUP/.list" | tr -d ' ') file chưa commit trong public/"; fi
  rm -rf "$BACKUP"
  if npm run rebuild:native >/dev/null 2>&1; then ok "Module native build lại cho máy dev"; else warn "Build lại module native lỗi – chạy tay: npm run rebuild:native"; fi
  [ $code -ne 0 ] && printf '\n\033[31mBuild lỗi (mã %s). Xem log: %s\033[0m\n' "$code" "$ROOT/$LOG"
  exit $code
}
trap restore EXIT

# ---------------------------------------------------------------- build
step "Build (mất vài phút, log: ${LOG})"
mkdir -p dist
rm -rf "$OUT_DIR"
{
  npm run prebuild:mac:universal
  npx --no-install electron-builder --mac mas --universal -c.buildVersion="$BUILD" --publish never
} > "$LOG" 2>&1
ok "Build xong"

# ---------------------------------------------------------------- kiểm tra gói
step "Kiểm tra gói"
PKG="$(ls "$OUT_DIR"/*.pkg 2>/dev/null | head -1)"
APP="$OUT_DIR/DigiSports.app"
[ -f "$PKG" ] || fail "Không thấy file .pkg trong ${OUT_DIR}"
pkgutil --check-signature "$PKG" | grep -qF "$INSTALLER_CERT" && ok "Gói ký bằng ${INSTALLER_CERT}" || fail "Gói không ký bằng ${INSTALLER_CERT}"
codesign --verify --deep --strict "$APP" 2>/dev/null && ok "Chữ ký app hợp lệ" || fail "codesign --verify lỗi cho ${APP}"
PLIST="$APP/Contents/Info.plist"
SHORT="$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$PLIST")"
BUNDLE="$(/usr/libexec/PlistBuddy -c 'Print CFBundleVersion' "$PLIST")"
[ "$SHORT" = "$VERSION" ] && ok "Phiên bản ${SHORT}" || fail "Phiên bản trong app là ${SHORT}, không phải ${VERSION}"
[ "$BUNDLE" = "$BUILD" ] && ok "Số build ${BUNDLE}" || fail "Số build trong app là ${BUNDLE}, không phải ${BUILD}"
ARCHS="$(lipo -archs "$APP/Contents/MacOS/DigiSports" 2>/dev/null || true)"
[[ "$ARCHS" == *x86_64* && "$ARCHS" == *arm64* ]] && ok "Universal (${ARCHS})" || fail "App không phải universal (${ARCHS:-không đọc được})"
if codesign -d --entitlements - --xml "$APP" 2>/dev/null | grep -q "com.apple.security.network.server"; then
  warn "Có quyền network.server (máy chấm nhận kết nối từ điện thoại) – nhớ ghi giải thích trong App Review Notes"
fi

step "Xong"
echo "  Gói: $ROOT/$PKG ($(du -h "$PKG" | cut -f1))"
echo "  Nộp: mở Transporter, kéo gói vào, bấm Deliver"
if [ "$OPEN_TRANSPORTER" = 1 ]; then open -a Transporter "$PKG" && ok "Đã mở Transporter với gói vừa build"; fi
