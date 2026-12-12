import { describe, expect, it } from 'vitest'
import type {
  BasicFlashcard,
  ClozeFlashcard,
  Deck,
  LeitnerExportV1,
} from '../types/leitner'
import { createClozeCards } from './cloze'
import {
  createLeitnerExport,
  normalizeDeckName,
  parseLeitnerImport,
  serializeLeitnerExport,
} from './importExport'

const NOW = 1_700_000_000_000

function makeDeck(overrides: Partial<Deck> = {}): Deck {
  return {
    id: 'deck-1',
    name: 'Biology',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

function makeBasicCard(
  overrides: Partial<BasicFlashcard> = {},
): BasicFlashcard {
  return {
    id: 'card-1',
    deckId: 'deck-1',
    kind: 'basic',
    question: 'What is ATP?',
    answer: 'Energy currency',
    box: 1,
    nextReviewAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

function makeClozeCards(): ClozeFlashcard[] {
  const result = createClozeCards(
    'deck-1',
    'group-1',
    'The capital of [[Iran]] is [[Tehran]].',
    NOW,
    (() => {
      let n = 0
      return () => {
        n += 1
        return `cloze-${n}`
      }
    })(),
  )
  if (!result.ok) {
    throw new Error('Expected valid cloze cards')
  }
  return result.cards
}

function makeValidExport(): LeitnerExportV1 {
  return {
    format: 'leitner-box',
    version: 1,
    exportedAt: NOW,
    decks: [makeDeck()],
    cards: [makeBasicCard()],
  }
}

describe('normalizeDeckName', () => {
  it('trims, normalizes NFC, lowercases, and maps Arabic Yeh/Kaf to Persian forms', () => {
    expect(normalizeDeckName('  BiOlOgY  ')).toBe('biology')
    expect(normalizeDeckName('كريم')).toBe('کریم')
    expect(normalizeDeckName('سيب')).toBe('سیب')
    expect(normalizeDeckName('e\u0301')).toBe('\u00E9')
  })
})

describe('createLeitnerExport / serializeLeitnerExport', () => {
  it('creates a versioned envelope with only decks and cards', () => {
    const decks = [makeDeck()]
    const cards = [makeBasicCard()]
    const exported = createLeitnerExport(decks, cards, NOW)

    expect(exported).toEqual({
      format: 'leitner-box',
      version: 1,
      exportedAt: NOW,
      decks,
      cards,
    })
    expect('settings' in exported).toBe(false)
    expect('session' in exported).toBe(false)
  })

  it('serializes pretty JSON', () => {
    const json = serializeLeitnerExport([makeDeck()], [makeBasicCard()], NOW)
    expect(json).toContain('\n  "format": "leitner-box"')
    expect(JSON.parse(json)).toEqual(
      createLeitnerExport([makeDeck()], [makeBasicCard()], NOW),
    )
  })
})

describe('parseLeitnerImport', () => {
  it('round-trips a valid export with basic cards', () => {
    const raw = serializeLeitnerExport([makeDeck()], [makeBasicCard()], NOW)
    const result = parseLeitnerImport(raw)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.format).toBe('leitner-box')
    expect(result.data.version).toBe(1)
    expect(result.data.exportedAt).toBe(NOW)
    expect(result.data.decks).toEqual([makeDeck()])
    expect(result.data.cards).toEqual([makeBasicCard()])
  })

  it('round-trips a valid export with cloze cards', () => {
    const clozeCards = makeClozeCards()
    const raw = serializeLeitnerExport([makeDeck()], clozeCards, NOW)
    const result = parseLeitnerImport(raw)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.cards).toHaveLength(2)
    expect(result.data.cards).toEqual(clozeCards)
  })

  it('rejects malformed JSON', () => {
    const result = parseLeitnerImport('{not json')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues).toEqual([{ code: 'invalid-json', path: '$' }])
  })

  it('rejects wrong format', () => {
    const result = parseLeitnerImport(
      JSON.stringify({ ...makeValidExport(), format: 'other' }),
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'invalid-format')).toBe(true)
  })

  it('rejects unsupported version', () => {
    const result = parseLeitnerImport(
      JSON.stringify({ ...makeValidExport(), version: 2 }),
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'unsupported-version')).toBe(
      true,
    )
  })

  it('rejects duplicate deck IDs', () => {
    const payload = makeValidExport()
    payload.decks = [
      makeDeck({ id: 'dup' }),
      makeDeck({ id: 'dup', name: 'Other' }),
    ]
    const result = parseLeitnerImport(JSON.stringify(payload))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'duplicate-deck-id')).toBe(true)
  })

  it('rejects duplicate normalized deck names', () => {
    const payload = makeValidExport()
    payload.decks = [
      makeDeck({ id: 'd1', name: 'کریم' }),
      makeDeck({ id: 'd2', name: '  كريم  ' }),
    ]
    const result = parseLeitnerImport(JSON.stringify(payload))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'duplicate-deck-name')).toBe(
      true,
    )
  })

  it('rejects duplicate card IDs', () => {
    const payload = makeValidExport()
    payload.cards = [
      makeBasicCard({ id: 'c1' }),
      makeBasicCard({ id: 'c1', question: 'Q2' }),
    ]
    const result = parseLeitnerImport(JSON.stringify(payload))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'duplicate-card-id')).toBe(true)
  })

  it('rejects missing deck reference', () => {
    const payload = makeValidExport()
    payload.cards = [makeBasicCard({ deckId: 'missing' })]
    const result = parseLeitnerImport(JSON.stringify(payload))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'missing-deck-ref')).toBe(true)
  })

  it('rejects invalid box values', () => {
    for (const box of [0, 6, 1.5, '1', null, true]) {
      const raw = JSON.stringify({
        ...makeValidExport(),
        cards: [{ ...makeBasicCard(), box }],
      })
      const result = parseLeitnerImport(raw)
      expect(result.ok).toBe(false)
      if (result.ok) return
      expect(result.issues.some((i) => i.code === 'invalid-box')).toBe(true)
    }
  })

  it('rejects invalid timestamps', () => {
    const badExportedAt = JSON.stringify({
      ...makeValidExport(),
      exportedAt: 'yesterday',
    })
    const result = parseLeitnerImport(badExportedAt)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(
      result.issues.some(
        (i) => i.code === 'invalid-timestamp' && i.path === '$.exportedAt',
      ),
    ).toBe(true)

    const badDeckTs = JSON.stringify({
      ...makeValidExport(),
      decks: [makeDeck({ createdAt: Number.POSITIVE_INFINITY })],
    })
    const result2 = parseLeitnerImport(badDeckTs)
    expect(result2.ok).toBe(false)
    if (result2.ok) return
    expect(result2.issues.some((i) => i.code === 'invalid-timestamp')).toBe(
      true,
    )
  })

  it('rejects empty required strings', () => {
    const badName = JSON.stringify({
      ...makeValidExport(),
      decks: [makeDeck({ name: '   ' })],
    })
    const result = parseLeitnerImport(badName)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'invalid-field')).toBe(true)

    const badQuestion = JSON.stringify({
      ...makeValidExport(),
      cards: [makeBasicCard({ question: '' })],
    })
    const result2 = parseLeitnerImport(badQuestion)
    expect(result2.ok).toBe(false)
    if (result2.ok) return
    expect(result2.issues.some((i) => i.code === 'invalid-field')).toBe(true)
  })
})

