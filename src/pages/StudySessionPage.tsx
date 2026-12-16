import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { StudySessionSummary } from '../domain/session'
import { isWrittenAnswerCorrect } from '../domain/writtenQuiz'
import { StudyActiveView } from '../components/study/StudyActiveView'
import { StudyFinishedView } from '../components/study/StudyFinishedView'
import { StudyIdleView } from '../components/study/StudyIdleView'
import { StudyNotFound } from '../components/study/StudyNotFound'
import { StudyOtherSessionView } from '../components/study/StudyOtherSessionView'
import { WrittenQuizView } from '../components/study/WrittenQuizView'
import {
  createWrittenQuiz,
  createWrittenQuizResult,
} from '../components/study/writtenQuizState'
import type { WrittenQuizState } from '../components/study/writtenQuizState'
import { describeStateError } from '../lib/errorMessages'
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
import type { Flashcard, ReviewOutcome, StudyMode } from '../types/leitner'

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

function findCardById(
  cards: readonly Flashcard[],
  cardId: string | undefined,
): Flashcard | null {
  if (cardId === undefined) {
    return null
  }
  return cards.find((card) => card.id === cardId) ?? null
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(INTERACTIVE_SELECTOR) !== null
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
  const correctCount =
    session === null
      ? 0
      : session.answers.filter((answer) => answer.outcome === 'correct').length
  const incorrectCount =
    session === null
      ? 0
      : session.answers.filter(
          (answer) =>
            answer.outcome === 'incorrect' || answer.outcome === 'timeout',
        ).length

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
      setErrorMessage(describeStateError(result.error))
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
  const sessionSummary: StudySessionSummary | null =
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
    setErrorMessage(describeStateError(result.error))
  }

  function handleEndEarly(): void {
    const result = actions.endSessionEarly()
    if (result.ok) {
      setErrorMessage(null)
      setEndConfirmKey(null)
      return
    }
    setErrorMessage(describeStateError(result.error))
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
        <Link to={`/decks/${deck.id}`}>{'کارت‌های مجموعه'}</Link>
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
      <StudyOtherSessionView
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
      <StudyFinishedView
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
    headerNode = null
    body = (
      <StudyActiveView
        answeredCount={session.answers.length}
        card={currentCard}
        correctCount={correctCount}
        deckId={deck.id}
        deckName={deck.name}
        endConfirmOpen={endConfirmOpen}
        incorrectCount={incorrectCount}
        isRevealed={isRevealed}
        mode={session.mode}
        onCancelEnd={() => setEndConfirmKey(null)}
        onEndEarly={handleEndEarly}
        onGrade={(outcome) => {
          if (currentCardId !== null) {
            submitAnswer(currentCardId, outcome)
          }
        }}
        onRequestEnd={() => {
          if (stepKey !== null) {
            setEndConfirmKey(stepKey)
          }
        }}
        onReveal={() => {
          if (stepKey !== null) {
            setRevealedStepKey(stepKey)
          }
        }}
        remainingMs={remainingMs}
        totalCount={session.queueCardIds.length}
      />
    )
  } else if (activeWrittenQuiz !== null) {
    headerNode = pageHeader
    body = (
      <WrittenQuizView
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
      <StudyIdleView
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
