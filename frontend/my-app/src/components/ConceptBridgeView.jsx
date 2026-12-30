function ConceptBridgeView({ discovery }) {
  const {
    sourceTitle,
    sourceDomainLabel,
    targetTitle,
    targetDomainLabel,
    graphPath = [],
    sharedTerms = [],
    connectionType,
  } = discovery

  const hasPath = Array.isArray(graphPath) && graphPath.length > 0

  if (!hasPath) {
    return (
      <div className="serendipity-bridge" aria-label="Semantic concept bridge">
        <div className="serendipity-bridge-node">
          <span className="serendipity-bridge-role">Source</span>
          <strong>{sourceTitle}</strong>
          <span className="serendipity-bridge-domain">{sourceDomainLabel}</span>
        </div>

        <div className="serendipity-bridge-connector">
          <span className="serendipity-bridge-arrow" aria-hidden="true">⇢</span>
          <span className="serendipity-bridge-rel">
            {sharedTerms.length > 0
              ? `Shared: ${sharedTerms.slice(0, 3).join(', ')}`
              : 'Semantic candidate'}
          </span>
        </div>

        <div className="serendipity-bridge-node">
          <span className="serendipity-bridge-role">Target</span>
          <strong>{targetTitle}</strong>
          <span className="serendipity-bridge-domain">{targetDomainLabel}</span>
        </div>
      </div>
    )
  }

  const chain = [
    {
      title: graphPath[0].fromTitle || sourceTitle,
      role: 'Source',
      domain: sourceDomainLabel,
    },
    ...graphPath.map((step, idx) => ({
      title: step.toTitle || step.toConceptId,
      role: idx === graphPath.length - 1 ? 'Target' : 'Bridge',
      domain: idx === graphPath.length - 1 ? targetDomainLabel : step.toTopicKey,
      relationship: step.relationship,
    })),
  ]

  return (
    <div className="serendipity-bridge" aria-label={`${connectionType} concept bridge`}>
      {chain.map((node, idx) => (
        <div key={`${node.title}-${idx}`} className="serendipity-bridge-segment">
          {idx > 0 && (
            <div className="serendipity-bridge-connector">
              <span className="serendipity-bridge-arrow" aria-hidden="true">→</span>
              {node.relationship && (
                <span className="serendipity-bridge-rel">{node.relationship}</span>
              )}
            </div>
          )}
          <div className={`serendipity-bridge-node ${node.role === 'Bridge' ? 'is-bridge' : ''}`}>
            <span className="serendipity-bridge-role">{node.role}</span>
            <strong>{node.title}</strong>
            <span className="serendipity-bridge-domain">{node.domain}</span>
          </div>
        </div>
      ))}
    </div>
  )
}

export default ConceptBridgeView
