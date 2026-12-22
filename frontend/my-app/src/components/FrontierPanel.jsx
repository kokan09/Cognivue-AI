import { useState } from 'react'
import behaviorTracker from '../service/behaviorTracker'
import { getPath } from '../service/frontierService'
import { getZoneLabel } from '../utils/frontierUi'

function FrontierPanel({
  topic,
  frontierData,
  onStartConcept,
  onExpandRoadmap,
}) {
  const [isOpen, setIsOpen] = useState(true)
  const [dismissedIds, setDismissedIds] = useState({})
  const [pathsByNodeId, setPathsByNodeId] = useState({})
  const [pathLoadingId, setPathLoadingId] = useState(null)

  if (!frontierData || frontierData.error) return null
  const items = (frontierData.next?.items || []).filter((item) => !dismissedIds[item.nodeId])
  const blockedNodes = Object.values(frontierData.zoneByNodeId || {}).filter(
    (n) => n.zone === 'blocked' || n.zone === 'beyond'
  )

  const handleStart = (nodeId) => {
    behaviorTracker.track('frontier_click', { topic, nodeId })
    onStartConcept?.(nodeId)
  }

  const handleDismiss = (nodeId) => {
    behaviorTracker.track('frontier_dismiss', { topic, nodeId })
    setDismissedIds((prev) => ({ ...prev, [nodeId]: true }))
  }

  const handlePlanPath = async (nodeId) => {
    if (!topic || !nodeId) return
    setPathLoadingId(nodeId)
    try {
      const resp = await getPath(topic, nodeId)
      setPathsByNodeId((prev) => ({ ...prev, [nodeId]: resp?.steps || [] }))
    } catch {
      setPathsByNodeId((prev) => ({ ...prev, [nodeId]: [] }))
    } finally {
      setPathLoadingId(null)
    }
  }

  return (
    <section className="frontier-panel" aria-label="Next concepts">
      <button
        type="button"
        className="frontier-panel-toggle"
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
      >
        <span>Next concepts</span>
        <span>{isOpen ? '▾' : '▸'}</span>
      </button>

      {isOpen && (
        <>
          {frontierData.suggestExpand && (
            <div className="frontier-empty-text">
              <p>You have mastered all concepts in this roadmap.</p>
              {onExpandRoadmap && (
                <button
                  type="button"
                  className="button button-small"
                  onClick={onExpandRoadmap}
                >
                  Expand roadmap
                </button>
              )}
            </div>
          )}

          {!frontierData.suggestExpand && frontierData.coldStart && items.length === 0 && (
            <p className="frontier-empty-text">
              Take a quiz on any concept to personalize your roadmap.
            </p>
          )}

          {!frontierData.suggestExpand && items.length > 0 && (
            <ul className="frontier-panel-list">
              {items.map((item) => (
                <li key={item.nodeId} className="frontier-panel-item">
                  <div className="frontier-panel-item-top">
                    <span>#{item.rank} {item.title || item.nodeId}</span>
                    <span className="frontier-flag-chip">{getZoneLabel(item.zone)}</span>
                  </div>
                  <p className="frontier-panel-reason">{item.reason}</p>
                  <div className="frontier-panel-flags">
                    {item.flags?.needsVerification && (
                      <span className="frontier-flag-chip">Verify prerequisite first</span>
                    )}
                    {item.flags?.noEvidence && (
                      <span className="frontier-flag-chip">Not yet assessed</span>
                    )}
                    {item.flags?.exposedNotAssessed && (
                      <span className="frontier-flag-chip">Exposed, unverified</span>
                    )}
                    {item.flags?.decayedPrerequisite && (
                      <span className="frontier-flag-chip">Prerequisite decayed</span>
                    )}
                  </div>
                  <div className="frontier-panel-actions">
                    <button
                      type="button"
                      className="button button-small"
                      onClick={() => handleStart(item.nodeId)}
                    >
                      Start
                    </button>
                    <button
                      type="button"
                      className="button button-small button-secondary"
                      onClick={() => handleDismiss(item.nodeId)}
                    >
                      Dismiss
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {blockedNodes.length > 0 && (
            <ul className="frontier-panel-list">
              {blockedNodes.slice(0, 3).map((b) => (
                <li key={b.nodeId} className="frontier-panel-item">
                  <div className="frontier-panel-item-top">
                    <span>{b.title || b.nodeId}</span>
                    <span className="frontier-flag-chip">Locked</span>
                  </div>
                  <div className="frontier-panel-actions">
                    <button
                      type="button"
                      className="button button-small button-secondary"
                      onClick={() => handlePlanPath(b.nodeId)}
                      disabled={pathLoadingId === b.nodeId}
                    >
                      {pathLoadingId === b.nodeId ? 'Planning…' : 'Plan path'}
                    </button>
                  </div>
                  {Array.isArray(pathsByNodeId[b.nodeId]) && pathsByNodeId[b.nodeId].length > 0 && (
                    <ol className="frontier-path-list">
                      {pathsByNodeId[b.nodeId].map((step) => (
                        <li key={step.nodeId}>
                          {step.title} {step.parallelizable ? '(parallel)' : ''}
                        </li>
                      ))}
                    </ol>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}

export default FrontierPanel
