import BangDiemVoNhac from './BangDiemVoNhac';
import { withMatchGuard } from '../../components/scoreboard/NoMatchScreen';

// Figma C1: mở bảng không qua Danh sách lượt → màn "Chưa chọn lượt thi" thay vì bảng trống
export default withMatchGuard(BangDiemVoNhac, '/management/general-setting/competition-management', {
  title: ['scoreboard.no_turn_selected', 'Chưa chọn lượt thi'],
  hint: ['scoreboard.no_turn_hint', 'Bảng điểm cần mở từ Danh sách lượt để biết lượt, vận động viên và cấu hình. Chọn lượt rồi bảng điểm sẽ mở lại.'],
  open: ['scoreboard.open_turn_list', 'Mở danh sách lượt'],
});
