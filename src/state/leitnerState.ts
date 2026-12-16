import {
  createClozeCards,
  deleteClozeCardFromGroup,
  syncClozeGroupOnEdit,
} from '../domain/cloze'
import { normalizeDeckName, parseLeitnerImport } from '../domain/importExport'
import {
  TIMED_CARD_DURATION_MS,
  getDeckSummaries,
  getDueSummary,
  isCardDue,
} from '../domain/leitner'
import {
  endStudySessionEarly,
  getCurrentCardId,
  getSessionSummary,
  recordSessionAnswer,
  startStudySession,
} from '../domain/session'
import type {
  SessionTransitionError,
  StudySessionSummary,
} from '../domain/session'
import type {
  ActiveStudySession,
  AppSettings,
  BasicFlashcard,
  BoxNumber,
  ClozeFlashcard,
  ClozeParseErrorCode,
  Deck,
  DeckSummary,
  DurationMs,
  EpochMs,
  FinishedStudySession,
  Flashcard,
  ImportIssue,
  IntervalUnit,
  ReviewOutcome,
  SessionAnswer,
  StorageIssue,
  StudyMode,
  StudySession,
} from '../types/leitner'

/** Mirrors the failure reasons produced by `src/storage/storage.ts`. */
export type StorageWriteFailure = 'quota-exceeded' | 'storage-unavailable'

export type ClozeParseError = ClozeParseErrorCode

export type StateErrorCode =
  | 'deck-name-empty'
  | 'deck-name-duplicate'
  | 'deck-not-found'
  | 'card-not-found'
  | 'card-kind-mismatch'
  | 'card-fields-empty'
  | 'cloze-parse-failed'
  | 'cloze-group-not-found'
  | 'no-due-cards'
  | 'session-already-active'
  | 'session-not-active'
  | 'stale-card'
  | 'timeout-not-allowed'
  | 'import-invalid'

export interface LeitnerState {
  decks: Deck[]
  cards: Flashcard[]
  session: StudySession | null
  settings: AppSettings
  storageIssues: readonly StorageIssue[]
  writeError: StorageWriteFailure | null
}

export type ActionResult =
  | { ok: true }
  | {
      ok: false
      error: StateErrorCode
      issues?: readonly ImportIssue[]
      clozeError?: ClozeParseError
    }

/** Injected by the provider so `applyAction` stays pure and testable. */
export interface LeitnerActionContext {
  now: EpochMs
  createId: () => string
}

export interface AppliedAction {
  state: LeitnerState
  result: ActionResult
}

export interface LoadedAppStorage {
  decks: Deck[]
  cards: Flashcard[]
  session: StudySession | null
  settings: AppSettings
  issues: readonly StorageIssue[]
}

export function createInitialState(loaded: LoadedAppStorage): LeitnerState {
  return {
    decks: loaded.decks,
    cards: loaded.cards,
    session: loaded.session,
    settings: loaded.settings,
    storageIssues: loaded.issues,
    writeError: null,
  }
}

/**
 * In-memory undo/redo for normal-study answers only. Snapshots deliberately
 * exclude transient banner/write state and are never persisted, so a reload
 * clears them automatically.
 */
export const HISTORY_LIMIT = 50

export interface HistorySnapshot {
  decks: readonly Deck[]
  cards: readonly Flashcard[]
  session: StudySession | null
  settings: AppSettings
}

export interface HistoryState {
  past: readonly HistorySnapshot[]
  future: readonly HistorySnapshot[]
}

export interface HistoryStep {
  history: HistoryState
  present: LeitnerState
}

export function createEmptyHistory(): HistoryState {
  return { past: [], future: [] }
}

function cloneStudySession(
  session: StudySession | null,
): StudySession | null {
  if (session === null) {
    return null
  }

  if (session.status === 'active') {
    const active: ActiveStudySession = {
      ...session,
      queueCardIds: [...session.queueCardIds],
      answers: [...session.answers],
    }
    return active
  }

  const finished: FinishedStudySession = {
    ...session,
    queueCardIds: [...session.queueCardIds],
    answers: [...session.answers],
  }
  return finished
}

