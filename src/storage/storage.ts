import type {
  AppSettings,
  Deck,
  Flashcard,
  StorageIssue,
  StorageKey,
  StorageLoadResult,
  StorageWriteResult,
  StudySession,
} from '../types/leitner'
import {
  isAppSettings,
  isDeck,
  isFlashcard,
  isRecord,
  isStudySession,
  normalizeDeckName,
} from '../domain/importExport'
import { normalizeClozeText } from '../domain/cloze'

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export const STORAGE_KEYS = {
  decks: 'leitner_decks',
  cards: 'leitner_cards',
  session: 'leitner_session',
  settings: 'leitner_settings',
} as const

export function createDefaultSettings(): AppSettings {
  return { intervalUnit: 'day' }
}

function resolveStorage(storage?: StorageLike): StorageLike | null {
  if (storage) {
    return storage
  }

  try {
    const candidate = globalThis.localStorage
    if (!candidate) {
      return null
    }
    return candidate
  } catch {
    return null
  }
}

function readRaw(
  storage: StorageLike | null,
  key: StorageKey,
): string | null | 'unavailable' {
  if (!storage) {
    return 'unavailable'
  }
  try {
    return storage.getItem(key)
  } catch {
    return 'unavailable'
  }
}

function corruptIssue(key: StorageKey): StorageIssue {
  return { kind: 'corrupt-json', key }
}

function droppedIssue(key: StorageKey, count: number): StorageIssue {
  return { kind: 'dropped-records', key, count }
}

function parseJson(raw: string): unknown {
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed
  } catch {
    return undefined
  }
}

export function loadDecks(storage?: StorageLike): StorageLoadResult<Deck[]> {
  const resolved = resolveStorage(storage)
  const raw = readRaw(resolved, STORAGE_KEYS.decks)

  if (raw === 'unavailable' || raw === null) {
    return { data: [], source: 'default', issues: [] }
  }

  const parsed = parseJson(raw)
  if (parsed === undefined || !Array.isArray(parsed)) {
    return {
      data: [],
      source: 'recovered',
      issues: [corruptIssue(STORAGE_KEYS.decks)],
    }
  }

  const decks: Deck[] = []
  let dropped = 0
  const seenIds = new Set<string>()
  const seenNames = new Set<string>()

  for (const entry of parsed) {
    if (!isDeck(entry)) {
      dropped += 1
      continue
    }

    if (seenIds.has(entry.id)) {
      dropped += 1
      continue
    }

    const normalizedName = normalizeDeckName(entry.name)
    if (seenNames.has(normalizedName)) {
      dropped += 1
      continue
    }

    seenIds.add(entry.id)
    seenNames.add(normalizedName)
    decks.push({
      id: entry.id,
      name: entry.name,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    })
  }

  const issues: StorageIssue[] = []
  if (dropped > 0) {
    issues.push(droppedIssue(STORAGE_KEYS.decks, dropped))
  }

  return {
    data: decks,
    source: issues.length > 0 ? 'recovered' : 'stored',
    issues,
  }
}

