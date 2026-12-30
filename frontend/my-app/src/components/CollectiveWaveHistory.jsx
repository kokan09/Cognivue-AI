function formatDateTime(isoStr) {
  if (!isoStr) return '—'
  const d = new Date(isoStr)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function CollectiveWaveHistory({ transitions = [] }) {
  if (!Array.isArray(transitions) || transitions.length === 0) {
    return (
      <p className="ccwd-empty-note">
        No collective wave state transitions recorded yet.
      </p>
    )
  }

  return (
    <ol className="ccwd-history-list">
      {transitions.slice(0, 20).map((entry, idx) => (
        <li key={`${entry.conceptId || 'c'}-${entry.transitionKey || idx}`} className="ccwd-history-item">
          <span className="ccwd-history-dot" aria-hidden="true" />
          <div className="ccwd-history-content">
            <div className="ccwd-history-top">
              <strong className="ccwd-history-title">
                {entry.nodeTitle || entry.nodeId || 'Concept'}
                <span className="ccwd-history-topic"> · {entry.topic || entry.topicKey}</span>
              </strong>
              <span className="ccwd-history-date">
                {entry.bucket || formatDateTime(entry.t)}
              </span>
            </div>
            <div className="ccwd-history-transition">
              <span>{entry.fromState || 'START'}</span>
              <span aria-hidden="true">→</span>
              <strong>{entry.toState}</strong>
              {Number.isFinite(Number(entry.normalizedInterest)) && (
                <span className="ccwd-history-metric">
                  R={Math.round(Number(entry.normalizedInterest) * 10) / 10}%
                </span>
              )}
              {Number.isFinite(Number(entry.anomalyScore)) && (
                <span className="ccwd-history-metric">
                  Z<sub>r</sub>={Number(entry.anomalyScore).toFixed(2)}
                </span>
              )}
            </div>
            {entry.reason && <p className="ccwd-history-reason">{entry.reason}</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}

export default CollectiveWaveHistory
