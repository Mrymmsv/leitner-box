import { beforeEach, describe, expect, it } from 'vitest'
import { createClozeCards } from '../domain/cloze'
import { serializeLeitnerExport } from '../domain/importExport'
import type { StorageLike } from '../storage/storage'
import { loadAppStorage } from '../storage/storage'
import type {
  ActiveStudySession,
  BasicFlashcard,
  ClozeFlashcard,
  Deck,
  FinishedStudySession,
  SessionAnswer,
} from '../types/leitner'
import {
  applyAction,
  createInitialState,
  getRemainingMs,
  getTimedDeadlineMs,
  reconcileSessionWithCards,
  selectCardStats,
  selectCurrentCard,
  selectCurrentCardId,
  selectDeckSummary,
  selectDueCount,
  selectSessionSummary,
} from './leitnerState'
import type {
  AppliedAction,
  LeitnerAction,
  LeitnerState,
} from './leitnerState'
import { persistChanges, persistFullState } from './persistence'

const NOW = 1_700_000_000_000
const DAY_MS = 24 * 60 * 60 * 1000

let idSequence = 0

beforeEach(() => {
  idSequence = 0
})

function run(
  state: LeitnerState,
  action: LeitnerAction,
  now: number = NOW,
): AppliedAction {
  return applyAction(state, action, {
    now,
    createId: () => {
      idSequence += 1
      return `id-${idSequence}`
    },
  })
}

function makeDeck(id: string, name: string): Deck {
  return { id, name, createdAt: NOW, updatedAt: NOW }
}

function makeBasicCard(overrides: Partial<BasicFlashcard> = {}): BasicFlashcard {
  return {
    id: 'card-1',
    deckId: 'deck-1',
    kind: 'basic',
    question: 'Q?',
    answer: 'A',
    box: 1,
    nextReviewAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

function makeClozeCards(
  deckId = 'deck-1',
  template = 'The [[capital]] of [[Iran]] is [[Tehran]].',
): ClozeFlashcard[] {
  let counter = 0
  const result = createClozeCards(deckId, 'group-1', template, NOW, () => {
    counter += 1
    return `cloze-${counter}`
  })
  if (!result.ok) {
    throw new Error(`cloze fixture failed: ${result.error}`)
  }
  return result.cards
}

function makeAnswer(
  cardId: string,
  answeredAt: number,
  outcome: 'correct' | 'incorrect' = 'correct',
): SessionAnswer {
  return {
    cardId,
    outcome,
    answeredAt,
    boxBefore: 1,
    boxAfter: outcome === 'correct' ? 2 : 1,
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
    queueCardIds: ['card-1'],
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
    id: 'session-finished',
    deckId: 'deck-1',
    mode: 'normal',
    queueCardIds: ['card-1'],
    answers: [makeAnswer('card-1', NOW)],
    startedAt: NOW,
    status: 'finished',
    endedAt: NOW + 1_000,
    finishedReason: 'completed',
    ...overrides,
  }
}

function makeState(overrides: Partial<LeitnerState> = {}): LeitnerState {
  return {
    decks: [],
    cards: [],
    session: null,
    settings: { intervalUnit: 'day' },
    storageIssues: [],
    writeError: null,
    ...overrides,
  }
}

interface MemoryStorage extends StorageLike {
  writes: string[]
  removes: string[]
  failKey: string | null
}

function makeMemoryStorage(
  initial: Record<string, string> = {},
): MemoryStorage {
  const store = new Map<string, string>(Object.entries(initial))
  const storage: MemoryStorage = {
    writes: [],
    removes: [],
    failKey: null,
    getItem(key: string): string | null {
      return store.get(key) ?? null
    },
    setItem(key: string, value: string): void {
      if (storage.failKey === key) {
        throw Object.assign(new Error('quota exceeded'), {
          name: 'QuotaExceededError',
          code: 22,
        })
      }
      storage.writes.push(key)
      store.set(key, value)
    },
    removeItem(key: string): void {
      storage.removes.push(key)
      store.delete(key)
    },
  }
  return storage
}

function requireSession(
  session: LeitnerState['session'],
): ActiveStudySession | FinishedStudySession {
  if (!session) {
    throw new Error('expected a session in state')
  }
  return session
}

function requireValue<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('expected a defined value')
  }
  return value
}

function first<T>(items: readonly T[]): T {
  const value = items[0]
  if (value === undefined) {
    throw new Error('expected a non-empty array')
  }
  return value
}

