import { Link } from 'react-router-dom'
import { ConfirmBox } from '../ConfirmBox'

interface StudyOtherSessionViewProps {
  abandonConfirmOpen: boolean
  activeDeckId: string
  activeDeckName: string | null
  onCancelAbandon: () => void
  onConfirmAbandon: () => void
  onRequestAbandon: () => void
}

export function StudyOtherSessionView({
  abandonConfirmOpen,
  activeDeckId,
  activeDeckName,
  onCancelAbandon,
  onConfirmAbandon,
  onRequestAbandon,
}: StudyOtherSessionViewProps) {
  return (
    <div className="card stack">
      <h2 className="card__title">یک جلسهٔ دیگر در جریان است</h2>
      <p className="meta">
        {activeDeckName === null
          ? 'جلسهٔ یک مجموعهٔ دیگر'
          : `جلسهٔ «${activeDeckName}»`}{' '}
        هنوز تمام نشده است. برای مطالعهٔ این مجموعه، ابتدا آن جلسه را ادامه دهید
        یا آن را پاک کنید.
      </p>
      <div className="cluster">
        <Link className="button button--primary" to={`/study/${activeDeckId}`}>
          ادامهٔ جلسهٔ جاری
        </Link>
        {abandonConfirmOpen ? null : (
          <button
            className="button button--danger"
            onClick={onRequestAbandon}
            type="button"
          >
            {'پاک‌کردن جلسهٔ جاری'}
          </button>
        )}
      </div>
      {abandonConfirmOpen ? (
        <ConfirmBox
          cancelLabel="انصراف"
          confirmLabel="بله، جلسه را پاک کن"
          description="با پاک‌کردن این جلسه، پاسخ‌های ثبت‌شدهٔ آن از بین می‌رود و می‌توانید همین‌جا مطالعه را شروع کنید."
          onCancel={onCancelAbandon}
          onConfirm={onConfirmAbandon}
          title="جلسهٔ جاری پاک شود؟"
        />
      ) : null}
    </div>
  )
}
