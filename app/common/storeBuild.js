// Bản phát hành qua Mac App Store (electron-builder target "mas").
// Theo điều 3.1.3(c) của Apple, bản này không được có nút hay lời mời mua/gia hạn ngoài App Store:
// khách hàng là tổ chức đã mua trực tiếp, cần gia hạn thì liên hệ quản trị viên đơn vị.
// App Store tự cập nhật nên bản này cũng không có màn "Cập nhật phần mềm".
export const IS_MAS = !!(typeof window !== 'undefined' && window.electron && window.electron.isMas);
