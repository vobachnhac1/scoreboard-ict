export const META_FIELDS_NAME = {
    id: "ID",
    file_name: "Tên file",
    sheet_name: "Tên sheet",
    created_at: "Ngày tạo",
    updated_at: "Ngày cập nhật",
    status: "Trạng thái",
    name: "Tên",
    type: "Loại",
    title: "Tiêu đề",
    description: "Mô tả",
    match_id: "ID Trận đấu",
    gender: "Giới tính",
    category: "Hạng cân",
    data: "Cấu trúc dữ liệu",
    config: "Cấu hình hệ thống",
    scores: "Điểm số",
    referrers: "Giám định",
    team_id: "ID Đội",
    order: "Thứ tự",
    level: "Cấp độ",
    round: "Vòng đấu",
    competition_id: "ID Giải Đấu",
    match_detail: "Chi tiết trận đấu",
    match_team_detail: "Chi tiết điểm",
    red_score: "Điểm đỏ",
    blue_score: "Điểm xanh",
};

export const HIDDEN_DETAIL_KEYS = [
    "match_detail",
    "red_score",
    "blue_score",
    "match_team_detail",
];

/**
 * Tên thân thiện cho các bảng dữ liệu (hiển thị kèm tên bảng gốc).
 * Bảng không có trong danh sách → dùng nhãn từ máy chủ (label) hoặc tên bảng.
 */
export const TABLE_LABELS = {
    competition_dk: "Nội dung thi (đối kháng / quyền / võ nhạc)",
    competition_match: "Trận đấu đối kháng",
    competition_match_history: "Kết quả trận đối kháng",
    competition_match_team: "Lượt thi quyền / võ nhạc",
    competition_match_team_athlete: "Vận động viên quyền / võ nhạc",
    competition_match_team_history: "Kết quả quyền / võ nhạc",
    config_values: "Cấu hình hệ thống",
    initconfig: "Cấu hình khởi tạo",
    logos: "Logo / hình ảnh",
    commons: "Dữ liệu chung",
    referees: "Trọng tài",
    sync_staging: "Dữ liệu nhận chờ áp dụng",
    license_child: "Giấy phép con",
    license_activation: "Kích hoạt giấy phép",
};

/** Lấy tên thân thiện của bảng: ưu tiên bản dịch ui.sync.tables.<tên>, rồi TABLE_LABELS, rồi nhãn máy chủ */
export const getTableLabel = (t, name, serverLabel) => {
    const fallback = TABLE_LABELS[name] || (serverLabel && serverLabel !== name ? serverLabel : name);
    return t ? t(`ui.sync.tables.${name}`, { defaultValue: fallback }) : fallback;
};
