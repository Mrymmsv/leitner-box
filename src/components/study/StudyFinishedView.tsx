import { Link } from 'react-router-dom'
import type { StudySessionSummary } from '../../domain/session'
import {
  formatDateTime,
  formatDuration,
  formatNumber,
} from '../../lib/format'
import type { FinishedStudySession } from '../../types/leitner'
import { SummaryStat } from './StudyBits'

interface StudyFinishedViewProps {
  deckId: string
  onStartNew: () => void
  session: FinishedStudySession
  summary: StudySessionSummary | null
}

export function StudyFinishedView({
  deckId,
  onStartNew,
  session,
  summary,
}: StudyFinishedViewProps) {
  const isCompleted = session.finishedReason === 'completed'
  const durationLabel =
    summary !== null && summary.durationMs !== null
      ? formatDuration(summary.durationMs)
      : formatDuration(Math.max(0, session.endedAt - session.startedAt))
  const boxChangedCount = session.answers.filter(
    (answer) => answer.boxBefore !== answer.boxAfter,
  ).length

  return (
    <div className="stack">
      <div className="card stack">
        <h2 className="card__title">
          {isCompleted
            ? 'جلسهٔ مطالعه کامل شد'
            : 'جلسهٔ مطالعه زودهنگام بسته شد'}
        </h2>
        <p className="meta">
          {isCompleted
            ? 'همهٔ کارت‌های این جلسه مرور شدند.'
            : summary === null
              ? 'این جلسه پیش از مرور همهٔ کارت‌ها بسته شد.'
              : `این جلسه پیش از مرور همهٔ کارت‌ها بسته شد و ${formatNumber(
                  summary.remainingCount,
                )} کارت مرورنشده باقی ماند.`}
        </p>

        {summary === null ? (
          <p className="meta">خلاصهٔ این جلسه در دسترس نیست.</p>
        ) : (
          <dl className="stat-grid">
            <SummaryStat
              label="کارت‌های جلسه"
              value={formatNumber(summary.totalQueued)}
            />
            <SummaryStat
              label="پاسخ‌داده‌شده"
              value={formatNumber(summary.answeredCount)}
            />
            {summary.remainingCount > 0 ? (
              <SummaryStat
                label="باقی‌مانده"
                value={formatNumber(summary.remainingCount)}
              />
            ) : null}
            <SummaryStat
              label="درست"
              value={formatNumber(summary.correctCount)}
            />
            <SummaryStat
              label="نادرست"
              value={formatNumber(summary.incorrectCount)}
            />
            <SummaryStat
              label="زمان تمام‌شده"
              value={formatNumber(summary.timedOutCount)}
            />
            <SummaryStat
              label="دقت"
              value={`${formatNumber(summary.accuracyPercent)}٪`}
            />
            <SummaryStat
              label="تغییر جعبه"
              value={formatNumber(boxChangedCount)}
            />
            <SummaryStat
              label="ارتقایافته"
              value={formatNumber(summary.promotedCount)}
            />
            <SummaryStat
              label="بازنشانی"
              value={formatNumber(summary.resetCount)}
            />
            <SummaryStat label="مدت" value={durationLabel} />
          </dl>
        )}

        <p className="meta">شروع: {formatDateTime(session.startedAt)}</p>
      </div>

      <div className="cluster study-actions">
        <button
          className="button button--primary"
          onClick={onStartNew}
          type="button"
        >
          شروع مطالعهٔ جدید
        </button>
        <Link className="button" to={`/decks/${deckId}`}>
          {'بازگشت به کارت‌های مجموعه'}
        </Link>
        <Link className="button button--ghost" to="/">
          {'بازگشت به مجموعه‌ها'}
        </Link>
      </div>
    </div>
  )
}
