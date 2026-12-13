import { describe, expect, it } from 'vitest'
import type {
  ActiveStudySession,
  BasicFlashcard,
  ClozeFlashcard,
  EpochMs,
  FinishedStudySession,
  Flashcard,
  IntervalUnit,
  ReviewOutcome,
  SessionAnswer,
  StudyMode,
  StudySession,
} from '../types/leitner'
import { getIntervalMs } from './leitner'
import {
  endStudySessionEarly,
  filterCards,
  getCurrentCardId,
  getSessionSummary,
  recordSessionAnswer,
  startStudySession,
} from './session'

const NOW = 1_700_000_000_000
const LATER = NOW + 60_000

function makeCard(overrides: Partial<BasicFlashcard> = {}): BasicFlashcard {
  return {
    id: 'card-1',
    deckId: 'deck-1',
    question: 'Question',
    answer: 'Answer',
    box: 1,
    nextReviewAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    kind: 'basic',
    ...overrides,
  }
}

function makeClozeCard(
  overrides: Partial<ClozeFlashcard> = {},
): ClozeFlashcard {
  return {
    id: 'cloze-1',
    deckId: 'deck-1',
    question: 'Question [[Answer]]',
    answer: 'Answer',
    box: 1,
    nextReviewAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    kind: 'cloze',
    clozeGroupId: 'group-1',
    clozeTemplate: 'Question [[Answer]]',
    clozeAnswer: 'Answer',
    clozeOccurrence: 1,
    ...overrides,
  }
}

function makeAnswer(overrides: Partial<SessionAnswer> = {}): SessionAnswer {
  return {
    cardId: 'card-1',
    outcome: 'correct',
    answeredAt: NOW,
    boxBefore: 1,
    boxAfter: 2,
    nextReviewAtBefore: NOW,
    nextReviewAtAfter: LATER,
    ...overrides,
  }
}

function makeActiveSession(
  overrides: Partial<ActiveStudySession> = {},
): ActiveStudySession {
  return {
    id: 'session-1',
    deckId: 'deck-1',
    mode: 'normal',
    queueCardIds: ['card-1', 'card-2'],
    answers: [],
    startedAt: NOW,
    status: 'active',
    ...overrides,
  }
}

function makeFinishedSession(
  overrides: Partial<FinishedStudySession> = {},
): FinishedStudySession {
  return {
    id: 'session-1',
    deckId: 'deck-1',
    mode: 'normal',
    queueCardIds: ['card-1', 'card-2'],
    answers: [],
    startedAt: NOW,
    status: 'finished',
    endedAt: LATER,
    finishedReason: 'completed',
    ...overrides,
  }
}

function findCard(cards: readonly Flashcard[], id: string): Flashcard {
  const card = cards.find((candidate) => candidate.id === id)

  if (!card) {
    throw new Error(`Missing card: ${id}`)
  }

  return card
}

function cardIds(cards: readonly Flashcard[]): string[] {
  return cards.map((card) => card.id)
}

function startSession(
  cards: readonly Flashcard[],
  mode: StudyMode = 'normal',
  now: EpochMs = NOW,
  deckId = 'deck-1',
  sessionId = 'session-1',
): ActiveStudySession {
  const session = startStudySession(deckId, cards, mode, now, sessionId)

  if (!session) {
    throw new Error('Expected a session with due cards')
  }

  return session
}

function recordOrThrow(
  session: ActiveStudySession,
  cards: readonly Flashcard[],
  cardId: string,
  outcome: ReviewOutcome = 'correct',
  unit: IntervalUnit = 'day',
  now: EpochMs = NOW,
): { cards: Flashcard[]; session: StudySession } {
  const result = recordSessionAnswer(
    session,
    cards,
    cardId,
    outcome,
    unit,
    now,
  )

  if (!result.ok) {
    throw new Error(`Unexpected session rejection: ${result.error}`)
  }

  return { cards: result.cards, session: result.session }
}

function expectActive(session: StudySession): ActiveStudySession {
  if (session.status !== 'active') {
    throw new Error('Expected an active session')
  }

  return session
}

function expectFinished(session: StudySession): FinishedStudySession {
  if (session.status !== 'finished') {
    throw new Error('Expected a finished session')
  }

  return session
}

