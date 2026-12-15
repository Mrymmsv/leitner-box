import { useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { ActionResult } from '../state/leitnerState'
import { useLeitner } from '../state/leitnerContext'
import { selectDeck } from '../state/leitnerState'
import type { ImportIssue } from '../types/leitner'

const INTERVAL_UNITS = [
  { value: 'day', label: 'روز' },
  { value: 'minute', label: 'دقیقه' },
] as const

const IMPORT_FAILURE: Extract<ActionResult, { ok: false }> = {
  ok: false,
  error: 'import-invalid',
  issues: [{ code: 'invalid-format', path: '$' }],
}

const IMPORT_ISSUE_MESSAGES: Record<ImportIssue['code'], string> = {
  'invalid-json': 'متن JSON نامعتبر است.',
  'invalid-format': 'ساختار فایل پشتیبان معتبر نیست.',
  'unsupported-version': 'نسخهٔ پشتیبان پشتیبانی نمی‌شود.',
  'invalid-field': 'مقدار یکی از فیلدها نامعتبر است.',
  'duplicate-deck-id': 'شناسهٔ مجموعه تکراری است.',
  'duplicate-deck-name': 'نام مجموعه تکراری است.',
  'duplicate-card-id': 'شناسهٔ کارت تکراری است.',
  'missing-deck-ref': 'کارت به مجموعهٔ ناموجودی ارجاع دارد.',
  'invalid-box': 'شمارهٔ جعبه معتبر نیست (باید ۱ تا ۵ باشد).',
  'invalid-timestamp': 'مقدار زمان نامعتبر است.',
  'invalid-cloze': 'دادهٔ کارت جای خالی نامعتبر است.',
}

type CopyStatus = 'idle' | 'success' | 'error'
type ImportStatus =
  | { kind: 'idle' }
  | { kind: 'success' }
  | { kind: 'error'; issues: readonly ImportIssue[] }

function cancelOnEscape(event: KeyboardEvent<HTMLElement>, cancel: () => void): void {
  if (event.key === 'Escape') {
    cancel()
  }
}

export function SettingsPage() {
  const { state, actions } = useLeitner()
  const session = state.session
  const sessionDeck = session === null ? null : selectDeck(state, session.deckId)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle')
  const [importRawText, setImportRawText] = useState('')
  const [importFileName, setImportFileName] = useState<string | null>(null)
  const [showImportConfirm, setShowImportConfirm] = useState(false)
  const [importStatus, setImportStatus] = useState<ImportStatus>({ kind: 'idle' })
  const [showClearSessionConfirm, setShowClearSessionConfirm] = useState(false)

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

  async function handleCopy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(actions.exportBackupJson())
      setCopyStatus('success')
    } catch {
      setCopyStatus('error')
    }
  }

  function cancelImport(): void {
    setShowImportConfirm(false)
  }

  function cancelClearSession(): void {
    setShowClearSessionConfirm(false)
  }

  function requestImport(): void {
    if (importRawText.trim().length === 0) {
      return
    }
    setImportStatus({ kind: 'idle' })
    setShowImportConfirm(true)
  }

  function confirmImport(): void {
    const result = actions.importBackupJson(importRawText)
    setShowImportConfirm(false)
    if (result.ok) {
      setImportRawText('')
      setImportFileName(null)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      setImportStatus({ kind: 'success' })
      return
    }
    if (result.error === IMPORT_FAILURE.error && result.issues) {
      setImportStatus({ kind: 'error', issues: result.issues })
      return
    }
    if (IMPORT_FAILURE.issues) {
      setImportStatus({ kind: 'error', issues: IMPORT_FAILURE.issues })
    }
  }

  function handleImportTextChange(value: string): void {
    setImportRawText(value)
    setImportFileName(null)
    setShowImportConfirm(false)
    setImportStatus({ kind: 'idle' })
  }

  async function handleFileChange(file: File | undefined): Promise<void> {
    if (file === undefined) {
      return
    }
    const text = await file.text()
    setImportRawText(text)
    setImportFileName(file.name)
    setShowImportConfirm(false)
    setImportStatus({ kind: 'idle' })
  }

  function handleClearSession(): void {
    if (state.session === null) {
      return
    }
    actions.clearSession()
    setShowClearSessionConfirm(false)
  }

  return (
    <section className="page">
      <header className="page__header">
        <p className="page__eyebrow">تنظیمات و پشتیبان گیری</p>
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
          فاصله های مرور مناسب است. تغییر واحد، زمان های مرور ثبت شدهٔ پیشین را
          دوباره محاسبه نمی کند.
        </p>
      </div>

      <div className="card stack">
        <h2 className="card__title">پشتیبان گیری</h2>
        <p className="meta">
          یک فایل JSON از همهٔ مجموعه ها و کارت های ذخیره شده دریافت کنید.
        </p>
        <div className="cluster">
          <button
            className="button button--primary"
            onClick={handleExport}
            type="button"
          >
            دانلود فایل پشتیبان (JSON)
          </button>
          <button className="button" onClick={handleCopy} type="button">
            کپی متن JSON
          </button>
        </div>
        {copyStatus === 'idle' ? null : (
          <p
            className={copyStatus === 'success' ? 'status-line' : 'field__error'}
            role="status"
          >
            {copyStatus === 'success'
              ? 'متن پشتیبان در کلیپ بورد کپی شد.'
              : 'کپی نشد؛ لطفاً دوباره تلاش کنید یا فایل پشتیبان را دانلود کنید.'}
          </p>
        )}
      </div>

      <div className="card stack">
        <h2 className="card__title">وارد کردن پشتیبان</h2>
        <p className="meta">
          می توانید یک فایل JSON انتخاب کنید یا متن پشتیبان را جایگذاری کنید.
          وارد کردن معتبر، همهٔ مجموعه ها و کارت های کنونی را جایگزین می کند و
          جلسهٔ مطالعهٔ جاری را پاک می کند؛ تنظیمات دست نخورده می ماند.
        </p>
        <div className="stack">
          <label className="field">
            <span className="field__label">فایل پشتیبان JSON</span>
            <input
              accept=".json,application/json"
              onChange={(event) => handleFileChange(event.target.files?.[0])}
              ref={fileInputRef}
              type="file"
            />
          </label>
          {importFileName === null ? null : (
            <p className="meta">فایل انتخاب شده: {importFileName}</p>
          )}
          <label className="field">
            <span className="field__label">متن پشتیبان JSON</span>
            <textarea
              onChange={(event) => handleImportTextChange(event.target.value)}
              placeholder="متن JSON پشتیبان را اینجا جایگذاری کنید"
              value={importRawText}
            />
          </label>
          <div className="cluster">
            <button
              className="button button--primary"
              disabled={importRawText.trim().length === 0}
              onClick={requestImport}
              type="button"
            >
              بررسی و وارد کردن پشتیبان
            </button>
          </div>
        </div>

        {showImportConfirm ? (
          <div
            aria-describedby="import-confirm-description"
            aria-labelledby="import-confirm-title"
            className="confirm-box confirm-box--inline"
            onKeyDown={(event) => cancelOnEscape(event, cancelImport)}
            role="alertdialog"
          >
            <p className="confirm-box__title" id="import-confirm-title">
              جایگزینی کامل داده ها
            </p>
            <p id="import-confirm-description">
              در صورت معتبر بودن پشتیبان، همهٔ مجموعه ها و کارت های موجود
              جایگزین می شوند و هر جلسهٔ مطالعهٔ جاری پاک می شود. تنظیمات تغییری
              نخواهد کرد. آیا ادامه میدهید؟
            </p>
            <div className="cluster confirm-box__actions">
              <button
                autoFocus
                className="button"
                onClick={cancelImport}
                type="button"
              >
                انصراف
              </button>
              <button
                className="button button--danger"
                onClick={confirmImport}
                type="button"
              >
                ادامه و جایگزینی
              </button>
            </div>
          </div>
        ) : null}

        {importStatus.kind === 'success' ? (
          <p className="status-line" role="status">
            پشتیبان با موفقیت وارد شد و داده های قبلی جایگزین شدند.
          </p>
        ) : null}
        {importStatus.kind === 'error' ? (
          <div className="stack">
            <p className="field__error">وارد کردن پشتیبان انجام نشد.</p>
            <p className="meta">
              داده های موجود تغییری نکرده اند. لطفاً موارد خطا را بررسی کنید:
            </p>
            <ul className="list-reset import-issue-list">
              {importStatus.issues.map((issue, index) => (
                <li key={`${issue.code}-${issue.path}-${index}`}>
                  <span>{IMPORT_ISSUE_MESSAGES[issue.code]}</span>
                  <span> · مسیر: </span>
                  <code dir="ltr">{issue.path}</code>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className="card stack">
        <h2 className="card__title">جلسهٔ مطالعه</h2>
        {session === null ? (
          <p className="meta">جلسهٔ ذخیره شده ای وجود ندارد.</p>
        ) : (
          <>
            <p className="meta">
              وضعیت: {session.status === 'active' ? 'در جریان' : 'پایان یافته'}
              {sessionDeck === null ? '' : ` · مجموعهٔ «${sessionDeck.name}»`}
            </p>
            {showClearSessionConfirm ? null : (
              <div className="cluster">
                <button
                  className="button button--danger"
                  onClick={() => setShowClearSessionConfirm(true)}
                  type="button"
                >
                  پاک کردن جلسه
                </button>
              </div>
            )}
            {showClearSessionConfirm ? (
              <div
                aria-describedby="clear-session-confirm-description"
                aria-labelledby="clear-session-confirm-title"
                className="confirm-box confirm-box--inline"
                onKeyDown={(event) => cancelOnEscape(event, cancelClearSession)}
                role="alertdialog"
              >
                <p className="confirm-box__title" id="clear-session-confirm-title">
                  پاک کردن جلسهٔ مطالعه
                </p>
                <p id="clear-session-confirm-description">
                  با پاک کردن جلسه، پیشرفت آن از بین می رود. آیا ادامه می دهید؟
                </p>
                <div className="cluster confirm-box__actions">
                  <button
                    autoFocus
                    className="button"
                    onClick={cancelClearSession}
                    type="button"
                  >
                    انصراف
                  </button>
                  <button
                    className="button button--danger"
                    onClick={handleClearSession}
                    type="button"
                  >
                    پاک کردن جلسه
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  )
}
