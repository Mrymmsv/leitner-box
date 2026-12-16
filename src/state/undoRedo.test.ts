import { describe, expect, it } from 'vitest'
import type {
  ActiveStudySession,
  BasicFlashcard,
  Deck,
  FinishedStudySession,
  Flashcard,
  SessionAnswer,
  StudySession,
} from '../types/leitner'
import {
  HISTORY_LIMIT,
  canRedoHistory,
  canUndoHistory,
  createEmptyHistory,
  createHistorySnapshot,
  getHistoryAfterAction,
  redoHistory,
  selectSessionSummary,
  undoHistory,
} from './leitnerState'
import type { LeitnerAction, LeitnerState } from './leitnerState'

const NOW = 1_700_000_000_000
const DAY_MS = 24 * 60 * 60 * 1000

function makeDeck(): Deck {
  return { id: 'deck-1', name: 'دسته', createdAt: NOW, updatedAt: NOW }
}

function makeCard(id: string, box: 1 | 2 = 1): BasicFlashcard {
  return {
    id,
    deckId: 'deck-1',
    kind: 'basic',
    question: `سؤال ${id}`,
    answer: `پاسخ ${id}`,
    box,
    nextReviewAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
  }
}

function makeAnswer(
  cardId: string,
  answeredAt: number,
  boxAfter: 1 | 2 = 2,
): SessionAnswer {
  return {
    cardId,
    outcome: boxAfter === 2 ? 'correct' : 'incorrect',
    answeredAt,
    boxBefore: 1,
    boxAfter,
    nextReviewAtBefore: NOW,
    nextReviewAtAfter: answeredAt + DAY_MS,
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

function makeTimedSession(): ActiveStudySession {
  return makeActiveSession({ mode: 'timed' })
}

function makeFinishedSession(): FinishedStudySession {
  return {
    ...makeActiveSession({ queueCardIds: ['card-1'] }),
    status: 'finished',
    answers: [makeAnswer('card-1', NOW + 1_000)],
    endedAt: NOW + 1_000,
    finishedReason: 'completed',
  }
}

function makeState(session: StudySession | null = null): LeitnerState {
  return {
    decks: [makeDeck()],
    cards: [makeCard('card-1'), makeCard('card-2')],
    session,
    settings: { intervalUnit: 'day' },
    storageIssues: [],
    writeError: null,
  }
}

function makeAnsweredState(
  session: ActiveStudySession,
  answer: SessionAnswer,
  cards: readonly Flashcard[] = makeState().cards,
): LeitnerState {
  const nextSession: ActiveStudySession = {
    ...session,
    answers: [...session.answers, answer],
  }
  return { ...makeState(nextSession), cards: [...cards] }
}

const ANSWER_ACTION: LeitnerAction = {
  type: 'session/answer',
  cardId: 'card-1',
  outcome: 'correct',
}

describe('getHistoryAfterAction', () => {
  it('pushes the previous snapshot and clears redo only for active normal answers', () => {
    const active = makeActiveSession()
    const prev = makeState(active)
    const next = makeAnsweredState(active, makeAnswer('card-1', NOW + 1_000))
    const history = {
      past: [createHistorySnapshot(prev)],
      future: [createHistorySnapshot(next)],
    }

    const updated = getHistoryAfterAction(history, ANSWER_ACTION, prev, next)

    expect(updated.past).toHaveLength(2)
    expect(updated.future).toEqual([])
    expect(updated.past[1]?.session?.answers).toHaveLength(0)
  })

  it('treats ui dismissals as history-neutral even when state changes', () => {
    const prev = makeState(makeActiveSession())
    const next = { ...prev, storageIssues: [] }
    const history = { past: [createHistorySnapshot(prev)], future: [] }

    const updated = getHistoryAfterAction(
      history,
      { type: 'ui/dismiss-storage-issues' },
      prev,
      next,
    )

    expect(updated).toEqual(history)
  })

  it('treats unchanged state as history-neutral', () => {
    const prev = makeState(makeActiveSession())
    const history = { past: [createHistorySnapshot(prev)], future: [] }

    expect(getHistoryAfterAction(history, ANSWER_ACTION, prev, prev)).toEqual(
      history,
    )
  })

  it('clears history when any other state-changing data action occurs', () => {
    const prev = makeState(null)
    const next = makeState(makeActiveSession())
    const history = { past: [createHistorySnapshot(prev)], future: [] }

    const afterStart = getHistoryAfterAction(
      history,
      { type: 'session/start', deckId: 'deck-1', mode: 'normal' },
      prev,
      next,
    )
    expect(afterStart).toEqual(createEmptyHistory())

    const afterEdit = getHistoryAfterAction(
      history,
      { type: 'decks/create', name: 'دستهٔ نو' },
      prev,
      next,
    )
    expect(afterEdit).toEqual(createEmptyHistory())
  })

  it('clears history when the answer finishes the session', () => {
    const prev = makeState(makeActiveSession({ queueCardIds: ['card-1'] }))
    const finished = makeFinishedSession()
    const next = makeState(finished)
    const history = { past: [createHistorySnapshot(prev)], future: [] }

    expect(
      getHistoryAfterAction(history, ANSWER_ACTION, prev, next),
    ).toEqual(createEmptyHistory())
  })

  it('clears history when a timed session becomes active', () => {
    const prev = makeState(makeActiveSession())
    const next = makeState(makeTimedSession())
    const history = { past: [createHistorySnapshot(prev)], future: [] }

    expect(
      getHistoryAfterAction(
        history,
        { type: 'session/start', deckId: 'deck-1', mode: 'timed' },
        prev,
        next,
      ),
    ).toEqual(createEmptyHistory())
  })

  it('caps the past stack at HISTORY_LIMIT', () => {
    let history = createEmptyHistory()
    for (let index = 0; index < HISTORY_LIMIT + 5; index += 1) {
      const active = makeActiveSession()
      const prev = makeState(active)
      const next = makeAnsweredState(
        active,
        makeAnswer('card-1', NOW + index),
      )
      history = getHistoryAfterAction(history, ANSWER_ACTION, prev, next)
    }

    expect(history.past).toHaveLength(HISTORY_LIMIT)
  })
})

describe('undoHistory / redoHistory', () => {
  it('restores cards and session stats, then redoes them', () => {
    const beforeSession = makeActiveSession()
    const before = makeState(beforeSession)
    const after = makeAnsweredState(
      beforeSession,
      makeAnswer('card-1', NOW + 1_000),
    )
    const history = {
      past: [createHistorySnapshot(before)],
      future: [],
    }

    expect(canUndoHistory(history, after)).toBe(true)
    const undone = undoHistory(history, after)
    if (undone === null) {
      throw new Error('undo should be available')
    }

    expect(undone.present.cards[0]?.box).toBe(1)
    expect(undone.present.session?.answers).toHaveLength(0)
    expect(selectSessionSummary(undone.present)?.answeredCount).toBe(0)
    expect(canRedoHistory(undone.history, undone.present)).toBe(true)

    const redone = redoHistory(undone.history, undone.present)
    if (redone === null) {
      throw new Error('redo should be available')
    }

    expect(redone.present.session?.answers).toHaveLength(1)
    expect(selectSessionSummary(redone.present)?.answeredCount).toBe(1)
  })

  it('does nothing when focus is not an active normal session', () => {
    const timed = makeState(makeTimedSession())
    const finished = makeState(makeFinishedSession())
    const history = {
      past: [createHistorySnapshot(makeState(makeActiveSession()))],
      future: [],
    }

    expect(undoHistory(history, timed)).toBeNull()
    expect(undoHistory(history, finished)).toBeNull()
    expect(redoHistory(history, timed)).toBeNull()
    expect(canUndoHistory(history, timed)).toBe(false)
  })
})