describe('startStudySession', () => {
  it('queues only due cards from the requested deck in due order', () => {
    const cards = [
      makeCard({ id: 'late', nextReviewAt: NOW - 5, createdAt: 10 }),
      makeCard({ id: 'early-b', nextReviewAt: NOW - 10, createdAt: 2 }),
      makeCard({ id: 'early-a', nextReviewAt: NOW - 10, createdAt: 1 }),
      makeCard({ id: 'future', nextReviewAt: NOW + 1 }),
      makeCard({
        id: 'other-deck',
        deckId: 'deck-2',
        nextReviewAt: NOW - 100,
      }),
    ]
    const originalOrder = cards.map((card) => card.id)

    const session = startStudySession(
      'deck-1',
      cards,
      'normal',
      NOW,
      'session-1',
    )

    expect(session).toEqual({
      id: 'session-1',
      deckId: 'deck-1',
      mode: 'normal',
      queueCardIds: ['early-a', 'early-b', 'late'],
      answers: [],
      startedAt: NOW,
      status: 'active',
    })
    expect(cards.map((card) => card.id)).toEqual(originalOrder)
  })

  it('preserves timed mode and the due queue', () => {
    const session = startStudySession(
      'deck-1',
      [makeCard({ id: 'card-1' }), makeCard({ id: 'card-2' })],
      'timed',
      NOW,
      'session-timed',
    )

    expect(session?.mode).toBe('timed')
    expect(session?.queueCardIds).toEqual(['card-1', 'card-2'])
  })

  it('returns null when the deck has no due cards', () => {
    expect(
      startStudySession(
        'deck-1',
        [makeCard({ nextReviewAt: NOW + 1 })],
        'normal',
        NOW,
        'session-1',
      ),
    ).toBeNull()
    expect(
      startStudySession('deck-1', [], 'timed', NOW, 'session-1'),
    ).toBeNull()
    expect(
      startStudySession(
        'missing-deck',
        [makeCard()],
        'normal',
        NOW,
        'session-1',
      ),
    ).toBeNull()
  })

  it('breaks full timestamp ties by id', () => {
    const session = startSession([
      makeCard({ id: 'card-z', nextReviewAt: NOW - 5, createdAt: NOW - 100 }),
      makeCard({ id: 'card-a', nextReviewAt: NOW - 5, createdAt: NOW - 100 }),
    ])

    expect(session.queueCardIds).toEqual(['card-a', 'card-z'])
  })
})

describe('getCurrentCardId', () => {
  it('walks the queue as answers are recorded', () => {
    const cards = [makeCard({ id: 'card-1' }), makeCard({ id: 'card-2' })]
    const session = startSession(cards)

    expect(getCurrentCardId(session)).toBe('card-1')

    const first = recordOrThrow(session, cards, 'card-1')

    expect(getCurrentCardId(expectActive(first.session))).toBe('card-2')
  })

  it('returns null when an active session has no unanswered cards', () => {
    const exhausted = makeActiveSession({
      queueCardIds: ['card-1'],
      answers: [makeAnswer()],
    })

    expect(getCurrentCardId(exhausted)).toBeNull()
    expect(getCurrentCardId(makeActiveSession({ queueCardIds: [] }))).toBeNull()
  })
})

