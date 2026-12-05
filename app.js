const express = require('express');
const http = require('http'); // <-- Dòng này quan trọng
const { createServer } = require('http');
const { Server } = require('socket.io');
const logger = require('morgan');
const cors = require('cors');
const path = require('path');
const bodyParser = require('body-parser');
const fs = require('fs');
const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Import Library
const { InitSocket } = require('./server/config/socket');
const { FetchInitApp } = require('./server/config/init-app');
const configRoutes = require('./server/routes/config.routes');

// Sub-Routes
// const commonRoutes = require('./server/routes/common.routes');

const competitionRoutes = require('./server/routes/competition.routes');
const competitionMatchRoutes = require('./server/routes/competition_match.routes');
const competitionMatchTeamRoutes = require('./server/routes/competition_match_team.routes');
const licenseRoutes = require('./server/routes/license.routes');
const syncRoutes = require('./server/routes/sync.routes');
const refereeRoutes = require('./server/routes/referee.routes');
const cloudRoutes = require('./server/routes/cloud.routes');
const courtRoutes = require('./server/routes/court.routes');


// Gói Giải trực tuyến (nhập từ file USB) có thể lớn hơn giới hạn mặc định 100 KB
app.use('/api/cloud/events', bodyParser.json({ limit: '50mb' }));
// Đồng bộ LAN: mỗi phần gửi tối đa 100 bản ghi "Danh sách tổng" (cả sheet Excel) → vượt xa 100 KB mặc định (HTTP 413)
app.use('/api/sync', bodyParser.json({ limit: '50mb' }));
// Nhóm sân: lô đồng bộ LAN và gói kết quả USB có thể lớn hơn 100kb mặc định
app.use('/api/court', bodyParser.json({ limit: '50mb' }));
// Bốc thăm: nhập cả tệp danh sách đăng ký (nhiều sheet)
app.use('/api/draw', bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));

// Serve exports directory for Excel files
app.use('/exports', express.static(path.join(__dirname, 'exports')));

// Serve uploads từ USER_DATA_PATH (khi build) hoặc local (khi dev)
let uploadsDir;

console.log(' NODE_ENV:', process.env.NODE_ENV);

if (process.env.NODE_ENV === 'development') {
  uploadsDir = path.join(__dirname, 'server/uploads');
  console.log(' Development mode - Using local uploads:', uploadsDir);
} else {
  uploadsDir = path.join(process.env.USER_DATA_PATH, 'uploads');
  console.log(' Production mode - Using USER_DATA_PATH:', uploadsDir);
}
// Tạo thư mục uploads nếu chưa tồn tại
const logosDir = path.join(uploadsDir, 'logos');
if (!fs.existsSync(logosDir)) {
  try {
    fs.mkdirSync(logosDir, { recursive: true });
    console.log(' Created uploads directory:', logosDir);
  } catch (error) {
    console.error(' Error creating uploads directory:', error);
  }
}

console.log(' Uploads directory:', uploadsDir);
app.use('/uploads', express.static(uploadsDir));

// allow cors
app.use(cors());

// set route in middleware
// CORS middleware
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
  next();
});

app.use('/api/config', configRoutes);
app.use('/api/license', licenseRoutes);
app.use('/api/sync', syncRoutes);
app.use('/api/cloud', cloudRoutes);
app.use('/api/court', courtRoutes);
app.use('/api/overview', require('./server/routes/overview.routes'));
app.use('/api/draw', require('./server/routes/draw.routes'));
app.use('/api/results', require('./server/routes/results.routes'));
// app.use('/api', commonRoutes);
// app.use('/api', championRoutes);
// app.use('/api', athleteRoutes);
app.use('/api', competitionRoutes);
app.use('/api', competitionMatchRoutes);
app.use('/api', competitionMatchTeamRoutes);
app.use('/api', refereeRoutes);

// Attach io instance to app for use in controllers
app.set('io', io);

// Khởi tạo socket
InitSocket(io);

// Gọi khi khởi tạo ứng dụng
const isDevelopment = process.env.NODE_ENV === 'development';

if (isDevelopment) {
  // Development: Khởi tạo ngay
  // console.log(' Development mode - Initializing app immediately');
  // FetchInitApp();
} else {
  // Production: Đợi USER_DATA_PATH từ Electron
  // console.log('process.env.USER_DATA_PATH: ', process.env.USER_DATA_PATH);

  if (process.env.USER_DATA_PATH) {
    // FetchInitApp();
  } else {
    // console.log('Chờ userDataPath...');
    let interval = setInterval(() => {
      if (process.env.USER_DATA_PATH) {
        clearInterval(interval);
        // FetchInitApp();
      }
    }, 1000);
  }
}
// Cổng mặc định 6789 (app Electron/renderer dùng cố định). Biến DESKTOP_PORT chỉ dùng khi chạy server
// độc lập để kiểm thử song song (tools/e2e), không ảnh hưởng bản phát hành.
const PORT = Number(process.env.DESKTOP_PORT) || 6789;
// Figma M18: ghi lại lỗi mở cổng (vd EADDRINUSE) để màn "Không khởi động được" nói đúng nguyên nhân
server.on('error', (err) => {
  global.__dsServerStartError = { code: err.code || 'ERROR', message: err.message, port: PORT };
  console.error('Không mở được cổng máy chủ:', err.message);
});
// Màn M18 "Thử lại": mở lại cổng nếu lần trước không mở được
global.__dsServerListen = () => {
  if (!server.listening) server.listen(PORT);
};
server.listen(PORT, () => {
  console.log(`Server đang chạy tại http://localhost:${PORT}`);
  // Heartbeat + tự sao lưu đám mây (chạy sau 10 giây)
  try {
    require('./server/services/cloud').init();
  } catch (error) {
    console.error(' Không khởi động được dịch vụ đám mây:', error.message);
  }
});
