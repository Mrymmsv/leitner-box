import { getClozeAnswerSegments } from '../../domain/cloze'
import type { ClozeFlashcard } from '../../types/leitner'

interface SummaryStatProps {
  label: string
  value: string
}

export function SummaryStat({ label, value }: SummaryStatProps) {
  return (
    <div className="stat">
      <dt className="stat__label">{label}</dt>
      <dd className="stat__value">{value}</dd>
    </div>
  )
}

export function ClozeAnswer({ card }: { card: ClozeFlashcard }) {
  const segments = getClozeAnswerSegments(card)

  return (
    <div className="cloze-answer">
      <p className="cloze-answer__sentence" dir="auto">
        {segments.map((segment, index) =>
          segment.isTarget ? (
            <mark className="cloze-answer__blank" key={`target-${index}`}>
              {segment.text}
            </mark>
          ) : (
            <span key={`plain-${index}`}>{segment.text}</span>
          ),
        )}
      </p>
      <p className="cloze-answer__target" dir="auto">
        <span className="cloze-answer__target-label">
          {'پاسخ جای‌خالی: '}
        </span>
        <strong>{card.answer}</strong>
      </p>
    </div>
  )
}
