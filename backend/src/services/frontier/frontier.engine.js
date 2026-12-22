import {
  CONFIG_VERSION,
  DEFAULT_LIMIT,
  GOAL_BASE,
  GOAL_PARENT_OPEN_BOOST,
  GOAL_RECENT_OPEN_BOOST,
  GOAL_SAVED_BOOST,
  MASTERED_C,
  MASTERED_LEVEL,
  READY_LEVEL,
  SOFT_UNMET_PENALTY,
  VERIFY_C,
  W_EVIDENCE,
  W_FIT,
  W_GAP,
  W_GOAL,
  ZPD_COMFORTABLE_MAX_DELTA,
  ZPD_STRETCH,
  ZPD_STRETCH_MAX_DELTA,
} from "./frontier.config.js";
import {
  ancestorsOf,
  boundaryEdges,
  buildPrerequisiteGraph,
  detectCycles,
  topologicalOrder,
  unmetAncestorsInOrder,
} from "./graph.analysis.js";

// KnowledgeGraph.js stores difficulty as enum ["beginner", "intermediate", "advanced"].
// Also accepts "easy" | "medium" | "hard" or numeric 0..1. Missing/unknown -> 0.5.
const DIFFICULTY_MAP = {
  beginner: 0.25,
  easy: 0.25,
  intermediate: 0.5,
  medium: 0.5,
  advanced: 0.85,
  hard: 0.85,
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round4(value) {
  return Math.round(value * 10000) / 10000;
}

export function difficultyToNumber(difficulty) {
  if (typeof difficulty === "number" && Number.isFinite(difficulty)) {
    return clamp(difficulty, 0, 1);
  }
  if (typeof difficulty === "string") {
    const key = difficulty.trim().toLowerCase();
    if (key in DIFFICULTY_MAP) return DIFFICULTY_MAP[key];
  }
  return 0.5;
}

function getRawEntry(masteryById, nodeId) {
  if (!masteryById || !nodeId) return null;
  if (masteryById instanceof Map) return masteryById.get(nodeId) ?? null;
  return masteryById[nodeId] ?? null;
}

function normalizeEntry(raw) {
  if (!raw || typeof raw !== "object") {
    return {
      mEff: null,
      c: 0,
      state: "not_assessed",
      assessmentCount: 0,
      lastActivity: null,
      exposedOnly: false,
      decayed: false,
      wasUnderstood: false,
    };
  }
  const mVal = Number.isFinite(raw.mEff) ? raw.mEff : Number.isFinite(raw.m) ? raw.m : null;
  const cVal = Number.isFinite(raw.c) ? clamp(raw.c, 0, 1) : 0;
  const assessmentCount = Number.isFinite(raw.assessmentCount)
    ? Math.max(0, Math.floor(raw.assessmentCount))
    : 0;
  const exposedOnly = Boolean(raw.exposedOnly) || (assessmentCount === 0 && (mVal !== null || Boolean(raw.lastActivity)));
  const peakM = Number.isFinite(raw.peakM) ? raw.peakM : null;
  const decayed =
    Boolean(raw.decayed) ||
    (peakM !== null && mVal !== null && peakM >= READY_LEVEL && mVal < READY_LEVEL);
  const wasUnderstood = Boolean(raw.wasUnderstood) || (peakM !== null && peakM >= READY_LEVEL && assessmentCount >= 1);

  return {
    mEff: mVal,
    c: cVal,
    state: raw.state || "not_assessed",
    assessmentCount,
    lastActivity: raw.lastActivity ?? null,
    exposedOnly,
    decayed,
    wasUnderstood,
  };
}

/**
 * A concept is understood ONLY when M_eff >= READY_LEVEL AND assessmentCount >= 1.
 * Behaviour-only evidence NEVER counts as understood.
 */
export function understood(entry) {
  if (!entry || typeof entry !== "object") return false;
  const mEff = Number.isFinite(entry.mEff) ? entry.mEff : Number.isFinite(entry.m) ? entry.m : null;
  const assessmentCount = Number.isFinite(entry.assessmentCount) ? entry.assessmentCount : 0;
  return mEff !== null && mEff >= READY_LEVEL && assessmentCount >= 1;
}

function isMastered(entry) {
  if (!entry) return false;
  return understood(entry) && entry.mEff >= MASTERED_LEVEL && entry.c >= MASTERED_C;
}

function computeChildrenByParent(nodes) {
  const map = new Map();
  for (const node of nodes) {
    if (!node.parentId) continue;
    if (!map.has(node.parentId)) map.set(node.parentId, []);
    map.get(node.parentId).push(node.id);
  }
  return map;
}

/**
 * Computes effective learner state map (with roll-up for parent nodes that have children:
 * mean of assessed children, null if none assessed). Does not mutate inputs.
 */
function buildEffectiveStateMap(graph, masteryById) {
  const childrenByParent = computeChildrenByParent(graph.nodes);
  const rawMap = new Map();
  for (const id of graph.nodeIds) {
    rawMap.set(id, normalizeEntry(getRawEntry(masteryById, id)));
  }

  const effectiveMap = new Map();
  for (const node of graph.nodes) {
    const childIds = childrenByParent.get(node.id) || [];
    if (childIds.length === 0) {
      effectiveMap.set(node.id, rawMap.get(node.id));
      continue;
    }

    const assessedChildren = childIds
      .map((cid) => rawMap.get(cid))
      .filter((e) => e && e.assessmentCount >= 1 && e.mEff !== null);

    if (assessedChildren.length > 0) {
      const meanM =
        assessedChildren.reduce((sum, e) => sum + e.mEff, 0) / assessedChildren.length;
      const meanC =
        assessedChildren.reduce((sum, e) => sum + e.c, 0) / assessedChildren.length;
      const totalAssessments = assessedChildren.reduce(
        (sum, e) => sum + e.assessmentCount,
        0
      );
      effectiveMap.set(node.id, {
        mEff: meanM,
        c: meanC,
        state: rawMap.get(node.id).state,
        assessmentCount: totalAssessments,
        lastActivity: rawMap.get(node.id).lastActivity,
        exposedOnly: false,
        decayed: assessedChildren.some((e) => e.decayed),
        wasUnderstood: assessedChildren.some((e) => e.wasUnderstood),
      });
    } else {
      const self = rawMap.get(node.id);
      effectiveMap.set(node.id, self);
    }
  }

  return effectiveMap;
}

function getHardEdgesOf(acyclicGraph, nodeId) {
  return acyclicGraph.edges.filter((e) => e.to === nodeId && (e.strength ?? "hard") === "hard");
}

function getSoftEdgesOf(acyclicGraph, nodeId) {
  return acyclicGraph.edges.filter((e) => e.to === nodeId && e.strength === "soft");
}

function getAllPrereqEdgesOf(acyclicGraph, nodeId) {
  return acyclicGraph.edges.filter((e) => e.to === nodeId);
}

/**
 * Classifies every node into one of:
 * "mastered" | "solid" | "frontier" | "blocked" | "beyond".
 * Soft edges do not block. Rejected edges are already excluded by buildPrerequisiteGraph.
 */
export function classifyZones(graphInput, masteryById = {}) {
  const baseGraph = graphInput?.prereqsOf ? graphInput : buildPrerequisiteGraph(graphInput);
  const { acyclicGraph, warnings } = detectCycles(baseGraph);
  const effectiveMap = buildEffectiveStateMap(acyclicGraph, masteryById);
  const order = topologicalOrder(acyclicGraph);

  const zones = {};
  const counts = {
    mastered: 0,
    solid: 0,
    frontier: 0,
    blocked: 0,
    beyond: 0,
  };

  let anyAssessed = false;
  for (const id of acyclicGraph.nodeIds) {
    const entry = effectiveMap.get(id);
    if (entry && entry.assessmentCount >= 1) {
      anyAssessed = true;
      break;
    }
  }

  for (const id of order) {
    const entry = effectiveMap.get(id);
    if (isMastered(entry)) {
      zones[id] = "mastered";
    } else if (understood(entry)) {
      zones[id] = "solid";
    } else {
      const hardEdges = getHardEdgesOf(acyclicGraph, id);
      const unmetHard = hardEdges.filter((edge) => !understood(effectiveMap.get(edge.from)));

      if (unmetHard.length === 0) {
        zones[id] = "frontier";
      } else {
        const allUnmetAreReadyOrDecayed = unmetHard.every((edge) => {
          const pz = zones[edge.from];
          const pe = effectiveMap.get(edge.from);
          return pz === "frontier" || Boolean(pe?.decayed);
        });
        zones[id] = allUnmetAreReadyOrDecayed ? "blocked" : "beyond";
      }
    }
    counts[zones[id]] += 1;
  }

  const coldStart = !anyAssessed;
  const nonRootIds = acyclicGraph.nodes
    .filter((n) => n.parentId !== null && n.level !== 0)
    .map((n) => n.id);
  const allMasteredIds = nonRootIds.length > 0 ? nonRootIds : acyclicGraph.nodeIds;
  const suggestExpand =
    allMasteredIds.length > 0 && allMasteredIds.every((id) => zones[id] === "mastered");

  const bEdges = boundaryEdges(acyclicGraph, (id) => understood(effectiveMap.get(id)));

  return {
    graph: acyclicGraph,
    effectiveMap,
    zones,
    counts,
    boundaryEdges: bEdges,
    warnings,
    coldStart,
    suggestExpand,
    configVersion: CONFIG_VERSION,
  };
}

function computeZpdBand(nodeDifficulty, recentLevel) {
  const delta = nodeDifficulty - recentLevel;
  if (delta <= ZPD_COMFORTABLE_MAX_DELTA) return "comfortable";
  if (delta <= ZPD_STRETCH_MAX_DELTA) return "stretch";
  return "too_hard";
}

/**
 * Scores a single candidate node deterministically.
 * Returns individual weighted parts summing exactly to `total` (before optional soft penalty).
 */
export function score(candidateNode, context = {}) {
  const entry = normalizeEntry(context.entry);
  const prereqEntries = Array.isArray(context.prereqEntries) ? context.prereqEntries : [];
  const hasUnmetSoft = Boolean(context.hasUnmetSoft);
  const recentLevel = Number.isFinite(context.recentLevel)
    ? clamp(context.recentLevel, 0, 1)
    : 0.5;

  const noEvidence = entry.mEff === null;
  const gap = noEvidence ? 1 : clamp(1 - entry.mEff / 100, 0, 1);

  let goal = GOAL_BASE;
  if (context.isSaved) goal += GOAL_SAVED_BOOST;
  if (context.parentRecentlyOpened) goal += GOAL_PARENT_OPEN_BOOST;
  if (context.recentlyOpened) goal += GOAL_RECENT_OPEN_BOOST;
  goal = clamp(goal, 0, 1);

  const nodeDifficulty = difficultyToNumber(candidateNode?.difficulty);
  const targetDifficulty = clamp(recentLevel + ZPD_STRETCH, 0, 1);
  const fit = clamp(1 - Math.abs(nodeDifficulty - targetDifficulty), 0, 1);

  const evidence =
    prereqEntries.length === 0
      ? 1
      : clamp(
          prereqEntries.reduce((sum, pe) => sum + (Number.isFinite(pe?.c) ? pe.c : 0), 0) /
            prereqEntries.length,
          0,
          1
        );

  const weightedGap = round4(W_GAP * gap);
  const weightedGoal = round4(W_GOAL * goal);
  const weightedFit = round4(W_FIT * fit);
  const weightedEvidence = round4(W_EVIDENCE * evidence);
  const softPenalty = hasUnmetSoft ? round4(SOFT_UNMET_PENALTY) : 0;

  const rawTotal = round4(weightedGap + weightedGoal + weightedFit + weightedEvidence);
  const total = round4(clamp(rawTotal - softPenalty, 0, 1));

  return {
    total,
    rawTotal,
    parts: {
      gap: weightedGap,
      goal: weightedGoal,
      fit: weightedFit,
      evidence: weightedEvidence,
      softPenalty,
    },
    factors: {
      gap: round4(gap),
      goal: round4(goal),
      fit: round4(fit),
      evidence: round4(evidence),
      nodeDifficulty: round4(nodeDifficulty),
      targetDifficulty: round4(targetDifficulty),
    },
    noEvidence,
    zpdBand: computeZpdBand(nodeDifficulty, recentLevel),
  };
}

function buildFlagsAndResource(node, acyclicGraph, effectiveMap, scored) {
  const entry = effectiveMap.get(node.id);
  const prereqEdges = getAllPrereqEdgesOf(acyclicGraph, node.id);
  const prereqEntries = prereqEdges.map((e) => effectiveMap.get(e.from));

  const needsVerification = prereqEntries.some(
    (pe) => understood(pe) && pe.c < VERIFY_C
  );
  const exposedNotAssessed = Boolean(entry?.exposedOnly && entry.assessmentCount === 0);
  const decayedPrerequisite = prereqEntries.some((pe) => Boolean(pe?.decayed));
  const aiSuggestedEdge = prereqEdges.some(
    (e) => (e.method ?? "llm_generated") === "llm_generated" && (e.status ?? "proposed") === "proposed"
  );
  const reviewedEdge = prereqEdges.some((e) => e.status === "accepted");

  let recommendedResource = "concepts";
  if (exposedNotAssessed) {
    recommendedResource = "mcq";
  } else if (scored.noEvidence) {
    recommendedResource = "concepts";
  } else if (scored.zpdBand === "stretch") {
    recommendedResource = "concepts then video";
  } else if (entry.assessmentCount >= 1 && entry.mEff < MASTERED_LEVEL) {
    recommendedResource = "mcq";
  }

  return {
    flags: {
      needsVerification,
      exposedNotAssessed,
      decayedPrerequisite,
      aiSuggestedEdge,
      reviewedEdge,
      noEvidence: scored.noEvidence,
      zpdBand: scored.zpdBand,
    },
    recommendedResource,
  };
}

/**
 * Deterministic template explanation naming understood prerequisites with their M,
 * gap, difficulty fit, and any flags. No LLM calls.
 */
export function explain(item) {
  if (!item) return "";
  const parts = [];
  const prereqs = Array.isArray(item.understoodPrerequisites)
    ? item.understoodPrerequisites
    : [];

  if (prereqs.length > 0) {
    const names = prereqs.map((p) => `${p.title} (${Math.round(p.mEff)})`);
    parts.push(`${names.join(" and ")} ${prereqs.length === 1 ? "is" : "are"} solid.`);
  } else {
    parts.push(`${item.title} has no unmet prerequisites.`);
  }

  const gapPct =
    item.mEff === null || item.mEff === undefined
      ? 100
      : Math.round(clamp(100 - item.mEff, 0, 100));
  const band = item.flags?.zpdBand || "stretch";
  const reasonPrefix = item.reason ? `${item.reason}: ` : "";

  parts.push(
    `${item.title} is next: ${reasonPrefix}prerequisites ready, gap ${gapPct}, ${band.replace("_", " ")} difficulty.`
  );

  const flagNotes = [];
  if (item.flags?.noEvidence) flagNotes.push("no assessment evidence yet");
  if (item.flags?.exposedNotAssessed) flagNotes.push("exposed but unverified");
  if (item.flags?.needsVerification) flagNotes.push("prerequisite confidence is low");
  if (item.flags?.decayedPrerequisite) flagNotes.push("a prerequisite has decayed");
  if (item.flags?.aiSuggestedEdge) flagNotes.push("AI-suggested prerequisite");
  if (item.flags?.reviewedEdge && !item.flags?.aiSuggestedEdge) flagNotes.push("reviewed prerequisite");

  if (flagNotes.length > 0) {
    parts.push(`Flags: ${flagNotes.join(", ")}.`);
  }

  return parts.join(" ");
}

function findWeakestEligiblePrereq(acyclicGraph, effectiveMap, zones, targetId) {
  const unmet = unmetAncestorsInOrder(acyclicGraph, targetId, (id) =>
    understood(effectiveMap.get(id))
  );
  const eligible = unmet.filter((id) => zones[id] === "frontier" || zones[id] === "solid");
  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    const ma = effectiveMap.get(a)?.mEff ?? 0;
    const mb = effectiveMap.get(b)?.mEff ?? 0;
    if (ma !== mb) return ma - mb;
    return a.localeCompare(b);
  });
  return eligible[0];
}