describe('recordSessionAnswer', () => {
  it('applies a correct review without mutating inputs', () => {
    const cards = [
      makeCard({ id: 'card-1', box: 1, nextReviewAt: NOW - 2 }),
      makeCard({ id: 'card-2', box: 2, nextReviewAt: NOW - 1 }),
    ]
    const snapshot = cards.map((card) => ({ ...card }))
    const session = startSession(cards)

    const result = recordSessionAnswer(
      session,
      cards,
      'card-1',
      'correct',
      'day',
      NOW,
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }

    const updated = findCard(result.cards, 'card-1')
    const expectedNextReviewAt = NOW + getIntervalMs(2, 'day')
    const answer = result.session.answers[0]

    expect(updated.box).toBe(2)
    expect(updated.nextReviewAt).toBe(expectedNextReviewAt)
    expect(updated.updatedAt).toBe(NOW)
    expect(result.cards).not.toBe(cards)
    expect(result.cards.map((card) => card.id)).toEqual(['card-1', 'card-2'])
    expect(findCard(result.cards, 'card-2')).toBe(findCard(cards, 'card-2'))
    expect(cards).toEqual(snapshot)
    expect(session.answers).toEqual([])
    expect(result.session.status).toBe('active')
    expect(result.session.answers).toHaveLength(1)
    expect(answer?.cardId).toBe('card-1')
    expect(answer?.outcome).toBe('correct')
    expect(answer?.answeredAt).toBe(NOW)
    expect(answer?.boxBefore).toBe(1)
    expect(answer?.boxAfter).toBe(2)
    expect(answer?.nextReviewAtBefore).toBe(NOW - 2)
    expect(answer?.nextReviewAtAfter).toBe(expectedNextReviewAt)
  })

  it('auto-completes after the final queued card is answered', () => {
    const cards = [makeCard({ id: 'card-1' }), makeCard({ id: 'card-2' })]
    const session = startSession(cards)

    const first = recordOrThrow(session, cards, 'card-1', 'correct', 'day', NOW)
    const active = expectActive(first.session)

    expect(active.answers).toHaveLength(1)
    expect(getCurrentCardId(active)).toBe('card-2')

    const second = recordOrThrow(
      active,
      first.cards,
      'card-2',
      'correct',
      'day',
      NOW + 1000,
    )
    const finished = expectFinished(second.session)

    expect(finished.status).toBe('finished')
    expect(finished.finishedReason).toBe('completed')
    expect(finished.endedAt).toBe(NOW + 1000)
    expect(finished.answers.map((answer) => answer.cardId)).toEqual([
      'card-1',
      'card-2',
    ])
    expect(active.answers).toHaveLength(1)
    expect(session.answers).toHaveLength(0)
  })

  it('resets an incorrect card to box 1', () => {
    const card = makeCard({ id: 'card-1', box: 4, nextReviewAt: NOW - 10 })
    const session = startSession([card])

    const result = recordOrThrow(
      session,
      [card],
      'card-1',
      'incorrect',
      'minute',
      NOW,
    )
    const updated = findCard(result.cards, 'card-1')

    expect(updated.box).toBe(1)
    expect(updated.nextReviewAt).toBe(NOW + getIntervalMs(1, 'minute'))
  })

  it('allows a timeout in timed mode and treats it as a reset', () => {
    const card = makeCard({ id: 'card-1', box: 3 })
    const session = startSession([card], 'timed')

    const result = recordOrThrow(session, [card], 'card-1', 'timeout')
    const updated = findCard(result.cards, 'card-1')

    expect(updated.box).toBe(1)
    expect(result.session.answers[0]?.outcome).toBe('timeout')
  })

  it('rejects a timeout in normal mode', () => {
    const card = makeCard({ id: 'card-1' })
    const session = startSession([card])

    const result = recordSessionAnswer(
      session,
      [card],
      'card-1',
      'timeout',
      'day',
      NOW,
    )

    expect(result).toEqual({ ok: false, error: 'timeout-not-allowed' })
    expect(session.answers).toEqual([])
  })

  it('rejects duplicate and out-of-order submissions', () => {
    const cards = [
      makeCard({ id: 'card-1' }),
      makeCard({ id: 'card-2' }),
      makeCard({ id: 'card-3' }),
    ]
    const session = startSession(cards)
    const first = recordOrThrow(session, cards, 'card-1')
    const active = expectActive(first.session)

    expect(
      recordSessionAnswer(
        active,
        first.cards,
        'card-1',
        'correct',
        'day',
        NOW + 1,
      ),
    ).toEqual({ ok: false, error: 'stale-card' })
    expect(
      recordSessionAnswer(
        active,
        first.cards,
        'card-3',
        'correct',
        'day',
        NOW + 1,
      ),
    ).toEqual({ ok: false, error: 'stale-card' })
  })

  it('rejects a missing card or a card from another deck', () => {
    const queuedCard = makeCard({ id: 'card-1' })
    const session = startSession([queuedCard])

    expect(
      recordSessionAnswer(session, [], 'card-1', 'correct', 'day', NOW),
    ).toEqual({ ok: false, error: 'card-not-found' })
    expect(
      recordSessionAnswer(
        session,
        [makeCard({ id: 'card-1', deckId: 'deck-2' })],
        'card-1',
        'correct',
        'day',
        NOW,
      ),
    ).toEqual({ ok: false, error: 'card-not-found' })
  })

  it('rejects stale answers when the active queue is already exhausted', () => {
    const session = makeActiveSession({
      queueCardIds: ['card-1'],
      answers: [makeAnswer()],
    })

    expect(
      recordSessionAnswer(
        session,
        [makeCard({ id: 'card-1' })],
        'card-1',
        'correct',
        'day',
        NOW,
      ),
    ).toEqual({ ok: false, error: 'stale-card' })
  })

  it('preserves cloze-specific fields after a review', () => {
    const cloze = makeClozeCard({ id: 'cloze-1', box: 2 })
    const session = startSession([cloze])

    const result = recordOrThrow(session, [cloze], 'cloze-1')
    const updated = findCard(result.cards, 'cloze-1')

    expect(updated).toEqual({
      ...cloze,
      box: 3,
      nextReviewAt: NOW + getIntervalMs(3, 'day'),
    })
  })
})

