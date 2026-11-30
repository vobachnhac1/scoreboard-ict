import axios from "axios";

/** Lấy mã QR kích hoạt phòng (base64) từ máy chủ cục bộ – dùng chung cho thẻ phòng & form tạo phòng */
export const fetchRoomQr = async (roomId) => {
  const response = await axios.request({
    method: "get",
    maxBodyLength: Infinity,
    baseURL: "http://localhost:6789/api/config/get-qr-active",
    params: { room_id: roomId },
  });
  // Máy chủ có thể trả data: null (vd. license không hợp lệ) → null để UI báo lỗi thay vì chờ mãi
  if (response.status == 200) return response.data?.data?.base64QR || null;
  return null;
};

/** Tải ảnh QR về máy */
export const downloadRoomQr = (roomId, qrCodeUrl) => {
  if (!qrCodeUrl) return;
  const link = document.createElement("a");
  link.download = `room_${roomId}_qr.png`;
  link.href = qrCodeUrl;
  link.click();
};
