import type {
  ActiveStudySession,
  AppSettings,
  BasicFlashcard,
  BoxNumber,
  ClozeFlashcard,
  Deck,
  EpochMs,
  FinishedStudySession,
  Flashcard,
  ImportIssue,
  ImportResult,
  LeitnerExportV1,
  ParsedClozeBlank,
  SessionAnswer,
  StudySession,
} from '../types/leitner'
import {
  getClozeAnswerSegments,
  normalizeClozeText,
  parseClozeTemplate,
} from './cloze'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

function isBoxNumber(value: unknown): value is BoxNumber {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5
}

export function normalizeDeckName(name: string): string {
  return name
    .trim()
    .normalize('NFC')
    .replace(/\u064A/g, '\u06CC')
    .replace(/\u0643/g, '\u06A9')
    .toLowerCase()
}

export function isDeck(value: unknown): value is Deck {
  if (!isRecord(value)) {
    return false
  }

  return (
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.name) &&
    isFiniteNumber(value.createdAt) &&
    isFiniteNumber(value.updatedAt)
  )
}

function hasBaseFlashcardFields(value: Record<string, unknown>): boolean {
  return (
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.deckId) &&
    isNonEmptyString(value.question) &&
    isNonEmptyString(value.answer) &&
    isBoxNumber(value.box) &&
    isFiniteNumber(value.nextReviewAt) &&
    isFiniteNumber(value.createdAt) &&
    isFiniteNumber(value.updatedAt)
  )
}

export function isBasicFlashcard(value: unknown): value is BasicFlashcard {
  if (!isRecord(value)) {
    return false
  }

  if (value.kind !== 'basic') {
    return false
  }

  return hasBaseFlashcardFields(value)
}

function buildQuestion(
  template: string,
  blanks: readonly ParsedClozeBlank[],
  targetIndex: number,
): string {
  let question = ''
  let cursor = 0

  for (const [blankIndex, blank] of blanks.entries()) {
    question += template.slice(cursor, blank.startIndex)
    question += blankIndex === targetIndex ? '[...]' : blank.rawText.trim()
    cursor = blank.endIndex
  }

  question += template.slice(cursor)
  return question
}

function findBlankIndexByKey(
  blanks: readonly ParsedClozeBlank[],
  normalizedText: string,
  occurrence: number,
): number | undefined {
  for (const [index, blank] of blanks.entries()) {
    if (
      blank.normalizedText === normalizedText &&
      blank.occurrence === occurrence
    ) {
      return index
    }
  }

  return undefined
}

function isValidClozeSemantics(value: Record<string, unknown>): boolean {
  if (!isNonEmptyString(value.clozeGroupId)) {
    return false
  }
  if (!isString(value.clozeTemplate) || value.clozeTemplate.length === 0) {
    return false
  }
  if (!isString(value.clozeAnswer) || value.clozeAnswer.trim().length === 0) {
    return false
  }
  if (!isInteger(value.clozeOccurrence) || value.clozeOccurrence < 0) {
    return false
  }
  if (!isString(value.question) || !isString(value.answer)) {
    return false
  }

  const parsed = parseClozeTemplate(value.clozeTemplate)
  if (!parsed.ok) {
    return false
  }

  const normalizedAnswer = normalizeClozeText(value.clozeAnswer)
  const targetIndex = findBlankIndexByKey(
    parsed.blanks,
    normalizedAnswer,
    value.clozeOccurrence,
  )
  if (targetIndex === undefined) {
    return false
  }

  const targetBlank = parsed.blanks[targetIndex]
  if (!targetBlank) {
    return false
  }

  const expectedAnswer = targetBlank.rawText.trim()
  if (value.clozeAnswer !== expectedAnswer) {
    return false
  }
  if (value.answer !== expectedAnswer) {
    return false
  }

  const expectedQuestion = buildQuestion(
    value.clozeTemplate,
    parsed.blanks,
    targetIndex,
  )
  if (value.question !== expectedQuestion) {
    return false
  }

  const segments = getClozeAnswerSegments({
    clozeTemplate: value.clozeTemplate,
    clozeAnswer: value.clozeAnswer,
    clozeOccurrence: value.clozeOccurrence,
  })
  const hasTarget = segments.some(
    (segment) => segment.isTarget && segment.text === expectedAnswer,
  )
  if (!hasTarget) {
    return false
  }

  return true
}

