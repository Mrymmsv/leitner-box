import { useLeitner } from '../state/leitnerContext'
import type { StorageWriteFailure } from '../state/leitnerState'
import type { StorageIssue, StorageKey } from '../types/leitner'

const STORAGE_KEY_LABELS: Record<StorageKey, string> = {
  leitner_decks: 'مجموعه‌ها',
  leitner_cards: 'کارت‌ها',
  leitner_session: 'جلسهٔ مطالعه',
  leitner_settings: 'تنظیمات',
}

const WRITE_ERROR_MESSAGES: Record<StorageWriteFailure, string> = {
  'quota-exceeded':
    'فضای ذخیره‌سازی مرورگر پر شده است؛ آخرین تغییرات ذخیره نشد. با پاک‌کردن داده‌های اضافی دوباره تلاش کنید.',
  'storage-unavailable':
    'مرورگر اجازهٔ ذخیره‌سازی نمی‌دهد؛ تغییرات پس از بستن صفحه از بین می‌رود.',
}

function describeStorageIssue(issue: StorageIssue): string {
  const label = STORAGE_KEY_LABELS[issue.key]
  if (issue.kind === 'corrupt-json') {
    return `داده‌های «${label}» خوانا نبود و با مقدار پیش‌فرض بازیابی شد.`
  }
  return `${label}: ${String(issue.count)} رکورد ناخوانا حذف شد.`
}

export function StorageBanner() {
  const { state, actions } = useLeitner()
  const writeError = state.writeError
  const hasStorageIssues = state.storageIssues.length > 0

  if (!hasStorageIssues && writeError === null) {
    return null
  }

  return (
    <div className="banner-stack">
      {hasStorageIssues ? (
        <div className="banner" role="status" aria-live="polite">
          <div className="banner__content">
            <p className="banner__title">
              داده‌های ذخیره‌شده با هشدار بازیابی شد
            </p>
            <ul className="banner__list">
              {state.storageIssues.map((issue, index) => (
                <li key={`${issue.key}-${issue.kind}-${String(index)}`}>
                  {describeStorageIssue(issue)}
                </li>
              ))}
            </ul>
          </div>
          <button
            aria-label="بستن هشدار"
            className="banner__dismiss"
            onClick={() => actions.dismissStorageIssues()}
            type="button"
          >
            ×
          </button>
        </div>
      ) : null}

      {writeError === null ? null : (
        <div className="banner banner--danger" role="status" aria-live="polite">
          <div className="banner__content">
            <p className="banner__title">{WRITE_ERROR_MESSAGES[writeError]}</p>
          </div>
          <button
            aria-label="بستن هشدار"
            className="banner__dismiss"
            onClick={() => actions.dismissWriteError()}
            type="button"
          >
            ×
          </button>
        </div>
      ) }
    </div>
  )
}
