import React, { useEffect, useRef, useState } from 'react'
import behaviorTracker from '../service/behaviorTracker'
import useAuthContext from '../Features/auth/hook/auth.hook'
import { createAttemptId, submitAssessment } from '../service/masteryService'

function ModuleMcqQuiz({ questions, topic, nodeId, nodeTitle, onMasteryUpdate }) {
  const { user } = useAuthContext()
  const [userAnswers, setUserAnswers] = useState({})
  const [submitted, setSubmitted] = useState({})
  const changesRef = useRef({})
  const mountedAtRef = useRef(Date.now())
  const attemptIdRef = useRef(createAttemptId())
  const firstAnswersRef = useRef({})
  const sentRef = useRef(false)
  const metaRef = useRef({ user, topic, nodeId, nodeTitle, onMasteryUpdate })

  useEffect(() => {
    metaRef.current = { user, topic, nodeId, nodeTitle, onMasteryUpdate }
  }, [user, topic, nodeId, nodeTitle, onMasteryUpdate])

  const sendAssessmentOnce = () => {
    const meta = metaRef.current
    if (sentRef.current) return
    if (!meta.user || !meta.topic || !meta.nodeId || !meta.nodeTitle) return
    const answers = Object.entries(firstAnswersRef.current).map(([questionId, selectedIndex]) => ({
      questionId,
      selectedIndex,
    }))
    if (answers.length === 0) return
    sentRef.current = true
    try {
      submitAssessment({
        topic: meta.topic,
        nodeId: meta.nodeId,
        nodeTitle: meta.nodeTitle,
        source: 'mcq',
        attemptId: attemptIdRef.current,
        answers,
      })
        .then((res) => meta.onMasteryUpdate?.(res))
        .catch(() => {})
    } catch {
      // Fail-safe: never block quiz UI
    }
  }

  useEffect(() => {
    return () => {
      sendAssessmentOnce()
    }
  }, [])

  const handleSelectOption = (questionId, optionIndex) => {
    const prevOption = userAnswers[questionId]
    if (prevOption !== undefined && prevOption !== optionIndex) {
      changesRef.current[questionId] = (changesRef.current[questionId] || 0) + 1
    }
    setUserAnswers(prev => ({
      ...prev,
      [questionId]: optionIndex
    }))
  }

  const handleSubmitQuestion = (questionId) => {
    const q = questions.find(item => item.id === questionId)
    const selectedOption = userAnswers[questionId]
    const nextSubmitted = { ...submitted, [questionId]: true }
    const answered = questions.filter(item => nextSubmitted[item.id]).length
    behaviorTracker.track('mcq_answer', {
      topic,
      nodeId,
      nodeTitle,
      moduleType: 'mcq',
      value: {
        questionId,
        correct: Boolean(q && selectedOption === q.correctIndex),
        changesBeforeSubmit: changesRef.current[questionId] || 0,
        timeToAnswerMs: Math.max(0, Date.now() - mountedAtRef.current),
        answered,
        total: questions.length
      }
    })
    if (firstAnswersRef.current[questionId] === undefined && selectedOption !== undefined) {
      firstAnswersRef.current[questionId] = selectedOption
    }
    setSubmitted(nextSubmitted)
    if (questions.length > 0 && answered === questions.length) {
      sendAssessmentOnce()
    }
  }

  if (!questions || questions.length === 0) return null

  return (
    <div className="mcq-quiz-container">
      <div className="mcq-quiz-header">
        <h4>Knowledge Check & Concept Assessment</h4>
        <span className="mcq-quiz-count">{questions.length} Question{questions.length > 1 ? 's' : ''}</span>
      </div>

      <div className="mcq-questions-list">
        {questions.map((q, qIndex) => {
          const selectedOption = userAnswers[q.id]
          const isSubmitted = submitted[q.id]
          const isCorrect = isSubmitted && selectedOption === q.correctIndex

          return (
            <div key={q.id} className="mcq-question-card">
              <p className="mcq-question-text">
                <span className="mcq-q-num">Q{qIndex + 1}.</span> {q.question}
              </p>

              <div className="mcq-options-grid">
                {q.options.map((opt, optIndex) => {
                  let optionClass = 'mcq-option-btn'
                  if (selectedOption === optIndex) optionClass += ' selected'
                  if (isSubmitted) {
                    if (optIndex === q.correctIndex) optionClass += ' correct'
                    else if (selectedOption === optIndex) optionClass += ' incorrect'
                  }

                  return (
                    <button
                      key={optIndex}
                      type="button"
                      className={optionClass}
                      disabled={isSubmitted}
                      onClick={() => handleSelectOption(q.id, optIndex)}
                    >
                      <span className="opt-letter">
                        {String.fromCharCode(65 + optIndex)}
                      </span>
                      <span className="opt-text">{opt}</span>
                      {isSubmitted && optIndex === q.correctIndex && (
                        <span className="opt-status-icon">✓</span>
                      )}
                      {isSubmitted && selectedOption === optIndex && optIndex !== q.correctIndex && (
                        <span className="opt-status-icon">✕</span>
                      )}
                    </button>
                  )
                })}
              </div>

              {!isSubmitted && selectedOption !== undefined && (
                <button
                  type="button"
                  className="button button-small mcq-check-btn"
                  onClick={() => handleSubmitQuestion(q.id)}
                >
                  Check Answer
                </button>
              )}

              {isSubmitted && (
                <div className={`mcq-feedback-box ${isCorrect ? 'correct-feedback' : 'incorrect-feedback'}`}>
                  <strong>{isCorrect ? '🎉 Correct!' : '❌ Incorrect'}</strong>
                  <p>{q.explanation}</p>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default ModuleMcqQuiz
