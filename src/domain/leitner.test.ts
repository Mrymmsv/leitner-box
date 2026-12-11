import { describe, expect, it } from 'vitest'
import type {
  BasicFlashcard,
  BoxNumber,
  ClozeFlashcard,
  Deck,
  IntervalUnit,
  ReviewOutcome,
} from '../types/leitner'
import {
  applyReviewOutcome,
  BOX_INTERVAL_UNITS,
  BOXES,
  getDeckSummaries,
  getDueSummary,
  getIntervalMs,
  getNextBox,
  isCardDue,
  TIMED_CARD_DURATION_MS,
} from './leitner'

const NOW = 1_700_000_000_000
const DAY_MS = 24 * 60 * 60 * 1000
const MINUTE_MS = 60 * 1000

const UNITS: readonly IntervalUnit[] = ['day', 'minute']

const TRANSITIONS: ReadonlyArray<readonly [BoxNumber, ReviewOutcome, BoxNumber]> =
  [
    [1, 'correct', 2],
    [1, 'incorrect', 1],
    [2, 'correct', 3],
    [2, 'incorrect', 1],
    [3, 'correct', 4],
    [3, 'incorrect', 1],
    [4, 'correct', 5],
    [4, 'incorrect', 1],
    [5, 'correct', 5],
    [5, 'incorrect', 1],
  ]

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

