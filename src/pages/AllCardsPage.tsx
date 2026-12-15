import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BOXES, isCardDue } from '../domain/leitner'
import type { CardFilterCriteria } from '../domain/session'
import { filterCards } from '../domain/session'
import { formatDateTime, formatNumber } from '../lib/format'
import { useNow } from '../lib/useNow'
import { useLeitner } from '../state/leitnerContext'
import { selectCardStats } from '../state/leitnerState'
import type { BoxNumber } from '../types/leitner'

type BoxFilter = BoxNumber | 'all'
type TypeFilter = 'all' | 'basic' | 'cloze'
type DueFilter = 'all' | 'due' | 'not-due'

function parseBoxFilter(value: string): BoxFilter {
  switch (value) {
    case '1':
      return 1
    case '2':
      return 2
    case '3':
      return 3
    case '4':
      return 4
    case '5':
      return 5
    default:
      return 'all'
  }
}

function parseTypeFilter(value: string): TypeFilter {
  switch (value) {
    case 'basic':
      return 'basic'
    case 'cloze':
      return 'cloze'
    default:
      return 'all'
  }
}

function parseDueFilter(value: string): DueFilter {
  switch (value) {
    case 'due':
      return 'due'
    case 'not-due':
      return 'not-due'
    default:
      return 'all'
  }
}

function getBoxPercent(count: number, total: number): number {
  if (total === 0) {
    return 0
  }
  return Math.round((count / total) * 100)
}

