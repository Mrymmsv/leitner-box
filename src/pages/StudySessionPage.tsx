import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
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
  selectDeckSummary,
  selectSessionSummary,
} from '../state/leitnerState'
import type { StateErrorCode } from '../state/leitnerState'
import type { ReviewOutcome, StudyMode } from '../types/leitner'

const SESSION_ERROR_MESSAGES: Partial<Record<StateErrorCode, string>> = {
  'deck-not-found': 'این مجموعه پیدا نشد.',
  'no-due-cards': 'برای این مجموعه کارت سررسیده‌ای وجود ندارد.',
  'session-already-active': 'یک جلسهٔ مطالعهٔ دیگر در جریان است.',
  'stale-card': 'وضعیت این کارت تغییر کرده است؛ دوباره تلاش کنید.',
  'card-not-found': 'این کارت پیدا نشد.',
  'session-not-active': 'جلسه‌ای در جریان نیست.',
  'timeout-not-allowed': 'زمان این کارت هنوز تمام نشده است.',
}

function describeSessionError(code: StateErrorCode): string {
  return SESSION_ERROR_MESSAGES[code] ?? 'انجام این کار ممکن نشد؛ دوباره تلاش کنید.'
}

function StudyNotFound() {
  return (
    <section className="page">
      <div className="card empty-state">
        <h1 className="page__title">مجموعه پیدا نشد</h1>
        <p className="meta">نشانی این صفحه معتبر نیست یا مجموعه حذف شده است.</p>
        <Link className="button button--primary" to="/">
          بازگشت به مجموعه‌ها
        </Link>
      </div>
    </section>
  )
}