function makeDeck(overrides: Partial<Deck> = {}): Deck {
  return {
    id: 'deck-1',
    name: 'Deck 1',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

describe('constants', () => {
  it('exposes the five boxes, their intervals, and the timed duration', () => {
    expect(BOXES).toEqual([1, 2, 3, 4, 5])
    expect(BOX_INTERVAL_UNITS).toEqual({ 1: 1, 2: 2, 3: 4, 4: 8, 5: 16 })
    expect(TIMED_CARD_DURATION_MS).toBe(15_000)
  })
})

describe('getIntervalMs', () => {
  it('uses a fixed 24-hour day per interval unit', () => {
    const expected: ReadonlyArray<readonly [BoxNumber, number]> = [
      [1, 1 * DAY_MS],
      [2, 2 * DAY_MS],
      [3, 4 * DAY_MS],
      [4, 8 * DAY_MS],
      [5, 16 * DAY_MS],
    ]

    for (const [box, duration] of expected) {
      expect(getIntervalMs(box, 'day')).toBe(duration)
    }
  })

  it('uses a fixed 60-second minute per interval unit', () => {
    const expected: ReadonlyArray<readonly [BoxNumber, number]> = [
      [1, 1 * MINUTE_MS],
      [2, 2 * MINUTE_MS],
      [3, 4 * MINUTE_MS],
      [4, 8 * MINUTE_MS],
      [5, 16 * MINUTE_MS],
    ]

    for (const [box, duration] of expected) {
      expect(getIntervalMs(box, 'minute')).toBe(duration)
    }
  })
})

describe('getNextBox', () => {
  it('implements every box/outcome transition', () => {
    for (const [currentBox, outcome, expectedBox] of TRANSITIONS) {
      expect(getNextBox(currentBox, outcome)).toBe(expectedBox)
    }
  })
})

describe('applyReviewOutcome', () => {
  for (const unit of UNITS) {
    it(`applies every transition in ${unit} mode`, () => {
      for (const [box, outcome, expectedBox] of TRANSITIONS) {
        const card = makeCard({ box, nextReviewAt: NOW - 1 })
        const result = applyReviewOutcome(card, outcome, unit, NOW)
        const expectedNextReviewAt = NOW + getIntervalMs(expectedBox, unit)

        expect(result.boxBefore).toBe(box)
        expect(result.boxAfter).toBe(expectedBox)
        expect(result.nextReviewAtBefore).toBe(NOW - 1)
        expect(result.nextReviewAtAfter).toBe(expectedNextReviewAt)
        expect(result.card.box).toBe(expectedBox)
        expect(result.card.nextReviewAt).toBe(expectedNextReviewAt)
      }
    })
  }

  it('treats timeout exactly like incorrect', () => {
    for (const unit of UNITS) {
      const card = makeCard({ box: 4, nextReviewAt: 123 })

      expect(applyReviewOutcome(card, 'timeout', unit, NOW)).toEqual(
        applyReviewOutcome(card, 'incorrect', unit, NOW),
      )
    }
  })

  it('does not mutate the original card', () => {
    const card = makeCard({
      id: 'card-immutable',
      box: 3,
      nextReviewAt: 111,
      updatedAt: 222,
    })
    const snapshot = { ...card }

    const result = applyReviewOutcome(card, 'correct', 'day', NOW)

    expect(card).toEqual(snapshot)
    expect(result.card).not.toBe(card)
    expect(result.card.id).toBe('card-immutable')
    expect(result.card.updatedAt).toBe(222)
  })

  it('preserves cloze-specific fields', () => {
    const card = makeClozeCard({ box: 2 })

    const result = applyReviewOutcome(card, 'correct', 'minute', NOW)

    expect(result.card).toEqual({
      ...card,
      box: 3,
      nextReviewAt: NOW + getIntervalMs(3, 'minute'),
    })
  })
})

describe('isCardDue', () => {
  it('is due at the exact boundary and not due in the future', () => {
    expect(isCardDue(makeCard({ nextReviewAt: NOW }), NOW)).toBe(true)
    expect(isCardDue(makeCard({ nextReviewAt: NOW - 1 }), NOW)).toBe(true)
    expect(isCardDue(makeCard({ nextReviewAt: NOW + 1 }), NOW)).toBe(false)
  })
})

describe('getDueSummary', () => {
  it('sorts due cards by nextReviewAt then createdAt without reordering the input', () => {
    const cards = [
      makeCard({ id: 'late', nextReviewAt: NOW - 1, createdAt: 0 }),
      makeCard({ id: 'same-b', nextReviewAt: NOW - 10, createdAt: 2 }),
      makeCard({ id: 'same-a', nextReviewAt: NOW - 10, createdAt: 1 }),
      makeCard({ id: 'future', nextReviewAt: NOW + 5, createdAt: 0 }),
    ]
    const originalOrder = cards.map((card) => card.id)

    const summary = getDueSummary(cards, NOW)

    expect(summary.dueCards.map((card) => card.id)).toEqual([
      'same-a',
      'same-b',
      'late',
    ])
    expect(summary.nextDueAt).toBe(NOW + 5)
    expect(cards.map((card) => card.id)).toEqual(originalOrder)
  })

  it('breaks full timestamp ties by id', () => {
    const cards = [
      makeCard({ id: 'card-z', nextReviewAt: NOW - 5, createdAt: NOW - 100 }),
      makeCard({ id: 'card-a', nextReviewAt: NOW - 5, createdAt: NOW - 100 }),
    ]

    const summary = getDueSummary(cards, NOW)

    expect(summary.dueCards.map((card) => card.id)).toEqual([
      'card-a',
      'card-z',
    ])
  })

  it('returns the earliest future review when nothing is due', () => {
    const summary = getDueSummary(
      [
        makeCard({ id: 'later', nextReviewAt: NOW + 50 }),
        makeCard({ id: 'earlier', nextReviewAt: NOW + 10 }),
      ],
      NOW,
    )

    expect(summary.dueCards).toEqual([])
    expect(summary.nextDueAt).toBe(NOW + 10)
  })

  it('returns null nextDueAt when all cards are due or there are no cards', () => {
    expect(
      getDueSummary([makeCard({ nextReviewAt: NOW - 1 })], NOW).nextDueAt,
    ).toBeNull()
    expect(getDueSummary([], NOW).nextDueAt).toBeNull()
  })
})

describe('getDeckSummaries', () => {
  it('reports counts and next due per deck', () => {
    const decks = [
      makeDeck({ id: 'deck-a', name: 'Deck A' }),
      makeDeck({ id: 'deck-b', name: 'Deck B' }),
      makeDeck({ id: 'deck-empty', name: 'Empty Deck' }),
    ]
    const cards = [
      makeCard({ id: 'a-due', deckId: 'deck-a', nextReviewAt: NOW - 10 }),
      makeCard({ id: 'a-future', deckId: 'deck-a', nextReviewAt: NOW + 10 }),
      makeCard({ id: 'b-due', deckId: 'deck-b', nextReviewAt: NOW }),
      makeCard({
        id: 'b-future-early',
        deckId: 'deck-b',
        nextReviewAt: NOW + 5,
      }),
      makeCard({
        id: 'b-future-late',
        deckId: 'deck-b',
        nextReviewAt: NOW + 20,
      }),
    ]

    const summaries = getDeckSummaries(decks, cards, NOW)

    expect(
      summaries.map(({ deck, totalCards, dueCards, nextDueAt }) => ({
        deckId: deck.id,
        totalCards,
        dueCards,
        nextDueAt,
      })),
    ).toEqual([
      { deckId: 'deck-a', totalCards: 2, dueCards: 1, nextDueAt: NOW + 10 },
      { deckId: 'deck-b', totalCards: 3, dueCards: 1, nextDueAt: NOW + 5 },
      {
        deckId: 'deck-empty',
        totalCards: 0,
        dueCards: 0,
        nextDueAt: null,
      },
    ])
  })

  it('ignores cards whose deck is not in the deck list', () => {
    const summaries = getDeckSummaries(
      [makeDeck({ id: 'deck-a' })],
      [makeCard({ deckId: 'other-deck', nextReviewAt: NOW - 1 })],
      NOW,
    )

    expect(
      summaries.map(({ deck, totalCards }) => ({
        deckId: deck.id,
        totalCards,
      })),
    ).toEqual([{ deckId: 'deck-a', totalCards: 0 }])
  })
})
