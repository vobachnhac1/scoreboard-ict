/**
 * Thành phần bảng điểm dùng chung cho Quyền và Võ nhạc
 * (máy điều hành + màn hình phụ).
 *
 * Bố cục: PerformanceHeader → PerformanceInfoStrip → khu vực điểm
 *         (QuyenJudgeRow | VoNhacGroups) + cột tổng (PerformanceTotalColumn)
 *         → PerformanceControls → PerformanceJudgeFooter.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  ScoreboardHeader,
  HeaderChip,
  InfoStrip,
  ControlBar,
  ControlButton,
  JudgeStatusBar,
  JudgeScoreCard,
  TotalScorePanel,
} from '../../../components/scoreboard';

const cx = (...c) => c.filter(Boolean).join(' ');

/* ------------------------------------------------------------------ */
/* Tính toán                                                             */
/* ------------------------------------------------------------------ */

/** Nhóm chấm Võ nhạc – thứ tự GĐ và trọng số theo luật (30/30/30/10) */
export const VONHAC_GROUPS = [
  { key: 'specialty', judges: [1, 2], weight: 0.3, labelKey: 'scoreboard.score_form.specialty', fallback: 'Chuyên môn' },
  { key: 'artistic', judges: [3, 4], weight: 0.3, labelKey: 'scoreboard.score_form.artistic', fallback: 'Nghệ thuật' },
  { key: 'execution', judges: [5, 6], weight: 0.3, labelKey: 'scoreboard.score_form.execution', fallback: 'Thực hiện' },
  { key: 'chief', judges: [7], weight: 0.1, labelKey: 'scoreboard.score_form.chief_referee', fallback: 'Trọng tài trưởng' },
];

/**
 * Điểm Võ nhạc theo nhóm.
 * Công thức giữ nguyên như VoNhacScoreDisplay cũ:
 *   TB(GĐ1,GĐ2)*0.3 + TB(GĐ3,GĐ4)*0.3 + TB(GĐ5,GĐ6)*0.3 + GĐ7*0.1
 */
export const computeVoNhac = (scores = {}) => {
  const groups = VONHAC_GROUPS.map((g) => {
    const values = g.judges.map((no) => Number(scores?.[`judge${no}`]) || 0);
    const average = values.reduce((a, b) => a + b, 0) / values.length;
    return { ...g, values, average };
  });
  const total = groups.reduce((acc, g) => acc + g.average * g.weight, 0);
  return { groups, total };
};

/** Có điểm hợp lệ hay chưa (0 / rỗng = chưa chấm) */
const hasScore = (v) => v !== undefined && v !== null && v !== '' && Number(v) !== 0 && !Number.isNaN(Number(v));

/* ------------------------------------------------------------------ */
/* Đầu bảng + dải thông tin                                              */
/* ------------------------------------------------------------------ */

/** type: 'quyen' | 'vonhac' */
export const PerformanceHeader = ({ type = 'quyen', logos = [], matchData = {}, configSystem = {}, size = 'md' }) => {
  const { t } = useTranslation();
  const code = matchData?.match_no;
  return (
    <ScoreboardHeader
      logos={logos}
      title={matchData?.ten_giai_dau || t('secondary_display.default_tournament', 'GIẢI VÔ ĐỊCH')}
      subtitle={matchData?.ten_mon_thi || 'DigiSports'}
      titleColor={configSystem?.[`header_title_color_${type}`]}
      subtitleColor={configSystem?.[`header_desc_color_${type}`]}
      size={size}
      right={
        code !== undefined && code !== null && code !== '' ? (
          <HeaderChip className={size === 'lg' ? 'text-[26px]' : ''}>{t('ui.quyen.match_code', 'MÃ {{code}}', { code })}</HeaderChip>
        ) : null
      }
    />
  );
};

/** Nội dung · Đơn vị · chip VĐV (đánh số) */
export const PerformanceInfoStrip = ({ matchData = {}, showAthletes = true, large = false }) => {
  const { t } = useTranslation();
  const athletes = matchData?.athletes || [];
  const content = (matchData?.match_name || matchData?.match_type || '').toUpperCase();
  const unit = (matchData?.team_name || '').toUpperCase();
  return (
    <InfoStrip
      items={[
        { label: t('scoreboard.quyen.content', 'Nội dung'), value: content },
        { label: t('scoreboard.quyen.unit', 'Đơn vị'), value: unit },
      ]}
    >
      {showAthletes && athletes.length > 0
        ? athletes.map((athlete, index) => (
            <span
              key={athlete.id || index}
              className={cx('whitespace-nowrap rounded-full bg-slate-800 px-4 py-2 font-semibold', large ? 'text-[26px]' : 'text-[22px]')}
            >
              <b className="mr-2 text-arena-accent">{index + 1}</b>
              {athlete.athlete_name || athlete.name}
            </span>
          ))
        : null}
    </InfoStrip>
  );
};

/* ------------------------------------------------------------------ */
/* Khu vực điểm                                                          */
/* ------------------------------------------------------------------ */

