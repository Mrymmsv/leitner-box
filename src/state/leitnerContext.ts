import { createContext, useContext } from 'react'
import type {
  IntervalUnit,
  ReviewOutcome,
  StudyMode,
} from '../types/leitner'
import type {
  ActionResult,
  BasicCardContent,
  BasicCardInput,
  ClozeGroupInput,
  LeitnerState,
} from './leitnerState'

export interface LeitnerActions {
  createDeck(name: string): ActionResult
  renameDeck(deckId: string, name: string): ActionResult
  deleteDeck(deckId: string): ActionResult

  createBasicCard(input: BasicCardInput): ActionResult
  updateBasicCard(cardId: string, content: BasicCardContent): ActionResult
  deleteCard(cardId: string): ActionResult

  createClozeGroup(input: ClozeGroupInput): ActionResult
  editClozeGroup(groupId: string, template: string): ActionResult

  startSession(deckId: string, mode: StudyMode): ActionResult
  answerCurrentCard(cardId: string, outcome: ReviewOutcome): ActionResult
  endSessionEarly(): ActionResult
  clearSession(): ActionResult

  setIntervalUnit(unit: IntervalUnit): ActionResult
  exportBackupJson(): string
  importBackupJson(rawText: string): ActionResult

  undo(): void
  redo(): void

  dismissStorageIssues(): void
  dismissWriteError(): void
}

export interface LeitnerContextValue {
  state: LeitnerState
  actions: LeitnerActions
  canUndo: boolean
  canRedo: boolean
}

export const LeitnerContext = createContext<LeitnerContextValue | null>(null)

export function useLeitner(): LeitnerContextValue {
  const value = useContext(LeitnerContext)
  if (!value) {
    throw new Error('useLeitner must be used inside a LeitnerProvider')
  }
  return value
}