/**
 * Ranks eligible non-mastered concepts (frontier + solid).
 * Blocked concepts are never recommended directly; instead their weakest eligible
 * unmet prerequisite is surfaced with reason "prerequisite of <targetTitle>".
 */
export function rank(graphInput, masteryById = {}, context = {}) {
  const limit = Number.isFinite(context.limit) && context.limit > 0
    ? Math.floor(context.limit)
    : DEFAULT_LIMIT;
  const savedSet =
    context.savedNodeIds instanceof Set
      ? context.savedNodeIds
      : new Set(context.savedNodeIds || []);
  const recentSet =
    context.recentlyOpenedNodeIds instanceof Set
      ? context.recentlyOpenedNodeIds
      : new Set(context.recentlyOpenedNodeIds || []);
  const recentLevel = Number.isFinite(context.recentLevel) ? context.recentLevel : 0.5;

  const classified = classifyZones(graphInput, masteryById);
  const { graph: acyclicGraph, effectiveMap, zones, counts, warnings, coldStart, suggestExpand } =
    classified;

  if (suggestExpand) {
    return {
      items: [],
      coldStart: false,
      suggestExpand: true,
      hint: null,
      counts,
      warnings,
      configVersion: CONFIG_VERSION,
    };
  }

  // Track blocked targets whose weakest eligible prerequisite should be promoted.
  const prereqOfReason = new Map();
  for (const node of acyclicGraph.nodes) {
    const z = zones[node.id];
    if (z !== "blocked" && z !== "beyond") continue;
    const weakest = findWeakestEligiblePrereq(acyclicGraph, effectiveMap, zones, node.id);
    if (weakest && !prereqOfReason.has(weakest)) {
      prereqOfReason.set(weakest, `prerequisite of ${node.title}`);
    }
  }

  const eligibleNodes = acyclicGraph.nodes.filter((node) => {
    const z = zones[node.id];
    if (z !== "frontier" && z !== "solid") return false;
    // Skip root node if there are non-root eligible nodes
    if ((node.level === 0 || node.parentId === null) && acyclicGraph.nodes.length > 1) {
      return false;
    }
    return true;
  });

  const scoredItems = eligibleNodes.map((node) => {
    const entry = effectiveMap.get(node.id);
    const prereqEdges = getAllPrereqEdgesOf(acyclicGraph, node.id);
    const prereqEntries = prereqEdges.map((e) => effectiveMap.get(e.from));
    const softEdges = getSoftEdgesOf(acyclicGraph, node.id);
    const hasUnmetSoft = softEdges.some((e) => !understood(effectiveMap.get(e.from)));

    const scored = score(node, {
      entry,
      prereqEntries,
      hasUnmetSoft,
      isSaved: savedSet.has(node.id),
      parentRecentlyOpened: Boolean(node.parentId && recentSet.has(node.parentId)),
      recentlyOpened: recentSet.has(node.id),
      recentLevel,
    });

    const { flags, recommendedResource } = buildFlagsAndResource(
      node,
      acyclicGraph,
      effectiveMap,
      scored
    );

    const understoodPrerequisites = prereqEdges
      .filter((e) => understood(effectiveMap.get(e.from)))
      .map((e) => ({
        nodeId: e.from,
        title: acyclicGraph.nodeMap.get(e.from)?.title || e.from,
        mEff: effectiveMap.get(e.from)?.mEff ?? null,
      }));

    const reason =
      prereqOfReason.get(node.id) ||
      (coldStart ? "entry point" : zones[node.id] === "frontier" ? "frontier concept" : "strengthen concept");

    const item = {
      nodeId: node.id,
      title: node.title,
      zone: zones[node.id],
      mEff: entry.mEff,
      c: entry.c,
      score: scored.total,
      rawTotal: scored.rawTotal,
      parts: scored.parts,
      factors: scored.factors,
      reason,
      flags,
      recommendedResource,
      understoodPrerequisites,
      explanation: "",
    };
    item.explanation = explain(item);
    return item;
  });

  scoredItems.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aFrontier = a.zone === "frontier" ? 0 : 1;
    const bFrontier = b.zone === "frontier" ? 0 : 1;
    if (aFrontier !== bFrontier) return aFrontier - bFrontier;
    const titleCmp = String(a.title).toLowerCase().localeCompare(String(b.title).toLowerCase());
    if (titleCmp !== 0) return titleCmp;
    return a.nodeId.localeCompare(b.nodeId);
  });

  const limited = scoredItems.slice(0, limit).map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));

  return {
    items: limited,
    coldStart,
    suggestExpand: false,
    hint: coldStart ? "take a quiz to personalize" : null,
    counts,
    warnings,
    configVersion: CONFIG_VERSION,
  };
}