export function createHistorySnapshot(state: LeitnerState): HistorySnapshot {
  return {
    decks: [...state.decks],
    cards: [...state.cards],
    session: cloneStudySession(state.session),
    settings: { ...state.settings },
  }
}

export function restoreHistorySnapshot(
  present: LeitnerState,
  snapshot: HistorySnapshot,
): LeitnerState {
  return {
    ...present,
    decks: [...snapshot.decks],
    cards: [...snapshot.cards],
    session: cloneStudySession(snapshot.session),
    settings: { ...snapshot.settings },
  }
}

function isActiveNormalSession(session: StudySession | null): boolean {
  return (
    session !== null && session.status === 'active' && session.mode === 'normal'
  )
}

export function canUndoHistory(
  history: HistoryState,
  present: LeitnerState,
): boolean {
  return isActiveNormalSession(present.session) && history.past.length > 0
}

export function canRedoHistory(
  history: HistoryState,
  present: LeitnerState,
): boolean {
  return isActiveNormalSession(present.session) && history.future.length > 0
}

function isHistoryNeutralAction(action: LeitnerAction): boolean {
  return (
    action.type === 'ui/dismiss-storage-issues' ||
    action.type === 'ui/dismiss-write-error'
  )
}

function appendCapped(
  entries: readonly HistorySnapshot[],
  snapshot: HistorySnapshot,
): HistorySnapshot[] {
  const next = [...entries, snapshot]
  return next.length > HISTORY_LIMIT
    ? next.slice(next.length - HISTORY_LIMIT)
    : next
}

/**
 * Applies PRD §4 history rules: only successful, state-changing normal answers
 * push; every other data change clears; banners and no-ops are neutral.
 */
export function getHistoryAfterAction(
  history: HistoryState,
  action: LeitnerAction,
  prevPresent: LeitnerState,
  nextPresent: LeitnerState,
): HistoryState {
  if (isHistoryNeutralAction(action) || nextPresent === prevPresent) {
    return history
  }

  if (
    action.type === 'session/answer' &&
    isActiveNormalSession(prevPresent.session) &&
    isActiveNormalSession(nextPresent.session)
  ) {
    return {
      past: appendCapped(history.past, createHistorySnapshot(prevPresent)),
      future: [],
    }
  }

  return createEmptyHistory()
}

export function undoHistory(
  history: HistoryState,
  present: LeitnerState,
): HistoryStep | null {
  if (!isActiveNormalSession(present.session)) {
    return null
  }

  const snapshot = history.past[history.past.length - 1]
  if (snapshot === undefined) {
    return null
  }

  return {
    history: {
      past: history.past.slice(0, -1),
      future: appendCapped(history.future, createHistorySnapshot(present)),
    },
    present: restoreHistorySnapshot(present, snapshot),
  }
}

export function redoHistory(
  history: HistoryState,
  present: LeitnerState,
): HistoryStep | null {
  if (!isActiveNormalSession(present.session)) {
    return null
  }

  const snapshot = history.future[0]
  if (snapshot === undefined) {
    return null
  }

  return {
    history: {
      past: appendCapped(history.past, createHistorySnapshot(present)),
      future: history.future.slice(1),
    },
    present: restoreHistorySnapshot(present, snapshot),
  }
}

export interface BasicCardInput {
  deckId: string
  question: string
  answer: string
}

export interface BasicCardContent {
  question: string
  answer: string
}

export interface ClozeGroupInput {
  deckId: string
  template: string
}