describe('parseLeitnerImport - cloze validation', () => {
  it('rejects bad cloze template', () => {
    const cloze = makeClozeCards()[0]
    const bad = { ...cloze, clozeTemplate: 'no blanks here' }
    const payload = { ...makeValidExport(), cards: [bad] }
    const result = parseLeitnerImport(JSON.stringify(payload))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'invalid-cloze')).toBe(true)
  })

  it('rejects mismatched blank key (answer/occurrence does not match template)', () => {
    const cloze = makeClozeCards()[0]
    const bad = {
      ...cloze,
      clozeAnswer: 'Paris',
      question: 'The capital of [...] is Tehran.',
      answer: 'Paris',
    }
    const payload = { ...makeValidExport(), cards: [bad] }
    const result = parseLeitnerImport(JSON.stringify(payload))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'invalid-cloze')).toBe(true)
  })

  it('rejects mismatched rendered question/answer', () => {
    const cloze = makeClozeCards()[0]
    const bad = { ...cloze, question: 'tampered question' }
    const payload = { ...makeValidExport(), cards: [bad] }
    const result = parseLeitnerImport(JSON.stringify(payload))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'invalid-cloze')).toBe(true)
  })

  it('rejects conflicting deckId within same clozeGroupId', () => {
    const [a, b] = makeClozeCards()
    if (!a || !b) {
      throw new Error('Expected two cloze cards')
    }
    const payload: LeitnerExportV1 = {
      format: 'leitner-box',
      version: 1,
      exportedAt: NOW,
      decks: [
        makeDeck({ id: 'deck-1' }),
        makeDeck({ id: 'deck-2', name: 'Other' }),
      ],
      cards: [a, { ...b, deckId: 'deck-2' }],
    }
    const result = parseLeitnerImport(JSON.stringify(payload))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'invalid-cloze')).toBe(true)
  })

  it('rejects conflicting clozeTemplate within same clozeGroupId', () => {
    const [a, b] = makeClozeCards()
    if (!a || !b) {
      throw new Error('Expected two cloze cards')
    }
    const payload = {
      ...makeValidExport(),
      cards: [a, { ...b, clozeTemplate: '[[Iran]] is [[Tehran]].' }],
    }
    const result = parseLeitnerImport(JSON.stringify(payload))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'invalid-cloze')).toBe(true)
  })

  it('rejects duplicate blank key within same clozeGroupId', () => {
    const [a] = makeClozeCards()
    if (!a) {
      throw new Error('Expected cloze card')
    }
    const dup = { ...a, id: 'cloze-dup' }
    const payload = { ...makeValidExport(), cards: [a, dup] }
    const result = parseLeitnerImport(JSON.stringify(payload))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'invalid-cloze')).toBe(true)
  })

  it('rejects mixed valid + invalid payload atomically', () => {
    const raw = JSON.stringify({
      ...makeValidExport(),
      cards: [
        makeBasicCard({ id: 'ok' }),
        { ...makeBasicCard({ id: 'bad' }), box: 99 },
      ],
    })
    const result = parseLeitnerImport(raw)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.code === 'invalid-box')).toBe(true)
    expect('data' in result).toBe(false)
  })
})