export function StudySessionPage() {
  const { deckId } = useParams()
  const { state, actions } = useLeitner()
  const session = state.session
  const isTimedActive =
    session !== null && session.status === 'active' && session.mode === 'timed'
  const now = useNow(isTimedActive ? 250 : 30_000)

  const [revealedCardId, setRevealedCardId] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const submittingRef = useRef<{ sessionId: string | null; cardId: string } | null>(
    null,
  )

  const currentCard = selectCurrentCard(state)
  const currentCardId = selectCurrentCardId(state)
  const sessionId = session === null ? null : session.id
  const remainingMs = getRemainingMs(session, now)
  const isRevealed = currentCard !== null && revealedCardId === currentCard.id

  const submitAnswer = useCallback(
    (cardId: string, outcome: ReviewOutcome): void => {
      const guard = submittingRef.current
      if (
        guard !== null &&
        guard.sessionId === sessionId &&
        guard.cardId === cardId
      ) {
        return
      }
      submittingRef.current = { sessionId, cardId }
      const result = actions.answerCurrentCard(cardId, outcome)
      if (result.ok) {
        setErrorMessage(null)
        setRevealedCardId(null)
        return
      }
      submittingRef.current = null
      setErrorMessage(describeSessionError(result.error))
    },
    [actions, sessionId],
  )

  // Schedules the timeout submission from the persisted absolute deadline.
  useEffect(() => {
    if (
      session === null ||
      session.status !== 'active' ||
      session.mode !== 'timed' ||
      session.deckId !== deckId ||
      currentCardId === null
    ) {
      return undefined
    }
    const deadlineMs = getTimedDeadlineMs(session)
    if (deadlineMs === null) {
      return undefined
    }
    const timerId = window.setTimeout(() => {
      submitAnswer(currentCardId, 'timeout')
    }, Math.max(0, deadlineMs - Date.now()))
    return () => {
      window.clearTimeout(timerId)
    }
  }, [currentCardId, deckId, session, submitAnswer])

  if (deckId === undefined) {
    return <StudyNotFound />
  }

  const deck = selectDeck(state, deckId)
  if (deck === null) {
    return <StudyNotFound />
  }

  const activeDeckId = deck.id
  const deckSummary = selectDeckSummary(state, activeDeckId, now)
  const sessionSummary = selectSessionSummary(state)

  function handleStart(mode: StudyMode): void {
    const result = actions.startSession(activeDeckId, mode)
    if (result.ok) {
      setErrorMessage(null)
      return
    }
    setErrorMessage(describeSessionError(result.error))
  }

  let body: ReactNode

  if (session !== null && session.status === 'active' && session.deckId !== activeDeckId) {
    const otherDeck = selectDeck(state, session.deckId)
    body = (
      <div className="card stack">
        <h2 className="card__title">یک جلسهٔ دیگر در جریان است</h2>
        <p className="meta">
          جلسهٔ «{otherDeck === null ? 'مجموعهٔ دیگر' : otherDeck.name}» هنوز تمام
          نشده است. برای مطالعهٔ این مجموعه ابتدا آن جلسه را ادامه دهید یا پاک
          کنید.
        </p>
        <div className="cluster">
          <Link
            className="button button--primary"
            to={`/study/${session.deckId}`}
          >
            ادامهٔ جلسهٔ جاری
          </Link>
          <button
            className="button button--danger"
            onClick={() => {
              actions.clearSession()
              setErrorMessage(null)
            }}
            type="button"
          >
            پاک‌کردن جلسهٔ جاری
          </button>
        </div>
      </div>
    )
  } else if (
    session !== null &&
    session.status === 'finished' &&
    session.deckId === activeDeckId
  ) {
    body = (
      <div className="stack">
        <div className="card stack">
          <h2 className="card__title">جلسه به پایان رسید</h2>
          <p className="meta">
            {session.finishedReason === 'completed'
              ? 'همهٔ کارت‌های این جلسه مرور شدند.'
              : 'جلسه پیش از مرور همهٔ کارت‌ها بسته شد.'}
          </p>
          {sessionSummary === null ? (
            <p className="meta">خلاصهٔ این جلسه در دسترس نیست.</p>
          ) : (
            <dl className="stat-grid">
              <div className="stat">
                <dt className="stat__label">کارت‌های جلسه</dt>
                <dd className="stat__value">
                  {formatNumber(sessionSummary.totalQueued)}
                </dd>
              </div>
              <div className="stat">
                <dt className="stat__label">پاسخ‌داده‌شده</dt>
                <dd className="stat__value">
                  {formatNumber(sessionSummary.answeredCount)}
                </dd>
              </div>
              <div className="stat">
                <dt className="stat__label">مرورنشده</dt>
                <dd className="stat__value">
                  {formatNumber(sessionSummary.remainingCount)}
                </dd>
              </div>
              <div className="stat">
                <dt className="stat__label">درست</dt>
                <dd className="stat__value">
                  {formatNumber(sessionSummary.correctCount)}
                </dd>
              </div>
              <div className="stat">
                <dt className="stat__label">نادرست</dt>
                <dd className="stat__value">
                  {formatNumber(sessionSummary.incorrectCount)}
                </dd>
              </div>
              <div className="stat">
                <dt className="stat__label">زمان تمام‌شده</dt>
                <dd className="stat__value">
                  {formatNumber(sessionSummary.timedOutCount)}
                </dd>
              </div>
              <div className="stat">
                <dt className="stat__label">دقت</dt>
                <dd className="stat__value">
                  {formatNumber(Math.round(sessionSummary.accuracyPercent))}٪
                </dd>
              </div>
            </dl>
          )}
          <p className="meta">
            شروع: {formatDateTime(session.startedAt)} · مدت:{' '}
            {formatDuration(session.endedAt - session.startedAt)}
          </p>
        </div>
        <div className="cluster">
          <button
            className="button button--primary"
            onClick={() => {
              actions.clearSession()
              setErrorMessage(null)
            }}
            type="button"
          >
            شروع دوباره
          </button>
          <Link className="button" to={`/decks/${activeDeckId}`}>
            بازگشت به مجموعه
          </Link>
        </div>
      </div>
    )
  } else if (
    session !== null &&
    session.status === 'active' &&
    session.deckId === activeDeckId
  ) {
    body =
      currentCard === null ? (
        <div className="card empty-state">
          <p className="meta">کارت جاری این جلسه پیدا نشد.</p>
        </div>
      ) : (
        <div className="stack">
          <div className="cluster cluster--between">
            <p className="meta">
              کارت {formatNumber(session.answers.length + 1)} از{' '}
              {formatNumber(session.queueCardIds.length)}
            </p>
            {remainingMs === null ? null : (
              <p
                aria-label={`زمان باقی‌مانده: ${formatRemainingSeconds(remainingMs)}`}
                aria-live="off"
                className={
                  remainingMs <= 5000 ? 'countdown countdown--low' : 'countdown'
                }
                role="timer"
              >
                {formatRemainingSeconds(remainingMs)}
              </p>
            )}
          </div>

          <article className="card stack">
            <div className="cluster">
              <span className="tag">
                {currentCard.kind === 'cloze' ? 'جای‌خالی' : 'پرسش و پاسخ'}
              </span>
              <span className="tag">جعبهٔ {formatNumber(currentCard.box)}</span>
            </div>
            <p className="card-prompt">{currentCard.question}</p>
            {isRevealed ? (
              <p className="card-answer">{currentCard.answer}</p>
            ) : (
              <button
                className="button"
                onClick={() => setRevealedCardId(currentCard.id)}
                type="button"
              >
                نمایش پاسخ
              </button>
            )}
          </article>

          <div className="cluster">
            <button
              className="button button--primary"
              onClick={() => submitAnswer(currentCard.id, 'correct')}
              type="button"
            >
              درست
            </button>
            <button
              className="button button--danger"
              onClick={() => submitAnswer(currentCard.id, 'incorrect')}
              type="button"
            >
              نادرست
            </button>
            <button
              className="button button--ghost"
              onClick={() => actions.endSessionEarly()}
              type="button"
            >
              پایان زودهنگام
            </button>
          </div>
        </div>
      )
  } else {
    body = (
      <div className="card stack">
        <h2 className="card__title">آمادهٔ مطالعه</h2>
        <p className="meta">
          {deckSummary === null
            ? 'کارتی برای مرور وجود ندارد.'
            : `${formatNumber(deckSummary.dueCards)} کارت آمادهٔ مرور در این مجموعه است.`}
        </p>
        <div className="cluster">
          <button
            className="button button--primary"
            onClick={() => handleStart('normal')}
            type="button"
          >
            شروع حالت عادی
          </button>
          <button
            className="button"
            onClick={() => handleStart('timed')}
            type="button"
          >
            شروع حالت زمان‌دار
          </button>
        </div>
        <p className="meta">
          در حالت زمان‌دار برای هر کارت ۱۵ ثانیه فرصت دارید و پس از پایان زمان،
          کارت به‌صورت خودکار ثبت می‌شود.
        </p>
      </div>
    )
  }

  return (
    <section className="page">
      <header className="page__header">
        <p className="page__eyebrow">
          <Link to={`/decks/${activeDeckId}`}>{deck.name}</Link>
        </p>
        <h1 className="page__title">جلسهٔ مطالعه</h1>
      </header>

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
