import { useMemo, useState } from 'react'
import useCuriosity from '../hooks/useCuriosity'
import CuriosityTrend from './CuriosityTrend'
import CuriosityHistory from './CuriosityHistory'
import '../styles/curiosity.css'

const CORE_STATE_ORDER = ['INCREASING', 'STABLE', 'DECLINING', 'DORMANT', 'RESURFACING']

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

function formatScore(concept) {
  if (!concept || concept.insufficientData || !Number.isFinite(Number(concept.curiosityScore))) {
    return 'Not enough evidence yet'
  }
  return `${Math.round(Number(concept.curiosityScore))}/100`
}

function formatConfidence(concept) {
  if (!concept || concept.insufficientData) return 'Insufficient'
  const label = concept.confidenceLabel || 'low'
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`
}

function formatTopicLabel(topicKey) {
  if (!topicKey) return ''
  return topicKey.charAt(0).toUpperCase() + topicKey.slice(1)
}

function CuriosityOverview() {
  const { concepts, distribution, transitions, windowsDays, loading, error, refresh } = useCuriosity()
  const [selectedTopic, setSelectedTopic] = useState('')
  const [selectedState, setSelectedState] = useState('ALL')
  const [breakdownExpanded, setBreakdownExpanded] = useState(false)

  const topicKeys = useMemo(
    () => [...new Set(concepts.map((c) => c.topicKey).filter(Boolean))],
    [concepts]
  )

  const filteredConcepts = useMemo(() => {
    return concepts.filter((c) => {
      if (selectedTopic && c.topicKey !== selectedTopic) return false
      if (selectedState !== 'ALL' && c.state !== selectedState) return false
      return true
    })
  }, [concepts, selectedTopic, selectedState])

  const filteredDistribution = useMemo(() => {
    if (!selectedTopic) return distribution
    const counts = {
      INCREASING: 0,
      STABLE: 0,
      DECLINING: 0,
      DORMANT: 0,
      RESURFACING: 0,
      INSUFFICIENT_DATA: 0,
      NO_EVIDENCE: 0,
    }
    for (const c of concepts) {
      if (c.topicKey !== selectedTopic) continue
      if (c.state in counts) counts[c.state] += 1
    }
    return counts
  }, [concepts, distribution, selectedTopic])

  const filteredTransitions = useMemo(() => {
    if (!selectedTopic) return transitions
    return transitions.filter((t) => t.topicKey === selectedTopic)
  }, [transitions, selectedTopic])

  const totalCoreCount = CORE_STATE_ORDER.reduce(
    (sum, st) => sum + (filteredDistribution[st] || 0),
    0
  )

  const totalTracked = Object.values(filteredDistribution).reduce((sum, n) => sum + (n || 0), 0)

  return (
    <section className="curiosity-overview-section" aria-label="Curiosity Decay Modeling Overview">
      <div className="insights-card-header curiosity-overview-header">
        <div>
          <p className="insights-eyebrow">Temporal Curiosity Dynamics Model</p>
          <h2 className="insights-card-title">Curiosity Dynamics</h2>
        </div>

        <div className="curiosity-controls">
          {topicKeys.length > 1 && (
            <label className="curiosity-picker">
              <span className="curiosity-picker-label">Topic</span>
              <select
                className="curiosity-select"
                value={selectedTopic}
                onChange={(e) => setSelectedTopic(e.target.value)}
              >
                <option value="">All Topics</option>
                {topicKeys.map((tk) => (
                  <option key={tk} value={tk}>
                    {formatTopicLabel(tk)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      {loading && (
        <div className="insights-state-card" role="status">
          <h3>Analyzing curiosity trends…</h3>
          <p>Evaluating time-decayed exploratory signals across your concepts.</p>
        </div>
      )}

      {!loading && error && (
        <div className="insights-state-card" role="alert">
          <h3>Unable to load curiosity dynamics</h3>
          <p>{error}</p>
          <button type="button" className="button button-small" onClick={refresh}>
            Try Again
          </button>
        </div>
      )}

      {!loading && !error && concepts.length === 0 && (
        <div className="insights-state-card">
          <h3>No curiosity evidence yet</h3>
          <p>
            Search topics, revisit concepts, save bookmarks, and explore modules over multiple sessions to track how your interest evolves.
          </p>
        </div>
      )}

      {!loading && !error && concepts.length > 0 && (
        <div className="curiosity-overview-grid">
          {/* Distribution summary cards */}
          <div className="curiosity-summary-grid" role="group" aria-label="Curiosity state filters">
            <button
              type="button"
              className={`curiosity-stat-card ${selectedState === 'ALL' ? 'is-selected' : ''}`}
              onClick={() => setSelectedState('ALL')}
            >
              <span className="curiosity-stat-label">All Tracked</span>
              <strong className="curiosity-stat-value">{totalTracked}</strong>
            </button>
            {CORE_STATE_ORDER.map((state) => (
              <button
                key={state}
                type="button"
                className={`curiosity-stat-card ${STATE_CLASS[state]} ${selectedState === state ? 'is-selected' : ''}`}
                onClick={() => setSelectedState((prev) => (prev === state ? 'ALL' : state))}
              >
                <span className="curiosity-stat-label">{STATE_LABELS[state]}</span>
                <strong className="curiosity-stat-value">{filteredDistribution[state] || 0}</strong>
              </button>
            ))}
          </div>

          {/* Distribution bars + trend comparison */}
          <div className="insights-grid-two">
            <article className="insights-card">
              <div className="insights-card-header">
                <h3 className="insights-card-title">Curiosity Distribution</h3>
                <span className="insights-card-meta">
                  {totalCoreCount} classified · {(filteredDistribution.INSUFFICIENT_DATA || 0) + (filteredDistribution.NO_EVIDENCE || 0)} awaiting evidence
                </span>
              </div>

              <div className="curiosity-state-bars">
                {CORE_STATE_ORDER.map((state) => {
                  const count = filteredDistribution[state] || 0
                  const pct = toPctBucket(count, Math.max(1, totalCoreCount))
                  return (
                    <div key={state} className="curiosity-state-bar-row">
                      <div className="curiosity-state-bar-top">
                        <span className="curiosity-legend-item">
                          <span className={`curiosity-legend-swatch ${STATE_CLASS[state]}`} aria-hidden="true" />
                          <span>{STATE_LABELS[state]}</span>
                        </span>
                        <span className="curiosity-state-bar-count">{count}</span>
                      </div>
                      <div className="curiosity-bar-track">
                        <div className={`curiosity-bar-fill ${STATE_CLASS[state]} curiosity-pct-${pct}`} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </article>

            <CuriosityTrend
              concepts={selectedTopic ? concepts.filter((c) => c.topicKey === selectedTopic) : concepts}
              windowsDays={windowsDays}
            />
          </div>

          {/* Explainable concept list */}
          <article className="insights-card">
            <div className="insights-card-header curiosity-collapsible-header">
              <h3 className="insights-card-title">Concept Curiosity Breakdown</h3>
              <div className="curiosity-collapsible-actions">
                <span className="insights-card-meta">
                  {selectedState === 'ALL'
                    ? `${filteredConcepts.length} concepts`
                    : `${filteredConcepts.length} ${STATE_LABELS[selectedState]?.toLowerCase() || ''}`}
                </span>
                {filteredConcepts.length > 0 && (
                  <button
                    type="button"
                    className="curiosity-expand-btn"
                    onClick={() => setBreakdownExpanded((prev) => !prev)}
                    aria-expanded={breakdownExpanded}
                  >
                    {breakdownExpanded ? 'Collapse' : `Expand all (${filteredConcepts.length})`}
                  </button>
                )}
              </div>
            </div>

            {filteredConcepts.length === 0 ? (
              <p className="curiosity-empty-note">No concepts match the selected filter.</p>
            ) : !breakdownExpanded ? (
              <p className="curiosity-empty-note">
                Details collapsed. Click <strong>Expand all</strong> to view all {filteredConcepts.length} concepts and reasons.
              </p>
            ) : (
              <div className="curiosity-concept-list">
                {filteredConcepts.map((concept) => {
                  const stateKey = concept.state || 'NO_EVIDENCE'
                  return (
                    <div key={`${concept.topicKey}::${concept.nodeId}`} className="curiosity-concept-card">
                      <div className="curiosity-concept-head">
                        <div className="curiosity-concept-meta">
                          <strong className="curiosity-concept-title">
                            {concept.nodeTitle || concept.nodeId}
                          </strong>
                          <span className="curiosity-trend-topic">{concept.topic || concept.topicKey}</span>
                        </div>

                        <div className="curiosity-concept-metrics">
                          <span className="curiosity-mono-meta">{formatScore(concept)}</span>
                          <span className="curiosity-mono-meta">Confidence: {formatConfidence(concept)}</span>
                          <span className={`curiosity-pill ${STATE_CLASS[stateKey] || 'curiosity-none'}`}>
                            {STATE_LABELS[stateKey] || stateKey}
                          </span>
                        </div>
                      </div>

                      {Array.isArray(concept.reasons) && concept.reasons.length > 0 && (
                        <ul className="curiosity-reasons-list">
                          {concept.reasons.map((reason, idx) => (
                            <li key={idx}>{reason}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </article>

          {/* Historical state transitions */}
          <CuriosityHistory transitions={filteredTransitions} />
        </div>
      )}
    </section>
  )
}

export default CuriosityOverview