export type LeitnerAction =
  | { type: 'decks/create'; name: string }
  | { type: 'decks/rename'; deckId: string; name: string }
  | { type: 'decks/delete'; deckId: string }
  | { type: 'cards/create-basic'; deckId: string; question: string; answer: string }
  | { type: 'cards/update-basic'; cardId: string; question: string; answer: string }
  | { type: 'cards/delete'; cardId: string }
  | { type: 'cloze/create'; deckId: string; template: string }
  | { type: 'cloze/edit'; groupId: string; template: string }
  | { type: 'session/start'; deckId: string; mode: StudyMode }
  | { type: 'session/answer'; cardId: string; outcome: ReviewOutcome }
  | { type: 'session/end-early' }
  | { type: 'session/clear' }
  | { type: 'settings/set-interval-unit'; unit: IntervalUnit }
  | { type: 'backup/import'; rawText: string }
  | { type: 'ui/dismiss-storage-issues' }
  | { type: 'ui/dismiss-write-error' }

const SESSION_ERROR_BY_CODE: Record<SessionTransitionError, StateErrorCode> = {
  'timeout-not-allowed': 'timeout-not-allowed',
  'stale-card': 'stale-card',
  'card-not-found': 'card-not-found',
}

function assertNever(value: never): never {
  throw new Error(`Unhandled Leitner action: ${String(value)}`)
}

function getClozeGroupCards(
  cards: readonly Flashcard[],
  groupId: string,
): ClozeFlashcard[] {
  return cards.filter(
    (card): card is ClozeFlashcard =>
      card.kind === 'cloze' && card.clozeGroupId === groupId,
  )
}

function replaceClozeGroup(
  cards: readonly Flashcard[],
  groupId: string,
  replacements: readonly Flashcard[],
): Flashcard[] {
  const next: Flashcard[] = []
  let inserted = false

  for (const card of cards) {
    if (card.kind === 'cloze' && card.clozeGroupId === groupId) {
      if (!inserted) {
        next.push(...replacements)
        inserted = true
      }
      continue
    }
    next.push(card)
  }

  return next
}

function findDeckNameConflict(
  decks: readonly Deck[],
  normalizedName: string,
  ignoredDeckId: string | null,
): boolean {
  return decks.some(
    (deck) =>
      deck.id !== ignoredDeckId &&
      normalizeDeckName(deck.name) === normalizedName,
  )
}

