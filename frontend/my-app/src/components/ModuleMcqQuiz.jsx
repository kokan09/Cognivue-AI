import React, { useEffect, useMemo, useRef, useState } from 'react'
import behaviorTracker from '../service/behaviorTracker'
import useAuthContext from '../Features/auth/hook/auth.hook'
import { createAttemptId, submitAssessment } from '../service/masteryService'

function buildSubmittedStateFromAttempt(attempt, questions) {
  if (!attempt) return null
  const meta = attempt.meta || {}
  const answersMap = {}
  const detailsMap = {}

  if (meta.answers && typeof meta.answers === 'object') {
    Object.assign(answersMap, meta.answers)
  }
  if (Array.isArray(attempt.items)) {
    for (const item of attempt.items) {
      if (item?.questionId && !(item.questionId in answersMap)) {
        answersMap[item.questionId] = null
      }
    }
  }
  if (Array.isArray(meta.answerDetails)) {
    for (const detail of meta.answerDetails) {
      if (detail?.questionId) {
        detailsMap[detail.questionId] = detail
      }
    }
  }

  const total = questions.length || meta.totalQuestions || Object.keys(answersMap).length
  const correctCount =
    typeof meta.correctCount === 'number'
      ? meta.correctCount
      : Array.isArray(attempt.items)
        ? attempt.items.filter((i) => i.correct).length
        : 0

  return {
    answersMap,
    detailsMap,
    score: Number.isFinite(Number(attempt.score)) ? Math.round(Number(attempt.score)) : null,
    correctCount,
    total,
    attemptedAt: attempt.attemptedAt || attempt.createdAt || null,
  }
}