export function AllCardsPage() {
  const { state } = useLeitner()
  const now = useNow()
  const stats = selectCardStats(state, now)

  const [searchText, setSearchText] = useState('')
  const [deckFilter, setDeckFilter] = useState('all')
  const [boxFilter, setBoxFilter] = useState<BoxFilter>('all')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [dueFilter, setDueFilter] = useState<DueFilter>('all')

  const criteria: CardFilterCriteria = useMemo(
    () => ({
      query: searchText,
      deckId: deckFilter === 'all' ? undefined : deckFilter,
      box: boxFilter === 'all' ? undefined : boxFilter,
      kind: typeFilter === 'all' ? undefined : typeFilter,
      dueStatus: dueFilter === 'all' ? undefined : dueFilter,
    }),
    [searchText, deckFilter, boxFilter, typeFilter, dueFilter],
  )

  const filteredCards = useMemo(
    () => filterCards(state.cards, criteria, now),
    [state.cards, criteria, now],
  )

  const hasActiveFilters =
    searchText.trim().length > 0 ||
    deckFilter !== 'all' ||
    boxFilter !== 'all' ||
    typeFilter !== 'all' ||
    dueFilter !== 'all'

  function clearFilters(): void {
    setSearchText('')
    setDeckFilter('all')
    setBoxFilter('all')
    setTypeFilter('all')
    setDueFilter('all')
  }

  return (
    <section className="page">
      <header className="page__header">
        <p className="page__eyebrow">نمای کلی کارت‌ها</p>
        <h1 className="page__title">همه کارت‌ها</h1>
      </header>

      <dl className="stat-grid">
        <div className="stat">
          <dt className="stat__label">همهٔ کارت‌ها</dt>
          <dd className="stat__value">{formatNumber(stats.total)}</dd>
        </div>
        <div className="stat">
          <dt className="stat__label">آمادهٔ مرور</dt>
          <dd className="stat__value">{formatNumber(stats.due)}</dd>
        </div>
        <div className="stat">
          <dt className="stat__label">پرسش و پاسخ</dt>
          <dd className="stat__value">{formatNumber(stats.basic)}</dd>
        </div>
        <div className="stat">
          <dt className="stat__label">جای‌خالی</dt>
          <dd className="stat__value">{formatNumber(stats.cloze)}</dd>
        </div>
      </dl>

      <div className="card stack">
        <h2 className="card__title">پراکندگی جعبه‌ها</h2>
        <ul className="list-reset stack">
          {BOXES.map((box) => (
            <li className="box-row" key={box}>
              <span>جعبهٔ {formatNumber(box)}</span>
              <span aria-hidden="true" className="box-meter">
                <span
                  className="box-meter__fill"
                  style={{ inlineSize: `${getBoxPercent(stats.byBox[box], stats.total)}%` }}
                />
              </span>
              <span className="box-row__count">{formatNumber(stats.byBox[box])}</span>
            </li>
          ))}
        </ul>
        {stats.total === 0 ? (
          <p className="meta">هنوز کارتی ثبت نشده است.</p>
        ) : null}
      </div>

      <section aria-labelledby="filters-heading" className="card stack">
        <h2 className="card__title" id="filters-heading">
          فیلترهای کارت‌ها
        </h2>
        <div className="filter-grid">
          <label className="field">
            <span className="field__label">جست‌وجو در پرسش و پاسخ</span>
            <input
              onChange={(event) => setSearchText(event.target.value)}
              type="search"
              value={searchText}
            />
          </label>
          <label className="field">
            <span className="field__label">مجموعه</span>
            <select
              onChange={(event) => setDeckFilter(event.target.value)}
              value={deckFilter}
            >
              <option value="all">همهٔ مجموعه‌ها</option>
              {state.decks.map((deck) => (
                <option key={deck.id} value={deck.id}>
                  {deck.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field__label">جعبه</span>
            <select
              onChange={(event) => setBoxFilter(parseBoxFilter(event.target.value))}
              value={boxFilter}
            >
              <option value="all">همهٔ جعبه‌ها</option>
              {BOXES.map((box) => (
                <option key={box} value={box}>
                  جعبهٔ {formatNumber(box)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field__label">نوع کارت</span>
            <select
              onChange={(event) => setTypeFilter(parseTypeFilter(event.target.value))}
              value={typeFilter}
            >
              <option value="all">همهٔ نوع‌ها</option>
              <option value="basic">عادی</option>
              <option value="cloze">جای‌خالی</option>
            </select>
          </label>
          <label className="field">
            <span className="field__label">وضعیت مرور</span>
            <select
              onChange={(event) => setDueFilter(parseDueFilter(event.target.value))}
              value={dueFilter}
            >
              <option value="all">همه</option>
              <option value="due">سررسید رسیده</option>
              <option value="not-due">هنوز سررسید نشده</option>
            </select>
          </label>
        </div>
      </section>

      <section aria-labelledby="results-heading" className="stack">
        <div className="cluster cluster--between">
          <h2 className="card__title" id="results-heading">
            کارت‌های یافت‌شده
          </h2>
          <div className="cluster">
            <span className="tag tag--muted">
              نمایش {formatNumber(filteredCards.length)} از{' '}
              {formatNumber(state.cards.length)} کارت
            </span>
            {hasActiveFilters ? (
              <button
                className="button button--ghost"
                onClick={clearFilters}
                type="button"
              >
                پاک کردن فیلترها
              </button>
            ) : null}
          </div>
        </div>

        {state.cards.length === 0 ? (
          <div className="card empty-state">
            <h3 className="card__title">هنوز کارتی در برنامه نیست</h3>
            <p className="meta">
              برای شروع، از صفحهٔ اصلی یک مجموعه بسازید و کارت به آن اضافه کنید.
            </p>
            <Link className="button button--primary" to="/">
              رفتن به صفحهٔ اصلی
            </Link>
          </div>
        ) : filteredCards.length === 0 ? (
          <div className="card empty-state">
            <h3 className="card__title">کارتی با این فیلترها پیدا نشد</h3>
            <p className="meta">
              یکی از فیلترها را تغییر دهید یا همهٔ فیلترها را پاک کنید.
            </p>
            <button
              className="button button--primary"
              onClick={clearFilters}
              type="button"
            >
              پاک کردن فیلترها
            </button>
          </div>
        ) : (
          <ul className="list-reset stack">
            {filteredCards.map((card) => {
              const deck = state.decks.find((candidate) => candidate.id === card.deckId)
              const isDue = isCardDue(card, now)

              return (
                <li key={card.id}>
                  <article className="card card-row">
                    <div className="card-row__head">
                      <div className="cluster">
                        {deck === undefined ? (
                          <span className="tag tag--muted">مجموعهٔ حذف‌شده</span>
                        ) : (
                          <Link className="tag" to={`/decks/${deck.id}`}>
                            {deck.name}
                          </Link>
                        )}
                        <span className={card.kind === 'cloze' ? 'tag tag--cloze' : 'tag'}>
                          {card.kind === 'cloze' ? 'جای\u200cخالی' : 'عادی'}
                        </span>
                        <span className="tag tag--box">
                          جعبهٔ {formatNumber(card.box)}
                        </span>
                        {isDue ? (
                          <span className="tag tag--due">سررسید رسیده</span>
                        ) : (
                          <span className="meta">
                            مرور بعدی: {formatDateTime(card.nextReviewAt)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="card-row__question">{card.question}</div>
                    <div className="card-row__answer">{card.answer}</div>
                  </article>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </section>
  )
}
