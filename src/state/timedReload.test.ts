import { describe, expect, it } from 'vitest'
import type {
  ActiveStudySession,
  FinishedStudySession,
  SessionAnswer,
} from '../types/leitner'
import {
  getTimedDeadlineMs,
  resetTimedCardOnReload,
} from './leitnerState'
import type { LeitnerState } from './leitnerState'

const START = 1_700_000_000_000
const RELOAD = START + 40_000

function makeAnswer(answeredAt: number): SessionAnswer {
  return {
    cardId: 'card-1',
    outcome: 'correct',
    answeredAt,
    boxBefore: 1,
    boxAfter: 2,
    nextReviewAtBefore: START,
    nextReviewAtAfter: START + 86_400_000,
  }
}

function makeTimedSession(
  overrides: Partial<ActiveStudySession> = {},
): ActiveStudySession {
  return {
    id: 'session-1',
    deckId: 'deck-1',
    mode: 'timed',
    queueCardIds: ['card-1', 'card-2'],
    answers: [],
    startedAt: START,
    status: 'active',
    ...overrides,
  }
}

function makeState(session: LeitnerState['session']): LeitnerState {
  return {
    decks: [],
    cards: [],
    session,
    settings: { intervalUnit: 'day' },
    storageIssues: [],
    writeError: null,
  }
}

describe('resetTimedCardOnReload', () => {
  it('starts a fresh 15-second window for the first timed card', () => {
    const state = makeState(makeTimedSession())
    const next = resetTimedCardOnReload(state, RELOAD)

    expect(next.session).toMatchObject({
      status: 'active',
      mode: 'timed',
      startedAt: RELOAD,
      queueCardIds: ['card-1', 'card-2'],
      answers: [],
    })
    expect(getTimedDeadlineMs(next.session)).toBe(RELOAD + 15_000)
    expect(next.decks).toBe(state.decks)
    expect(next.cards).toBe(state.cards)
  })

  it('refreshes the anchor after answers without changing the queue', () => {
    const state = makeState(
      makeTimedSession({
        answers: [makeAnswer(START + 3_000)],
        queueCardIds: ['card-1', 'card-2', 'card-3'],
      }),
    )
    const next = resetTimedCardOnReload(state, RELOAD)

    expect(next.session?.answers).toHaveLength(1)
    expect(next.session?.answers[0]?.outcome).toBe('correct')
    expect(next.session?.answers[0]?.boxBefore).toBe(1)
    expect(next.session?.answers[0]?.boxAfter).toBe(2)
    expect(next.session?.queueCardIds).toEqual(['card-1', 'card-2', 'card-3'])
    expect(getTimedDeadlineMs(next.session)).toBe(RELOAD + 15_000)
  })

  it('leaves normal, finished, and exhausted sessions untouched', () => {
    const normal = makeState(makeTimedSession({ mode: 'normal' }))
    const finished: FinishedStudySession = {
      ...makeTimedSession(),
      status: 'finished',
      endedAt: START + 5_000,
      finishedReason: 'ended-early',
    }
    const finishedState = makeState(finished)
    const exhausted = makeState(
      makeTimedSession({ answers: [makeAnswer(START)], queueCardIds: ['card-1'] }),
    )

    expect(resetTimedCardOnReload(normal, RELOAD)).toBe(normal)
    expect(resetTimedCardOnReload(finishedState, RELOAD)).toBe(finishedState)
    expect(resetTimedCardOnReload(exhausted, RELOAD)).toBe(exhausted)
  })
})
