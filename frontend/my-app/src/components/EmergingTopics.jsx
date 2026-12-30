const STATE_LABELS = {
  EMERGING: 'Emerging',
  ACCELERATING: 'Accelerating',
  PEAK: 'Peak',
  STABILIZING: 'Stabilizing',
  DECLINING: 'Declining',
  STEADY: 'Steady',
}

const STATE_CLASS = {
  EMERGING: 'ccwd-state-emerging',
  ACCELERATING: 'ccwd-state-accelerating',
  PEAK: 'ccwd-state-peak',
  STABILIZING: 'ccwd-state-stabilizing',
  DECLINING: 'ccwd-state-declining',
  STEADY: 'ccwd-state-steady',
}

function formatPct(val) {
  if (!Number.isFinite(Number(val))) return '—'
  return `${Math.round(Number(val) * 10) / 10}%`
}

function formatGrowth(rate) {
  if (!Number.isFinite(Number(rate))) return '—'
  const pct = Math.round(Number(rate) * 100)
  return `${pct > 0 ? '+' : ''}${pct}%`
}

function EmergingTopics({ waves = [], selectedConceptId, onSelectConcept }) {
  if (!Array.isArray(waves) || waves.length === 0) {
    return (
      <p className="ccwd-empty-note">
        No concepts currently meet the cohort threshold for this wave filter.
      </p>
    )
  }

  return (
    <div className="ccwd-wave-list" role="list">
      {waves.map((w) => {
        const isSelected = w.conceptId === selectedConceptId
        const stateCls = STATE_CLASS[w.waveState] || 'ccwd-state-steady'
        return (
          <button
            key={w.conceptId}
            type="button"
            role="listitem"
            className={`ccwd-wave-card ${stateCls}${isSelected ? ' is-selected' : ''}`}
            onClick={() => onSelectConcept?.(w.conceptId)}
          >
            <div className="ccwd-wave-card-top">
              <div className="ccwd-wave-titles">
                <strong className="ccwd-wave-title">{w.nodeTitle || w.nodeId}</strong>
                <span className="ccwd-wave-topic">{w.topic || w.topicKey}</span>
              </div>
              <span className={`ccwd-state-badge ${stateCls}`}>
                {STATE_LABELS[w.waveState] || w.waveState}
              </span>
            </div>

            <div className="ccwd-wave-metrics">
              <span>Interest: <strong>{formatPct(w.currentInterest)}</strong></span>
              <span>Growth: <strong>{formatGrowth(w.growthRate)}</strong></span>
              <span>
                Burst: <strong>{Math.round(Number(w.burstScore) || 0)}/100</strong>
              </span>
              {Number.isFinite(Number(w.anomalyScore)) && (
                <span>Z<sub>r</sub>: <strong>{Number(w.anomalyScore).toFixed(2)}</strong></span>
              )}
              {Number.isFinite(Number(w.uniqueLearners)) && (
                <span>Learners: <strong>{w.uniqueLearners}</strong></span>
              )}
            </div>

            {Array.isArray(w.reasons) && w.reasons[0] && (
              <p className="ccwd-wave-reason">{w.reasons[0]}</p>
            )}
          </button>
        )
      })}
    </div>
  )
}

export default EmergingTopics
