import { useId } from 'react'
import type { FormEvent } from 'react'
import { normalizeWrittenAnswer } from '../../domain/writtenQuiz'
import { formatNumber } from '../../lib/format'
import type { Flashcard } from '../../types/leitner'
import { ClozeAnswer, SummaryStat } from './StudyBits'
import type {
  WrittenQuizResult,
  WrittenQuizState,
} from './writtenQuizState'

interface WrittenQuizAskingProps {
  answerDraft: string
  card: Flashcard
  index: number
  total: number
  onAnswerChange: (value: string) => void
  onExit: () => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}

function WrittenQuizAsking({
  answerDraft,
  card,
  index,
  total,
  onAnswerChange,
  onExit,
  onSubmit,
}: WrittenQuizAskingProps) {
  const inputId = useId()
  const canSubmit = normalizeWrittenAnswer(answerDraft).length > 0

  return (
    <article className="card stack written-quiz">
      <div className="cluster">
        <span className="tag tag--cloze">آزمون نوشتاری</span>
        <span className="tag tag--muted">
          کارت {formatNumber(index + 1)} از {formatNumber(total)}
        </span>
      </div>
      <p className="written-quiz__question" dir="auto">
        {card.question}
      </p>
      <form className="form" onSubmit={onSubmit}>
        <label className="field__label" htmlFor={inputId}>
          پاسخ شما
        </label>
        <input
          aria-label="پاسخ آزمون نوشتاری"
          autoComplete="off"
          className="written-quiz__input"
          dir="auto"
          id={inputId}
          onChange={(event) => onAnswerChange(event.target.value)}
          value={answerDraft}
        />
        <p className="meta">
          {'فاصلهٔ ابتدا و انتها و نیم‌فاصله نادیده گرفته می‌شوند.'}
        </p>
        <div className="cluster">
          <button
            className="button button--primary"
            disabled={!canSubmit}
            type="submit"
          >
            ثبت پاسخ
          </button>
          <button
            className="button button--ghost"
            onClick={onExit}
            type="button"
          >
            خروج از آزمون نوشتاری
          </button>
        </div>
      </form>
    </article>
  )
}

interface WrittenQuizFeedbackProps {
  card: Flashcard
  correct: boolean
  expected: string
  index: number
  onExit: () => void
  onNext: () => void
  submitted: string
  total: number
}

function WrittenQuizFeedback({
  card,
  correct,
  expected,
  index,
  onExit,
  onNext,
  submitted,
  total,
}: WrittenQuizFeedbackProps) {
  return (
    <article className="card stack written-quiz">
      <div className="cluster">
        <span className="tag tag--cloze">آزمون نوشتاری</span>
        <span className="tag tag--muted">
          کارت {formatNumber(index + 1)} از {formatNumber(total)}
        </span>
      </div>
      <p
        aria-live="polite"
        className={
          correct
            ? 'written-quiz__status written-quiz__status--correct'
            : 'written-quiz__status written-quiz__status--wrong'
        }
        role="status"
      >
        {correct ? 'پاسخ درست بود.' : 'پاسخ نادرست بود.'}
      </p>
      <p className="written-quiz__question" dir="auto">
        {card.question}
      </p>
      <div className="written-quiz__comparison">
        <p>
          <span className="written-quiz__label">پاسخ شما: </span>
          <span dir="auto">
            {submitted.length === 0 ? 'پاسخی ثبت نشد.' : submitted}
          </span>
        </p>
        <p>
          <span className="written-quiz__label">پاسخ مورد انتظار: </span>
          <span dir="auto">{expected}</span>
        </p>
      </div>
      {card.kind === 'cloze' ? <ClozeAnswer card={card} /> : null}
      <div className="cluster">
        <button
          className="button button--primary"
          onClick={onNext}
          type="button"
        >
          {index + 1 >= total ? 'پایان و مرور نتیجه' : 'کارت بعدی'}
        </button>
        <button
          className="button button--ghost"
          onClick={onExit}
          type="button"
        >
          خروج از آزمون نوشتاری
        </button>
      </div>
    </article>
  )
}

interface WrittenQuizFinishedProps {
  onExit: () => void
  onRestart: () => void
  results: readonly WrittenQuizResult[]
}

