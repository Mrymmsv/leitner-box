import { Link } from 'react-router-dom'
import { TIMED_CARD_DURATION_MS } from '../../domain/leitner'
import {
  formatNumber,
  formatRemainingSeconds,
} from '../../lib/format'
import type { Flashcard, ReviewOutcome, StudyMode } from '../../types/leitner'
import { ConfirmBox } from '../ConfirmBox'
import { ClozeAnswer } from './StudyBits'

const TIMED_WARNING_MS = 5_000

const BOX_STEPS = [1, 2, 3, 4, 5] as const

interface TimedCountdownProps {
  remainingMs: number
}

function TimedCountdown({ remainingMs }: TimedCountdownProps) {
  const isLow = remainingMs <= TIMED_WARNING_MS
  const ratio = Math.min(1, Math.max(0, remainingMs / TIMED_CARD_DURATION_MS))
  const label = formatRemainingSeconds(remainingMs)

  return (
    <div className="study-timer">
      <p
        aria-label={`زمان باقی‌مانده: ${label}`}
        aria-live="off"
        className={isLow ? 'countdown countdown--low' : 'countdown'}
        role="timer"
      >
        {label}
      </p>
      <div
        aria-hidden="true"
        className={
          isLow ? 'countdown-bar countdown-bar--low' : 'countdown-bar'
        }
      >
        <span
          className="countdown-bar__fill"
          style={{ inlineSize: `${Math.round(ratio * 100)}%` }}
        />
      </div>
    </div>
  )
}

interface StudyTopBarProps {
  answeredCount: number
  correctCount: number
  deckId: string
  deckName: string
  incorrectCount: number
  isTimed: boolean
  modeLabel: string
  remainingMs: number | null
  totalCount: number
}

function StudyTopBar({
  answeredCount,
  correctCount,
  deckId,
  deckName,
  incorrectCount,
  isTimed,
  modeLabel,
  remainingMs,
  totalCount,
}: StudyTopBarProps) {
  const position =
    totalCount === 0 ? 0 : Math.min(totalCount, answeredCount + 1)
  const percent =
    totalCount === 0 ? 0 : Math.round((answeredCount / totalCount) * 100)
  const progressLabel = `کارت ${formatNumber(position)} از ${formatNumber(totalCount)}`

  return (
    <header className="study-topbar">
      <div className="study-topbar__row">
        <Link className="study-topbar__back" to={`/decks/${deckId}`}>
          بازگشت به مجموعه
        </Link>
        <span className={isTimed ? 'tag tag--timed' : 'tag'}>{modeLabel}</span>
      </div>
      <h1 className="study-topbar__title">{deckName}</h1>
      <div className="study-progress">
        <p className="study-progress__label">{progressLabel}</p>
        <div className="study-progress__counts">
          <span className="study-count study-count--correct">
            درست: {formatNumber(correctCount)}
          </span>
          <span className="study-count study-count--incorrect">
            غلط: {formatNumber(incorrectCount)}
          </span>
        </div>
        <div
          aria-label="پیشرفت جلسه"
          aria-valuemax={totalCount}
          aria-valuemin={0}
          aria-valuenow={answeredCount}
          aria-valuetext={progressLabel}
          className="progress"
          role="progressbar"
        >
          <span
            className="progress__fill"
            style={{ inlineSize: `${percent}%` }}
          />
        </div>
      </div>
      {remainingMs === null ? null : (
        <TimedCountdown remainingMs={remainingMs} />
      )}
    </header>
  )
}

interface FlashcardStageProps {
  card: Flashcard
  isRevealed: boolean
  onGrade: (outcome: ReviewOutcome) => void
  onReveal: () => void
}