describe('deck actions', () => {
  it('creates a deck with a trimmed name and timestamps', () => {
    const state = makeState()
    const result = run(state, { type: 'decks/create', name: '  Biology  ' })

    expect(result.result).toEqual({ ok: true })
    expect(result.state.decks).toHaveLength(1)
    expect(first(result.state.decks)).toMatchObject({
      id: 'id-1',
      name: 'Biology',
      createdAt: NOW,
      updatedAt: NOW,
    })
  })

  it('rejects empty or whitespace-only names without touching state', () => {
    const state = makeState()

    const empty = run(state, { type: 'decks/create', name: '' })
    const blank = run(state, { type: 'decks/create', name: '   ' })

    expect(empty.result).toEqual({ ok: false, error: 'deck-name-empty' })
    expect(blank.result).toEqual({ ok: false, error: 'deck-name-empty' })
    expect(empty.state).toBe(state)
    expect(blank.state).toBe(state)
  })

  it('rejects duplicate names after normalization', () => {
    const state = makeState({ decks: [makeDeck('deck-1', 'Biology')] })
    const result = run(state, { type: 'decks/create', name: '  BIOLOGY ' })

    expect(result.result).toEqual({
      ok: false,
      error: 'deck-name-duplicate',
    })
    expect(result.state).toBe(state)
  })

  it('rejects duplicates that only differ by Arabic letter variants', () => {
    const state = makeState({ decks: [makeDeck('deck-1', '\u0643\u062A\u0627\u0628')] })
    const result = run(state, {
      type: 'decks/create',
      name: '\u06A9\u062A\u0627\u0628',
    })

    expect(result.result).toEqual({
      ok: false,
      error: 'deck-name-duplicate',
    })
    expect(result.state).toBe(state)
  })

  it('renames a deck and bumps updatedAt', () => {
    const state = makeState({ decks: [makeDeck('deck-1', 'Old')] })
    const later = NOW + 5_000
    const result = run(
      state,
      { type: 'decks/rename', deckId: 'deck-1', name: ' New ' },
      later,
    )

    expect(result.result).toEqual({ ok: true })
    expect(first(result.state.decks)).toMatchObject({
      id: 'deck-1',
      name: 'New',
      updatedAt: later,
    })
  })

  it('treats renaming a deck to its current name as a no-op', () => {
    const state = makeState({ decks: [makeDeck('deck-1', 'Same')] })
    const result = run(state, {
      type: 'decks/rename',
      deckId: 'deck-1',
      name: 'Same',
    })

    expect(result.result).toEqual({ ok: true })
    expect(result.state).toBe(state)
  })

  it('rejects invalid renames', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First'), makeDeck('deck-2', 'Second')],
    })

    const duplicate = run(state, {
      type: 'decks/rename',
      deckId: 'deck-2',
      name: ' first ',
    })
    const empty = run(state, {
      type: 'decks/rename',
      deckId: 'deck-1',
      name: '  ',
    })
    const missing = run(state, {
      type: 'decks/rename',
      deckId: 'missing',
      name: 'Third',
    })

    expect(duplicate.result).toEqual({
      ok: false,
      error: 'deck-name-duplicate',
    })
    expect(empty.result).toEqual({ ok: false, error: 'deck-name-empty' })
    expect(missing.result).toEqual({ ok: false, error: 'deck-not-found' })
    expect(duplicate.state).toBe(state)
    expect(empty.state).toBe(state)
    expect(missing.state).toBe(state)
  })

  it('cascades deck deletion to its own cards only', () => {
    const cloze = makeClozeCards('deck-1')[0]
    if (!cloze) {
      throw new Error('missing cloze fixture')
    }
    const state = makeState({
      decks: [makeDeck('deck-1', 'First'), makeDeck('deck-2', 'Second')],
      cards: [
        makeBasicCard({ id: 'card-1', deckId: 'deck-1' }),
        makeBasicCard({ id: 'card-2', deckId: 'deck-2' }),
        cloze,
      ],
    })
    const result = run(state, { type: 'decks/delete', deckId: 'deck-1' })

    expect(result.result).toEqual({ ok: true })
    expect(result.state.decks.map((deck) => deck.id)).toEqual(['deck-2'])
    expect(result.state.cards.map((card) => card.id)).toEqual(['card-2'])
  })

  it('clears an active session that belongs to the deleted deck', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard()],
      session: makeActiveSession(),
    })
    const result = run(state, { type: 'decks/delete', deckId: 'deck-1' })

    expect(result.state.session).toBeNull()
  })

  it('clears a finished session that belongs to the deleted deck', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard()],
      session: makeFinishedSession(),
    })
    const result = run(state, { type: 'decks/delete', deckId: 'deck-1' })

    expect(result.state.session).toBeNull()
  })

  it('keeps a session that belongs to another deck', () => {
    const session = makeActiveSession({
      deckId: 'deck-2',
      queueCardIds: ['card-2'],
    })
    const state = makeState({
      decks: [makeDeck('deck-1', 'First'), makeDeck('deck-2', 'Second')],
      cards: [
        makeBasicCard({ id: 'card-1', deckId: 'deck-1' }),
        makeBasicCard({ id: 'card-2', deckId: 'deck-2' }),
      ],
      session,
    })
    const result = run(state, { type: 'decks/delete', deckId: 'deck-1' })

    expect(result.state.session).toBe(session)
  })

  it('rejects deleting an unknown deck', () => {
    const state = makeState({ decks: [makeDeck('deck-1', 'First')] })
    const result = run(state, { type: 'decks/delete', deckId: 'missing' })

    expect(result.result).toEqual({ ok: false, error: 'deck-not-found' })
    expect(result.state).toBe(state)
  })
})

