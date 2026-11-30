import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { FilterChips, Kbd, Tabs, cx, ui } from "../../../components/ui";
import { KEYBOARD_MODES, SYSTEM_KEYS } from "../../BangDiemDoiKhang/keyboardConfig";

/** Hiển thị phím theo kiểu người đọc được: " " → Space, "ctrl+z" → Ctrl+Z, ArrowLeft → ← … */
const formatKey = (key) => {
  if (key === " ") return "Space";
  const named = { Escape: "Esc", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓" };
  if (named[key]) return named[key];
  return String(key)
    .split("+")
    .map((p) => (p.toLowerCase() === "ctrl" ? "Ctrl" : p.length === 1 ? p.toUpperCase() : p))
    .join("+");
};

/** Tên hành động cho từng khoá trong keymap của bảng điểm Đối kháng */
const useActionLabels = () => {
  const { t } = useTranslation();
  return {
    // Phím hệ thống
    TOGGLE_CONNECTION_MODAL: t("ui.guide.key.connection", "Kết nối giám định"),
    TOGGLE_SECONDARY_DISPLAY: t("ui.guide.key.secondary", "Màn hình phụ"),
    TOGGLE_CONFIG_MODAL: t("ui.guide.key.config", "Cấu hình trận"),
    TOGGLE_HISTORY_MODAL: t("ui.guide.key.history", "Lịch sử"),
    TOGGLE_CONTROL_BAR: t("ui.guide.key.control_bar", "Ẩn / hiện thanh điều khiển"),
    TOGGLE_MATCH_LIST: t("ui.guide.key.match_list", "Danh sách trận"),
    SWITCH_KEYBOARD_MODE: t("ui.guide.key.switch_mode", "Đổi chế độ bàn phím (hiện trên dải đáy)"),
    TOGGLE_SOUND: t("ui.guide.key.sound", "Bật / tắt âm thanh"),
    TOGGLE_FULLSCREEN: t("ui.guide.key.fullscreen", "Toàn màn hình"),
    GO_BACK: t("ui.guide.key.back", "Quay lại"),
    // Điều khiển chung
    TOGGLE_TIMER: t("ui.guide.key.timer", "Bắt đầu / tạm dừng"),
    UNDO: t("ui.guide.key.undo", "Hoàn tác"),
    RESET: t("ui.guide.key.reset", "Đặt lại trận"),
    PREVIOUS_MATCH: t("ui.guide.key.prev_match", "Trận trước"),
    NEXT_MATCH: t("ui.guide.key.next_match", "Trận sau"),
    // Theo giáp (bỏ tiền tố RED_/BLUE_)
    SCORE_PLUS_1: "+1",
    SCORE_PLUS_2: "+2",
    SCORE_PLUS_3: "+3",
    SCORE_MINUS_1: "−1",
    SCORE_MINUS_2: "−2",
    SCORE_MINUS_3: "−3",
    REMIND_PLUS: t("ui.guide.key.remind_plus", "Nhắc nhở"),
    REMIND_MINUS: t("ui.guide.key.remind_minus", "Bỏ nhắc nhở"),
    WARN_PLUS: t("ui.guide.key.warn_plus", "Cảnh cáo"),
    WARN_MINUS: t("ui.guide.key.warn_minus", "Bỏ cảnh cáo"),
    WINNER: t("ui.guide.key.winner", "Thắng"),
    WINNER_MINUS: t("ui.guide.key.winner_minus", "Huỷ thắng"),
    MEDICAL: t("ui.guide.key.medical", "Y tế"),
    MEDICAL_MINUS: t("ui.guide.key.medical_minus", "Bỏ y tế"),
    KICK: t("ui.guide.key.kick", "Đòn chân"),
    KICK_MINUS: t("ui.guide.key.kick_minus", "Bỏ đòn chân"),
  };
};

const KeyGroup = ({ title, tone, rows }) => (
  <div className="min-w-0">
    <div className={cx("mb-2 text-xs font-semibold uppercase tracking-wide", tone || ui.muted)}>{title}</div>
    <ul className="flex flex-col divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-700/70 dark:border-slate-700">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center gap-3 px-3 py-1.5 text-sm">
          <span className="flex w-24 shrink-0 flex-wrap gap-1">
            {r.keys.map((k) => (
              <Kbd key={k}>{k}</Kbd>
            ))}
          </span>
          <span className={ui.text}>{r.action}</span>
        </li>
      ))}
    </ul>
  </div>
);

