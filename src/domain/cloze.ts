import type {
  ClozeFlashcard,
  ClozeParseErrorCode,
  ClozeParseResult,
  EpochMs,
  ParsedClozeBlank,
} from '../types/leitner'

export interface ClozeAnswerSegment {
  text: string
  isTarget: boolean
}

export type ClozeCardsResult =
  | { ok: true; cards: ClozeFlashcard[] }
  | { ok: false; error: ClozeParseErrorCode }

interface ClozeRenderedFields {
  question: string
  answer: string
  segments: readonly ClozeAnswerSegment[]
}

export function normalizeClozeText(text: string): string {
  return text
    .trim()
    .normalize('NFC')
    .replace(/\u064A/g, '\u06CC')
    .replace(/\u0643/g, '\u06A9')
    .toLowerCase()
}

export function parseClozeTemplate(template: string): ClozeParseResult {
  const blanks: ParsedClozeBlank[] = []
  const occurrenceByText = new Map<string, number>()
  let index = 0

  while (index < template.length) {
    if (template.startsWith('[[', index)) {
      const contentStart = index + 2
      let cursor = contentStart
      let closed = false

      while (cursor < template.length) {
        if (template[cursor] === '[') {
          return { ok: false, error: 'nested-bracket' }
        }

        if (template.startsWith(']]', cursor)) {
          closed = true
          break
        }

        if (template[cursor] === ']') {
          return { ok: false, error: 'unclosed-bracket' }
        }

        cursor += 1
      }

      if (!closed) {
        return { ok: false, error: 'unclosed-bracket' }
      }

      const rawText = template.slice(contentStart, cursor)
      if (rawText.trim().length === 0) {
        return { ok: false, error: 'empty-blank' }
      }

      const normalizedText = normalizeClozeText(rawText)
      const occurrence = occurrenceByText.get(normalizedText) ?? 0
      occurrenceByText.set(normalizedText, occurrence + 1)

      blanks.push({
        rawText,
        normalizedText,
        occurrence,
        startIndex: index,
        endIndex: cursor + 2,
      })

      index = cursor + 2
      continue
    }

    if (template[index] === '[') {
      return { ok: false, error: 'unclosed-bracket' }
    }

    if (template[index] === ']') {
      return { ok: false, error: 'unexpected-closing-bracket' }
    }

    index += 1
  }

  if (blanks.length === 0) {
    return { ok: false, error: 'no-blanks' }
  }

  return { ok: true, template, blanks }
}