/**
 * Plans an ordered learning path to targetId: unmet ancestors first, then targetId.
 * Marks steps that can be studied in parallel (same wave).
 */
export function planPath(graphInput, masteryById = {}, targetId) {
  const baseGraph = graphInput?.prereqsOf ? graphInput : buildPrerequisiteGraph(graphInput);
  const { acyclicGraph, warnings } = detectCycles(baseGraph);
  if (!acyclicGraph.nodeMap.has(targetId)) {
    return {
      targetId,
      steps: [],
      warnings: [...warnings, `Unknown target node "${targetId}".`],
      configVersion: CONFIG_VERSION,
    };
  }

  const effectiveMap = buildEffectiveStateMap(acyclicGraph, masteryById);
  const unmet = unmetAncestorsInOrder(acyclicGraph, targetId, (id) =>
    understood(effectiveMap.get(id))
  );
  const targetIncluded = [...unmet, targetId];
  const pendingSet = new Set(targetIncluded);

  // Assign waves for parallelizability
  const remaining = new Set(targetIncluded);
  const waves = [];
  let guard = targetIncluded.length + 1;

  while (remaining.size > 0 && guard-- > 0) {
    const wave = [];
    for (const id of remaining) {
      const prereqsInRemaining = (acyclicGraph.prereqsOf.get(id) || []).filter(
        (pid) => pendingSet.has(pid) && remaining.has(pid)
      );
      if (prereqsInRemaining.length === 0) {
        wave.push(id);
      }
    }
    if (wave.length === 0) break;
    wave.sort();
    waves.push(wave);
    for (const id of wave) remaining.delete(id);
  }

  const steps = [];
  waves.forEach((wave, waveIdx) => {
    const parallelizable = wave.length > 1;
    for (const id of wave) {
      const node = acyclicGraph.nodeMap.get(id);
      const entry = effectiveMap.get(id);
      steps.push({
        nodeId: id,
        title: node?.title || id,
        wave: waveIdx + 1,
        parallelizable,
        isTarget: id === targetId,
        mEff: entry?.mEff ?? null,
        understood: understood(entry),
      });
    }
  });

  return {
    targetId,
    steps,
    warnings,
    configVersion: CONFIG_VERSION,
  };
}
