import { describe, expect, it } from 'vitest'
import type {
  BoxNumber,
  ClozeFlashcard,
  ClozeParseErrorCode,
  EpochMs,
} from '../types/leitner'
import {
  createClozeCards,
  deleteClozeCardFromGroup,
  getClozeAnswerSegments,
  normalizeClozeText,
  parseClozeTemplate,
  syncClozeGroupOnEdit,
} from './cloze'

const NOW = 1_700_000_000_000
const LATER = NOW + 60_000

function makeIdGenerator(prefix: string): () => string {
  let count = 0

  return () => {
    count += 1
    return `${prefix}-${count}`
  }
}

function createCards(
  deckId: string,
  clozeGroupId: string,
  template: string,
  now: EpochMs,
  prefix = 'card',
): ClozeFlashcard[] {
  const result = createClozeCards(
    deckId,
    clozeGroupId,
    template,
    now,
    makeIdGenerator(prefix),
  )

  if (!result.ok) {
    throw new Error(`Expected a valid cloze template: ${result.error}`)
  }

  return result.cards
}

function findCard(
  cards: readonly ClozeFlashcard[],
  answer: string,
): ClozeFlashcard {
  const card = cards.find((candidate) => candidate.clozeAnswer === answer)

  if (!card) {
    throw new Error(`Missing card with answer: ${answer}`)
  }

  return card
}

function findCardByOccurrence(
  cards: readonly ClozeFlashcard[],
  answer: string,
  occurrence: number,
): ClozeFlashcard {
  const card = cards.find(
    (candidate) =>
      candidate.clozeAnswer === answer &&
      candidate.clozeOccurrence === occurrence,
  )

  if (!card) {
    throw new Error(`Missing card: ${answer}#${occurrence}`)
  }

  return card
}

function withProgress(
  card: ClozeFlashcard,
  box: BoxNumber,
  nextReviewAt: EpochMs,
  createdAt: EpochMs,
): ClozeFlashcard {
  return {
    ...card,
    box,
    nextReviewAt,
    createdAt,
  }
}

function cloneCards(cards: readonly ClozeFlashcard[]): ClozeFlashcard[] {
  return cards.map((card) => ({ ...card }))
}

describe('normalizeClozeText', () => {
  it('trims whitespace, applies NFC, and lowercases text', () => {
    expect(normalizeClozeText('  Café  ')).toBe('café')
  })

  it('maps Arabic yeh and kaf to their Persian forms', () => {
    expect(normalizeClozeText('  علي  ')).toBe('علی')
    expect(normalizeClozeText('  كتاب  ')).toBe('کتاب')
  })
})

describe('parseClozeTemplate', () => {
  it('parses blanks with per-normalized-text occurrences and source spans', () => {
    const result = parseClozeTemplate('A [[ Cat ]] B [[dog]] C [[cat]] D.')

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }

    expect(result.blanks).toHaveLength(3)

    const first = result.blanks[0]
    const second = result.blanks[1]
    const third = result.blanks[2]

    if (!first || !second || !third) {
      throw new Error('Expected three parsed blanks')
    }

    expect(first).toMatchObject({
      rawText: ' Cat ',
      normalizedText: 'cat',
      occurrence: 0,
      startIndex: 2,
      endIndex: 11,
    })
    expect(second).toMatchObject({
      rawText: 'dog',
      normalizedText: 'dog',
      occurrence: 0,
      startIndex: 14,
      endIndex: 21,
    })
    expect(third).toMatchObject({
      rawText: 'cat',
      normalizedText: 'cat',
      occurrence: 1,
      startIndex: 24,
      endIndex: 31,
    })
  })

  it('counts occurrences only among blanks, not plain text', () => {
    const result = parseClozeTemplate(
      'cat before [[cat]] and plain cat after [[cat]]',
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }

    expect(result.blanks.map((blank) => blank.occurrence)).toEqual([0, 1])
  })

  it('rejects all invalid syntax patterns', () => {
    const invalidCases: ReadonlyArray<readonly [string, ClozeParseErrorCode]> =
      [
        ['plain text', 'no-blanks'],
        ['', 'no-blanks'],
        ['[[]]', 'empty-blank'],
        ['[[   ]]', 'empty-blank'],
        ['broken [[blank', 'unclosed-bracket'],
        ['[[foo]', 'unclosed-bracket'],
        ['broken blank]]', 'unexpected-closing-bracket'],
        ['nested [[outer [[inner]] text]]', 'nested-bracket'],
        ['nested [[outer [inner] text]]', 'nested-bracket'],
      ]

    for (const [template, expectedError] of invalidCases) {
      const result = parseClozeTemplate(template)

      expect(result.ok).toBe(false)
      if (result.ok) {
        throw new Error(`Expected ${template} to fail parsing`)
      }

      expect(result.error).toBe(expectedError)
    }
  })
})