function ModuleMcqQuiz({
  questions = [],
  topic,
  nodeId,
  nodeTitle,
  onMasteryUpdate,
  savedAttempt = null,
  onAttemptSaved,
  draftAnswers,
  onDraftChange,
}) {
  const { user } = useAuthContext()
  const [localAnswers, setLocalAnswers] = useState(() => draftAnswers || {})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [localSubmitted, setLocalSubmitted] = useState(() =>
    buildSubmittedStateFromAttempt(savedAttempt, questions)
  )
  const mountedAtRef = useRef(Date.now())
  const attemptIdRef = useRef(createAttemptId())

  useEffect(() => {
    if (savedAttempt) {
      setLocalSubmitted(buildSubmittedStateFromAttempt(savedAttempt, questions))
    }
  }, [savedAttempt, questions])

  useEffect(() => {
    if (draftAnswers && !localSubmitted) {
      setLocalAnswers(draftAnswers)
    }
  }, [draftAnswers, localSubmitted])

  const userAnswers = localSubmitted ? localSubmitted.answersMap : localAnswers
  const isLocked = Boolean(localSubmitted)

  const answeredCount = useMemo(
    () => questions.filter((q) => userAnswers[q.id] !== undefined && userAnswers[q.id] !== null).length,
    [questions, userAnswers]
  )
  const allAnswered = questions.length > 0 && answeredCount === questions.length

  const handleSelectOption = (questionId, optionIndex) => {
    if (isLocked || isSubmitting) return
    const next = { ...localAnswers, [questionId]: optionIndex }
    setLocalAnswers(next)
    setSubmitError('')
    onDraftChange?.(next)
  }

  const handleSubmitQuiz = async () => {
    if (isLocked || isSubmitting || !allAnswered) return
    setSubmitError('')

    const answersPayload = questions.map((q) => ({
      questionId: q.id,
      selectedIndex: localAnswers[q.id],
    }))

    if (!user || !topic || !nodeId || !nodeTitle) {
      const localCorrect = questions.filter((q) => localAnswers[q.id] === q.correctIndex).length
      const localScore = Math.round((localCorrect / questions.length) * 100)
      setLocalSubmitted({
        answersMap: { ...localAnswers },
        detailsMap: {},
        score: localScore,
        correctCount: localCorrect,
        total: questions.length,
        attemptedAt: new Date().toISOString(),
      })
      return
    }

    setIsSubmitting(true)
    try {
      const res = await submitAssessment({
        topic,
        nodeId,
        nodeTitle,
        source: 'mcq',
        attemptId: attemptIdRef.current,
        answers: answersPayload,
      })

      const attempt = res?.attempt
      const built = buildSubmittedStateFromAttempt(attempt, questions)
      setLocalSubmitted(built)

      behaviorTracker.track('mcq_answer', {
        topic,
        nodeId,
        nodeTitle,
        moduleType: 'mcq',
        value: {
          score: attempt?.score,
          allAnswered: true,
          answered: questions.length,
          total: questions.length,
          timeToAnswerMs: Math.max(0, Date.now() - mountedAtRef.current),
        },
      })

      onMasteryUpdate?.(res)
      onAttemptSaved?.('mcq', attempt)
    } catch (err) {
      setSubmitError(err?.response?.data?.message || 'Could not submit quiz. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  if (!questions || questions.length === 0) {
    return <p className="no-content-msg">No quiz questions available for this module yet.</p>
  }

  return (
    <div className="mcq-quiz-container">
      <div className="mcq-quiz-header">
        <h4>Knowledge Check &amp; Concept Assessment</h4>
        <div className="mcq-quiz-header-meta">
          {isLocked && <span className="module-submitted-badge">Submitted ✓</span>}
          <span className="mcq-quiz-count">
            {questions.length} Question{questions.length > 1 ? 's' : ''}
          </span>
        </div>
      </div>

      {isLocked && (
        <div className="mcq-summary-banner" role="status">
          <div>
            <strong>
              Score: {localSubmitted.correctCount} / {localSubmitted.total}
              {localSubmitted.score !== null ? ` (${localSubmitted.score}%)` : ''}
            </strong>
            <span className="mcq-summary-sub">
              Your submitted quiz is saved and locked.
            </span>
          </div>
        </div>
      )}

      <div className="mcq-questions-list">
        {questions.map((q, qIndex) => {
          const selectedOption = userAnswers[q.id]
          const serverDetail = localSubmitted?.detailsMap?.[q.id]
          const correctIndex =
            serverDetail && Number.isInteger(serverDetail.correctIndex)
              ? serverDetail.correctIndex
              : Number(q.correctIndex)
          const isCorrect = isLocked && selectedOption === correctIndex
          const explanation = serverDetail?.explanation || q.explanation

          return (
            <div key={q.id} className="mcq-question-card">
              <p className="mcq-question-text">
                <span className="mcq-q-num">Q{qIndex + 1}.</span> {q.question}
                {q.difficulty && (
                  <span className={`mcq-diff-tag mcq-diff-${q.difficulty}`}>
                    {q.difficulty}
                  </span>
                )}
              </p>

              <div className="mcq-options-grid">
                {(q.options || []).map((opt, optIndex) => {
                  let optionClass = 'mcq-option-btn'
                  if (selectedOption === optIndex) optionClass += ' selected'
                  if (isLocked) {
                    if (optIndex === correctIndex) optionClass += ' correct'
                    else if (selectedOption === optIndex) optionClass += ' incorrect'
                  }

                  return (
                    <button
                      key={optIndex}
                      type="button"
                      className={optionClass}
                      disabled={isLocked || isSubmitting}
                      onClick={() => handleSelectOption(q.id, optIndex)}
                    >
                      <span className="opt-letter">
                        {String.fromCharCode(65 + optIndex)}
                      </span>
                      <span className="opt-text">{opt}</span>
                      {isLocked && optIndex === correctIndex && (
                        <span className="opt-status-icon">✓</span>
                      )}
                      {isLocked && selectedOption === optIndex && optIndex !== correctIndex && (
                        <span className="opt-status-icon">✕</span>
                      )}
                    </button>
                  )
                })}
              </div>

              {isLocked && (
                <div className={`mcq-feedback-box ${isCorrect ? 'correct-feedback' : 'incorrect-feedback'}`}>
                  <strong>{isCorrect ? '🎉 Correct!' : '❌ Incorrect'}</strong>
                  {explanation && <p>{explanation}</p>}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {!isLocked && (
        <div className="mcq-submit-footer">
          <span className="mcq-progress-text">
            {answeredCount} / {questions.length} answered
          </span>
          {submitError && (
            <span className="module-inline-error" role="alert">{submitError}</span>
          )}
          <button
            type="button"
            className="button button-small mcq-check-btn"
            disabled={!allAnswered || isSubmitting}
            onClick={handleSubmitQuiz}
          >
            {isSubmitting ? 'Submitting…' : 'Submit Quiz'}
          </button>
        </div>
      )}
    </div>
  )
}

export default ModuleMcqQuiz
