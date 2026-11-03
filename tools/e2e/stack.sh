#!/usr/bin/env bash
# Dựng toàn bộ hệ thống chạy LOCAL để kiểm thử (không đụng máy chủ thật):
#   Postgres + MinIO (docker) → backend bản quyền (NestJS) → trang quản trị (Vite) → web khách hàng / trang chủ (Vite) → dữ liệu demo
#   App desktop thật (Electron) trỏ vào backend local: ./stack.sh desktop
#
#   ./stack.sh up            dựng/khởi động mọi thứ + tạo dữ liệu demo (in tài khoản ở cuối)
#   ./stack.sh desktop [--build]   mở app desktop thật (cổng 6789 phải trống) với DB riêng trong .run/desktop-ui
#   ./stack.sh judges [n]    giả lập n điện thoại giám định nối vào app desktop (mặc định 3)
#   ./stack.sh test [args]   chạy kiểm thử tự động → reports/checklist.html
#   ./stack.sh status | logs [be|admin|web|desktop] | down [--purge]
#
# Đường dẫn repo khác mặc định là thư mục anh em của scoreboard-ict; đổi bằng BE_REPO / ADMIN_REPO / WEB_REPO.
set -euo pipefail

E2E_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESKTOP_REPO="$(cd "$E2E_DIR/../.." && pwd)"
DOCS="$(cd "$DESKTOP_REPO/.." && pwd)"
BE_REPO="${BE_REPO:-$DOCS/2026-quanly-banquyen-be}"
ADMIN_REPO="${ADMIN_REPO:-$DOCS/2026-quanly-banquyen-admin}"
# Web khách hàng / trang chủ: repo 2026-quanly-khachhang (tên cũ: 2026-digisports-web)
if [ -z "${WEB_REPO:-}" ]; then WEB_REPO="$DOCS/2026-quanly-khachhang"; [ -d "$WEB_REPO" ] || WEB_REPO="$DOCS/2026-digisports-web"; fi
RUN="$E2E_DIR/.run"; mkdir -p "$RUN"

PG_NAME="${PG_NAME:-sb-e2e-pg}";       PG_PORT="${PG_PORT:-5441}"; PG_DB="${PG_DB:-license_e2e}"
MINIO_NAME="${MINIO_NAME:-sb-e2e-minio}"; MINIO_PORT="${MINIO_PORT:-9010}"
MINIO_USER="${MINIO_USER:-e2eminio}";  MINIO_PASS="${MINIO_PASS:-e2eminio-secret-123}"
BE_PORT="${BE_PORT:-3092}";            ADMIN_PORT="${ADMIN_PORT:-5173}"; WEB_PORT="${WEB_PORT:-5174}"
SA_PASSWORD="${SA_PASSWORD:-Audit@12345}"
BE_URL="http://127.0.0.1:$BE_PORT/api/v1"
ELECTRON="$DESKTOP_REPO/node_modules/.bin/electron"

c_ok() { printf "\033[32m✔\033[0m %s\n" "$*"; }
c_info() { printf "\033[36m•\033[0m %s\n" "$*"; }
c_warn() { printf "\033[33m!\033[0m %s\n" "$*"; }
c_err() { printf "\033[31m✘\033[0m %s\n" "$*" >&2; }
port_busy() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }
pid_alive() { [ -f "$1" ] && kill -0 "$(cat "$1")" 2>/dev/null; }
wait_http() { # url timeout_s
  local i=0; while [ $i -lt "$2" ]; do curl -s -o /dev/null "$1" && return 0; sleep 1; i=$((i+1)); done; return 1; }