describe('basic card actions', () => {
  it('creates a basic card in box 1 that is due immediately', () => {
    const state = makeState({ decks: [makeDeck('deck-1', 'First')] })
    const result = run(state, {
      type: 'cards/create-basic',
      deckId: 'deck-1',
      question: '  What is 2 + 2?  ',
      answer: ' 4 ',
    })

    expect(result.result).toEqual({ ok: true })
    expect(first(result.state.cards)).toMatchObject({
      id: 'id-1',
      deckId: 'deck-1',
      kind: 'basic',
      question: 'What is 2 + 2?',
      answer: '4',
      box: 1,
      nextReviewAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    })
  })

  it('rejects empty question or answer', () => {
    const state = makeState({ decks: [makeDeck('deck-1', 'First')] })

    const emptyQuestion = run(state, {
      type: 'cards/create-basic',
      deckId: 'deck-1',
      question: '   ',
      answer: '4',
    })
    const emptyAnswer = run(state, {
      type: 'cards/create-basic',
      deckId: 'deck-1',
      question: 'Q?',
      answer: '  ',
    })

    expect(emptyQuestion.result).toEqual({
      ok: false,
      error: 'card-fields-empty',
    })
    expect(emptyAnswer.result).toEqual({
      ok: false,
      error: 'card-fields-empty',
    })
    expect(emptyQuestion.state).toBe(state)
    expect(emptyAnswer.state).toBe(state)
  })

  it('rejects an unknown deck', () => {
    const state = makeState()
    const result = run(state, {
      type: 'cards/create-basic',
      deckId: 'missing',
      question: 'Q?',
      answer: 'A',
    })

    expect(result.result).toEqual({ ok: false, error: 'deck-not-found' })
    expect(result.state).toBe(state)
  })

  it('updates content while preserving scheduling fields', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [
        makeBasicCard({ id: 'card-1', box: 3, nextReviewAt: NOW + 5_000 }),
      ],
    })
    const later = NOW + 1_000
    const result = run(
      state,
      {
        type: 'cards/update-basic',
        cardId: 'card-1',
        question: 'New question',
        answer: 'New answer',
      },
      later,
    )

    expect(result.result).toEqual({ ok: true })
    expect(first(result.state.cards)).toMatchObject({
      question: 'New question',
      answer: 'New answer',
      box: 3,
      nextReviewAt: NOW + 5_000,
      createdAt: NOW,
      updatedAt: later,
    })
  })

  it('rejects updating with empty fields or a mismatched card kind', () => {
    const cloze = makeClozeCards()[0]
    if (!cloze) {
      throw new Error('missing cloze fixture')
    }
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard({ id: 'card-1' }), cloze],
    })

    const empty = run(state, {
      type: 'cards/update-basic',
      cardId: 'card-1',
      question: '',
      answer: 'A',
    })
    const mismatch = run(state, {
      type: 'cards/update-basic',
      cardId: cloze.id,
      question: 'Q?',
      answer: 'A',
    })

    expect(empty.result).toEqual({ ok: false, error: 'card-fields-empty' })
    expect(mismatch.result).toEqual({
      ok: false,
      error: 'card-kind-mismatch',
    })
    expect(empty.state).toBe(state)
    expect(mismatch.state).toBe(state)
  })

  it('deletes a basic card', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [
        makeBasicCard({ id: 'card-1' }),
        makeBasicCard({ id: 'card-2' }),
      ],
    })
    const result = run(state, { type: 'cards/delete', cardId: 'card-1' })

    expect(result.result).toEqual({ ok: true })
    expect(result.state.cards.map((card) => card.id)).toEqual(['card-2'])
  })

  it('rejects deleting an unknown card', () => {
    const state = makeState({ cards: [makeBasicCard()] })
    const result = run(state, { type: 'cards/delete', cardId: 'missing' })

    expect(result.result).toEqual({ ok: false, error: 'card-not-found' })
    expect(result.state).toBe(state)
  })
})