describe('getClozeAnswerSegments', () => {
  it('highlights only the target blank and renders siblings as plain text', () => {
    const cards = createCards(
      'deck-1',
      'group-1',
      'The [[cat]] sat on the [[mat]].',
      NOW,
    )
    const cat = findCardByOccurrence(cards, 'cat', 0)
    const mat = findCardByOccurrence(cards, 'mat', 0)

    expect(cat.question).toBe('The [...] sat on the mat.')
    expect(cat.answer).toBe('cat')
    expect(mat.question).toBe('The cat sat on the [...].')

    const segments = getClozeAnswerSegments(cat)

    expect(segments.map((segment) => segment.text).join('')).toBe(
      'The cat sat on the mat.',
    )
    expect(segments.filter((segment) => segment.isTarget)).toEqual([
      { text: 'cat', isTarget: true },
    ])
  })

  it('trims padded blanks when building answers and segments', () => {
    const cards = createCards('deck-1', 'group-1', 'A [[  cat  ]] B', NOW)
    const card = findCardByOccurrence(cards, 'cat', 0)

    expect(card.answer).toBe('cat')
    expect(card.question).toBe('A [...] B')

    const segments = getClozeAnswerSegments(card)

    expect(segments.map((segment) => segment.text).join('')).toBe('A cat B')
    expect(segments.filter((segment) => segment.isTarget)).toEqual([
      { text: 'cat', isTarget: true },
    ])
  })
})

describe('createClozeCards', () => {
  it('creates independent cards with deterministic ids and initial scheduling', () => {
    const template = 'A [[C#]] B [[cat]] C [[cat]]'
    const result = createClozeCards(
      'deck-1',
      'group-1',
      template,
      NOW,
      makeIdGenerator('cloze'),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }

    expect(result.cards.map((card) => card.id)).toEqual([
      'cloze-1',
      'cloze-2',
      'cloze-3',
    ])

    const hashCard = findCardByOccurrence(result.cards, 'C#', 0)
    const firstCat = findCardByOccurrence(result.cards, 'cat', 0)
    const secondCat = findCardByOccurrence(result.cards, 'cat', 1)

    expect(hashCard).toMatchObject({
      id: 'cloze-1',
      deckId: 'deck-1',
      kind: 'cloze',
      clozeGroupId: 'group-1',
      clozeTemplate: template,
      clozeAnswer: 'C#',
      clozeOccurrence: 0,
      question: 'A [...] B cat C cat',
      answer: 'C#',
      box: 1,
      nextReviewAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    })
    expect(firstCat.id).toBe('cloze-2')
    expect(firstCat.clozeOccurrence).toBe(0)
    expect(secondCat.id).toBe('cloze-3')
    expect(secondCat.clozeOccurrence).toBe(1)
    expect(firstCat).not.toBe(secondCat)
  })

  it('returns parse errors without generating ids', () => {
    let generatedCount = 0

    const result = createClozeCards(
      'deck-1',
      'group-1',
      'plain text',
      NOW,
      () => {
        generatedCount += 1
        return `card-${generatedCount}`
      },
    )

    expect(result).toEqual({ ok: false, error: 'no-blanks' })
    expect(generatedCount).toBe(0)
  })
})

