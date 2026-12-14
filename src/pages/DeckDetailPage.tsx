import { useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ClozeTemplateField } from '../components/ClozeTemplateField'
import { parseClozeTemplate } from '../domain/cloze'
import { isCardDue } from '../domain/leitner'
import { formatDate, formatNumber } from '../lib/format'
import { useNow } from '../lib/useNow'
import { useLeitner } from '../state/leitnerContext'
import { selectDeckCards, selectDeckSummary } from '../state/leitnerState'
import type { StateErrorCode } from '../state/leitnerState'

const CARD_ERROR_MESSAGES: Partial<Record<StateErrorCode, string>> = {
  'deck-not-found': 'این مجموعه پیدا نشد؛ ممکن است حذف شده باشد.',
  'card-not-found': 'این کارت پیدا نشد؛ ممکن است حذف شده باشد.',
  'card-kind-mismatch': 'نوع کارت با این ویرایش هم‌خوانی ندارد.',
  'card-fields-empty': 'متن پرسش و پاسخ نمی‌توانند خالی باشند.',
  'cloze-parse-failed':
    'قالب جای‌خالی معتبر نیست؛ خطا را زیر کادر قالب ببینید.',
  'cloze-group-not-found': 'کارت‌های این گروه جای‌خالی پیدا نشدند.',
}

