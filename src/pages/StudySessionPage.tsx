import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getClozeAnswerSegments } from '../domain/cloze'
import { TIMED_CARD_DURATION_MS } from '../domain/leitner'
import {
  isWrittenAnswerCorrect,
  normalizeWrittenAnswer,
} from '../domain/writtenQuiz'
import type { StudySessionSummary } from '../domain/session'
import {
  formatDateTime,
  formatDuration,
  formatNumber,
  formatRemainingSeconds,
} from '../lib/format'
import { useNow } from '../lib/useNow'
import { useLeitner } from '../state/leitnerContext'
import {
  getRemainingMs,
  getTimedDeadlineMs,
  selectCurrentCard,
  selectCurrentCardId,
  selectDeck,
  selectDeckCards,
  selectDeckSummary,
  selectSessionSummary,
} from '../state/leitnerState'
import type { StateErrorCode } from '../state/leitnerState'
import type {
  ClozeFlashcard,
  EpochMs,
  FinishedStudySession,
  Flashcard,
  ReviewOutcome,
  StudyMode,
} from '../types/leitner'

const TIMED_WARNING_MS = 5_000

const BOX_STEPS = [1, 2, 3, 4, 5] as const

const SESSION_ERROR_MESSAGES: Partial<Record<StateErrorCode, string>> = {
  'deck-not-found': 'این مجموعه پیدا نشد.',
  'no-due-cards': 'برای این مجموعه کارت سررسیده‌ای وجود ندارد.',
  'session-already-active': 'یک جلسهٔ مطالعهٔ دیگر در جریان است.',
  'stale-card': 'وضعیت این کارت تغییر کرده است؛ دوباره تلاش کنید.',
  'card-not-found': 'این کارت پیدا نشد.',
  'session-not-active': 'جلسه‌ای در جریان نیست.',
  'timeout-not-allowed': 'ثبت پایان زمان در حالت عادی مجاز نیست.',
}

const INTERACTIVE_SELECTOR = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'summary',
  '[contenteditable="true"]',
  '[role="button"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
].join(',')

interface SubmissionGuard {
  sessionId: string | null
  cardId: string
}

interface WrittenQuizResult {
  cardId: string
  question: string
  expected: string
  submitted: string
  correct: boolean
  kind: 'basic' | 'cloze'
  clozeCard: ClozeFlashcard | null
}

interface WrittenQuizState {
  deckId: string
  phase: 'asking' | 'feedback' | 'finished'
  cardIds: readonly string[]
  index: number
  results: readonly WrittenQuizResult[]
  submitted: string
  correct: boolean
}

function findCardById(
  cards: readonly Flashcard[],
  cardId: string | undefined,
): Flashcard | null {
  if (cardId === undefined) {
    return null
  }
  return cards.find((card) => card.id === cardId) ?? null
}

function createWrittenQuiz(
  deckId: string,
  cards: readonly Flashcard[],
): WrittenQuizState | null {
  if (cards.length === 0) {
    return null
  }

  return {
    deckId,
    phase: 'asking',
    cardIds: cards.map((card) => card.id),
    index: 0,
    results: [],
    submitted: '',
    correct: false,
  }
}

function createWrittenQuizResult(
  card: Flashcard,
  submitted: string,
  correct: boolean,
): WrittenQuizResult {
  return {
    cardId: card.id,
    question: card.question,
    expected: card.answer,
    submitted,
    correct,
    kind: card.kind,
    clozeCard: card.kind === 'cloze' ? card : null,
  }
}

function describeSessionError(code: StateErrorCode): string {
  return SESSION_ERROR_MESSAGES[code] ?? 'انجام این کار ممکن نشد؛ دوباره تلاش کنید.'
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(INTERACTIVE_SELECTOR) !== null
}

