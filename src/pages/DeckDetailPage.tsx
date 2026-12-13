import { Link, useParams } from 'react-router-dom'
import { formatDate, formatNumber } from '../lib/format'
import { useNow } from '../lib/useNow'
import { useLeitner } from '../state/leitnerContext'
import { selectDeckSummary } from '../state/leitnerState'

export function DeckDetailPage() {
  const { deckId } = useParams()
  const { state } = useLeitner()
  const now = useNow()
  const summary = deckId === undefined ? null : selectDeckSummary(state, deckId, now)

  if (summary === null) {
    return (
      <section className="page">
        <div className="card empty-state">
          <h1 className="page__title">مجموعه پیدا نشد</h1>
          <p className="meta">این مجموعه حذف شده است یا نشانی صفحه درست نیست.</p>
          <Link className="button button--primary" to="/">
            بازگشت به مجموعه‌ها
          </Link>
        </div>
      </section>
    )
  }

  const { deck, totalCards, dueCards, nextDueAt } = summary

  return (
    <section className="page">
      <header className="page__header">
        <p className="page__eyebrow">
          <Link to="/">مجموعه‌ها</Link>
        </p>
        <h1 className="page__title">{deck.name}</h1>
      </header>

      <div className="card stack">
        <p className="meta">{formatNumber(totalCards)} کارت در این مجموعه</p>
        <p className="meta">{formatNumber(dueCards)} کارت آمادهٔ مرور</p>
        {nextDueAt === null ? null : (
          <p className="meta">مرور بعدی: {formatDate(nextDueAt)}</p>
        )}
        <div className="cluster">
          <Link className="button button--primary" to={`/study/${deck.id}`}>
            شروع مطالعه
          </Link>
          <Link className="button" to="/">
            بازگشت به مجموعه‌ها
          </Link>
        </div>
        {dueCards === 0 ? (
          <p className="meta">
            کارت سررسیده‌ای برای مطالعه موجود نیست؛ بعداً سر بزنید.
          </p>
        ) : null}
      </div>
    </section>
  )
}