describe('endStudySessionEarly', () => {
  it('finishes with ended-early and copies the array references', () => {
    const cards = [makeCard({ id: 'card-1' }), makeCard({ id: 'card-2' })]
    const session = startSession(cards)
    const first = recordOrThrow(session, cards, 'card-1')
    const active = expectActive(first.session)

    const finished = endStudySessionEarly(active, NOW + 5000)

    expect(finished.status).toBe('finished')
    expect(finished.finishedReason).toBe('ended-early')
    expect(finished.endedAt).toBe(NOW + 5000)
    expect(finished.answers).toHaveLength(1)
    expect(finished.queueCardIds).toEqual(['card-1', 'card-2'])
    expect(finished.queueCardIds).not.toBe(active.queueCardIds)
    expect(finished.answers).not.toBe(active.answers)
    expect(active.status).toBe('active')
    expect(active.answers).toHaveLength(1)
  })
})

describe('getSessionSummary', () => {
  it('reports zero accuracy for an active session with no answers', () => {
    const summary = getSessionSummary(
      makeActiveSession({ queueCardIds: ['card-1', 'card-2', 'card-3'] }),
    )

    expect(summary).toEqual({
      totalQueued: 3,
      answeredCount: 0,
      remainingCount: 3,
      correctCount: 0,
      incorrectCount: 0,
      timedOutCount: 0,
      accuracyPercent: 0,
      promotedCount: 0,
      resetCount: 0,
      durationMs: null,
    })
  })

  it('counts outcomes and distinguishes promotions from resets', () => {
    const summary = getSessionSummary(
      makeFinishedSession({
        queueCardIds: ['a', 'b', 'c', 'd', 'e'],
        answers: [
          makeAnswer({
            cardId: 'a',
            outcome: 'correct',
            boxBefore: 4,
            boxAfter: 5,
          }),
          makeAnswer({
            cardId: 'b',
            outcome: 'correct',
            boxBefore: 5,
            boxAfter: 5,
          }),
          makeAnswer({
            cardId: 'c',
            outcome: 'incorrect',
            boxBefore: 1,
            boxAfter: 1,
          }),
          makeAnswer({
            cardId: 'd',
            outcome: 'incorrect',
            boxBefore: 3,
            boxAfter: 1,
          }),
          makeAnswer({
            cardId: 'e',
            outcome: 'timeout',
            boxBefore: 2,
            boxAfter: 1,
          }),
        ],
        startedAt: NOW,
        endedAt: NOW + 5000,
      }),
    )

    expect(summary).toEqual({
      totalQueued: 5,
      answeredCount: 5,
      remainingCount: 0,
      correctCount: 2,
      incorrectCount: 2,
      timedOutCount: 1,
      accuracyPercent: 40,
      promotedCount: 1,
      resetCount: 2,
      durationMs: 5000,
    })
  })

  it('summarizes a partially answered ended-early session', () => {
    const summary = getSessionSummary(
      makeFinishedSession({
        queueCardIds: ['a', 'b', 'c', 'd'],
        answers: [
          makeAnswer({
            cardId: 'a',
            outcome: 'correct',
            boxBefore: 1,
            boxAfter: 2,
          }),
          makeAnswer({
            cardId: 'b',
            outcome: 'timeout',
            boxBefore: 2,
            boxAfter: 1,
          }),
        ],
        finishedReason: 'ended-early',
        startedAt: NOW,
        endedAt: NOW + 3000,
      }),
    )

    expect(summary).toEqual({
      totalQueued: 4,
      answeredCount: 2,
      remainingCount: 2,
      correctCount: 1,
      incorrectCount: 0,
      timedOutCount: 1,
      accuracyPercent: 50,
      promotedCount: 1,
      resetCount: 1,
      durationMs: 3000,
    })
  })

  it('reports zero accuracy and non-negative duration for a completed empty session', () => {
    const summary = getSessionSummary(
      makeFinishedSession({
        answers: [],
        startedAt: NOW + 1000,
        endedAt: NOW,
      }),
    )

    expect(summary.accuracyPercent).toBe(0)
    expect(summary.remainingCount).toBe(2)
    expect(summary.durationMs).toBe(0)
  })
})

