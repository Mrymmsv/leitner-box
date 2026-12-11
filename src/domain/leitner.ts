import type {
  BoxNumber,
  Deck,
  DeckSummary,
  DurationMs,
  DueSummary,
  EpochMs,
  Flashcard,
  IntervalUnit,
  ReviewOutcome,
} from '../types/leitner'

export const BOXES = [1, 2, 3, 4, 5] as const

export const BOX_INTERVAL_UNITS: Record<BoxNumber, number> = {
  1: 1,
  2: 2,
  3: 4,
  4: 8,
  5: 16,
}

export const TIMED_CARD_DURATION_MS = 15_000

const UNIT_MS: Record<IntervalUnit, DurationMs> = {
  day: 24 * 60 * 60 * 1000,
  minute: 60 * 1000,
}

const NEXT_BOX: Record<BoxNumber, BoxNumber> = {
  1: 2,
  2: 3,
  3: 4,
  4: 5,
  5: 5,
}

export interface ReviewOutcomeResult {
  card: Flashcard
  boxBefore: BoxNumber
  boxAfter: BoxNumber
  nextReviewAtBefore: EpochMs
  nextReviewAtAfter: EpochMs
}

export function getIntervalMs(
  box: BoxNumber,
  unit: IntervalUnit,
): DurationMs {
  return BOX_INTERVAL_UNITS[box] * UNIT_MS[unit]
}

export function getNextBox(
  currentBox: BoxNumber,
  outcome: ReviewOutcome,
): BoxNumber {
  return outcome === 'correct' ? NEXT_BOX[currentBox] : 1
}

export function applyReviewOutcome(
  card: Flashcard,
  outcome: ReviewOutcome,
  unit: IntervalUnit,
  now: EpochMs,
): ReviewOutcomeResult {
  const boxBefore = card.box
  const boxAfter = getNextBox(boxBefore, outcome)
  const nextReviewAtBefore = card.nextReviewAt
  const nextReviewAtAfter = now + getIntervalMs(boxAfter, unit)

  return {
    card: { ...card, box: boxAfter, nextReviewAt: nextReviewAtAfter },
    boxBefore,
    boxAfter,
    nextReviewAtBefore,
    nextReviewAtAfter,
  }
}

export function isCardDue(card: Flashcard, now: EpochMs): boolean {
  return card.nextReviewAt <= now
}

function findNextDueAt(
  cards: readonly Flashcard[],
  now: EpochMs,
): EpochMs | null {
  return cards.reduce<EpochMs | null>((earliest, card) => {
    if (card.nextReviewAt <= now) {
      return earliest
    }

    if (earliest === null || card.nextReviewAt < earliest) {
      return card.nextReviewAt
    }

    return earliest
  }, null)
}

export function getDueSummary(
  cards: readonly Flashcard[],
  now: EpochMs,
): DueSummary {
  const dueCards = cards
    .filter((card) => isCardDue(card, now))
    .sort(
      (a, b) =>
        a.nextReviewAt - b.nextReviewAt ||
        a.createdAt - b.createdAt ||
        a.id.localeCompare(b.id),
    )

  return { dueCards, nextDueAt: findNextDueAt(cards, now) }
}

export function getDeckSummaries(
  decks: readonly Deck[],
  cards: readonly Flashcard[],
  now: EpochMs,
): DeckSummary[] {
  return decks.map((deck) => {
    const deckCards = cards.filter((card) => card.deckId === deck.id)
    const dueSummary = getDueSummary(deckCards, now)

    return {
      deck,
      totalCards: deckCards.length,
      dueCards: dueSummary.dueCards.length,
      nextDueAt: dueSummary.nextDueAt,
    }
  })
}
