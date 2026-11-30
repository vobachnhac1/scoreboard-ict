/**
 * Định nghĩa nhóm / trường của màn "Cấu hình thi đấu".
 * Giữ nguyên toàn bộ khoá cấu hình (name) như bản cũ – chỉ sắp lại nhóm cho đúng nghĩa.
 */

// Chuẩn hoá chuỗi để tìm kiếm: bỏ dấu tiếng Việt, chữ thường.
export const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .trim();

/* ------------------------------------------------------------------ */
/* Thông tin giải                                                        */
/* ------------------------------------------------------------------ */
export const getInfoFields = (t) => [
  {
    name: 'ten_giai_dau',
    label: t('config_system.competition_name_label'),
    placeholder: t('config_system.competition_name_placeholder'),
    alwaysShow: true,
    optional: true,
    wide: true,
  },
  { name: 'bo_mon', label: t('config_system.sport_type'), placeholder: t('config_system.enter_sport_type') },
  { name: 'thoi_gian_bat_dau', label: t('config_system.start_time'), placeholder: 'DD/MM/YYYY', type: 'date' },
  { name: 'thoi_gian_ket_thuc', label: t('config_system.end_time'), placeholder: 'DD/MM/YYYY', type: 'date' },
  {
    name: 'mo_ta_giai_dau',
    label: t('config_system.detailed_description'),
    placeholder: t('config_system.detailed_description_placeholder'),
    type: 'textarea',
    rows: 4,
    alwaysShow: true,
    optional: true,
    wide: true,
  },
];

/* ------------------------------------------------------------------ */
/* Thời gian & luật                                                      */
/* ------------------------------------------------------------------ */
export const getTimeFields = (t) => [
  { name: 'thoi_gian_thi_dau', label: t('config_system.match_duration'), unit: t('config_system.seconds') },
  { name: 'thoi_gian_nghi', label: t('config_system.rest_time'), unit: t('config_system.seconds') },
  { name: 'thoi_gian_hiep_phu', label: t('config_system.extra_time'), unit: t('config_system.seconds') },
  { name: 'thoi_gian_y_te', label: t('config_system.medical_time'), unit: t('config_system.seconds') },
  { name: 'thoi_gian_tinh_diem', label: t('config_system.scoring_time'), unit: 'ms' },
  { name: 'khoang_diem_tuyet_toi', label: t('config_system.absolute_score_gap'), unit: t('config_system.points') },
];

/* ------------------------------------------------------------------ */
/* Hệ điểm & giám định                                                   */
/* ------------------------------------------------------------------ */
export const getScoreFields = (t) => [
  { name: 'diem_don_chan', label: t('config_system.leg_kick_score'), unit: t('config_system.points') },
  { name: 'diem_nga', label: t('config_system.fall_score'), unit: t('config_system.points') },
  { name: 'diem_bien_tru', label: t('config_system.boundary_minus_score'), unit: t('config_system.points') },
  { name: 'diem_bien_cong', label: t('config_system.boundary_plus_score'), unit: t('config_system.points') },
];

const scoreSystemLabel = (t) => t('ui.config.score_system', 'Hệ điểm');

