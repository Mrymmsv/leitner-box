import { useId } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

interface ConfirmBoxProps {
  cancelLabel: string
  children?: ReactNode
  confirmLabel: string
  description: ReactNode
  errorText?: string | null
  onCancel: () => void
  onConfirm: () => void
  title: string
}

export function ConfirmBox({
  cancelLabel,
  children,
  confirmLabel,
  description,
  errorText,
  onCancel,
  onConfirm,
  title,
}: ConfirmBoxProps) {
  const titleId = useId()
  const descriptionId = useId()

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      onCancel()
    }
  }

  return (
    <div
      aria-describedby={descriptionId}
      aria-labelledby={titleId}
      className="confirm-box confirm-box--inline"
      onKeyDown={handleKeyDown}
      role="alertdialog"
    >
      <p className="confirm-box__title" id={titleId}>
        {title}
      </p>
      <div className="meta" id={descriptionId}>
        {description}
        {children}
      </div>
      {errorText === null || errorText === undefined ? null : (
        <p className="field__error" role="alert">
          {errorText}
        </p>
      )}
      <div className="cluster confirm-box__actions">
        <button
          className="button button--danger"
          onClick={onConfirm}
          type="button"
        >
          {confirmLabel}
        </button>
        <button autoFocus className="button" onClick={onCancel} type="button">
          {cancelLabel}
        </button>
      </div>
    </div>
  )
}
