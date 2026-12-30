import React, { useState, useEffect, useRef } from 'react'
import { Lightbulb } from '@theme-toggles/react'
import '@theme-toggles/react/styles/lightbulb.css'
import DashboardHeader from '../components/DashboardHeader'
import Footer from '../components/Footer'
import TechSearchDropdown from '../components/TechSearchDropdown'
import KnowledgeGraphView from '../components/KnowledgeGraphView'
import ModuleDetailPanel from '../components/ModuleDetailPanel'
import CurriculumLoader from '../components/CurriculumLoader'
import FrontierPanel from '../components/FrontierPanel'
import useFrontier from '../hooks/useFrontier'
import API from '../service/api'
import { getAllTechnologies, getTechnologyById, getTopicById } from '../service/curriculumService'
import { generateKnowledgeGraph } from '../service/knowledgeGraphService'
import behaviorTracker from '../service/behaviorTracker'
import SaveButton from '../components/SaveButton'
import '../styles/main.css'
import '../styles/components.css'
import '../styles/frontier.css'

function HomePage({ theme, setTheme }) {
  const [graphData, setGraphData] = useState(null)
  const [selectedConceptId, setSelectedConceptId] = useState(null)
  const [selectedModule, setSelectedModule] = useState(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [loadingTitle, setLoadingTitle] = useState('')
  const [pendingGraph, setPendingGraph] = useState(null)
  const [isGraphReady, setIsGraphReady] = useState(false)
  const [error, setError] = useState('')
  const [isSidebarOpen, setIsSidebarOpen] = useState(true)
  const [learningMode, setLearningMode] = useState('general')
  const [learningScope, setLearningScope] = useState('subject')
  const [focusNodeId, setFocusNodeId] = useState(undefined)
  const prevTopicRef = useRef(null)
  const graphAbortRef = useRef(null)
  const frontierData = useFrontier(graphData?.tech?.name, {
    mode: graphData?.tech?.mode || learningMode,
    scope: graphData?.tech?.scope || learningScope,
  })

  const availableTechs = getAllTechnologies()
  const coreSubjects = [
    { id: 'Computer Networks', name: 'Computer Networks', icon: '🌐' },
    { id: 'DBMS', name: 'DBMS', icon: '🗄️' },
    { id: 'Operating Systems', name: 'Operating Systems', icon: '⚙️' },
    { id: 'Object-Oriented Programming', name: 'OOP', icon: '🧩' },
    { id: 'Blockchain Technology', name: 'Blockchain', icon: '⛓️' },
    { id: 'Theory of Computation', name: 'TOC', icon: '🔁' },
    { id: 'Compiler Design', name: 'Compiler Design', icon: '🛠️' },
    { id: 'Machine Learning', name: 'Machine Learning', icon: '🤖' },
  ]

  // Close modal on Escape key press
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsModalOpen(false)
      }
    }
    if (isModalOpen) {
      window.addEventListener('keydown', handleKeyDown)
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isModalOpen])

  const handleSelectQuery = async (queryOrId) => {
    if (!queryOrId) {
      setGraphData(null)
      setSelectedConceptId(null)
      setSelectedModule(null)
      setIsModalOpen(false)
      setError('')
      return
    }

    const technology = getTechnologyById(queryOrId)
    const topic = getTopicById(queryOrId)
    const topicName = technology?.name || topic?.title || String(queryOrId).trim()
    behaviorTracker.track('topic_open', { topic: topicName })
    if (prevTopicRef.current && prevTopicRef.current !== topicName) behaviorTracker.track('topic_switch', { topic: topicName, value: { from: prevTopicRef.current, to: topicName } })
    prevTopicRef.current = topicName

    if (graphAbortRef.current) {
      graphAbortRef.current.abort()
    }
    const controller = new AbortController()
    graphAbortRef.current = controller

    setLoadingTitle(topicName)
    setPendingGraph(null)
    setIsGraphReady(false)
    setError('')
    setIsLoading(true)
    setIsModalOpen(false)

    try {
      const backendGraph = await generateKnowledgeGraph(topicName, {
        mode: learningMode,
        scope: learningScope,
        signal: controller.signal,
      })
      const rawNodes = Array.isArray(backendGraph.nodes) ? backendGraph.nodes : []
      const rootNode =
        rawNodes.find((node) => node.parentId === null) ||
        rawNodes.find((node) => node.level === 0) ||
        rawNodes[0]

      const nodeById = new Map(rawNodes.map((n) => [n.id, n]))
      const nodeByTitle = new Map(
        rawNodes.map((n) => [String(n.title || '').trim().toLowerCase(), n])
      )

      const resolveParentId = (node) => {
        if (!rootNode || node.id === rootNode.id) return null
        if (node.parentId && nodeById.has(node.parentId)) return node.parentId
        if (node.parentId) {
          const match = nodeByTitle.get(String(node.parentId).trim().toLowerCase())
          if (match && match.id !== node.id) return match.id
        }
        return rootNode.id
      }

      const normalizedNodes = rawNodes.map((node) => ({
        ...node,
        parentId: resolveParentId(node),
      }))

      const childNodesByParent = new Map()
      normalizedNodes.forEach((node) => {
        if (!node.parentId) return
        const children = childNodesByParent.get(node.parentId) || []
        children.push(node)
        childNodesByParent.set(node.parentId, children)
      })

      const mapNode = (node) => ({
        id: node.id,
        label: node.title,
        description: node.description,
        level: node.level,
        parentId: node.parentId,
        prerequisites: node.prerequisites || [],
        subConcepts: (childNodesByParent.get(node.id) || []).map(mapNode)
      })

      const conceptNodes = normalizedNodes
        .filter((node) => node.id !== rootNode?.id && (
          node.parentId === rootNode?.id || (!rootNode && node.level === 1)
        ))
        .map(mapNode)

      setPendingGraph({
        tech: {
          name: backendGraph.rootTopic || topicName,
          icon: technology?.icon || '⚡',
          rootNodeId: rootNode?.id,
          category: backendGraph.category || 'other_technical',
          categoryLabel: backendGraph.categoryLabel || 'Technical Subject',
          mode: backendGraph.mode || learningMode,
          scope: backendGraph.scope || learningScope,
        },
        nodes: normalizedNodes.map((node) => ({
          id: node.id,
          label: node.title,
          description: node.description,
          level: node.level,
          parentId: node.parentId,
          prerequisites: node.prerequisites || []
        })),
        conceptNodes,
        edges: backendGraph.edges || []
      })
      setIsGraphReady(true)
    } catch (requestError) {
      if (
        requestError?.name === 'CanceledError' ||
        requestError?.name === 'AbortError' ||
        requestError?.code === 'ERR_CANCELED'
      ) {
        return
      }
      setIsLoading(false)
      setError(requestError.response?.data?.message || 'Unable to generate this learning roadmap.')
    }
  }

  const handleLoadingComplete = () => {
    if (pendingGraph) {
      setGraphData(pendingGraph)
      const params = new URLSearchParams(window.location.search)
      const urlConceptId = params.get('concept')
      const matched = urlConceptId
        ? pendingGraph.conceptNodes.find((c) => c.id === urlConceptId)
        : null
      const initialConcept = matched || pendingGraph.conceptNodes[0] || null
      setSelectedConceptId(initialConcept?.id || null)
      setSelectedModule(initialConcept?.modules?.[0] || null)
    }
    setIsLoading(false)
  }

  // Sync active topic & concept into URL query params so refresh preserves selection
  useEffect(() => {
    if (!graphData?.tech?.name) return
    const url = new URL(window.location.href)
    url.searchParams.set('topic', graphData.tech.name)
    if (selectedConceptId) url.searchParams.set('concept', selectedConceptId)
    else url.searchParams.delete('concept')
    window.history.replaceState({}, '', url.toString())
  }, [graphData?.tech?.name, selectedConceptId])

  // Restore topic from URL on initial mount / browser refresh
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const initialTopic = params.get('topic')
    if (initialTopic && !graphData) {
      handleSelectQuery(initialTopic)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleBackToSearch = () => {
    if (graphAbortRef.current) {
      graphAbortRef.current.abort()
      graphAbortRef.current = null
    }
    const url = new URL(window.location.href)
    url.searchParams.delete('topic')
    url.searchParams.delete('concept')
    window.history.replaceState({}, '', url.toString())
    behaviorTracker.track('back_to_search', { topic: prevTopicRef.current || graphData?.tech?.name || undefined })
    setGraphData(null)
    setSelectedConceptId(null)
    setSelectedModule(null)
    setIsModalOpen(false)
  }

  const handleSelectConcept = (conceptId) => {
    setSelectedConceptId(conceptId)
    const concept = graphData?.conceptNodes?.find(c => c.id === conceptId)
    if (concept && concept.modules && concept.modules.length > 0) {
      setSelectedModule(concept.modules[0])
    }
    // Clicking main concept nodes should NEVER open the modal box
    setIsModalOpen(false)
  }

  const handleSelectModule = (mod, concept) => {
    if (concept && concept.id !== selectedConceptId) {
      setSelectedConceptId(concept.id)
    }
    setSelectedModule(mod)
    // KnowledgeGraphView already opens the Ollama-connected ConceptDetailPanel for the selected node;
    // do not open the legacy static ModuleDetailPanel overlay on top of it.
    setIsModalOpen(false)
  }

  const activeConcept = graphData?.conceptNodes?.find(c => c.id === selectedConceptId) || graphData?.conceptNodes?.[0] || null

  return (
    <main className="home-dashboard-page curriculum-home-view">
      <div className={`page-shell ${graphData ? 'roadmap-fullscreen-shell' : ''}`}>
        {/* TOP HEADER FOR INPUT / SEARCH PAGE (WITH LOG OUT & THEME BULB) */}
        {!graphData && <DashboardHeader theme={theme} setTheme={setTheme} />}

        {/* VIEW 1: SEARCH / INPUT PAGE (WHEN NO GRAPH IS ACTIVE) */}
        {!graphData && !isLoading && (
          <div className="curriculum-container search-landing-view fade-in-modules">
            {error && <p className="auth-error" role="alert">{error}</p>}
            <section className="curriculum-hero-section">
              <div className="curriculum-hero-intro">
                <p className="eyebrow">
                  <span></span> Interactive Learning Roadmaps
                </p>
                <h1>
                  What do you want to <em>learn</em>?
                </h1>
                <p className="hero-text">
                  Search any programming language, web stack, or Computer Science subject (CN, DBMS, OS, OOP, TOC, Compiler Design, Blockchain) to explore a domain-aware learning roadmap.
                </p>
              </div>

              {/* Live Search Bar with Simple 'Search' Button */}
              <TechSearchDropdown
                onSelectTopic={handleSelectQuery}
                selectedTopicId={selectedConceptId}
                mode={learningMode}
                onModeChange={setLearningMode}
                scope={learningScope}
                onScopeChange={setLearningScope}
              />

              {/* Quick-Pick Popular Skills */}
              <div className="popular-skills-wrapper">
                <span className="popular-skills-label">Popular Skills &amp; Core CS Subjects:</span>
                <div className="popular-skills-chips">
                  {availableTechs.map((tech) => (
                    <button
                      key={tech.id}
                      type="button"
                      className="popular-skill-chip-btn"
                      onClick={() => { behaviorTracker.track('search', { topic: tech.name, value: { query: tech.name, source: 'chip' } }); handleSelectQuery(tech.id) }}
                    >
                      <span className="chip-icon">{tech.icon}</span>
                      <span className="chip-name">{tech.name}</span>
                    </button>
                  ))}
                  {coreSubjects.map((subj) => (
                    <button
                      key={subj.id}
                      type="button"
                      className="popular-skill-chip-btn"
                      onClick={() => { behaviorTracker.track('search', { topic: subj.id, value: { query: subj.id, source: 'chip' } }); handleSelectQuery(subj.id) }}
                    >
                      <span className="chip-icon">{subj.icon}</span>
                      <span className="chip-name">{subj.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* VIEW 2: LOADING SYNTHESIS */}
        {isLoading && (
          <div className="curriculum-container loading-container-view fade-in-modules">
            <CurriculumLoader
              topicName={`${loadingTitle} Roadmap`}
              techName={loadingTitle}
              techIcon={pendingGraph?.tech?.icon || '⚡'}
              conceptNodes={pendingGraph?.conceptNodes || []}
              isReady={isGraphReady}
              onComplete={handleLoadingComplete}
            />
          </div>
        )}

        {/* VIEW 3: DEDICATED GRAPH / ROADMAP PAGE WITH COLLAPSIBLE SIDEBAR */}
        {graphData && !isLoading && (
          <div className={`roadmap-layout-shell fade-in-modules ${isSidebarOpen ? 'sidebar-open-mode' : 'sidebar-closed-mode'}`}>
            
            {/* FLOATING OPEN TAB (WHEN SIDEBAR IS HIDDEN/COLLAPSED - CENTERED VERTICALLY) */}
            {!isSidebarOpen && (
              <button
                type="button"
                className="roadmap-sidebar-edge-toggle is-floating-open"
                onClick={() => setIsSidebarOpen(true)}
                title="Open Sidebar (→)"
                aria-label="Open Sidebar"
              >
                <span className="edge-arrow-icon">›</span>
              </button>
            )}

            {/* DARK COLLAPSIBLE ROADMAP SIDEBAR */}
            <aside className={`roadmap-left-sidebar ${isSidebarOpen ? 'is-open' : 'is-closed'}`}>
              {/* VERTICALLY CENTERED TOGGLE BUTTON ON THE SIDEBAR BORDER LINE */}
              {isSidebarOpen && (
                <button
                  type="button"
                  className="roadmap-sidebar-edge-toggle is-sidebar-attached"
                  onClick={() => setIsSidebarOpen(false)}
                  title="Collapse Sidebar (←)"
                  aria-label="Collapse Sidebar"
                >
                  <span className="edge-arrow-icon">‹</span>
                </button>
              )}

              <div className="sidebar-inner-container">
                {/* 1. TOP BRAND + TOPIC COMPOSITE PILL (AS PER USER SKETCH) */}
                <div className="sidebar-brand-topic-composite-pill">
                  <button
                    type="button"
                    className="composite-brand-box"
                    onClick={handleBackToSearch}
                    title="Return to Cognivue Home"
                  >
                    <span className="composite-brand-text">Cognivue<span>.Ai</span></span>
                  </button>
                  <div className="composite-topic-box" title={`${graphData?.tech?.name} Curriculum`}>
                    <span className="composite-topic-icon">{graphData?.tech?.icon || '⚡'}</span>
                    <span className="composite-topic-text">{graphData?.tech?.name || 'Track'}</span>
                  </div>
                </div>

                {/* 2. BACK TO SEARCH BUTTON */}
                <div className="sidebar-back-row">
                  <button
                    type="button"
                    className="sidebar-back-btn"
                    onClick={handleBackToSearch}
                    aria-label="Back to search page"
                  >
                    <span className="back-arrow-icon">←</span>
                    <span>Back to Search</span>
                  </button>
                </div>

                {/* 4. HEADING & METRICS SECTION */}
                <div className="sidebar-heading-section">
                  <div className="sidebar-eyebrow">
                    <span className="live-graph-dot"></span>
                    <span>INTERACTIVE CURRICULUM</span>
                    <SaveButton topic={graphData?.tech?.name} nodeId={null} nodeTitle={graphData?.tech?.name} />
                  </div>
                  <h2 className="sidebar-roadmap-heading">
                    {graphData?.tech?.name || 'Technology'} Learning Roadmap
                  </h2>
                  {graphData?.tech?.categoryLabel && (
                    <div className="sidebar-category-badges" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.5rem' }}>
                      <span className="graph-tag-badge" style={{ fontSize: '0.7rem', padding: '0.2rem 0.55rem' }}>
                        {graphData.tech.categoryLabel}
                      </span>
                      {graphData.tech.mode === 'academic' && (
                        <span className="graph-tag-badge" style={{ fontSize: '0.7rem', padding: '0.2rem 0.55rem', opacity: 0.9 }}>
                          Academic • {graphData.tech.scope || 'subject'}
                        </span>
                      )}
                    </div>
                  )}
                  <div className="sidebar-metrics-pill">
                    <span className="metrics-badge-item">
                      <strong>{graphData?.conceptNodes?.length || 0}</strong> Concepts
                    </span>
                    <span className="dot-sep">&bull;</span>
                    <span className="metrics-badge-item">
                      <strong>{(graphData?.conceptNodes?.length || 0) * 6}</strong> Modules
                    </span>
                  </div>
                </div>

                {/* 5. CONCEPT TRACK LIST (INTERACTIVE QUICK NAV) */}
                <div className="sidebar-concept-nav-section">
                  <span className="sidebar-section-label">CURRICULUM CONCEPTS</span>
                  <div className="sidebar-concept-pills-list custom-scrollbar">
                    {graphData?.conceptNodes?.map((concept, idx) => {
                      const isActive = concept.id === selectedConceptId
                      return (
                        <button
                          key={`sidebar-concept-${concept.id}`}
                          type="button"
                          className={`sidebar-concept-item ${isActive ? 'is-active' : ''}`}
                          onClick={() => handleSelectConcept(concept.id)}
                          title={`Focus on ${concept.label}`}
                        >
                          <span className="concept-item-num">0{idx + 1}</span>
                          <span className="concept-item-label">{concept.label}</span>
                          {isActive && <span className="concept-item-active-dot"></span>}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* 6. BOTTOM FOOTER WITH THEME BULB AT BOTTOM RIGHT */}
                <FrontierPanel
                  topic={graphData?.tech?.name}
                  frontierData={frontierData}
                  onStartConcept={(nodeId) => setFocusNodeId(nodeId)}
                  onExpandRoadmap={async () => {
                    if (!graphData?.tech?.name) return
                    try {
                      await API.post('/knowledge-graph/expand', {
                        topic: graphData.tech.name,
                        mode: graphData.tech.mode || learningMode,
                        scope: graphData.tech.scope || learningScope,
                      })
                      handleSelectQuery(graphData.tech.name)
                    } catch {
                      // Fail-safe: leave existing roadmap intact
                    }
                  }}
                />
                <div className="sidebar-bottom-footer">
                  <span className="sidebar-footer-text">Cognivue AI</span>
                  <div
                    className={`theme-bulb-wrapper ${theme}`}
                    onClick={() => setTheme(prev => (prev === 'dark' ? 'light' : 'dark'))}
                    style={{ cursor: 'pointer' }}
                    title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
                  >
                    <Lightbulb aria-pressed={theme === 'light'} />
                  </div>
                </div>
              </div>
            </aside>

            {/* MAIN GRAPH CANVAS AREA */}
            <main className="roadmap-graph-main-area">
              <KnowledgeGraphView
                graphData={graphData}
                selectedConceptId={selectedConceptId}
                selectedModuleId={selectedModule?.id}
                onSelectConcept={handleSelectConcept}
                onSelectModule={handleSelectModule}
                focusNodeId={focusNodeId}
                frontierData={frontierData}
              />
            </main>
          </div>
        )}

        {/* OVERLAY MODAL BOX OVER SCREEN WHEN A NODE/MODULE IS CLICKED */}
        {isModalOpen && selectedModule && (
          <div
            className="module-modal-overlay-backdrop fade-in-modules"
            onClick={() => setIsModalOpen(false)}
          >
            <div
              className="module-modal-dialog-box"
              onClick={(e) => e.stopPropagation()}
            >
              <ModuleDetailPanel
                module={selectedModule}
                concept={activeConcept}
                techName={graphData?.tech?.name}
                onClose={() => setIsModalOpen(false)}
                onSelectModule={handleSelectModule}
              />
            </div>
          </div>
        )}

        {!graphData && <Footer />}
      </div>
    </main>
  )
}

export default HomePage;