be_env() {
  cat <<EOF
NODE_ENV=development
PORT=$BE_PORT
API_PREFIX=api/v1
DB_HOST=127.0.0.1
DB_PORT=$PG_PORT
DB_USERNAME=postgres
DB_PASSWORD=postgres
DB_DATABASE=$PG_DB
JWT_SECRET=local-e2e-secret-0123456789abcdef0123456789
JWT_EXPIRATION=1d
SUPERADMIN_PASSWORD=$SA_PASSWORD
MINIO_ENDPOINT=127.0.0.1
MINIO_PORT=$MINIO_PORT
MINIO_ACCESS_KEY=$MINIO_USER
MINIO_SECRET_KEY=$MINIO_PASS
MINIO_BUCKET=scoreboard-backups
PORTAL_URL=http://127.0.0.1:$([ -d "$WEB_REPO" ] && echo "$WEB_PORT" || echo "$ADMIN_PORT")
MAIL_HOST=127.0.0.1
MAIL_PORT=1025
LOG_DIR=$RUN/be-logs
EOF
}

start_docker() {
  command -v docker >/dev/null || { c_err "Cần Docker"; exit 1; }
  if docker ps --format '{{.Names}}' | grep -qx "$PG_NAME"; then c_ok "Postgres đang chạy ($PG_NAME :$PG_PORT)";
  elif docker ps -a --format '{{.Names}}' | grep -qx "$PG_NAME"; then docker start "$PG_NAME" >/dev/null; c_ok "Khởi động lại Postgres";
  else
    port_busy "$PG_PORT" && { c_err "Cổng $PG_PORT đang bận – đặt PG_PORT khác"; exit 1; }
    # Cùng múi giờ với máy chạy backend (như production) – cột created_at dùng now() của DB
    local tz; tz="${PG_TZ:-$(readlink /etc/localtime 2>/dev/null | sed 's#.*zoneinfo/##')}"; tz="${tz:-UTC}"
    docker run -d --name "$PG_NAME" -e POSTGRES_PASSWORD=postgres -e TZ="$tz" -p "$PG_PORT:5432" postgres:16-alpine -c timezone="$tz" >/dev/null; c_ok "Tạo Postgres ($PG_NAME :$PG_PORT, múi giờ $tz)"
  fi
  if docker ps --format '{{.Names}}' | grep -qx "$MINIO_NAME"; then c_ok "MinIO đang chạy ($MINIO_NAME :$MINIO_PORT)";
  elif docker ps -a --format '{{.Names}}' | grep -qx "$MINIO_NAME"; then docker start "$MINIO_NAME" >/dev/null; c_ok "Khởi động lại MinIO";
  else
    port_busy "$MINIO_PORT" && { c_err "Cổng $MINIO_PORT đang bận – đặt MINIO_PORT khác"; exit 1; }
    local started=""
    for img in ${MINIO_IMAGE:-minio/minio:latest bitnamilegacy/minio:2025.7.23 bitnami/minio:latest}; do
      if docker image inspect "$img" >/dev/null 2>&1 || docker pull -q "$img" >/dev/null 2>&1; then
        if [[ "$img" == minio/* ]]; then
          docker run -d --name "$MINIO_NAME" -p "$MINIO_PORT:9000" -e MINIO_ROOT_USER="$MINIO_USER" -e MINIO_ROOT_PASSWORD="$MINIO_PASS" "$img" server /data >/dev/null
        else
          docker run -d --name "$MINIO_NAME" -p "$MINIO_PORT:9000" -e MINIO_ROOT_USER="$MINIO_USER" -e MINIO_ROOT_PASSWORD="$MINIO_PASS" "$img" >/dev/null
        fi
        started="$img"; break
      fi
    done
    [ -n "$started" ] || { c_err "Không tải được image MinIO (đặt MINIO_IMAGE=<image có sẵn>)"; exit 1; }
    c_ok "Tạo MinIO từ $started (:$MINIO_PORT)"
  fi
  local i=0; until docker exec "$PG_NAME" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; i=$((i+1)); [ $i -gt 30 ] && { c_err "Postgres không sẵn sàng"; exit 1; }; done
  docker exec "$PG_NAME" psql -U postgres -tc "SELECT 1 FROM pg_database WHERE datname='$PG_DB'" | grep -q 1 \
    || { docker exec "$PG_NAME" psql -U postgres -c "CREATE DATABASE $PG_DB" >/dev/null; c_ok "Tạo database $PG_DB"; }
  wait_http "http://127.0.0.1:$MINIO_PORT/minio/health/live" 40 || { c_err "MinIO không sẵn sàng"; exit 1; }
}

start_be() {
  if pid_alive "$RUN/be.pid" && wait_http "http://127.0.0.1:$BE_PORT/api/docs" 2; then c_ok "Backend đang chạy ($BE_URL)"; return; fi
  port_busy "$BE_PORT" && { c_err "Cổng $BE_PORT đang bận bởi tiến trình khác – tắt nó hoặc đặt BE_PORT khác"; exit 1; }
  [ -d "$BE_REPO" ] || { c_err "Không thấy repo backend: $BE_REPO"; exit 1; }
  be_env > "$RUN/be.env"; mkdir -p "$RUN/be-logs"
  ( cd "$BE_REPO"
    [ -d node_modules ] || { c_info "Cài thư viện backend…"; npm ci --no-audit --no-fund >/dev/null; }
    c_info "Build backend…"; npx nest build >/dev/null 2>&1 || true
    [ -f dist/main.js ] || { c_err "Build backend thất bại (cd $BE_REPO && npx nest build)"; exit 1; }
    set -a; . "$RUN/be.env"; set +a
    # Tạo schema trên DB trống bằng entity đã build (trước khi app chạy các script migration cũ)
    node -e "
      const { DataSource } = require('typeorm');
      const ds = new DataSource({ type: 'postgres', host: '127.0.0.1', port: +process.env.DB_PORT, username: 'postgres', password: 'postgres',
        database: process.env.DB_DATABASE, entities: [process.cwd() + '/dist/database/entities/*.entity.js'], synchronize: true });
      ds.initialize().then(() => ds.destroy()).catch((e) => { console.error(e.message); process.exit(1); });"
    npm run -s migration:client-portal 2>&1 | grep -E "✅|❌" || true
    # Đăng ký giải trực tuyến (bỏ qua nếu backend chưa có script)
    if grep -q '"migration:online-registration"' package.json; then npm run -s migration:online-registration 2>&1 | grep -E "✅|❌" || true; fi
    npm run -s seed:superadmin >/dev/null 2>&1 || true
    nohup node dist/main.js > "$RUN/be.log" 2>&1 & echo $! > "$RUN/be.pid" )
  wait_http "http://127.0.0.1:$BE_PORT/api/docs" 60 || { c_err "Backend không lên – xem $RUN/be.log"; tail -20 "$RUN/be.log"; exit 1; }
  c_ok "Backend: $BE_URL  (Swagger: http://127.0.0.1:$BE_PORT/api/docs)"
}

start_admin() {
  if pid_alive "$RUN/admin.pid" && wait_http "http://127.0.0.1:$ADMIN_PORT" 2; then c_ok "Trang quản trị đang chạy (http://127.0.0.1:$ADMIN_PORT)"; return; fi
  if port_busy "$ADMIN_PORT"; then c_warn "Cổng $ADMIN_PORT đã có tiến trình khác (có thể Vite đang chạy sẵn) – dùng luôn"; return; fi
  ( cd "$ADMIN_REPO"
    [ -d node_modules ] || { c_info "Cài thư viện trang quản trị…"; npm ci --no-audit --no-fund >/dev/null; }
    VITE_API_URL="$BE_URL" VITE_SOCKET_URL="http://127.0.0.1:$BE_PORT" VITE_CUSTOMER_LOGIN_URL="http://127.0.0.1:$WEB_PORT/khach-hang/dang-nhap" nohup npx vite --host 127.0.0.1 --port "$ADMIN_PORT" --strictPort > "$RUN/admin.log" 2>&1 & echo $! > "$RUN/admin.pid" )
  wait_http "http://127.0.0.1:$ADMIN_PORT" 60 || { c_err "Vite không lên – xem $RUN/admin.log"; exit 1; }
  c_ok "Trang quản trị: http://127.0.0.1:$ADMIN_PORT/admin"
}

start_web() {
  [ -d "$WEB_REPO" ] || { c_warn "Không thấy repo web khách hàng: $WEB_REPO (bỏ qua)"; return; }
  if pid_alive "$RUN/web.pid" && wait_http "http://127.0.0.1:$WEB_PORT" 2; then c_ok "Web khách hàng đang chạy (http://127.0.0.1:$WEB_PORT)"; return; fi
  if port_busy "$WEB_PORT"; then c_warn "Cổng $WEB_PORT đã có tiến trình khác – dùng luôn"; return; fi
  ( cd "$WEB_REPO"
    [ -d node_modules ] || { c_info "Cài thư viện web khách hàng…"; npm install --no-audit --no-fund >/dev/null; }
    VITE_API_URL="$BE_URL" VITE_ADMIN_URL="http://127.0.0.1:$ADMIN_PORT/admin" nohup npx vite --host 127.0.0.1 --port "$WEB_PORT" --strictPort > "$RUN/web.log" 2>&1 & echo $! > "$RUN/web.pid" )
  wait_http "http://127.0.0.1:$WEB_PORT" 60 || { c_err "Web khách hàng không lên – xem $RUN/web.log"; exit 1; }
  c_ok "Trang chủ + cổng khách hàng: http://127.0.0.1:$WEB_PORT  (đăng nhập khách: /khach-hang/dang-nhap)"
}

seed_demo() {
  ( cd "$E2E_DIR" && BE_URL="$BE_URL" SA_PASSWORD="$SA_PASSWORD" node seed-demo.mjs > "$RUN/credentials.txt" ) \
    && cat "$RUN/credentials.txt" || c_warn "Tạo dữ liệu demo thất bại"
}

cmd_up() {
  start_docker; start_be; start_admin; start_web
  [ -d "$E2E_DIR/node_modules/playwright-core" ] || ( cd "$E2E_DIR" && npm install --no-audit --no-fund >/dev/null 2>&1 ) || true
  [ -f "$RUN/credentials.txt" ] && [ "${RESEED:-0}" != "1" ] && cat "$RUN/credentials.txt" || seed_demo
  echo
  c_info "Mở app desktop thật trỏ vào backend local:   $0 desktop"
  c_info "Chạy kiểm thử tự động + checklist HTML:       $0 test"
}

cmd_desktop() {
  port_busy 6789 && { c_err "Cổng 6789 đang bận (app desktop khác đang mở). Tắt app đó trước."; exit 1; }
  if [ "${1:-}" = "--build" ] || [ ! -f "$DESKTOP_REPO/public/app.bundle.js" ]; then
    c_info "Build giao diện desktop (webpack)…"; ( cd "$DESKTOP_REPO" && npx webpack --mode development >/dev/null ) && c_ok "Build xong"
  fi
  mkdir -p "$RUN/desktop-ui"
  ( cd "$RUN/desktop-ui" && env -u ELECTRON_RUN_AS_NODE NODE_ENV=development LICENSE_API_BASE="$BE_URL" \
      nohup "$DESKTOP_REPO/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron" "$DESKTOP_REPO" > "$RUN/desktop.log" 2>&1 & echo $! > "$RUN/desktop.pid" )
  # $! là tiến trình bọc (env/nohup) – ghi pid tiến trình Electron đang nghe :6789 để `down` tắt được app
  wait_http "http://127.0.0.1:6789/api/cloud/status" 60 && { L=$(lsof -tiTCP:6789 -sTCP:LISTEN 2>/dev/null | head -1); [ -n "$L" ] && echo "$L" > "$RUN/desktop.pid"; true; } && c_ok "App desktop đang chạy – DB riêng: $RUN/desktop-ui/database.sqlite" || c_warn "Chưa thấy server desktop – xem $RUN/desktop.log"
  [ -f "$RUN/credentials.txt" ] && grep -E "Key desktop" "$RUN/credentials.txt" || true
}

cmd_status() {
  docker ps --format '{{.Names}}' | grep -qx "$PG_NAME" && c_ok "Postgres  :$PG_PORT" || c_warn "Postgres  tắt"
  docker ps --format '{{.Names}}' | grep -qx "$MINIO_NAME" && c_ok "MinIO     :$MINIO_PORT" || c_warn "MinIO     tắt"
  curl -s -o /dev/null "http://127.0.0.1:$BE_PORT/api/docs" && c_ok "Backend   $BE_URL" || c_warn "Backend   tắt"
  curl -s -o /dev/null "http://127.0.0.1:$ADMIN_PORT" && c_ok "Quản trị  http://127.0.0.1:$ADMIN_PORT/admin" || c_warn "Quản trị  tắt"
  curl -s -o /dev/null "http://127.0.0.1:$WEB_PORT" && c_ok "Web khách http://127.0.0.1:$WEB_PORT/khach-hang/dang-nhap" || c_warn "Web khách tắt"
  curl -s -o /dev/null "http://127.0.0.1:6789/api/cloud/status" && c_ok "Desktop   http://127.0.0.1:6789 $(pid_alive "$RUN/desktop.pid" && echo '(do stack.sh mở)' || echo '(app khác)')" || c_warn "Desktop   tắt"
}

cmd_down() {
  for n in desktop web admin be; do
    if pid_alive "$RUN/$n.pid"; then kill "$(cat "$RUN/$n.pid")" 2>/dev/null || true; c_ok "Tắt $n"; fi
    rm -f "$RUN/$n.pid"
  done
  pkill -f "$ADMIN_REPO/node_modules/.bin/vite" 2>/dev/null || true
  pkill -f "$WEB_REPO/node_modules/.bin/vite" 2>/dev/null || true
  if [ "${1:-}" = "--purge" ]; then
    docker rm -f "$PG_NAME" "$MINIO_NAME" >/dev/null 2>&1 || true; rm -rf "$RUN"; c_ok "Đã xoá container + dữ liệu .run"
  else
    docker stop "$PG_NAME" "$MINIO_NAME" >/dev/null 2>&1 || true; c_ok "Dừng Postgres/MinIO (giữ dữ liệu; --purge để xoá)"
  fi
}

case "${1:-help}" in
  up) cmd_up ;;
  desktop) shift; cmd_desktop "$@" ;;
  judges) shift; node "$E2E_DIR/sim/judges.mjs" --url http://localhost:6789 --n "${1:-3}" ;;
  test) shift; KEEP=""; command -v caffeinate >/dev/null && KEEP="caffeinate -s -i"  # macOS: không cho máy ngủ giữa lúc test (socket bị ngắt)
    ( cd "$DESKTOP_REPO" && $KEEP env BE_PORT="$BE_PORT" ADMIN_PORT="$ADMIN_PORT" WEB_PORT="$WEB_PORT" SA_PASSWORD="$SA_PASSWORD" PG_PORT="$PG_PORT" PG_DB="$PG_DB" PG_NAME="$PG_NAME" MINIO_PORT="$MINIO_PORT" node tools/e2e/run.mjs "$@" ) ;;
  seed) RESEED=1 seed_demo ;;
  status) cmd_status ;;
  logs) tail -n 80 -f "$RUN/${2:-be}.log" ;;
  down) shift; cmd_down "${1:-}" ;;
  *) sed -n '2,13p' "$0" ;;
esac
