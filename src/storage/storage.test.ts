import { describe, expect, it } from 'vitest'
import type {
  ActiveStudySession,
  AppSettings,
  BasicFlashcard,
  ClozeFlashcard,
  Deck,
} from '../types/leitner'
import { createClozeCards } from '../domain/cloze'
import {
  STORAGE_KEYS,
  clearSession,
  createDefaultSettings,
  loadAppStorage,
  loadCards,
  loadDecks,
  loadSession,
  loadSettings,
  saveCards,
  saveDecks,
  saveSession,
  saveSettings,
} from './storage'
import type { StorageLike } from './storage'

const NOW = 1_700_000_000_000

function makeMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  store: Map<string, string>
} {
  const store = new Map<string, string>(Object.entries(initial))
  return {
    store,
    getItem(key: string): string | null {
      return store.has(key) ? (store.get(key) ?? null) : null
    },
    setItem(key: string, value: string): void {
      store.set(key, value)
    },
    removeItem(key: string): void {
      store.delete(key)
    },
  }
}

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
    question: 'Q?',
    answer: 'A',
    box: 1,
    nextReviewAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

function makeClozeCards(deckId = 'deck-1'): ClozeFlashcard[] {
  const result = createClozeCards(
    deckId,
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
  if (!result.ok) throw new Error('expected cloze cards')
  return result.cards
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

describe('storage defaults and round-trip', () => {
  it('returns defaults for empty/fresh storage', () => {
    const storage = makeMemoryStorage()

    expect(loadDecks(storage)).toEqual({
      data: [],
      source: 'default',
      issues: [],
    })
    expect(loadCards(storage, [])).toEqual({
      data: [],
      source: 'default',
      issues: [],
    })
    expect(loadSession(storage)).toEqual({
      data: null,
      source: 'default',
      issues: [],
    })
    expect(loadSettings(storage)).toEqual({
      data: createDefaultSettings(),
      source: 'default',
      issues: [],
    })
  })

  it('saves and loads all 4 keys (round-trip)', () => {
    const storage = makeMemoryStorage()
    const decks = [makeDeck()]
    const cards = [makeBasicCard()]
    const session = makeActiveSession()
    const settings: AppSettings = { intervalUnit: 'minute' }

    expect(saveDecks(decks, storage)).toEqual({ ok: true })
    expect(saveCards(cards, storage)).toEqual({ ok: true })
    expect(saveSession(session, storage)).toEqual({ ok: true })
    expect(saveSettings(settings, storage)).toEqual({ ok: true })

    expect(loadDecks(storage)).toEqual({
      data: decks,
      source: 'stored',
      issues: [],
    })
    expect(loadCards(storage, decks)).toEqual({
      data: cards,
      source: 'stored',
      issues: [],
    })
    expect(loadSession(storage, { decks, cards })).toEqual({
      data: session,
      source: 'stored',
      issues: [],
    })
    expect(loadSettings(storage)).toEqual({
      data: settings,
      source: 'stored',
      issues: [],
    })
  })
})

describe('loadAppStorage cross-key isolation', () => {
  it('corrupt cards -> decks & settings survive', () => {
    const storage = makeMemoryStorage()
    const decks = [makeDeck()]
    const settings: AppSettings = { intervalUnit: 'minute' }
    saveDecks(decks, storage)
    saveSettings(settings, storage)
    storage.setItem(STORAGE_KEYS.cards, '{broken')

    const result = loadAppStorage(storage)
    expect(result.decks).toEqual(decks)
    expect(result.settings).toEqual(settings)
    expect(result.cards).toEqual([])
    expect(result.issues).toEqual([
      { kind: 'corrupt-json', key: STORAGE_KEYS.cards },
    ])
  })

  it('corrupt session -> decks, cards & settings survive', () => {
    const storage = makeMemoryStorage()
    const decks = [makeDeck()]
    const cards = [makeBasicCard()]
    const settings: AppSettings = { intervalUnit: 'minute' }
    saveDecks(decks, storage)
    saveCards(cards, storage)
    saveSettings(settings, storage)
    storage.setItem(STORAGE_KEYS.session, '{broken')

    const result = loadAppStorage(storage)
    expect(result.decks).toEqual(decks)
    expect(result.cards).toEqual(cards)
    expect(result.settings).toEqual(settings)
    expect(result.session).toBeNull()
    expect(result.issues).toEqual([
      { kind: 'corrupt-json', key: STORAGE_KEYS.session },
    ])
  })

  it('corrupt settings -> decks, cards & session survive', () => {
    const storage = makeMemoryStorage()
    const decks = [makeDeck()]
    const cards = [makeBasicCard()]
    const session = makeActiveSession()
    saveDecks(decks, storage)
    saveCards(cards, storage)
    saveSession(session, storage)
    storage.setItem(STORAGE_KEYS.settings, '{"intervalUnit":"hour"}')

    const result = loadAppStorage(storage)
    expect(result.decks).toEqual(decks)
    expect(result.cards).toEqual(cards)
    expect(result.session).toEqual(session)
    expect(result.settings).toEqual(createDefaultSettings())
    expect(result.issues).toEqual([
      { kind: 'corrupt-json', key: STORAGE_KEYS.settings },
    ])
  })

  it('corrupt decks -> settings survive while now-orphan cards & session are dropped cleanly', () => {
    const storage = makeMemoryStorage()
    const settings: AppSettings = { intervalUnit: 'minute' }
    saveCards([makeBasicCard()], storage)
    saveSession(makeActiveSession(), storage)
    saveSettings(settings, storage)
    storage.setItem(STORAGE_KEYS.decks, 'not-json')

    const result = loadAppStorage(storage)
    expect(result.decks).toEqual([])
    expect(result.settings).toEqual(settings)
    expect(result.cards).toEqual([])
    expect(result.session).toBeNull()
    expect(result.issues).toEqual([
      { kind: 'corrupt-json', key: STORAGE_KEYS.decks },
      { kind: 'dropped-records', key: STORAGE_KEYS.cards, count: 1 },
      { kind: 'dropped-records', key: STORAGE_KEYS.session, count: 1 },
    ])
  })
})

describe('malformed record dropping', () => {
  it('drops malformed deck records but keeps valid ones', () => {
    const storage = makeMemoryStorage()
    const good = makeDeck({ id: 'deck-good', name: 'Good' })
    const bad = { id: '', name: 'Bad', createdAt: NOW, updatedAt: NOW }
    const dupId = makeDeck({ id: 'deck-good', name: 'Other' })
    const dupName = makeDeck({ id: 'deck-3', name: '  GOOD  ' })
    storage.setItem(
      STORAGE_KEYS.decks,
      JSON.stringify([good, bad, dupId, dupName]),
    )

    const result = loadDecks(storage)
    expect(result.data).toEqual([good])
    expect(result.source).toBe('recovered')
    expect(result.issues).toEqual([
      { kind: 'dropped-records', key: STORAGE_KEYS.decks, count: 3 },
    ])
  })

  it('drops malformed cards (missing box, out-of-range box, dangling deckId, invalid cloze, inconsistent cloze group)', () => {
    const deckA = makeDeck({ id: 'deck-a', name: 'A' })
    const deckB = makeDeck({ id: 'deck-b', name: 'B' })
    const good = makeBasicCard({ id: 'good', deckId: 'deck-a' })
    const missingBox = {
      ...makeBasicCard({ id: 'missing-box', deckId: 'deck-a' }),
      box: undefined,
    }
    const badBox = {
      ...makeBasicCard({ id: 'bad-box', deckId: 'deck-a' }),
      box: 6,
    }
    const dangling = makeBasicCard({ id: 'dangling', deckId: 'nope' })

    const [clozeA] = makeClozeCards('deck-a')
    const invalidCloze = { ...clozeA, id: 'bad-cloze', question: 'tampered' }

    const [g1, g2] = makeClozeCards('deck-a')
    if (!g1 || !g2) throw new Error('expected cloze cards')

    const otherDeckCardResult = createClozeCards(
      'deck-b',
      'group-1',
      'The capital of [[Iran]] is [[Tehran]].',
      NOW,
      (() => {
        let n = 100
        return () => {
          n += 1
          return `cloze-x-${n}`
        }
      })(),
    )
    if (!otherDeckCardResult.ok) throw new Error('expected')
    const otherCard = otherDeckCardResult.cards[1]
    if (!otherCard) throw new Error('expected')
    const conflictingDeck = { ...otherCard, id: 'conflict-deck' }

    const storage = makeMemoryStorage()
    storage.setItem(
      STORAGE_KEYS.cards,
      JSON.stringify([
        good,
        missingBox,
        badBox,
        dangling,
        invalidCloze,
        g1,
        g2,
        conflictingDeck,
      ]),
    )

    const result = loadCards(storage, [deckA, deckB])
    expect(result.data.map((c) => c.id)).toEqual(['good', g1.id, g2.id])
    expect(result.source).toBe('recovered')
    expect(result.issues).toEqual([
      { kind: 'dropped-records', key: STORAGE_KEYS.cards, count: 5 },
    ])
  })
})

describe('session recovery', () => {
  it('returns null with no issues when stored session is JSON null', () => {
    const storage = makeMemoryStorage({ [STORAGE_KEYS.session]: 'null' })
    expect(loadSession(storage)).toEqual({
      data: null,
      source: 'stored',
      issues: [],
    })
  })

  it('recovers from corrupt session JSON without harming decks/cards', () => {
    const storage = makeMemoryStorage()
    const decks = [makeDeck()]
    const cards = [makeBasicCard()]
    saveDecks(decks, storage)
    saveCards(cards, storage)
    storage.setItem(STORAGE_KEYS.session, '{broken')

    const sessionResult = loadSession(storage, { decks, cards })
    expect(sessionResult).toEqual({
      data: null,
      source: 'recovered',
      issues: [{ kind: 'corrupt-json', key: STORAGE_KEYS.session }],
    })

    const app = loadAppStorage(storage)
    expect(app.decks).toEqual(decks)
    expect(app.cards).toEqual(cards)
    expect(app.session).toBeNull()
  })

  it('drops session with missing deck reference (dangling) without harming decks/cards', () => {
    const storage = makeMemoryStorage()
    const decks = [makeDeck({ id: 'deck-other', name: 'Other' })]
    const cards = [makeBasicCard({ id: 'card-1', deckId: 'deck-other' })]
    saveDecks(decks, storage)
    saveCards(cards, storage)
    saveSession(
      makeActiveSession({ deckId: 'missing-deck', queueCardIds: ['card-1'] }),
      storage,
    )

    const result = loadSession(storage, { decks, cards })
    expect(result).toEqual({
      data: null,
      source: 'recovered',
      issues: [{ kind: 'dropped-records', key: STORAGE_KEYS.session, count: 1 }],
    })

    const app = loadAppStorage(storage)
    expect(app.decks).toEqual(decks)
    expect(app.cards).toEqual(cards)
    expect(app.session).toBeNull()
  })

  it('drops session with missing queued card without harming decks/cards', () => {
    const storage = makeMemoryStorage()
    const decks = [makeDeck()]
    const cards = [makeBasicCard({ id: 'card-1' })]
    saveDecks(decks, storage)
    saveCards(cards, storage)
    saveSession(
      makeActiveSession({ queueCardIds: ['card-1', 'card-missing'] }),
      storage,
    )

    const result = loadSession(storage, { decks, cards })
    expect(result).toEqual({
      data: null,
      source: 'recovered',
      issues: [{ kind: 'dropped-records', key: STORAGE_KEYS.session, count: 1 }],
    })

    const app = loadAppStorage(storage)
    expect(app.decks).toEqual(decks)
    expect(app.cards).toEqual(cards)
    expect(app.session).toBeNull()
  })
})

describe('write failures', () => {
  it('maps QuotaExceededError to quota-exceeded', () => {
    const storage = makeMemoryStorage()
    const quotaError = new DOMException('Quota exceeded', 'QuotaExceededError')
    const failing: StorageLike = {
      getItem: storage.getItem.bind(storage),
      removeItem: () => {
        throw quotaError
      },
      setItem: () => {
        throw quotaError
      },
    }

    expect(saveDecks([makeDeck()], failing)).toEqual({
      ok: false,
      reason: 'quota-exceeded',
    })
    expect(saveCards([makeBasicCard()], failing)).toEqual({
      ok: false,
      reason: 'quota-exceeded',
    })
    expect(saveSession(makeActiveSession(), failing)).toEqual({
      ok: false,
      reason: 'quota-exceeded',
    })
    expect(saveSettings({ intervalUnit: 'day' }, failing)).toEqual({
      ok: false,
      reason: 'quota-exceeded',
    })
    expect(clearSession(failing)).toEqual({
      ok: false,
      reason: 'quota-exceeded',
    })
  })

  it('maps generic/security errors to storage-unavailable', () => {
    const storage = makeMemoryStorage()
    const failing: StorageLike = {
      getItem: storage.getItem.bind(storage),
      setItem: () => {
        throw new Error('security')
      },
      removeItem: () => {
        throw new Error('security')
      },
    }

    expect(saveDecks([makeDeck()], failing)).toEqual({
      ok: false,
      reason: 'storage-unavailable',
    })
    expect(saveCards([makeBasicCard()], failing)).toEqual({
      ok: false,
      reason: 'storage-unavailable',
    })
    expect(saveSession(makeActiveSession(), failing)).toEqual({
      ok: false,
      reason: 'storage-unavailable',
    })
    expect(saveSettings({ intervalUnit: 'day' }, failing)).toEqual({
      ok: false,
      reason: 'storage-unavailable',
    })
    expect(clearSession(failing)).toEqual({
      ok: false,
      reason: 'storage-unavailable',
    })
  })

  it('maps missing storage to storage-unavailable', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('blocked')
      },
    })
    try {
      expect(saveDecks([makeDeck()])).toEqual({
        ok: false,
        reason: 'storage-unavailable',
      })
      expect(saveCards([makeBasicCard()])).toEqual({
        ok: false,
        reason: 'storage-unavailable',
      })
      expect(saveSession(makeActiveSession())).toEqual({
        ok: false,
        reason: 'storage-unavailable',
      })
      expect(saveSettings({ intervalUnit: 'day' })).toEqual({
        ok: false,
        reason: 'storage-unavailable',
      })
      expect(clearSession()).toEqual({
        ok: false,
        reason: 'storage-unavailable',
      })
    } finally {
      if (original) {
        Object.defineProperty(globalThis, 'localStorage', original)
      } else {
        Reflect.deleteProperty(globalThis, 'localStorage')
      }
    }
  })
})