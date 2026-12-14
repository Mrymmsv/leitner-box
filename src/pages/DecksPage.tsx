import { useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { formatDate, formatNumber } from '../lib/format'
import { useNow } from '../lib/useNow'
import { useLeitner } from '../state/leitnerContext'
import { selectCardStats, selectDeckSummaries } from '../state/leitnerState'
import type { StateErrorCode } from '../state/leitnerState'

const DECK_ERROR_MESSAGES: Partial<Record<StateErrorCode, string>> = {
  'deck-name-empty': 'نام مجموعه نمی‌تواند خالی باشد.',
  'deck-name-duplicate': 'مجموعه‌ای با این نام از قبل وجود دارد.',
  'deck-not-found': 'این مجموعه پیدا نشد؛ ممکن است حذف شده باشد.',
}

function describeDeckError(code: StateErrorCode): string {
  return (
    DECK_ERROR_MESSAGES[code] ?? 'انجام این کار ممکن نشد؛ دوباره تلاش کنید.'
  )
}

function cancelOnEscape(
  event: KeyboardEvent<HTMLElement>,
  onCancel: () => void,
): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    onCancel()
  }
}

export function DecksPage() {
  const { state, actions } = useLeitner()
  const now = useNow()
  const summaries = selectDeckSummaries(state, now)
  const stats = selectCardStats(state, now)
  const session = state.session
  const activeSession =
    session !== null && session.status === 'active' ? session : null
  const activeSessionDeck =
    activeSession === null
      ? null
      : (state.decks.find((deck) => deck.id === activeSession.deckId) ?? null)

  const [name, setName] = useState('')
  const [createError, setCreateError] = useState<string | null>(null)
  const [renamingDeckId, setRenamingDeckId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renameError, setRenameError] = useState<string | null>(null)
  const [pendingDeleteDeckId, setPendingDeleteDeckId] = useState<string | null>(
    null,
  )
  const [deckActionError, setDeckActionError] = useState<string | null>(null)
  const [status, setStatus] = useState('')

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    setStatus('')
    const result = actions.createDeck(name)
    if (result.ok) {
      const createdName = name.trim()
      setName('')
      setCreateError(null)
      setStatus(`مجموعهٔ «${createdName}» ساخته شد.`)
      return
    }
    setCreateError(describeDeckError(result.error))
  }

  function startRename(deckId: string, currentName: string): void {
    setStatus('')
    setPendingDeleteDeckId(null)
    setDeckActionError(null)
    setRenamingDeckId(deckId)
    setRenameValue(currentName)
    setRenameError(null)
  }

  function cancelRename(): void {
    setRenamingDeckId(null)
    setRenameValue('')
    setRenameError(null)
  }

  function handleRenameSubmit(
    event: FormEvent<HTMLFormElement>,
    deckId: string,
  ): void {
    event.preventDefault()
    setStatus('')
    const result = actions.renameDeck(deckId, renameValue)
    if (result.ok) {
      const nextName = renameValue.trim()
      cancelRename()
      setStatus(`نام مجموعه به «${nextName}» تغییر کرد.`)
      return
    }
    setRenameError(describeDeckError(result.error))
  }

  function requestDelete(deckId: string): void {
    setStatus('')
    setRenamingDeckId(null)
    setRenameError(null)
    setDeckActionError(null)
    setPendingDeleteDeckId(deckId)
  }

  function cancelDelete(): void {
    setPendingDeleteDeckId(null)
    setDeckActionError(null)
  }

  function confirmDelete(deckId: string, deckName: string): void {
    const result = actions.deleteDeck(deckId)
    if (result.ok) {
      setPendingDeleteDeckId(null)
      setDeckActionError(null)
      setStatus(`مجموعهٔ «${deckName}» حذف شد.`)
      return
    }
    setDeckActionError(describeDeckError(result.error))
  }

  return (
    <section className="page">
      <header className="page__header">
        <p className="page__eyebrow">مرور کارت‌ها با جعبه‌های لایتنر</p>
        <h1 className="page__title">مجموعه‌ها</h1>
      </header>

      <p aria-live="polite" className="status-line" role="status">
        {status}
      </p>

      {activeSession === null ? null : (
        <div className="banner banner--accent">
          <div className="banner__content">
            <p className="banner__title">جلسهٔ مطالعهٔ ناتمام دارید</p>
            <p className="meta">
              مجموعهٔ «
              {activeSessionDeck === null ? 'نامشخص' : activeSessionDeck.name}»
              · {formatNumber(activeSession.answers.length)} از{' '}
              {formatNumber(activeSession.queueCardIds.length)} کارت
            </p>
          </div>
          <Link
            className="button button--primary"
            to={`/study/${activeSession.deckId}`}
          >
            ادامهٔ مطالعه
          </Link>
        </div>
      )}

      {summaries.length === 0 ? null : (
        <dl className="stat-grid">
          <div className="stat">
            <dt className="stat__label">مجموعه‌ها</dt>
            <dd className="stat__value">{formatNumber(summaries.length)}</dd>
          </div>
          <div className="stat">
            <dt className="stat__label">کارت‌ها</dt>
            <dd className="stat__value">{formatNumber(stats.total)}</dd>
          </div>
          <div className="stat">
            <dt className="stat__label">آمادهٔ مرور</dt>
            <dd className="stat__value">{formatNumber(stats.due)}</dd>
          </div>
        </dl>
      )}

      <form className="card form" onSubmit={handleCreateSubmit}>
        <h2 className="card__title">افزودن مجموعه</h2>
        <div className="form__row">
          <div className="field">
            <label className="field__label" htmlFor="new-deck-name">
              نام مجموعه
            </label>
            <input
              aria-describedby={
                createError === null ? undefined : 'new-deck-error'
              }
              aria-invalid={createError !== null}
              autoComplete="off"
              id="new-deck-name"
              name="deckName"
              onChange={(event) => {
                setName(event.target.value)
                setCreateError(null)
                setStatus('')
              }}
              placeholder="مثلاً واژگان انگلیسی"
              type="text"
              value={name}
            />
          </div>
          <button className="button button--primary" type="submit">
            افزودن
          </button>
        </div>
        {createError === null ? null : (
          <p className="field__error" id="new-deck-error" role="alert">
            {createError}
          </p>
        )}
      </form>

      {summaries.length === 0 ? (
        <div className="card empty-state">
          <h2 className="card__title">هنوز مجموعه‌ای ندارید</h2>
          <p className="meta">
            با فرم بالا نخستین مجموعه را بسازید؛ بعد از آن می‌توانید کارت اضافه
            کنید.
          </p>
        </div>
      ) : (
        <ul className="deck-grid list-reset">
          {summaries.map((summary) => {
            const deck = summary.deck
            const isRenaming = renamingDeckId === deck.id
            const isConfirmingDelete = pendingDeleteDeckId === deck.id
            const hasSessionHere =
              activeSession !== null && activeSession.deckId === deck.id

            return (
              <li key={deck.id}>
                <article className="card deck-card">
                  {isRenaming ? (
                    <form
                      className="form"
                      onSubmit={(event) => handleRenameSubmit(event, deck.id)}
                    >
                      <div className="form__row">
                        <div className="field">
                          <label
                            className="field__label"
                            htmlFor={`rename-deck-${deck.id}`}
                          >
                            نام تازهٔ مجموعه
                          </label>
                          <input
                            aria-describedby={
                              renameError === null
                                ? undefined
                                : `rename-deck-error-${deck.id}`
                            }
                            aria-invalid={renameError !== null}
                            autoComplete="off"
                            autoFocus
                            id={`rename-deck-${deck.id}`}
                            onChange={(event) => {
                              setRenameValue(event.target.value)
                              setRenameError(null)
                              setStatus('')
                            }}
                            onKeyDown={(event) =>
                              cancelOnEscape(event, cancelRename)
                            }
                            type="text"
                            value={renameValue}
                          />
                        </div>
                        <button
                          className="button button--primary"
                          type="submit"
                        >
                          ذخیره
                        </button>
                        <button
                          className="button"
                          onClick={cancelRename}
                          type="button"
                        >
                          انصراف
                        </button>
                      </div>
                      {renameError === null ? null : (
                        <p
                          className="field__error"
                          id={`rename-deck-error-${deck.id}`}
                          role="alert"
                        >
                          {renameError}
                        </p>
                      )}
                    </form>
                  ) : (
                    <h2 className="card__title">
                      <Link to={`/decks/${deck.id}`}>{deck.name}</Link>
                    </h2>
                  )}

                  <p className="meta">
                    {formatNumber(summary.totalCards)} کارت ·{' '}
                    {formatNumber(summary.dueCards)} آمادهٔ مرور
                  </p>

                  {summary.totalCards === 0 ? (
                    <p className="meta">هنوز کارتی ندارد.</p>
                  ) : summary.dueCards === 0 &&
                    summary.nextDueAt !== null ? (
                    <p className="meta">
                      مرور بعدی: {formatDate(summary.nextDueAt)}
                    </p>
                  ) : null}

                  {isConfirmingDelete ? (
                    <div
                      aria-describedby={`delete-deck-desc-${deck.id}`}
                      aria-labelledby={`delete-deck-title-${deck.id}`}
                      className="confirm-box"
                      role="alertdialog"
                    >
                      <p
                        className="confirm-box__title"
                        id={`delete-deck-title-${deck.id}`}
                      >
                        حذف مجموعهٔ «{deck.name}»؟
                      </p>
                      <p
                        className="meta"
                        id={`delete-deck-desc-${deck.id}`}
                      >
                        {summary.totalCards === 0
                          ? 'این مجموعه هیچ کارتی ندارد.'
                          : `همهٔ ${formatNumber(summary.totalCards)} کارت این مجموعه هم برای همیشه حذف می‌شود.`}
                      </p>
                      {hasSessionHere ? (
                        <p className="meta">
                          جلسهٔ مطالعهٔ فعال این مجموعه هم پایان می‌یابد.
                        </p>
                      ) : null}
                      <p className="meta">این کار قابل بازگشت نیست.</p>
                      {deckActionError === null ? null : (
                        <p className="field__error" role="alert">
                          {deckActionError}
                        </p>
                      )}
                      <div className="cluster">
                        <button
                          className="button button--danger"
                          onClick={() => confirmDelete(deck.id, deck.name)}
                          type="button"
                        >
                          حذف قطعی
                        </button>
                        <button
                          autoFocus
                          className="button"
                          onClick={cancelDelete}
                          type="button"
                        >
                          انصراف
                        </button>
                      </div>
                    </div>
                  ) : isRenaming ? null : (
                    <div className="cluster">
                      <Link
                        className="button button--primary"
                        to={`/study/${deck.id}`}
                      >
                        شروع مطالعه
                      </Link>
                      <Link
                        className="button"
                        to={`/decks/${deck.id}`}
                      >
                        مشاهدهٔ کارت‌ها
                      </Link>
                      <button
                        className="button button--ghost"
                        onClick={() => startRename(deck.id, deck.name)}
                        type="button"
                      >
                        تغییر نام
                      </button>
                      <button
                        className="button button--danger"
                        onClick={() => requestDelete(deck.id)}
                        type="button"
                      >
                        حذف مجموعه
                      </button>
                    </div>
                  )}

                  {!isConfirmingDelete &&
                  !isRenaming &&
                  summary.totalCards > 0 &&
                  summary.dueCards === 0 ? (
                    <p className="meta">
                      کارت سررسیده‌ای برای مطالعه موجود نیست؛ بعداً سر بزنید.
                    </p>
                  ) : null}
                </article>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