describe('cloze actions', () => {
  it('creates one card per blank sharing a group and deck', () => {
    const state = makeState({ decks: [makeDeck('deck-1', 'First')] })
    const result = run(state, {
      type: 'cloze/create',
      deckId: 'deck-1',
      template: '[[A]] and [[B]]',
    })

    expect(result.result).toEqual({ ok: true })
    expect(result.state.cards).toHaveLength(2)
    expect(result.state.cards.map((card) => card.kind)).toEqual([
      'cloze',
      'cloze',
    ])
    expect(result.state.cards.map((card) => card.id)).toEqual([
      'id-2',
      'id-3',
    ])

    const groupIds = new Set<string>()
    const answers = new Set<string>()
    for (const card of result.state.cards) {
      if (card.kind === 'cloze') {
        groupIds.add(card.clozeGroupId)
        answers.add(card.clozeAnswer)
      }
    }
    expect(groupIds).toEqual(new Set(['id-1']))
    expect(answers).toEqual(new Set(['A', 'B']))
  })

  it('reports the parse error and keeps state when the template is invalid', () => {
    const state = makeState({ decks: [makeDeck('deck-1', 'First')] })

    const noBlank = run(state, {
      type: 'cloze/create',
      deckId: 'deck-1',
      template: 'no blanks here',
    })
    const unclosed = run(state, {
      type: 'cloze/create',
      deckId: 'deck-1',
      template: '[[A',
    })

    expect(noBlank.result).toEqual({
      ok: false,
      error: 'cloze-parse-failed',
      clozeError: 'no-blanks',
    })
    expect(unclosed.result).toEqual({
      ok: false,
      error: 'cloze-parse-failed',
      clozeError: 'unclosed-bracket',
    })
    expect(noBlank.state).toBe(state)
    expect(unclosed.state).toBe(state)
  })

  it('rejects creating cloze cards in an unknown deck', () => {
    const state = makeState()
    const result = run(state, {
      type: 'cloze/create',
      deckId: 'missing',
      template: '[[A]]',
    })

    expect(result.result).toEqual({ ok: false, error: 'deck-not-found' })
    expect(result.state).toBe(state)
  })

  it('adds a card when a blank is added on edit', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: makeClozeCards(),
    })
    const result = run(state, {
      type: 'cloze/edit',
      groupId: 'group-1',
      template: 'The [[capital]] of [[Iran]] is [[Tehran]] ([[city]]).',
    })

    expect(result.result).toEqual({ ok: true })
    expect(result.state.cards).toHaveLength(4)
    expect(result.state.cards.map((card) => card.box)).toEqual([1, 1, 1, 1])
  })

  it('removes the orphan card when a blank is removed on edit', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: makeClozeCards(),
    })
    const result = run(state, {
      type: 'cloze/edit',
      groupId: 'group-1',
      template: 'The [[capital]] of [[Iran]] is Tehran.',
    })

    expect(result.result).toEqual({ ok: true })
    expect(result.state.cards).toHaveLength(2)

    const answers: string[] = []
    for (const card of result.state.cards) {
      if (card.kind === 'cloze') {
        answers.push(card.clozeAnswer)
      }
    }
    expect(answers).toEqual(['capital', 'Iran'])
  })

  it('updates stems on every card and preserves boxes on edit', () => {
    const cards = makeClozeCards()
    const capital = cards[0]
    if (!capital) {
      throw new Error('missing cloze fixture')
    }
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [
        { ...capital, box: 3, nextReviewAt: NOW + DAY_MS },
        ...cards.slice(1),
      ],
    })
    const result = run(state, {
      type: 'cloze/edit',
      groupId: 'group-1',
      template: 'The [[capital]] of [[Iran]] is [[Paris]].',
    })

    expect(result.result).toEqual({ ok: true })
    const edited = first(result.state.cards)
    expect(edited).toMatchObject({
      box: 3,
      nextReviewAt: NOW + DAY_MS,
      clozeAnswer: 'capital',
    })
    expect(edited.question).toContain('Paris')
    for (const card of result.state.cards) {
      if (card.kind === 'cloze') {
        expect(card.clozeTemplate).toBe(
          'The [[capital]] of [[Iran]] is [[Paris]].',
        )
      }
    }
  })

  it('rejects editing an unknown group or an invalid template', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: makeClozeCards(),
    })

    const missing = run(state, {
      type: 'cloze/edit',
      groupId: 'missing-group',
      template: '[[A]]',
    })
    const invalid = run(state, {
      type: 'cloze/edit',
      groupId: 'group-1',
      template: '[[A',
    })

    expect(missing.result).toEqual({
      ok: false,
      error: 'cloze-group-not-found',
    })
    expect(invalid.result).toEqual({
      ok: false,
      error: 'cloze-parse-failed',
      clozeError: 'unclosed-bracket',
    })
    expect(missing.state).toBe(state)
    expect(invalid.state).toBe(state)
  })

  it('deletes a single cloze card and rewrites the remaining template', () => {
    const cards = makeClozeCards()
    const target = cards[0]
    if (!target) {
      throw new Error('missing cloze fixture')
    }
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards,
    })
    const result = run(state, { type: 'cards/delete', cardId: target.id })

    expect(result.result).toEqual({ ok: true })
    expect(result.state.cards).toHaveLength(2)
    for (const card of result.state.cards) {
      expect(card.id).not.toBe(target.id)
      if (card.kind === 'cloze') {
        expect(card.clozeTemplate).toBe(
          'The capital of [[Iran]] is [[Tehran]].',
        )
      }
    }
  })

  it('deletes the last cloze card of a group', () => {
    const cards = makeClozeCards('deck-1', 'Only [[one]].')
    const target = cards[0]
    if (!target) {
      throw new Error('missing cloze fixture')
    }
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards,
    })
    const result = run(state, { type: 'cards/delete', cardId: target.id })

    expect(result.result).toEqual({ ok: true })
    expect(result.state.cards).toEqual([])
  })
})

