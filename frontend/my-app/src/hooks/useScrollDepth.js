import { useEffect, useRef } from 'react'
import behaviorTracker from '../service/behaviorTracker'

const MILESTONES = [25, 50, 75, 100]
const THROTTLE_MS = 150

function findScrollContainer(node) {
  let el = node
  while (el && el !== document.body && el !== document.documentElement) {
    try {
      const style = window.getComputedStyle(el)
      const overflowY = style.overflowY
      if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 4) {
        return el
      }
    } catch {
      // Ignore style read failures
    }
    el = el.parentElement
  }
  return node && node.scrollHeight > node.clientHeight + 4 ? node : null
}

export default function useScrollDepth(ref, { topic, nodeId, moduleType } = {}) {
  const maxDepthRef = useRef(0)
  const firedRef = useRef(new Set())
  const throttleTimerRef = useRef(null)
  const metaRef = useRef({ topic, nodeId, moduleType })

  useEffect(() => {
    metaRef.current = { topic, nodeId, moduleType }
    maxDepthRef.current = 0
    firedRef.current = new Set()
  }, [topic, nodeId, moduleType])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const targetNode = ref?.current
    if (!targetNode) return undefined

    const scrollEl = findScrollContainer(targetNode)
    if (!scrollEl) return undefined

    const measure = () => {
      try {
        const scrollable = scrollEl.scrollHeight - scrollEl.clientHeight
        if (scrollable <= 4) return

        const rawPct = ((scrollEl.scrollTop + scrollEl.clientHeight) / scrollEl.scrollHeight) * 100
        const pct = Math.max(0, Math.min(100, Math.round(rawPct)))
        if (pct > maxDepthRef.current) {
          maxDepthRef.current = pct
        }

        const meta = metaRef.current
        for (const milestone of MILESTONES) {
          if (maxDepthRef.current >= milestone && !firedRef.current.has(milestone)) {
            firedRef.current.add(milestone)
            behaviorTracker.track('scroll_depth', {
              topic: meta.topic,
              nodeId: meta.nodeId,
              moduleType: meta.moduleType,
              value: {
                depth: milestone,
                maxDepth: maxDepthRef.current,
              },
            })
          }
        }
      } catch {
        // Fail-safe: never throw from scroll tracking
      }
    }

    const handleScroll = () => {
      if (throttleTimerRef.current !== null) return
      throttleTimerRef.current = window.setTimeout(() => {
        throttleTimerRef.current = null
        measure()
      }, THROTTLE_MS)
    }

    scrollEl.addEventListener('scroll', handleScroll, { passive: true })

    return () => {
      scrollEl.removeEventListener('scroll', handleScroll)
      if (throttleTimerRef.current !== null) {
        window.clearTimeout(throttleTimerRef.current)
        throttleTimerRef.current = null
      }
    }
  }, [ref, topic, nodeId, moduleType])
}
