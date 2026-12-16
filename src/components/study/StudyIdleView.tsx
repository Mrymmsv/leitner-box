import { Link } from 'react-router-dom'
import { formatDateTime, formatNumber } from '../../lib/format'
import type { EpochMs, StudyMode } from '../../types/leitner'

interface StudyIdleViewProps {
  canStartWrittenQuiz: boolean
  deckId: string
  dueCards: number
  nextDueAt: EpochMs | null
  onStart: (mode: StudyMode) => void
  onStartWrittenQuiz: () => void
}

export function StudyIdleView({
  canStartWrittenQuiz,
  deckId,
  dueCards,
  nextDueAt,
  onStart,
  onStartWrittenQuiz,
}: StudyIdleViewProps) {
  const canStart = dueCards > 0

  return (
    <div className="stack">
      <div className="card stack">
        <h2 className="card__title">آمادهٔ مطالعه</h2>
        <p className="meta">
          {canStart
            ? `${formatNumber(dueCards)} کارت آمادهٔ مرور در این مجموعه است.`
            : 'اکنون کارتی برای مرور نیست.'}
        </p>
        {canStart || nextDueAt === null ? null : (
          <p className="meta">مرور بعدی: {formatDateTime(nextDueAt)}</p>
        )}
        {canStart ? null : (
          <>
            <p className="panel-note">
              {'برای شروع مطالعه باید دست‌کم یک کارت سررسیده داشته باشید.'}
            </p>
            <div className="cluster">
              <Link className="button" to={`/decks/${deckId}`}>
                {'بازگشت به کارت‌های مجموعه'}
              </Link>
            </div>
          </>
        )}
      </div>

      <div
        aria-label="انتخاب حالت مطالعه"
        className="mode-grid mode-grid--with-quiz"
        role="group"
      >
        <button
          className="mode-card"
          disabled={!canStart}
          onClick={() => onStart('normal')}
          type="button"
        >
          <span className="mode-card__title">حالت عادی</span>
          <span className="mode-card__desc">
            {'بدون شمارش زمان؛ اگر صفحه را ببندید، هنگام بازگشت همان کارت بی‌پاسخ ادامه می‌یابد.'}
          </span>
        </button>
        <button
          className="mode-card"
          disabled={!canStart}
          onClick={() => onStart('timed')}
          type="button"
        >
          <span className="mode-card__title">{'حالت زمان‌دار (۱۵ ثانیه‌ای)'}</span>
          <span className="mode-card__desc">
            {'برای هر کارت ۱۵ ثانیه فرصت دارید؛ با پایان زمان، کارت به‌صورت خودکار نادرست ثبت می‌شود و به جعبهٔ ۱ بازمی‌گردد. با بستن و باز کردن دوبارهٔ صفحه، زمان همان کارت از ابتدا شمارش می‌شود.'}
          </span>
        </button>
        <button
          className="mode-card"
          disabled={!canStartWrittenQuiz}
          onClick={onStartWrittenQuiz}
          type="button"
        >
          <span className="mode-card__title">آزمون نوشتاری</span>
          <span className="mode-card__desc">
            {'همهٔ کارت‌های مجموعه را به ترتیب فعلی تمرین کنید؛ بدون تغییر جعبه و زمان مرور.'}
          </span>
        </button>
      </div>
    </div>
  )
}
