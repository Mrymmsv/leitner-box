import { describe, expect, it } from 'vitest'
import {
  isWrittenAnswerCorrect,
  normalizeWrittenAnswer,
} from './writtenQuiz'

describe('normalizeWrittenAnswer', () => {
  it('trims leading and trailing whitespace', () => {
    expect(normalizeWrittenAnswer('   تهران   ')).toBe('تهران')
  })

  it('collapses internal whitespace runs', () => {
    expect(normalizeWrittenAnswer('پایتخت   ایران')).toBe('پایتخت ایران')
  })

  it('normalizes Arabic yeh and kaf to Persian equivalents', () => {
    expect(normalizeWrittenAnswer('كتاب ياد')).toBe('کتاب یاد')
  })

  it('treats ZWNJ like a normal space', () => {
    expect(normalizeWrittenAnswer('می\u200Cشود')).toBe('می شود')
    expect(normalizeWrittenAnswer('می شود')).toBe('می شود')
  })

  it('is case-insensitive for Latin text', () => {
    expect(normalizeWrittenAnswer('  React   Hook ')).toBe('react hook')
  })

  it('normalizes mixed Persian and Latin answers consistently', () => {
    expect(normalizeWrittenAnswer('  لایتنر Box  ')).toBe('لایتنر box')
  })

  it('returns an empty string for whitespace-only input', () => {
    expect(normalizeWrittenAnswer(' \u200C \n\t ')).toBe('')
  })
})

describe('isWrittenAnswerCorrect', () => {
  it('accepts cosmetic differences only', () => {
    expect(isWrittenAnswerCorrect('  تهران ', 'تهران')).toBe(true)
    expect(isWrittenAnswerCorrect('كتاب', 'کتاب')).toBe(true)
    expect(isWrittenAnswerCorrect('می\u200Cشود', 'می شود')).toBe(true)
    expect(isWrittenAnswerCorrect('REACT', 'react')).toBe(true)
  })

  it('rejects a different answer', () => {
    expect(isWrittenAnswerCorrect('اصفهان', 'تهران')).toBe(false)
    expect(isWrittenAnswerCorrect('', 'تهران')).toBe(false)
  })

  it('rejects a non-empty answer when the expected answer is empty', () => {
    expect(isWrittenAnswerCorrect('تهران', '')).toBe(false)
  })
})