export function isClozeFlashcard(value: unknown): value is ClozeFlashcard {
  if (!isRecord(value)) {
    return false
  }

  if (value.kind !== 'cloze') {
    return false
  }

  if (!hasBaseFlashcardFields(value)) {
    return false
  }

  return isValidClozeSemantics(value)
}

export function isFlashcard(value: unknown): value is Flashcard {
  return isBasicFlashcard(value) || isClozeFlashcard(value)
}

function isSessionAnswer(value: unknown): value is SessionAnswer {
  if (!isRecord(value)) {
    return false
  }

  const outcome = value.outcome
  const isOutcome =
    outcome === 'correct' || outcome === 'incorrect' || outcome === 'timeout'
  if (!isOutcome) {
    return false
  }

  return (
    isNonEmptyString(value.cardId) &&
    isFiniteNumber(value.answeredAt) &&
    isBoxNumber(value.boxBefore) &&
    isBoxNumber(value.boxAfter) &&
    isFiniteNumber(value.nextReviewAtBefore) &&
    isFiniteNumber(value.nextReviewAtAfter)
  )
}

function hasBaseSessionFields(value: Record<string, unknown>): boolean {
  if (!isNonEmptyString(value.id)) {
    return false
  }
  if (!isNonEmptyString(value.deckId)) {
    return false
  }
  if (value.mode !== 'normal' && value.mode !== 'timed') {
    return false
  }
  if (!Array.isArray(value.queueCardIds) || value.queueCardIds.length === 0) {
    return false
  }
  const seenIds = new Set<string>()
  for (const id of value.queueCardIds) {
    if (!isNonEmptyString(id)) {
      return false
    }
    if (seenIds.has(id)) {
      return false
    }
    seenIds.add(id)
  }
  if (!Array.isArray(value.answers)) {
    return false
  }
  if (value.answers.length > value.queueCardIds.length) {
    return false
  }
  for (let index = 0; index < value.answers.length; index += 1) {
    const answer = value.answers[index]
    if (!isSessionAnswer(answer)) {
      return false
    }
    if (answer.cardId !== value.queueCardIds[index]) {
      return false
    }
  }
  if (!isFiniteNumber(value.startedAt)) {
    return false
  }
  if (value.mode === 'normal') {
    for (const answer of value.answers) {
      if (isSessionAnswer(answer) && answer.outcome === 'timeout') {
        return false
      }
    }
  }
  return true
}

export function isActiveStudySession(
  value: unknown,
): value is ActiveStudySession {
  if (!isRecord(value)) {
    return false
  }
  if (value.status !== 'active') {
    return false
  }
  if (!hasBaseSessionFields(value)) {
    return false
  }
  if ('endedAt' in value || 'finishedReason' in value) {
    return false
  }
  const answers = value.answers
  const queue = value.queueCardIds
  if (!Array.isArray(answers) || !Array.isArray(queue)) {
    return false
  }
  return answers.length < queue.length
}

export function isFinishedStudySession(
  value: unknown,
): value is FinishedStudySession {
  if (!isRecord(value)) {
    return false
  }
  if (value.status !== 'finished') {
    return false
  }
  if (!hasBaseSessionFields(value)) {
    return false
  }
  if (!isFiniteNumber(value.endedAt)) {
    return false
  }
  if (
    value.finishedReason !== 'completed' &&
    value.finishedReason !== 'ended-early'
  ) {
    return false
  }
  return true
}

export function isStudySession(value: unknown): value is StudySession {
  return isActiveStudySession(value) || isFinishedStudySession(value)
}

