import React, { useEffect, useRef, useState } from 'react'
import behaviorTracker from '../service/behaviorTracker'
import useAuthContext from '../Features/auth/hook/auth.hook'
import { createAttemptId, submitAssessment } from '../service/masteryService'

function buildSubmittedTestFromAttempt(attempt) {
  if (!attempt || !attempt.meta?.locked) return null
  const meta = attempt.meta
  return {
    submittedCode: typeof meta.submittedCode === 'string' ? meta.submittedCode : '',
    codeCheck: meta.codeCheck || null,
    selectedOption: Number.isInteger(Number(meta.selectedIndex)) ? Number(meta.selectedIndex) : null,
    quizCorrect: typeof meta.quizCorrect === 'boolean' ? meta.quizCorrect : null,
    score: Number.isFinite(Number(attempt.score)) ? Math.round(Number(attempt.score)) : null,
    attemptedAt: attempt.attemptedAt || attempt.createdAt || null,
  }
}

function ModuleSyntaxTest({
  testData,
  topic,
  nodeId,
  nodeTitle,
  onMasteryUpdate,
  savedAttempt = null,
  onAttemptSaved,
  draft,
  onDraftChange,
}) {
  const { user } = useAuthContext()
  const initialBuggy = testData?.buggyCode || ''

  const [codeValue, setCodeValue] = useState(() =>
    draft?.codeValue !== undefined ? draft.codeValue : initialBuggy
  )
  const [selectedOption, setSelectedOption] = useState(() =>
    draft?.selectedOption !== undefined ? draft.selectedOption : null
  )
  const [showSolution, setShowSolution] = useState(() => Boolean(draft?.showSolution))
  const [showHints, setShowHints] = useState(() => Boolean(draft?.showHints))
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [localSubmitted, setLocalSubmitted] = useState(() =>
    buildSubmittedTestFromAttempt(savedAttempt)
  )

  const mountedAtRef = useRef(Date.now())
  const hintsCountRef = useRef(draft?.hintsUsed || 0)
  const solutionShownBeforeRef = useRef(Boolean(draft?.solutionRevealed))
  const attemptIdRef = useRef(createAttemptId())

  useEffect(() => {
    if (savedAttempt) {
      const built = buildSubmittedTestFromAttempt(savedAttempt)
      if (built) setLocalSubmitted(built)
    }
  }, [savedAttempt])

  useEffect(() => {
    if (!localSubmitted && draft?.codeValue === undefined && initialBuggy) {
      setCodeValue(initialBuggy)
    }
  }, [initialBuggy, draft?.codeValue, localSubmitted])

  if (!testData) {
    return <p className="no-content-msg">No syntax challenge available for this module yet.</p>
  }

  const {
    challengeType,
    instruction,
    buggyCode,
    correctSolution,
    hints,
    quizPrompt,
    quizOptions,
    correctOptionIndex,
    quizExplanation,
  } = testData

  const isLocked = Boolean(localSubmitted)
  const displayedCode = isLocked ? localSubmitted.submittedCode : codeValue
  const displayedOption = isLocked ? localSubmitted.selectedOption : selectedOption
  const hasQuiz = Boolean(quizPrompt && Array.isArray(quizOptions) && quizOptions.length > 0)
  const isQuizCorrect = isLocked && displayedOption === Number(correctOptionIndex)

  const persistDraft = (patch) => {
    onDraftChange?.({
      codeValue,
      selectedOption,
      showHints,
      showSolution,
      hintsUsed: hintsCountRef.current,
      solutionRevealed: solutionShownBeforeRef.current,
      ...patch,
    })
  }

  const handleCodeChange = (e) => {
    if (isLocked || isSubmitting) return
    const val = e.target.value
    setCodeValue(val)
    setSubmitError('')
    persistDraft({ codeValue: val })
  }

  const handleResetCode = () => {
    if (isLocked || isSubmitting) return
    setCodeValue(buggyCode || '')
    persistDraft({ codeValue: buggyCode || '' })
  }

  const handleOptionSelect = (idx) => {
    if (isLocked || isSubmitting) return
    setSelectedOption(idx)
    setSubmitError('')
    persistDraft({ selectedOption: idx })
  }

  const handleToggleHints = () => {
    const nextShowHints = !showHints
    const beforeAttempt = !isLocked
    if (nextShowHints) {
      hintsCountRef.current += 1
    }
    behaviorTracker.track('hint_toggle', {
      topic,
      nodeId,
      nodeTitle,
      moduleType: 'test',
      value: { beforeAttempt },
    })
    setShowHints(nextShowHints)
    persistDraft({ showHints: nextShowHints, hintsUsed: hintsCountRef.current })
  }

  const handleToggleSolution = () => {
    const nextShowSolution = !showSolution
    const beforeAttempt = !isLocked
    if (nextShowSolution) {
      solutionShownBeforeRef.current = true
      behaviorTracker.track('solution_reveal', {
        topic,
        nodeId,
        nodeTitle,
        moduleType: 'test',
        value: { beforeAttempt },
      })
    }
    setShowSolution(nextShowSolution)
    persistDraft({
      showSolution: nextShowSolution,
      solutionRevealed: solutionShownBeforeRef.current,
    })
  }

  const handleSubmitTest = async () => {
    if (isLocked || isSubmitting) return
    if (buggyCode && !String(codeValue || '').trim()) {
      setSubmitError('Please write your fixed code before submitting.')
      return
    }
    if (hasQuiz && displayedOption === null) {
      setSubmitError('Please select an answer for the verification question.')
      return
    }

    setSubmitError('')
    const meta = {
      hintsUsed: hintsCountRef.current,
      solutionRevealed: solutionShownBeforeRef.current,
      attempts: 1,
    }

    if (!user || !topic || !nodeId || !nodeTitle) {
      const passedLocally =
        String(codeValue || '').trim().replace(/\s+/g, ' ') ===
        String(correctSolution || '').trim().replace(/\s+/g, ' ')
      const quizOk = hasQuiz ? displayedOption === Number(correctOptionIndex) : true
      setLocalSubmitted({
        submittedCode: codeValue,
        codeCheck: {
          passed: passedLocally,
          matchPct: passedLocally ? 100 : 0,
          feedback: passedLocally
            ? 'Code matches the reference solution!'
            : 'Sign in for full server-side syntax grading and mastery tracking.',
        },
        selectedOption: displayedOption,
        quizCorrect: quizOk,
        score: Math.round((hasQuiz ? 0.6 : 1) * (passedLocally ? 100 : 0) + (hasQuiz && quizOk ? 40 : 0)),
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
        source: 'test',
        attemptId: attemptIdRef.current,
        answers: {
          questionId: testData.id || 'test',
          submittedCode: codeValue,
          ...(hasQuiz ? { selectedIndex: displayedOption } : {}),
          hintsUsed: meta.hintsUsed,
          solutionRevealed: meta.solutionRevealed,
          attempts: meta.attempts,
        },
        meta,
      })

      const attempt = res?.attempt
      setLocalSubmitted(buildSubmittedTestFromAttempt(attempt))

      behaviorTracker.track('test_attempt', {
        topic,
        nodeId,
        nodeTitle,
        moduleType: 'test',
        value: {
          score: attempt?.score,
          correct: Boolean(attempt?.meta?.codeCheck?.passed && (!hasQuiz || attempt?.meta?.quizCorrect)),
          hintsShownBefore: meta.hintsUsed > 0,
          solutionShownBefore: meta.solutionRevealed,
          timeToFirstAttemptMs: Math.max(0, Date.now() - mountedAtRef.current),
        },
      })

      onMasteryUpdate?.(res)
      onAttemptSaved?.('test', attempt)
    } catch (err) {
      setSubmitError(err?.response?.data?.message || 'Could not submit syntax challenge. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="syntax-test-container">
      <div className="syntax-test-header">
        <div>
          <span className="test-badge">Technical Assessment</span>
          <h4>{challengeType || 'Syntax Verification & Logic Test'}</h4>
        </div>
        {isLocked && <span className="module-submitted-badge">Submitted ✓</span>}
      </div>

      {isLocked && localSubmitted.score !== null && (
        <div className="mcq-summary-banner" role="status">
          <strong>Challenge Score: {localSubmitted.score}%</strong>
          <span className="mcq-summary-sub">
            Your submitted fix and verification answer are saved and locked.
          </span>
        </div>
      )}

      {instruction && (
        <div className="test-instruction-box">
          <span className="instruction-icon" aria-hidden="true">💡</span>
          <p>{instruction}</p>
        </div>
      )}

      {buggyCode && (
        <div className="test-code-comparison">
          <div className="test-code-block buggy">
            <div className="code-block-header">
              <span>Original Buggy Snippet</span>
              <span className="code-status-pill warning">Challenge</span>
            </div>
            <pre><code>{buggyCode}</code></pre>
          </div>

          {showSolution && correctSolution && (
            <div className="test-code-block solved">
              <div className="code-block-header">
                <span>Verified Correct Solution</span>
                <span className="code-status-pill success">Verified</span>
              </div>
              <pre><code>{correctSolution}</code></pre>
            </div>
          )}
        </div>
      )}

      {/* Editable Code Fix Input */}
      <div className="syntax-editor-section">
        <div className="syntax-editor-header">
          <label htmlFor={`syntax-editor-${nodeId || 'default'}`} className="syntax-editor-label">
            Your Fixed Code
          </label>
          {!isLocked && buggyCode && (
            <button
              type="button"
              className="copy-code-btn"
              onClick={handleResetCode}
            >
              Reset to Starter
            </button>
          )}
        </div>
        <textarea
          id={`syntax-editor-${nodeId || 'default'}`}
          className="syntax-code-input"
          rows={Math.max(6, Math.min(16, (displayedCode || '').split('\n').length + 2))}
          value={displayedCode}
          onChange={handleCodeChange}
          readOnly={isLocked || isSubmitting}
          spellCheck={false}
          placeholder="Write your corrected code here..."
        />
      </div>

      {isLocked && localSubmitted.codeCheck && (
        <div
          className={`mcq-feedback-box ${
            localSubmitted.codeCheck.passed ? 'correct-feedback' : 'incorrect-feedback'
          }`}
          role="status"
        >
          <strong>
            {localSubmitted.codeCheck.passed ? '✓ Code Check Passed' : '✕ Code Needs Fixes'}
            {` (${localSubmitted.codeCheck.matchPct}% match)`}
          </strong>
          <p>{localSubmitted.codeCheck.feedback}</p>
        </div>
      )}

      {/* Action Controls for Hints & Solution */}
      <div className="test-actions-row">
        {hints && hints.length > 0 && (
          <button
            type="button"
            className="button button-small button-secondary hint-toggle-btn"
            onClick={handleToggleHints}
          >
            {showHints ? 'Hide Hints' : '💡 Show Hints'}
          </button>
        )}

        {correctSolution && (
          <button
            type="button"
            className="button button-small button-secondary solution-toggle-btn"
            onClick={handleToggleSolution}
          >
            {showSolution ? 'Hide Solution' : '👁️ Reveal Solution'}
          </button>
        )}
      </div>

      {showHints && hints && (
        <div className="hints-callout">
          <strong>Key Hints:</strong>
          <ul>
            {hints.map((hint, i) => (
              <li key={i}>{hint}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Verification Quiz */}
      {hasQuiz && (
        <div className="test-verification-section">
          <p className="verification-prompt">
            <strong>Verification Question:</strong> {quizPrompt}
          </p>

          <div className="mcq-options-grid">
            {quizOptions.map((opt, idx) => {
              let btnClass = 'mcq-option-btn'
              if (displayedOption === idx) btnClass += ' selected'
              if (isLocked) {
                if (idx === Number(correctOptionIndex)) btnClass += ' correct'
                else if (displayedOption === idx) btnClass += ' incorrect'
              }

              return (
                <button
                  key={idx}
                  type="button"
                  className={btnClass}
                  disabled={isLocked || isSubmitting}
                  onClick={() => handleOptionSelect(idx)}
                >
                  <span className="opt-letter">{String.fromCharCode(65 + idx)}</span>
                  <span className="opt-text">{opt}</span>
                  {isLocked && idx === Number(correctOptionIndex) && (
                    <span className="opt-status-icon">✓</span>
                  )}
                  {isLocked && displayedOption === idx && idx !== Number(correctOptionIndex) && (
                    <span className="opt-status-icon">✕</span>
                  )}
                </button>
              )
            })}
          </div>

          {isLocked && (
            <div className={`mcq-feedback-box ${isQuizCorrect ? 'correct-feedback' : 'incorrect-feedback'}`}>
              <strong>{isQuizCorrect ? '🎉 Verification Passed!' : '❌ Incorrect Selection'}</strong>
              {quizExplanation && <p>{quizExplanation}</p>}
            </div>
          )}
        </div>
      )}

      {!isLocked && (
        <div className="mcq-submit-footer">
          {submitError && (
            <span className="module-inline-error" role="alert">{submitError}</span>
          )}
          <button
            type="button"
            className="button button-small mcq-check-btn"
            disabled={isSubmitting}
            onClick={handleSubmitTest}
          >
            {isSubmitting ? 'Checking…' : 'Submit & Check Code'}
          </button>
        </div>
      )}
    </div>
  )
}

export default ModuleSyntaxTest