function StudyNotFound() {
  return (
    <section className="page">
      <div className="card empty-state">
        <h1 className="page__title">مجموعه پیدا نشد</h1>
        <p className="meta">
          نشانی این صفحه معتبر نیست یا مجموعه حذف شده است.
        </p>
        <Link className="button button--primary" to="/">
          بازگشت به مجموعه‌ها
        </Link>
      </div>
    </section>
  )
}

function TimedCountdown({ remainingMs }: { remainingMs: number }) {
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
  deckId: string
  deckName: string
  isTimed: boolean
  modeLabel: string
  remainingMs: number | null
  totalCount: number
}

function StudyTopBar({
  answeredCount,
  deckId,
  deckName,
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

function ClozeAnswer({ card }: { card: ClozeFlashcard }) {
  const segments = getClozeAnswerSegments(card)

  return (
    <div className="cloze-answer">
      <p className="cloze-answer__sentence" dir="auto">
        {segments.map((segment, index) =>
          segment.isTarget ? (
            <mark
              className="cloze-answer__blank"
              key={`target-${index}`}
            >
              {segment.text}
            </mark>
          ) : (
            <span key={`plain-${index}`}>{segment.text}</span>
          ),
        )}
      </p>
      <p className="cloze-answer__target" dir="auto">
        <span className="cloze-answer__target-label">پاسخ جای‌خالی: </span>
        <strong>{card.answer}</strong>
      </p>
    </div>
  )
}

interface WrittenQuizAskingProps {
  answerDraft: string
  card: Flashcard
  index: number
  total: number
  onAnswerChange: (value: string) => void
  onExit: () => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}

function WrittenQuizAsking({
  answerDraft,
  card,
  index,
  total,
  onAnswerChange,
  onExit,
  onSubmit,
}: WrittenQuizAskingProps) {
  const inputId = useId()
  const canSubmit = normalizeWrittenAnswer(answerDraft).length > 0

  return (
    <article className="card stack written-quiz">
      <div className="cluster">
        <span className="tag tag--cloze">آزمون نوشتاری</span>
        <span className="tag tag--muted">
          کارت {formatNumber(index + 1)} از {formatNumber(total)}
        </span>
      </div>
      <p className="written-quiz__question" dir="auto">
        {card.question}
      </p>
      <form className="form" onSubmit={onSubmit}>
        <label className="field__label" htmlFor={inputId}>
          پاسخ شما
        </label>
        <input
          aria-label="پاسخ آزمون نوشتاری"
          autoComplete="off"
          className="written-quiz__input"
          dir="auto"
          id={inputId}
          onChange={(event) => onAnswerChange(event.target.value)}
          value={answerDraft}
        />
        <p className="meta">
          فاصلهٔ ابتدا و انتها و نیم­فاصله نادیده گرفته می‌شوند.
        </p>
        <div className="cluster">
          <button
            className="button button--primary"
            disabled={!canSubmit}
            type="submit"
          >
            ثبت پاسخ
          </button>
          <button
            className="button button--ghost"
            onClick={onExit}
            type="button"
          >
            خروج از آزمون نوشتاری
          </button>
        </div>
      </form>
    </article>
  )
}

interface WrittenQuizFeedbackProps {
  card: Flashcard
  correct: boolean
  expected: string
  index: number
  onExit: () => void
  onNext: () => void
  submitted: string
  total: number
}

function WrittenQuizFeedback({
  card,
  correct,
  expected,
  index,
  onExit,
  onNext,
  submitted,
  total,
}: WrittenQuizFeedbackProps) {
  return (
    <article className="card stack written-quiz">
      <div className="cluster">
        <span className="tag tag--cloze">آزمون نوشتاری</span>
        <span className="tag tag--muted">
          کارت {formatNumber(index + 1)} از {formatNumber(total)}
        </span>
      </div>
      <p
        aria-live="polite"
        className={
          correct
            ? 'written-quiz__status written-quiz__status--correct'
            : 'written-quiz__status written-quiz__status--wrong'
        }
        role="status"
      >
        {correct ? 'پاسخ درست بود.' : 'پاسخ نادرست بود.'}
      </p>
      <p className="written-quiz__question" dir="auto">
        {card.question}
      </p>
      <div className="written-quiz__comparison">
        <p>
          <span className="written-quiz__label">پاسخ شما: </span>
          <span dir="auto">
            {submitted.length === 0 ? 'پاسخی ثبت نشد.' : submitted}
          </span>
        </p>
        <p>
          <span className="written-quiz__label">پاسخ مورد انتظار: </span>
          <span dir="auto">{expected}</span>
        </p>
      </div>
      {card.kind === 'cloze' ? <ClozeAnswer card={card} /> : null}
      <div className="cluster">
        <button
          className="button button--primary"
          onClick={onNext}
          type="button"
        >
          {index + 1 >= total ? 'پایان و مرور نتیجه' : 'کارت بعدی'}
        </button>
        <button
          className="button button--ghost"
          onClick={onExit}
          type="button"
        >
          خروج از آزمون نوشتاری
        </button>
      </div>
    </article>
  )
}

interface WrittenQuizFinishedProps {
  onExit: () => void
  onRestart: () => void
  results: readonly WrittenQuizResult[]
}

function WrittenQuizFinished({
  onExit,
  onRestart,
  results,
}: WrittenQuizFinishedProps) {
  const mistakes = results.filter((result) => !result.correct)
  const correctCount = results.length - mistakes.length
  const accuracy =
    results.length === 0
      ? 0
      : Math.round((correctCount / results.length) * 100)

  return (
    <div className="stack">
      <div className="card stack">
        <h2 className="card__title">نتیجهٔ آزمون نوشتاری</h2>
        <dl className="stat-grid">
          <SummaryStat
            label="کارت‌های آزمون"
            value={formatNumber(results.length)}
          />
          <SummaryStat label="درست" value={formatNumber(correctCount)} />
          <SummaryStat label="نادرست" value={formatNumber(mistakes.length)} />
          <SummaryStat label="دقت" value={`${formatNumber(accuracy)}٪`} />
        </dl>
        <p className="meta">
          این آزمون جعبه و زمان مرور کارت‌ها را تغییر نداد.
        </p>
      </div>

      <div className="card stack">
        <h2 className="card__title">مرور اشتباهات</h2>
        {mistakes.length === 0 ? (
          <p className="meta">همهٔ پاسخ‌ها درست بود.</p>
        ) : (
          <ol className="written-review__list">
            {mistakes.map((result) => (
              <li className="written-review__item" key={result.cardId}>
                <p className="written-review__question" dir="auto">
                  {result.question}
                </p>
                <p>
                  <span className="written-quiz__label">پاسخ شما: </span>
                  <span dir="auto">
                    {result.submitted.length === 0
                      ? 'پاسخی ثبت نشد.'
                      : result.submitted}
                  </span>
                </p>
                <p>
                  <span className="written-quiz__label">پاسخ درست: </span>
                  <span dir="auto">{result.expected}</span>
                </p>
                {result.clozeCard === null ? null : (
                  <ClozeAnswer card={result.clozeCard} />
                )}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="cluster study-actions">
        <button
          className="button button--primary"
          onClick={onRestart}
          type="button"
        >
          شروع دوبارهٔ آزمون نوشتاری
        </button>
        <button className="button" onClick={onExit} type="button">
          بازگشت به حالت مطالعه
        </button>
      </div>
    </div>
  )
}

interface WrittenQuizRunnerProps {
  answerDraft: string
  card: Flashcard | null
  onAnswerChange: (value: string) => void
  onExit: () => void
  onNext: () => void
  onRestart: () => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  quiz: WrittenQuizState
}

function WrittenQuizRunner({
  answerDraft,
  card,
  onAnswerChange,
  onExit,
  onNext,
  onRestart,
  onSubmit,
  quiz,
}: WrittenQuizRunnerProps) {
  if (quiz.phase === 'finished') {
    return (
      <WrittenQuizFinished
        onExit={onExit}
        onRestart={onRestart}
        results={quiz.results}
      />
    )
  }

  if (card === null) {
    return (
      <div className="card empty-state">
        <h2 className="card__title">کارت آزمون پیدا نشد</h2>
        <p className="meta">
          ممکن است این کارت حذف شده باشد. آزمون را دوباره شروع کنید.
        </p>
        <div className="cluster">
          <button
            className="button button--primary"
            onClick={onRestart}
            type="button"
          >
            شروع دوبارهٔ آزمون نوشتاری
          </button>
          <button
            className="button button--ghost"
            onClick={onExit}
            type="button"
          >
            بازگشت به حالت مطالعه
          </button>
        </div>
      </div>
    )
  }

  if (quiz.phase === 'feedback') {
    return (
      <WrittenQuizFeedback
        card={card}
        correct={quiz.correct}
        expected={card.answer}
        index={quiz.index}
        onExit={onExit}
        onNext={onNext}
        submitted={quiz.submitted}
        total={quiz.cardIds.length}
      />
    )
  }

  return (
    <WrittenQuizAsking
      key={quiz.index}
      answerDraft={answerDraft}
      card={card}
      index={quiz.index}
      total={quiz.cardIds.length}
      onAnswerChange={onAnswerChange}
      onExit={onExit}
      onSubmit={onSubmit}
    />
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
          className={card.kind === 'cloze' ? 'tag tag--cloze' : 'tag tag--muted'}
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
            درست
          </button>
          <button
            className="button button--danger"
            onClick={() => onGrade('incorrect')}
            type="button"
          >
            نادرست
          </button>
          <p className="meta">میانبر: ۱ برای درست، ۲ برای نادرست</p>
        </div>
      ) : null}
    </article>
  )
}

interface StudyIdleProps {
  canStartWrittenQuiz: boolean
  deckId: string
  dueCards: number
  nextDueAt: EpochMs | null
  onStart: (mode: StudyMode) => void
  onStartWrittenQuiz: () => void
}

function StudyIdle({
  canStartWrittenQuiz,
  deckId,
  dueCards,
  nextDueAt,
  onStart,
  onStartWrittenQuiz,
}: StudyIdleProps) {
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
              برای شروع مطالعه باید دست‌کم یک کارت سررسیده داشته باشید.
            </p>
            <div className="cluster">
              <Link className="button" to={`/decks/${deckId}`}>
                بازگشت به کارت‌های مجموعه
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
            بدون شمارش زمان؛ اگر صفحه را ببندید، هنگام بازگشت همان کارت
            بی‌پاسخ ادامه می‌یابد.
          </span>
        </button>
        <button
          className="mode-card"
          disabled={!canStart}
          onClick={() => onStart('timed')}
          type="button"
        >
          <span className="mode-card__title">حالت زمان‌دار (۱۵ ثانیه‌ای)</span>
          <span className="mode-card__desc">
            برای هر کارت ۱۵ ثانیه فرصت دارید؛ با پایان زمان، کارت به‌صورت
            خودکار نادرست ثبت می‌شود و به جعبهٔ ۱ بازمی‌گردد.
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
            همهٔ کارت­های مجموعه را به ترتیب فعلی تمرین کنید؛ بدون تغییر جعبه
            و زمان مرور.
          </span>
        </button>
      </div>
    </div>
  )
}

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <dt className="stat__label">{label}</dt>
      <dd className="stat__value">{value}</dd>
    </div>
  )
}

interface StudyFinishedProps {
  deckId: string
  onStartNew: () => void
  session: FinishedStudySession
  summary: StudySessionSummary | null
}

function StudyFinished({
  deckId,
  onStartNew,
  session,
  summary,
}: StudyFinishedProps) {
  const isCompleted = session.finishedReason === 'completed'
  const durationLabel =
    summary !== null && summary.durationMs !== null
      ? formatDuration(summary.durationMs)
      : formatDuration(Math.max(0, session.endedAt - session.startedAt))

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
          بازگشت به کارت‌های مجموعه
        </Link>
        <Link className="button button--ghost" to="/">
          بازگشت به مجموعه‌ها
        </Link>
      </div>
    </div>
  )
}

interface InlineConfirmProps {
  cancelLabel: string
  confirmLabel: string
  description: string
  onCancel: () => void
  onConfirm: () => void
  title: string
}

function InlineConfirm({
  cancelLabel,
  confirmLabel,
  description,
  onCancel,
  onConfirm,
  title,
}: InlineConfirmProps) {
  const titleId = useId()

  return (
    <div
      aria-labelledby={titleId}
      className="confirm-box confirm-box--inline"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onCancel()
        }
      }}
      role="alertdialog"
    >
      <p className="confirm-box__title" id={titleId}>
        {title}
      </p>
      <p className="meta">{description}</p>
      <div className="cluster confirm-box__actions">
        <button
          className="button button--danger"
          onClick={onConfirm}
          type="button"
        >
          {confirmLabel}
        </button>
        <button autoFocus className="button" onClick={onCancel} type="button">
          {cancelLabel}
        </button>
      </div>
    </div>
  )
}

