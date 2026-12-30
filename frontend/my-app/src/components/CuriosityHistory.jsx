import { useState } from 'react'

const STATE_LABELS = {
  INCREASING: 'Increasing',
  STABLE: 'Stable',
  DECLINING: 'Declining',
  DORMANT: 'Dormant',
  RESURFACING: 'Resurfacing',
  INSUFFICIENT_DATA: 'Insufficient data',
  NO_EVIDENCE: 'No evidence',
}

const STATE_CLASS = {
  INCREASING: 'curiosity-increasing',
  STABLE: 'curiosity-stable',
  DECLINING: 'curiosity-declining',
  DORMANT: 'curiosity-dormant',
  RESURFACING: 'curiosity-resurfacing',
  INSUFFICIENT_DATA: 'curiosity-insufficient',
  NO_EVIDENCE: 'curiosity-none',
}

function formatDateTime(isoStr) {
  if (!isoStr) return '—'
  const d = new Date(isoStr)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function CuriosityHistory({ transitions = [] }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <article className="insights-card">
      <div className="insights-card-header curiosity-collapsible-header">
        <h3 className="insights-card-title">State Transition History</h3>
        <div className="curiosity-collapsible-actions">
          <span className="insights-card-meta">
            {transitions.length} {transitions.length === 1 ? 'transition' : 'transitions'}
          </span>
          {transitions.length > 0 && (
            <button
              type="button"
              className="curiosity-expand-btn"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
            >
              {expanded ? 'Collapse' : `Expand all (${transitions.length})`}
            </button>
          )}
        </div>
      </div>

      {transitions.length === 0 ? (
        <p className="curiosity-empty-note">
          No historical curiosity transitions recorded yet.
        </p>
      ) : !expanded ? (
        <p className="curiosity-empty-note">
          Timeline collapsed. Click <strong>Expand all</strong> to view all {transitions.length} transitions.
        </p>
      ) : (
        <ol className="curiosity-history-list">
          {transitions.map((entry, idx) => (
            <li
              key={`${entry.topicKey}-${entry.nodeId}-${entry.transitionKey || entry.t}-${idx}`}
              className="curiosity-history-item"
            >
              <span
                className={`curiosity-history-dot ${STATE_CLASS[entry.toState] || 'curiosity-none'}`}
                aria-hidden="true"
              />
              <div className="curiosity-history-content">
                <div className="curiosity-history-top">
                  <div className="curiosity-history-title-row">
                    <strong className="curiosity-history-concept">
                      {entry.nodeTitle || entry.nodeId}
                    </strong>
                    <span className="curiosity-trend-topic">{entry.topic || entry.topicKey}</span>
                  </div>
                  <span className="curiosity-history-date">{formatDateTime(entry.t)}</span>
                </div>

                <div className="curiosity-history-transition">
                  {entry.fromState && (
                    <>
                      <span className={`curiosity-pill ${STATE_CLASS[entry.fromState] || 'curiosity-none'}`}>
                        {STATE_LABELS[entry.fromState] || entry.fromState}
                      </span>
                      <span className="curiosity-arrow" aria-hidden="true">→</span>
                    </>
                  )}
                  <span className={`curiosity-pill ${STATE_CLASS[entry.toState] || 'curiosity-none'}`}>
                    {STATE_LABELS[entry.toState] || entry.toState}
                  </span>
                </div>

                {entry.reason && <p className="curiosity-history-reason">{entry.reason}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </article>
  )
}

export default CuriosityHistory