function FlashcardStage({
  card,
  isRevealed,
  onGrade,
  onReveal,
}: FlashcardStageProps) {
  return (
    <article className="card stack flashcard">
      <div className="cluster">
        <span
          className={
            card.kind === 'cloze' ? 'tag tag--cloze' : 'tag tag--muted'
          }
        >
          {card.kind === 'cloze' ? 'جای‌خالی' : 'عادی'}
        </span>
        <span className="tag tag--box">جعبهٔ {formatNumber(card.box)}</span>
        <span aria-hidden="true" className="box-ladder">
          {BOX_STEPS.map((step) => (
            <span
              className={
                step <= card.box
                  ? 'box-ladder__step box-ladder__step--on'
                  : 'box-ladder__step'
              }
              key={step}
            />
          ))}
        </span>
      </div>

      <p className="flashcard__question" dir="auto">
        {card.question}
      </p>

      <p aria-live="polite" className="visually-hidden" role="status">
        {isRevealed ? 'پاسخ نمایش داده شد.' : ''}
      </p>

      {isRevealed ? (
        <div className="flashcard__answer-block">
          <p className="flashcard__answer-label">پاسخ</p>
          {card.kind === 'cloze' ? (
            <ClozeAnswer card={card} />
          ) : (
            <p className="flashcard__answer" dir="auto">
              {card.answer}
            </p>
          )}
        </div>
      ) : (
        <div className="cluster">
          <button
            className="button button--primary"
            onClick={onReveal}
            type="button"
          >
            نمایش پاسخ
          </button>
          <p className="meta">میانبر: کلید فاصله یا اینتر</p>
        </div>
      )}

      {isRevealed ? (
        <div className="cluster study-actions">
          <button
            className="button button--primary"
            onClick={() => onGrade('correct')}
            type="button"
          >
            بلد بودم
          </button>
          <button
            className="button button--danger"
            onClick={() => onGrade('incorrect')}
            type="button"
          >
            بلد نبودم
          </button>
          <p className="meta">فاصله نمایش پاسخ، ۱ بلد بودم، ۲ بلد نبودم</p>
        </div>
      ) : null}
    </article>
  )
}

interface StudyActiveViewProps {
  answeredCount: number
  card: Flashcard | null
  correctCount: number
  deckId: string
  deckName: string
  endConfirmOpen: boolean
  incorrectCount: number
  isRevealed: boolean
  mode: StudyMode
  onCancelEnd: () => void
  onEndEarly: () => void
  onGrade: (outcome: ReviewOutcome) => void
  onRequestEnd: () => void
  onReveal: () => void
  remainingMs: number | null
  totalCount: number
}

export function StudyActiveView({
  answeredCount,
  card,
  correctCount,
  deckId,
  deckName,
  endConfirmOpen,
  incorrectCount,
  isRevealed,
  mode,
  onCancelEnd,
  onEndEarly,
  onGrade,
  onRequestEnd,
  onReveal,
  remainingMs,
  totalCount,
}: StudyActiveViewProps) {
  const modeLabel = mode === 'timed' ? 'زمان‌دار ۱۵ ثانیه‌ای' : 'عادی'

  return (
    <>
      <StudyTopBar
        answeredCount={answeredCount}
        correctCount={correctCount}
        deckId={deckId}
        deckName={deckName}
        incorrectCount={incorrectCount}
        isTimed={mode === 'timed'}
        modeLabel={modeLabel}
        remainingMs={remainingMs}
        totalCount={totalCount}
      />

      {card === null ? (
        <div className="card empty-state">
          <h2 className="card__title">کارت جاری این جلسه پیدا نشد</h2>
          <p className="meta">
            ممکن است این کارت حذف شده باشد. جلسه را ببندید و از نو شروع کنید.
          </p>
          <div className="cluster">
            <button
              className="button button--primary"
              onClick={onEndEarly}
              type="button"
            >
              پایان جلسه
            </button>
            <Link className="button" to={`/decks/${deckId}`}>
              {'بازگشت به کارت‌های مجموعه'}
            </Link>
          </div>
        </div>
      ) : (
        <div className="stack">
          <FlashcardStage
            card={card}
            isRevealed={isRevealed}
            onGrade={onGrade}
            onReveal={onReveal}
          />

          <div className="card stack">
            {endConfirmOpen ? (
              <ConfirmBox
                cancelLabel="ادامهٔ مطالعه"
                confirmLabel="بله، پایان بده"
                description="کارت‌های مرورنشده نمره نمی‌گیرند و آمار این جلسه با وضعیت «زودهنگام» ثبت می‌شود."
                onCancel={onCancelEnd}
                onConfirm={onEndEarly}
                title="جلسه همین‌جا تمام شود؟"
              />
            ) : (
              <div className="cluster study-actions">
                <button
                  className="button button--ghost"
                  onClick={onRequestEnd}
                  type="button"
                >
                  پایان زودهنگام
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
