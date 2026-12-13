import { useLeitner } from '../state/leitnerContext'
import { selectDeck } from '../state/leitnerState'

const INTERVAL_UNITS = [
  { value: 'day', label: 'روز' },
  { value: 'minute', label: 'دقیقه' },
] as const

export function SettingsPage() {
  const { state, actions } = useLeitner()
  const session = state.session
  const sessionDeck = session === null ? null : selectDeck(state, session.deckId)

  function handleExport(): void {
    const json = actions.exportBackupJson()
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    const today = new Date().toISOString().slice(0, 10)
    anchor.href = url
    anchor.download = `leitner-backup-${today}.json`
    document.body.append(anchor)
    try {
      anchor.click()
    } finally {
      anchor.remove()
      URL.revokeObjectURL(url)
    }
  }

  function handleClearSession(): void {
    if (state.session === null) {
      return
    }
    const confirmed = window.confirm(
      'با پاک‌کردن جلسه، پیشرفت آن از بین می‌رود. ادامه می‌دهید؟',
    )
    if (!confirmed) {
      return
    }
    actions.clearSession()
  }

  return (
    <section className="page">
      <header className="page__header">
        <p className="page__eyebrow">تنظیمات و پشتیبان‌گیری</p>
        <h1 className="page__title">تنظیمات</h1>
      </header>

      <div className="card stack">
        <fieldset className="field-group">
          <legend className="field__label">واحد فاصلهٔ مرور</legend>
          <div className="cluster">
            {INTERVAL_UNITS.map((unit) => (
              <label className="radio" key={unit.value}>
                <input
                  checked={state.settings.intervalUnit === unit.value}
                  name="interval-unit"
                  onChange={() => actions.setIntervalUnit(unit.value)}
                  type="radio"
                  value={unit.value}
                />
                <span>{unit.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="meta">
          واحد «روز» برای استفادهٔ روزانه و واحد «دقیقه» برای آزمودن سریع
          فاصله‌های مرور مناسب است.
        </p>
      </div>

      <div className="card stack">
        <h2 className="card__title">پشتیبان‌گیری</h2>
        <p className="meta">
          یک فایل JSON از همهٔ مجموعه‌ها و کارت‌های ذخیره‌شده دریافت کنید.
        </p>
        <div className="cluster">
          <button
            className="button button--primary"
            onClick={handleExport}
            type="button"
          >
            دریافت پشتیبان JSON
          </button>
        </div>
      </div>

      <div className="card stack">
        <h2 className="card__title">جلسهٔ مطالعه</h2>
        {session === null ? (
          <p className="meta">جلسهٔ ذخیره‌شده‌ای وجود ندارد.</p>
        ) : (
          <>
            <p className="meta">
              وضعیت: {session.status === 'active' ? 'در جریان' : 'پایان‌یافته'}
              {sessionDeck === null ? '' : ` · مجموعهٔ «${sessionDeck.name}»`}
            </p>
            <div className="cluster">
              <button
                className="button button--danger"
                onClick={handleClearSession}
                type="button"
              >
                پاک‌کردن جلسه
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