/**
 * Hàng thẻ điểm Quyền.
 * Điểm bị loại (cao nhất/thấp nhất) lấy theo scores.hidden.maxIndex/minIndex
 * (vị trí GĐ, bắt đầu từ 0). Không loại khi chỉ có 3 giám định.
 */
export const QuyenJudgeRow = ({ scores = {}, soGiamDinh = 5, compact = false }) => {
  const { t } = useTranslation();
  const count = Number(soGiamDinh) || 5;
  const canDrop = count != 3;
  return (
    <section
      aria-label={t('ui.quyen.judge_scores', 'Điểm giám định')}
      className="grid min-h-0 min-w-0 flex-1 gap-4"
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: count }).map((_, index) => {
        const value = scores?.[`judge${index + 1}`];
        const isHighest = canDrop && index === scores?.hidden?.maxIndex;
        const isLowest = canDrop && !isHighest && index === scores?.hidden?.minIndex;
        const dropped = isHighest || isLowest;
        const state = dropped ? 'dropped' : hasScore(value) ? 'counted' : 'empty';
        const tag = isHighest
          ? t('ui.quyen.tag_drop_high', 'Loại · cao nhất')
          : isLowest
            ? t('ui.quyen.tag_drop_low', 'Loại · thấp nhất')
            : state === 'counted'
              ? t('ui.quyen.tag_counted', 'Đã chấm')
              : t('ui.quyen.tag_empty', 'Chưa chấm');
        return (
          <JudgeScoreCard
            key={index}
            title={t('ui.quyen.judge_title', 'GIÁM ĐỊNH {{number}}', { number: index + 1 })}
            score={Number(value) || 0}
            state={state}
            tag={tag}
            compact={compact}
          />
        );
      })}
    </section>
  );
};

