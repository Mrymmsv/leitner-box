import type { StateErrorCode } from '../state/leitnerState'

export const STATE_ERROR_MESSAGES: Record<StateErrorCode, string> = {
  'deck-name-empty': 'نام مجموعه نمی‌تواند خالی باشد.',
  'deck-name-duplicate': 'مجموعه‌ای با این نام از قبل وجود دارد.',
  'deck-not-found': 'این مجموعه پیدا نشد؛ ممکن است حذف شده باشد.',
  'card-not-found': 'این کارت پیدا نشد؛ ممکن است حذف شده باشد.',
  'card-kind-mismatch': 'نوع کارت با این ویرایش هم‌خوانی ندارد.',
  'card-fields-empty': 'متن پرسش و پاسخ نمی‌توانند خالی باشند.',
  'cloze-parse-failed':
    'قالب جای‌خالی معتبر نیست؛ خطا را زیر کادر قالب ببینید.',
  'cloze-group-not-found': 'کارت‌های این گروه جای‌خالی پیدا نشدند.',
  'no-due-cards': 'برای این مجموعه کارت سررسیده‌ای وجود ندارد.',
  'session-already-active': 'یک جلسه‌ی مطالعه‌ی دیگر در جریان است.',
  'session-not-active': 'جلسه‌ای در جریان نیست.',
  'stale-card': 'وضعیت این کارت تغییر کرده است؛ دوباره تلاش کنید.',
  'timeout-not-allowed': 'ثبت پایان زمان در حالت عادی مجاز نیست.',
  'import-invalid': 'پشتیبان وارد شده معتبر نیست.',
}

export function describeStateError(code: StateErrorCode): string {
  return STATE_ERROR_MESSAGES[code] ?? 'انجام این کار ممکن نشد؛ دوباره تلاش کنید.'
}
