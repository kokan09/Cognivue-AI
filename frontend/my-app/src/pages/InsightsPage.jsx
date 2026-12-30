import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import DashboardHeader from '../components/DashboardHeader'
import Footer from '../components/Footer'
import MasteryOverview from '../components/MasteryOverview'
import CuriosityOverview from '../components/CuriosityOverview'
import CollectiveCuriosityOverview from '../components/CollectiveCuriosityOverview'
import CrossDomainDiscovery from '../components/CrossDomainDiscovery'
import { getSaved, getSummary } from '../service/behaviorService'
import '../styles/main.css'
import '../styles/components.css'
import '../styles/behavior.css'
import '../styles/frontier.css'

const MODULE_LABELS = {
  concepts: 'Theory',
  video: 'Video',
  mcq: 'MCQs',
  test: 'Syntax Test',
  project: 'Project',
}

const MODULE_ORDER = ['concepts', 'video', 'mcq', 'test', 'project']

function formatDuration(ms) {
  const safeMs = Number(ms) || 0
  if (safeMs < 1000) return '0s'
  const totalSeconds = Math.round(safeMs / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${seconds}s`
  return `${seconds}s`
}

function formatShortDate(dateStr) {
  if (!dateStr) return ''
  const parts = dateStr.split('-')
  if (parts.length !== 3) return dateStr
  return `${parts[1]}/${parts[2]}`
}

function formatTimestamp(isoStr) {
  if (!isoStr) return ''
  const d = new Date(isoStr)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function toPctBucket(value, max) {
  if (!max || !value || value <= 0) return 0
  const raw = Math.min(100, Math.max(0, (value / max) * 100))
  return Math.round(raw / 5) * 5
}

function InsightsPage({ theme, setTheme }) {
  const [summary, setSummary] = useState(null)
  const [savedItems, setSavedItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [isUnauthorized, setIsUnauthorized] = useState(false)
  const [searchesExpanded, setSearchesExpanded] = useState(false)
  const [transitionsExpanded, setTransitionsExpanded] = useState(false)

  const loadInsights = useCallback(async () => {
    setLoading(true)
    setError('')
    setIsUnauthorized(false)

    try {
      const [summaryResp, savedResp] = await Promise.all([getSummary(), getSaved()])
      setSummary(summaryResp?.summary || null)
      setSavedItems(Array.isArray(savedResp?.items) ? savedResp.items : [])
    } catch (err) {
      const status = err?.response?.status
      if (status === 401) {
        setIsUnauthorized(true)
        setError('Sign in to view your personal learning activity and insights.')
      } else {
        setError(err?.response?.data?.message || 'Unable to load your activity right now.')
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadInsights()
  }, [loadInsights])

  const totals = summary?.totals || {
    readingTimeMs: 0,
    topicsExplored: 0,
    nodesVisited: 0,
    avgCompletionPct: 0,
    skips: 0,
    revisits: 0,
    searches: 0,
  }
  const topTopics = summary?.topTopics || []
  const lastSearches = summary?.lastSearches || []
  const topicTransitions = summary?.topicTransitions || []
  const moduleEngagement = summary?.moduleEngagement || {}
  const videoEngagement = summary?.videoEngagement || {
    playedMs: 0,
    engagedMs: 0,
    idlePlayMs: 0,
    sessions: 0,
    mouseChecksShown: 0,
    mouseChecksPassed: 0,
    mouseChecksFailed: 0,
  }
  const dailyReadingTime = summary?.dailyReadingTime || []

  const hasAnyActivity =
    totals.readingTimeMs > 0 ||
    totals.topicsExplored > 0 ||
    totals.nodesVisited > 0 ||
    totals.searches > 0 ||
    totals.revisits > 0 ||
    totals.skips > 0 ||
    videoEngagement.playedMs > 0 ||
    videoEngagement.sessions > 0 ||
    savedItems.length > 0

  const maxDailyMs = Math.max(0, ...dailyReadingTime.map((d) => d.readingTimeMs || 0))
  const maxTopicMs = Math.max(0, ...topTopics.map((t) => t.totalTimeMs || 0))
  const maxModuleMs = Math.max(0, ...MODULE_ORDER.map((k) => moduleEngagement[k]?.timeMs || 0))
  const videoEngagedPct = toPctBucket(videoEngagement.engagedMs, videoEngagement.playedMs)
  const videoIdlePct = toPctBucket(videoEngagement.idlePlayMs, videoEngagement.playedMs)

  return (
    <main className="insights-page">
      <div className="page-shell">
        <DashboardHeader theme={theme} setTheme={setTheme} />

        <div className="insights-container">
          <header className="insights-hero">
            <div>
              <p className="insights-eyebrow">Behavioral Learning Analytics</p>
              <h1 className="insights-title">My Activity</h1>
              <p className="insights-subtitle">
                Track your study time, exploration patterns, module engagement, and saved items.
              </p>
            </div>
            <Link className="button button-small button-secondary insights-nav-link" to="/home-page">
              ← Back to Roadmaps
            </Link>
          </header>

          {loading && (
            <section className="insights-state-card" role="status">
              <h2>Loading your activity…</h2>
              <p>Gathering your reading time, progress, and recent learning events.</p>
            </section>
          )}

          {!loading && error && (
            <section className="insights-state-card" role="alert">
              <h2>{isUnauthorized ? 'Sign in required' : 'Something went wrong'}</h2>
              <p>{error}</p>
              {isUnauthorized ? (
                <Link className="button button-small insights-nav-link" to="/sign-in">
                  Go to Sign In
                </Link>
              ) : (
                <button type="button" className="button button-small" onClick={loadInsights}>
                  Try Again
                </button>
              )}
            </section>
          )}

          {!loading && !error && !hasAnyActivity && (
            <section className="insights-state-card">
              <h2>No activity recorded yet</h2>
              <p>
                Open a roadmap, explore concept modules, answer quizzes, or save topics to see your personal learning insights here.
              </p>
              <Link className="button button-small insights-nav-link" to="/home-page">
                Explore Roadmaps
              </Link>
            </section>
          )}

          {!loading && !error && hasAnyActivity && (
            <>
              <section className="insights-stats-grid" aria-label="Learning totals">
                <article className="insights-stat-card">
                  <span className="insights-stat-label">Reading Time</span>
                  <strong className="insights-stat-value">{formatDuration(totals.readingTimeMs)}</strong>
                </article>
                <article className="insights-stat-card">
                  <span className="insights-stat-label">Topics Explored</span>
                  <strong className="insights-stat-value">{totals.topicsExplored}</strong>
                </article>
                <article className="insights-stat-card">
                  <span className="insights-stat-label">Nodes Visited</span>
                  <strong className="insights-stat-value">{totals.nodesVisited}</strong>
                </article>
                <article className="insights-stat-card">
                  <span className="insights-stat-label">Avg Completion</span>
                  <strong className="insights-stat-value">{totals.avgCompletionPct}%</strong>
                </article>
                <article className="insights-stat-card">
                  <span className="insights-stat-label">Skips</span>
                  <strong className="insights-stat-value">{totals.skips}</strong>
                </article>
                <article className="insights-stat-card">
                  <span className="insights-stat-label">Revisits</span>
                  <strong className="insights-stat-value">{totals.revisits}</strong>
                </article>
                <article className="insights-stat-card">
                  <span className="insights-stat-label">Searches</span>
                  <strong className="insights-stat-value">{totals.searches}</strong>
                </article>
              </section>

              <section className="insights-card">
                <div className="insights-card-header">
                  <h2 className="insights-card-title">14-Day Reading Time</h2>
                  <span className="insights-card-meta">Peak: {formatDuration(maxDailyMs)}</span>
                </div>
                {dailyReadingTime.length > 0 ? (
                  <div className="insights-daily-chart" role="img" aria-label="14-day daily reading time bar chart">
                    {dailyReadingTime.map((day) => {
                      const pct = toPctBucket(day.readingTimeMs, maxDailyMs)
                      const nonZeroClass = day.readingTimeMs > 0 ? ' insights-bar-nonzero' : ''
                      return (
                        <div
                          key={day.date}
                          className="insights-daily-col"
                          title={`${day.date}: ${formatDuration(day.readingTimeMs)}`}
                        >
                          <div className="insights-daily-track">
                            <div className={`insights-daily-bar insights-col-pct-${pct}${nonZeroClass}`} />
                          </div>
                          <span className="insights-daily-label">{formatShortDate(day.date)}</span>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <p className="insights-muted-empty">No daily reading activity yet.</p>
                )}
              </section>

              <section className="insights-card">
                <div className="insights-card-header">
                  <h2 className="insights-card-title">Video Engagement</h2>
                  <span className="insights-card-meta">
                    {videoEngagement.sessions} {videoEngagement.sessions === 1 ? 'session' : 'sessions'}
                  </span>
                </div>
                <div className="insights-video-stats">
                  <div className="insights-video-stat">
                    <span className="insights-stat-label">Played</span>
                    <strong className="insights-video-stat-value">{formatDuration(videoEngagement.playedMs)}</strong>
                  </div>
                  <div className="insights-video-stat">
                    <span className="insights-stat-label">Engaged</span>
                    <strong className="insights-video-stat-value">{formatDuration(videoEngagement.engagedMs)}</strong>
                  </div>
                  <div className="insights-video-stat">
                    <span className="insights-stat-label">Idle Play</span>
                    <strong className="insights-video-stat-value">{formatDuration(videoEngagement.idlePlayMs)}</strong>
                  </div>
                  <div className="insights-video-stat">
                    <span className="insights-stat-label">Attention checks passed / failed</span>
                    <strong className="insights-video-stat-value">
                      {videoEngagement.mouseChecksPassed || 0} / {videoEngagement.mouseChecksFailed || 0}
                    </strong>
                  </div>
                </div>
                <div className="insights-bars-list">
                  <div className="insights-bar-row">
                    <div className="insights-bar-row-top">
                      <span className="insights-bar-row-name">Engaged Share</span>
                      <span className="insights-bar-row-meta">{videoEngagedPct}% of played</span>
                    </div>
                    <div className="insights-bar-track">
                      <div className={`insights-bar-fill insights-bar-pct-${videoEngagedPct}${videoEngagement.engagedMs > 0 ? ' insights-bar-nonzero' : ''}`} />
                    </div>
                  </div>
                  <div className="insights-bar-row">
                    <div className="insights-bar-row-top">
                      <span className="insights-bar-row-name">Idle Play Share</span>
                      <span className="insights-bar-row-meta">{videoIdlePct}% of played</span>
                    </div>
                    <div className="insights-bar-track">
                      <div className={`insights-bar-fill insights-bar-fill-idle insights-bar-pct-${videoIdlePct}${videoEngagement.idlePlayMs > 0 ? ' insights-bar-nonzero' : ''}`} />
                    </div>
                  </div>
                </div>
              </section>

              <div className="insights-grid-two">
                <section className="insights-card">
                  <div className="insights-card-header">
                    <h2 className="insights-card-title">Module Engagement</h2>
                    <span className="insights-card-meta">By active time</span>
                  </div>
                  <div className="insights-bars-list">
                    {MODULE_ORDER.map((key) => {
                      const stat = moduleEngagement[key] || { timeMs: 0, visits: 0, completedCount: 0 }
                      const pct = toPctBucket(stat.timeMs, maxModuleMs)
                      const nonZeroClass = stat.timeMs > 0 ? ' insights-bar-nonzero' : ''
                      return (
                        <div key={key} className="insights-bar-row">
                          <div className="insights-bar-row-top">
                            <span className="insights-bar-row-name">{MODULE_LABELS[key]}</span>
                            <span className="insights-bar-row-meta">
                              {formatDuration(stat.timeMs)} · {stat.visits} visits · {stat.completedCount} done
                            </span>
                          </div>
                          <div className="insights-bar-track">
                            <div className={`insights-bar-fill insights-bar-pct-${pct}${nonZeroClass}`} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>

                <section className="insights-card">
                  <div className="insights-card-header">
                    <h2 className="insights-card-title">Top Topics</h2>
                    <span className="insights-card-meta">Top 5 by time</span>
                  </div>
                  {topTopics.length > 0 ? (
                    <div className="insights-bars-list">
                      {topTopics.map((item) => {
                        const pct = toPctBucket(item.totalTimeMs, maxTopicMs)
                        const nonZeroClass = item.totalTimeMs > 0 ? ' insights-bar-nonzero' : ''
                        return (
                          <div key={item.topic} className="insights-bar-row">
                            <div className="insights-bar-row-top">
                              <span className="insights-bar-row-name">{item.topic}</span>
                              <span className="insights-bar-row-meta">
                                {formatDuration(item.totalTimeMs)} · {item.avgCompletionPct}% avg
                              </span>
                            </div>
                            <div className="insights-bar-track">
                              <div className={`insights-bar-fill insights-bar-pct-${pct}${nonZeroClass}`} />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <p className="insights-muted-empty">Explore topics to see your top subjects here.</p>
                  )}
                </section>
              </div>

              <div className="insights-grid-two">
                <section className="insights-card">
                  <div className="insights-card-header curiosity-collapsible-header">
                    <h2 className="insights-card-title">Recent Searches</h2>
                    <div className="curiosity-collapsible-actions">
                      <span className="insights-card-meta">
                        {lastSearches.length > 0 ? `${lastSearches.length} recent` : 'Last 10'}
                      </span>
                      {lastSearches.length > 0 && (
                        <button
                          type="button"
                          className="curiosity-expand-btn"
                          onClick={() => setSearchesExpanded((prev) => !prev)}
                          aria-expanded={searchesExpanded}
                        >
                          {searchesExpanded ? 'Collapse' : `Expand (${lastSearches.length})`}
                        </button>
                      )}
                    </div>
                  </div>
                  {lastSearches.length === 0 ? (
                    <p className="insights-muted-empty">No recent searches yet.</p>
                  ) : !searchesExpanded ? (
                    <p className="insights-muted-empty">
                      List collapsed. Click <strong>Expand</strong> to view your recent searches.
                    </p>
                  ) : (
                    <ul className="insights-simple-list">
                      {lastSearches.map((item, idx) => (
                        <li key={`${item.query}-${item.createdAt}-${idx}`} className="insights-list-item">
                          <div className="insights-list-main">
                            <span className="insights-list-primary">{item.query || item.topic || 'Search'}</span>
                            <span className="insights-list-secondary">{formatTimestamp(item.createdAt)}</span>
                          </div>
                          {item.topic && <span className="insights-pill">{item.topic}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="insights-card">
                  <div className="insights-card-header curiosity-collapsible-header">
                    <h2 className="insights-card-title">Topic Transitions</h2>
                    <div className="curiosity-collapsible-actions">
                      <span className="insights-card-meta">
                        {topicTransitions.length > 0 ? `${topicTransitions.length} paths` : 'Switch paths'}
                      </span>
                      {topicTransitions.length > 0 && (
                        <button
                          type="button"
                          className="curiosity-expand-btn"
                          onClick={() => setTransitionsExpanded((prev) => !prev)}
                          aria-expanded={transitionsExpanded}
                        >
                          {transitionsExpanded ? 'Collapse' : `Expand (${topicTransitions.length})`}
                        </button>
                      )}
                    </div>
                  </div>
                  {topicTransitions.length === 0 ? (
                    <p className="insights-muted-empty">Switch between topics to track learning transitions.</p>
                  ) : !transitionsExpanded ? (
                    <p className="insights-muted-empty">
                      List collapsed. Click <strong>Expand</strong> to view your topic transition paths.
                    </p>
                  ) : (
                    <ul className="insights-simple-list">
                      {topicTransitions.map((tr) => (
                        <li key={`${tr.from}-${tr.to}`} className="insights-list-item">
                          <span className="insights-list-primary">
                            {tr.from}
                            <span className="insights-transition-arrow" aria-hidden="true">→</span>
                            {tr.to}
                          </span>
                          <span className="insights-pill">{tr.count}×</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              <section className="insights-card">
                <div className="insights-card-header">
                  <h2 className="insights-card-title">Saved Items</h2>
                  <span className="insights-card-meta">{savedItems.length} saved</span>
                </div>
                {savedItems.length > 0 ? (
                  <ul className="insights-simple-list">
                    {savedItems.map((item) => (
                      <li key={item._id || `${item.topic}-${item.nodeId || 'topic'}`} className="insights-list-item">
                        <div className="insights-list-main">
                          <span className="insights-list-primary">{item.nodeTitle || item.topic}</span>
                          <span className="insights-list-secondary">
                            {item.nodeId ? `${item.topic} · Concept` : 'Full Topic'} · {formatTimestamp(item.createdAt)}
                          </span>
                        </div>
                        <span className="insights-pill">{item.nodeId ? 'Node' : 'Topic'}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="insights-muted-empty">No saved topics or concepts yet.</p>
                )}
              </section>
            </>
          )}

          {!isUnauthorized && <MasteryOverview />}
          {!isUnauthorized && <CuriosityOverview />}
          {!isUnauthorized && <CollectiveCuriosityOverview />}
          {!isUnauthorized && <CrossDomainDiscovery />}
        </div>

        <Footer />
      </div>
    </main>
  )
}

export default InsightsPage