describe('syncClozeGroupOnEdit', () => {
  it('returns the parse error and leaves cards unchanged for an invalid template', () => {
    const cards = createCards(
      'deck-1',
      'group-1',
      'A [[one]] B [[two]] C',
      NOW,
    )
    const snapshot = cloneCards(cards)

    const result = syncClozeGroupOnEdit(
      cards,
      'broken [[template',
      LATER,
      makeIdGenerator('new'),
    )

    expect(result).toEqual({ ok: false, error: 'unclosed-bracket' })
    expect(cards).toEqual(snapshot)
  })

  it('preserves progress when only surrounding text changes', () => {
    const cards = createCards(
      'deck-1',
      'group-1',
      'A [[one]] B [[two]] C',
      NOW,
      'old',
    )
    const one = findCard(cards, 'one')
    const two = findCard(cards, 'two')
    const progressed: ClozeFlashcard[] = [
      withProgress(one, 3, NOW + 3_000, NOW - 2_000),
      withProgress(two, 5, NOW + 9_000, NOW - 1_000),
    ]
    const newTemplate = 'Long A [[one]] B [[two]] C today'
    let generatedCount = 0

    const result = syncClozeGroupOnEdit(
      progressed,
      newTemplate,
      LATER,
      () => {
        generatedCount += 1
        return `new-${generatedCount}`
      },
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }

    expect(generatedCount).toBe(0)

    expect(findCard(result.cards, 'one')).toMatchObject({
      id: one.id,
      box: 3,
      nextReviewAt: NOW + 3_000,
      createdAt: NOW - 2_000,
      clozeTemplate: newTemplate,
      clozeOccurrence: 0,
      question: 'Long A [...] B two C today',
      answer: 'one',
      updatedAt: LATER,
    })
    expect(findCard(result.cards, 'two')).toMatchObject({
      id: two.id,
      box: 5,
      nextReviewAt: NOW + 9_000,
      createdAt: NOW - 1_000,
      clozeTemplate: newTemplate,
      clozeOccurrence: 0,
      question: 'Long A one B [...] C today',
      answer: 'two',
      updatedAt: LATER,
    })
  })

  it('adds and removes blanks in one edit while preserving survivors', () => {
    const cards = createCards(
      'deck-1',
      'group-1',
      'A [[one]] B [[two]] C',
      NOW,
      'old',
    )
    const one = findCard(cards, 'one')
    const two = findCard(cards, 'two')
    const progressed: ClozeFlashcard[] = [
      withProgress(one, 2, NOW + 2_000, NOW - 2_000),
      withProgress(two, 4, NOW + 4_000, NOW - 1_000),
    ]

    const result = syncClozeGroupOnEdit(
      progressed,
      'A [[one]] B two C [[three]]',
      LATER,
      makeIdGenerator('new'),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }

    expect(result.cards).toHaveLength(2)
    expect(result.cards.some((card) => card.clozeAnswer === 'two')).toBe(false)

    expect(findCard(result.cards, 'one')).toMatchObject({
      id: one.id,
      box: 2,
      nextReviewAt: NOW + 2_000,
      createdAt: NOW - 2_000,
      clozeTemplate: 'A [[one]] B two C [[three]]',
      clozeOccurrence: 0,
      question: 'A [...] B two C three',
      answer: 'one',
      updatedAt: LATER,
    })

    expect(findCard(result.cards, 'three')).toMatchObject({
      id: 'new-1',
      box: 1,
      nextReviewAt: LATER,
      createdAt: LATER,
      updatedAt: LATER,
      clozeOccurrence: 0,
      question: 'A one B two C [...]',
      answer: 'three',
    })
  })

  it('handles duplicate blanks when a duplicate is added and removed', () => {
    const cards = createCards('deck-1', 'group-1', 'A [[cat]] B', NOW, 'old')
    const existing = findCardByOccurrence(cards, 'cat', 0)
    const progressed: ClozeFlashcard[] = [
      withProgress(existing, 2, NOW + 2_000, NOW - 1_000),
    ]

    const added = syncClozeGroupOnEdit(
      progressed,
      'A [[cat]] B [[cat]]',
      LATER,
      makeIdGenerator('new'),
    )

    expect(added.ok).toBe(true)
    if (!added.ok) {
      return
    }

    expect(added.cards).toHaveLength(2)

    const firstCat = findCardByOccurrence(added.cards, 'cat', 0)
    const secondCat = findCardByOccurrence(added.cards, 'cat', 1)

    expect(firstCat).toMatchObject({
      id: existing.id,
      box: 2,
      nextReviewAt: NOW + 2_000,
      createdAt: NOW - 1_000,
      clozeOccurrence: 0,
    })
    expect(secondCat).toMatchObject({
      id: 'new-1',
      box: 1,
      nextReviewAt: LATER,
      createdAt: LATER,
      clozeOccurrence: 1,
    })

    const removed = syncClozeGroupOnEdit(
      added.cards,
      'A [[cat]] B cat',
      LATER + 1,
      () => {
        throw new Error('Removing a duplicate must not create a card')
      },
    )

    expect(removed.ok).toBe(true)
    if (!removed.ok) {
      return
    }

    expect(removed.cards).toHaveLength(1)

    const survivor = findCardByOccurrence(removed.cards, 'cat', 0)

    expect(survivor).toMatchObject({
      id: existing.id,
      box: 2,
      nextReviewAt: NOW + 2_000,
      createdAt: NOW - 1_000,
      clozeOccurrence: 0,
      clozeTemplate: 'A [[cat]] B cat',
      question: 'A [...] B cat',
    })
  })

  it('handles blanks containing a hash character during sync', () => {
    const cards = createCards('deck-1', 'group-1', 'A [[C#]] B', NOW, 'old')
    const existing = findCardByOccurrence(cards, 'C#', 0)
    const progressed: ClozeFlashcard[] = [
      withProgress(existing, 3, NOW + 3_000, NOW - 300),
    ]

    const result = syncClozeGroupOnEdit(
      progressed,
      'A [[C#]] B [[C#]] C',
      LATER,
      makeIdGenerator('new'),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }

    expect(result.cards).toHaveLength(2)

    const firstHash = findCardByOccurrence(result.cards, 'C#', 0)
    const secondHash = findCardByOccurrence(result.cards, 'C#', 1)

    expect(firstHash).toMatchObject({
      id: existing.id,
      box: 3,
      nextReviewAt: NOW + 3_000,
      createdAt: NOW - 300,
      clozeOccurrence: 0,
    })
    expect(secondHash).toMatchObject({
      id: 'new-1',
      box: 1,
      nextReviewAt: LATER,
      createdAt: LATER,
      clozeOccurrence: 1,
    })
  })
})

