/**
 * Hộp thoại "Nhập điểm tay" dùng chung cho Quyền và Võ nhạc.
 *  - Quyền: 3/5 ô điểm, tổng tự tính, đánh dấu điểm bị loại (5 GĐ).
 *  - Võ nhạc: 7 ô nhóm theo 4 hạng mục + trung bình nhóm + công thức 30/30/30/10.
 * Giữ nguyên validate (0–100) và payload gửi qua onAgree({...judgeN, total}).
 */
import React, { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { Btn, cx } from '../../../components/ui';
import { VONHAC_GROUPS } from '../shared/PerformanceBoard';
import { withBodyPortal } from "../../../components/scoreboard";

const toNum = (v) => (v === undefined || v === null || v === '' ? 0 : Number(v));

/** Tổng Quyền – giữ đúng cách tính cũ của QuyenScoreForm */
const calcQuyen = (values, soGiamDinh) => {
  if (!values.length) return { total: 0, maxIndex: -1, minIndex: -1 };
  let total;
  let maxIndex = -1;
  let minIndex = -1;
  if (soGiamDinh === 5) {
    const minScore = Math.min(...values);
    const maxScore = Math.max(...values);
    total = values.reduce((a, b) => a + b, 0) - minScore - maxScore;
    maxIndex = values.indexOf(maxScore);
    minIndex = values.indexOf(minScore);
    if (minIndex === maxIndex) minIndex = values.lastIndexOf(minScore);
  } else {
    total = values.reduce((a, b) => a + b, 0);
  }
  return { total: Number(total.toFixed(2)), maxIndex, minIndex };
};

/** Tổng Võ nhạc – giữ đúng công thức cũ của VonhacScoreForm */
const calcVoNhac = (values, soGiamDinh) => {
  if (!values.length) return { total: 0 };
  let total;
  if (soGiamDinh === 7) {
    const chuyenMonAvg = (values[0] + values[1]) / 2;
    const ngheThuatAvg = (values[2] + values[3]) / 2;
    const thucHienAvg = (values[4] + values[5]) / 2;
    const trongTaiTruong = values[6];
    total = chuyenMonAvg * 0.3 + ngheThuatAvg * 0.3 + thucHienAvg * 0.3 + trongTaiTruong * 0.1;
  } else {
    total = values.reduce((a, b) => a + b, 0);
  }
  return { total: Number(total.toFixed(2)) };
};

function ManualScoreForm({
  mode = 'quyen',
  soGiamDinh,
  scores = {},
  scoresRef,
  matchData = null,
  onAgree,
  onGoBack,
}) {
  const { t } = useTranslation();
  const isVoNhac = mode === 'vonhac';
  const count = Number(soGiamDinh) || (isVoNhac ? 7 : 3);
  const defaultValues = scores?.judge1 ? scores : scoresRef?.current;

  const {
    register,
    handleSubmit,
    formState: { errors },
    watch,
  } = useForm({ defaultValues });

  const watched = watch();
  const values = Array.from({ length: count }, (_, i) => toNum(watched[`judge${i + 1}`]));
  const quyen = !isVoNhac ? calcQuyen(values, Number(soGiamDinh)) : null;
  const vonhac = isVoNhac ? calcVoNhac(values, Number(soGiamDinh) || 7) : null;
  const totalScore = isVoNhac ? vonhac.total : quyen.total;

  // Esc đóng hộp thoại (không để lan ra phím tắt bảng điểm)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onGoBack && onGoBack();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onGoBack]);

  const onSubmit = (formData) => {
    // Đính kèm điểm tổng vào payload gửi đi (như cũ)
    onAgree({ ...formData, total: totalScore });
  };

  const rangeRule = {
    min: { value: 0, message: t('scoreboard.score_form.score_range_error', 'Phải từ 0-100') },
    max: { value: 100, message: t('scoreboard.score_form.score_range_error', 'Phải từ 0-100') },
  };

  const renderInput = (no, { note, noteTone = 'muted', dropped = false } = {}) => {
    const id = `manual-judge${no}`;
    const err = errors[`judge${no}`];
    return (
      <div key={no} className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor={id} className="text-sm font-bold text-slate-800 dark:text-slate-100">
          {t('ui.quyen.judge_label', 'Giám định {{number}}', { number: no })}
        </label>
        <input
          id={id}
          {...register(`judge${no}`, rangeRule)}
          autoFocus={no === 1}
          type="number"
          step="0.01"
          min="0"
          max="100"
          inputMode="decimal"
          aria-invalid={err ? 'true' : 'false'}
          placeholder="—"
          className={cx(
            'h-16 w-full rounded-lg border-2 bg-white text-center font-score text-[40px] font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/40 dark:bg-slate-900 dark:text-slate-100',
            err
              ? 'border-red-500'
              : dropped
                ? 'border-slate-300 text-slate-500 dark:border-slate-600 dark:text-slate-400'
                : 'border-blue-300 focus:border-blue-500 dark:border-blue-800'
          )}
        />
        {err ? (
          <span className="text-[13px] font-semibold text-red-600 dark:text-red-400">{String(err.message)}</span>
        ) : note ? (
          <span
            className={cx(
              'text-[13px] font-semibold',
              noteTone === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
            )}
          >
            {note}
          </span>
        ) : null}
      </div>
    );
  };

  const subtitle = [
    isVoNhac ? t('ui.vonhac.title', 'Võ nhạc') : t('ui.quyen.title', 'Quyền'),
    matchData?.match_name || matchData?.match_type,
    matchData?.team_name,
    t('ui.quyen.scale', 'thang điểm 0–100'),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-4" onMouseDown={(e) => e.target === e.currentTarget && onGoBack && onGoBack()}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-score-title"
        onSubmit={handleSubmit(onSubmit)}
        className={cx(
          'flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100',
          isVoNhac ? 'max-w-[980px]' : 'max-w-[820px]'
        )}
      >
        {/* Đầu hộp thoại */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-700">
          <div className="min-w-0">
            <h2 id="manual-score-title" className="text-xl font-bold">
              {t('ui.quyen.manual_title', 'Nhập điểm tay')}
            </h2>
            <p className="mt-0.5 truncate text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onGoBack}
            aria-label={t('common.close', 'Đóng')}
            title={t('common.close', 'Đóng')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-700"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        {/* Nội dung */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {isVoNhac && count === 7 ? (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {VONHAC_GROUPS.map((g) => {
                const groupValues = g.judges.map((no) => values[no - 1] || 0);
                const avg = groupValues.reduce((a, b) => a + b, 0) / groupValues.length;
                return (
                  <fieldset key={g.key} className="flex flex-col gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                    <legend className="px-1 text-sm font-bold uppercase text-slate-700 dark:text-slate-200">
                      {t(g.labelKey, g.fallback)} <span className="font-semibold text-amber-600 dark:text-amber-400">· {Math.round(g.weight * 100)}%</span>
                    </legend>
                    {g.judges.map((no) => renderInput(no))}
                    <div className="mt-auto flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-900/60">
                      <span className="text-[13px] font-semibold text-slate-500 dark:text-slate-400">
                        {g.judges.length > 1 ? t('ui.vonhac.average', 'Trung bình') : t('ui.vonhac.score', 'Điểm')}
                      </span>
                      <span className="font-score text-[28px] font-bold leading-none text-slate-900 tabular-nums dark:text-slate-100">{avg.toFixed(2)}</span>
                    </div>
                  </fieldset>
                );
              })}
            </div>
          ) : (
            <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.min(count, 5)}, minmax(0, 1fr))` }}>
              {Array.from({ length: count }).map((_, i) => {
                const no = i + 1;
                if (isVoNhac || count !== 5) return renderInput(no);
                const high = i === quyen.maxIndex;
                const low = i === quyen.minIndex;
                return renderInput(no, {
                  dropped: high || low,
                  noteTone: high || low ? 'muted' : 'ok',
                  note: high
                    ? t('ui.quyen.tag_drop_high', 'Loại · cao nhất')
                    : low
                      ? t('ui.quyen.tag_drop_low', 'Loại · thấp nhất')
                      : t('ui.quyen.note_counted', 'Tính vào tổng'),
                });
              })}
            </div>
          )}

          {/* Tổng tự tính */}
          <div className="mt-5 flex items-center justify-between gap-3 rounded-xl bg-orange-50 px-5 py-4 dark:bg-orange-950/40">
            <div className="min-w-0">
              <div className="font-bold text-orange-800 dark:text-orange-300">{t('ui.quyen.total_auto', 'TỔNG ĐIỂM (tự tính)')}</div>
              <div className="text-[13px] text-orange-800 dark:text-orange-300/90">
                {isVoNhac
                  ? t('ui.vonhac.formula', '30% Chuyên môn + 30% Nghệ thuật + 30% Thực hiện + 10% Trọng tài trưởng')
                  : Number(soGiamDinh) === 5
                    ? t('ui.quyen.rule_drop', 'Loại 1 điểm cao nhất và 1 điểm thấp nhất, cộng 3 điểm còn lại')
                    : t('ui.quyen.rule_sum', 'Cộng điểm tất cả giám định')}
              </div>
            </div>
            <span className="font-score text-[64px] font-bold leading-none text-orange-700 tabular-nums dark:text-orange-400" aria-live="polite">
              {totalScore}
            </span>
          </div>
        </div>

        {/* Nút */}
        <div className="flex justify-end gap-2.5 border-t border-slate-200 px-6 py-4 dark:border-slate-700">
          <Btn variant="secondary" size="lg" onClick={onGoBack}>
            {t('scoreboard.score_form.cancel', 'Hủy')}
          </Btn>
          <Btn variant="primary" size="lg" type="submit">
            {t('ui.quyen.confirm_scores', 'Xác nhận điểm')}
          </Btn>
        </div>
      </form>
    </div>
  );
}

// Render vào <body>: không co theo khung bảng điểm (yêu cầu không tràn layout)
export default withBodyPortal(ManualScoreForm);
