import { useEffect, useMemo, useState } from 'react'
import useCollectiveCuriosity from '../hooks/useCollectiveCuriosity'
import EmergingTopics from './EmergingTopics'
import CuriosityWaveChart from './CuriosityWaveChart'
import RelatedTopicWaves from './RelatedTopicWaves'
import CollectiveWaveHistory from './CollectiveWaveHistory'
import '../styles/collectiveCuriosity.css'

const CORE_STATES = ['EMERGING', 'ACCELERATING', 'PEAK', 'STABILIZING', 'DECLINING']

const STATE_LABELS = {
  ALL: 'All',
  EMERGING: 'Emerging',
  ACCELERATING: 'Accelerating',
  PEAK: 'Peak',
  STABILIZING: 'Stabilizing',
  DECLINING: 'Declining',
  STEADY: 'Steady',
}

const STATE_CLASS = {
  EMERGING: 'ccwd-state-emerging',
  ACCELERATING: 'ccwd-state-accelerating',
  PEAK: 'ccwd-state-peak',
  STABILIZING: 'ccwd-state-stabilizing',
  DECLINING: 'ccwd-state-declining',
  STEADY: 'ccwd-state-steady',
}

function CollectiveCuriosityOverview() {
  const {
    bucketType,
    setBucketType,
    selectedTopic,
    setSelectedTopic,
    overview,
    distribution,
    waves,
    topics,
    transitions,
    loading,
    error,
    refresh,
    loadConceptDetail,
  } = useCollectiveCuriosity('weekly')

  const [stateFilter, setStateFilter] = useState('ALL')
  const [selectedConceptId, setSelectedConceptId] = useState(null)
  const [selectedDetail, setSelectedDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)

  const filteredWaves = useMemo(() => {
    if (stateFilter === 'ALL') return waves
    return waves.filter((w) => w.waveState === stateFilter)
  }, [waves, stateFilter])

  useEffect(() => {
    if (filteredWaves.length > 0 && !filteredWaves.some((w) => w.conceptId === selectedConceptId)) {
      setSelectedConceptId(filteredWaves[0].conceptId)
    } else if (filteredWaves.length === 0) {
      setSelectedConceptId(null)
      setSelectedDetail(null)
    }
  }, [filteredWaves, selectedConceptId])

  useEffect(() => {
    if (!selectedConceptId) return
    let cancelled = false
    setDetailLoading(true)
    loadConceptDetail(selectedConceptId)
      .then((resp) => {
        if (!cancelled) setSelectedDetail(resp)
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedConceptId, loadConceptDetail])

  const suppressedCount = overview?.suppressedConcepts || 0
  const insufficientCount = distribution.INSUFFICIENT_DATA || 0
  const minCohort = overview?.minCohortSize || 5

  return (
    <section
      className="ccwd-overview-section"
      aria-label="Collective Curiosity Wave Detection Overview"
    >
      <div className="insights-card-header ccwd-overview-header">
        <div>
          <p className="insights-eyebrow">Population-Level Analytics</p>
          <h2 className="insights-card-title">Collective Curiosity Waves</h2>
        </div>

        <div className="ccwd-controls">
          <label className="ccwd-picker">
            <span className="ccwd-picker-label">Granularity</span>
            <select
              className="ccwd-select"
              value={bucketType}
              onChange={(e) => setBucketType(e.target.value)}
            >
              <option value="weekly">Weekly</option>
              <option value="daily">Daily</option>
            </select>
          </label>

          {topics.length > 1 && (
            <label className="ccwd-picker">
              <span className="ccwd-picker-label">Topic</span>
              <select
                className="ccwd-select"
                value={selectedTopic}
                onChange={(e) => setSelectedTopic(e.target.value)}
              >
                <option value="">All Topics</option>
                {topics.map((tk) => (
                  <option key={tk} value={tk}>
                    {tk.charAt(0).toUpperCase() + tk.slice(1)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      {loading && (
        <div className="insights-state-card" role="status">
          <h3>Analyzing collective curiosity waves…</h3>
          <p>Aggregating anonymized unique-learner activity across Cognivue.</p>
        </div>
      )}

      {!loading && error && (
        <div className="insights-state-card" role="alert">
          <h3>Unable to load collective waves</h3>
          <p>{error}</p>
          <button type="button" className="button button-small" onClick={refresh}>
            Try Again
          </button>
        </div>
      )}

      {!loading && !error && (
        <>
          {suppressedCount > 0 && (
            <div className="ccwd-privacy-banner" role="note">
              <strong>Privacy Protection Active:</strong>{' '}
              {suppressedCount} concept{suppressedCount === 1 ? '' : 's'} hidden because fewer than{' '}
              {minCohort} unique learners were active in the latest period.
            </div>
          )}

          {/* Wave state summary filter cards */}
          <div className="ccwd-summary-grid" role="group" aria-label="Filter by wave state">
            <button
              type="button"
              className={`ccwd-stat-card${stateFilter === 'ALL' ? ' is-selected' : ''}`}
              onClick={() => setStateFilter('ALL')}
            >
              <span className="ccwd-stat-label">All Visible</span>
              <strong className="ccwd-stat-value">{overview?.visibleConcepts || 0}</strong>
            </button>
            {CORE_STATES.map((st) => (
              <button
                key={st}
                type="button"
                className={`ccwd-stat-card ${STATE_CLASS[st]}${stateFilter === st ? ' is-selected' : ''}`}
                onClick={() => setStateFilter(st)}
              >
                <span className="ccwd-stat-label">{STATE_LABELS[st]}</span>
                <strong className="ccwd-stat-value">{distribution[st] || 0}</strong>
              </button>
            ))}
          </div>

          {waves.length === 0 ? (
            <div className="insights-state-card">
              <h3>No collective wave data available yet</h3>
              <p>
                {suppressedCount > 0
                  ? `Activity exists, but statistics are suppressed until at least ${minCohort} unique learners explore a concept in the same period.`
                  : insufficientCount > 0
                    ? 'Early activity has been recorded, but more historical periods are needed before detecting emerging waves.'
                    : 'Collective trends appear once multiple learners explore roadmaps across multiple periods.'}
              </p>
            </div>
          ) : (
            <div className="ccwd-main-grid">
              <article className="insights-card">
                <div className="insights-card-header">
                  <h3 className="insights-card-title">
                    {STATE_LABELS[stateFilter] || stateFilter} Concepts
                  </h3>
                  <span className="insights-card-meta">
                    {filteredWaves.length} shown · min cohort {minCohort}
                  </span>
                </div>
                <EmergingTopics
                  waves={filteredWaves}
                  selectedConceptId={selectedConceptId}
                  onSelectConcept={setSelectedConceptId}
                />
              </article>

              <div className="ccwd-detail-column">
                <article className="insights-card">
                  <div className="insights-card-header">
                    <h3 className="insights-card-title">Temporal Trend &amp; Baseline</h3>
                    <span className="insights-card-meta">
                      {detailLoading ? 'Loading…' : bucketType}
                    </span>
                  </div>
                  {selectedDetail?.wave ? (
                    <CuriosityWaveChart
                      series={selectedDetail.series}
                      baseline={selectedDetail.wave.baseline}
                      nodeTitle={selectedDetail.wave.nodeTitle || selectedDetail.wave.nodeId}
                    />
                  ) : (
                    <p className="ccwd-empty-note">Select a concept to inspect its population wave chart.</p>
                  )}
                </article>

                <article className="insights-card">
                  <div className="insights-card-header">
                    <h3 className="insights-card-title">Related Concept Waves</h3>
                    <span className="insights-card-meta">Graph co-growth</span>
                  </div>
                  <RelatedTopicWaves
                    relatedConcepts={selectedDetail?.wave?.relatedConcepts || []}
                    onSelectConcept={setSelectedConceptId}
                  />
                </article>
              </div>
            </div>
          )}

          <article className="insights-card">
            <div className="insights-card-header">
              <h3 className="insights-card-title">Wave State Transition History</h3>
              <span className="insights-card-meta">Anonymized population transitions</span>
            </div>
            <CollectiveWaveHistory transitions={transitions} />
          </article>
        </>
      )}
    </section>
  )
}

export default CollectiveCuriosityOverview
