import type { ClozeFlashcard, Flashcard } from '../../types/leitner'

export interface WrittenQuizResult {
  cardId: string
  question: string
  expected: string
  submitted: string
  correct: boolean
  kind: 'basic' | 'cloze'
  clozeCard: ClozeFlashcard | null
}

export interface WrittenQuizState {
  deckId: string
  phase: 'asking' | 'feedback' | 'finished'
  cardIds: readonly string[]
  index: number
  results: readonly WrittenQuizResult[]
  submitted: string
  correct: boolean
}

export function createWrittenQuiz(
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

export function createWrittenQuizResult(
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