interface StudyOtherSessionProps {
  abandonConfirmOpen: boolean
  activeDeckId: string
  activeDeckName: string | null
  onCancelAbandon: () => void
  onConfirmAbandon: () => void
  onRequestAbandon: () => void
}

function StudyOtherSession({
  abandonConfirmOpen,
  activeDeckId,
  activeDeckName,
  onCancelAbandon,
  onConfirmAbandon,
  onRequestAbandon,
}: StudyOtherSessionProps) {
  return (
    <div className="card stack">
      <h2 className="card__title">یک جلسهٔ دیگر در جریان است</h2>
      <p className="meta">
        {activeDeckName === null
          ? 'جلسهٔ یک مجموعهٔ دیگر'
          : `جلسهٔ «${activeDeckName}»`}{' '}
        هنوز تمام نشده است. برای مطالعهٔ این مجموعه، ابتدا آن جلسه را ادامه دهید
        یا آن را پاک کنید.
      </p>
      <div className="cluster">
        <Link className="button button--primary" to={`/study/${activeDeckId}`}>
          ادامهٔ جلسهٔ جاری
        </Link>
        {abandonConfirmOpen ? null : (
          <button
            className="button button--danger"
            onClick={onRequestAbandon}
            type="button"
          >
            پاک‌کردن جلسهٔ جاری
          </button>
        )}
      </div>
      {abandonConfirmOpen ? (
        <InlineConfirm
          cancelLabel="انصراف"
          confirmLabel="بله، جلسه را پاک کن"
          description="با پاک‌کردن این جلسه، پاسخ‌های ثبت‌شدهٔ آن از بین می‌رود و می‌توانید همین‌جا مطالعه را شروع کنید."
          onCancel={onCancelAbandon}
          onConfirm={onConfirmAbandon}
          title="جلسهٔ جاری پاک شود؟"
        />
      ) : null}
    </div>
  )
}

