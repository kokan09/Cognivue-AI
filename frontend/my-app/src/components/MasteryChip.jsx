import React from 'react'
import {
  getMasteryDisplay,
  STATE_CLASS_NAMES,
  STATE_LABELS,
} from '../utils/masteryUi'

const CONFIDENCE_TEXT = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
}

const LEGEND_STATES = ['unexplored', 'emerging', 'developing', 'mastered']

export function MasteryChip({ record = null }) {
  const display = getMasteryDisplay(record)
  const isInsufficient = !display.hasEvidence || Boolean(record?.insufficientData)
  const confKey = String(record?.confidenceLabel || '').toLowerCase()
  const confText = display.hasEvidence ? CONFIDENCE_TEXT[confKey] || null : null
  const explanation =
    record?.explanation ||
    (display.hasEvidence ? `${display.label} (${display.scoreText}).` : 'No assessment evidence recorded yet.')
  const needsConfirmation = Boolean(record?.needsConfirmation)

  const chipClasses = ['mastery-chip', display.className]
  if (isInsufficient) chipClasses.push('mastery-chip-insufficient')

  return (
    <div className="mastery-chip-wrapper">
      <div
        className={chipClasses.join(' ')}
        title={explanation}
        role="status"
        aria-label={`Mastery: ${display.label}, ${display.hasEvidence ? display.scoreText : 'no evidence yet'}${confText ? `, ${confText} confidence` : ''}`}
      >
        <span className="mastery-chip-dot" aria-hidden="true" />
        <span className="mastery-chip-state">{display.label}</span>
        {display.hasEvidence && (
          <span className="mastery-chip-score">{display.scoreText}</span>
        )}
        {confText && (
          <span className="mastery-chip-confidence">{confText}</span>
        )}
        {isInsufficient && (
          <span className="mastery-chip-tag">No evidence yet</span>
        )}
      </div>
      {needsConfirmation && (
        <span className="mastery-chip-note">Take a confirmation quiz</span>
      )}
    </div>
  )
}

export function MasteryLegend() {
  return (
    <div className="mastery-legend" role="group" aria-label="Mastery state legend">
      {LEGEND_STATES.map((state) => (
        <span key={state} className="mastery-legend-item">
          <span
            className={`mastery-legend-swatch ${STATE_CLASS_NAMES[state]}`}
            aria-hidden="true"
          />
          <span>{STATE_LABELS[state]}</span>
        </span>
      ))}
    </div>
  )
}

export default MasteryChip