describe('deleteClozeCardFromGroup', () => {
  it('removes one card, unwraps only its blank, and preserves sibling progress', () => {
    const cards = createCards(
      'deck-1',
      'group-1',
      'A [[one]] B [[two]] C',
      NOW,
      'card',
    )
    const one = findCard(cards, 'one')
    const two = findCard(cards, 'two')
    const progressed: ClozeFlashcard[] = [
      withProgress(two, 4, NOW + 4_000, NOW - 100),
      withProgress(one, 2, NOW + 2_000, NOW - 200),
    ]
    const snapshot = cloneCards(progressed)

    const result = deleteClozeCardFromGroup(progressed, one.id, LATER)

    expect(result).toHaveLength(1)
    expect(result.some((card) => card.clozeAnswer === 'one')).toBe(false)

    expect(findCard(result, 'two')).toMatchObject({
      id: two.id,
      box: 4,
      nextReviewAt: NOW + 4_000,
      createdAt: NOW - 100,
      clozeTemplate: 'A one B [[two]] C',
      clozeOccurrence: 0,
      question: 'A one B [...] C',
      answer: 'two',
      updatedAt: LATER,
    })
    expect(progressed).toEqual(snapshot)
  })

  it('trims padded deleted blanks without leaving extra whitespace', () => {
    const cards = createCards(
      'deck-1',
      'group-1',
      'A [[  one  ]] B [[  two  ]] C',
      NOW,
    )
    const one = findCard(cards, 'one')

    const result = deleteClozeCardFromGroup(cards, one.id, LATER)

    expect(result).toHaveLength(1)

    const survivor = findCard(result, 'two')

    expect(survivor.clozeTemplate).toBe('A one B [[  two  ]] C')
    expect(survivor.question).toBe('A one B [...] C')
    expect(survivor.answer).toBe('two')
  })

  it('reindexes duplicate blanks when the first duplicate is deleted', () => {
    const cards = createCards(
      'deck-1',
      'group-1',
      '[[cat]] and [[cat]]',
      NOW,
      'card',
    )
    const first = findCardByOccurrence(cards, 'cat', 0)
    const second = findCardByOccurrence(cards, 'cat', 1)
    const progressed: ClozeFlashcard[] = [
      withProgress(second, 4, NOW + 4_000, NOW - 100),
      withProgress(first, 1, NOW, NOW - 200),
    ]

    const result = deleteClozeCardFromGroup(progressed, first.id, LATER)

    expect(result).toHaveLength(1)

    const survivor = findCardByOccurrence(result, 'cat', 0)

    expect(survivor).toMatchObject({
      id: second.id,
      box: 4,
      nextReviewAt: NOW + 4_000,
      createdAt: NOW - 100,
      clozeTemplate: 'cat and [[cat]]',
      clozeOccurrence: 0,
      question: 'cat and [...]',
      answer: 'cat',
      updatedAt: LATER,
    })
  })

  it('keeps the first duplicate at occurrence zero when the second is deleted', () => {
    const cards = createCards(
      'deck-1',
      'group-1',
      '[[cat]] and [[cat]]',
      NOW,
      'card',
    )
    const first = findCardByOccurrence(cards, 'cat', 0)
    const second = findCardByOccurrence(cards, 'cat', 1)

    const result = deleteClozeCardFromGroup(cards, second.id, LATER)

    expect(result).toHaveLength(1)

    const survivor = findCardByOccurrence(result, 'cat', 0)

    expect(survivor).toMatchObject({
      id: first.id,
      clozeTemplate: '[[cat]] and cat',
      clozeOccurrence: 0,
      question: '[...] and cat',
      answer: 'cat',
      updatedAt: LATER,
    })
  })

  it('returns an empty array when the last card is deleted', () => {
    const cards = createCards('deck-1', 'group-1', '[[only]]', NOW)
    const only = findCard(cards, 'only')

    expect(deleteClozeCardFromGroup(cards, only.id, LATER)).toEqual([])
  })

  it('returns the cards unchanged when the card id is missing', () => {
    const cards = createCards(
      'deck-1',
      'group-1',
      'A [[one]] B [[two]]',
      NOW,
    )
    const snapshot = cloneCards(cards)

    const result = deleteClozeCardFromGroup(cards, 'missing-id', LATER)

    expect(result).toEqual(snapshot)
    expect(result).not.toBe(cards)
  })
})