export function isAppSettings(value: unknown): value is AppSettings {
  if (!isRecord(value)) {
    return false
  }
  return value.intervalUnit === 'day' || value.intervalUnit === 'minute'
}

function cloneDeck(deck: Deck): Deck {
  return {
    id: deck.id,
    name: deck.name,
    createdAt: deck.createdAt,
    updatedAt: deck.updatedAt,
  }
}

function cloneFlashcard(card: Flashcard): Flashcard {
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

export function createLeitnerExport(
  decks: readonly Deck[],
  cards: readonly Flashcard[],
  now: EpochMs,
): LeitnerExportV1 {
  return {
    format: 'leitner-box',
    version: 1,
    exportedAt: now,
    decks: decks.map(cloneDeck),
    cards: cards.map(cloneFlashcard),
  }
}

export function serializeLeitnerExport(
  decks: readonly Deck[],
  cards: readonly Flashcard[],
  now: EpochMs,
): string {
  return JSON.stringify(createLeitnerExport(decks, cards, now), null, 2)
}

function pushIssue(
  issues: ImportIssue[],
  code: ImportIssue['code'],
  path: string,
): void {
  issues.push({ code, path })
}

function isValidImportDeck(
  value: unknown,
  path: string,
  issues: ImportIssue[],
): value is Deck {
  if (!isRecord(value)) {
    pushIssue(issues, 'invalid-field', path)
    return false
  }

  let valid = true

  if (!isNonEmptyString(value.id)) {
    pushIssue(issues, 'invalid-field', `${path}.id`)
    valid = false
  }
  if (!isNonEmptyString(value.name)) {
    pushIssue(issues, 'invalid-field', `${path}.name`)
    valid = false
  }
  if (!isFiniteNumber(value.createdAt)) {
    pushIssue(issues, 'invalid-timestamp', `${path}.createdAt`)
    valid = false
  }
  if (!isFiniteNumber(value.updatedAt)) {
    pushIssue(issues, 'invalid-timestamp', `${path}.updatedAt`)
    valid = false
  }

  return valid && isDeck(value)
}

function validateBaseCardFields(
  value: Record<string, unknown>,
  path: string,
  issues: ImportIssue[],
): boolean {
  let valid = true

  if (!isNonEmptyString(value.id)) {
    pushIssue(issues, 'invalid-field', `${path}.id`)
    valid = false
  }
  if (!isNonEmptyString(value.deckId)) {
    pushIssue(issues, 'invalid-field', `${path}.deckId`)
    valid = false
  }
  if (!isString(value.question) || value.question.trim().length === 0) {
    pushIssue(issues, 'invalid-field', `${path}.question`)
    valid = false
  }
  if (!isString(value.answer) || value.answer.trim().length === 0) {
    pushIssue(issues, 'invalid-field', `${path}.answer`)
    valid = false
  }
  if (!isInteger(value.box) || !isBoxNumber(value.box)) {
    pushIssue(issues, 'invalid-box', `${path}.box`)
    valid = false
  }
  if (!isFiniteNumber(value.nextReviewAt)) {
    pushIssue(issues, 'invalid-timestamp', `${path}.nextReviewAt`)
    valid = false
  }
  if (!isFiniteNumber(value.createdAt)) {
    pushIssue(issues, 'invalid-timestamp', `${path}.createdAt`)
    valid = false
  }
  if (!isFiniteNumber(value.updatedAt)) {
    pushIssue(issues, 'invalid-timestamp', `${path}.updatedAt`)
    valid = false
  }

  return valid
}

function validateClozeCard(
  value: Record<string, unknown>,
  path: string,
  issues: ImportIssue[],
): boolean {
  let valid = validateBaseCardFields(value, path, issues)

  if (!isNonEmptyString(value.clozeGroupId)) {
    pushIssue(issues, 'invalid-field', `${path}.clozeGroupId`)
    valid = false
  }
  if (
    !isString(value.clozeTemplate) ||
    value.clozeTemplate.trim().length === 0
  ) {
    pushIssue(issues, 'invalid-field', `${path}.clozeTemplate`)
    valid = false
  }
  if (!isString(value.clozeAnswer) || value.clozeAnswer.trim().length === 0) {
    pushIssue(issues, 'invalid-field', `${path}.clozeAnswer`)
    valid = false
  }
  if (!isInteger(value.clozeOccurrence) || value.clozeOccurrence < 0) {
    pushIssue(issues, 'invalid-cloze', `${path}.clozeOccurrence`)
    valid = false
  }

  if (!isClozeFlashcard(value)) {
    const hasSpecificClozeIssue = issues.some(
      (issue) =>
        issue.path.startsWith(`${path}.cloze`) ||
        issue.path === `${path}.question` ||
        issue.path === `${path}.answer` ||
        issue.path === `${path}.box`,
    )
    if (!hasSpecificClozeIssue) {
      pushIssue(issues, 'invalid-cloze', path)
    } else if (
      isString(value.clozeTemplate) &&
      value.clozeTemplate.trim().length > 0 &&
      isString(value.clozeAnswer) &&
      value.clozeAnswer.trim().length > 0 &&
      isInteger(value.clozeOccurrence) &&
      value.clozeOccurrence >= 0 &&
      isString(value.question) &&
      isString(value.answer)
    ) {
      const alreadyCloze = issues.some(
        (issue) => issue.code === 'invalid-cloze' && issue.path.startsWith(path),
      )
      if (!alreadyCloze) {
        pushIssue(issues, 'invalid-cloze', path)
      }
    }
    return false
  }

  return valid
}

function validateBasicCard(
  value: Record<string, unknown>,
  path: string,
  issues: ImportIssue[],
): boolean {
  const valid = validateBaseCardFields(value, path, issues)
  if (!valid) {
    return false
  }
  if (!isBasicFlashcard(value)) {
    pushIssue(issues, 'invalid-field', path)
    return false
  }
  return true
}

export function parseLeitnerImport(rawText: string): ImportResult {
  try {
    const issues: ImportIssue[] = []

    let parsed: unknown
    try {
      parsed = JSON.parse(rawText)
    } catch {
      return { ok: false, issues: [{ code: 'invalid-json', path: '$' }] }
    }

    if (!isRecord(parsed)) {
      return { ok: false, issues: [{ code: 'invalid-format', path: '$' }] }
    }

    if (parsed.format !== 'leitner-box') {
      pushIssue(issues, 'invalid-format', '$.format')
    }

    if (parsed.version !== 1) {
      pushIssue(issues, 'unsupported-version', '$.version')
    }

    if (!isFiniteNumber(parsed.exportedAt)) {
      pushIssue(issues, 'invalid-timestamp', '$.exportedAt')
    }

    const decksValue = parsed.decks
    const cardsValue = parsed.cards

    if (!Array.isArray(decksValue)) {
      pushIssue(issues, 'invalid-field', '$.decks')
    }
    if (!Array.isArray(cardsValue)) {
      pushIssue(issues, 'invalid-field', '$.cards')
    }

    const decks: Deck[] = []
    const deckIds = new Set<string>()
    const deckNames = new Set<string>()

    if (Array.isArray(decksValue)) {
      for (let index = 0; index < decksValue.length; index += 1) {
        const entry = decksValue[index]
        const path = `$.decks[${index}]`
        if (!isRecord(entry)) {
          pushIssue(issues, 'invalid-field', path)
          continue
        }

        const valid = isValidImportDeck(entry, path, issues)
        const id = entry.id
        const name = entry.name

        if (typeof id === 'string' && id.length > 0) {
          if (deckIds.has(id)) {
            pushIssue(issues, 'duplicate-deck-id', `${path}.id`)
          } else {
            deckIds.add(id)
          }
        }

        if (typeof name === 'string' && name.trim().length > 0) {
          const normalized = normalizeDeckName(name)
          if (deckNames.has(normalized)) {
            pushIssue(issues, 'duplicate-deck-name', `${path}.name`)
          } else {
            deckNames.add(normalized)
          }
        }

        if (valid && isDeck(entry)) {
          decks.push(cloneDeck(entry))
        }
      }
    }

    const cards: Flashcard[] = []
    const cardIds = new Set<string>()
    const validClozeCards: ClozeFlashcard[] = []

    if (Array.isArray(cardsValue)) {
      for (let index = 0; index < cardsValue.length; index += 1) {
        const entry = cardsValue[index]
        const path = `$.cards[${index}]`

        if (!isRecord(entry)) {
          pushIssue(issues, 'invalid-field', path)
          continue
        }

        const kind = entry.kind
        if (kind !== 'basic' && kind !== 'cloze') {
          pushIssue(issues, 'invalid-field', `${path}.kind`)
          continue
        }

        let cardValid = false
        if (kind === 'basic') {
          cardValid = validateBasicCard(entry, path, issues)
        } else {
          cardValid = validateClozeCard(entry, path, issues)
        }

        const id = entry.id
        if (typeof id === 'string' && id.length > 0) {
          if (cardIds.has(id)) {
            pushIssue(issues, 'duplicate-card-id', `${path}.id`)
            cardValid = false
          } else {
            cardIds.add(id)
          }
        }

        const deckId = entry.deckId
        if (typeof deckId === 'string' && deckId.length > 0) {
          if (!deckIds.has(deckId)) {
            pushIssue(issues, 'missing-deck-ref', `${path}.deckId`)
            cardValid = false
          }
        }

        if (cardValid) {
          if (kind === 'basic' && isBasicFlashcard(entry)) {
            cards.push(cloneFlashcard(entry))
          } else if (kind === 'cloze' && isClozeFlashcard(entry)) {
            const cloned = cloneFlashcard(entry)
            if (cloned.kind === 'cloze') {
              cards.push(cloned)
              validClozeCards.push(cloned)
            }
          } else {
            pushIssue(issues, 'invalid-field', path)
          }
        }
      }
    }

    const groups = new Map<string, ClozeFlashcard[]>()
    for (const card of validClozeCards) {
      const existing = groups.get(card.clozeGroupId)
      if (existing) {
        existing.push(card)
      } else {
        groups.set(card.clozeGroupId, [card])
      }
    }

    for (const [groupId, groupCards] of groups.entries()) {
      const first = groupCards[0]
      if (!first) {
        continue
      }
      const expectedDeckId = first.deckId
      const expectedTemplate = first.clozeTemplate
      const seenKeys = new Set<string>()

      for (const card of groupCards) {
        if (card.deckId !== expectedDeckId) {
          pushIssue(issues, 'invalid-cloze', `$.cards[group=${groupId}].deckId`)
        }
        if (card.clozeTemplate !== expectedTemplate) {
          pushIssue(
            issues,
            'invalid-cloze',
            `$.cards[group=${groupId}].clozeTemplate`,
          )
        }
        const normalizedAnswer = normalizeClozeText(card.clozeAnswer)
        const key = `${normalizedAnswer}\0${card.clozeOccurrence}`
        if (seenKeys.has(key)) {
          pushIssue(
            issues,
            'invalid-cloze',
            `$.cards[group=${groupId}].${normalizedAnswer}[${card.clozeOccurrence}]`,
          )
        } else {
          seenKeys.add(key)
        }
      }
    }

    if (issues.length > 0) {
      return { ok: false, issues }
    }

    const exportedAt = parsed.exportedAt
    if (!isFiniteNumber(exportedAt)) {
      return {
        ok: false,
        issues: [{ code: 'invalid-timestamp', path: '$.exportedAt' }],
      }
    }

    return {
      ok: true,
      data: {
        format: 'leitner-box',
        version: 1,
        exportedAt,
        decks,
        cards,
      },
    }
  } catch {
    return { ok: false, issues: [{ code: 'invalid-format', path: '$' }] }
  }
}