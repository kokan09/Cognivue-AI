import { useEffect, useState } from 'react'
import { getFrontierSummary, getPath } from '../service/frontierService'
import {
  formatFrontierMastery,
  FRONTIER_ZONE_CLASS,
  FRONTIER_ZONE_LABELS,
  FRONTIER_ZONE_ORDER,
  toFrontierPctBucket,
} from '../utils/frontierUi'

function FrontierOverview({ topic, onStatusChange }) {
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [expandedWhyId, setExpandedWhyId] = useState(null)
  const [pathsByNodeId, setPathsByNodeId] = useState({})

  useEffect(() => {
    if (!topic) {
      setSummary(null)
      setError('')
      onStatusChange?.('empty')
      return
    }

    let cancelled = false
    setLoading(true)
    setError('')

    getFrontierSummary(topic)
      .then((resp) => {
        if (cancelled) return
        setSummary(resp || null)
        onStatusChange?.('ok')
      })
      .catch((err) => {
        if (cancelled) return
        setSummary(null)
        setError(err?.response?.data?.message || 'Frontier summary unavailable.')
        onStatusChange?.('error')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [topic, onStatusChange])

  const handlePlanPath = async (nodeId) => {
    try {
      const resp = await getPath(topic, nodeId)
      setPathsByNodeId((prev) => ({ ...prev, [nodeId]: resp?.steps || [] }))
    } catch {
      setPathsByNodeId((prev) => ({ ...prev, [nodeId]: [] }))
    }
  }

  if (loading) {
    return (
      <article className="insights-card frontier-overview-section" role="status">
        <h3 className="insights-card-title">Cognitive Frontier</h3>
        <p className="mastery-empty-note">Loading frontier summary…</p>
      </article>
    )
  }

  if (error || !summary) {
    return null
  }

  const counts = summary.counts || {}
  const totalCount = FRONTIER_ZONE_ORDER.reduce((sum, z) => sum + (counts[z] || 0), 0)
  const recommendations = Array.isArray(summary.recommendations) ? summary.recommendations : []
  const blockedNodes = Array.isArray(summary.blockedNodes) ? summary.blockedNodes : []
  const needsVerification = Array.isArray(summary.needsVerification) ? summary.needsVerification : []
  const warnings = Array.isArray(summary.warnings) ? summary.warnings : []
  const follow = summary.followThrough30d || { recommendationsShown: 0, recommendationsFollowed: 0 }

  return (
    <article className="insights-card frontier-overview-section" aria-label="Cognitive Frontier Overview">
      <div className="insights-card-header">
        <div>
          <p className="insights-eyebrow">Cognitive Frontier Mapping</p>
          <h3 className="insights-card-title">Your Learning Boundary</h3>
        </div>
        <span className="insights-card-meta">
          You understand {summary.understoodCount || 0} concepts; {summary.readyCount || 0} are ready to learn next
        </span>
      </div>

      {/* Zone count bars (pure CSS, no inline styles) */}
      <div className="frontier-zone-bars">
        {FRONTIER_ZONE_ORDER.map((zone) => {
          const count = counts[zone] || 0
          const pct = toFrontierPctBucket(count, totalCount)
          return (
            <div key={zone} className="frontier-zone-bar-row">
              <div className="frontier-zone-bar-top">
                <span>{FRONTIER_ZONE_LABELS[zone]}</span>
                <span>{count}</span>
              </div>
              <div className="frontier-bar-track">
                <div
                  className={`frontier-bar-fill ${FRONTIER_ZONE_CLASS[zone]} frontier-pct-${pct}`}
                />
              </div>
            </div>
          )
        })}
      </div>

      {/* Ranked recommendations with expandable "why this?" score parts */}
      {recommendations.length > 0 ? (
        <ul className="mastery-frontier-list">
          {recommendations.map((item) => {
            const isWhyOpen = expandedWhyId === item.nodeId
            const parts = item.parts || {}
            return (
              <li key={item.nodeId} className="mastery-frontier-item">
                <div className="mastery-frontier-main">
                  <span className="mastery-frontier-title">
                    #{item.rank} {item.title || item.nodeId}
                  </span>
                  <span className="mastery-frontier-meta">
                    {FRONTIER_ZONE_LABELS[item.zone] || item.zone} · {formatFrontierMastery(item.mEff)} · {item.reason}
                  </span>
                  {isWhyOpen && (
                    <div className="frontier-parts-grid">
                      <span>Gap: {Number(parts.gap || 0).toFixed(2)}</span>
                      <span>Goal: {Number(parts.goal || 0).toFixed(2)}</span>
                      <span>Fit: {Number(parts.fit || 0).toFixed(2)}</span>
                      <span>Evidence: {Number(parts.evidence || 0).toFixed(2)}</span>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="button button-small button-secondary"
                  onClick={() => setExpandedWhyId(isWhyOpen ? null : item.nodeId)}
                >
                  {isWhyOpen ? 'Hide' : 'why this?'}
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="mastery-empty-note">
          {summary.suggestExpand
            ? 'All concepts mastered — consider expanding this roadmap.'
            : 'No frontier concepts available yet. Take a quiz to personalize.'}
        </p>
      )}

      {/* Blocked concepts + Plan path */}
      {blockedNodes.length > 0 && (
        <div className="mastery-confirm-box">
          <h4 className="mastery-confirm-title">Locked / Further Ahead</h4>
          <ul className="mastery-confirm-list">
            {blockedNodes.slice(0, 5).map((b) => (
              <li key={b.nodeId} className="mastery-confirm-item">
                <span className="mastery-frontier-title">{b.title}</span>
                <button
                  type="button"
                  className="button button-small button-secondary"
                  onClick={() => handlePlanPath(b.nodeId)}
                >
                  Plan path
                </button>
                {Array.isArray(pathsByNodeId[b.nodeId]) && pathsByNodeId[b.nodeId].length > 0 && (
                  <ol className="frontier-path-list">
                    {pathsByNodeId[b.nodeId].map((s) => (
                      <li key={s.nodeId}>{s.title}</li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Verification list */}
      {needsVerification.length > 0 && (
        <div className="mastery-confirm-box">
          <h4 className="mastery-confirm-title">Needs Verification</h4>
          <ul className="mastery-confirm-list">
            {needsVerification.map((v) => (
              <li key={v.nodeId} className="mastery-confirm-item">
                <span>{v.title}</span>
                <span className="mastery-chip-note">{formatFrontierMastery(v.mEff)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Graph cycle warnings */}
      {warnings.length > 0 && (
        <div className="frontier-warning-notice" role="status">
          <strong>Graph notice:</strong> {warnings[0]}
        </div>
      )}

      {/* 30-day recommendation follow-through */}
      <div className="frontier-follow-stats">
        <span>30-day recommendations shown: <strong>{follow.recommendationsShown}</strong></span>
        <span>Started within 24h: <strong>{follow.recommendationsFollowed}</strong></span>
      </div>
    </article>
  )
}

export default FrontierOverview