/** 4 nhóm chấm Võ nhạc (Chuyên môn / Nghệ thuật / Thực hiện / Trọng tài trưởng) */
export const VoNhacGroups = ({ scores = {}, large = false }) => {
  const { t } = useTranslation();
  const { groups } = computeVoNhac(scores);
  return (
    <section aria-label={t('ui.vonhac.group_scores', 'Điểm theo nhóm')} className="grid min-h-0 min-w-0 flex-1 grid-cols-4 gap-4">
      {groups.map((g) => (
        <div key={g.key} className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-arena-line bg-arena-panel/90">
          <div className="flex items-baseline justify-between gap-2 bg-[#1E2A47] px-5 py-3.5">
            <span className={cx('truncate font-extrabold uppercase', large ? 'text-[26px]' : 'text-[22px]')}>{t(g.labelKey, g.fallback)}</span>
            <span className={cx('font-bold text-arena-accent', large ? 'text-[22px]' : 'text-lg')}>{Math.round(g.weight * 100)}%</span>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-4">
            {g.judges.map((no, i) => (
              <div key={no} className="flex min-h-0 flex-1 items-center justify-between rounded-xl border border-[#1d6fb8] bg-[#0f3a66] px-5">
                <span className={cx('font-bold text-blue-200', large ? 'text-[26px]' : 'text-[22px]')}>
                  {t('ui.vonhac.judge_short', 'GĐ{{number}}', { number: no })}
                </span>
                <span className={cx('font-score font-bold leading-none tabular-nums', large ? 'text-[110px]' : 'text-[96px]')}>{g.values[i]}</span>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between border-t border-arena-line px-5 py-3.5">
            <span className={cx('font-bold text-arena-muted', large ? 'text-[22px]' : 'text-lg')}>
              {g.judges.length > 1 ? t('ui.vonhac.average', 'Trung bình') : t('ui.vonhac.score', 'Điểm')}
            </span>
            <span className={cx('font-score font-bold leading-none text-arena-accent tabular-nums', large ? 'text-[64px]' : 'text-[56px]')}>
              {g.average.toFixed(2)}
            </span>
          </div>
        </div>
      ))}
    </section>
  );
};

/** Đồng hồ bài + trạng thái mở/đóng chấm điểm */
export const PerformanceTimerCard = ({ time, scoringOpen }) => {
  const { t } = useTranslation();
  return (
    <div className="flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-arena-line bg-arena-panel/90 px-6 py-4">
      <div>
        <div className="text-[15px] font-bold uppercase tracking-wider text-arena-muted">{t('ui.quyen.performance_time', 'Thời gian bài')}</div>
        <div className="font-score text-[72px] font-bold leading-none text-arena-accent tabular-nums">{time}</div>
      </div>
      <span
        role="status"
        className={cx(
          'rounded-full px-4 py-2 text-center text-lg font-bold',
          scoringOpen ? 'bg-emerald-950 text-emerald-300' : 'bg-amber-950 text-amber-200'
        )}
      >
        {scoringOpen ? `● ${t('ui.quyen.scoring_open_status', 'ĐANG MỞ CHẤM ĐIỂM')}` : `○ ${t('ui.quyen.scoring_closed_status', 'ĐÃ ĐÓNG CHẤM ĐIỂM')}`}
      </span>
    </div>
  );
};

/** Cột phải: tổng điểm (+ đồng hồ & trạng thái nếu có) */
export const PerformanceTotalColumn = ({ total, note, time, scoringOpen, showTimer = true, width = 'w-[520px]' }) => {
  const { t } = useTranslation();
  return (
    <section aria-label={t('scoreboard.quyen.total_score', 'Tổng điểm')} className={cx('flex min-h-0 shrink-0 flex-col gap-4', width)}>
      <TotalScorePanel
        className="min-h-0 flex-1 overflow-hidden"
        label={t('scoreboard.quyen.total_score', 'Tổng điểm').toUpperCase()}
        value={total}
        note={note}
      />
      {showTimer && <PerformanceTimerCard time={time} scoringOpen={scoringOpen} />}
    </section>
  );
};

/* ------------------------------------------------------------------ */
/* Thanh điều khiển + dải giám định (chỉ máy điều hành)                  */
/* ------------------------------------------------------------------ */
const SMALL = 'min-w-[120px] flex-1 !px-3 !text-[17px]';

export const PerformanceControls = ({
  timerRunning,
  scoringOpen,
  secondaryOpen,
  onToggleTimer,
  onToggleScoring,
  onCalculate,
  onManualInput,
  onSave,
  onPrevious,
  onNext,
  onRefresh,
  onSecondaryDisplay,
  onBack,
}) => {
  const { t } = useTranslation();
  return (
    <ControlBar>
      <ControlButton
        size="lg"
        variant="primary"
        className="min-w-[220px]"
        label={(timerRunning ? t('common.stop', 'Dừng') : t('common.start', 'Bắt đầu')).toUpperCase()}
        hint="Space"
        active={timerRunning}
        onClick={onToggleTimer}
      />
      <ControlButton
        size="lg"
        variant={scoringOpen ? 'danger' : 'success'}
        className="min-w-[240px] !text-[20px]"
        label={scoringOpen ? t('ui.quyen.close_scoring', 'ĐÓNG CHẤM ĐIỂM') : t('scoreboard.quyen.open_scoring', 'Mở chấm điểm').toUpperCase()}
        hint="F10"
        onClick={onToggleScoring}
      />
      <ControlButton size="lg" className={SMALL} label={t('scoreboard.quyen.calculate_score', 'Tính điểm')} onClick={onCalculate} />
      <ControlButton size="lg" className={SMALL} label={t('scoreboard.quyen.manual_input', 'Nhập điểm tay')} onClick={onManualInput} />
      <ControlButton size="lg" className={SMALL} label={t('scoreboard.quyen.save_result', 'Lưu kết quả')} onClick={onSave} />
      <ControlButton size="lg" className={SMALL} label={`◀ ${t('ui.quyen.previous_turn', 'Lượt trước')}`} onClick={onPrevious} />
      <ControlButton size="lg" className={SMALL} label={`${t('ui.quyen.next_turn', 'Lượt sau')} ▶`} onClick={onNext} />
      <ControlButton size="lg" className={SMALL} label={t('common.refresh', 'Làm mới')} hint="F5" onClick={onRefresh} />
      <ControlButton
        size="lg"
        className={SMALL}
        label={t('ui.quyen.secondary_display', 'Màn hình phụ')}
        hint="F2"
        active={secondaryOpen}
        onClick={onSecondaryDisplay}
      />
      <ControlButton size="lg" variant="redSoft" className={SMALL} label={t('common.back', 'Quay lại')} hint="Esc" onClick={onBack} />
    </ControlBar>
  );
};

/**
 * Dải trạng thái giám định ở đáy.
 * devices: [{ referrer, connected, ready }]
 */
export const PerformanceJudgeFooter = ({ count = 3, devices = [], showControls, onToggleControls, onOpenConnection }) => {
  const { t } = useTranslation();
  const judges = Array.from({ length: Number(count) || 0 }, (_, i) => {
    const no = i + 1;
    const device = devices.find((d) => Number(d.referrer) === no);
    return { no, ready: !!device?.ready, connected: !!device?.connected };
  });
  const btn =
    'h-9 whitespace-nowrap rounded-lg border border-arena-line bg-arena-panel px-4 text-[15px] font-semibold text-slate-200 hover:bg-[#18233c] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300';
  return (
    <JudgeStatusBar
      judges={judges}
      labels={{
        title: t('ui.quyen.judges', 'Giám định'),
        ready: (ready, total) => t('ui.quyen.ready_count', '{{ready}}/{{total}} sẵn sàng', { ready, total }),
      }}
      right={
        <>
          <button type="button" className={btn} onClick={onToggleControls} aria-pressed={!showControls}>
            {showControls ? t('ui.quyen.hide_controls', 'Ẩn thanh điều khiển') : t('ui.quyen.show_controls', 'Hiện thanh điều khiển')} (F3)
          </button>
          <button type="button" className={btn} onClick={onOpenConnection}>
            {t('ui.quyen.connect_judges', 'Kết nối giám định')} (F1)
          </button>
        </>
      }
    />
  );
};
