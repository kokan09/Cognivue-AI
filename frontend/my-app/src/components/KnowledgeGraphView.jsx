import React, { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import ConceptDetailPanel from './ConceptDetailPanel'
import { generateSingleNodeModule } from "../service/knowledgeGraphService";
import behaviorTracker from "../service/behaviorTracker";
import useAuthContext from "../Features/auth/hook/auth.hook";
import useMastery from "../hooks/useMastery";
import useFrontier from "../hooks/useFrontier";
import { getMasteryClassName } from "../utils/masteryUi";
import {
  formatFrontierMastery,
  formatFrontierReason,
  FRONTIER_ZONE_CLASS,
  FRONTIER_ZONE_LABELS,
  FRONTIER_ZONE_ORDER,
  getZoneClassName,
  getZoneLabel,
} from "../utils/frontierUi";
import { MasteryLegend } from "./MasteryChip";

function formatConceptLines(label) {
  if (!label) return { line1: 'Concept', line2: '' }
  const words = label.split(' ')
  if (words.length <= 2) {
    return { line1: words.join(' '), line2: '' }
  }
  const mid = Math.ceil(words.length / 2)
  return {
    line1: words.slice(0, mid).join(' '),
    line2: words.slice(mid).join(' ')
  }
}

/**
 * Calculates balanced, harmonic circular coordinates for concept nodes
 * Ensures a perfectly round, spread-out circular planetary orbit
 */
function calculateConceptCoordinates(totalConcepts, idx, centerX, centerY, orbitRadius = 320) {
  if (totalConcepts === 1) {
    return { x: centerX, y: centerY - orbitRadius, angle: -Math.PI / 2 }
  }

  if (totalConcepts === 2) {
    // Balanced horizontal layout across the circular canvas
    const isLeft = idx === 0
    const x = isLeft ? centerX - orbitRadius : centerX + orbitRadius
    const y = centerY
    const angle = isLeft ? Math.PI : 0
    return { x, y, angle }
  }

  // 3 or more concepts:
  // Grand, spread-out circular orbit that scales with concept count
  const angle = (idx / totalConcepts) * (2 * Math.PI) - Math.PI / 2
  const x = Math.round(centerX + orbitRadius * Math.cos(angle))
  const y = Math.round(centerY + orbitRadius * Math.sin(angle))
  return { x, y, angle }
}

function KnowledgeGraphView({
  graphData,
  selectedConceptId,
  onSelectConcept,
  onSelectModule,
  focusNodeId,
  frontierData: externalFrontierData,
}) {
  const { tech, nodes = [], conceptNodes = [], edges = [] } = graphData || {}
  const { user } = useAuthContext()
  const internalFrontier = useFrontier(
    externalFrontierData ? null : tech?.name,
    { mode: tech?.mode || 'general', scope: tech?.scope || 'subject' }
  )
  const frontierData = externalFrontierData || internalFrontier
  const { byNodeId: masteryByNodeId, updateFromResult: updateMasteryFromResult } = useMastery(
    tech?.name,
    { onAfterUpdate: () => frontierData?.refresh?.() }
  )
  const [frontierViewOn, setFrontierViewOn] = useState(false)
  const [hoveredFrontierNodeId, setHoveredFrontierNodeId] = useState(null)

  // 1. Root Core expansion state:
  // Level 0 (false): Only the central Tech node is displayed with invitation badge
  // Level 1 (true, expandedConceptId=null): Concepts revealed along orbit WITHOUT subnodes
  // Level 2 (true, expandedConceptId=ID): Focused concept zoomed in and its subnodes blossom outward
  const [isRootExpanded, setIsRootExpanded] = useState(false)
  const [expandedConceptId, setExpandedConceptId] = useState(null)

  // Sync sidebar / external concept selection directly into the interactive graph
  useEffect(() => {
    if (!selectedConceptId || !conceptNodes.some((c) => c.id === selectedConceptId)) return
    setIsRootExpanded(true)
    setExpandedConceptId(selectedConceptId)
  }, [selectedConceptId, conceptNodes])

  // Optional focusNodeId: expands parent and opens target subnode using existing handlers
  useEffect(() => {
    if (!focusNodeId) return
    for (const parent of conceptNodes) {
      if (parent.id === focusNodeId) {
        setIsRootExpanded(true)
        setExpandedConceptId(parent.id)
        if (!parent.subConcepts || parent.subConcepts.length === 0) {
          handleSubnodeClick(parent, parent)
        }
        return
      }
      const matchSub = (parent.subConcepts || []).find((s) => s.id === focusNodeId)
      if (matchSub) {
        setIsRootExpanded(true)
        setExpandedConceptId(parent.id)
        handleSubnodeClick(matchSub, parent)
        return
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNodeId])

  // 2. Active Sub-node state (opens full Theory / Test / Module page)
  const [activeSubnode, setActiveSubnode] = useState(null)
  const [activeParentConcept, setActiveParentConcept] = useState(null)
  const [activeModuleType, setActiveModuleType] = useState('concepts')
  const [modulesByNode, setModulesByNode] = useState({});
  const [moduleStatusByNode, setModuleStatusByNode] = useState({});
  const openedNodesRef = useRef(new Set());
  const modulesAbortRef = useRef(null);
  // Adaptive Circular SVG geometry so larger academic graphs never overlap or clip
  const totalConcepts = conceptNodes.length || 1
  const orbitRadius = Math.max(320, 320 + Math.max(0, totalConcepts - 6) * 28)
  const viewWidth = Math.max(1000, Math.round(orbitRadius * 3.15))
  const viewHeight = Math.max(800, Math.round(orbitRadius * 2.55))
  const centerX = viewWidth / 2
  const centerY = viewHeight / 2

  // Calculate coordinates for all concept nodes
  const conceptPositions = conceptNodes.map((concept, idx) => {
    const { x, y, angle } = calculateConceptCoordinates(
      totalConcepts,
      idx,
      centerX,
      centerY,
      orbitRadius
    )
    const textLines = formatConceptLines(concept.label)
    const subConcepts = concept.subConcepts || []
    const totalSubs = subConcepts.length || 6
    const expandedSubnodeDist = Math.max(160, 160 + Math.max(0, totalSubs - 4) * 18)

    const subnodes = subConcepts.map((sub, sIdx) => {
      const subAngle = (sIdx / totalSubs) * (2 * Math.PI) - Math.PI / 2
      const expDx = Math.round(expandedSubnodeDist * Math.cos(subAngle))
      const expDy = Math.round(expandedSubnodeDist * Math.sin(subAngle))

      return {
        ...sub,
        angle: subAngle,
        expDx,
        expDy,
        expX: x + expDx,
        expY: y + expDy,
        parentConcept: concept
      }
    })

    return {
      ...concept,
      x,
      y,
      angle,
      textLines,
      index: idx,
      subnodes
    }
  })

  const nodePositions = new Map()
  if (tech?.rootNodeId) {
    nodePositions.set(tech.rootNodeId, { x: centerX, y: centerY, radius: 54 })
  }
  conceptPositions.forEach((concept) => {
    nodePositions.set(concept.id, {
      x: concept.x,
      y: concept.y,
      radius: concept.id === expandedConceptId ? 66 : 52
    })
  })

  const expandedPosition = conceptPositions.find((concept) => concept.id === expandedConceptId)
  expandedPosition?.subnodes.forEach((subnode) => {
    nodePositions.set(subnode.id, {
      x: expandedPosition.x + subnode.expDx,
      y: expandedPosition.y + subnode.expDy,
      radius: 26
    })
  })

  const nodeLabels = new Map(nodes.map((node) => [node.id, node.label]))
  const positionedPrerequisiteEdges = edges
    .filter((edge) => edge.relationship === 'prerequisite')
    .map((edge) => ({
      ...edge,
      fromPosition: nodePositions.get(edge.from),
      toPosition: nodePositions.get(edge.to)
    }))
    .filter((edge) => edge.fromPosition && edge.toPosition)
    .map((edge) => {
      const dx = edge.toPosition.x - edge.fromPosition.x
      const dy = edge.toPosition.y - edge.fromPosition.y
      const distance = Math.hypot(dx, dy)
      if (!distance) return null

      const unitX = dx / distance
      const unitY = dy / distance

      return {
        ...edge,
        startX: edge.fromPosition.x + unitX * edge.fromPosition.radius,
        startY: edge.fromPosition.y + unitY * edge.fromPosition.radius,
        endX: edge.toPosition.x - unitX * edge.toPosition.radius,
        endY: edge.toPosition.y - unitY * edge.toPosition.radius
      }
    })
    .filter(Boolean)

  // Sync when selectedConceptId is passed from parent (e.g. sidebar navigation)
  useEffect(() => {
    if (selectedConceptId) {
      setIsRootExpanded(true)
      setExpandedConceptId(selectedConceptId)
    }
  }, [selectedConceptId])

  // Reset to Level 0 whenever tech changes
  useEffect(() => {
    if (modulesAbortRef.current) {
      modulesAbortRef.current.abort()
      modulesAbortRef.current = null
    }
    setIsRootExpanded(false)
    setExpandedConceptId(null)
    setActiveSubnode(null)
    setModulesByNode({})
    setModuleStatusByNode({})
    openedNodesRef.current = new Set()
  }, [graphData?.tech?.name])

  // Currently expanded concept object
  const expandedConcept = conceptPositions.find(c => c.id === expandedConceptId) || null
  const isAnyExpanded = Boolean(expandedConceptId)

  // Camera Zoom & Pan Calculations:
  // In Level 2: Scale 1.48x and center the clicked concept directly at (centerX, centerY)
  const cameraScale = isAnyExpanded ? 1.48 : 1
  const cameraTranslateX = isAnyExpanded && expandedConcept
    ? Math.round(centerX - expandedConcept.x * cameraScale)
    : 0
  const cameraTranslateY = isAnyExpanded && expandedConcept
    ? Math.round(centerY - expandedConcept.y * cameraScale)
    : 0

  // Handle clicking the central root tech node
  const handleRootNodeClick = () => {
    if (!isRootExpanded) {
      // Level 0 -> Level 1: Reveal all concept nodes
      setIsRootExpanded(true)
    } else if (expandedConceptId) {
      // Level 2 -> Level 1: Zoom out back to all concepts
      setExpandedConceptId(null)
    } else {
      // Level 1 -> Level 0: Collapse back to root
      setIsRootExpanded(false)
    }
  }

  // Handle clicking a main concept node
  const handleConceptClick = (conceptId) => {
    const target = conceptPositions.find((c) => c.id === conceptId)
    if (target && (!target.subnodes || target.subnodes.length === 0)) {
      // Fallback: if a node somehow has no subnodes, open its learning modules directly
      handleSubnodeClick(target, target)
      return
    }
    if (expandedConceptId === conceptId) {
      // Return to Level 1
      setExpandedConceptId(null)
    } else {
      // Level 1 -> Level 2: Zoom into this concept and blossom its subnodes
      setIsRootExpanded(true)
      setExpandedConceptId(conceptId)
      onSelectConcept?.(conceptId)
    }
  }

  const loadSingleModule = async (node, moduleType, { forceRegenerate = false } = {}) => {
    if (!node || !moduleType || moduleType === "video") return;
    const topic = tech?.name || "Programming";
    const nodeId = node.id;

    // Already loaded and not forcing regenerate
    const existingList = modulesByNode[nodeId] || [];
    if (!forceRegenerate && existingList.some((m) => m.type === moduleType)) {
      return;
    }

    // Already loading this exact module
    if (!forceRegenerate && moduleStatusByNode[nodeId]?.[moduleType]?.loading) {
      return;
    }

    const controller = new AbortController();
    modulesAbortRef.current = controller;

    setModuleStatusByNode((prev) => ({
      ...prev,
      [nodeId]: {
        ...(prev[nodeId] || {}),
        [moduleType]: { loading: true, error: "" },
      },
    }));

    try {
      const mod = await generateSingleNodeModule(
        topic,
        node.label,
        nodeId,
        moduleType,
        {
          mode: tech?.mode || "general",
          scope: tech?.scope || "subject",
          forceRegenerate,
          signal: controller.signal,
        }
      );

      setModulesByNode((current) => {
        const list = current[nodeId] || [];
        const updated = [...list.filter((m) => m.type !== moduleType), mod];
        return { ...current, [nodeId]: updated };
      });

      setActiveSubnode((current) => {
        if (current?.id !== nodeId) return current;
        const list = current.modules || [];
        const updated = [...list.filter((m) => m.type !== moduleType), mod];
        return { ...current, modules: updated };
      });

      setModuleStatusByNode((prev) => ({
        ...prev,
        [nodeId]: {
          ...(prev[nodeId] || {}),
          [moduleType]: { loading: false, error: "" },
        },
      }));
    } catch (error) {
      if (
        error?.name === "CanceledError" ||
        error?.name === "AbortError" ||
        error?.code === "ERR_CANCELED"
      ) {
        setModuleStatusByNode((prev) => ({
          ...prev,
          [nodeId]: {
            ...(prev[nodeId] || {}),
            [moduleType]: { loading: false, error: "" },
          },
        }));
        return;
      }
      const status = error?.response?.status;
      const serverMsg = error?.response?.data?.message;
      let actionableMsg = serverMsg;
      if (!actionableMsg) {
        if (status === 404) {
          actionableMsg = `Backend endpoint for ${moduleType} module was not found (HTTP 404). Restart the backend server.`;
        } else if (error?.code === "ERR_NETWORK") {
          actionableMsg = "Cannot reach the backend server at localhost:5000. Ensure the backend is running.";
        } else if (error?.code === "ECONNABORTED") {
          actionableMsg = `Request for ${moduleType} module timed out. Click Retry to try again.`;
        } else {
          actionableMsg = `Could not load ${moduleType} module (${error?.message || "unexpected error"}).`;
        }
      }
      setModuleStatusByNode((prev) => ({
        ...prev,
        [nodeId]: {
          ...(prev[nodeId] || {}),
          [moduleType]: {
            loading: false,
            error: actionableMsg,
          },
        },
      }));
    }
  };

  // Handle clicking a subnode -> Open learning workspace immediately & load M01 Theory first
  const handleSubnodeClick = (sub, parent) => {
    const topic = tech?.name || "Programming";
    const parentId = sub.parentId || parent?.id || null;
    behaviorTracker.track("concept_open", { topic, nodeId: sub.id, nodeTitle: sub.label, value: { parentId } });
    const missingPrereqs = (sub.prerequisites || []).filter((id) => !openedNodesRef.current.has(id));
    if (missingPrereqs.length > 0) behaviorTracker.track("skip", { topic, nodeId: sub.id, nodeTitle: sub.label, value: { reason: "prerequisite", missing: missingPrereqs } });
    openedNodesRef.current.add(sub.id);

    if (modulesAbortRef.current) {
      modulesAbortRef.current.abort();
    }

    const cachedModules = modulesByNode[sub.id] || [];
    setActiveSubnode({ ...sub, modules: cachedModules });
    setActiveParentConcept(parent || expandedConcept);
    setActiveModuleType("concepts");

    // Prioritize M01 Theory immediately; M02 Video fetches independently inside ConceptDetailPanel
    if (!cachedModules.some((m) => m.type === "concepts")) {
      loadSingleModule(sub, "concepts");
    }

    onSelectModule?.(sub, parent);
  };

  const handleSelectModuleTab = (type) => {
    setActiveModuleType(type);
    if (activeSubnode && type !== "video") {
      loadSingleModule(activeSubnode, type);
    }
  };

  // Handle collapsing focus
  const handleCollapse = () => {
    if (expandedConceptId) {
      setExpandedConceptId(null)
    } else if (isRootExpanded) {
      setIsRootExpanded(false)
    }
  }

  // Handle closing detail panel
  const handleCloseDetail = () => {
    setActiveSubnode(null)
  }

  // Escape key handling
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (activeSubnode) {
          handleCloseDetail()
        } else if (expandedConceptId) {
          setExpandedConceptId(null)
        } else if (isRootExpanded) {
          setIsRootExpanded(false)
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeSubnode, expandedConceptId, isRootExpanded])

  // Delegated click handler strictly for [data-track] elements inside the graph
  const handleGraphDelegatedClick = (e) => {
    const tracked = e.target?.closest?.('[data-track]')
    if (!tracked) return
    const target = tracked.getAttribute('data-track')
    const action = tracked.getAttribute('data-track-action') || undefined
    const nodeId = tracked.getAttribute('data-track-node-id') || undefined
    const nodeTitle = tracked.getAttribute('data-track-node-title') || undefined
    behaviorTracker.track('click', {
      topic: tech?.name || 'Programming',
      nodeId,
      nodeTitle,
      value: action ? { target, action } : { target },
    })
  }

  return (
    <div className={`knowledge-graph-panel large-graph-view relative-container ${isAnyExpanded ? 'is-camera-zoomed' : ''}`}>
      {/* Additive Frontier View Toggle (default OFF) */}
      <div className="frontier-toolbar-row">
        <button
          type="button"
          className={`frontier-toggle-btn${frontierViewOn ? ' is-on' : ''}`}
          aria-pressed={frontierViewOn}
          onClick={() => {
            const nextVal = !frontierViewOn
            setFrontierViewOn(nextVal)
            if (nextVal) {
              behaviorTracker.track('frontier_view', { topic: tech?.name || undefined })
            }
          }}
        >
          <span>Frontier view</span>
          <span>{frontierViewOn ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      {/* WIDESCREEN SVG GRAPH CANVAS */}
      <div className="svg-canvas-container large-canvas">
        <svg
          viewBox={`0 0 ${viewWidth} ${viewHeight}`}
          className="knowledge-graph-svg"
          aria-label={`${tech?.name || 'Technology'} Interactive Roadmap`}
          onClickCapture={handleGraphDelegatedClick}
        >
          <defs>
            <radialGradient id="centerRadialGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.09" />
              <stop offset="60%" stopColor="var(--accent)" stopOpacity="0.02" />
              <stop offset="100%" stopColor="transparent" stopOpacity="0" />
            </radialGradient>

            <linearGradient id="rootNodeGradient" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--surface-alt)" />
              <stop offset="100%" stopColor="var(--surface)" />
            </linearGradient>

            <marker
              id="prerequisiteArrow"
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
              markerUnits="strokeWidth"
            >
              <path d="M0,0 L8,4 L0,8 z" fill="var(--accent-strong)" />
            </marker>
          </defs>

          {/* BACKGROUND AMBIENT GLOW */}
          <circle cx={centerX} cy={centerY} r={orbitRadius * 1.35} fill="url(#centerRadialGlow)" />

          {/* CLICK-AWAY CATCHER: Closes expanded focus when canvas background is clicked */}
          {isAnyExpanded && (
            <rect
              x="0"
              y="0"
              width={viewWidth}
              height={viewHeight}
              fill="transparent"
              className="graph-canvas-zoom-backdrop"
              onClick={handleCollapse}
              style={{ cursor: 'pointer' }}
            />
          )}

          {/*
            HARDWARE-ACCELERATED CAMERA STAGE:
            Smoothly pans and scales the graph directly on the GPU compositor thread for 60fps silky motion!
          */}
          <g
            className="knowledge-graph-camera-stage"
            style={{
              transform: isAnyExpanded
                ? `translate3d(${cameraTranslateX}px, ${cameraTranslateY}px, 0) scale(${cameraScale})`
                : 'translate3d(0px, 0px, 0) scale(1)',
              transformOrigin: '0 0',
              transition: 'transform 0.48s cubic-bezier(0.16, 1, 0.3, 1)',
              willChange: 'transform'
            }}
          >
            {/* 1. BACKGROUND WIDESCREEN RADAR TRACKS (PURE CIRCLES) */}
            <g
              style={{
                opacity: isAnyExpanded ? 0.08 : isRootExpanded ? 0.75 : 0.55,
                transition: 'opacity 0.4s ease'
              }}
            >
              <circle cx={centerX} cy={centerY} r={orbitRadius * 1.28} className="orbit-track-ring outer-faint-track" />
              <circle cx={centerX} cy={centerY} r={orbitRadius} className="orbit-track-ring main-track" />
              <circle cx={centerX} cy={centerY} r={orbitRadius * 0.62} className="orbit-track-ring inner-track" />
              <circle cx={centerX} cy={centerY} r={orbitRadius * 0.32} className="orbit-track-ring core-faint-track" />

              <line x1={centerX - orbitRadius * 1.25} y1={centerY} x2={centerX + orbitRadius * 1.25} y2={centerY} className="radar-grid-line" />
              <line x1={centerX} y1={centerY - orbitRadius * 1.25} x2={centerX} y2={centerY + orbitRadius * 1.25} className="radar-grid-line" />
            </g>

            {/* 2. CENTRAL ROOT TECHNOLOGY NODE ("MERN Stack" / "JavaScript" / "Java") */}
            <g
              className={`graph-root-node-group ${!isRootExpanded ? 'is-level-0-root' : ''}`}
              style={{
                opacity: isAnyExpanded ? 0.12 : 1,
                transition: 'opacity 0.4s ease, transform 0.25s ease',
                pointerEvents: isAnyExpanded ? 'none' : 'auto',
                cursor: 'pointer'
              }}
              onClick={handleRootNodeClick}
              data-track="graph_root_toggle"
              data-track-action={!isRootExpanded ? 'expand' : expandedConceptId ? 'zoom_out' : 'collapse'}
              tabIndex={isAnyExpanded ? -1 : 0}
              role="button"
              aria-label={`${tech?.name || 'Technology'} Core Node. Click to ${isRootExpanded ? 'collapse' : 'expand curriculum'}.`}
            >
              {/* Outer Pulsing Halo */}
              <circle
                cx={centerX}
                cy={centerY}
                r={!isRootExpanded ? 72 : 64}
                className={`root-node-halo ${!isRootExpanded ? 'is-pulsing-halo' : ''}`}
                style={{
                  transition: 'r 0.35s ease'
                }}
              />

              {/* Main Core Circle */}
              <circle cx={centerX} cy={centerY} r={54} fill="url(#rootNodeGradient)" className="root-node-circle" />

              {/* Technology Icon */}
              <text x={centerX} y={centerY - 8} className="root-node-icon" textAnchor="middle" style={{ fontSize: '34px' }}>
                {tech?.icon || '🚀'}
              </text>

              {/* Technology Label */}
              <text x={centerX} y={centerY + 18} className="root-node-label" textAnchor="middle" style={{ fontSize: '15px' }}>
                {tech?.name || 'CORE'}
              </text>
            </g>

            {/* 3. CONNECTOR LINES: ROOT TO CONCEPT NODES (SPRING ANIMATED RADIAL EXTENSION) */}
            <AnimatePresence>
              {isRootExpanded && (
                <g className="graph-spoke-lines-layer">
                  {conceptPositions.map((pos, idx) => {
                    if (pos.parentId !== tech?.rootNodeId) return null
                    const isThisExpanded = pos.id === expandedConceptId
                    const isDimmed = isAnyExpanded && !isThisExpanded

                    return (
                      <motion.g
                        key={`root-link-${pos.id}`}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: isDimmed ? 0.04 : isThisExpanded ? 1 : 0.65 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.25 }}
                      >
                        <motion.line
                          x1={centerX}
                          y1={centerY}
                          initial={{ x2: centerX, y2: centerY }}
                          animate={{ x2: pos.x, y2: pos.y }}
                          exit={{ x2: centerX, y2: centerY }}
                          transition={{
                            type: 'spring',
                            stiffness: 180,
                            damping: 22,
                            delay: idx * 0.03
                          }}
                          className={`graph-connector-line ${isThisExpanded ? 'active-link' : ''}`}
                        />
                        {isThisExpanded && (
                          <circle
                            cx={Math.round(centerX + (pos.x - centerX) * 0.5)}
                            cy={Math.round(centerY + (pos.y - centerY) * 0.5)}
                            r={5}
                            className="synapse-pulse-dot"
                          />
                        )}
                      </motion.g>
                    )
                  })}
                </g>
              )}
            </AnimatePresence>

            {/* Backend prerequisite relationships between nodes currently in view */}
            <g className="graph-prerequisite-edges-layer" pointerEvents="none">
              {isRootExpanded && positionedPrerequisiteEdges.map((edge, idx) => {
                const isInExpandedCluster =
                  edge.from === expandedConceptId ||
                  edge.to === expandedConceptId ||
                  expandedPosition?.subnodes.some(
                    (subnode) => subnode.id === edge.from || subnode.id === edge.to
                  )

                return (
                  <motion.line
                    key={`prerequisite-${edge.from}-${edge.to}-${idx}`}
                    x1={edge.startX}
                    y1={edge.startY}
                    x2={edge.endX}
                    y2={edge.endY}
                    className="graph-prerequisite-edge"
                    markerEnd="url(#prerequisiteArrow)"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: isAnyExpanded && !isInExpandedCluster ? 0.08 : 0.9 }}
                    transition={{ duration: 0.25 }}
                  >
                    <title>
                      {`${nodeLabels.get(edge.from) || edge.from} is a prerequisite for ${nodeLabels.get(edge.to) || edge.to}`}
                    </title>
                  </motion.line>
                )
              })}
            </g>

            {/* Boundary edges (known -> not-known) when Frontier view is ON */}
            {frontierViewOn && isRootExpanded && (frontierData?.boundaryEdges || []).length > 0 && (
              <g className="frontier-boundary-edges-layer" pointerEvents="none">
                {(frontierData.boundaryEdges || []).map((bEdge, idx) => {
                  const fromPos = nodePositions.get(bEdge.from)
                  const toPos = nodePositions.get(bEdge.to)
                  if (!fromPos || !toPos) return null
                  return (
                    <line
                      key={`frontier-boundary-${bEdge.from}-${bEdge.to}-${idx}`}
                      x1={fromPos.x}
                      y1={fromPos.y}
                      x2={toPos.x}
                      y2={toPos.y}
                      className="frontier-boundary-edge"
                    />
                  )
                })}
              </g>
            )}

            {/* 4. MAIN CONCEPT NODES & SUBNODES (SPRING ANIMATED RADIAL BLOSSOM) */}
            <AnimatePresence>
              {isRootExpanded && conceptPositions.map((pos, idx) => {
                const isThisExpanded = pos.id === expandedConceptId
                const isDimmed = isAnyExpanded && !isThisExpanded
                const isSelected = pos.id === selectedConceptId
                const { line1, line2 } = pos.textLines

                return (
                  <motion.g
                    key={`concept-cluster-${pos.id}`}
                    initial={{
                      opacity: 0,
                      scale: 0.2,
                      x: centerX,
                      y: centerY
                    }}
                    animate={{
                      opacity: isDimmed ? 0.08 : 1,
                      scale: 1,
                      x: pos.x,
                      y: pos.y
                    }}
                    exit={{
                      opacity: 0,
                      scale: 0.2,
                      x: centerX,
                      y: centerY
                    }}
                    transition={{
                      type: 'spring',
                      stiffness: 240,
                      damping: 22,
                      delay: idx * 0.035
                    }}
                    style={{
                      pointerEvents: isDimmed ? 'none' : 'auto'
                    }}
                  >
                    {/* A. SUBNODES (ANIMATED ORBITAL BURST IN LEVEL 2) */}
                    <AnimatePresence>
                      {isThisExpanded && (
                        <motion.g
                          key={`subnodes-container-${pos.id}`}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="concept-expanded-subnodes-layer"
                        >
                          {/* Satellite connector lines */}
                          {pos.subnodes.map((sub, sIdx) => (
                            <motion.line
                              key={`sub-link-${sub.id}`}
                              x1={0}
                              y1={0}
                              initial={{ x2: 0, y2: 0, opacity: 0 }}
                              animate={{ x2: sub.expDx, y2: sub.expDy, opacity: 1 }}
                              exit={{ x2: 0, y2: 0, opacity: 0 }}
                              transition={{
                                type: 'spring',
                                stiffness: 280,
                                damping: 24,
                                delay: sIdx * 0.035
                              }}
                              stroke={sub.color || 'var(--accent-strong)'}
                              strokeWidth={2.4}
                              className="satellite-connector-line active-satellite-link"
                            />
                          ))}

                          {/* Satellite subnodes */}
                          {pos.subnodes.map((sub, sIdx) => {
                            const subColor = sub.color || '#F2B880'
                            const masteryClass = user ? getMasteryClassName(masteryByNodeId[sub.id]) : ''
                            const fZone = frontierViewOn ? frontierData?.zoneByNodeId?.[sub.id]?.zone : null
                            const frontierClass = fZone ? getZoneClassName(fZone) : ''

                            return (
                              <motion.g
                                key={`subnode-group-${sub.id}`}
                                initial={{ opacity: 0, scale: 0.2, x: 0, y: 0 }}
                                animate={{ opacity: 1, scale: 1, x: sub.expDx, y: sub.expDy }}
                                exit={{ opacity: 0, scale: 0.2, x: 0, y: 0 }}
                                transition={{
                                  type: 'spring',
                                  stiffness: 300,
                                  damping: 23,
                                  delay: sIdx * 0.035
                                }}
                                style={{ cursor: 'pointer', pointerEvents: 'all' }}
                                className={`subnode-svg-group is-subnode-expanded${masteryClass ? ` ${masteryClass}` : ''}${frontierClass ? ` ${frontierClass}` : ''}`}
                                data-node-id={sub.id}
                                data-parent-concept-id={pos.id}
                                data-frontier-zone={fZone || undefined}
                                onMouseEnter={() => frontierViewOn && setHoveredFrontierNodeId(sub.id)}
                                onMouseLeave={() => setHoveredFrontierNodeId(null)}
                                onFocus={() => frontierViewOn && setHoveredFrontierNodeId(sub.id)}
                                onBlur={() => setHoveredFrontierNodeId(null)}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleSubnodeClick(sub, pos)
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault()
                                    e.stopPropagation()
                                    handleSubnodeClick(sub, pos)
                                  }
                                }}
                                tabIndex={0}
                                role="button"
                                aria-label={`Sub-concept: ${sub.label}. Click to open Theory & Tests.`}
                              >
                                {/* Outer glowing aura ring (pointerEvents none so it never blocks) */}
                                <circle
                                  cx={0}
                                  cy={0}
                                  r={34}
                                  stroke={subColor}
                                  pointerEvents="none"
                                  className="zoomed-subnode-aura-ring"
                                />

                                {/* Subnode circle (explicit pointerEvents="all" hit target) */}
                                <circle
                                  cx={0}
                                  cy={0}
                                  r={26}
                                  stroke={subColor}
                                  strokeWidth={3}
                                  fill="var(--surface-alt)"
                                  pointerEvents="all"
                                  className="subnode-svg-circle"
                                />

                                {/* Subnode icon */}
                                <text
                                  x={0}
                                  y={7.5}
                                  fontSize="18px"
                                  className="subnode-svg-icon"
                                  textAnchor="middle"
                                >
                                  {sub.icon || '📌'}
                                </text>

                                {/* High-contrast subnode label badge */}
                                <g
                                  transform="translate(-65, 32)"
                                  className="subnode-badge-enter"
                                >
                                  <rect
                                    x="0"
                                    y="0"
                                    width="130"
                                    height="26"
                                    rx="7"
                                    fill="var(--surface)"
                                    stroke={subColor}
                                    strokeWidth="1.5"
                                    className="zoomed-subnode-badge-rect"
                                  />
                                  <text
                                    x="65"
                                    y="13"
                                    textAnchor="middle"
                                    fill="var(--text-primary)"
                                    fontSize="11px"
                                    className="zoomed-subnode-badge-text-primary"
                                  >
                                    {sub.shortName || sub.label}
                                  </text>
                                  <text
                                    x="65"
                                    y="22"
                                    textAnchor="middle"
                                    fill={subColor}
                                    fontSize="8.5px"
                                    className="zoomed-subnode-badge-text-tag"
                                  >
                                    {sub.tag || 'SUB-TYPE'}
                                  </text>
                                </g>
                              </motion.g>
                            )
                          })}
                        </motion.g>
                      )}
                    </AnimatePresence>

                    {/* B. MAIN CONCEPT NODE (CLICKABLE TO ZOOM AND REVEAL SUBNODES) */}
                    <g
                      className={`concept-node-svg-group ${isThisExpanded ? 'is-active-expanded-node' : ''} ${isSelected ? 'active-concept-node' : ''}${frontierViewOn && frontierData?.zoneByNodeId?.[pos.id]?.zone ? ` ${getZoneClassName(frontierData.zoneByNodeId[pos.id].zone)}` : ''}`}
                      style={{ cursor: 'pointer', pointerEvents: isDimmed ? 'none' : 'all' }}
                      data-concept-id={pos.id}
                      data-frontier-zone={frontierViewOn ? (frontierData?.zoneByNodeId?.[pos.id]?.zone || undefined) : undefined}
                      onMouseEnter={() => frontierViewOn && setHoveredFrontierNodeId(pos.id)}
                      onMouseLeave={() => setHoveredFrontierNodeId(null)}
                      onFocus={() => frontierViewOn && setHoveredFrontierNodeId(pos.id)}
                      onBlur={() => setHoveredFrontierNodeId(null)}
                      onClick={(e) => {
                        e.stopPropagation()
                        handleConceptClick(pos.id)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          e.stopPropagation()
                          handleConceptClick(pos.id)
                        }
                      }}
                      data-track="graph_concept_toggle"
                      data-track-action={isThisExpanded ? 'collapse' : 'expand'}
                      data-track-node-id={pos.id}
                      data-track-node-title={pos.label}
                      tabIndex={isDimmed ? -1 : 0}
                      role="button"
                      aria-label={`Concept: ${pos.label}. Click to ${isThisExpanded ? 'collapse' : 'focus and inspect subnodes'}.`}
                      aria-expanded={isThisExpanded}
                    >
                      {/* Glowing Animated Outer Aura */}
                      <circle
                        cx={0}
                        cy={0}
                        r={isThisExpanded ? 78 : 62}
                        pointerEvents="none"
                        className="concept-svg-aura"
                        style={{
                          opacity: isThisExpanded ? 0.95 : undefined,
                          strokeWidth: isThisExpanded ? 2.8 : 1.8,
                          transition: 'r 0.4s ease, opacity 0.4s ease'
                        }}
                      />

                      {/* Main Concept Circle */}
                      <circle
                        cx={0}
                        cy={0}
                        r={isThisExpanded ? 66 : 52}
                        strokeWidth={isThisExpanded ? 3.6 : 2.6}
                        pointerEvents="all"
                        fill={
                          isThisExpanded
                            ? 'color-mix(in srgb, var(--accent-strong) 25%, var(--surface))'
                            : isSelected
                              ? 'color-mix(in srgb, var(--accent-strong) 18%, var(--surface))'
                              : 'var(--surface)'
                        }
                        className="concept-svg-circle"
                        style={{
                          transition: 'r 0.4s ease, stroke-width 0.4s ease, fill 0.4s ease'
                        }}
                      />

                      {/* Number Badge */}
                      <text
                        x={0}
                        y={isThisExpanded ? -24 : -20}
                        fontSize={isThisExpanded ? '12px' : '11px'}
                        className="concept-svg-num"
                        textAnchor="middle"
                      >
                        0{pos.index + 1}
                      </text>

                      {/* Multiline title text */}
                      {line2 ? (
                        <>
                          <text
                            x={0}
                            y={isThisExpanded ? -4 : -3}
                            fontSize={isThisExpanded ? '13.5px' : '12px'}
                            className="concept-svg-title line-1"
                            textAnchor="middle"
                          >
                            {line1}
                          </text>
                          <text
                            x={0}
                            y={isThisExpanded ? 15 : 13}
                            fontSize={isThisExpanded ? '12.5px' : '11px'}
                            className="concept-svg-title line-2"
                            textAnchor="middle"
                          >
                            {line2}
                          </text>
                        </>
                      ) : (
                        <text
                          x={0}
                          y={isThisExpanded ? 7 : 6}
                          fontSize={isThisExpanded ? '15px' : '13.5px'}
                          className="concept-svg-title single-line"
                          textAnchor="middle"
                        >
                          {line1}
                        </text>
                      )}

                      {/* Subtitle tag when expanded */}
                      {isThisExpanded && (
                        <text
                          x={0}
                          y={38}
                          className="concept-svg-subhint-text"
                          textAnchor="middle"
                        >
                          {pos.subnodes.length} Subtopic{pos.subnodes.length === 1 ? '' : 's'} • Click to reset
                        </text>
                      )}
                    </g>
                  </motion.g>
                )
              })}
            </AnimatePresence>
          </g>
        </svg>
      </div>

      {/* 5-item Frontier Legend + Hover/Focus Tooltip (only when Frontier view is ON) */}
      {frontierViewOn && (
        <div className="frontier-legend" aria-label="Frontier zones legend">
          {FRONTIER_ZONE_ORDER.map((z) => (
            <span key={z} className="frontier-legend-item">
              <span className={`frontier-swatch ${FRONTIER_ZONE_CLASS[z]}`} aria-hidden="true" />
              <span>{FRONTIER_ZONE_LABELS[z]}</span>
            </span>
          ))}
        </div>
      )}

      {frontierViewOn && hoveredFrontierNodeId && frontierData?.zoneByNodeId?.[hoveredFrontierNodeId] && (
        (() => {
          const info = frontierData.zoneByNodeId[hoveredFrontierNodeId]
          const rec = frontierData.nextByNodeId?.[hoveredFrontierNodeId]
          return (
            <div className="frontier-tooltip" role="tooltip">
              <div className="frontier-tooltip-title">{info.title}</div>
              <div className="frontier-tooltip-meta">
                {getZoneLabel(info.zone)} · {formatFrontierMastery(info.mEff)}
              </div>
              <div>{formatFrontierReason(rec || info)}</div>
            </div>
          )
        })()
      )}

      {/* DETAIL PANEL MODAL: OPENS WHEN ANY SUBNODE IS CLICKED */}
      {user && <MasteryLegend />}
      <AnimatePresence>
        {activeSubnode && (
          <div className="graph-expansion-modal-host">
            <motion.div
              className="graph-expansion-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={handleCloseDetail}
              aria-hidden="true"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 16 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              className="concept-expanded-panel-wrapper widescreen-modal"
              onClick={(e) => e.stopPropagation()}
            >
              <ConceptDetailPanel
                concept={activeParentConcept}
                subConcept={activeSubnode}
                techName={tech?.name || "Technology"}
                activeModuleType={activeModuleType}
                onSelectModuleType={handleSelectModuleTab}
                onClose={handleCloseDetail}
                moduleStatus={moduleStatusByNode[activeSubnode.id] || {}}
                onRetryModule={(type) => loadSingleModule(activeSubnode, type, { forceRegenerate: true })}
                masteryRecord={masteryByNodeId[activeSubnode.id] || null}
                onMasteryUpdate={updateMasteryFromResult}
                frontierStatus={frontierData?.zoneByNodeId?.[activeSubnode.id] || null}
                onJumpToNode={(targetId) => {
                  for (const parent of conceptNodes) {
                    if (parent.id === targetId) {
                      setIsRootExpanded(true)
                      setExpandedConceptId(parent.id)
                      if (!parent.subConcepts || parent.subConcepts.length === 0) handleSubnodeClick(parent, parent)
                      return
                    }
                    const matchSub = (parent.subConcepts || []).find((s) => s.id === targetId)
                    if (matchSub) {
                      setIsRootExpanded(true)
                      setExpandedConceptId(parent.id)
                      handleSubnodeClick(matchSub, parent)
                      return
                    }
                  }
                }}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  )
}

export default KnowledgeGraphView