export function StudySessionPage() {
  const { deckId } = useParams()
  const { state, actions } = useLeitner()
  const session = state.session

  const activeSessionHere =
    session !== null &&
    session.status === 'active' &&
    session.deckId === deckId
      ? session
      : null
  const isTimedHere =
    activeSessionHere !== null && activeSessionHere.mode === 'timed'
  const now = useNow(isTimedHere ? 250 : 30_000)

  const [revealedStepKey, setRevealedStepKey] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [endConfirmKey, setEndConfirmKey] = useState<string | null>(null)
  const [abandonConfirmOpen, setAbandonConfirmOpen] = useState(false)
  const [writtenQuiz, setWrittenQuiz] = useState<WrittenQuizState | null>(null)
  const [writtenAnswerDraft, setWrittenAnswerDraft] = useState('')
  const submittingCardRef = useRef<SubmissionGuard | null>(null)

  const currentCard = selectCurrentCard(state)
  const currentCardId = selectCurrentCardId(state)
  const sessionId = session === null ? null : session.id
  const stepKey =
    session === null || currentCardId === null
      ? null
      : `${session.id}:${session.answers.length}:${currentCardId}`
  const remainingMs = getRemainingMs(session, now)
  const timedDeadlineMs = getTimedDeadlineMs(activeSessionHere)
  const isRevealed = stepKey !== null && revealedStepKey === stepKey
  const endConfirmOpen = stepKey !== null && endConfirmKey === stepKey

  const submitAnswer = useCallback(
    (cardId: string, outcome: ReviewOutcome): void => {
      const guard = submittingCardRef.current
      if (
        guard !== null &&
        guard.sessionId === sessionId &&
        guard.cardId === cardId
      ) {
        return
      }
      submittingCardRef.current = { sessionId, cardId }
      const result = actions.answerCurrentCard(cardId, outcome)
      if (result.ok) {
        setErrorMessage(null)
        setRevealedStepKey(null)
        setEndConfirmKey(null)
        return
      }
      submittingCardRef.current = null
      setErrorMessage(describeSessionError(result.error))
    },
    [actions, sessionId],
  )

  // Releases the double-submit guard once the session actually advances.
  useEffect(() => {
    submittingCardRef.current = null
  }, [currentCardId, sessionId])

  // Schedules the timeout submission from the persisted absolute deadline.
  useEffect(() => {
    if (timedDeadlineMs === null || currentCardId === null) {
      return undefined
    }
    const timerId = window.setTimeout(() => {
      submitAnswer(currentCardId, 'timeout')
    }, Math.max(0, timedDeadlineMs - Date.now()))
    return () => {
      window.clearTimeout(timerId)
    }
  }, [currentCardId, submitAnswer, timedDeadlineMs])

  // Optional keyboard shortcuts, ignored while focus is inside a control.
  useEffect(() => {
    if (activeSessionHere === null) {
      return undefined
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      ) {
        return
      }
      if (event.key === 'Escape') {
        if (endConfirmOpen) {
          event.preventDefault()
          setEndConfirmKey(null)
        }
        return
      }
      if (endConfirmOpen || isInteractiveTarget(event.target)) {
        return
      }
      if (!isRevealed) {
        const isRevealKey =
          event.code === 'Space' ||
          event.key === ' ' ||
          event.key === 'Enter'
        if (isRevealKey && stepKey !== null) {
          event.preventDefault()
          setRevealedStepKey(stepKey)
        }
        return
      }
      if (currentCardId === null) {
        return
      }
      if (
        event.code === 'Digit1' ||
        event.key === '1' ||
        event.key === '۱'
      ) {
        event.preventDefault()
        submitAnswer(currentCardId, 'correct')
        return
      }
      if (
        event.code === 'Digit2' ||
        event.key === '2' ||
        event.key === '۲'
      ) {
        event.preventDefault()
        submitAnswer(currentCardId, 'incorrect')
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [activeSessionHere, currentCardId, endConfirmOpen, isRevealed, stepKey, submitAnswer])

  if (deckId === undefined) {
    return <StudyNotFound />
  }

  const deck = selectDeck(state, deckId)
  if (deck === null) {
    return <StudyNotFound />
  }

  const deckSummary = selectDeckSummary(state, deck.id, now)
  const dueCards = deckSummary === null ? 0 : deckSummary.dueCards
  const nextDueAt = deckSummary === null ? null : deckSummary.nextDueAt
  const deckCards = selectDeckCards(state, deck.id)
  const sessionSummary =
    session !== null && session.deckId === deck.id
      ? selectSessionSummary(state)
      : null
  const activeWrittenQuiz =
    writtenQuiz !== null && writtenQuiz.deckId === deck.id ? writtenQuiz : null
  const writtenQuizCard =
    activeWrittenQuiz === null
      ? null
      : findCardById(
          state.cards,
          activeWrittenQuiz.cardIds[activeWrittenQuiz.index],
        )

  function handleStart(mode: StudyMode): void {
    if (deck === null) {
  return
}
    const result = actions.startSession(deck.id, mode)
    if (result.ok) {
      setErrorMessage(null)
      setRevealedStepKey(null)
      setEndConfirmKey(null)
      return
    }
    setErrorMessage(describeSessionError(result.error))
  }

  function handleEndEarly(): void {
    const result = actions.endSessionEarly()
    if (result.ok) {
      setErrorMessage(null)
      setEndConfirmKey(null)
      return
    }
    setErrorMessage(describeSessionError(result.error))
  }

  function handleClearSession(): void {
    actions.clearSession()
    setErrorMessage(null)
    setRevealedStepKey(null)
    setEndConfirmKey(null)
    setAbandonConfirmOpen(false)
  }

  function startWrittenQuiz(): void {
    if (deck === null) {
  return
}
    const nextQuiz = createWrittenQuiz(deck.id, deckCards)
    if (nextQuiz === null) {
      setErrorMessage('برای آزمون نوشتاری باید کارتی در مجموعه وجود داشته باشد.')
      return
    }
    setWrittenQuiz(nextQuiz)
    setWrittenAnswerDraft('')
    setErrorMessage(null)
  }

  function exitWrittenQuiz(): void {
    setWrittenQuiz(null)
    setWrittenAnswerDraft('')
  }

  function handleWrittenSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (
      activeWrittenQuiz === null ||
      activeWrittenQuiz.phase !== 'asking' ||
      writtenQuizCard === null
    ) {
      return
    }

    const submitted = writtenAnswerDraft
    const correct = isWrittenAnswerCorrect(submitted, writtenQuizCard.answer)
    const result = createWrittenQuizResult(writtenQuizCard, submitted, correct)
    setWrittenQuiz({
      ...activeWrittenQuiz,
      phase: 'feedback',
      results: [...activeWrittenQuiz.results, result],
      submitted,
      correct,
    })
  }

  function handleWrittenNext(): void {
    if (activeWrittenQuiz === null || activeWrittenQuiz.phase !== 'feedback') {
      return
    }

    if (activeWrittenQuiz.index + 1 >= activeWrittenQuiz.cardIds.length) {
      setWrittenQuiz({ ...activeWrittenQuiz, phase: 'finished' })
      return
    }

    setWrittenQuiz({
      ...activeWrittenQuiz,
      phase: 'asking',
      index: activeWrittenQuiz.index + 1,
      submitted: '',
      correct: false,
    })
    setWrittenAnswerDraft('')
  }

  const pageHeader = (
    <header className="page__header">
      <p className="page__eyebrow">
        <Link to={`/decks/${deck.id}`}>کارت‌های مجموعه</Link>
      </p>
      <h1 className="page__title">{deck.name}</h1>
    </header>
  )

  let headerNode: ReactNode
  let body: ReactNode

  if (
    session !== null &&
    session.status === 'active' &&
    session.deckId !== deck.id
  ) {
    const otherDeck = selectDeck(state, session.deckId)
    headerNode = pageHeader
    body = (
      <StudyOtherSession
        abandonConfirmOpen={abandonConfirmOpen}
        activeDeckId={session.deckId}
        activeDeckName={otherDeck === null ? null : otherDeck.name}
        onCancelAbandon={() => setAbandonConfirmOpen(false)}
        onConfirmAbandon={handleClearSession}
        onRequestAbandon={() => setAbandonConfirmOpen(true)}
      />
    )
  } else if (
    session !== null &&
    session.status === 'finished' &&
    session.deckId === deck.id
  ) {
    headerNode = pageHeader
    body = (
      <StudyFinished
        deckId={deck.id}
        onStartNew={handleClearSession}
        session={session}
        summary={sessionSummary}
      />
    )
  } else if (
    session !== null &&
    session.status === 'active' &&
    session.deckId === deck.id
  ) {
    headerNode = (
      <StudyTopBar
        answeredCount={session.answers.length}
        deckId={deck.id}
        deckName={deck.name}
        isTimed={session.mode === 'timed'}
        modeLabel={session.mode === 'timed' ? 'زمان‌دار ۱۵ ثانیه‌ای' : 'عادی'}
        remainingMs={remainingMs}
        totalCount={session.queueCardIds.length}
      />
    )
    body =
      currentCard === null ? (
        <div className="card empty-state">
          <h2 className="card__title">کارت جاری این جلسه پیدا نشد</h2>
          <p className="meta">
            ممکن است این کارت حذف شده باشد. جلسه را ببندید و از نو شروع کنید.
          </p>
          <div className="cluster">
            <button
              className="button button--primary"
              onClick={handleEndEarly}
              type="button"
            >
              پایان جلسه
            </button>
            <Link className="button" to={`/decks/${deck.id}`}>
              بازگشت به کارت‌های مجموعه
            </Link>
          </div>
        </div>
      ) : (
        <div className="stack">
          <FlashcardStage
            card={currentCard}
            isRevealed={isRevealed}
            onGrade={(outcome) => submitAnswer(currentCard.id, outcome)}
            onReveal={() => {
              if (stepKey !== null) {
                setRevealedStepKey(stepKey)
              }
            }}
          />

          <div className="card stack">
            {endConfirmOpen ? (
              <InlineConfirm
                cancelLabel="ادامهٔ مطالعه"
                confirmLabel="بله، پایان بده"
                description="کارت‌های مرورنشده نمره نمی‌گیرند و آمار این جلسه با وضعیت «زودهنگام» ثبت می‌شود."
                onCancel={() => setEndConfirmKey(null)}
                onConfirm={handleEndEarly}
                title="جلسه همین‌جا تمام شود؟"
              />
            ) : (
              <div className="cluster study-actions">
                <button
                  className="button button--ghost"
                  onClick={() => {
                    if (stepKey !== null) {
                      setEndConfirmKey(stepKey)
                    }
                  }}
                  type="button"
                >
                  پایان زودهنگام
                </button>
              </div>
            )}
          </div>
        </div>
      )
  } else if (activeWrittenQuiz !== null) {
    headerNode = pageHeader
    body = (
      <WrittenQuizRunner
        answerDraft={writtenAnswerDraft}
        card={writtenQuizCard}
        onAnswerChange={setWrittenAnswerDraft}
        onExit={exitWrittenQuiz}
        onNext={handleWrittenNext}
        onRestart={startWrittenQuiz}
        onSubmit={handleWrittenSubmit}
        quiz={activeWrittenQuiz}
      />
    )
  } else {
    headerNode = pageHeader
    body = (
      <StudyIdle
        canStartWrittenQuiz={deckCards.length > 0}
        deckId={deck.id}
        dueCards={dueCards}
        nextDueAt={nextDueAt}
        onStart={handleStart}
        onStartWrittenQuiz={startWrittenQuiz}
      />
    )
  }

  return (
    <section className="page">
      {headerNode}

      {errorMessage === null ? null : (
        <div className="banner banner--danger" role="alert">
          <div className="banner__content">
            <p className="banner__title">{errorMessage}</p>
          </div>
        </div>
      )}

      {body}
    </section>
  )
}
