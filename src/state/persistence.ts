import type { StorageLike } from '../storage/storage'
import {
  clearSession,
  saveCards,
  saveDecks,
  saveSession,
  saveSettings,
} from '../storage/storage'
import type { StorageWriteResult } from '../types/leitner'
import type { LeitnerState, StorageWriteFailure } from './leitnerState'

function collectFailure(
  failures: StorageWriteFailure[],
  result: StorageWriteResult,
): void {
  if (!result.ok) {
    failures.push(result.reason)
  }
}

/**
 * Writes every slice of `state`, replacing the session key with a real removal
 * when the session is `null`. Used to repair recovered/corrupt storage on load.
 */
export function persistFullState(
  state: LeitnerState,
  storage?: StorageLike,
): StorageWriteFailure | null {
  const failures: StorageWriteFailure[] = []

  collectFailure(failures, saveDecks(state.decks, storage))
  collectFailure(failures, saveCards(state.cards, storage))
  if (state.session) {
    collectFailure(failures, saveSession(state.session, storage))
  } else {
    collectFailure(failures, clearSession(storage))
  }
  collectFailure(failures, saveSettings(state.settings, storage))

  return failures[0] ?? null
}

/**
 * Persists only the slices whose references changed between `prev` and `next`.
 * Never throws: storage failures are reported as a value so the provider can
 * keep the optimistic state and surface a banner.
 */
export function persistChanges(
  prev: LeitnerState,
  next: LeitnerState,
  storage?: StorageLike,
): StorageWriteFailure | null {
  const failures: StorageWriteFailure[] = []

  if (prev.decks !== next.decks) {
    collectFailure(failures, saveDecks(next.decks, storage))
  }

  if (prev.cards !== next.cards) {
    collectFailure(failures, saveCards(next.cards, storage))
  }

  if (prev.session !== next.session) {
    if (next.session) {
      collectFailure(failures, saveSession(next.session, storage))
    } else {
      collectFailure(failures, clearSession(storage))
    }
  }

  if (prev.settings !== next.settings) {
    collectFailure(failures, saveSettings(next.settings, storage))
  }

  return failures[0] ?? null
}
