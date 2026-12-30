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

function toPctBucket(value, max) {
  if (!max || !value || value <= 0) return 0
  const raw = Math.min(100, Math.max(0, (value / max) * 100))
  return Math.round(raw / 5) * 5
}

function formatTrend(trend) {
  if (trend === null || trend === undefined || !Number.isFinite(Number(trend))) return '—'
  const num = Number(trend)
  const sign = num > 0 ? '+' : ''
  return `${sign}${num.toFixed(2)}`
}

function CuriosityTrend({ concepts = [], windowsDays = { short: 7, medium: 30, long: 90 } }) {
  const activeConcepts = concepts.filter(
    (c) =>
      c &&
      !c.insufficientData &&
      (c.shortTermIntensity > 0 || c.mediumTermIntensity > 0 || c.longTermIntensity > 0)
  )

  const maxIntensity = Math.max(
    0.05,
    ...activeConcepts.flatMap((c) => [
      c.shortTermIntensity || 0,
      c.mediumTermIntensity || 0,
      c.longTermIntensity || 0,
    ])
  )

  return (
    <article className="insights-card">
      <div className="insights-card-header">
        <h3 className="insights-card-title">Temporal Activity Trends</h3>
        <span className="insights-card-meta">
          {windowsDays.short}d / {windowsDays.medium}d / {windowsDays.long}d intensity
        </span>
      </div>

      {activeConcepts.length === 0 ? (
        <p className="curiosity-empty-note">
          Not enough multi-day interaction data yet to compare short-, medium-, and long-term activity trends.
        </p>
      ) : (
        <div className="curiosity-trend-list">
          {activeConcepts.slice(0, 8).map((concept) => {
            const stateKey = concept.state || 'STABLE'
            const shortPct = toPctBucket(concept.shortTermIntensity, maxIntensity)
            const mediumPct = toPctBucket(concept.mediumTermIntensity, maxIntensity)
            const longPct = toPctBucket(concept.longTermIntensity, maxIntensity)

            return (
              <div key={`${concept.topicKey}::${concept.nodeId}`} className="curiosity-trend-item">
                <div className="curiosity-trend-head">
                  <div className="curiosity-trend-title-group">
                    <span className="curiosity-trend-title">{concept.nodeTitle || concept.nodeId}</span>
                    <span className="curiosity-trend-topic">{concept.topic || concept.topicKey}</span>
                  </div>
                  <div className="curiosity-trend-badges">
                    <span className="curiosity-mono-meta">Trend {formatTrend(concept.curiosityTrend)}</span>
                    <span className={`curiosity-pill ${STATE_CLASS[stateKey] || 'curiosity-none'}`}>
                      {STATE_LABELS[stateKey] || stateKey}
                    </span>
                  </div>
                </div>

                <div className="curiosity-window-bars">
                  <div className="curiosity-window-row">
                    <span className="curiosity-window-label">{windowsDays.short}d</span>
                    <div className="curiosity-bar-track">
                      <div className={`curiosity-bar-fill curiosity-bar-short curiosity-pct-${shortPct}`} />
                    </div>
                    <span className="curiosity-window-val">{(concept.shortTermIntensity || 0).toFixed(2)}</span>
                  </div>
                  <div className="curiosity-window-row">
                    <span className="curiosity-window-label">{windowsDays.medium}d</span>
                    <div className="curiosity-bar-track">
                      <div className={`curiosity-bar-fill curiosity-bar-medium curiosity-pct-${mediumPct}`} />
                    </div>
                    <span className="curiosity-window-val">{(concept.mediumTermIntensity || 0).toFixed(2)}</span>
                  </div>
                  <div className="curiosity-window-row">
                    <span className="curiosity-window-label">{windowsDays.long}d</span>
                    <div className="curiosity-bar-track">
                      <div className={`curiosity-bar-fill curiosity-bar-long curiosity-pct-${longPct}`} />
                    </div>
                    <span className="curiosity-window-val">{(concept.longTermIntensity || 0).toFixed(2)}</span>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </article>
  )
}

export default CuriosityTrend
