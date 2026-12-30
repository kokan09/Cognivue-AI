import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import ModuleOrbitRing, { MODULE_TYPE_META } from './ModuleOrbitRing'
import ModuleMcqQuiz from './ModuleMcqQuiz'
import ModuleSyntaxTest from './ModuleSyntaxTest'
import { useYoutubeVideos } from '../Features/youtube/hook/youtube.hook.js';
import useDwellTimer from '../hooks/useDwellTimer';
import useScrollDepth from '../hooks/useScrollDepth';
import behaviorTracker from '../service/behaviorTracker';
import SaveButton from './SaveButton';
import TrackedYouTubePlayer from './TrackedYouTubePlayer';
import MasteryChip from './MasteryChip';
import useAuthContext from '../Features/auth/hook/auth.hook';
import useMastery from '../hooks/useMastery';
import { createAttemptId, getNodeAttempts, submitAssessment } from '../service/masteryService';

/**
 * ConceptDetailPanel (Widescreen Optimized)
 * Utilizes the full width and height of the window with a 2-column split layout:
 * - Left Column: Module Orbit Selector + Quick Stats
 * - Right Column: Full-width Interactive Content Card (Theory, Video, Code, MCQs, Syntax, Project)
 */
function ConceptDetailPanel({
  concept,
  subConcept,
  techName = 'Technology',
  activeModuleType = 'concepts',
  onSelectModuleType,
  onClose,
  modulesLoading = false,
  modulesError = '',
  moduleStatus = {},
  onRetryModule,
  masteryRecord,
  onMasteryUpdate,
  frontierStatus = null,
  onJumpToNode,
}) {
  const { user } = useAuthContext()
  const localMastery = useMastery(onMasteryUpdate ? null : techName)
  const updateFromResult = onMasteryUpdate || localMastery.updateFromResult
  const [copiedKey, setCopiedKey] = useState(null)
  const [completedSteps, setCompletedSteps] = useState({})
  const [repoUrl, setRepoUrl] = useState('')
  const [projectError, setProjectError] = useState('')
  const [projectSubmitting, setProjectSubmitting] = useState(false)
  const [savedAttempts, setSavedAttempts] = useState({ mcq: null, test: null, practice: null })
  const [mcqDraft, setMcqDraft] = useState(null)
  const [testDraft, setTestDraft] = useState(null)
  const [selectedVideoId, setSelectedVideoId] = useState(null)
  const panelRef = useRef(null)
  const moduleContentRef = useRef(null)
  const closeBtnRef = useRef(null)
  const targetNode = subConcept || concept
  const targetNodeId = targetNode?.id
  const targetNodeTitle = targetNode?.label || targetNode?.title
  const activeMasteryRecord =
    masteryRecord !== undefined
      ? masteryRecord
      : targetNodeId
        ? localMastery.byNodeId?.[targetNodeId] || null
        : null
  const { start: startModuleTimer, stop: stopModuleTimer } = useDwellTimer()
  const { start: startConceptTimer, stop: stopConceptTimer } = useDwellTimer()
  const prevModuleRef = useRef(null)
  const modulePointerStartRef = useRef(null)
  const modulePointerMsRef = useRef(0)
  const videoPointerStartRef = useRef(null)
  const videoPointerMsRef = useRef(0)
  const completedStepsRef = useRef(completedSteps)
  const projectTotalRef = useRef(0)
  const lastPracticeRatioRef = useRef(null)
  const userRef = useRef(user)
  const updateFromResultRef = useRef(updateFromResult)
  const nodeMetaRef = useRef({ topic: techName, nodeId: targetNodeId, nodeTitle: targetNodeTitle })
  useEffect(() => {
    nodeMetaRef.current = { topic: techName, nodeId: targetNodeId, nodeTitle: targetNodeTitle }
  }, [techName, targetNodeId, targetNodeTitle])
  useEffect(() => {
    completedStepsRef.current = completedSteps
  }, [completedSteps])
  useEffect(() => {
    userRef.current = user
    updateFromResultRef.current = updateFromResult
  }, [user, updateFromResult])
  useEffect(() => {
    lastPracticeRatioRef.current = null
    projectTotalRef.current = 0
    setMcqDraft(null)
    setTestDraft(null)
    setProjectError('')
    setRepoUrl('')
    setCompletedSteps({})
    setSelectedVideoId(null)
    setSavedAttempts({ mcq: null, test: null, practice: null })

    if (!userRef.current || !techName || !targetNodeId) return
    let cancelled = false
    getNodeAttempts(techName, targetNodeId)
      .then((resp) => {
        if (cancelled) return
        const attempts = resp?.attempts || { mcq: null, test: null, practice: null }
        setSavedAttempts(attempts)
        if (attempts.practice?.meta) {
          const pMeta = attempts.practice.meta
          if (typeof pMeta.repoUrl === 'string') setRepoUrl(pMeta.repoUrl)
          if (Array.isArray(pMeta.checkedSteps)) {
            const restored = {}
            for (const idx of pMeta.checkedSteps) restored[idx] = true
            setCompletedSteps(restored)
          }
        }
      })
      .catch(() => {
        // Fail-safe: leave defaults empty
      })

    return () => {
      cancelled = true
    }
  }, [techName, targetNodeId])

  const handleAttemptSaved = (source, attempt) => {
    if (!source || !attempt) return
    setSavedAttempts((prev) => ({ ...prev, [source]: attempt }))
  }

  const handleSubmitProject = async (e) => {
    e?.preventDefault?.()
    if (projectSubmitting || savedAttempts.practice?.meta?.locked) return
    const trimmedUrl = repoUrl.trim()
    const githubRe = /^https:\/\/(www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\.git)?\/?$/i
    const isAcademicActivity = content?.activityType === 'academic'
    if (trimmedUrl && !githubRe.test(trimmedUrl)) {
      setProjectError('Enter a valid GitHub repository URL (https://github.com/owner/repo).')
      return
    }
    if (!isAcademicActivity && !trimmedUrl) {
      setProjectError('Enter a valid GitHub repository URL (https://github.com/owner/repo).')
      return
    }
    const meta = nodeMetaRef.current
    const total = projectTotalRef.current || 0
    const checkedSteps = Object.keys(completedStepsRef.current)
      .filter((key) => completedStepsRef.current[key])
      .map(Number)
      .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < total)
    const done = checkedSteps.length

    if (isAcademicActivity && !trimmedUrl && done === 0) {
      setProjectError('Check at least one completed milestone or provide a GitHub repository URL.')
      return
    }

    setProjectError('')
    if (!userRef.current || !meta.topic || !meta.nodeId || !meta.nodeTitle) {
      setProjectError('Please sign in to save your project submission.')
      return
    }

    setProjectSubmitting(true)
    try {
      const answersPayload = { checkedSteps, done, total }
      const metaPayload = { done, total }
      if (trimmedUrl) {
        answersPayload.repoUrl = trimmedUrl
        metaPayload.repoUrl = trimmedUrl
      }
      const res = await submitAssessment({
        topic: meta.topic,
        nodeId: meta.nodeId,
        nodeTitle: meta.nodeTitle,
        source: 'practice',
        attemptId: createAttemptId(),
        answers: answersPayload,
        meta: metaPayload,
      })
      behaviorTracker.track('project_step', {
        topic: meta.topic,
        nodeId: meta.nodeId,
        nodeTitle: meta.nodeTitle,
        moduleType: 'project',
        value: { submitted: true, repoUrl: trimmedUrl, done, total },
      })
      updateFromResultRef.current?.(res)
      if (res?.attempt) {
        handleAttemptSaved('practice', res.attempt)
      }
    } catch (err) {
      setProjectError(err?.response?.data?.message || 'Could not submit project. Please try again.')
    } finally {
      setProjectSubmitting(false)
    }
  }
  useScrollDepth(moduleContentRef, { topic: techName, nodeId: targetNodeId, moduleType: activeModuleType })
  const targetModulesForVideo = targetNode?.modules || concept?.modules || []
  const videoMod = targetModulesForVideo.find((m) => m.type === 'video')
  const aiVideoQuery = videoMod?.content?.searchQueries?.[0]
  const parentTitle = concept && concept.id !== targetNode?.id ? (concept.label || concept.title || '') : ''
  const deterministicVideoQuery = targetNode
    ? `${techName} ${parentTitle ? `${parentTitle} ` : ''}${targetNode.label || targetNode.title} explained`.replace(/\s+/g, ' ').trim()
    : null
  const videoQuery = activeModuleType === 'video' && targetNode
    ? (aiVideoQuery || deterministicVideoQuery)
    : null
  const { videos, loading: videosLoading, error: videosError, retry: retryVideos } =
    useYoutubeVideos(videoQuery, {
      topic: techName,
      parentConcept: parentTitle,
      concept: targetNodeTitle,
      level: targetNode?.difficulty || '',
    })

  // Dwell timer for total active time on this concept node
  useEffect(() => {
    if (!targetNodeId) return
    const meta = nodeMetaRef.current
    startConceptTimer()
    return () => {
      const durationMs = stopConceptTimer()
      behaviorTracker.track('concept_close', { topic: meta.topic, nodeId: meta.nodeId, nodeTitle: meta.nodeTitle, durationMs })
    }
  }, [targetNodeId, startConceptTimer, stopConceptTimer])

  // Dwell timer per (node, activeModuleType) + module_switch + quick_leave skip
  useEffect(() => {
    if (!targetNodeId || !activeModuleType) return
    const current = { ...nodeMetaRef.current, moduleType: activeModuleType }
    if (prevModuleRef.current && prevModuleRef.current.nodeId === current.nodeId && prevModuleRef.current.moduleType !== current.moduleType) {
      behaviorTracker.track('module_switch', { topic: current.topic, nodeId: current.nodeId, nodeTitle: current.nodeTitle, moduleType: current.moduleType, value: { from: prevModuleRef.current.moduleType, to: current.moduleType } })
    }
    prevModuleRef.current = current
    modulePointerMsRef.current = 0
    modulePointerStartRef.current = null
    videoPointerMsRef.current = 0
    videoPointerStartRef.current = null
    startModuleTimer()
    return () => {
      const durationMs = stopModuleTimer()
      const now = Date.now()
      let pointerInsideMs = modulePointerMsRef.current
      if (modulePointerStartRef.current !== null) {
        pointerInsideMs += Math.max(0, now - modulePointerStartRef.current)
      }
      let videoPointerInsideMs = videoPointerMsRef.current
      if (videoPointerStartRef.current !== null) {
        videoPointerInsideMs += Math.max(0, now - videoPointerStartRef.current)
      }
      modulePointerMsRef.current = 0
      modulePointerStartRef.current = null
      videoPointerMsRef.current = 0
      videoPointerStartRef.current = null
      const viewValue = { pointerInsideMs: Math.round(pointerInsideMs) }
      if (current.moduleType === 'video') {
        viewValue.videoPointerInsideMs = Math.round(videoPointerInsideMs)
      }
      behaviorTracker.track('module_view', { topic: current.topic, nodeId: current.nodeId, nodeTitle: current.nodeTitle, moduleType: current.moduleType, durationMs, value: viewValue })
      if (durationMs < 5000) {
        behaviorTracker.track('skip', { topic: current.topic, nodeId: current.nodeId, nodeTitle: current.nodeTitle, moduleType: current.moduleType, value: { reason: 'quick_leave', moduleType: current.moduleType } })
      }
    }
  }, [targetNodeId, activeModuleType, startModuleTimer, stopModuleTimer])

  // Focus management on open
  useEffect(() => {
    if (closeBtnRef.current) {
      closeBtnRef.current.focus()
    }
  }, [])

  // Keyboard shortcut: Escape to close
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose?.()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  if (!targetNode) return null

  // Find module object from targetNode.modules corresponding to activeModuleType
  // Do NOT fall back to targetModules[0], otherwise Video/Project tabs render Theory instead!
  const targetModules = targetNode.modules || concept?.modules || []
  const activeModule = targetModules.find(m => m.type === activeModuleType) || {
    id: `mod-${activeModuleType}`,
    number: 1,
    type: activeModuleType,
    title:
      activeModuleType === 'video'
        ? `${targetNode.label || targetNode.title} Video Masterclass`
        : `${targetNode.label || targetNode.title} ${MODULE_TYPE_META[activeModuleType]?.label || activeModuleType}`,
    description:
      activeModuleType === 'video'
        ? `Curated educational videos explaining ${targetNode.label || targetNode.title}.`
        : `Core learning materials for ${targetNode.label || targetNode.title}.`,
    content: {}
  }

  const content = activeModule.content || {}
  if (activeModule.type === 'project' && Array.isArray(content.requirements)) {
    projectTotalRef.current = content.requirements.length
  }
  const selectedVideo =
    videos.find((video) => video.videoId === selectedVideoId) ||
    videos.find((video) => video.videoId === content.videoId) ||
    videos[0]
  const typeMeta = MODULE_TYPE_META[activeModule.type] || {
    icon: '📌',
    label: 'Module',
    color: '#F2B880',
    fullTitle: 'Learning Module'
  }

  const handleCopyCode = (code, key = 'default') => {
    if (!code) return
    behaviorTracker.track('code_copy', { topic: techName, nodeId: targetNodeId, nodeTitle: targetNodeTitle, moduleType: activeModule.type })
    navigator.clipboard.writeText(code)
    setCopiedKey(key)
    setTimeout(() => {
      setCopiedKey(null)
    }, 2000)
  }

  const handleToggleStep = (stepIdx) => {
    const nextChecked = !completedSteps[stepIdx]
    const nextSteps = { ...completedSteps, [stepIdx]: nextChecked }
    const total = content.requirements?.length || 0
    const done = content.requirements
      ? content.requirements.reduce((count, _, idx) => count + (nextSteps[idx] ? 1 : 0), 0)
      : Object.values(nextSteps).filter(Boolean).length
    behaviorTracker.track('project_step', { topic: techName, nodeId: targetNodeId, nodeTitle: targetNodeTitle, moduleType: 'project', value: { index: stepIdx, checked: nextChecked, done, total } })
    setCompletedSteps(nextSteps)
  }

  const handleModuleMouseEnter = () => {
    if (modulePointerStartRef.current === null) {
      modulePointerStartRef.current = Date.now()
    }
  }

  const handleModuleMouseLeave = () => {
    if (modulePointerStartRef.current !== null) {
      modulePointerMsRef.current += Math.max(0, Date.now() - modulePointerStartRef.current)
      modulePointerStartRef.current = null
    }
  }

  const handleVideoMouseEnter = () => {
    if (videoPointerStartRef.current === null) {
      videoPointerStartRef.current = Date.now()
    }
  }

  const handleVideoMouseLeave = () => {
    if (videoPointerStartRef.current !== null) {
      videoPointerMsRef.current += Math.max(0, Date.now() - videoPointerStartRef.current)
      videoPointerStartRef.current = null
    }
  }

  const handleOrbitDelegatedClick = (e) => {
    const tracked = e.target?.closest?.('[data-track]')
    if (!tracked) return
    const target = tracked.getAttribute('data-track')
    const clickedModule = tracked.getAttribute('data-track-module') || undefined
    behaviorTracker.track('click', {
      topic: techName,
      nodeId: targetNodeId,
      nodeTitle: targetNodeTitle,
      moduleType: clickedModule,
      value: { target, moduleType: clickedModule },
    })
  }

  return (
    <div
      ref={panelRef}
      className="concept-detail-panel-root widescreen-layout"
      role="dialog"
      aria-modal="true"
      aria-label={`${targetNode.label} Details`}
    >
      {/* 1. TOP HEADER BAR: BREADCRUMBS + TITLE + CLOSE BUTTON */}
      <div className="concept-panel-header">
        <div className="concept-header-left">
          {/* Breadcrumbs */}
          <div className="concept-breadcrumb-lite">
            <span className="crumb-root-tech">{techName}</span>
            <span className="crumb-divider">/</span>
            {concept && concept.id !== targetNode.id && (
              <>
                <span className="crumb-parent-concept">{concept.label}</span>
                <span className="crumb-divider">/</span>
              </>
            )}
            <span className="crumb-concept-tag">
              {targetNode.shortName || targetNode.label}
            </span>
          </div>

          {/* Sub-Concept Name as Heading */}
          <div className="concept-title-icon-row">
            {targetNode.icon && (
              <span className="concept-header-icon">{targetNode.icon}</span>
            )}
            <h2 className="concept-main-heading">{targetNode.label || targetNode.title}</h2>
          </div>

          {(targetNode.summary || targetNode.description) && (
            <p className="concept-summary-subtext">{targetNode.summary || targetNode.description}</p>
          )}
        </div>

        <div className="concept-header-right">
          {user && <MasteryChip record={activeMasteryRecord} />}
          {frontierStatus && (
            <span className="frontier-detail-status">
              {frontierStatus.zone === 'frontier'
                ? 'On your frontier: ready to learn'
                : frontierStatus.zone === 'blocked' || frontierStatus.zone === 'beyond'
                  ? (
                    <>
                      <span>Locked until </span>
                      {frontierStatus.unmetPrereqId && onJumpToNode ? (
                        <button
                          type="button"
                          className="frontier-detail-link"
                          onClick={() => onJumpToNode(frontierStatus.unmetPrereqId)}
                        >
                          {frontierStatus.unmetPrereqTitle || frontierStatus.unmetPrereqId}
                        </button>
                      ) : (
                        <span>prerequisite</span>
                      )}
                    </>
                  )
                  : frontierStatus.zone === 'mastered'
                    ? 'Mastered'
                    : 'Solid'}
            </span>
          )}
          <SaveButton topic={techName} nodeId={targetNodeId} nodeTitle={targetNodeTitle} />
          <button
            ref={closeBtnRef}
            type="button"
            className="concept-panel-close-btn"
            onClick={onClose}
            aria-label="Close details (Esc)"
            title="Close (Esc)"
          >
            ✕
          </button>
        </div>
      </div>

      {/* 2. WIDESCREEN 2-COLUMN DASHBOARD GRID */}
      <div className="concept-detail-widescreen-grid">
        {/* LEFT COLUMN: MODULE ORBIT SELECTOR & META CARD */}
        <aside className="detail-sidebar-column">
          <div className="concept-orbit-selector-section sidebar-orbit-box" onClickCapture={handleOrbitDelegatedClick}>
            <div className="orbit-section-header">
              <span className="orbit-section-tag">MODULE SELECTOR</span>
              <span className="orbit-section-hint">5 Interactive Modules</span>
            </div>

            <ModuleOrbitRing
              modules={targetModules}
              activeModuleType={activeModuleType}
              onSelectModuleType={onSelectModuleType}
              conceptTitle={targetNode.label}
            />
          </div>

          {/* QUICK TOPIC INFO CARD */}
          <div className="topic-meta-sidebar-card">
            <div className="meta-card-header">
              <span className="meta-card-tag">{targetNode.tag || 'SUB-TYPE'}</span>
              <span className="meta-card-level">{concept?.level || 'Core Concept'}</span>
            </div>
            <p className="meta-card-text">
              Select a module above to test your skills with quizzes, coding challenges, or masterclass videos.
            </p>
          </div>
        </aside>

        {/* RIGHT COLUMN: EXPANSIVE MODULE CONTENT CARD */}
        <main className="detail-main-content-column">
          <div
            ref={moduleContentRef}
            className="concept-module-content-card widescreen-content-card"
            onMouseEnter={handleModuleMouseEnter}
            onMouseLeave={handleModuleMouseLeave}
          >
            {/* Module Sub-Header */}
            <div className="module-card-header">
              <div className="module-card-badge" style={{ borderColor: typeMeta.color }}>
                <span className="badge-icon">{typeMeta.icon}</span>
                <span className="badge-label">{typeMeta.fullTitle || typeMeta.label}</span>
              </div>

              <h3 className="module-card-title">{activeModule.title || `${typeMeta.label} Overview`}</h3>

              {activeModule.description && (
                <p className="module-card-description">{activeModule.description}</p>
              )}
            </div>

            {/* Content Body based on Module Type (per-module independent loading/error/retry) */}
            <div className="module-card-body">
              {(() => {
                const currentStatus = moduleStatus?.[activeModuleType] || {}
                const isCurrentLoading = activeModuleType !== 'video' && (Boolean(currentStatus.loading) || modulesLoading)
                const currentError = activeModuleType !== 'video' ? (currentStatus.error || modulesError) : ''

                if (isCurrentLoading) {
                  return (
                    <div className="module-generation-loading" role="status">
                      <span className="module-generation-spinner" aria-hidden="true" />
                      <span>Generating {typeMeta.label || activeModuleType} module...</span>
                    </div>
                  )
                }

                if (currentError) {
                  return (
                    <div className="video-search-error" role="alert">
                      <span>{currentError}</span>
                      {onRetryModule && (
                        <button
                          type="button"
                          className="copy-code-btn"
                          onClick={() => onRetryModule(activeModuleType)}
                        >
                          Retry {typeMeta.label || activeModuleType}
                        </button>
                      )}
                    </div>
                  )
                }

                return (
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeModule.type}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.2 }}
                    className="module-card-inner-view"
                  >
                  {/* TYPE 1: CONCEPTS / THEORY */}
                  {activeModule.type === 'concepts' && (
                    <div className="module-content-block concepts-view">
                      {content.simpleExplanation && (
                        <div className="concept-overview-box" style={{ borderLeft: '3px solid var(--accent)', paddingLeft: '0.9rem' }}>
                          <h4>Intuition &amp; Simple Explanation</h4>
                          <p className="concept-overview-paragraph">{content.simpleExplanation}</p>
                        </div>
                      )}

                      {(content.overview || activeModule.description) && (
                        <div className="concept-overview-box">
                          <h4>Theoretical Breakdown</h4>
                          {String(content.overview || activeModule.description)
                            .split(/\n\s*\n/)
                            .filter((para) => para.trim())
                            .map((para, pIdx) => (
                              <p key={pIdx} className="concept-overview-paragraph">{para.trim()}</p>
                            ))}
                        </div>
                      )}

                      {Array.isArray(content.terminology) && content.terminology.length > 0 && (
                        <div className="concept-keypoints-box">
                          <h4>Key Terminology</h4>
                          <ul className="keypoints-list">
                            {content.terminology.map((item, tIdx) => (
                              <li key={tIdx}>
                                <span className="checkmark-icon">•</span>
                                <span><strong>{item.term}:</strong> {item.definition}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {Array.isArray(content.detailedSections) && content.detailedSections.length > 0 && (
                        <div className="concept-detailed-sections">
                          {content.detailedSections.map((sec, sIdx) => (
                            <div key={sIdx} className="concept-detail-section-card">
                              <h5>{sec.heading}</h5>
                              <p>{sec.body}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      {Array.isArray(content.realWorldExamples) && content.realWorldExamples.length > 0 && (
                        <div className="concept-keypoints-box">
                          <h4>Real-World Examples</h4>
                          <ul className="keypoints-list">
                            {content.realWorldExamples.map((ex, rIdx) => (
                              <li key={rIdx}>
                                <span className="checkmark-icon">🌍</span>
                                <span>{ex}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {Array.isArray(content.technicalExamples) && content.technicalExamples.length > 0 && (
                        <div className="concept-keypoints-box">
                          <h4>Technical Examples</h4>
                          <ul className="keypoints-list">
                            {content.technicalExamples.map((ex, teIdx) => (
                              <li key={teIdx}>
                                <span className="checkmark-icon">⚙️</span>
                                <span>{ex}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {content.diagram && (
                        <div className="concept-code-box">
                          <div className="code-header-bar">
                            <span className="code-lang-tag">CONCEPT DIAGRAM</span>
                          </div>
                          <pre className="code-pre-block">
                            <code>{content.diagram}</code>
                          </pre>
                        </div>
                      )}

                      {content.mathExample && (
                        <div className="concept-code-box">
                          <div className="code-header-bar">
                            <span className="code-lang-tag">WORKED MATHEMATICAL EXAMPLE</span>
                          </div>
                          <pre className="code-pre-block">
                            <code>{content.mathExample}</code>
                          </pre>
                        </div>
                      )}

                      {content.keyPoints && content.keyPoints.length > 0 && (
                        <div className="concept-keypoints-box">
                          <h4>Core Principles &amp; Key Takeaways</h4>
                          <ul className="keypoints-list">
                            {content.keyPoints.map((pt, i) => (
                              <li key={i}>
                                <span className="checkmark-icon">✓</span>
                                <span>{pt}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {Array.isArray(content.commonPitfalls) && content.commonPitfalls.length > 0 && (
                        <div className="concept-pitfalls-box">
                          <h4>Common Pitfalls to Avoid</h4>
                          <ul className="keypoints-list">
                            {content.commonPitfalls.map((pitfall, pIdx) => (
                              <li key={pIdx}>
                                <span className="pitfall-icon">!</span>
                                <span>{pitfall}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {content.codeSnippet && (
                        <div className="concept-code-box">
                          <div className="code-header-bar">
                            <span className="code-lang-tag">CODE REFERENCE</span>
                            <button
                              type="button"
                              className="copy-code-btn"
                              onClick={() => handleCopyCode(content.codeSnippet, 'theory-code')}
                            >
                              {copiedKey === 'theory-code' ? 'Copied ✓' : 'Copy Code'}
                            </button>
                          </div>
                          <pre className="code-pre-block">
                            <code>{content.codeSnippet}</code>
                          </pre>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TYPE 2: VIDEO MASTERCLASS */}
                  {activeModule.type === 'video' && (
                    <div className="module-content-block video-view">
                      {videosLoading && (
                        <div className="video-search-status" role="status">
                          <span className="module-generation-spinner" aria-hidden="true" />
                          <span>Finding videos for {targetNode.label || targetNode.title}...</span>
                        </div>
                      )}

                      {videosError && (
                        <div className="video-search-error" role="alert">
                          <span>{videosError}</span>
                          <button type="button" className="copy-code-btn" onClick={retryVideos}>
                            Try again
                          </button>
                        </div>
                      )}

                      {selectedVideo ? (
                        <>
                          <TrackedYouTubePlayer
                            videoId={selectedVideo.videoId}
                            title={selectedVideo.title}
                            topic={techName}
                            nodeId={targetNodeId}
                            nodeTitle={targetNodeTitle}
                            onPointerEnter={handleVideoMouseEnter}
                            onPointerLeave={handleVideoMouseLeave}
                          />

                          <div className="video-meta-details">
                            <h4 className="selected-video-title">{selectedVideo.title}</h4>
                            <div className="video-meta-row">
                              <span className="video-instructor">
                                Channel: <strong>{selectedVideo.channelTitle}</strong>
                              </span>
                              {selectedVideo.publishedAt && (
                                <span>
                                  Published: <strong>{new Date(selectedVideo.publishedAt).toLocaleDateString()}</strong>
                                </span>
                              )}
                            </div>
                            {selectedVideo.description && (
                              <p className="selected-video-description">{selectedVideo.description}</p>
                            )}
                          </div>
                        </>
                      ) : !videosLoading && !videosError ? (
                        content.videoUrl ? (
                          <TrackedYouTubePlayer
                            fallbackUrl={content.videoUrl}
                            title={content.videoTitle || activeModule.title}
                            topic={techName}
                            nodeId={targetNodeId}
                            nodeTitle={targetNodeTitle}
                            onPointerEnter={handleVideoMouseEnter}
                            onPointerLeave={handleVideoMouseLeave}
                          />
                        ) : (
                          <p className="no-content-msg">No videos were found for this concept.</p>
                        )
                      ) : null}

                      {videos.length > 0 && (
                        <section className="youtube-results" aria-label="Related videos">
                          <h4>Related videos</h4>
                          <div className="youtube-results-list">
                            {videos.map((video) => (
                              <button
                                key={video.videoId}
                                type="button"
                                className={`youtube-result-card ${selectedVideo?.videoId === video.videoId ? 'is-selected' : ''}`}
                                onClick={() => {
                                  behaviorTracker.track('video_select', { topic: techName, nodeId: targetNodeId, nodeTitle: targetNodeTitle, moduleType: 'video', value: { videoId: video.videoId } })
                                  setSelectedVideoId(video.videoId)
                                }}
                              >
                                {video.thumbnail && (
                                  <img src={video.thumbnail} alt="" className="youtube-result-thumbnail" />
                                )}
                                <span className="youtube-result-copy">
                                  <strong>{video.title}</strong>
                                  <span>{video.channelTitle}</span>
                                </span>
                              </button>
                            ))}
                          </div>
                        </section>
                      )}
                    </div>
                  )}

                  {/* TYPE 3: CODE EXAMPLES & PATTERNS */}
                  {activeModule.type === 'code-examples' && (
                    <div className="module-content-block code-examples-view">
                      {content.examples && content.examples.length > 0 ? (
                        content.examples.map((ex, exIdx) => (
                          <div key={exIdx} className="code-example-card">
                            <div className="example-header">
                              <h4>{ex.title}</h4>
                              <button
                                type="button"
                                className="copy-code-btn"
                                onClick={() => handleCopyCode(ex.code, `ex-${exIdx}`)}
                              >
                                {copiedKey === `ex-${exIdx}` ? 'Copied ✓' : 'Copy Snippet'}
                              </button>
                            </div>
                            <pre className="code-pre-block">
                              <code>{ex.code}</code>
                            </pre>
                          </div>
                        ))
                      ) : content.codeSnippet ? (
                        <div className="code-example-card">
                          <div className="example-header">
                            <h4>Practical Implementation</h4>
                            <button
                              type="button"
                              className="copy-code-btn"
                              onClick={() => handleCopyCode(content.codeSnippet, 'ex-single')}
                            >
                              {copiedKey === 'ex-single' ? 'Copied ✓' : 'Copy Snippet'}
                            </button>
                          </div>
                          <pre className="code-pre-block">
                            <code>{content.codeSnippet}</code>
                          </pre>
                        </div>
                      ) : (
                        <p className="no-content-msg">No code examples available for this module.</p>
                      )}
                    </div>
                  )}

                  {/* TYPE 4: MCQs ASSESSMENT */}
                  {activeModule.type === 'mcq' && (
                    <div className="module-content-block mcq-view">
                      <ModuleMcqQuiz
                        questions={content.questions || []}
                        topic={techName}
                        nodeId={targetNodeId}
                        nodeTitle={targetNodeTitle}
                        onMasteryUpdate={updateFromResult}
                        savedAttempt={savedAttempts.mcq}
                        onAttemptSaved={handleAttemptSaved}
                        draftAnswers={mcqDraft}
                        onDraftChange={setMcqDraft}
                      />
                    </div>
                  )}

                  {/* TYPE 5: SYNTAX & DEBUGGING CHALLENGE */}
                  {activeModule.type === 'test' && (
                    <div className="module-content-block test-view">
                      {content.syntaxLanguage && (
                        <div style={{ marginBottom: '0.65rem' }}>
                          <span className="graph-tag-badge" style={{ fontSize: '0.75rem', padding: '0.2rem 0.6rem' }}>
                            Notation / Language: {content.syntaxLanguage}
                          </span>
                        </div>
                      )}
                      <ModuleSyntaxTest
                        testData={content}
                        topic={techName}
                        nodeId={targetNodeId}
                        nodeTitle={targetNodeTitle}
                        onMasteryUpdate={updateFromResult}
                        savedAttempt={savedAttempts.test}
                        onAttemptSaved={handleAttemptSaved}
                        draft={testDraft}
                        onDraftChange={setTestDraft}
                      />
                    </div>
                  )}

                  {/* TYPE 6: PRACTICAL PROJECT */}
                  {activeModule.type === 'project' && (
                    <div className="module-content-block project-view">
                      <div className="project-brief-card">
                        <div className="project-brief-header">
                          <h5>Project Objective</h5>
                          {savedAttempts.practice?.meta?.locked && (
                            <span className="module-submitted-badge">Submitted ✓</span>
                          )}
                        </div>
                        <p className="project-objective">
                          {content.taskGoal || 'Construct an end-to-end practical project applying the core concepts learned.'}
                        </p>

                        {Array.isArray(content.toolsRequired) && content.toolsRequired.length > 0 && (
                          <div className="project-steps-checklist">
                            <h6>Recommended Tools &amp; Concepts:</h6>
                            <div className="frontier-panel-flags">
                              {content.toolsRequired.map((tool, tIdx) => (
                                <span key={tIdx} className="frontier-flag-chip">{tool}</span>
                              ))}
                            </div>
                          </div>
                        )}

                        {content.expectedOutput && (
                          <div className="project-steps-checklist">
                            <h6>Expected Outcome:</h6>
                            <p className="project-objective">{content.expectedOutput}</p>
                          </div>
                        )}

                        {content.requirements && content.requirements.length > 0 && (
                          <div className="project-steps-checklist">
                            <h6>Milestone Requirements Checklist:</h6>
                            <ul className="steps-list">
                              {content.requirements.map((req, rIdx) => {
                                const isChecked = !!completedSteps[rIdx]
                                const isProjectLocked = Boolean(savedAttempts.practice?.meta?.locked)
                                return (
                                  <li
                                    key={rIdx}
                                    className={`checklist-item ${isChecked ? 'completed-item' : ''}`}
                                    onClick={() => {
                                      if (!isProjectLocked) handleToggleStep(rIdx)
                                    }}
                                    role="checkbox"
                                    aria-checked={isChecked}
                                    aria-disabled={isProjectLocked}
                                    tabIndex={isProjectLocked ? -1 : 0}
                                    onKeyDown={(e) => {
                                      if (isProjectLocked) return
                                      if (e.key === ' ' || e.key === 'Enter') {
                                        e.preventDefault()
                                        handleToggleStep(rIdx)
                                      }
                                    }}
                                  >
                                    <span className={`step-check-box ${isChecked ? 'checked' : ''}`}>
                                      {isChecked ? '✓' : ''}
                                    </span>
                                    <span className="step-text">{req}</span>
                                  </li>
                                )
                              })}
                            </ul>
                          </div>
                        )}

                        <form className="project-submit-form" onSubmit={handleSubmitProject}>
                          <label htmlFor={`project-repo-${targetNodeId || 'default'}`} className="syntax-editor-label">
                            {content.activityType === 'academic'
                              ? 'GitHub Repository URL (Optional for academic/design tasks)'
                              : 'GitHub Repository URL'}
                          </label>
                          {savedAttempts.practice?.meta?.locked ? (
                            <div className="project-submitted-card" role="status">
                              <strong>Project Submitted ✓</strong>
                              <a
                                href={savedAttempts.practice.meta.repoUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="project-repo-link"
                              >
                                {savedAttempts.practice.meta.repoUrl}
                              </a>
                              <span className="mcq-summary-sub">
                                Completed {savedAttempts.practice.meta.checked ?? 0} / {savedAttempts.practice.meta.total ?? (content.requirements?.length || 0)} milestones ({Math.round(Number(savedAttempts.practice.score) || 0)}%)
                              </span>
                            </div>
                          ) : (
                            <div className="project-submit-row">
                              <input
                                id={`project-repo-${targetNodeId || 'default'}`}
                                type="url"
                                className="project-repo-input"
                                value={repoUrl}
                                onChange={(e) => {
                                  setRepoUrl(e.target.value)
                                  setProjectError('')
                                }}
                                placeholder="https://github.com/username/repository"
                                disabled={projectSubmitting}
                              />
                              <button
                                type="submit"
                                className="button button-small mcq-check-btn"
                                disabled={projectSubmitting}
                              >
                                {projectSubmitting ? 'Submitting…' : 'Submit Project'}
                              </button>
                            </div>
                          )}
                          {projectError && (
                            <p className="module-inline-error" role="alert">{projectError}</p>
                          )}
                        </form>
                      </div>
                    </div>
                  )}
                  </motion.div>
                </AnimatePresence>
                )
              })()}
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}

export default ConceptDetailPanel