export const getSelectFields = (t, allowedOptions = {}) => {
  const labelFor = (name, val) =>
    name === 'he_diem'
      ? `${scoreSystemLabel(t)} ${val}`
      : name === 'so_giam_dinh'
        ? `${val} ${t('config_system.referee_count')}`
        : name === 'so_hiep'
          ? `${t('config_system.round_number')} ${val}`
          : name === 'so_hiep_phu'
            ? `${t('config_system.extra_round_number')} ${val}`
            : `${val}`;

  const getDynamicOptions = (name, defaultOptions) => {
    if (allowedOptions[name] && Array.isArray(allowedOptions[name])) {
      return allowedOptions[name].map((val) => ({ value: String(val), label: labelFor(name, val) }));
    }
    return defaultOptions;
  };

  return [
    {
      name: 'he_diem',
      label: scoreSystemLabel(t),
      options: getDynamicOptions('he_diem', [
        { value: '1', label: `${scoreSystemLabel(t)} 1` },
        { value: '2', label: `${scoreSystemLabel(t)} 2` },
        { value: '3', label: `${scoreSystemLabel(t)} 3` },
      ]),
    },
    {
      name: 'so_giam_dinh',
      label: t('config_system.referee_number'),
      options: getDynamicOptions('so_giam_dinh', [
        { value: '3', label: '3 ' + t('config_system.referee_count') },
        { value: '5', label: '5 ' + t('config_system.referee_count') },
        { value: '10', label: '10 ' + t('config_system.referee_count') },
      ]),
    },
    {
      name: 'so_hiep',
      label: t('config_system.round_number'),
      options: getDynamicOptions('so_hiep', [
        { value: '1', label: t('config_system.round_1') },
        { value: '2', label: t('config_system.round_2') },
        { value: '3', label: t('config_system.round_3') },
      ]),
    },
    {
      name: 'so_hiep_phu',
      label: t('config_system.extra_round_number'),
      options: getDynamicOptions('so_hiep_phu', [
        { value: '0', label: t('config_system.extra_round_0') },
        { value: '1', label: t('config_system.extra_round_1') },
        { value: '2', label: t('config_system.extra_round_2') },
        { value: '3', label: t('config_system.extra_round_3') },
      ]),
    },
  ];
};