export function loadCards(
  storage?: StorageLike,
  decks?: readonly Deck[],
): StorageLoadResult<Flashcard[]> {
  const resolved = resolveStorage(storage)
  const raw = readRaw(resolved, STORAGE_KEYS.cards)

  if (raw === 'unavailable' || raw === null) {
    return { data: [], source: 'default', issues: [] }
  }

  const parsed = parseJson(raw)
  if (parsed === undefined || !Array.isArray(parsed)) {
    return {
      data: [],
      source: 'recovered',
      issues: [corruptIssue(STORAGE_KEYS.cards)],
    }
  }

  const knownDeckIds = decks ? new Set(decks.map((deck) => deck.id)) : null
  const kept: Flashcard[] = []
  let dropped = 0
  const seenIds = new Set<string>()

  for (const entry of parsed) {
    if (!isFlashcard(entry)) {
      dropped += 1
      continue
    }

    if (seenIds.has(entry.id)) {
      dropped += 1
      continue
    }

    if (knownDeckIds !== null && !knownDeckIds.has(entry.deckId)) {
      dropped += 1
      continue
    }

    seenIds.add(entry.id)
    kept.push(cloneStoredCard(entry))
  }

  const groupAnchors = new Map<string, { deckId: string; template: string }>()
  const groupKeys = new Map<string, Set<string>>()
  const finalCards: Flashcard[] = []

  for (const card of kept) {
    if (card.kind !== 'cloze') {
      finalCards.push(card)
      continue
    }

    const anchor = groupAnchors.get(card.clozeGroupId)
    if (!anchor) {
      groupAnchors.set(card.clozeGroupId, {
        deckId: card.deckId,
        template: card.clozeTemplate,
      })
      groupKeys.set(card.clozeGroupId, new Set<string>())
    } else if (
      card.deckId !== anchor.deckId ||
      card.clozeTemplate !== anchor.template
    ) {
      dropped += 1
      continue
    }

    const keys = groupKeys.get(card.clozeGroupId)
    if (!keys) {
      dropped += 1
      continue
    }

    const key = `${normalizeClozeText(card.clozeAnswer)}\0${card.clozeOccurrence}`
    if (keys.has(key)) {
      dropped += 1
      continue
    }

    keys.add(key)
    finalCards.push(card)
  }

  const issues: StorageIssue[] = []
  if (dropped > 0) {
    issues.push(droppedIssue(STORAGE_KEYS.cards, dropped))
  }

  return {
    data: finalCards,
    source: issues.length > 0 ? 'recovered' : 'stored',
    issues,
  }
}

function cloneStoredCard(card: Flashcard): Flashcard {
  if (card.kind === 'basic') {
    return {
      id: card.id,
      deckId: card.deckId,
      question: card.question,
      answer: card.answer,
      box: card.box,
      nextReviewAt: card.nextReviewAt,
      createdAt: card.createdAt,
      updatedAt: card.updatedAt,
      kind: 'basic',
    }
  }

  return {
    id: card.id,
    deckId: card.deckId,
    question: card.question,
    answer: card.answer,
    box: card.box,
    nextReviewAt: card.nextReviewAt,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
    kind: 'cloze',
    clozeGroupId: card.clozeGroupId,
    clozeTemplate: card.clozeTemplate,
    clozeAnswer: card.clozeAnswer,
    clozeOccurrence: card.clozeOccurrence,
  }
}

export function loadSession(
  storage?: StorageLike,
  context?: { decks: readonly Deck[]; cards: readonly Flashcard[] },
): StorageLoadResult<StudySession | null> {
  const resolved = resolveStorage(storage)
  const raw = readRaw(resolved, STORAGE_KEYS.session)

  if (raw === 'unavailable' || raw === null) {
    return { data: null, source: 'default', issues: [] }
  }

  const parsed = parseJson(raw)
  if (parsed === undefined) {
    return {
      data: null,
      source: 'recovered',
      issues: [corruptIssue(STORAGE_KEYS.session)],
    }
  }

  if (parsed === null) {
    return { data: null, source: 'stored', issues: [] }
  }

  if (!isStudySession(parsed)) {
    return {
      data: null,
      source: 'recovered',
      issues: [corruptIssue(STORAGE_KEYS.session)],
    }
  }

  if (context) {
    const deckIds = new Set(context.decks.map((deck) => deck.id))
    const cardsById = new Map(context.cards.map((card) => [card.id, card]))

    if (!deckIds.has(parsed.deckId)) {
      return {
        data: null,
        source: 'recovered',
        issues: [droppedIssue(STORAGE_KEYS.session, 1)],
      }
    }

    let invalidRef = false
    for (const cardId of parsed.queueCardIds) {
      const card = cardsById.get(cardId)
      if (!card || card.deckId !== parsed.deckId) {
        invalidRef = true
        break
      }
    }

    if (invalidRef) {
      return {
        data: null,
        source: 'recovered',
        issues: [droppedIssue(STORAGE_KEYS.session, 1)],
      }
    }
  }

  return {
    data: cloneSession(parsed),
    source: 'stored',
    issues: [],
  }
}

function cloneSession(session: StudySession): StudySession {
  const base = {
    id: session.id,
    deckId: session.deckId,
    mode: session.mode,
    queueCardIds: [...session.queueCardIds],
    answers: session.answers.map((answer) => ({
      cardId: answer.cardId,
      outcome: answer.outcome,
      answeredAt: answer.answeredAt,
      boxBefore: answer.boxBefore,
      boxAfter: answer.boxAfter,
      nextReviewAtBefore: answer.nextReviewAtBefore,
      nextReviewAtAfter: answer.nextReviewAtAfter,
    })),
    startedAt: session.startedAt,
  }

  if (session.status === 'finished') {
    return {
      ...base,
      status: 'finished',
      endedAt: session.endedAt,
      finishedReason: session.finishedReason,
    }
  }

  return {
    ...base,
    status: 'active',
  }
}

