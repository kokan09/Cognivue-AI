import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  getConceptMastery,
  getFrontier,
  getMastery,
  getTopicMastery,
} from '../service/masteryService'
import MasteryChip from './MasteryChip'
import FrontierOverview from './FrontierOverview'
import {
  formatMasteryScore,
  hasMasteryEvidence,
  STATE_CLASS_NAMES,
  STATE_LABELS,
} from '../utils/masteryUi'

const STATE_ORDER = ['unexplored', 'emerging', 'developing', 'mastered']

const CONFIDENCE_TEXT = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
}

function formatActivityDate(isoStr) {
  if (!isoStr) return '—'
  const d = new Date(isoStr)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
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

function formatTopicLabel(topicKey) {
  if (!topicKey) return ''
  return topicKey.charAt(0).toUpperCase() + topicKey.slice(1)
}

function toPctBucket(value, max) {
  if (!max || !value || value <= 0) return 0
  const raw = Math.min(100, Math.max(0, (value / max) * 100))
  return Math.round(raw / 5) * 5
}

function formatAlpha(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—'
  return Number(val).toFixed(3)
}

function formatNumberScore(val) {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—'
  return `${Math.round(Number(val))}%`
}

function MasteryOverview() {
  const [concepts, setConcepts] = useState([])
  const [selectedTopic, setSelectedTopic] = useState('')
  const [rollup, setRollup] = useState(null)
  const [frontierItems, setFrontierItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [topicLoading, setTopicLoading] = useState(false)
  const [error, setError] = useState('')
  const [frontierStatus, setFrontierStatus] = useState('idle')

  const [expandedId, setExpandedId] = useState(null)
  const [historyLoadingId, setHistoryLoadingId] = useState(null)
  const [historyErrors, setHistoryErrors] = useState({})
  const historyCacheRef = useRef(new Map())
  const [, setHistoryVersion] = useState(0)

  const loadAllConcepts = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await getMastery()
      const list = Array.isArray(data?.concepts) ? data.concepts : []
      setConcepts(list)
      if (list.length > 0) {
        const topics = [...new Set(list.map((c) => c.topicKey).filter(Boolean))]
        setSelectedTopic((prev) => (prev && topics.includes(prev) ? prev : topics[0] || ''))
      } else {
        setSelectedTopic('')
        setRollup(null)
        setFrontierItems([])
      }
    } catch (err) {
      if (err?.response?.status === 401) {
        setError('Sign in to view your knowledge mastery profile.')
      } else {
        setError(err?.response?.data?.message || 'Unable to load mastery data right now.')
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAllConcepts()
  }, [loadAllConcepts])

  useEffect(() => {
    if (!selectedTopic) {
      setRollup(null)
      setFrontierItems([])
      return
    }

    let cancelled = false
    setTopicLoading(true)

    Promise.all([getTopicMastery(selectedTopic), getFrontier(selectedTopic)])
      .then(([topicResp, frontierResp]) => {
        if (cancelled) return
        setRollup(topicResp || null)
        setFrontierItems(Array.isArray(frontierResp?.frontier) ? frontierResp.frontier : [])
      })
      .catch(() => {
        if (cancelled) return
        setRollup(null)
        setFrontierItems([])
      })
      .finally(() => {
        if (!cancelled) setTopicLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [selectedTopic])

  const topicKeys = useMemo(
    () => [...new Set(concepts.map((c) => c.topicKey).filter(Boolean))],
    [concepts]
  )

  const visibleConcepts = useMemo(
    () => (selectedTopic ? concepts.filter((c) => c.topicKey === selectedTopic) : concepts),
    [concepts, selectedTopic]
  )

  const needsConfirmationList = useMemo(
    () => visibleConcepts.filter((c) => Boolean(c.needsConfirmation)),
    [visibleConcepts]
  )

  const stateCounts = useMemo(() => {
    const raw = rollup?.stateCounts || {}
    if (rollup?.stateCounts) {
      return {
        unexplored: (raw.not_assessed || 0) + (raw.unexplored || 0),
        emerging: raw.emerging || 0,
        developing: raw.developing || 0,
        mastered: raw.mastered || 0,
      }
    }
    const fallback = { unexplored: 0, emerging: 0, developing: 0, mastered: 0 }
    for (const c of visibleConcepts) {
      const key = !hasMasteryEvidence(c) || c.state === 'not_assessed' ? 'unexplored' : c.state
      if (key in fallback) fallback[key] += 1
      else fallback.unexplored += 1
    }
    return fallback
  }, [rollup, visibleConcepts])

  const totalStateCount = STATE_ORDER.reduce((sum, key) => sum + (stateCounts[key] || 0), 0)

  const handleToggleHistory = async (conceptId) => {
    if (expandedId === conceptId) {
      setExpandedId(null)
      return
    }
    setExpandedId(conceptId)
    if (historyCacheRef.current.has(conceptId)) return

    setHistoryLoadingId(conceptId)
    setHistoryErrors((prev) => ({ ...prev, [conceptId]: '' }))
    try {
      const resp = await getConceptMastery(conceptId)
      const history = Array.isArray(resp?.concept?.history) ? resp.concept.history : []
      historyCacheRef.current.set(conceptId, history)
      setHistoryVersion((v) => v + 1)
    } catch (err) {
      setHistoryErrors((prev) => ({
        ...prev,
        [conceptId]: err?.response?.data?.message || 'Could not load concept history.',
      }))
    } finally {
      setHistoryLoadingId(null)
    }
  }

  return (
    <section className="mastery-overview-section" aria-label="Knowledge Mastery Overview">
      <div className="insights-card-header mastery-overview-header">
        <div>
          <p className="insights-eyebrow">Knowledge Mastery Modelling</p>
          <h2 className="insights-card-title">Mastery Profile</h2>
        </div>

        {topicKeys.length > 1 && (
          <label className="mastery-topic-picker">
            <span className="mastery-topic-picker-label">Topic</span>
            <select
              className="mastery-topic-select"
              value={selectedTopic}
              onChange={(e) => {
                setSelectedTopic(e.target.value)
                setExpandedId(null)
              }}
            >
              {topicKeys.map((tk) => (
                <option key={tk} value={tk}>
                  {formatTopicLabel(tk)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {loading && (
        <div className="insights-state-card" role="status">
          <h3>Loading mastery profile…</h3>
          <p>Calculating decayed mastery and confidence across your concepts.</p>
        </div>
      )}

      {!loading && error && (
        <div className="insights-state-card" role="alert">
          <h3>Unable to load mastery</h3>
          <p>{error}</p>
          <button type="button" className="button button-small" onClick={loadAllConcepts}>
            Try Again
          </button>
        </div>
      )}

      {!loading && !error && concepts.length === 0 && (
        <div className="insights-state-card">
          <h3>No mastery data yet</h3>
          <p>Start a quiz to build your mastery profile.</p>
        </div>
      )}

      {!loading && !error && concepts.length > 0 && (
        <div className="mastery-overview-grid">
          {/* Topic roll-up + state distribution */}
          <div className="insights-grid-two">
            <article className="insights-card">
              <div className="insights-card-header">
                <h3 className="insights-card-title">
                  {formatTopicLabel(selectedTopic)} Mastery
                </h3>
                <span className="insights-card-meta">
                  {topicLoading ? 'Updating…' : `${totalStateCount} concepts`}
                </span>
              </div>

              {rollup?.hasEvidence && Number.isFinite(Number(rollup?.topicMastery)) ? (
                <div className="mastery-topic-score-block">
                  <strong className="mastery-topic-score-value">
                    {formatMasteryScore(rollup.topicMastery)}
                  </strong>
                  <div className="mastery-bar-track">
                    <div
                      className={`mastery-bar-fill mastery-developing mastery-pct-${toPctBucket(rollup.topicMastery, 100)}`}
                    />
                  </div>
                </div>
              ) : (
                <p className="mastery-empty-note">Not enough evidence yet for a topic average.</p>
              )}

              <div className="mastery-state-bars">
                {STATE_ORDER.map((state) => {
                  const count = stateCounts[state] || 0
                  const pct = toPctBucket(count, totalStateCount)
                  return (
                    <div key={state} className="mastery-state-bar-row">
                      <div className="mastery-state-bar-top">
                        <span className="mastery-legend-item">
                          <span
                            className={`mastery-legend-swatch ${STATE_CLASS_NAMES[state]}`}
                            aria-hidden="true"
                          />
                          <span>{STATE_LABELS[state]}</span>
                        </span>
                        <span className="mastery-state-bar-count">{count}</span>
                      </div>
                      <div className="mastery-bar-track">
                        <div
                          className={`mastery-bar-fill ${STATE_CLASS_NAMES[state]} mastery-pct-${pct}`}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </article>

            {/* Next up (frontier) fallback when FrontierOverview is unavailable */}
            {frontierStatus !== 'ok' && (
            <article className="insights-card">
              <div className="insights-card-header">
                <h3 className="insights-card-title">Next Up</h3>
                <span className="insights-card-meta">Prerequisite frontier</span>
              </div>

              {frontierItems.length > 0 ? (
                <ul className="mastery-frontier-list">
                  {frontierItems.map((item) => {
                    const evidence = hasMasteryEvidence(item)
                    return (
                      <li key={item.conceptId} className="mastery-frontier-item">
                        <div className="mastery-frontier-main">
                          <span className="mastery-frontier-title">{item.title || item.nodeId}</span>
                          <span className="mastery-frontier-meta">
                            {evidence
                              ? `${STATE_LABELS[item.state] || 'Unexplored'} · ${formatMasteryScore(item.m)}`
                              : 'Not enough evidence yet'}
                          </span>
                        </div>
                        <span className={`mastery-pill ${STATE_CLASS_NAMES[item.state] || 'mastery-unexplored'}`}>
                          {STATE_LABELS[item.state] || 'Unexplored'}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="mastery-empty-note">
                  {topicLoading
                    ? 'Loading recommendations…'
                    : 'No frontier concepts available for this topic yet.'}
                </p>
              )}

              {needsConfirmationList.length > 0 && (
                <div className="mastery-confirm-box">
                  <h4 className="mastery-confirm-title">Needs Confirmation</h4>
                  <ul className="mastery-confirm-list">
                    {needsConfirmationList.map((c) => (
                      <li key={c.conceptId} className="mastery-confirm-item">
                        <span className="mastery-frontier-title">{c.nodeId}</span>
                        <span className="mastery-chip-note">Take a confirmation quiz</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
            )}
          </div>

          <FrontierOverview topic={selectedTopic} onStatusChange={setFrontierStatus} />

          {/* Concept mastery table + expandable history timeline */}
          <article className="insights-card">
            <div className="insights-card-header">
              <h3 className="insights-card-title">Concept Breakdown</h3>
              <span className="insights-card-meta">{visibleConcepts.length} tracked</span>
            </div>

            <div className="mastery-table-wrap">
              <table className="mastery-table">
                <thead>
                  <tr>
                    <th>Concept</th>
                    <th>State</th>
                    <th>Score</th>
                    <th>Confidence</th>
                    <th>Last Activity</th>
                    <th>Explanation</th>
                    <th>History</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleConcepts.map((c) => {
                    const evidence = hasMasteryEvidence(c)
                    const isInsufficient = !evidence || Boolean(c.insufficientData)
                    const confText = evidence
                      ? CONFIDENCE_TEXT[String(c.confidenceLabel || '').toLowerCase()] || '—'
                      : '—'
                    const isExpanded = expandedId === c.conceptId
                    const cachedHistory = historyCacheRef.current.get(c.conceptId) || []

                    return (
                      <MasteryTableRow
                        key={c.conceptId}
                        concept={c}
                        evidence={evidence}
                        isInsufficient={isInsufficient}
                        confText={confText}
                        isExpanded={isExpanded}
                        history={cachedHistory}
                        historyLoading={historyLoadingId === c.conceptId}
                        historyError={historyErrors[c.conceptId] || ''}
                        onToggleHistory={() => handleToggleHistory(c.conceptId)}
                      />
                    )
                  })}
                </tbody>
              </table>
            </div>
          </article>
        </div>
      )}
    </section>
  )
}

function MasteryTableRow({
  concept,
  evidence,
  isInsufficient,
  confText,
  isExpanded,
  history,
  historyLoading,
  historyError,
  onToggleHistory,
}) {
  return (
    <>
      <tr className="mastery-table-row">
        <td className="mastery-cell-concept">{concept.nodeId}</td>
        <td>
          <MasteryChip record={concept} />
        </td>
        <td className="mastery-cell-mono">
          {evidence ? formatMasteryScore(concept.m) : 'Not enough evidence yet'}
        </td>
        <td>{isInsufficient && !evidence ? '—' : confText}</td>
        <td className="mastery-cell-mono">{formatActivityDate(concept.lastActivity)}</td>
        <td className="mastery-cell-explanation">
          {isInsufficient && !evidence
            ? 'Not enough evidence yet.'
            : concept.explanation || '—'}
        </td>
        <td>
          <button
            type="button"
            className="button button-small button-secondary mastery-history-btn"
            onClick={onToggleHistory}
            aria-expanded={isExpanded}
          >
            {isExpanded ? 'Hide' : 'View'}
          </button>
        </td>
      </tr>

      {isExpanded && (
        <tr className="mastery-history-row">
          <td colSpan={7}>
            <div className="mastery-timeline-panel">
              {historyLoading && <p className="mastery-empty-note">Loading history…</p>}
              {!historyLoading && historyError && (
                <p className="mastery-empty-note" role="alert">{historyError}</p>
              )}
              {!historyLoading && !historyError && history.length === 0 && (
                <p className="mastery-empty-note">No history entries yet.</p>
              )}
              {!historyLoading && !historyError && history.length > 0 && (
                <ol className="mastery-timeline">
                  {[...history].reverse().map((entry, idx) => (
                    <li key={`${entry.t}-${entry.type}-${idx}`} className="mastery-timeline-item">
                      <span className="mastery-timeline-dot" aria-hidden="true" />
                      <div className="mastery-timeline-content">
                        <div className="mastery-timeline-top">
                          <strong className="mastery-timeline-type">{entry.type}</strong>
                          <span className="mastery-timeline-date">{formatDateTime(entry.t)}</span>
                        </div>
                        <div className="mastery-timeline-metrics">
                          <span>Score: {formatNumberScore(entry.s)}</span>
                          <span>α: {formatAlpha(entry.alpha)}</span>
                          <span>New M: {formatNumberScore(entry.m)}</span>
                        </div>
                        {entry.note && <p className="mastery-timeline-note">{entry.note}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

export default MasteryOverview