export function applyAction(
  state: LeitnerState,
  action: LeitnerAction,
  context: LeitnerActionContext,
): AppliedAction {
  const succeed = (next: LeitnerState): AppliedAction => ({
    state: next,
    result: { ok: true },
  })
  const fail = (
    error: StateErrorCode,
    extra?: { issues?: readonly ImportIssue[]; clozeError?: ClozeParseError },
  ): AppliedAction => ({
    state,
    result: extra ? { ok: false, error, ...extra } : { ok: false, error },
  })

  switch (action.type) {
    case 'decks/create': {
      const name = action.name.trim()
      if (name.length === 0) {
        return fail('deck-name-empty')
      }
      const normalizedName = normalizeDeckName(name)
      if (findDeckNameConflict(state.decks, normalizedName, null)) {
        return fail('deck-name-duplicate')
      }
      const deck: Deck = {
        id: context.createId(),
        name,
        createdAt: context.now,
        updatedAt: context.now,
      }
      return succeed({ ...state, decks: [...state.decks, deck] })
    }

    case 'decks/rename': {
      const target = state.decks.find((deck) => deck.id === action.deckId)
      if (!target) {
        return fail('deck-not-found')
      }
      const name = action.name.trim()
      if (name.length === 0) {
        return fail('deck-name-empty')
      }
      const normalizedName = normalizeDeckName(name)
      if (findDeckNameConflict(state.decks, normalizedName, target.id)) {
        return fail('deck-name-duplicate')
      }
      if (target.name === name) {
        return succeed(state)
      }
      const decks = state.decks.map((deck) =>
        deck.id === target.id
          ? { ...deck, name, updatedAt: context.now }
          : deck,
      )
      return succeed({ ...state, decks })
    }

    case 'decks/delete': {
      const exists = state.decks.some((deck) => deck.id === action.deckId)
      if (!exists) {
        return fail('deck-not-found')
      }
      const decks = state.decks.filter((deck) => deck.id !== action.deckId)
      const cards = state.cards.filter((card) => card.deckId !== action.deckId)
      const session = reconcileSessionWithCards(
        state.session,
        decks,
        cards,
        context.now,
      )
      return succeed({ ...state, decks, cards, session })
    }

    case 'cards/create-basic': {
      const question = action.question.trim()
      const answer = action.answer.trim()
      if (question.length === 0 || answer.length === 0) {
        return fail('card-fields-empty')
      }
      const deckExists = state.decks.some((deck) => deck.id === action.deckId)
      if (!deckExists) {
        return fail('deck-not-found')
      }
      const card: BasicFlashcard = {
        id: context.createId(),
        deckId: action.deckId,
        kind: 'basic',
        question,
        answer,
        box: 1,
        nextReviewAt: context.now,
        createdAt: context.now,
        updatedAt: context.now,
      }
      return succeed({ ...state, cards: [...state.cards, card] })
    }

    case 'cards/update-basic': {
      const target = state.cards.find((card) => card.id === action.cardId)
      if (!target) {
        return fail('card-not-found')
      }
      if (target.kind !== 'basic') {
        return fail('card-kind-mismatch')
      }
      const question = action.question.trim()
      const answer = action.answer.trim()
      if (question.length === 0 || answer.length === 0) {
        return fail('card-fields-empty')
      }
      const updated: BasicFlashcard = {
        ...target,
        question,
        answer,
        updatedAt: context.now,
      }
      const cards = state.cards.map((card) =>
        card.id === updated.id ? updated : card,
      )
      return succeed({ ...state, cards })
    }

    case 'cards/delete': {
      const target = state.cards.find((card) => card.id === action.cardId)
      if (!target) {
        return fail('card-not-found')
      }

      let cards: Flashcard[]
      if (target.kind === 'basic') {
        cards = state.cards.filter((card) => card.id !== target.id)
      } else {
        const groupCards = getClozeGroupCards(state.cards, target.clozeGroupId)
        const updatedGroup = deleteClozeCardFromGroup(
          groupCards,
          target.id,
          context.now,
        )
        cards =
          updatedGroup.length === groupCards.length
            ? state.cards.filter((card) => card.id !== target.id)
            : replaceClozeGroup(state.cards, target.clozeGroupId, updatedGroup)
      }

      const session = reconcileSessionWithCards(
        state.session,
        state.decks,
        cards,
        context.now,
      )
      return succeed({ ...state, cards, session })
    }

    case 'cloze/create': {
      const deckExists = state.decks.some((deck) => deck.id === action.deckId)
      if (!deckExists) {
        return fail('deck-not-found')
      }
      const created = createClozeCards(
        action.deckId,
        context.createId(),
        action.template,
        context.now,
        context.createId,
      )
      if (!created.ok) {
        return fail('cloze-parse-failed', { clozeError: created.error })
      }
      return succeed({ ...state, cards: [...state.cards, ...created.cards] })
    }

    case 'cloze/edit': {
      const groupCards = getClozeGroupCards(state.cards, action.groupId)
      if (groupCards.length === 0) {
        return fail('cloze-group-not-found')
      }
      const synced = syncClozeGroupOnEdit(
        groupCards,
        action.template,
        context.now,
        context.createId,
      )
      if (!synced.ok) {
        return fail('cloze-parse-failed', { clozeError: synced.error })
      }
      const cards = replaceClozeGroup(
        state.cards,
        action.groupId,
        synced.cards,
      )
      const session = reconcileSessionWithCards(
        state.session,
        state.decks,
        cards,
        context.now,
      )
      return succeed({ ...state, cards, session })
    }

    case 'session/start': {
      if (state.session?.status === 'active') {
        return fail('session-already-active')
      }
      const deckExists = state.decks.some((deck) => deck.id === action.deckId)
      if (!deckExists) {
        return fail('deck-not-found')
      }
      const session = startStudySession(
        action.deckId,
        state.cards,
        action.mode,
        context.now,
        context.createId(),
      )
      if (!session) {
        return fail('no-due-cards')
      }
      return succeed({ ...state, session })
    }

    case 'session/answer': {
      const session = state.session
      if (!session || session.status !== 'active') {
        return fail('session-not-active')
      }
      const answered = recordSessionAnswer(
        session,
        state.cards,
        action.cardId,
        action.outcome,
        state.settings.intervalUnit,
        context.now,
      )
      if (!answered.ok) {
        return fail(SESSION_ERROR_BY_CODE[answered.error])
      }
      return succeed({
        ...state,
        cards: answered.cards,
        session: answered.session,
      })
    }

    case 'session/end-early': {
      const session = state.session
      if (!session || session.status !== 'active') {
        return fail('session-not-active')
      }
      return succeed({
        ...state,
        session: endStudySessionEarly(session, context.now),
      })
    }

    case 'session/clear': {
      if (state.session === null) {
        return succeed(state)
      }
      return succeed({ ...state, session: null })
    }

    case 'settings/set-interval-unit': {
      if (state.settings.intervalUnit === action.unit) {
        return succeed(state)
      }
      return succeed({
        ...state,
        settings: { intervalUnit: action.unit },
      })
    }

    case 'backup/import': {
      const parsed = parseLeitnerImport(action.rawText)
      if (!parsed.ok) {
        return fail('import-invalid', { issues: parsed.issues })
      }
      return succeed({
        ...state,
        decks: parsed.data.decks,
        cards: parsed.data.cards,
        session: null,
      })
    }

    case 'ui/dismiss-storage-issues': {
      if (state.storageIssues.length === 0) {
        return succeed(state)
      }
      return succeed({ ...state, storageIssues: [] })
    }

    case 'ui/dismiss-write-error': {
      if (state.writeError === null) {
        return succeed(state)
      }
      return succeed({ ...state, writeError: null })
    }

    default: {
      return assertNever(action)
    }
  }
}