function findBlankIndexByKey(
  blanks: readonly ParsedClozeBlank[],
  normalizedText: string,
  occurrence: number,
): number | undefined {
  for (const [blankIndex, blank] of blanks.entries()) {
    if (
      blank.normalizedText === normalizedText &&
      blank.occurrence === occurrence
    ) {
      return blankIndex
    }
  }

  return undefined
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

function appendSegment(
  segments: ClozeAnswerSegment[],
  text: string,
  isTarget: boolean,
): void {
  if (text.length === 0) {
    return
  }

  const last = segments[segments.length - 1]
  if (last && last.isTarget === isTarget) {
    segments[segments.length - 1] = {
      text: last.text + text,
      isTarget,
    }
    return
  }

  segments.push({ text, isTarget })
}

function buildSegments(
  template: string,
  blanks: readonly ParsedClozeBlank[],
  targetIndex: number,
): ClozeAnswerSegment[] {
  const segments: ClozeAnswerSegment[] = []
  let cursor = 0

  for (const [blankIndex, blank] of blanks.entries()) {
    appendSegment(segments, template.slice(cursor, blank.startIndex), false)
    appendSegment(
      segments,
      blank.rawText.trim(),
      blankIndex === targetIndex,
    )
    cursor = blank.endIndex
  }

  appendSegment(segments, template.slice(cursor), false)
  return segments
}

function renderClozeFields(
  template: string,
  blanks: readonly ParsedClozeBlank[],
  targetIndex: number,
): ClozeRenderedFields {
  const target = blanks[targetIndex]
  const answer = target ? target.rawText.trim() : ''

  return {
    question: buildQuestion(template, blanks, targetIndex),
    answer,
    segments: buildSegments(template, blanks, targetIndex),
  }
}

export function getClozeAnswerSegments(
  card: Pick<
    ClozeFlashcard,
    'clozeTemplate' | 'clozeAnswer' | 'clozeOccurrence'
  >,
): readonly ClozeAnswerSegment[] {
  const parsed = parseClozeTemplate(card.clozeTemplate)

  if (!parsed.ok) {
    return card.clozeTemplate.length > 0
      ? [{ text: card.clozeTemplate, isTarget: false }]
      : []
  }

  const targetIndex = findBlankIndexByKey(
    parsed.blanks,
    normalizeClozeText(card.clozeAnswer),
    card.clozeOccurrence,
  )

  if (targetIndex === undefined) {
    return [{ text: card.clozeTemplate, isTarget: false }]
  }

  return renderClozeFields(
    card.clozeTemplate,
    parsed.blanks,
    targetIndex,
  ).segments
}

export function createClozeCards(
  deckId: string,
  clozeGroupId: string,
  template: string,
  now: EpochMs,
  idGenerator: () => string,
): ClozeCardsResult {
  const parsed = parseClozeTemplate(template)

  if (!parsed.ok) {
    return { ok: false, error: parsed.error }
  }

  const cards: ClozeFlashcard[] = parsed.blanks.map(
    (blank, blankIndex): ClozeFlashcard => {
      const rendered = renderClozeFields(
        template,
        parsed.blanks,
        blankIndex,
      )

      return {
        id: idGenerator(),
        deckId,
        kind: 'cloze',
        clozeGroupId,
        clozeTemplate: template,
        clozeAnswer: rendered.answer,
        clozeOccurrence: blank.occurrence,
        question: rendered.question,
        answer: rendered.answer,
        box: 1,
        nextReviewAt: now,
        createdAt: now,
        updatedAt: now,
      }
    },
  )

  return { ok: true, cards }
}

export function syncClozeGroupOnEdit(
  existingCards: readonly ClozeFlashcard[],
  template: string,
  now: EpochMs,
  idGenerator: () => string,
): ClozeCardsResult {
  const parsed = parseClozeTemplate(template)

  if (!parsed.ok) {
    return { ok: false, error: parsed.error }
  }

  const reference = existingCards[0]
  if (!reference) {
    return { ok: true, cards: [] }
  }

  const deckId = reference.deckId
  const clozeGroupId = reference.clozeGroupId
  const cardsByText = new Map<string, Map<number, ClozeFlashcard>>()

  for (const card of existingCards) {
    const keyText = normalizeClozeText(card.clozeAnswer)
    let cardsByOccurrence = cardsByText.get(keyText)

    if (!cardsByOccurrence) {
      cardsByOccurrence = new Map<number, ClozeFlashcard>()
      cardsByText.set(keyText, cardsByOccurrence)
    }

    cardsByOccurrence.set(card.clozeOccurrence, card)
  }

  const cards: ClozeFlashcard[] = parsed.blanks.map(
    (blank, blankIndex): ClozeFlashcard => {
      const rendered = renderClozeFields(
        template,
        parsed.blanks,
        blankIndex,
      )
      const cardsByOccurrence = cardsByText.get(blank.normalizedText)
      const survivor = cardsByOccurrence?.get(blank.occurrence)

      if (survivor) {
        return {
          ...survivor,
          clozeTemplate: template,
          clozeAnswer: rendered.answer,
          clozeOccurrence: blank.occurrence,
          question: rendered.question,
          answer: rendered.answer,
          updatedAt: now,
        }
      }

      return {
        id: idGenerator(),
        deckId,
        kind: 'cloze',
        clozeGroupId,
        clozeTemplate: template,
        clozeAnswer: rendered.answer,
        clozeOccurrence: blank.occurrence,
        question: rendered.question,
        answer: rendered.answer,
        box: 1,
        nextReviewAt: now,
        createdAt: now,
        updatedAt: now,
      }
    },
  )

  return { ok: true, cards }
}

export function deleteClozeCardFromGroup(
  cards: readonly ClozeFlashcard[],
  cardId: string,
  now: EpochMs,
): ClozeFlashcard[] {
  const target = cards.find((card) => card.id === cardId)
  if (!target) {
    return [...cards]
  }

  const oldParsed = parseClozeTemplate(target.clozeTemplate)
  if (!oldParsed.ok) {
    return [...cards]
  }

  const targetIndex = findBlankIndexByKey(
    oldParsed.blanks,
    normalizeClozeText(target.clozeAnswer),
    target.clozeOccurrence,
  )

  if (targetIndex === undefined) {
    return [...cards]
  }

  const targetBlank = oldParsed.blanks[targetIndex]
  if (!targetBlank) {
    return [...cards]
  }

  const remaining = cards.filter((card) => card.id !== cardId)
  if (remaining.length === 0) {
    return []
  }

  const newTemplate =
    target.clozeTemplate.slice(0, targetBlank.startIndex) +
    targetBlank.rawText.trim() +
    target.clozeTemplate.slice(targetBlank.endIndex)

  const newParsed = parseClozeTemplate(newTemplate)
  if (!newParsed.ok) {
    return [...cards]
  }

  const oldToNewIndex = new Map<number, number>()
  let nextNewIndex = 0

  for (const oldIndex of oldParsed.blanks.keys()) {
    if (oldIndex === targetIndex) {
      continue
    }

    oldToNewIndex.set(oldIndex, nextNewIndex)
    nextNewIndex += 1
  }

  return remaining.map((card): ClozeFlashcard => {
    const oldIndex = findBlankIndexByKey(
      oldParsed.blanks,
      normalizeClozeText(card.clozeAnswer),
      card.clozeOccurrence,
    )

    if (oldIndex === undefined) {
      return {
        ...card,
        clozeTemplate: newTemplate,
        updatedAt: now,
      }
    }

    const newIndex = oldToNewIndex.get(oldIndex)
    if (newIndex === undefined) {
      return {
        ...card,
        clozeTemplate: newTemplate,
        updatedAt: now,
      }
    }

    const newBlank = newParsed.blanks[newIndex]
    if (!newBlank) {
      return {
        ...card,
        clozeTemplate: newTemplate,
        updatedAt: now,
      }
    }

    const rendered = renderClozeFields(
      newTemplate,
      newParsed.blanks,
      newIndex,
    )

    return {
      ...card,
      clozeTemplate: newTemplate,
      clozeAnswer: rendered.answer,
      clozeOccurrence: newBlank.occurrence,
      question: rendered.question,
      answer: rendered.answer,
      updatedAt: now,
    }
  })
}