describe('session actions', () => {
  it('starts a session with only the due cards', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [
        makeBasicCard({ id: 'card-1', nextReviewAt: NOW - 1 }),
        makeBasicCard({ id: 'card-2', nextReviewAt: NOW + DAY_MS }),
        makeBasicCard({ id: 'card-3', deckId: 'deck-2' }),
      ],
    })
    const result = run(state, {
      type: 'session/start',
      deckId: 'deck-1',
      mode: 'timed',
    })

    expect(result.result).toEqual({ ok: true })
    const session = requireSession(result.state.session)
    expect(session).toMatchObject({
      id: 'id-1',
      deckId: 'deck-1',
      mode: 'timed',
      status: 'active',
      queueCardIds: ['card-1'],
      startedAt: NOW,
    })
    expect(session.answers).toEqual([])
  })

  it('rejects starting without due cards', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard({ nextReviewAt: NOW + DAY_MS })],
    })
    const result = run(state, {
      type: 'session/start',
      deckId: 'deck-1',
      mode: 'normal',
    })

    expect(result.result).toEqual({ ok: false, error: 'no-due-cards' })
    expect(result.state).toBe(state)
  })

  it('rejects starting while a session is active', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard()],
      session: makeActiveSession(),
    })
    const result = run(state, {
      type: 'session/start',
      deckId: 'deck-1',
      mode: 'normal',
    })

    expect(result.result).toEqual({
      ok: false,
      error: 'session-already-active',
    })
    expect(result.state).toBe(state)
  })

  it('allows starting again after a finished session', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard()],
      session: makeFinishedSession(),
    })
    const result = run(state, {
      type: 'session/start',
      deckId: 'deck-1',
      mode: 'normal',
    })

    expect(result.result).toEqual({ ok: true })
    expect(requireSession(result.state.session)).toMatchObject({
      id: 'id-1',
      status: 'active',
      queueCardIds: ['card-1'],
    })
  })

  it('answers the current card and schedules the next box', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [
        makeBasicCard({ id: 'card-1' }),
        makeBasicCard({ id: 'card-2' }),
      ],
      session: makeActiveSession({ queueCardIds: ['card-1', 'card-2'] }),
    })
    const answeredAt = NOW + 100
    const result = run(
      state,
      { type: 'session/answer', cardId: 'card-1', outcome: 'correct' },
      answeredAt,
    )

    expect(result.result).toEqual({ ok: true })
    expect(first(result.state.cards)).toMatchObject({
      box: 2,
      nextReviewAt: answeredAt + 2 * DAY_MS,
    })

    const session = requireSession(result.state.session)
    expect(session.status).toBe('active')
    expect(session.answers).toHaveLength(1)
    expect(first(session.answers)).toMatchObject({
      cardId: 'card-1',
      outcome: 'correct',
      boxBefore: 1,
      boxAfter: 2,
      answeredAt,
    })
  })

  it('resets the box on an incorrect answer', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard({ id: 'card-1', box: 4 })],
      session: makeActiveSession(),
    })
    const result = run(
      state,
      { type: 'session/answer', cardId: 'card-1', outcome: 'incorrect' },
      NOW + 100,
    )

    expect(result.result).toEqual({ ok: true })
    expect(first(result.state.cards)).toMatchObject({
      box: 1,
      nextReviewAt: NOW + 100 + DAY_MS,
    })
  })

  it('rejects stale cards and timeouts in normal mode', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [
        makeBasicCard({ id: 'card-1' }),
        makeBasicCard({ id: 'card-2' }),
      ],
      session: makeActiveSession({ queueCardIds: ['card-1', 'card-2'] }),
    })

    const stale = run(state, {
      type: 'session/answer',
      cardId: 'card-2',
      outcome: 'correct',
    })
    const unknown = run(state, {
      type: 'session/answer',
      cardId: 'card-9',
      outcome: 'correct',
    })
    const timeout = run(state, {
      type: 'session/answer',
      cardId: 'card-1',
      outcome: 'timeout',
    })

    expect(stale.result).toEqual({ ok: false, error: 'stale-card' })
    expect(unknown.result).toEqual({ ok: false, error: 'stale-card' })
    expect(timeout.result).toEqual({
      ok: false,
      error: 'timeout-not-allowed',
    })
    expect(stale.state).toBe(state)
    expect(unknown.state).toBe(state)
    expect(timeout.state).toBe(state)
  })

  it('accepts a timeout only in timed mode', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard({ id: 'card-1' })],
      session: makeActiveSession({ mode: 'timed' }),
    })
    const answeredAt = NOW + 100
    const result = run(
      state,
      { type: 'session/answer', cardId: 'card-1', outcome: 'timeout' },
      answeredAt,
    )

    expect(result.result).toEqual({ ok: true })
    expect(first(result.state.cards)).toMatchObject({
      box: 1,
      nextReviewAt: answeredAt + DAY_MS,
    })

    const session = requireSession(result.state.session)
    expect(session.status).toBe('finished')
    expect(session.answers[0]?.outcome).toBe('timeout')
  })

  it('finishes the session when the last card is answered', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard({ id: 'card-1' })],
      session: makeActiveSession(),
    })
    const endedAt = NOW + 1_000
    const result = run(
      state,
      { type: 'session/answer', cardId: 'card-1', outcome: 'correct' },
      endedAt,
    )

    expect(result.result).toEqual({ ok: true })
    expect(requireSession(result.state.session)).toMatchObject({
      status: 'finished',
      finishedReason: 'completed',
      endedAt,
    })
    expect(requireSession(result.state.session).answers).toHaveLength(1)
  })

  it('rejects answers without an active session', () => {
    const idle = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard()],
    })
    const finished = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard()],
      session: makeFinishedSession(),
    })

    const idleResult = run(idle, {
      type: 'session/answer',
      cardId: 'card-1',
      outcome: 'correct',
    })
    const finishedResult = run(finished, {
      type: 'session/answer',
      cardId: 'card-1',
      outcome: 'correct',
    })

    expect(idleResult.result).toEqual({
      ok: false,
      error: 'session-not-active',
    })
    expect(finishedResult.result).toEqual({
      ok: false,
      error: 'session-not-active',
    })
    expect(idleResult.state).toBe(idle)
    expect(finishedResult.state).toBe(finished)
  })

  it('ends the session early and keeps recorded answers', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [
        makeBasicCard({ id: 'card-1' }),
        makeBasicCard({ id: 'card-2' }),
      ],
      session: makeActiveSession({
        queueCardIds: ['card-1', 'card-2'],
        answers: [makeAnswer('card-1', NOW + 10)],
      }),
    })
    const result = run(state, { type: 'session/end-early' }, NOW + 5_000)

    expect(result.result).toEqual({ ok: true })
    const session = requireSession(result.state.session)
    expect(session).toMatchObject({
      status: 'finished',
      finishedReason: 'ended-early',
      endedAt: NOW + 5_000,
    })
    expect(session.answers).toHaveLength(1)
  })

  it('rejects ending a session that is not active', () => {
    const state = makeState()
    const result = run(state, { type: 'session/end-early' })

    expect(result.result).toEqual({
      ok: false,
      error: 'session-not-active',
    })
    expect(result.state).toBe(state)
  })

  it('clears the session idempotently', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard()],
      session: makeActiveSession(),
    })
    const cleared = run(state, { type: 'session/clear' })
    const clearedAgain = run(cleared.state, { type: 'session/clear' })

    expect(cleared.result).toEqual({ ok: true })
    expect(cleared.state.session).toBeNull()
    expect(clearedAgain.result).toEqual({ ok: true })
    expect(clearedAgain.state).toBe(cleared.state)
  })
})

