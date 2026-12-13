import type {
  ActiveStudySession,
  BoxNumber,
  DurationMs,
  EpochMs,
  FinishedStudySession,
  Flashcard,
  IntervalUnit,
  ReviewFilter,
  ReviewOutcome,
  SessionAnswer,
  StudyMode,
  StudySession,
} from '../types/leitner'
import { normalizeClozeText } from './cloze'
import { applyReviewOutcome, getDueSummary, isCardDue } from './leitner'

export type SessionTransitionError =
  | 'timeout-not-allowed'
  | 'stale-card'
  | 'card-not-found'

export type RecordSessionAnswerResult =
  | { ok: true; cards: Flashcard[]; session: StudySession }
  | { ok: false; error: SessionTransitionError }

export interface CardFilterCriteria {
  query?: string
  deckId?: string
  box?: BoxNumber
  kind?: 'basic' | 'cloze'
  dueStatus?: ReviewFilter
}

export interface StudySessionSummary {
  totalQueued: number
  answeredCount: number
  remainingCount: number
  correctCount: number
  incorrectCount: number
  timedOutCount: number
  accuracyPercent: number
  promotedCount: number
  resetCount: number
  durationMs: DurationMs | null
}

export function startStudySession(
  deckId: string,
  cards: readonly Flashcard[],
  mode: StudyMode,
  now: EpochMs,
  sessionId: string,
): ActiveStudySession | null {
  const deckCards = cards.filter((card) => card.deckId === deckId)
  const dueCards = getDueSummary(deckCards, now).dueCards

  if (dueCards.length === 0) {
    return null
  }

  return {
    id: sessionId,
    deckId,
    mode,
    queueCardIds: dueCards.map((card) => card.id),
    answers: [],
    startedAt: now,
    status: 'active',
  }
}

export function getCurrentCardId(
  session: ActiveStudySession,
): string | null {
  return session.queueCardIds[session.answers.length] ?? null
}

export function recordSessionAnswer(
  session: ActiveStudySession,
  cards: readonly Flashcard[],
  cardId: string,
  outcome: ReviewOutcome,
  unit: IntervalUnit,
  now: EpochMs,
): RecordSessionAnswerResult {
  if (session.mode === 'normal' && outcome === 'timeout') {
    return { ok: false, error: 'timeout-not-allowed' }
  }

  const currentCardId = getCurrentCardId(session)
  if (currentCardId === null || cardId !== currentCardId) {
    return { ok: false, error: 'stale-card' }
  }

  const cardIndex = cards.findIndex(
    (card) => card.id === cardId && card.deckId === session.deckId,
  )
  if (cardIndex === -1) {
    return { ok: false, error: 'card-not-found' }
  }

  const targetCard = cards[cardIndex]
  if (!targetCard) {
    return { ok: false, error: 'card-not-found' }
  }

  const review = applyReviewOutcome(targetCard, outcome, unit, now)
  const answer: SessionAnswer = {
    cardId,
    outcome,
    answeredAt: now,
    boxBefore: review.boxBefore,
    boxAfter: review.boxAfter,
    nextReviewAtBefore: review.nextReviewAtBefore,
    nextReviewAtAfter: review.nextReviewAtAfter,
  }

  const nextCards = cards.map((card, index) =>
    index === cardIndex ? review.card : card,
  )
  const nextAnswers = [...session.answers, answer]

  if (nextAnswers.length >= session.queueCardIds.length) {
    const finishedSession: FinishedStudySession = {
      ...session,
      answers: nextAnswers,
      status: 'finished',
      endedAt: now,
      finishedReason: 'completed',
    }

    return { ok: true, cards: nextCards, session: finishedSession }
  }

  const activeSession: ActiveStudySession = {
    ...session,
    answers: nextAnswers,
  }

  return { ok: true, cards: nextCards, session: activeSession }
}

export function endStudySessionEarly(
  session: ActiveStudySession,
  now: EpochMs,
): FinishedStudySession {
  return {
    ...session,
    queueCardIds: [...session.queueCardIds],
    answers: [...session.answers],
    status: 'finished',
    endedAt: now,
    finishedReason: 'ended-early',
  }
}

export function getSessionSummary(
  session: StudySession,
): StudySessionSummary {
  const totalQueued = session.queueCardIds.length
  const answeredCount = session.answers.length

  let correctCount = 0
  let incorrectCount = 0
  let timedOutCount = 0
  let promotedCount = 0
  let resetCount = 0

  for (const answer of session.answers) {
    if (answer.outcome === 'correct') {
      correctCount += 1
    } else if (answer.outcome === 'incorrect') {
      incorrectCount += 1
    } else {
      timedOutCount += 1
    }

    if (answer.boxAfter > answer.boxBefore) {
      promotedCount += 1
    } else if (answer.boxAfter < answer.boxBefore) {
      resetCount += 1
    }
  }

  return {
    totalQueued,
    answeredCount,
    remainingCount: Math.max(0, totalQueued - answeredCount),
    correctCount,
    incorrectCount,
    timedOutCount,
    accuracyPercent:
      answeredCount === 0
        ? 0
        : Math.round((correctCount / answeredCount) * 100),
    promotedCount,
    resetCount,
    durationMs:
      session.status === 'finished'
        ? Math.max(0, session.endedAt - session.startedAt)
        : null,
  }
}

function matchesQuery(card: Flashcard, normalizedQuery: string): boolean {
  if (normalizedQuery.length === 0) {
    return true
  }

  return (
    normalizeClozeText(card.question).includes(normalizedQuery) ||
    normalizeClozeText(card.answer).includes(normalizedQuery)
  )
}

export function filterCards(
  cards: readonly Flashcard[],
  criteria: CardFilterCriteria,
  now: EpochMs,
): Flashcard[] {
  const normalizedQuery = normalizeClozeText(criteria.query ?? '')

  return cards.filter((card) => {
    if (!matchesQuery(card, normalizedQuery)) {
      return false
    }

    if (criteria.deckId !== undefined && card.deckId !== criteria.deckId) {
      return false
    }

    if (criteria.box !== undefined && card.box !== criteria.box) {
      return false
    }

    if (criteria.kind !== undefined && card.kind !== criteria.kind) {
      return false
    }

    if (criteria.dueStatus === 'due') {
      return isCardDue(card, now)
    }

    if (criteria.dueStatus === 'not-due') {
      return !isCardDue(card, now)
    }

    return true
  })
}
