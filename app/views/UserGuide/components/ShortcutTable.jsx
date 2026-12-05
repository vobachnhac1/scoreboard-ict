import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { FilterChips, Kbd, cx, ui } from "../../../components/ui";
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

/** Nhóm phím (Figma M14): tiêu đề có gạch dưới, mỗi dòng "việc · phím" */
const KeyGroup = ({ title, rows }) => (
  <div className="min-w-0">
    <div className={cx("border-b border-ws-line pb-1 text-sm font-medium", ui.text)}>{title}</div>
    <ul className="flex flex-col">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center justify-between gap-3 border-b border-ws-line py-1.5 text-sm last:border-b-0">
          <span className={ui.text}>{r.action}</span>
          <span className="flex shrink-0 flex-wrap justify-end gap-1">
            {r.keys.map((k) => (
              <Kbd key={k}>{k}</Kbd>
            ))}
          </span>
        </li>
      ))}
    </ul>
  </div>
);

/** Nút chọn kiểu đoạn (Đối kháng | Quyền & Võ nhạc) */
const Segmented = ({ items, value, onChange, label }) => (
  <div role="tablist" aria-label={label} className="flex gap-1">
    {items.map((it) => (
      <button
        key={it.key}
        type="button"
        role="tab"
        aria-selected={value === it.key}
        onClick={() => onChange(it.key)}
        className={cx(
          "h-8 rounded-lg px-3 text-sm transition-colors",
          value === it.key ? "bg-ws-subtle font-medium text-ws-text" : "text-ws-muted hover:text-ws-text"
        )}
      >
        {it.label}
      </button>
    ))}
  </div>
);

/** Bảng phím tắt – lấy trực tiếp từ keyboardConfig (Đối kháng) và handler phím (Quyền / Võ nhạc) */
export default function ShortcutTable({ Section }) {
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
    <Section
      id="guide-keys"
      title={t("ui.guide.keys_title", "Phím tắt bảng điểm")}
      actions={
        <Segmented
          label={t("ui.guide.keys_title", "Phím tắt bảng điểm")}
          items={[
            { key: "doikhang", label: t("ui.guide.board_doikhang", "Đối kháng") },
            { key: "form", label: t("ui.guide.board_form", "Quyền & Võ nhạc") },
          ]}
          value={board}
          onChange={setBoard}
        />
      }
    >
      {board === "doikhang" ? (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className={cx("text-xs", ui.muted)}>{t("ui.guide.keyboard_mode", "Chế độ bàn phím")}:</span>
            <FilterChips
              items={Object.entries(KEYBOARD_MODES).map(([key, m]) => ({ key, label: m.label }))}
              value={mode}
              onChange={setMode}
            />
            <span className={cx("text-xs", ui.muted)}>
              {t("ui.guide.mode_hint_short", "Bấm F8 trong bảng điểm để đổi; chế độ mặc định lấy theo Cấu hình thi đấu.")}
            </span>
          </div>
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2 2xl:grid-cols-4">
            <KeyGroup title={t("ui.guide.group_red", "Giáp đỏ")} rows={red} />
            <KeyGroup title={t("ui.guide.group_blue", "Giáp xanh")} rows={blue} />
            <KeyGroup title={t("ui.guide.group_common", "Điều khiển chung")} rows={common} />
            <KeyGroup title={t("ui.guide.group_system", "Hệ thống")} rows={systemRows} />
          </div>
        </>
      ) : (
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2 2xl:grid-cols-4">
          <KeyGroup title={t("ui.guide.group_form", "Quyền & Võ nhạc")} rows={formRows} />
        </div>
      )}
    </Section>
  );
}