export function loadSettings(
  storage?: StorageLike,
): StorageLoadResult<AppSettings> {
  const resolved = resolveStorage(storage)
  const raw = readRaw(resolved, STORAGE_KEYS.settings)

  if (raw === 'unavailable' || raw === null) {
    return { data: createDefaultSettings(), source: 'default', issues: [] }
  }

  const parsed = parseJson(raw)
  if (parsed === undefined || !isAppSettings(parsed)) {
    return {
      data: createDefaultSettings(),
      source: 'recovered',
      issues: [corruptIssue(STORAGE_KEYS.settings)],
    }
  }

  return {
    data: { intervalUnit: parsed.intervalUnit },
    source: 'stored',
    issues: [],
  }
}

export function loadAppStorage(storage?: StorageLike): {
  decks: Deck[]
  cards: Flashcard[]
  session: StudySession | null
  settings: AppSettings
  issues: StorageIssue[]
} {
  const decksResult = loadDecks(storage)
  const cardsResult = loadCards(storage, decksResult.data)
  const settingsResult = loadSettings(storage)
  const sessionResult = loadSession(storage, {
    decks: decksResult.data,
    cards: cardsResult.data,
  })

  return {
    decks: decksResult.data,
    cards: cardsResult.data,
    session: sessionResult.data,
    settings: settingsResult.data,
    issues: [
      ...decksResult.issues,
      ...cardsResult.issues,
      ...settingsResult.issues,
      ...sessionResult.issues,
    ],
  }
}

function isQuotaError(error: unknown): boolean {
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) {
    return (
      error.name === 'QuotaExceededError' ||
      error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      error.code === 22 ||
      error.code === 1014
    )
  }

  if (isRecord(error)) {
    const name = error.name
    const code = error.code
    return (
      name === 'QuotaExceededError' ||
      name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      code === 22 ||
      code === 1014
    )
  }

  return false
}

function writeValue(
  key: StorageKey,
  value: unknown,
  storage?: StorageLike,
): StorageWriteResult {
  const resolved = resolveStorage(storage)
  if (!resolved) {
    return { ok: false, reason: 'storage-unavailable' }
  }

  try {
    resolved.setItem(key, JSON.stringify(value))
    return { ok: true }
  } catch (error) {
    if (isQuotaError(error)) {
      return { ok: false, reason: 'quota-exceeded' }
    }
    return { ok: false, reason: 'storage-unavailable' }
  }
}

export function saveDecks(
  decks: readonly Deck[],
  storage?: StorageLike,
): StorageWriteResult {
  return writeValue(
    STORAGE_KEYS.decks,
    decks.map((deck) => ({
      id: deck.id,
      name: deck.name,
      createdAt: deck.createdAt,
      updatedAt: deck.updatedAt,
    })),
    storage,
  )
}

export function saveCards(
  cards: readonly Flashcard[],
  storage?: StorageLike,
): StorageWriteResult {
  return writeValue(STORAGE_KEYS.cards, cards.map(cloneStoredCard), storage)
}

export function saveSession(
  session: StudySession,
  storage?: StorageLike,
): StorageWriteResult {
  return writeValue(STORAGE_KEYS.session, cloneSession(session), storage)
}

export function saveSettings(
  settings: AppSettings,
  storage?: StorageLike,
): StorageWriteResult {
  return writeValue(
    STORAGE_KEYS.settings,
    { intervalUnit: settings.intervalUnit },
    storage,
  )
}

export function clearSession(storage?: StorageLike): StorageWriteResult {
  const resolved = resolveStorage(storage)
  if (!resolved) {
    return { ok: false, reason: 'storage-unavailable' }
  }

  try {
    resolved.removeItem(STORAGE_KEYS.session)
    return { ok: true }
  } catch (error) {
    if (isQuotaError(error)) {
      return { ok: false, reason: 'quota-exceeded' }
    }
    return { ok: false, reason: 'storage-unavailable' }
  }
}