function RelatedTopicWaves({ relatedConcepts = [], onSelectConcept }) {
  if (!Array.isArray(relatedConcepts) || relatedConcepts.length === 0) {
    return (
      <p className="ccwd-empty-note">
        No related concepts with sufficient cohort data were found in the Knowledge Graph.
      </p>
    )
  }

  return (
    <div className="ccwd-related-wrap">
      <p className="ccwd-related-disclaimer">
        Shows temporal co-growth among Knowledge Graph neighbors (not causal influence).
      </p>
      <ul className="ccwd-related-list">
        {relatedConcepts.map((rc) => {
          const growthPct = Number.isFinite(Number(rc.growthRate))
            ? `${rc.growthRate > 0 ? '+' : ''}${Math.round(Number(rc.growthRate) * 100)}%`
            : '—'
          return (
            <li key={rc.conceptId} className="ccwd-related-item">
              <button
                type="button"
                className="ccwd-related-btn"
                onClick={() => onSelectConcept?.(rc.conceptId)}
              >
                <div className="ccwd-related-main">
                  <strong className="ccwd-related-title">{rc.nodeTitle || rc.nodeId}</strong>
                  <span className="ccwd-related-rel">
                    {String(rc.relationship || 'related').replace(/_/g, ' ')} · {rc.waveState}
                  </span>
                </div>
                <div className="ccwd-related-right">
                  {rc.coGrowing && <span className="ccwd-cogrow-tag">Co-growing</span>}
                  <span className="ccwd-related-growth">{growthPct}</span>
                </div>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export default RelatedTopicWaves
