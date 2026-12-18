import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import behaviorTracker from '../service/behaviorTracker'
import { loadYouTubeIframeAPI } from '../utils/youtubePlayerApi'
import useMouseAttention from '../hooks/useMouseAttention'

const ENGAGEMENT_WINDOW_MS = 45 * 1000
const TICK_INTERVAL_MS = 1000
const SEEK_THRESHOLD_SEC = 2.5
const ACTIVITY_EVENTS = ['mousemove', 'scroll', 'keydown', 'click']

function buildEmbedUrl(videoId, fallbackUrl) {
  try {
    const base = videoId
      ? `https://www.youtube.com/embed/${videoId}`
      : fallbackUrl
    if (!base) return ''
    const url = new URL(base)
    url.searchParams.set('enablejsapi', '1')
    if (typeof window !== 'undefined' && window.location?.origin) {
      url.searchParams.set('origin', window.location.origin)
    }
    return url.toString()
  } catch {
    return videoId ? `https://www.youtube.com/embed/${videoId}` : fallbackUrl || ''
  }
}

function extractVideoId(videoId, fallbackUrl) {
  if (videoId) return videoId
  try {
    const url = new URL(fallbackUrl)
    const parts = url.pathname.split('/').filter(Boolean)
    return parts[parts.length - 1] || fallbackUrl
  } catch {
    return fallbackUrl || 'unknown'
  }
}