/* ------------------------------------------------------------------ */
/* Chế độ áp dụng (công tắc)                                             */
/* ------------------------------------------------------------------ */
export const getModeGroups = (t) => [
  {
    key: 'rules',
    title: t('ui.config.mode_rules', 'Luật tính điểm'),
    items: [
      { name: 'cau_hinh_doi_khang_diem_thap', label: t('config_system.combat_low_score') },
      { name: 'cau_hinh_quyen_tinh_tong', label: t('config_system.form_total_score') },
      { name: 'cau_hinh_y_te', label: t('config_system.medical_time_calculation') },
      { name: 'cau_hinh_tinh_diem_tuyet_doi', label: t('config_system.absolute_win_score') },
      { name: 'cau_hinh_xoa_nhac_nho', label: t('config_system.delete_reminder') },
      { name: 'cau_hinh_xoa_canh_cao', label: t('config_system.delete_warning') },
      { name: 'cau_hinh_hinh_thuc_quyen', label: t('config_system.form_config') },
    ],
  },
  {
    key: 'scoreboard',
    title: t('config_system.scoreboard_mode'),
    items: [
      { name: 'ap_dung_doikhang', label: t('ui.config.apply_combat', 'Dùng bảng điểm Đối kháng') },
      { name: 'ap_dung_quyen', label: t('ui.config.apply_form', 'Dùng bảng điểm Quyền') },
      { name: 'ap_dung_vonhac', label: t('ui.config.apply_music', 'Dùng bảng điểm Võ nhạc') },
      { name: 'bat_am_thanh', label: t('config_system.enable_sound') },
      { name: 'ap_dung_diem_bien_tru', label: t('config_system.apply_boundary_minus') },
      { name: 'ap_dung_diem_bien_cong', label: t('config_system.apply_boundary_plus') },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Nút trên bảng điểm (chip bật/tắt) – nhãn ngắn                         */
/* ------------------------------------------------------------------ */
export const getButtonGroups = (t) => [
  {
    key: 'score',
    title: t('ui.config.btn_group_score', 'Nút điểm'),
    items: [
      { name: 'hien_thi_button_diem_1', label: '±1', long: t('config_system.show_button_1') },
      { name: 'hien_thi_button_diem_2', label: '±2', long: t('config_system.show_button_2') },
      { name: 'hien_thi_button_diem_3', label: '±3', long: t('config_system.show_button_3') },
      { name: 'hien_thi_button_diem_5', label: '±5', long: t('config_system.show_button_5') },
      { name: 'hien_thi_button_diem_10', label: '±10', long: t('config_system.show_button_10') },
    ],
  },
  {
    key: 'action',
    title: t('ui.config.btn_group_action', 'Nút hành động'),
    items: [
      { name: 'hien_thi_button_nhac_nho', label: t('ui.config.btn_reminder', 'Nhắc nhở'), long: t('config_system.show_button_reminder') },
      { name: 'hien_thi_button_canh_cao', label: t('ui.config.btn_warning', 'Cảnh cáo'), long: t('config_system.show_button_warning') },
      { name: 'hien_thi_button_don_chan', label: t('ui.config.btn_leg_kick', 'Đòn chân'), long: t('config_system.show_button_leg_kick') },
      { name: 'hien_thi_button_bien', label: t('ui.config.btn_boundary', 'Biên'), long: t('config_system.show_button_boundary') },
      { name: 'hien_thi_button_nga', label: t('ui.config.btn_fall', 'Ngã'), long: t('config_system.show_button_fall') },
      { name: 'hien_thi_button_y_te', label: t('ui.config.btn_medical', 'Y tế'), long: t('config_system.show_button_medical') },
      { name: 'hien_thi_button_thang', label: t('ui.config.btn_win', 'Thắng'), long: t('config_system.show_button_win') },
    ],
  },
  {
    key: 'control',
    title: t('ui.config.btn_group_control', 'Nút điều khiển'),
    items: [
      { name: 'hien_thi_button_quay_lai', label: t('ui.config.btn_back', 'Quay lại'), long: t('config_system.show_button_back') },
      { name: 'hien_thi_button_reset', label: t('ui.config.btn_reset', 'Reset'), long: t('config_system.show_button_reset') },
      { name: 'hien_thi_button_lich_su', label: t('ui.config.btn_history', 'Lịch sử'), long: t('config_system.show_button_history') },
      { name: 'hien_thi_button_cau_hinh', label: t('ui.config.btn_config', 'Cấu hình'), long: t('config_system.show_button_config') },
      { name: 'hien_thi_button_ket_thuc', label: t('ui.config.btn_end', 'Kết thúc'), long: t('config_system.show_button_end') },
      { name: 'hien_thi_button_tran_truoc', label: t('ui.config.btn_prev_match', 'Trận trước'), long: t('config_system.show_button_prev_match') },
      { name: 'hien_thi_button_tran_tiep_theo', label: t('ui.config.btn_next_match', 'Trận tiếp theo'), long: t('config_system.show_button_next_match') },
      { name: 'hien_thi_button_hiep_phu', label: t('ui.config.btn_extra_round', 'Hiệp phụ'), long: t('config_system.show_button_extra_round') },
    ],
  },
  {
    key: 'info',
    title: t('ui.config.btn_group_info', 'Thông tin hiển thị'),
    items: [
      { name: 'hien_thi_thong_tin_nhac_nho', label: t('ui.config.btn_reminder', 'Nhắc nhở'), long: t('config_system.show_info_reminder') },
      { name: 'hien_thi_thong_tin_canh_cao', label: t('ui.config.btn_warning', 'Cảnh cáo'), long: t('config_system.show_info_warning') },
      { name: 'hien_thi_thong_tin_don_chan', label: t('ui.config.btn_leg_kick', 'Đòn chân'), long: t('config_system.show_info_leg_kick') },
      { name: 'hien_thi_thong_tin_y_te', label: t('ui.config.btn_medical', 'Y tế'), long: t('config_system.show_info_medical') },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Hình nền 3 bảng điểm                                                  */
/* ------------------------------------------------------------------ */
export const getBackgroundScreens = (t) => [
  { key: 'doikhang', label: t('config_system.screen_combat') },
  { key: 'quyen', label: t('config_system.screen_form') },
  { key: 'vonhac', label: t('config_system.screen_music') },
];

/** Bảng tra nhãn theo khoá cấu hình – dùng để liệt kê "thay đổi chưa lưu". */
export const getFieldLabelMap = (t) => {
  const map = {};
  [...getInfoFields(t), ...getTimeFields(t), ...getScoreFields(t), ...getSelectFields(t)].forEach((f) => {
    map[f.name] = f.label;
  });
  getModeGroups(t).forEach((g) => g.items.forEach((f) => (map[f.name] = f.label)));
  getButtonGroups(t).forEach((g) => g.items.forEach((f) => (map[f.name] = `${g.title}: ${f.label}`)));
  getBackgroundScreens(t).forEach(({ key, label }) => {
    const bg = t('ui.config.bg_of', { defaultValue: 'Nền {{screen}}', screen: label });
    map[`bg_${key}_type`] = bg;
    map[`bg_${key}_color`] = bg;
    map[`bg_${key}_image`] = bg;
    map[`bg_${key}_opacity`] = bg;
    map[`header_title_color_${key}`] = t('ui.config.title_color_of', { defaultValue: 'Màu tiêu đề {{screen}}', screen: label });
    map[`header_desc_color_${key}`] = t('ui.config.desc_color_of', { defaultValue: 'Màu mô tả {{screen}}', screen: label });
  });
  return map;
};

/* ------------------------------------------------------------------ */
/* Gợi ý màu chữ tương phản (giữ nguyên thuật toán cũ)                  */
/* ------------------------------------------------------------------ */
const getRelativeLuminance = (hex) => {
  const cleanHex = String(hex || '').replace('#', '');
  if (cleanHex.length !== 6) return 0.5;
  const r = parseInt(cleanHex.substring(0, 2), 16) / 255;
  const g = parseInt(cleanHex.substring(2, 4), 16) / 255;
  const b = parseInt(cleanHex.substring(4, 6), 16) / 255;
  const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
};

const getContrastRatio = (hex1, hex2) => {
  const l1 = getRelativeLuminance(hex1);
  const l2 = getRelativeLuminance(hex2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};

const COLOR_POOL = [
  // Sáng / neon (cho nền tối)
  { hex: '#FFFFFF', name: 'Trắng tinh' },
  { hex: '#FDE047', name: 'Vàng chanh' },
  { hex: '#FFD700', name: 'Vàng Gold' },
  { hex: '#FACC15', name: 'Vàng rực' },
  { hex: '#38BDF8', name: 'Xanh Cyan' },
  { hex: '#00F5FF', name: 'Electric' },
  { hex: '#FB923C', name: 'Cam Neon' },
  { hex: '#F472B6', name: 'Pink Sport' },
  { hex: '#4ADE80', name: 'Xanh Mint' },
  { hex: '#A855F7', name: 'Tím Neon' },
  { hex: '#818CF8', name: 'Indigo' },
  { hex: '#E2E8F0', name: 'Xám khói' },
  { hex: '#FFF7ED', name: 'Kem nhạt' },
  { hex: '#22D3EE', name: 'Sky Tech' },
  { hex: '#F0ABFC', name: 'Lave' },
  { hex: '#6EE7B7', name: 'Emerald' },
  { hex: '#FDA4AF', name: 'Rose' },
  { hex: '#FDBA74', name: 'Cam đào' },
  { hex: '#93C5FD', name: 'Blue Sky' },
  { hex: '#C084FC', name: 'Purple' },
  { hex: '#B8860B', name: 'Đồng cổ' },
  { hex: '#FF7F50', name: 'San hô' },
  { hex: '#7FFF00', name: 'Chanh Neon' },
  // Tối / đậm (cho nền sáng)
  { hex: '#0F172A', name: 'Xanh đen' },
  { hex: '#1E3A8A', name: 'Royal Blue' },
  { hex: '#B91C1C', name: 'Đỏ chiến' },
  { hex: '#7C2D12', name: 'Nâu đỏ' },
  { hex: '#374151', name: 'Xám chì' },
  { hex: '#581C87', name: 'Tím thẫm' },
  { hex: '#064E3B', name: 'Emerald' },
  { hex: '#000000', name: 'Đen sâu' },
  { hex: '#4338CA', name: 'Indigo Bold' },
  { hex: '#BE185D', name: 'Rose Dark' },
  { hex: '#115E59', name: 'Teal Đậm' },
  { hex: '#92400E', name: 'Hổ phách' },
  { hex: '#701A75', name: 'Fuchsia' },
  { hex: '#4D7C0F', name: 'Lime đậm' },
  { hex: '#1E1B4B', name: 'Blue Black' },
];

/** Top 16 màu có độ tương phản cao nhất với nền (ảnh → giả định nền tối). */
export const suggestHeaderTextColor = (bgColor, bgType) => {
  const effectiveBg = bgType === 'image' ? '#1a1a2e' : bgColor || '#1a1a2e';
  return COLOR_POOL.map((c) => ({ ...c, contrast: getContrastRatio(effectiveBg, c.hex) }))
    .sort((a, b) => b.contrast - a.contrast)
    .slice(0, 16);
};
