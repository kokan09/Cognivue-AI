import { useState } from 'react'
import ConceptBridgeView from './ConceptBridgeView'

const CLASS_LABELS = {
  DISTANT_CONNECTION: 'Distant Connection',
  CROSS_DOMAIN_CONNECTION: 'Cross-Domain',
  NEARBY_CONNECTION: 'Nearby Connection',
  INSUFFICIENT_EVIDENCE: 'Insufficient Evidence',
}

const EVIDENCE_LABELS = {
  high: 'High evidence',
  medium: 'Medium evidence',
  low: 'Low evidence',
  none: 'No evidence',
}

function DiscoveryCard({ discovery, onAction, isSubmitting }) {
  const [expanded, setExpanded] = useState(false)
  const clsLabel = CLASS_LABELS[discovery.classification] || discovery.classification
  const evLabel = EVIDENCE_LABELS[discovery.evidenceQuality] || 'Low evidence'

  return (
    <article className="serendipity-card">
      <div className="serendipity-card-top">
        <div className="serendipity-card-titles">
          <div className="serendipity-domain-line">
            <span className="serendipity-domain-tag">{discovery.sourceDomainLabel}</span>
            <span className="serendipity-arrow-sep" aria-hidden="true">→</span>
            <span className="serendipity-domain-tag">{discovery.targetDomainLabel}</span>
          </div>
          <h4 className="serendipity-card-heading">
            {discovery.sourceTitle}
            <span className="serendipity-arrow-sep" aria-hidden="true">→</span>
            {discovery.targetTitle}
          </h4>
        </div>

        <div className="serendipity-card-badges">
          <span className="serendipity-badge">{clsLabel}</span>
          <span className="serendipity-meta-mono">Score {discovery.serendipityScore}/100</span>
          <span className="serendipity-meta-mono">{evLabel}</span>
        </div>
      </div>

      <p className="serendipity-explanation">{discovery.explanation}</p>

      <div className="serendipity-card-footer">
        <button
          type="button"
          className="serendipity-toggle-btn"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
        >
          {expanded ? 'Hide details' : 'Show bridge & evidence'}
        </button>

        <div className="serendipity-actions">
          <button
            type="button"
            className={`serendipity-action-btn ${discovery.status === 'saved' ? 'is-active' : ''}`}
            disabled={isSubmitting}
            onClick={() => onAction(discovery._id, 'saved')}
          >
            {discovery.status === 'saved' ? 'Saved' : 'Save'}
          </button>
          <button
            type="button"
            className={`serendipity-action-btn ${discovery.status === 'explored' ? 'is-active' : ''}`}
            disabled={isSubmitting}
            onClick={() => onAction(discovery._id, 'explored')}
          >
            {discovery.status === 'explored' ? 'Explored' : 'Explore'}
          </button>
          <button
            type="button"
            className={`serendipity-action-btn ${discovery.feedbackValue === 'useful' ? 'is-active' : ''}`}
            disabled={isSubmitting}
            onClick={() => onAction(discovery._id, 'useful')}
          >
            Useful
          </button>
          <button
            type="button"
            className={`serendipity-action-btn ${discovery.feedbackValue === 'not_useful' ? 'is-active' : ''}`}
            disabled={isSubmitting}
            onClick={() => onAction(discovery._id, 'not_useful')}
          >
            Not useful
          </button>
          <button
            type="button"
            className="serendipity-action-btn"
            disabled={isSubmitting}
            onClick={() => onAction(discovery._id, 'known')}
          >
            Already known
          </button>
          <button
            type="button"
            className="serendipity-action-btn"
            disabled={isSubmitting}
            onClick={() => onAction(discovery._id, 'dismissed')}
          >
            Dismiss
          </button>
        </div>
      </div>

      {expanded && (
        <div className="serendipity-details">
          <ConceptBridgeView discovery={discovery} />

          <div className="serendipity-evidence-grid">
            <div className="serendipity-evidence-item">
              <span className="serendipity-evidence-label">Connection type</span>
              <span className="serendipity-evidence-val">
                {discovery.connectionType === 'hybrid'
                  ? 'Graph Path + Semantic Similarity'
                  : discovery.connectionType === 'graph_path'
                    ? 'Verified Graph Path'
                    : 'Semantic Candidate (no graph edge)'}
              </span>
            </div>
            <div className="serendipity-evidence-item">
              <span className="serendipity-evidence-label">Semantic similarity</span>
              <span className="serendipity-evidence-val">
                {(Number(discovery.semanticSimilarity || 0) * 100).toFixed(1)}%
              </span>
            </div>
            <div className="serendipity-evidence-item">
              <span className="serendipity-evidence-label">Domain distance</span>
              <span className="serendipity-evidence-val">
                {(Number(discovery.domainDistance || 0) * 100).toFixed(0)}%
              </span>
            </div>
            <div className="serendipity-evidence-item">
              <span className="serendipity-evidence-label">Explanation source</span>
              <span className="serendipity-evidence-val">
                {discovery.explanationSource === 'ollama_grounded'
                  ? 'Grounded Ollama LLM'
                  : 'Deterministic Evidence Template'}
              </span>
            </div>
          </div>

          {Array.isArray(discovery.reasons) && discovery.reasons.length > 0 && (
            <ul className="serendipity-reasons">
              {discovery.reasons.map((r, idx) => (
                <li key={idx}>{r}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </article>
  )
}

export default DiscoveryCard