/** Bảng phím tắt – lấy trực tiếp từ keyboardConfig (Đối kháng) và handler phím (Quyền / Võ nhạc) */
export default function ShortcutTable() {
  const { t } = useTranslation();
  const labels = useActionLabels();
  const [board, setBoard] = useState("doikhang");
  // Bảng điểm Đối kháng dùng "vovinam" khi cấu hình không chỉ định keyboard_mode
  const [mode, setMode] = useState("vovinam");

  const keymap = (KEYBOARD_MODES[mode] || KEYBOARD_MODES.default).keymap;

  const systemRows = Object.entries(SYSTEM_KEYS).map(([action, key]) => ({ id: action, keys: [formatKey(key)], action: labels[action] || action }));
  const common = [];
  const red = [];
  const blue = [];
  Object.entries(keymap).forEach(([action, key]) => {
    if (action.startsWith("SETUP_")) return; // phím F/Esc đã có ở nhóm hệ thống
    const row = { id: action, keys: [formatKey(key)] };
    if (action.startsWith("RED_")) red.push({ ...row, action: labels[action.slice(4)] || action });
    else if (action.startsWith("BLUE_")) blue.push({ ...row, action: labels[action.slice(5)] || action });
    else common.push({ ...row, action: labels[action] || action });
  });

  // Quyền & Võ nhạc: theo handler phím trong BangDiemQuyen.jsx / BangDiemVoNhac.jsx
  const formRows = [
    { id: "space", keys: ["Space"], action: t("ui.guide.key.form_timer", "Bắt đầu / dừng") },
    { id: "f1", keys: ["F1"], action: labels.TOGGLE_CONNECTION_MODAL },
    { id: "f2", keys: ["F2"], action: labels.TOGGLE_SECONDARY_DISPLAY },
    { id: "f3", keys: ["F3"], action: t("ui.guide.key.form_controls", "Ẩn / hiện thanh điều khiển") },
    { id: "f4", keys: ["F4"], action: t("ui.guide.key.form_athletes", "Ẩn / hiện danh sách VĐV") },
    { id: "f5", keys: ["F5"], action: t("ui.guide.key.form_refresh", "Làm mới (có hỏi xác nhận)") },
    { id: "f6", keys: ["F6", "F7"], action: labels.TOGGLE_MATCH_LIST },
    { id: "f10", keys: ["F10"], action: t("ui.guide.key.form_toggle_scoring", "Mở / đóng chấm điểm") },
    { id: "esc", keys: ["Esc"], action: labels.GO_BACK },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Tabs
        items={[
          { key: "doikhang", label: t("ui.guide.board_doikhang", "Đối kháng") },
          { key: "form", label: t("ui.guide.board_form", "Quyền & Võ nhạc") },
        ]}
        value={board}
        onChange={setBoard}
      />

      {board === "doikhang" ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span className={cx("text-sm", ui.muted)}>{t("ui.guide.keyboard_mode", "Chế độ bàn phím")}:</span>
            <FilterChips
              items={Object.entries(KEYBOARD_MODES).map(([key, m]) => ({ key, label: m.label }))}
              value={mode}
              onChange={setMode}
            />
          </div>
          <p className={cx("text-sm", ui.muted)}>
            {t("ui.guide.mode_hint", "Bấm F8 trong bảng điểm để đổi chế độ; chế độ đang dùng hiển thị trên dải đáy. Chế độ mặc định của trận lấy theo Cấu hình thi đấu.")}
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            <KeyGroup title={t("ui.guide.group_system", "Hệ thống")} rows={systemRows} />
            <KeyGroup title={t("ui.guide.group_common", "Điều khiển chung")} rows={common} />
            <KeyGroup title={t("ui.guide.group_red", "Giáp đỏ")} tone="text-red-700 dark:text-red-300" rows={red} />
            <KeyGroup title={t("ui.guide.group_blue", "Giáp xanh")} tone="text-blue-700 dark:text-blue-300" rows={blue} />
          </div>
        </>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <KeyGroup title={t("ui.guide.group_form", "Quyền & Võ nhạc")} rows={formRows} />
        </div>
      )}
    </div>
  );
}
