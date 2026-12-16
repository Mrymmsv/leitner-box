import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { serializeLeitnerExport } from '../domain/importExport'
import type { StorageLike } from '../storage/storage'
import { loadAppStorage } from '../storage/storage'
import type { IntervalUnit, ReviewOutcome, StudyMode } from '../types/leitner'
import { LeitnerContext } from './leitnerContext'
import type { LeitnerActions, LeitnerContextValue } from './leitnerContext'
import {
  applyAction,
  canRedoHistory,
  canUndoHistory,
  createEmptyHistory,
  createInitialState,
  getHistoryAfterAction,
  redoHistory,
  resetTimedCardOnReload,
  undoHistory,
} from './leitnerState'
import type {
  ActionResult,
  BasicCardContent,
  BasicCardInput,
  ClozeGroupInput,
  HistoryState,
  LeitnerAction,
  LeitnerState,
} from './leitnerState'
import { persistChanges, persistFullState } from './persistence'

interface LeitnerProviderProps {
  children: ReactNode
  /** Injectable for tests/stories; defaults to `globalThis.localStorage`. */
  storage?: StorageLike
}

let fallbackIdCounter = 0

function createDefaultId(): string {
  const cryptoApi: Crypto | undefined = globalThis.crypto
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID()
  }
  fallbackIdCounter += 1
  return `id-${Date.now().toString(36)}-${fallbackIdCounter.toString(36)}`
}

function createBootState(storage?: StorageLike): LeitnerState {
  const initial = createInitialState(loadAppStorage(storage))
  const refreshed = resetTimedCardOnReload(initial, Date.now())
  if (refreshed.session === initial.session) {
    return initial
  }

  const failure = persistChanges(initial, refreshed, storage)
  return failure === null ? refreshed : { ...refreshed, writeError: failure }
}

export function LeitnerProvider({ children, storage }: LeitnerProviderProps) {
  const [state, setState] = useState<LeitnerState>(() =>
    createBootState(storage),
  )
  const stateRef = useRef<LeitnerState>(state)
  const repairAttemptedRef = useRef(false)
  const historyRef = useRef<HistoryState>(createEmptyHistory())
  const [historyStatus, setHistoryStatus] = useState({
    canUndo: false,
    canRedo: false,
  })

  const commit = useCallback((next: LeitnerState): void => {
    stateRef.current = next
    setState(next)
  }, [])

  const syncHistoryStatus = useCallback(
    (history: HistoryState, present: LeitnerState): void => {
      setHistoryStatus({
        canUndo: canUndoHistory(history, present),
        canRedo: canRedoHistory(history, present),
      })
    },
    [],
  )

  /**
   * State lives in a ref (written only here) so a dispatch can compute, persist
   * and report its outcome synchronously without side effects inside a
   * `setState` updater, which React may invoke twice under StrictMode.
   */
  const dispatch = useCallback(
    (action: LeitnerAction): ActionResult => {
      const prev = stateRef.current
      const applied = applyAction(prev, action, {
        now: Date.now(),
        createId: createDefaultId,
      })

      if (applied.state === prev) {
        return applied.result
      }

      const nextHistory = applied.result.ok
        ? getHistoryAfterAction(historyRef.current, action, prev, applied.state)
        : historyRef.current
      historyRef.current = nextHistory

      const failure = persistChanges(prev, applied.state, storage)
      let next = applied.state

      if (failure) {
        next = { ...applied.state, writeError: failure }
      } else if (applied.state.writeError !== null) {
        next = { ...applied.state, writeError: null }
      }

      commit(next)
      syncHistoryStatus(nextHistory, next)
      return applied.result
    },
    [commit, storage, syncHistoryStatus],
  )

  const undo = useCallback((): void => {
    const prev = stateRef.current
    const step = undoHistory(historyRef.current, prev)
    if (step === null) {
      return
    }

    historyRef.current = step.history
    const failure = persistChanges(prev, step.present, storage)
    let next = step.present

    if (failure) {
      next = { ...step.present, writeError: failure }
    } else if (step.present.writeError !== null) {
      next = { ...step.present, writeError: null }
    }

    commit(next)
    syncHistoryStatus(step.history, next)
  }, [commit, storage, syncHistoryStatus])

  const redo = useCallback((): void => {
    const prev = stateRef.current
    const step = redoHistory(historyRef.current, prev)
    if (step === null) {
      return
    }

    historyRef.current = step.history
    const failure = persistChanges(prev, step.present, storage)
    let next = step.present

    if (failure) {
      next = { ...step.present, writeError: failure }
    } else if (step.present.writeError !== null) {
      next = { ...step.present, writeError: null }
    }

    commit(next)
    syncHistoryStatus(step.history, next)
  }, [commit, storage, syncHistoryStatus])

  useEffect(() => {
    if (repairAttemptedRef.current) {
      return
    }
    repairAttemptedRef.current = true

    const current = stateRef.current
    if (current.storageIssues.length === 0) {
      return
    }

    const failure = persistFullState(current, storage)
    if (!failure) {
      return
    }
    commit({ ...stateRef.current, writeError: failure })
  }, [commit, storage])

  const actions = useMemo<LeitnerActions>(() => {
    return {
      createDeck: (name: string) => dispatch({ type: 'decks/create', name }),
      renameDeck: (deckId: string, name: string) =>
        dispatch({ type: 'decks/rename', deckId, name }),
      deleteDeck: (deckId: string) => dispatch({ type: 'decks/delete', deckId }),

      createBasicCard: (input: BasicCardInput) =>
        dispatch({ type: 'cards/create-basic', ...input }),
      updateBasicCard: (cardId: string, content: BasicCardContent) =>
        dispatch({ type: 'cards/update-basic', cardId, ...content }),
      deleteCard: (cardId: string) => dispatch({ type: 'cards/delete', cardId }),

      createClozeGroup: (input: ClozeGroupInput) =>
        dispatch({
          type: 'cloze/create',
          deckId: input.deckId,
          template: input.template,
        }),
      editClozeGroup: (groupId: string, template: string) =>
        dispatch({ type: 'cloze/edit', groupId, template }),

      startSession: (deckId: string, mode: StudyMode) =>
        dispatch({ type: 'session/start', deckId, mode }),
      answerCurrentCard: (cardId: string, outcome: ReviewOutcome) =>
        dispatch({ type: 'session/answer', cardId, outcome }),
      endSessionEarly: () => dispatch({ type: 'session/end-early' }),
      clearSession: () => dispatch({ type: 'session/clear' }),

      setIntervalUnit: (unit: IntervalUnit) =>
        dispatch({ type: 'settings/set-interval-unit', unit }),
      exportBackupJson: () =>
        serializeLeitnerExport(
          stateRef.current.decks,
          stateRef.current.cards,
          Date.now(),
        ),
      importBackupJson: (rawText: string) =>
        dispatch({ type: 'backup/import', rawText }),

      undo,
      redo,

      dismissStorageIssues: () => {
        dispatch({ type: 'ui/dismiss-storage-issues' })
      },
      dismissWriteError: () => {
        dispatch({ type: 'ui/dismiss-write-error' })
      },
    }
  }, [dispatch, undo, redo])

  const value = useMemo<LeitnerContextValue>(
    () => ({
      state,
      actions,
      canUndo: historyStatus.canUndo,
      canRedo: historyStatus.canRedo,
    }),
    [state, actions, historyStatus.canUndo, historyStatus.canRedo],
  )

  return (
    <LeitnerContext.Provider value={value}>{children}</LeitnerContext.Provider>
  )
}