/**
 * Keeps a persisted session consistent after cards disappear or change deck.
 *
 * - Deck missing -> `null` (the provider then removes the stored session).
 * - Finished session that references a removed card -> `null`.
 * - Active session -> drop removed ids together with their matching answers
 *   (the answered-prefix invariant from `session.ts` is preserved), then either
 *   stay active, finish as completed, or clear when nothing is left.
 */
export function reconcileSessionWithCards(
  session: StudySession | null,
  decks: readonly Deck[],
  cards: readonly Flashcard[],
  now: EpochMs,
): StudySession | null {
  if (!session) {
    return null
  }

  const deckExists = decks.some((deck) => deck.id === session.deckId)
  if (!deckExists) {
    return null
  }

  const deckCardIds = new Set<string>()
  for (const card of cards) {
    if (card.deckId === session.deckId) {
      deckCardIds.add(card.id)
    }
  }

  const hasMissingCard = session.queueCardIds.some(
    (cardId) => !deckCardIds.has(cardId),
  )
  if (!hasMissingCard) {
    return session
  }

  if (session.status === 'finished') {
    return null
  }

  const queueCardIds: string[] = []
  const answers: SessionAnswer[] = []

  for (const [index, cardId] of session.queueCardIds.entries()) {
    if (!deckCardIds.has(cardId)) {
      continue
    }
    queueCardIds.push(cardId)
    const answer = session.answers[index]
    if (answer) {
      answers.push(answer)
    }
  }

  if (queueCardIds.length === 0) {
    return null
  }

  if (answers.length === queueCardIds.length) {
    const finished: FinishedStudySession = {
      ...session,
      queueCardIds,
      answers,
      status: 'finished',
      endedAt: now,
      finishedReason: 'completed',
    }
    return finished
  }

  const active: ActiveStudySession = {
    ...session,
    queueCardIds,
    answers,
  }
  return active
}

/**
 * Gives the current timed card a fresh 15-second window on initial boot.
 * The deadline is derived from the last answer timestamp (or session start),
 * so the anchor is refreshed without changing the queue, answers count, or
 * normal sessions. Tab switches still use the persisted absolute deadline.
 */
