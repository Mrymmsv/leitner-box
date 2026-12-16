/**
 * Pure helpers for the optional written quiz. Normalization is intentionally
 * scoped to this quiz so existing Leitner review/search behaviour is untouched.
 */
export function normalizeWrittenAnswer(text: string): string {
  return text
    .trim()
    .normalize('NFC')
    .replace(/\u064A/g, '\u06CC')
    .replace(/\u0643/g, '\u06A9')
    .replace(/\u200C/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim()
}

export function isWrittenAnswerCorrect(
  submitted: string,
  expected: string,
): boolean {
  return normalizeWrittenAnswer(submitted) === normalizeWrittenAnswer(expected)
}
