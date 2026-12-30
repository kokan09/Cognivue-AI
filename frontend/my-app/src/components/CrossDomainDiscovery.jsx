import { useMemo, useState } from 'react'
import useSerendipity from '../hooks/useSerendipity'
import DiscoveryCard from './DiscoveryCard'
import '../styles/serendipity.css'

const FILTERS = [
  { key: 'ALL', label: 'All' },
  { key: 'DISTANT_CONNECTION', label: 'Distant' },
  { key: 'CROSS_DOMAIN_CONNECTION', label: 'Cross-Domain' },
  { key: 'NEARBY_CONNECTION', label: 'Nearby' },
]

function CrossDomainDiscovery() {
  const {
    discoveries,
    summary,
    loading,
    error,
    submittingId,
    refresh,
    sendFeedback,
  } = useSerendipity(12)

  const [selectedFilter, setSelectedFilter] = useState('ALL')
  const [showAll, setShowAll] = useState(false)

  const filtered = useMemo(() => {
    if (selectedFilter === 'ALL') return discoveries
    return discoveries.filter((d) => d.classification === selectedFilter)
  }, [discoveries, selectedFilter])

  const visible = showAll ? filtered : filtered.slice(0, 3)

  return (
    <section className="serendipity-section" aria-label="Cross-Domain Serendipity Engine">
      <div className="insights-card-header serendipity-header">
        <div>
          <p className="insights-eyebrow">Cross-Domain Serendipity Model (CDSM)</p>
          <h2 className="insights-card-title">Cross-Domain Discoveries</h2>
        </div>

        <button type="button" className="button button-small button-secondary" onClick={refresh}>
          Refresh
        </button>
      </div>

      {loading && (
        <div className="insights-state-card" role="status">
          <h3>Discovering cross-domain connections…</h3>
          <p>Analyzing Knowledge Graph bridges and semantic concept vectors across domains.</p>
        </div>
      )}

      {!loading && error && (
        <div className="insights-state-card" role="alert">
          <h3>Unable to load cross-domain discoveries</h3>
          <p>{error}</p>
          <button type="button" className="button button-small" onClick={refresh}>
            Try Again
          </button>
        </div>
      )}

      {!loading && !error && discoveries.length === 0 && (
        <div className="insights-state-card">
          <h3>No cross-domain discoveries yet</h3>
          <p>
            Explore concepts across multiple subjects to surface unexpected connections supported by graph bridges and shared terminology.
          </p>
        </div>
      )}

      {!loading && !error && discoveries.length > 0 && (
        <div className="serendipity-body">
          <div className="serendipity-summary-row" role="group" aria-label="Discovery category filters">
            {FILTERS.map((f) => {
              const count =
                f.key === 'ALL'
                  ? discoveries.length
                  : discoveries.filter((d) => d.classification === f.key).length
              return (
                <button
                  key={f.key}
                  type="button"
                  className={`serendipity-stat-btn ${selectedFilter === f.key ? 'is-selected' : ''}`}
                  onClick={() => setSelectedFilter(f.key)}
                >
                  <span className="serendipity-stat-label">{f.label}</span>
                  <strong className="serendipity-stat-val">{count}</strong>
                </button>
              )
            })}
          </div>

          <div className="serendipity-list">
            {visible.map((discovery) => (
              <DiscoveryCard
                key={discovery._id || discovery.discoveryKey}
                discovery={discovery}
                onAction={sendFeedback}
                isSubmitting={submittingId === discovery._id}
              />
            ))}
          </div>

          {filtered.length > 3 && (
            <div className="serendipity-expand-row">
              <button
                type="button"
                className="serendipity-toggle-btn"
                onClick={() => setShowAll((prev) => !prev)}
                aria-expanded={showAll}
              >
                {showAll
                  ? 'Show fewer discoveries'
                  : `Show all ${filtered.length} discoveries`}
              </button>
            </div>
          )}

          <p className="serendipity-footnote">
            Vector method: {summary.embeddingMethod === 'tfidf_concept_vector' ? 'Local TF-IDF concept vectors' : summary.embeddingMethod}. Semantic-only matches are marked as candidates and do not modify the Knowledge Graph.
          </p>
        </div>
      )}
    </section>
  )
}

export default CrossDomainDiscovery
