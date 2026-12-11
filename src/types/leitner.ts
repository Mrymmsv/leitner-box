export type EpochMs = number;
export type DurationMs = number;

export type BoxNumber = 1 | 2 | 3 | 4 | 5;

export type IntervalUnit = 'day' | 'minute';

export type ReviewFilter = 'all' | 'due' | 'not-due';

export type StudyMode = 'normal' | 'timed';

export type ReviewAnswer = 'correct' | 'incorrect';

export type ReviewOutcome = ReviewAnswer | 'timeout';

export type SessionFinishedReason = 'completed' | 'ended-early';

export interface Deck {
  id: string;
  name: string;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

interface BaseFlashcard {
  id: string;
  deckId: string;
  question: string;
  answer: string;
  box: BoxNumber;
  nextReviewAt: EpochMs;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export interface BasicFlashcard extends BaseFlashcard {
  kind: 'basic';
}

export interface ClozeFlashcard extends BaseFlashcard {
  kind: 'cloze';
  clozeGroupId: string;
  clozeTemplate: string;
  clozeAnswer: string;
  clozeOccurrence: number;
}

export type Flashcard = BasicFlashcard | ClozeFlashcard;

export interface SessionAnswer {
  cardId: string;
  outcome: ReviewOutcome;
  answeredAt: EpochMs;
  boxBefore: BoxNumber;
  boxAfter: BoxNumber;
  nextReviewAtBefore: EpochMs;
  nextReviewAtAfter: EpochMs;
}

interface BaseStudySession {
  id: string;
  deckId: string;
  mode: StudyMode;
  queueCardIds: readonly string[];
  answers: readonly SessionAnswer[];
  startedAt: EpochMs;
}

export interface ActiveStudySession extends BaseStudySession {
  status: 'active';
}

export interface FinishedStudySession extends BaseStudySession {
  status: 'finished';
  endedAt: EpochMs;
  finishedReason: SessionFinishedReason;
}

export type StudySession = ActiveStudySession | FinishedStudySession;

export interface AppSettings {
  intervalUnit: IntervalUnit;
}

export type ClozeParseErrorCode =
  | 'no-blanks'
  | 'empty-blank'
  | 'unclosed-bracket'
  | 'unexpected-closing-bracket'
  | 'nested-bracket';

export interface ParsedClozeBlank {
  rawText: string;
  normalizedText: string;
  occurrence: number;
  startIndex: number;
  endIndex: number;
}

export type ClozeParseResult =
  | { ok: true; template: string; blanks: readonly ParsedClozeBlank[] }
  | { ok: false; error: ClozeParseErrorCode };

export interface LeitnerExportV1 {
  format: 'leitner-box';
  version: 1;
  exportedAt: EpochMs;
  decks: Deck[];
  cards: Flashcard[];
}

export type LeitnerExport = LeitnerExportV1;

export type ImportIssueCode =
  | 'invalid-json'
  | 'invalid-format'
  | 'unsupported-version'
  | 'invalid-field'
  | 'duplicate-deck-id'
  | 'duplicate-deck-name'
  | 'duplicate-card-id'
  | 'missing-deck-ref'
  | 'invalid-box'
  | 'invalid-timestamp'
  | 'invalid-cloze';

export interface ImportIssue {
  code: ImportIssueCode;
  path: string;
}

export type ImportResult =
  | { ok: true; data: LeitnerExport }
  | { ok: false; issues: readonly ImportIssue[] };

export type StorageKey =
  | 'leitner_decks'
  | 'leitner_cards'
  | 'leitner_session'
  | 'leitner_settings';

export interface StorageMap {
  leitner_decks: Deck[];
  leitner_cards: Flashcard[];
  leitner_session: StudySession | null;
  leitner_settings: AppSettings;
}

export type StorageIssue =
  | { kind: 'corrupt-json'; key: StorageKey }
  | { kind: 'dropped-records'; key: StorageKey; count: number };

export interface StorageLoadResult<T> {
  data: T;
  source: 'stored' | 'default' | 'recovered';
  issues: readonly StorageIssue[];
}

export type StorageWriteResult =
  | { ok: true }
  | { ok: false; reason: 'quota-exceeded' | 'storage-unavailable' };

export interface DeckSummary {
  deck: Deck;
  totalCards: number;
  dueCards: number;
  nextDueAt: EpochMs | null;
}

export interface DueSummary {
  dueCards: readonly Flashcard[];
  nextDueAt: EpochMs | null;
}

export interface CardListItem {
  card: Flashcard;
  deckName: string;
  isDue: boolean;
}

export interface SessionSummary {
  totalQueued: number;
  answeredCount: number;
  correctCount: number;
  wrongCount: number;
  timedOutCount: number;
  boxChangedCount: number;
  successRate: number;
  durationMs: DurationMs;
}