function describeCardError(code: StateErrorCode): string {
  return (
    CARD_ERROR_MESSAGES[code] ?? 'انجام این کار ممکن نشد؛ دوباره تلاش کنید.'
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

interface BasicEditDraft {
  cardId: string
  question: string
  answer: string
}

interface ClozeGroupEditDraft {
  groupId: string
  anchorCardId: string
  template: string
}

export function DeckDetailPage() {
  const { deckId } = useParams()
  const { state, actions } = useLeitner()
  const now = useNow()

  const summary =
    deckId === undefined ? null : selectDeckSummary(state, deckId, now)
  const cards = deckId === undefined ? [] : selectDeckCards(state, deckId)

  const [addMode, setAddMode] = useState<'basic' | 'cloze'>('basic')
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [questionError, setQuestionError] = useState<string | null>(null)
  const [answerError, setAnswerError] = useState<string | null>(null)
  const [basicSubmitError, setBasicSubmitError] = useState<string | null>(null)
  const [clozeTemplate, setClozeTemplate] = useState('')
  const [clozeSubmitError, setClozeSubmitError] = useState<string | null>(null)
  const [editingBasic, setEditingBasic] = useState<BasicEditDraft | null>(null)
  const [editBasicError, setEditBasicError] = useState<string | null>(null)
  const [editingGroup, setEditingGroup] =
    useState<ClozeGroupEditDraft | null>(null)
  const [editGroupError, setEditGroupError] = useState<string | null>(null)
  const [pendingDeleteCardId, setPendingDeleteCardId] = useState<string | null>(
    null,
  )
  const [cardActionError, setCardActionError] = useState<string | null>(null)
  const [status, setStatus] = useState('')

  if (summary === null) {
    return (
      <section className="page">
        <header className="page__header">
          <p className="page__eyebrow">
            <Link to="/">مجموعه‌ها</Link>
          </p>
          <h1 className="page__title">مجموعه پیدا نشد</h1>
        </header>
        <div className="card empty-state">
          <p className="meta">
            این مجموعه حذف شده است یا نشانی صفحه درست نیست.
          </p>
          <Link className="button button--primary" to="/">
            بازگشت به مجموعه‌ها
          </Link>
        </div>
      </section>
    )
  }

  const { deck, totalCards, dueCards, nextDueAt } = summary
  const activeSessionHere =
    state.session !== null &&
    state.session.status === 'active' &&
    state.session.deckId === deck.id
  const nextReviewLabel =
    totalCards === 0
      ? '—'
      : dueCards > 0
        ? 'اکنون'
        : nextDueAt === null
          ? '—'
          : formatDate(nextDueAt)
  const parsedClozeTemplate = parseClozeTemplate(clozeTemplate)
  const clozeBlankCount = parsedClozeTemplate.ok
    ? parsedClozeTemplate.blanks.length
    : 0
  const canSubmitCloze =
    parsedClozeTemplate.ok && clozeTemplate.trim().length > 0
  const parsedGroupTemplate =
    editingGroup === null ? null : parseClozeTemplate(editingGroup.template)
  const canSaveGroupTemplate =
    editingGroup !== null &&
    parsedGroupTemplate !== null &&
    parsedGroupTemplate.ok &&
    editingGroup.template.trim().length > 0

  function switchAddMode(mode: 'basic' | 'cloze'): void {
    setStatus('')
    setAddMode(mode)
    setBasicSubmitError(null)
    setClozeSubmitError(null)
  }

  function handleBasicSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    setStatus('')
    setBasicSubmitError(null)
    const trimmedQuestion = question.trim()
    const trimmedAnswer = answer.trim()
    const nextQuestionError =
      trimmedQuestion.length === 0 ? 'متن پرسش نمی‌تواند خالی باشد.' : null
    const nextAnswerError =
      trimmedAnswer.length === 0 ? 'متن پاسخ نمی‌تواند خالی باشد.' : null
    setQuestionError(nextQuestionError)
    setAnswerError(nextAnswerError)
    if (nextQuestionError !== null || nextAnswerError !== null) {
      return
    }
    const result = actions.createBasicCard({
      deckId: deck.id,
      question: trimmedQuestion,
      answer: trimmedAnswer,
    })
    if (result.ok) {
      setQuestion('')
      setAnswer('')
      setStatus('کارت عادی ساخته شد.')
      return
    }
    setBasicSubmitError(describeCardError(result.error))
  }

  function handleClozeSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    setStatus('')
    setClozeSubmitError(null)
    if (!canSubmitCloze) {
      return
    }
    const result = actions.createClozeGroup({
      deckId: deck.id,
      template: clozeTemplate,
    })
    if (result.ok) {
      setClozeTemplate('')
      setStatus(
        `${formatNumber(clozeBlankCount)} کارت جای‌خالی ساخته شد.`,
      )
      return
    }
    setClozeSubmitError(describeCardError(result.error))
  }

  function closeEditBasic(): void {
    setEditingBasic(null)
    setEditBasicError(null)
  }

  function startEditBasic(cardId: string): void {
    const card = cards.find((candidate) => candidate.id === cardId)
    if (card === undefined) {
      return
    }
    setStatus('')
    setPendingDeleteCardId(null)
    setCardActionError(null)
    setEditingGroup(null)
    setEditGroupError(null)
    setEditingBasic({
      cardId: card.id,
      question: card.question,
      answer: card.answer,
    })
    setEditBasicError(null)
  }

  function updateEditBasicField(
    field: 'question' | 'answer',
    value: string,
  ): void {
    setEditingBasic((current) => {
      if (current === null) {
        return null
      }
      if (field === 'question') {
        return { ...current, question: value }
      }
      return { ...current, answer: value }
    })
    setEditBasicError(null)
    setStatus('')
  }

  function handleEditBasicSubmit(
    event: FormEvent<HTMLFormElement>,
    cardId: string,
  ): void {
    event.preventDefault()
    if (editingBasic === null) {
      return
    }
    setStatus('')
    const trimmedQuestion = editingBasic.question.trim()
    const trimmedAnswer = editingBasic.answer.trim()
    if (trimmedQuestion.length === 0 || trimmedAnswer.length === 0) {
      setEditBasicError('متن پرسش و پاسخ نمی‌توانند خالی باشند.')
      return
    }
    const result = actions.updateBasicCard(cardId, {
      question: trimmedQuestion,
      answer: trimmedAnswer,
    })
    if (result.ok) {
      closeEditBasic()
      setStatus('کارت ویرایش شد؛ جعبه و زمان مرور آن حفظ شد.')
      return
    }
    setEditBasicError(describeCardError(result.error))
  }

  function closeEditGroup(): void {
    setEditingGroup(null)
    setEditGroupError(null)
  }

  function startEditGroup(cardId: string): void {
    const card = cards.find((candidate) => candidate.id === cardId)
    if (card === undefined || card.kind !== 'cloze') {
      return
    }
    setStatus('')
    setPendingDeleteCardId(null)
    setCardActionError(null)
    setEditingBasic(null)
    setEditBasicError(null)
    setEditingGroup({
      groupId: card.clozeGroupId,
      anchorCardId: card.id,
      template: card.clozeTemplate,
    })
    setEditGroupError(null)
  }

  function handleGroupTemplateChange(value: string): void {
    setEditingGroup((current) =>
      current === null ? null : { ...current, template: value },
    )
    setEditGroupError(null)
    setStatus('')
  }

  function handleEditGroupSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (editingGroup === null || !canSaveGroupTemplate) {
      return
    }
    setStatus('')
    setEditGroupError(null)
    const result = actions.editClozeGroup(
      editingGroup.groupId,
      editingGroup.template,
    )
    if (result.ok) {
      const nextCount =
        parsedGroupTemplate !== null && parsedGroupTemplate.ok
          ? parsedGroupTemplate.blanks.length
          : 0
      closeEditGroup()
      setStatus(
        `قالب گروه به‌روز شد؛ این گروه اکنون ${formatNumber(nextCount)} کارت دارد.`,
      )
      return
    }
    setEditGroupError(describeCardError(result.error))
  }

  function requestDeleteCard(cardId: string): void {
    setStatus('')
    setEditingBasic(null)
    setEditBasicError(null)
    setEditingGroup(null)
    setEditGroupError(null)
    setCardActionError(null)
    setPendingDeleteCardId(cardId)
  }

  function cancelDeleteCard(): void {
    setPendingDeleteCardId(null)
    setCardActionError(null)
  }

  function confirmDeleteCard(cardId: string): void {
    const card = cards.find((candidate) => candidate.id === cardId)
    if (card === undefined) {
      setPendingDeleteCardId(null)
      setCardActionError('این کارت پیدا نشد؛ ممکن است حذف شده باشد.')
      return
    }
    const result = actions.deleteCard(card.id)
    if (result.ok) {
      setPendingDeleteCardId(null)
      setCardActionError(null)
      setStatus(
        card.kind === 'cloze'
          ? 'کارت جای‌خالی حذف شد؛ جای‌خالی آن از قالب گروه برداشته شد.'
          : 'کارت حذف شد.',
      )
      return
    }
    setCardActionError(describeCardError(result.error))
  }

  return (
    <section className="page">
      <header className="page__header">
        <p className="page__eyebrow">
          <Link to="/">مجموعه‌ها</Link>
        </p>
        <h1 className="page__title">{deck.name}</h1>
        <div className="cluster">
          <Link className="button button--primary" to={`/study/${deck.id}`}>
            {activeSessionHere ? 'ادامهٔ مطالعه' : 'شروع مطالعه'}
          </Link>
        </div>
      </header>

      <p aria-live="polite" className="status-line" role="status">
        {status}
      </p>

      <dl className="stat-grid">
        <div className="stat">
          <dt className="stat__label">کارت‌های این مجموعه</dt>
          <dd className="stat__value">{formatNumber(totalCards)}</dd>
        </div>
        <div className="stat">
          <dt className="stat__label">آمادهٔ مرور</dt>
          <dd className="stat__value">{formatNumber(dueCards)}</dd>
        </div>
        <div className="stat">
          <dt className="stat__label">مرور بعدی</dt>
          <dd className="stat__value stat__value--text">{nextReviewLabel}</dd>
        </div>
      </dl>

      {totalCards > 0 && dueCards === 0 ? (
        <p className="meta">
          کارت سررسیده‌ای برای مطالعه موجود نیست؛ بعداً سر بزنید.
        </p>
      ) : null}

      <div className="card stack">
        <h2 className="card__title">افزودن کارت</h2>
        <div aria-label="نوع کارت" className="segmented" role="tablist">
          <button
            aria-controls="card-panel-basic"
            aria-selected={addMode === 'basic'}
            className="segmented__button"
            id="card-tab-basic"
            onClick={() => switchAddMode('basic')}
            role="tab"
            type="button"
          >
            کارت عادی
          </button>
          <button
            aria-controls="card-panel-cloze"
            aria-selected={addMode === 'cloze'}
            className="segmented__button"
            id="card-tab-cloze"
            onClick={() => switchAddMode('cloze')}
            role="tab"
            type="button"
          >
            کارت جای‌خالی
          </button>
        </div>

        {addMode === 'basic' ? (
          <div
            aria-labelledby="card-tab-basic"
            id="card-panel-basic"
            role="tabpanel"
          >
            <form className="form" onSubmit={handleBasicSubmit}>
              <div className="form__row">
                <div className="field">
                  <label className="field__label" htmlFor="basic-question">
                    پرسش
                  </label>
                  <textarea
                    aria-describedby={
                      questionError === null
                        ? undefined
                        : 'basic-question-error'
                    }
                    aria-invalid={questionError !== null}
                    id="basic-question"
                    onChange={(event) => {
                      setQuestion(event.target.value)
                      setQuestionError(null)
                      setBasicSubmitError(null)
                      setStatus('')
                    }}
                    placeholder="مثلاً: پایتخت فرانسه کجاست؟"
                    rows={3}
                    value={question}
                  />
                  {questionError === null ? null : (
                    <p
                      className="field__error"
                      id="basic-question-error"
                      role="alert"
                    >
                      {questionError}
                    </p>
                  )}
                </div>
                <div className="field">
                  <label className="field__label" htmlFor="basic-answer">
                    پاسخ
                  </label>
                  <textarea
                    aria-describedby={
                      answerError === null ? undefined : 'basic-answer-error'
                    }
                    aria-invalid={answerError !== null}
                    id="basic-answer"
                    onChange={(event) => {
                      setAnswer(event.target.value)
                      setAnswerError(null)
                      setBasicSubmitError(null)
                      setStatus('')
                    }}
                    placeholder="مثلاً: پاریس"
                    rows={3}
                    value={answer}
                  />
                  {answerError === null ? null : (
                    <p
                      className="field__error"
                      id="basic-answer-error"
                      role="alert"
                    >
                      {answerError}
                    </p>
                  )}
                </div>
              </div>
              {basicSubmitError === null ? null : (
                <p className="field__error" role="alert">
                  {basicSubmitError}
                </p>
              )}
              <div className="cluster">
                <button className="button button--primary" type="submit">
                  افزودن کارت عادی
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div
            aria-labelledby="card-tab-cloze"
            id="card-panel-cloze"
            role="tabpanel"
          >
            <form className="form" onSubmit={handleClozeSubmit}>
              <ClozeTemplateField
                hint="از هر جای‌خالی یک کارت جدا ساخته می‌شود."
                id="cloze-create-template"
                label="متن قالب جای‌خالی"
                onChange={(value) => {
                  setClozeTemplate(value)
                  setClozeSubmitError(null)
                  setStatus('')
                }}
                value={clozeTemplate}
              />
              {clozeSubmitError === null ? null : (
                <p className="field__error" role="alert">
                  {clozeSubmitError}
                </p>
              )}
              <div className="cluster">
                <button
                  className="button button--primary"
                  disabled={!canSubmitCloze}
                  type="submit"
                >
                  {canSubmitCloze
                    ? `افزودن ${formatNumber(clozeBlankCount)} کارت جای‌خالی`
                    : 'افزودن کارت‌های جای‌خالی'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      <section aria-labelledby="cards-heading" className="stack">
        <div className="cluster cluster--between">
          <h2 className="card__title" id="cards-heading">
            کارت‌های این مجموعه
          </h2>
          <span className="tag tag--muted">
            {formatNumber(totalCards)} کارت
          </span>
        </div>

        {cards.length === 0 ? (
          <div className="card empty-state">
            <h3 className="card__title">هنوز کارتی در این مجموعه نیست</h3>
            <p className="meta">
              از فرم بالا کارت عادی بسازید یا با قالب [[...]] چند کارت
              جای‌خالی هم‌زمان اضافه کنید.
            </p>
          </div>
        ) : (
          <ul className="list-reset stack">
            {cards.map((card) => {
              const isCloze = card.kind === 'cloze'
              const isDue = isCardDue(card, now)
              const isEditingThisBasic =
                editingBasic !== null && editingBasic.cardId === card.id
              const isEditingThisGroup =
                editingGroup !== null && editingGroup.anchorCardId === card.id
              const isConfirmingDelete =
                pendingDeleteCardId === card.id

              return (
                <li key={card.id}>
                  <article className="card card-row">
                    <div className="card-row__head">
                      <div className="cluster">
                        <span className={isCloze ? 'tag tag--cloze' : 'tag'}>
                          {isCloze ? 'جای‌خالی' : 'عادی'}
                        </span>
                        <span className="tag tag--muted">
                          جعبهٔ {formatNumber(card.box)}
                        </span>
                        {isDue ? (
                          <span className="tag tag--due">آمادهٔ مرور</span>
                        ) : (
                          <span className="meta">
                            مرور بعدی: {formatDate(card.nextReviewAt)}
                          </span>
                        )}
                      </div>
                      {isConfirmingDelete ? null : (
                        <div className="cluster">
                          {isCloze ? (
                            isEditingThisGroup ? null : (
                              <button
                                className="button button--ghost"
                                onClick={() => startEditGroup(card.id)}
                                type="button"
                              >
                                ویرایش قالب گروه
                              </button>
                            )
                          ) : isEditingThisBasic ? null : (
                            <button
                              className="button button--ghost"
                              onClick={() => startEditBasic(card.id)}
                              type="button"
                            >
                              ویرایش
                            </button>
                          )}
                          <button
                            className="button button--danger"
                            onClick={() => requestDeleteCard(card.id)}
                            type="button"
                          >
                            حذف
                          </button>
                        </div>
                      )}
                    </div>

                    {isEditingThisBasic && editingBasic !== null ? (
                      <form
                        className="form"
                        onSubmit={(event) =>
                          handleEditBasicSubmit(event, card.id)
                        }
                      >
                        <div className="form__row">
                          <div className="field">
                            <label
                              className="field__label"
                              htmlFor={`edit-basic-question-${card.id}`}
                            >
                              پرسش
                            </label>
                            <textarea
                              aria-describedby={
                                editBasicError === null
                                  ? undefined
                                  : `edit-basic-error-${card.id}`
                              }
                              aria-invalid={editBasicError !== null}
                              autoFocus
                              id={`edit-basic-question-${card.id}`}
                              onChange={(event) =>
                                updateEditBasicField(
                                  'question',
                                  event.target.value,
                                )
                              }
                              onKeyDown={(event) =>
                                cancelOnEscape(event, closeEditBasic)
                              }
                              rows={3}
                              value={editingBasic.question}
                            />
                          </div>
                          <div className="field">
                            <label
                              className="field__label"
                              htmlFor={`edit-basic-answer-${card.id}`}
                            >
                              پاسخ
                            </label>
                            <textarea
                              aria-describedby={
                                editBasicError === null
                                  ? undefined
                                  : `edit-basic-error-${card.id}`
                              }
                              aria-invalid={editBasicError !== null}
                              id={`edit-basic-answer-${card.id}`}
                              onChange={(event) =>
                                updateEditBasicField(
                                  'answer',
                                  event.target.value,
                                )
                              }
                              onKeyDown={(event) =>
                                cancelOnEscape(event, closeEditBasic)
                              }
                              rows={3}
                              value={editingBasic.answer}
                            />
                          </div>
                        </div>
                        {editBasicError === null ? null : (
                          <p
                            className="field__error"
                            id={`edit-basic-error-${card.id}`}
                            role="alert"
                          >
                            {editBasicError}
                          </p>
                        )}
                        <div className="cluster">
                          <button
                            className="button button--primary"
                            type="submit"
                          >
                            ذخیره
                          </button>
                          <button
                            className="button"
                            onClick={closeEditBasic}
                            type="button"
                          >
                            انصراف
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <p className="card-row__question">{card.question}</p>
                        <p className="card-row__answer">
                          {isCloze ? 'پاسخ جای‌خالی: ' : 'پاسخ: '}
                          {card.answer}
                        </p>
                      </>
                    )}

                    {isEditingThisGroup && editingGroup !== null ? (
                      <form className="form" onSubmit={handleEditGroupSubmit}>
                        <p className="panel-note">
                          با ذخیرهٔ قالب، همهٔ کارت‌های این گروه به‌روز
                          می‌شوند. پیشرفت (جعبه و زمان مرور) جای‌خالی‌های
                          بدون تغییر حفظ می‌شود؛ جای‌خالی تازه از جعبهٔ ۱ شروع
                          می‌کند و حذف یک جای‌خالی، کارت آن را حذف می‌کند.
                        </p>
                        <ClozeTemplateField
                          id={`edit-group-template-${editingGroup.anchorCardId}`}
                          label="قالب گروه جای‌خالی"
                          onChange={handleGroupTemplateChange}
                          value={editingGroup.template}
                        />
                        {editGroupError === null ? null : (
                          <p className="field__error" role="alert">
                            {editGroupError}
                          </p>
                        )}
                        <div className="cluster">
                          <button
                            className="button button--primary"
                            disabled={!canSaveGroupTemplate}
                            type="submit"
                          >
                            ذخیرهٔ قالب گروه
                          </button>
                          <button
                            className="button"
                            onClick={closeEditGroup}
                            type="button"
                          >
                            انصراف
                          </button>
                        </div>
                      </form>
                    ) : null}

                    {isConfirmingDelete ? (
                      <div
                        aria-describedby={`delete-card-desc-${card.id}`}
                        aria-labelledby={`delete-card-title-${card.id}`}
                        className="confirm-box"
                        role="alertdialog"
                      >
                        <p
                          className="confirm-box__title"
                          id={`delete-card-title-${card.id}`}
                        >
                          این کارت حذف شود؟
                        </p>
                        <p
                          className="meta"
                          id={`delete-card-desc-${card.id}`}
                        >
                          {isCloze
                            ? 'فقط همین کارت حذف می‌شود؛ کارت‌های دیگر گروه باقی می‌مانند و پیشرفتشان حفظ می‌شود. جای‌خالی این کارت از قالب گروه برداشته و به متن ساده تبدیل می‌شود.'
                            : 'این کارت برای همیشه حذف می‌شود و این کار قابل بازگشت نیست.'}
                        </p>
                        {cardActionError === null ? null : (
                          <p className="field__error" role="alert">
                            {cardActionError}
                          </p>
                        )}
                        <div className="cluster">
                          <button
                            className="button button--danger"
                            onClick={() => confirmDeleteCard(card.id)}
                            type="button"
                          >
                            حذف کارت
                          </button>
                          <button
                            autoFocus
                            className="button"
                            onClick={cancelDeleteCard}
                            type="button"
                          >
                            انصراف
                          </button>
                        </div>
                      </div>
                    ) : null}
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
