import { getClozeAnswerSegments, parseClozeTemplate } from '../domain/cloze'
import { formatNumber } from '../lib/format'
import type { ClozeParseError } from '../state/leitnerState'

interface ClozeTemplateFieldProps {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  hint?: string
}

const CLOZE_ERROR_MESSAGES: Record<ClozeParseError, string> = {
  'unclosed-bracket': 'یک جای‌خالی با [[ باز شده اما با ]] بسته نشده است.',
  'unexpected-closing-bracket':
    'یک ]] بدون [[ متناظر پیدا شد؛ متن را بررسی کنید.',
  'nested-bracket':
    'داخل جای‌خالی نمی‌توان از [ استفاده کرد؛ جای‌خالی‌ها را جدا بنویسید.',
  'empty-blank': 'یک جای‌خالی خالی است؛ متن داخل [[ ]] را بنویسید.',
  'no-blanks': 'دست‌کم یک جای‌خالی به شکل [[پاسخ]] لازم است.',
}

export function ClozeTemplateField({
  id,
  label,
  value,
  onChange,
  hint,
}: ClozeTemplateFieldProps) {
  const parsed = parseClozeTemplate(value)
  const isEmpty = value.trim().length === 0
  const errorMessage =
    !isEmpty && !parsed.ok ? CLOZE_ERROR_MESSAGES[parsed.error] : null
  const hintId = `${id}-hint`
  const errorId = `${id}-error`

  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <textarea
        aria-describedby={
          errorMessage === null ? hintId : `${hintId} ${errorId}`
        }
        aria-invalid={errorMessage !== null}
        id={id}
        onChange={(event) => onChange(event.target.value)}
        placeholder="مثال: پایتخت فرانسه [[پاریس]] است."
        rows={4}
        value={value}
      />
      <p className="field__hint" id={hintId}>
        هر جای‌خالی را داخل [[ ]] بنویسید؛ مثال: پایتخت فرانسه [[پاریس]] است.
        {hint === undefined ? null : ` ${hint}`}
      </p>
      {errorMessage === null ? null : (
        <p className="field__error" id={errorId} role="alert">
          {errorMessage}
        </p>
      )}
      {isEmpty ? (
        <p className="meta">هنوز قالبی وارد نشده است.</p>
      ) : parsed.ok ? (
        <div className="cloze-preview">
          <p aria-live="polite" className="cloze-preview__count">
            پیش‌نمایش: {formatNumber(parsed.blanks.length)} کارت ساخته می‌شود.
          </p>
          <ul className="list-reset cloze-preview__list">
            {parsed.blanks.map((blank, blankIndex) => {
              // Rebuilding the prompt from the answer segments keeps the
              // preview identical to the domain rendering without duplicating it.
              const segments = getClozeAnswerSegments({
                clozeTemplate: value,
                clozeAnswer: blank.rawText.trim(),
                clozeOccurrence: blank.occurrence,
              })

              return (
                <li className="cloze-preview__item" key={blank.startIndex}>
                  <span className="cloze-preview__index">
                    {formatNumber(blankIndex + 1)}.
                  </span>
                  <span className="cloze-preview__text">
                    {segments.map((segment, segmentIndex) =>
                      segment.isTarget ? (
                        <mark
                          className="cloze-preview__blank"
                          key={segmentIndex}
                        >
                          [...]
                        </mark>
                      ) : (
                        <span key={segmentIndex}>{segment.text}</span>
                      ),
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
