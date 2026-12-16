import { Link } from 'react-router-dom'

export function StudyNotFound() {
  return (
    <section className="page">
      <div className="card empty-state">
        <h1 className="page__title">مجموعه پیدا نشد</h1>
        <p className="meta">
          نشانی این صفحه معتبر نیست یا مجموعه حذف شده است.
        </p>
        <Link className="button button--primary" to="/">
          {'بازگشت به مجموعه‌ها'}
        </Link>
      </div>
    </section>
  )
}