describe('session consistency when cards disappear', () => {
  it('drops a deleted current card and advances to the next one', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [
        makeBasicCard({ id: 'card-1' }),
        makeBasicCard({ id: 'card-2' }),
        makeBasicCard({ id: 'card-3' }),
      ],
      session: makeActiveSession({
        queueCardIds: ['card-1', 'card-2', 'card-3'],
        answers: [makeAnswer('card-1', NOW + 1)],
      }),
    })
    const result = run(
      state,
      { type: 'cards/delete', cardId: 'card-2' },
      NOW + 10,
    )

    expect(result.result).toEqual({ ok: true })
    const session = requireSession(result.state.session)
    expect(session.status).toBe('active')
    expect(session.queueCardIds).toEqual(['card-1', 'card-3'])
    expect(session.answers).toHaveLength(1)
    expect(selectCurrentCardId(result.state)).toBe('card-3')
  })

  it('drops a deleted answered card together with its answer', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [
        makeBasicCard({ id: 'card-1' }),
        makeBasicCard({ id: 'card-2' }),
        makeBasicCard({ id: 'card-3' }),
      ],
      session: makeActiveSession({
        queueCardIds: ['card-1', 'card-2', 'card-3'],
        answers: [makeAnswer('card-1', NOW + 1)],
      }),
    })
    const result = run(state, { type: 'cards/delete', cardId: 'card-1' })

    const session = requireSession(result.state.session)
    expect(session.queueCardIds).toEqual(['card-2', 'card-3'])
    expect(session.answers).toEqual([])
    expect(selectCurrentCardId(result.state)).toBe('card-2')
  })

  it('finishes the session when the last unanswered card disappears', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [
        makeBasicCard({ id: 'card-1' }),
        makeBasicCard({ id: 'card-2' }),
      ],
      session: makeActiveSession({
        queueCardIds: ['card-1', 'card-2'],
        answers: [makeAnswer('card-1', NOW + 1)],
      }),
    })
    const result = run(
      state,
      { type: 'cards/delete', cardId: 'card-2' },
      NOW + 10,
    )

    expect(requireSession(result.state.session)).toMatchObject({
      status: 'finished',
      finishedReason: 'completed',
      endedAt: NOW + 10,
    })
    expect(requireSession(result.state.session).queueCardIds).toEqual([
      'card-1',
    ])
  })

  it('clears the session when its last queued card is deleted', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard({ id: 'card-1' })],
      session: makeActiveSession(),
    })
    const result = run(state, { type: 'cards/delete', cardId: 'card-1' })

    expect(result.state.session).toBeNull()
  })

  it('leaves a session for another deck untouched', () => {
    const session = makeActiveSession({
      deckId: 'deck-2',
      queueCardIds: ['card-b'],
    })
    const state = makeState({
      decks: [makeDeck('deck-1', 'First'), makeDeck('deck-2', 'Second')],
      cards: [
        makeBasicCard({ id: 'card-a', deckId: 'deck-1' }),
        makeBasicCard({ id: 'card-b', deckId: 'deck-2' }),
      ],
      session,
    })
    const result = run(state, { type: 'cards/delete', cardId: 'card-a' })

    expect(result.result).toEqual({ ok: true })
    expect(result.state.session).toBe(session)
  })

  it('clears a finished session that references a deleted card', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard({ id: 'card-1' })],
      session: makeFinishedSession(),
    })
    const result = run(state, { type: 'cards/delete', cardId: 'card-1' })

    expect(result.state.session).toBeNull()
  })

  it('reconciles the session when a cloze edit removes a queued blank', () => {
    const cards = makeClozeCards()
    const removed = cards[1]
    if (!removed) {
      throw new Error('missing cloze fixture')
    }
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards,
      session: makeActiveSession({
        queueCardIds: cards.map((card) => card.id),
      }),
    })
    const result = run(state, {
      type: 'cloze/edit',
      groupId: 'group-1',
      template: 'The [[capital]] of Iran is [[Tehran]].',
    })

    expect(result.result).toEqual({ ok: true })
    const session = requireSession(result.state.session)
    expect(session.queueCardIds).not.toContain(removed.id)
    expect(session.queueCardIds).toHaveLength(2)
    expect(selectCurrentCardId(result.state)).toBe('cloze-1')
  })
})

describe('reconcileSessionWithCards', () => {
  it('keeps the same session reference when every queued card exists', () => {
    const session = makeActiveSession()
    const decks = [makeDeck('deck-1', 'First')]
    const cards = [makeBasicCard({ id: 'card-1' })]

    expect(reconcileSessionWithCards(session, decks, cards, NOW)).toBe(session)
    expect(reconcileSessionWithCards(null, decks, cards, NOW)).toBeNull()
  })

  it('returns null when the session deck no longer exists', () => {
    const session = makeActiveSession()
    expect(reconcileSessionWithCards(session, [], [], NOW)).toBeNull()
  })
})