describe('filterCards', () => {
  const cards: readonly Flashcard[] = [
    makeCard({
      id: 'persian-question',
      deckId: 'deck-1',
      box: 2,
      question: 'علي كتاب',
      answer: 'پاسخ',
      nextReviewAt: NOW - 1,
    }),
    makeCard({
      id: 'arabic-answer',
      deckId: 'deck-1',
      box: 3,
      question: 'سوال',
      answer: 'علي',
      nextReviewAt: NOW + 1,
    }),
    makeCard({
      id: 'latin',
      deckId: 'deck-2',
      box: 2,
      question: 'Café',
      answer: 'Coffee',
      nextReviewAt: NOW - 1,
    }),
    makeClozeCard({
      id: 'cloze',
      deckId: 'deck-1',
      box: 2,
      question: 'Question [[Answer]]',
      answer: 'Answer',
      nextReviewAt: NOW - 1,
    }),
  ]

  it('returns all cards in input order when there are no criteria', () => {
    const result = filterCards(cards, {}, NOW)

    expect(cardIds(result)).toEqual(cardIds(cards))
    expect(result).not.toBe(cards)
  })

  it('normalizes Arabic yeh and kaf for Persian search', () => {
    expect(cardIds(filterCards(cards, { query: ' علي ' }, NOW))).toEqual([
      'persian-question',
      'arabic-answer',
    ])
    expect(cardIds(filterCards(cards, { query: 'کتاب' }, NOW))).toEqual([
      'persian-question',
    ])
  })

  it('matches both question and answer text', () => {
    expect(cardIds(filterCards(cards, { query: 'سوال' }, NOW))).toEqual([
      'arabic-answer',
    ])
    expect(cardIds(filterCards(cards, { query: 'پاسخ' }, NOW))).toEqual([
      'persian-question',
    ])
  })

  it('is case-insensitive and NFC-normalizes the query', () => {
    const composed = makeCard({
      id: 'composed',
      deckId: 'deck-3',
      question: 'Café',
    })
    const decomposed = makeCard({
      id: 'decomposed',
      deckId: 'deck-3',
      question: 'Cafe\u0301',
    })

    const nfcMatches = filterCards(
      [composed, decomposed],
      { query: 'CAFÉ' },
      NOW,
    )

    expect(cardIds(nfcMatches)).toEqual(['composed', 'decomposed'])
    expect(cardIds(filterCards(cards, { query: 'COFFEE' }, NOW))).toEqual([
      'latin',
    ])
  })

  it('treats a whitespace-only query as no query', () => {
    expect(cardIds(filterCards(cards, { query: '   ' }, NOW))).toEqual(
      cardIds(cards),
    )
  })

  it('combines query, deck, box, kind, and due status', () => {
    const result = filterCards(
      cards,
      {
        query: 'ANSWER',
        deckId: 'deck-1',
        box: 2,
        kind: 'cloze',
        dueStatus: 'due',
      },
      NOW,
    )

    expect(cardIds(result)).toEqual(['cloze'])
  })

  it('applies deck, box, and kind filters independently', () => {
    expect(cardIds(filterCards(cards, { deckId: 'deck-2' }, NOW))).toEqual([
      'latin',
    ])
    expect(cardIds(filterCards(cards, { box: 3 }, NOW))).toEqual([
      'arabic-answer',
    ])
    expect(cardIds(filterCards(cards, { kind: 'cloze' }, NOW))).toEqual([
      'cloze',
    ])
    expect(cardIds(filterCards(cards, { kind: 'basic' }, NOW))).toEqual([
      'persian-question',
      'arabic-answer',
      'latin',
    ])
  })

  it('filters by due status with an inclusive boundary', () => {
    const boundary = makeCard({ id: 'boundary', nextReviewAt: NOW })

    expect(cardIds(filterCards(cards, { dueStatus: 'due' }, NOW))).toEqual([
      'persian-question',
      'latin',
      'cloze',
    ])
    expect(
      cardIds(filterCards(cards, { dueStatus: 'not-due' }, NOW)),
    ).toEqual(['arabic-answer'])
    expect(cardIds(filterCards(cards, { dueStatus: 'all' }, NOW))).toEqual(
      cardIds(cards),
    )
    expect(
      cardIds(filterCards([boundary], { dueStatus: 'due' }, NOW)),
    ).toEqual(['boundary'])
    expect(
      cardIds(filterCards([boundary], { dueStatus: 'not-due' }, NOW)),
    ).toEqual([])
  })

  it('returns an empty array when nothing matches', () => {
    expect(filterCards(cards, { query: 'zzz' }, NOW)).toEqual([])
    expect(filterCards(cards, { deckId: 'missing' }, NOW)).toEqual([])
  })

  it('does not mutate the input list or card objects', () => {
    const snapshot = cards.map((card) => ({ ...card }))
    const result = filterCards(cards, { query: 'answer' }, NOW)

    expect(result).not.toBe(cards)
    expect(cards).toEqual(snapshot)
    expect(findCard(result, 'cloze')).toBe(findCard(cards, 'cloze'))
  })
})