export function resetTimedCardOnReload(
  state: LeitnerState,
  now: EpochMs,
): LeitnerState {
  const session = state.session
  if (
    session === null ||
    session.status !== 'active' ||
    session.mode !== 'timed'
  ) {
    return state
  }

  const currentCardId = getCurrentCardId(session)
  if (currentCardId === null) {
    return state
  }

  const answers = session.answers
  if (answers.length === 0) {
    if (session.startedAt === now) {
      return state
    }
    return {
      ...state,
      session: { ...session, startedAt: now },
    }
  }

  const lastIndex = answers.length - 1
  const lastAnswer = answers[lastIndex]
  if (lastAnswer === undefined || lastAnswer.answeredAt === now) {
    return state
  }

  const nextAnswers = answers.map((answer, index) =>
    index === lastIndex ? { ...answer, answeredAt: now } : answer,
  )
  return {
    ...state,
    session: { ...session, answers: nextAnswers },
  }
}

/**
 * Absolute deadline of the current card in a timed session, derived from the
 * last recorded answer (or session start). Persisting timestamps instead of a
 * countdown keeps the timer accurate across reloads and background tabs.
 */
export function getTimedDeadlineMs(
  session: StudySession | null,
): EpochMs | null {
  if (!session || session.status !== 'active' || session.mode !== 'timed') {
    return null
  }

  const lastAnswer = session.answers[session.answers.length - 1]
  const startedAt = lastAnswer ? lastAnswer.answeredAt : session.startedAt
  return startedAt + TIMED_CARD_DURATION_MS
}

export function getRemainingMs(
  session: StudySession | null,
  now: EpochMs,
): DurationMs | null {
  const deadlineMs = getTimedDeadlineMs(session)
  if (deadlineMs === null) {
    return null
  }
  return Math.max(0, deadlineMs - now)
}

export function selectDeckSummaries(
  state: LeitnerState,
  now: EpochMs,
): DeckSummary[] {
  return getDeckSummaries(state.decks, state.cards, now)
}

export function selectDeckSummary(
  state: LeitnerState,
  deckId: string,
  now: EpochMs,
): DeckSummary | null {
  const deck = state.decks.find((candidate) => candidate.id === deckId)
  if (!deck) {
    return null
  }

  const deckCards = state.cards.filter((card) => card.deckId === deckId)
  const dueSummary = getDueSummary(deckCards, now)

  return {
    deck,
    totalCards: deckCards.length,
    dueCards: dueSummary.dueCards.length,
    nextDueAt: dueSummary.nextDueAt,
  }
}

export function selectDeck(
  state: LeitnerState,
  deckId: string,
): Deck | null {
  return state.decks.find((deck) => deck.id === deckId) ?? null
}

export function selectDeckCards(
  state: LeitnerState,
  deckId: string,
): Flashcard[] {
  return state.cards.filter((card) => card.deckId === deckId)
}

export function selectCurrentCardId(state: LeitnerState): string | null {
  const session = state.session
  if (!session || session.status !== 'active') {
    return null
  }
  return getCurrentCardId(session)
}

export function selectCurrentCard(state: LeitnerState): Flashcard | null {
  const cardId = selectCurrentCardId(state)
  if (cardId === null) {
    return null
  }
  return state.cards.find((card) => card.id === cardId) ?? null
}

export function selectSessionSummary(
  state: LeitnerState,
): StudySessionSummary | null {
  return state.session ? getSessionSummary(state.session) : null
}

export function selectDueCount(state: LeitnerState, now: EpochMs): number {
  return getDueSummary(state.cards, now).dueCards.length
}

export interface CardStats {
  total: number
  due: number
  basic: number
  cloze: number
  byBox: Record<BoxNumber, number>
}

export function selectCardStats(
  state: LeitnerState,
  now: EpochMs,
): CardStats {
  const byBox: Record<BoxNumber, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  let basic = 0
  let cloze = 0
  let due = 0

  for (const card of state.cards) {
    byBox[card.box] += 1
    if (card.kind === 'basic') {
      basic += 1
    } else {
      cloze += 1
    }
    if (isCardDue(card, now)) {
      due += 1
    }
  }

  return { total: state.cards.length, due, basic, cloze, byBox }
}
