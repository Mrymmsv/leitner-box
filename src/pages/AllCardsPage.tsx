import { BOXES } from '../domain/leitner'
import { formatNumber } from '../lib/format'
import { useNow } from '../lib/useNow'
import { useLeitner } from '../state/leitnerContext'
import { selectCardStats } from '../state/leitnerState'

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
    </section>
  )
}
