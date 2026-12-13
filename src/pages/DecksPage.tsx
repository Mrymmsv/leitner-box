import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { formatDate, formatNumber } from '../lib/format'
import { useNow } from '../lib/useNow'
import { useLeitner } from '../state/leitnerContext'
import { selectDeckSummaries } from '../state/leitnerState'
import type { StateErrorCode } from '../state/leitnerState'

const DECK_ERROR_MESSAGES: Partial<Record<StateErrorCode, string>> = {
  'deck-name-empty': 'نام مجموعه نمی‌تواند خالی باشد.',
  'deck-name-duplicate': 'مجموعه‌ای با این نام از قبل وجود دارد.',
}

export function DecksPage() {
  const { state, actions } = useLeitner()
  const now = useNow()
  const [name, setName] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const summaries = selectDeckSummaries(state, now)

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const result = actions.createDeck(name)
    if (result.ok) {
      setName('')
      setErrorMessage(null)
      return
    }
    setErrorMessage(
      DECK_ERROR_MESSAGES[result.error] ?? 'ساخت مجموعه ممکن نشد؛ دوباره تلاش کنید.',
    )
  }

  return (
    <section className="page">
      <header className="page__header">
        <p className="page__eyebrow">مرور کارت‌ها با جعبه‌های لایتنر</p>
        <h1 className="page__title">مجموعه‌ها</h1>
      </header>

      <form className="card form" onSubmit={handleSubmit}>
        <h2 className="card__title">افزودن مجموعه</h2>
        <div className="form__row">
          <div className="field">
            <label className="field__label" htmlFor="new-deck-name">
              نام مجموعه
            </label>
            <input
              aria-describedby={errorMessage === null ? undefined : 'new-deck-error'}
              aria-invalid={errorMessage !== null}
              autoComplete="off"
              id="new-deck-name"
              name="deckName"
              onChange={(event) => setName(event.target.value)}
              placeholder="مثلاً واژگان انگلیسی"
              type="text"
              value={name}
            />
          </div>
          <button className="button button--primary" type="submit">
            افزودن
          </button>
        </div>
        {errorMessage === null ? null : (
          <p className="field__error" id="new-deck-error" role="alert">
            {errorMessage}
          </p>
        )}
      </form>

      {summaries.length === 0 ? (
        <div className="card empty-state">
          <h2 className="card__title">هنوز مجموعه‌ای ندارید</h2>
          <p className="meta">با فرم بالا نخستین مجموعه را بسازید.</p>
        </div>
      ) : (
        <ul className="deck-grid list-reset">
          {summaries.map((summary) => (
            <li key={summary.deck.id}>
              <article className="card deck-card">
                <h2 className="card__title">
                  <Link to={`/decks/${summary.deck.id}`}>{summary.deck.name}</Link>
                </h2>
                <p className="meta">
                  {formatNumber(summary.totalCards)} کارت ·{' '}
                  {formatNumber(summary.dueCards)} آمادهٔ مرور
                </p>
                {summary.dueCards === 0 && summary.nextDueAt !== null ? (
                  <p className="meta">مرور بعدی: {formatDate(summary.nextDueAt)}</p>
                ) : null}
                <div className="cluster">
                  <Link
                    className="button button--primary"
                    to={`/study/${summary.deck.id}`}
                  >
                    شروع مطالعه
                  </Link>
                  <Link className="button" to={`/decks/${summary.deck.id}`}>
                    مشاهدهٔ مجموعه
                  </Link>
                </div>
                {summary.dueCards === 0 ? (
                  <p className="meta">کارت سررسیده‌ای برای مطالعه موجود نیست.</p>
                ) : null}
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
