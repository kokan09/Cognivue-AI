function toPctBucket(value, max) {
  if (!max || !value || value <= 0) return 0
  const raw = Math.min(100, Math.max(0, (value / max) * 100))
  return Math.round(raw / 5) * 5
}

function CuriosityWaveChart({ series = [], baseline = null, nodeTitle = '' }) {
  if (!Array.isArray(series) || series.length === 0) {
    return (
      <p className="ccwd-empty-note">
        No unsuppressed historical periods available yet for this concept.
      </p>
    )
  }

  const maxInterest = Math.max(
    1,
    baseline || 0,
    ...series.map((pt) => Math.max(Number(pt.normalizedInterest) || 0, Number(pt.smoothedActivity) || 0))
  )

  return (
    <div className="ccwd-chart-wrap">
      <div className="ccwd-chart-meta">
        <span>
          Population-normalized interest R(c, t) for <strong>{nodeTitle}</strong>
        </span>
        {Number.isFinite(Number(baseline)) && (
          <span className="ccwd-baseline-tag">
            Historical baseline: {Math.round(Number(baseline) * 10) / 10}%
          </span>
        )}
      </div>

      <div className="ccwd-chart-bars" role="img" aria-label={`Population interest trend for ${nodeTitle}`}>
        {series.map((pt) => {
          const interest = Number(pt.normalizedInterest) || 0
          const smoothed = Number(pt.smoothedActivity) || 0
          const rawPct = toPctBucket(interest, maxInterest)
          const smoothPct = toPctBucket(smoothed, maxInterest)
          const shortBucket = String(pt.timeBucket || '').slice(-5)

          return (
            <div
              key={pt.timeBucket}
              className="ccwd-chart-col"
              title={`${pt.timeBucket}: ${interest}% interest (EWMA ${smoothed}%), ${pt.uniqueLearners ?? '—'} unique learners`}
            >
              <div className="ccwd-chart-track">
                <div
                  className={`ccwd-chart-bar-raw ccwd-h-pct-${rawPct}`}
                  aria-hidden="true"
                />
                <div
                  className={`ccwd-chart-bar-ewma ccwd-h-pct-${smoothPct}`}
                  aria-hidden="true"
                />
              </div>
              <span className="ccwd-chart-label">{shortBucket}</span>
            </div>
          )
        })}
      </div>

      <div className="ccwd-chart-legend">
        <span className="ccwd-legend-item">
          <span className="ccwd-swatch ccwd-swatch-raw" aria-hidden="true" />
          Normalized interest R(c, t)
        </span>
        <span className="ccwd-legend-item">
          <span className="ccwd-swatch ccwd-swatch-ewma" aria-hidden="true" />
          Smoothed EWMA
        </span>
      </div>
    </div>
  )
}

export default CuriosityWaveChart