function TrackedYouTubePlayer({
  videoId,
  fallbackUrl,
  title,
  topic,
  nodeId,
  nodeTitle,
  onPointerEnter,
  onPointerLeave,
}) {
  const iframeRef = useRef(null)
  const playerRef = useRef(null)
  const [isPlaying, setIsPlaying] = useState(false)

  const resolvedVideoId = extractVideoId(videoId, fallbackUrl)
  const embedUrl = buildEmbedUrl(videoId, fallbackUrl)

  const meta = useMemo(
    () => ({ topic, nodeId, nodeTitle, videoId: resolvedVideoId }),
    [topic, nodeId, nodeTitle, resolvedVideoId]
  )
  const metaRef = useRef(meta)
  const isPlayingRef = useRef(false)
  const pointerInsideRef = useRef(false)
  const lastSignalAtRef = useRef(0)
  const lastTickAtRef = useRef(0)
  const lastTimeSecRef = useRef(0)
  const durationSecRef = useRef(0)
  const playedMsRef = useRef(0)
  const engagedMsRef = useRef(0)
  const pendingEngagedMsRef = useRef(0)
  const idlePlayMsRef = useRef(0)
  const seeksRef = useRef(0)
  const currentRateRef = useRef(1)
  const rateWeightedMsRef = useRef(0)
  const summaryEmittedRef = useRef(false)
  const getCountsRef = useRef(() => ({ shown: 0, passed: 0, failed: 0 }))

  const handlePauseFromAttention = useCallback(() => {
    isPlayingRef.current = false
    setIsPlaying(false)
    try {
      playerRef.current?.pauseVideo?.()
    } catch {
      // Ignore pause error
    }
  }, [])

  const handleResumeFromAttention = useCallback(() => {
    pendingEngagedMsRef.current = 0
    lastSignalAtRef.current = Date.now()
    lastTickAtRef.current = Date.now()
    try {
      playerRef.current?.playVideo?.()
    } catch {
      // Ignore play error
    }
  }, [])

  const handleConfirmedActivity = useCallback(() => {
    pendingEngagedMsRef.current = 0
    lastSignalAtRef.current = Date.now()
  }, [])

  const handleCheckFailed = useCallback(() => {
    // Reclassify all time since last confirmed activity as idlePlayMs, NOT engagedMs
    const toReclassify = Math.min(engagedMsRef.current, pendingEngagedMsRef.current)
    if (toReclassify > 0) {
      engagedMsRef.current -= toReclassify
      idlePlayMsRef.current += toReclassify
    }
    pendingEngagedMsRef.current = 0
  }, [])

  const { status, confirm, remainingSec, getCounts } = useMouseAttention({
    isPlaying,
    onPause: handlePauseFromAttention,
    onResume: handleResumeFromAttention,
    meta,
    onActivity: handleConfirmedActivity,
    onCheckFailed: handleCheckFailed,
  })

  useEffect(() => {
    getCountsRef.current = getCounts
  }, [getCounts])

  useEffect(() => {
    metaRef.current = meta
  }, [meta])

  useEffect(() => {
    if (!embedUrl) return undefined

    let cancelled = false
    let tickTimer = null

    isPlayingRef.current = false
    setIsPlaying(false)
    lastSignalAtRef.current = Date.now()
    lastTickAtRef.current = Date.now()
    lastTimeSecRef.current = 0
    durationSecRef.current = 0
    playedMsRef.current = 0
    engagedMsRef.current = 0
    pendingEngagedMsRef.current = 0
    idlePlayMsRef.current = 0
    seeksRef.current = 0
    currentRateRef.current = 1
    rateWeightedMsRef.current = 0
    summaryEmittedRef.current = false

    const recordSignal = () => {
      pendingEngagedMsRef.current = 0
      lastSignalAtRef.current = Date.now()
    }

    const commitElapsed = (now) => {
      const dt = Math.max(0, now - lastTickAtRef.current)
      lastTickAtRef.current = now
      if (!isPlayingRef.current) return
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      if (dt <= 0 || dt > 5000) return

      playedMsRef.current += dt
      rateWeightedMsRef.current += dt * (currentRateRef.current || 1)

      const isEngaged = pointerInsideRef.current || now - lastSignalAtRef.current <= ENGAGEMENT_WINDOW_MS
      if (isEngaged) {
        engagedMsRef.current += dt
        pendingEngagedMsRef.current += dt
      } else {
        idlePlayMsRef.current += dt
      }
    }

    const safeGetCurrentTime = () => {
      try {
        const t = playerRef.current?.getCurrentTime?.()
        return Number.isFinite(t) ? t : lastTimeSecRef.current
      } catch {
        return lastTimeSecRef.current
      }
    }

    const safeGetDuration = () => {
      try {
        const d = playerRef.current?.getDuration?.()
        if (Number.isFinite(d) && d > 0) {
          durationSecRef.current = d
        }
      } catch {
        // Ignore player read error
      }
      return durationSecRef.current
    }

    const emitSummary = () => {
      if (summaryEmittedRef.current) return
      const playedMs = Math.round(playedMsRef.current)
      const engagedMs = Math.round(engagedMsRef.current)
      const idlePlayMs = Math.round(idlePlayMsRef.current)
      const counts = getCountsRef.current()
      if (playedMs <= 0 && seeksRef.current === 0 && counts.shown === 0) return

      summaryEmittedRef.current = true
      const durationSec = Math.round(safeGetDuration() * 10) / 10
      const percentWatched =
        durationSec > 0
          ? Math.max(0, Math.min(100, Math.round((playedMs / 1000 / durationSec) * 100)))
          : 0
      const avgRate =
        playedMs > 0
          ? Math.round((rateWeightedMsRef.current / playedMs) * 100) / 100
          : currentRateRef.current || 1

      const m = metaRef.current
      behaviorTracker.track('video_watch_summary', {
        topic: m.topic,
        nodeId: m.nodeId,
        nodeTitle: m.nodeTitle,
        moduleType: 'video',
        durationMs: 0,
        value: {
          videoId: m.videoId,
          durationSec,
          playedMs,
          engagedMs,
          idlePlayMs,
          percentWatched,
          seeks: seeksRef.current,
          avgRate,
          mouseChecksShown: counts.shown,
          mouseChecksPassed: counts.passed,
          mouseChecksFailed: counts.failed,
        },
      })
    }

    const handleActivity = () => {
      recordSignal()
    }

    const handleWindowFocus = () => {
      recordSignal()
    }

    const handleWindowBlur = () => {
      // User likely clicked inside the cross-origin YouTube iframe
      if (isPlayingRef.current) {
        recordSignal()
      }
    }

    const handleVisibilityChange = () => {
      lastTickAtRef.current = Date.now()
      if (document.visibilityState === 'visible') {
        recordSignal()
      }
    }

    for (const evt of ACTIVITY_EVENTS) {
      window.addEventListener(evt, handleActivity, { passive: true })
    }
    window.addEventListener('focus', handleWindowFocus)
    window.addEventListener('blur', handleWindowBlur)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    tickTimer = window.setInterval(() => {
      try {
        const now = Date.now()
        commitElapsed(now)

        if (!isPlayingRef.current) return
        if (document.visibilityState !== 'visible') return

        const currentTime = safeGetCurrentTime()
        const rate = currentRateRef.current || 1
        const expectedSec = lastTimeSecRef.current + (TICK_INTERVAL_MS / 1000) * rate
        if (Math.abs(currentTime - expectedSec) > SEEK_THRESHOLD_SEC && currentTime >= 0) {
          seeksRef.current += 1
          const m = metaRef.current
          behaviorTracker.track('video_seek', {
            topic: m.topic,
            nodeId: m.nodeId,
            nodeTitle: m.nodeTitle,
            moduleType: 'video',
            value: {
              videoId: m.videoId,
              from: Math.round(lastTimeSecRef.current * 10) / 10,
              to: Math.round(currentTime * 10) / 10,
            },
          })
        }
        lastTimeSecRef.current = currentTime
        safeGetDuration()
      } catch {
        // Never throw from polling tick
      }
    }, TICK_INTERVAL_MS)

    loadYouTubeIframeAPI().then((YT) => {
      if (cancelled || !YT?.Player || !iframeRef.current) return

      try {
        playerRef.current = new YT.Player(iframeRef.current, {
          events: {
            onReady: () => {
              try {
                safeGetDuration()
                const rate = playerRef.current?.getPlaybackRate?.()
                if (Number.isFinite(rate) && rate > 0) {
                  currentRateRef.current = rate
                }
              } catch {
                // Ignore read error
              }
            },
            onStateChange: (event) => {
              try {
                const now = Date.now()
                commitElapsed(now)
                const state = event?.data
                const currentTime = safeGetCurrentTime()
                const m = metaRef.current
                const PlayerState = YT.PlayerState || { PLAYING: 1, PAUSED: 2, ENDED: 0 }

                if (state === PlayerState.PLAYING) {
                  isPlayingRef.current = true
                  setIsPlaying(true)
                  lastTickAtRef.current = now
                  lastSignalAtRef.current = now
                  pendingEngagedMsRef.current = 0
                  safeGetDuration()
                  if (Math.abs(currentTime - lastTimeSecRef.current) > SEEK_THRESHOLD_SEC && lastTimeSecRef.current > 0) {
                    seeksRef.current += 1
                    behaviorTracker.track('video_seek', {
                      topic: m.topic,
                      nodeId: m.nodeId,
                      nodeTitle: m.nodeTitle,
                      moduleType: 'video',
                      value: {
                        videoId: m.videoId,
                        from: Math.round(lastTimeSecRef.current * 10) / 10,
                        to: Math.round(currentTime * 10) / 10,
                      },
                    })
                  }
                  lastTimeSecRef.current = currentTime
                  behaviorTracker.track('video_play', {
                    topic: m.topic,
                    nodeId: m.nodeId,
                    nodeTitle: m.nodeTitle,
                    moduleType: 'video',
                    value: { videoId: m.videoId, currentTimeSec: Math.round(currentTime * 10) / 10 },
                  })
                } else if (state === PlayerState.PAUSED) {
                  isPlayingRef.current = false
                  setIsPlaying(false)
                  lastTimeSecRef.current = currentTime
                  behaviorTracker.track('video_pause', {
                    topic: m.topic,
                    nodeId: m.nodeId,
                    nodeTitle: m.nodeTitle,
                    moduleType: 'video',
                    value: { videoId: m.videoId, currentTimeSec: Math.round(currentTime * 10) / 10 },
                  })
                } else if (state === PlayerState.ENDED) {
                  isPlayingRef.current = false
                  setIsPlaying(false)
                  const durationSec = Math.round(safeGetDuration() * 10) / 10
                  behaviorTracker.track('video_end', {
                    topic: m.topic,
                    nodeId: m.nodeId,
                    nodeTitle: m.nodeTitle,
                    moduleType: 'video',
                    value: { videoId: m.videoId, durationSec },
                  })
                  emitSummary()
                }
              } catch {
                // Never throw
              }
            },
            onPlaybackRateChange: (event) => {
              try {
                const now = Date.now()
                commitElapsed(now)
                const rate = Number(event?.data)
                if (!Number.isFinite(rate) || rate <= 0) return
                currentRateRef.current = rate
                const m = metaRef.current
                behaviorTracker.track('video_rate_change', {
                  topic: m.topic,
                  nodeId: m.nodeId,
                  nodeTitle: m.nodeTitle,
                  moduleType: 'video',
                  value: { videoId: m.videoId, rate },
                })
              } catch {
                // Never throw
              }
            },
          },
        })
      } catch {
        // Fail-safe: leave plain iframe working
      }
    })

    return () => {
      cancelled = true
      if (tickTimer !== null) {
        window.clearInterval(tickTimer)
      }
      for (const evt of ACTIVITY_EVENTS) {
        window.removeEventListener(evt, handleActivity)
      }
      window.removeEventListener('focus', handleWindowFocus)
      window.removeEventListener('blur', handleWindowBlur)
      document.removeEventListener('visibilitychange', handleVisibilityChange)

      commitElapsed(Date.now())
      isPlayingRef.current = false
      setIsPlaying(false)
      emitSummary()

      try {
        playerRef.current?.destroy?.()
      } catch {
        // Ignore teardown error
      }
      playerRef.current = null
    }
  }, [embedUrl])

  const handleWrapperMouseEnter = (e) => {
    pointerInsideRef.current = true
    lastSignalAtRef.current = Date.now()
    pendingEngagedMsRef.current = 0
    onPointerEnter?.(e)
  }

  const handleWrapperMouseLeave = (e) => {
    pointerInsideRef.current = false
    onPointerLeave?.(e)
  }

  const handleAlertOverlayActivity = () => {
    if (status === 'alert') {
      confirm()
    }
  }

  if (!embedUrl) return null

  return (
    <div
      className="video-player-frame-wrapper tracked-video-wrapper"
      onMouseEnter={handleWrapperMouseEnter}
      onMouseLeave={handleWrapperMouseLeave}
    >
      <iframe
        key={embedUrl}
        ref={iframeRef}
        src={embedUrl}
        title={title || 'Video Masterclass'}
        frameBorder="0"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
        className="embedded-video-iframe"
      />
      {status === 'alert' && (
        <div
          className="video-attention-overlay is-alert"
          role="dialog"
          aria-modal="false"
          aria-label="Activity check"
          onMouseMove={handleAlertOverlayActivity}
          onClick={handleAlertOverlayActivity}
        >
          <div className="video-attention-overlay-card">
            <p className="video-attention-overlay-text" aria-live="polite">
              Still watching? Move your mouse to confirm.
            </p>
            <span className="video-attention-countdown">
              Pausing in {remainingSec}s
            </span>
          </div>
        </div>
      )}
      {status === 'paused' && (
        <div
          className="video-attention-overlay is-paused"
          role="alertdialog"
          aria-modal="false"
          aria-label="Video paused due to inactivity"
        >
          <div className="video-attention-overlay-card">
            <p className="video-attention-overlay-text">
              Video paused due to inactivity.
            </p>
            <button
              type="button"
              className="button button-small video-attention-resume-btn"
              onClick={confirm}
            >
              Resume
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default TrackedYouTubePlayer
