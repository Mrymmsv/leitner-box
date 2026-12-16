import { useState } from 'react'
import type { FormEvent } from 'react'
import { ClozeTemplateField } from '../ClozeTemplateField'
import { parseClozeTemplate } from '../../domain/cloze'
import { formatNumber } from '../../lib/format'
import { describeStateError } from '../../lib/errorMessages'
import type { LeitnerActions } from '../../state/leitnerContext'

type CreationActions = Pick<
  LeitnerActions,
  'createBasicCard' | 'createClozeGroup'
>

interface CreateCardFormProps {
  actions: CreationActions
  deckId: string
  onStatus: (message: string) => void
}

export function CreateCardForm({
  actions,
  deckId,
  onStatus,
}: CreateCardFormProps) {
  const [addMode, setAddMode] = useState<'basic' | 'cloze'>('basic')
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [questionError, setQuestionError] = useState<string | null>(null)
  const [answerError, setAnswerError] = useState<string | null>(null)
  const [basicSubmitError, setBasicSubmitError] = useState<string | null>(null)
  const [clozeTemplate, setClozeTemplate] = useState('')
  const [clozeSubmitError, setClozeSubmitError] = useState<string | null>(null)

  const parsedClozeTemplate = parseClozeTemplate(clozeTemplate)
  const clozeBlankCount = parsedClozeTemplate.ok
    ? parsedClozeTemplate.blanks.length
    : 0
  const canSubmitCloze =
    parsedClozeTemplate.ok && clozeTemplate.trim().length > 0

  function switchAddMode(mode: 'basic' | 'cloze'): void {
    onStatus('')
    setAddMode(mode)
    setBasicSubmitError(null)
    setClozeSubmitError(null)
  }

  function handleBasicSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    onStatus('')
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
      deckId,
      question: trimmedQuestion,
      answer: trimmedAnswer,
    })
    if (result.ok) {
      setQuestion('')
      setAnswer('')
      onStatus('کارت عادی ساخته شد.')
      return
    }
    setBasicSubmitError(describeStateError(result.error))
  }

  function handleClozeSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    onStatus('')
    setClozeSubmitError(null)
    if (!canSubmitCloze) {
      return
    }
    const result = actions.createClozeGroup({
      deckId,
      template: clozeTemplate,
    })
    if (result.ok) {
      setClozeTemplate('')
      onStatus(
        `${formatNumber(clozeBlankCount)} کارت جای‌خالی ساخته شد.`,
      )
      return
    }
    setClozeSubmitError(describeStateError(result.error))
  }

  return (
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
          {'کارت جای‌خالی'}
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
                    onStatus('')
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
                    onStatus('')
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
                onStatus('')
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
  )
}