describe('timed helpers', () => {
  it('uses the 15 second per-card budget from the domain constant', () => {
    const session = makeActiveSession({
      mode: 'timed',
      queueCardIds: ['card-1', 'card-2'],
    })

    expect(getTimedDeadlineMs(session)).toBe(NOW + 15_000)
    expect(getRemainingMs(session, NOW)).toBe(15_000)
    expect(getRemainingMs(session, NOW + 4_000)).toBe(11_000)
  })

  it('restarts the deadline after each recorded answer', () => {
    const session = makeActiveSession({
      mode: 'timed',
      queueCardIds: ['card-1', 'card-2'],
      answers: [makeAnswer('card-1', NOW + 4_000)],
    })

    expect(getTimedDeadlineMs(session)).toBe(NOW + 4_000 + 15_000)
    expect(getRemainingMs(session, NOW + 5_000)).toBe(14_000)
  })

  it('clamps the remaining time at zero after the deadline', () => {
    const session = makeActiveSession({
      mode: 'timed',
      queueCardIds: ['card-1', 'card-2'],
    })

    expect(getRemainingMs(session, NOW + 15_001)).toBe(0)
    expect(getRemainingMs(session, NOW + 60_000)).toBe(0)
  })

  it('returns null for normal, finished and missing sessions', () => {
    expect(getTimedDeadlineMs(null)).toBeNull()
    expect(getRemainingMs(null, NOW)).toBeNull()
    expect(getTimedDeadlineMs(makeActiveSession({ mode: 'normal' }))).toBeNull()
    expect(getTimedDeadlineMs(makeFinishedSession())).toBeNull()
    expect(
      getTimedDeadlineMs(makeFinishedSession({ mode: 'timed' })),
    ).toBeNull()
  })
})

describe('selectors', () => {
  it('builds deck summaries and due counts', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [
        makeBasicCard({ id: 'card-1', nextReviewAt: NOW - 1 }),
        makeBasicCard({ id: 'card-2', nextReviewAt: NOW + DAY_MS }),
        makeBasicCard({
          id: 'card-3',
          deckId: 'deck-2',
          nextReviewAt: NOW + 2 * DAY_MS,
        }),
      ],
    })

    expect(requireValue(selectDeckSummary(state, 'deck-1', NOW))).toMatchObject({
      totalCards: 2,
      dueCards: 1,
      nextDueAt: NOW + DAY_MS,
    })
    expect(selectDeckSummary(state, 'missing', NOW)).toBeNull()
    expect(selectDueCount(state, NOW)).toBe(1)
  })

  it('exposes the current card of an active session', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [
        makeBasicCard({ id: 'card-1' }),
        makeBasicCard({ id: 'card-2' }),
      ],
      session: makeActiveSession({
        queueCardIds: ['card-1', 'card-2'],
        answers: [makeAnswer('card-1', NOW + 1)],
      }),
    })

    expect(selectCurrentCardId(state)).toBe('card-2')
    expect(selectCurrentCard(state)?.id).toBe('card-2')
    expect(selectCurrentCardId(makeState())).toBeNull()
    expect(selectCurrentCard(makeState())).toBeNull()
  })

  it('summarizes the finished session', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [
        makeBasicCard({ id: 'card-1' }),
        makeBasicCard({ id: 'card-2' }),
      ],
      session: makeFinishedSession({
        queueCardIds: ['card-1', 'card-2'],
        answers: [
          makeAnswer('card-1', NOW + 10),
          makeAnswer('card-2', NOW + 20, 'incorrect'),
        ],
        endedAt: NOW + 30,
      }),
    })

    expect(requireValue(selectSessionSummary(state))).toMatchObject({
      totalQueued: 2,
      answeredCount: 2,
      remainingCount: 0,
      correctCount: 1,
      incorrectCount: 1,
      accuracyPercent: 50,
      durationMs: 30,
    })
    expect(selectSessionSummary(makeState())).toBeNull()
  })

  it('summarizes card stats by kind and box', () => {
    const cloze = makeClozeCards()[0]
    if (!cloze) {
      throw new Error('missing cloze fixture')
    }
    const state = makeState({
      cards: [
        makeBasicCard({ id: 'card-1', box: 2, nextReviewAt: NOW + 1 }),
        cloze,
      ],
    })
    const stats = selectCardStats(state, NOW)

    expect(stats).toMatchObject({ total: 2, due: 1, basic: 1, cloze: 1 })
    expect(stats.byBox[1]).toBe(1)
    expect(stats.byBox[2]).toBe(1)
    expect(stats.byBox[3]).toBe(0)
  })
})

describe('settings and backup', () => {
  it('changes only the interval unit', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard()],
      session: makeActiveSession(),
      settings: { intervalUnit: 'day' },
    })
    const result = run(state, {
      type: 'settings/set-interval-unit',
      unit: 'minute',
    })

    expect(result.result).toEqual({ ok: true })
    expect(result.state.settings).toEqual({ intervalUnit: 'minute' })
    expect(result.state.decks).toBe(state.decks)
    expect(result.state.cards).toBe(state.cards)
    expect(result.state.session).toBe(state.session)

    const same = run(result.state, {
      type: 'settings/set-interval-unit',
      unit: 'minute',
    })
    expect(same.state).toBe(result.state)
  })

  it('imports a backup atomically and clears the session', () => {
    const importedDeck = makeDeck('deck-x', 'Imported')
    const importedCard = makeBasicCard({ id: 'card-x', deckId: 'deck-x' })
    const raw = serializeLeitnerExport([importedDeck], [importedCard], NOW)
    const state = makeState({
      decks: [makeDeck('deck-1', 'Old')],
      cards: [makeBasicCard()],
      session: makeActiveSession(),
      settings: { intervalUnit: 'minute' },
    })
    const result = run(state, { type: 'backup/import', rawText: raw })

    expect(result.result).toEqual({ ok: true })
    expect(result.state.decks.map((deck) => deck.id)).toEqual(['deck-x'])
    expect(result.state.cards.map((card) => card.id)).toEqual(['card-x'])
    expect(result.state.session).toBeNull()
    expect(result.state.settings).toEqual({ intervalUnit: 'minute' })
  })

  it('rejects invalid JSON without touching state', () => {
    const state = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard()],
    })
    const result = run(state, { type: 'backup/import', rawText: '{oops' })

    expect(result.state).toBe(state)
    expect(result.result.ok).toBe(false)
    if (result.result.ok) {
      throw new Error('expected the import to fail')
    }
    expect(result.result.error).toBe('import-invalid')
    expect(result.result.issues?.[0]?.code).toBe('invalid-json')
  })

  it('rejects duplicate deck names inside a backup', () => {
    const raw = JSON.stringify({
      format: 'leitner-box',
      version: 1,
      exportedAt: NOW,
      decks: [
        { id: 'deck-a', name: 'Same', createdAt: NOW, updatedAt: NOW },
        { id: 'deck-b', name: ' same ', createdAt: NOW, updatedAt: NOW },
      ],
      cards: [],
    })
    const state = makeState({ decks: [makeDeck('deck-1', 'First')] })
    const result = run(state, { type: 'backup/import', rawText: raw })

    expect(result.state).toBe(state)
    expect(result.result.ok).toBe(false)
    if (result.result.ok) {
      throw new Error('expected the import to fail')
    }
    expect(result.result.error).toBe('import-invalid')
    expect(
      result.result.issues?.some(
        (issue) => issue.code === 'duplicate-deck-name',
      ),
    ).toBe(true)
  })
})