function WrittenQuizFinished({
  onExit,
  onRestart,
  results,
}: WrittenQuizFinishedProps) {
  const mistakes = results.filter((result) => !result.correct)
  const correctCount = results.length - mistakes.length
  const accuracy =
    results.length === 0
      ? 0
      : Math.round((correctCount / results.length) * 100)

  return (
    <div className="stack">
      <div className="card stack">
        <h2 className="card__title">نتیجهٔ آزمون نوشتاری</h2>
        <dl className="stat-grid">
          <SummaryStat
            label="کارت‌های آزمون"
            value={formatNumber(results.length)}
          />
          <SummaryStat label="درست" value={formatNumber(correctCount)} />
          <SummaryStat label="نادرست" value={formatNumber(mistakes.length)} />
          <SummaryStat label="دقت" value={`${formatNumber(accuracy)}٪`} />
        </dl>
        <p className="meta">
          {'این آزمون جعبه و زمان مرور کارت‌ها را تغییر نداد.'}
        </p>
      </div>

      <div className="card stack">
        <h2 className="card__title">مرور اشتباهات</h2>
        {mistakes.length === 0 ? (
          <p className="meta">{'همهٔ پاسخ‌ها درست بود.'}</p>
        ) : (
          <ol className="written-review__list">
            {mistakes.map((result) => (
              <li className="written-review__item" key={result.cardId}>
                <p className="written-review__question" dir="auto">
                  {result.question}
                </p>
                <p>
                  <span className="written-quiz__label">پاسخ شما: </span>
                  <span dir="auto">
                    {result.submitted.length === 0
                      ? 'پاسخی ثبت نشد.'
                      : result.submitted}
                  </span>
                </p>
                <p>
                  <span className="written-quiz__label">پاسخ درست: </span>
                  <span dir="auto">{result.expected}</span>
                </p>
                {result.clozeCard === null ? null : (
                  <ClozeAnswer card={result.clozeCard} />
                )}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="cluster study-actions">
        <button
          className="button button--primary"
          onClick={onRestart}
          type="button"
        >
          شروع دوبارهٔ آزمون نوشتاری
        </button>
        <button className="button" onClick={onExit} type="button">
          بازگشت به حالت مطالعه
        </button>
      </div>
    </div>
  )
}

interface WrittenQuizViewProps {
  answerDraft: string
  card: Flashcard | null
  onAnswerChange: (value: string) => void
  onExit: () => void
  onNext: () => void
  onRestart: () => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  quiz: WrittenQuizState
}

export function WrittenQuizView({
  answerDraft,
  card,
  onAnswerChange,
  onExit,
  onNext,
  onRestart,
  onSubmit,
  quiz,
}: WrittenQuizViewProps) {
  if (quiz.phase === 'finished') {
    return (
      <WrittenQuizFinished
        onExit={onExit}
        onRestart={onRestart}
        results={quiz.results}
      />
    )
  }

  if (card === null) {
    return (
      <div className="card empty-state">
        <h2 className="card__title">کارت آزمون پیدا نشد</h2>
        <p className="meta">
          ممکن است این کارت حذف شده باشد. آزمون را دوباره شروع کنید.
        </p>
        <div className="cluster">
          <button
            className="button button--primary"
            onClick={onRestart}
            type="button"
          >
            شروع دوبارهٔ آزمون نوشتاری
          </button>
          <button
            className="button button--ghost"
            onClick={onExit}
            type="button"
          >
            بازگشت به حالت مطالعه
          </button>
        </div>
      </div>
    )
  }

  if (quiz.phase === 'feedback') {
    return (
      <WrittenQuizFeedback
        card={card}
        correct={quiz.correct}
        expected={card.answer}
        index={quiz.index}
        onExit={onExit}
        onNext={onNext}
        submitted={quiz.submitted}
        total={quiz.cardIds.length}
      />
    )
  }

  return (
    <WrittenQuizAsking
      key={quiz.index}
      answerDraft={answerDraft}
      card={card}
      index={quiz.index}
      total={quiz.cardIds.length}
      onAnswerChange={onAnswerChange}
      onExit={onExit}
      onSubmit={onSubmit}
    />
  )
}