describe('persistence', () => {
  it('writes only the slices whose references changed', () => {
    const storage = makeMemoryStorage()
    const prev = makeState({ decks: [makeDeck('deck-1', 'First')] })
    const next: LeitnerState = {
      ...prev,
      decks: [...prev.decks, makeDeck('deck-2', 'Second')],
    }

    expect(persistChanges(prev, next, storage)).toBeNull()
    expect(storage.writes).toEqual(['leitner_decks'])
    expect(storage.removes).toEqual([])
  })

  it('removes the session key instead of writing null', () => {
    const storage = makeMemoryStorage()
    const prev = makeState({ session: makeActiveSession() })
    const next: LeitnerState = { ...prev, session: null }

    expect(persistChanges(prev, next, storage)).toBeNull()
    expect(storage.removes).toEqual(['leitner_session'])
    expect(storage.writes).toEqual([])
  })

  it('reports quota failures without throwing', () => {
    const storage = makeMemoryStorage()
    storage.failKey = 'leitner_decks'
    const prev = makeState()
    const next: LeitnerState = {
      ...prev,
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard()],
    }

    expect(persistChanges(prev, next, storage)).toBe('quota-exceeded')
    expect(storage.writes).toEqual(['leitner_cards'])
  })

  it('reports unavailable storage without throwing', () => {
    const unavailable: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('denied')
      },
      removeItem: () => {
        throw new Error('denied')
      },
    }
    const prev = makeState()
    const next: LeitnerState = {
      ...prev,
      decks: [makeDeck('deck-1', 'First')],
    }

    expect(persistChanges(prev, next, unavailable)).toBe(
      'storage-unavailable',
    )
  })

  it('persistFullState writes every slice and removes empty sessions', () => {
    const storage = makeMemoryStorage()
    const withSession = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard()],
      session: makeActiveSession(),
    })

    expect(persistFullState(withSession, storage)).toBeNull()
    expect([...storage.writes].sort()).toEqual([
      'leitner_cards',
      'leitner_decks',
      'leitner_session',
      'leitner_settings',
    ])

    storage.writes = []
    storage.removes = []
    const withoutSession = makeState({
      decks: [makeDeck('deck-1', 'First')],
      cards: [makeBasicCard()],
      settings: { intervalUnit: 'minute' },
    })

    expect(persistFullState(withoutSession, storage)).toBeNull()
    expect(storage.removes).toEqual(['leitner_session'])
    expect([...storage.writes].sort()).toEqual([
      'leitner_cards',
      'leitner_decks',
      'leitner_settings',
    ])
  })

  it('round-trips through storage and reload', () => {
    const storage = makeMemoryStorage()
    const empty = createInitialState(loadAppStorage(storage))

    const created = run(empty, { type: 'decks/create', name: 'Biology' })
    expect(persistChanges(empty, created.state, storage)).toBeNull()

    const deckId = created.state.decks[0]?.id
    if (!deckId) {
      throw new Error('expected a persisted deck')
    }

    const withCard = run(created.state, {
      type: 'cards/create-basic',
      deckId,
      question: 'Q?',
      answer: 'A',
    })
    expect(persistChanges(created.state, withCard.state, storage)).toBeNull()

    const started = run(withCard.state, {
      type: 'session/start',
      deckId,
      mode: 'normal',
    })
    expect(persistChanges(withCard.state, started.state, storage)).toBeNull()

    const reloaded = createInitialState(loadAppStorage(storage))
    expect(reloaded.decks).toEqual(started.state.decks)
    expect(reloaded.cards).toEqual(started.state.cards)
    expect(reloaded.session).toEqual(started.state.session)
    expect(reloaded.storageIssues).toEqual([])
    expect(reloaded.writeError).toBeNull()
  })

  it('hydrates storage issues and starts without a write error', () => {
    const storage = makeMemoryStorage({ leitner_cards: '{broken' })
    const state = createInitialState(loadAppStorage(storage))

    expect(state.storageIssues).toEqual([
      { kind: 'corrupt-json', key: 'leitner_cards' },
    ])
    expect(state.settings).toEqual({ intervalUnit: 'day' })
    expect(state.writeError).toBeNull()
  })
})
