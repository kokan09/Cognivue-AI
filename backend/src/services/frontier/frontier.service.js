import mongoose from "mongoose";
import KnowledgeGraph from "../../models/KnowledgeGraph.js";
import ConceptMastery from "../../models/ConceptMastery.model.js";
import AssessmentAttempt from "../../models/AssessmentAttempt.model.js";
import SavedItem from "../../models/SavedItem.model.js";
import BehaviorEvent from "../../models/BehaviorEvent.model.js";
import FrontierRecommendation from "../../models/FrontierRecommendation.model.js";
import { classify, confidence, decay } from "../mastery/mastery.math.js";
import {
  CONFIG_VERSION,
  DEFAULT_LIMIT,
  FOLLOW_WINDOW_MS,
  FRONTIER_LEARNER_MODEL,
  GOAL_RECENT_DAYS,
  LOG_THROTTLE_MS,
  READY_LEVEL,
  RECENT_ASSESSMENTS,
} from "./frontier.config.js";
import { getBktLearnerState } from "./bkt.service.js";
import {
  classifyZones,
  difficultyToNumber,
  explain,
  planPath,
  rank,
  score,
  understood,
} from "./frontier.engine.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toObjectId(userId) {
  if (!userId) return userId;
  if (userId instanceof mongoose.Types.ObjectId) return userId;
  if (mongoose.Types.ObjectId.isValid(userId)) {
    return new mongoose.Types.ObjectId(userId);
  }
  return userId;
}

function normalizeTopicKey(topic) {
  return String(topic ?? "").trim().toLowerCase();
}

function normalizeMode(mode) {
  return mode === "academic" ? "academic" : "general";
}

function normalizeScope(scope) {
  const valid = new Set(["subject", "unit", "chapter", "concept"]);
  return valid.has(scope) ? scope : "subject";
}

/**
 * Single adapter function between the frontier engine and the learner model.
 * Reads ConceptMastery (decayed on read, NEVER saved) and AssessmentAttempt counts.
 * Returns { [conceptId]: { mEff, c, state, assessmentCount, lastActivity, peakM, exposedOnly, decayed, wasUnderstood } }.
 */
export async function getLearnerState(userId, topicKey, options = {}) {
  const model = options.learnerModel || FRONTIER_LEARNER_MODEL;
  if (model === "bkt") {
    return getBktLearnerState(userId, topicKey, options);
  }
  const ownerId = toObjectId(userId);
  const cleanTopicKey = normalizeTopicKey(topicKey);
  const now = options.now ? new Date(options.now) : new Date();
  const deps = options.deps || {};
  const MasteryModel = deps.ConceptMastery || ConceptMastery;
  const AttemptModel = deps.AssessmentAttempt || AssessmentAttempt;

  const [masteryDocs, attemptDocs] = await Promise.all([
    MasteryModel.find({ userId: ownerId, topicKey: cleanTopicKey }).lean(),
    AttemptModel.find({ userId: ownerId, topicKey: cleanTopicKey })
      .select("conceptId nodeId attemptedAt")
      .lean(),
  ]);

  const attemptCountByConcept = new Map();
  for (const att of attemptDocs || []) {
    const cid = att?.conceptId || (att?.nodeId ? `${cleanTopicKey}::${att.nodeId}` : null);
    if (!cid) continue;
    attemptCountByConcept.set(cid, (attemptCountByConcept.get(cid) || 0) + 1);
  }

  const stateByConceptId = {};
  for (const doc of masteryDocs || []) {
    const decayed = decay(doc.m, doc.E, doc.peakM, doc.lastActivity, now);
    const c = confidence(decayed.E);
    const state = classify(decayed.m, c, decayed.E);
    const assessmentCount = attemptCountByConcept.get(doc.conceptId) || 0;
    const peakM = Number.isFinite(doc.peakM) ? doc.peakM : null;
    const mEff = decayed.m;
    const isDecayed =
      peakM !== null && Number.isFinite(mEff) && peakM >= READY_LEVEL && mEff < READY_LEVEL;
    const exposedOnly =
      assessmentCount === 0 && (Number.isFinite(mEff) || Boolean(doc.lastActivity));

    stateByConceptId[doc.conceptId] = {
      mEff,
      c,
      state,
      assessmentCount,
      lastActivity: doc.lastActivity ?? null,
      peakM,
      exposedOnly,
      decayed: isDecayed,
      wasUnderstood: peakM !== null && peakM >= READY_LEVEL && assessmentCount >= 1,
    };
  }

  // Also include concepts with attempts but no mastery doc yet
  for (const [cid, count] of attemptCountByConcept.entries()) {
    if (!stateByConceptId[cid]) {
      stateByConceptId[cid] = {
        mEff: null,
        c: 0,
        state: "not_assessed",
        assessmentCount: count,
        lastActivity: null,
        peakM: null,
        exposedOnly: false,
        decayed: false,
        wasUnderstood: false,
      };
    }
  }

  return stateByConceptId;
}

function toNodeIdMap(stateByConceptId, topicKey) {
  const prefix = `${topicKey}::`;
  const byNodeId = {};
  for (const [conceptId, entry] of Object.entries(stateByConceptId || {})) {
    const nodeId = conceptId.startsWith(prefix) ? conceptId.slice(prefix.length) : conceptId;
    byNodeId[nodeId] = entry;
  }
  return byNodeId;
}

async function loadGraph(topic, mode, scope, deps = {}) {
  const GraphModel = deps.KnowledgeGraph || KnowledgeGraph;
  const topicRegex = new RegExp(`^${escapeRegex(String(topic ?? "").trim())}$`, "i");

  const exact = await GraphModel.findOne({
    rootTopic: topicRegex,
    mode,
    scope,
  }).lean();
  if (exact) return exact;

  if (mode === "general" && scope === "subject") {
    return GraphModel.findOne({
      rootTopic: topicRegex,
      $or: [{ mode: { $exists: false } }, { mode: null }],
    }).lean();
  }

  return null;
}

async function loadGoalContext(userId, topic, topicKey, graphNodes, deps = {}, now = new Date()) {
  const ownerId = toObjectId(userId);
  const SavedModel = deps.SavedItem || SavedItem;
  const EventModel = deps.BehaviorEvent || BehaviorEvent;
  const topicRegex = new RegExp(`^${escapeRegex(String(topic ?? "").trim())}$`, "i");
  const since = new Date(now.getTime() - GOAL_RECENT_DAYS * MS_PER_DAY);

  const [savedDocs, recentOpenDocs] = await Promise.all([
    SavedModel.find({ userId: ownerId, topic: topicRegex }).select("nodeId").lean(),
    EventModel.find({
      userId: ownerId,
      topic: topicRegex,
      type: "concept_open",
      createdAt: { $gte: since },
    })
      .select("nodeId createdAt")
      .lean(),
  ]);

  const savedNodeIds = new Set(
    (savedDocs || []).map((d) => d?.nodeId).filter(Boolean)
  );
  const recentlyOpenedNodeIds = new Set(
    (recentOpenDocs || []).map((d) => d?.nodeId).filter(Boolean)
  );

  // Estimate recentLevel from node difficulties of the last RECENT_ASSESSMENTS opened nodes
  const recentSorted = [...(recentOpenDocs || [])]
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    .slice(0, RECENT_ASSESSMENTS);
  const nodeMap = new Map((graphNodes || []).map((n) => [n.id, n]));
  const diffs = recentSorted
    .map((ev) => nodeMap.get(ev.nodeId))
    .filter(Boolean)
    .map((n) => difficultyToNumber(n.difficulty));
  const recentLevel =
    diffs.length > 0 ? diffs.reduce((s, d) => s + d, 0) / diffs.length : 0.5;

  return { savedNodeIds, recentlyOpenedNodeIds, recentLevel, topicKey };
}

export async function getFrontierMap(userId, topic, options = {}) {
  const mode = normalizeMode(options.mode);
  const scope = normalizeScope(options.scope);
  const topicKey = normalizeTopicKey(topic);
  const deps = options.deps || {};
  const now = options.now ? new Date(options.now) : new Date();

  const graph = await loadGraph(topic, mode, scope, deps);
  if (!graph || !Array.isArray(graph.nodes) || graph.nodes.length === 0) {
    return {
      topicKey,
      mode,
      scope,
      nodes: [],
      boundaryEdges: [],
      counts: { mastered: 0, solid: 0, frontier: 0, blocked: 0, beyond: 0 },
      warnings: [],
      coldStart: true,
      suggestExpand: false,
      configVersion: CONFIG_VERSION,
    };
  }

  const stateByConceptId = await getLearnerState(userId, topicKey, { now, deps });
  const masteryById = toNodeIdMap(stateByConceptId, topicKey);
  const classified = classifyZones(graph, masteryById);

  const nodes = classified.graph.nodes.map((node) => {
    const entry = classified.effectiveMap.get(node.id);
    const prereqEdges = classified.graph.edges.filter((e) => e.to === node.id);
    const prereqEntries = prereqEdges.map((e) => classified.effectiveMap.get(e.from));

    return {
      nodeId: node.id,
      title: node.title,
      level: node.level,
      parentId: node.parentId,
      difficulty: node.difficulty ?? null,
      zone: classified.zones[node.id],
      mEff: entry?.mEff ?? null,
      c: entry?.c ?? 0,
      state: entry?.state ?? "not_assessed",
      assessmentCount: entry?.assessmentCount ?? 0,
      flags: {
        exposedNotAssessed: Boolean(entry?.exposedOnly && entry.assessmentCount === 0),
        decayed: Boolean(entry?.decayed),
        noEvidence: (entry?.mEff ?? null) === null,
        aiSuggestedEdge: prereqEdges.some(
          (e) =>
            (e.method ?? "llm_generated") === "llm_generated" &&
            (e.status ?? "proposed") === "proposed"
        ),
        decayedPrerequisite: prereqEntries.some((pe) => Boolean(pe?.decayed)),
      },
    };
  });

  return {
    topicKey,
    mode,
    scope,
    nodes,
    boundaryEdges: classified.boundaryEdges,
    counts: classified.counts,
    warnings: classified.warnings,
    coldStart: classified.coldStart,
    suggestExpand: classified.suggestExpand,
    configVersion: CONFIG_VERSION,
  };
}

export async function getFrontierNext(userId, topic, options = {}) {
  const mode = normalizeMode(options.mode);
  const scope = normalizeScope(options.scope);
  const topicKey = normalizeTopicKey(topic);
  const limit = Number.isFinite(Number(options.limit)) && Number(options.limit) > 0
    ? Math.floor(Number(options.limit))
    : DEFAULT_LIMIT;
  const deps = options.deps || {};
  const now = options.now ? new Date(options.now) : new Date();
  const ownerId = toObjectId(userId);

  const graph = await loadGraph(topic, mode, scope, deps);
  if (!graph || !Array.isArray(graph.nodes) || graph.nodes.length === 0) {
    return {
      topicKey,
      mode,
      scope,
      items: [],
      coldStart: true,
      suggestExpand: false,
      hint: "take a quiz to personalize",
      counts: { mastered: 0, solid: 0, frontier: 0, blocked: 0, beyond: 0 },
      warnings: [],
      configVersion: CONFIG_VERSION,
    };
  }

  const [stateByConceptId, goalContext] = await Promise.all([
    getLearnerState(userId, topicKey, { now, deps }),
    loadGoalContext(userId, topic, topicKey, graph.nodes, deps, now),
  ]);
  const masteryById = toNodeIdMap(stateByConceptId, topicKey);

  const result = rank(graph, masteryById, {
    limit,
    savedNodeIds: goalContext.savedNodeIds,
    recentlyOpenedNodeIds: goalContext.recentlyOpenedNodeIds,
    recentLevel: goalContext.recentLevel,
  });

  // Throttled evaluation log: at most one row per user/topic per 10 minutes
  try {
    const RecModel = deps.FrontierRecommendation || FrontierRecommendation;
    const cutoff = new Date(now.getTime() - LOG_THROTTLE_MS);
    const recentLog = await RecModel.findOne({
      userId: ownerId,
      topicKey,
      generatedAt: { $gte: cutoff },
    }).lean();

    if (!recentLog && result.items.length > 0) {
      await RecModel.create({
        userId: ownerId,
        topicKey,
        mode,
        scope,
        configVersion: CONFIG_VERSION,
        generatedAt: now,
        items: result.items.map((item) => ({
          nodeId: item.nodeId,
          zone: item.zone,
          rank: item.rank,
          score: item.score,
          parts: item.parts,
          reason: item.reason,
        })),
      });
    }
  } catch (logErr) {
    console.warn("FrontierRecommendation log warning:", logErr?.message);
  }

  return {
    topicKey,
    mode,
    scope,
    ...result,
  };
}

export async function getFrontierPath(userId, topic, targetNodeId, options = {}) {
  const mode = normalizeMode(options.mode);
  const scope = normalizeScope(options.scope);
  const topicKey = normalizeTopicKey(topic);
  const deps = options.deps || {};
  const now = options.now ? new Date(options.now) : new Date();

  const graph = await loadGraph(topic, mode, scope, deps);
  if (!graph || !Array.isArray(graph.nodes) || graph.nodes.length === 0) {
    return {
      topicKey,
      targetId: targetNodeId,
      steps: [],
      warnings: [],
      configVersion: CONFIG_VERSION,
    };
  }

  const stateByConceptId = await getLearnerState(userId, topicKey, { now, deps });
  const masteryById = toNodeIdMap(stateByConceptId, topicKey);

  return {
    topicKey,
    ...planPath(graph, masteryById, targetNodeId),
  };
}

export async function getFrontierExplain(userId, topic, nodeId, options = {}) {
  const mode = normalizeMode(options.mode);
  const scope = normalizeScope(options.scope);
  const topicKey = normalizeTopicKey(topic);
  const deps = options.deps || {};
  const now = options.now ? new Date(options.now) : new Date();

  const graph = await loadGraph(topic, mode, scope, deps);
  if (!graph || !Array.isArray(graph.nodes) || graph.nodes.length === 0) {
    return null;
  }

  const [stateByConceptId, goalContext] = await Promise.all([
    getLearnerState(userId, topicKey, { now, deps }),
    loadGoalContext(userId, topic, topicKey, graph.nodes, deps, now),
  ]);
  const masteryById = toNodeIdMap(stateByConceptId, topicKey);
  const classified = classifyZones(graph, masteryById);
  const node = classified.graph.nodeMap.get(nodeId);
  if (!node) return null;

  const entry = classified.effectiveMap.get(nodeId);
  const prereqEdges = classified.graph.edges.filter((e) => e.to === nodeId);
  const prereqEntries = prereqEdges.map((e) => classified.effectiveMap.get(e.from));
  const softEdges = prereqEdges.filter((e) => e.strength === "soft");
  const hasUnmetSoft = softEdges.some((e) => !understood(classified.effectiveMap.get(e.from)));

  const scored = score(node, {
    entry,
    prereqEntries,
    hasUnmetSoft,
    isSaved: goalContext.savedNodeIds.has(nodeId),
    parentRecentlyOpened: Boolean(
      node.parentId && goalContext.recentlyOpenedNodeIds.has(node.parentId)
    ),
    recentlyOpened: goalContext.recentlyOpenedNodeIds.has(nodeId),
    recentLevel: goalContext.recentLevel,
  });

  const unmetPrerequisites = prereqEdges
    .filter((e) => !understood(classified.effectiveMap.get(e.from)))
    .map((e) => ({
      nodeId: e.from,
      title: classified.graph.nodeMap.get(e.from)?.title || e.from,
      strength: e.strength ?? "hard",
      mEff: classified.effectiveMap.get(e.from)?.mEff ?? null,
    }));

  const understoodPrerequisites = prereqEdges
    .filter((e) => understood(classified.effectiveMap.get(e.from)))
    .map((e) => ({
      nodeId: e.from,
      title: classified.graph.nodeMap.get(e.from)?.title || e.from,
      mEff: classified.effectiveMap.get(e.from)?.mEff ?? null,
    }));

  const zone = classified.zones[nodeId];
  const flags = {
    exposedNotAssessed: Boolean(entry?.exposedOnly && entry.assessmentCount === 0),
    decayedPrerequisite: prereqEntries.some((pe) => Boolean(pe?.decayed)),
    noEvidence: scored.noEvidence,
    zpdBand: scored.zpdBand,
  };

  const item = {
    nodeId,
    title: node.title,
    zone,
    mEff: entry?.mEff ?? null,
    c: entry?.c ?? 0,
    score: scored.total,
    parts: scored.parts,
    factors: scored.factors,
    reason: unmetPrerequisites.length === 0 ? "prerequisites ready" : "unmet prerequisites",
    unmetPrerequisites,
    understoodPrerequisites,
    flags,
  };
  item.explanation = explain(item);

  return {
    topicKey,
    ...item,
    configVersion: CONFIG_VERSION,
  };
}

/**
 * Fail-safe helper called on concept_open: marks the most recent FrontierRecommendation
 * containing nodeId within the last 24h as followed.
 */
export async function markRecommendationFollowed(userId, topic, nodeId, options = {}) {
  if (!userId || !topic || !nodeId) return false;
  const ownerId = toObjectId(userId);
  const topicKey = normalizeTopicKey(topic);
  const now = options.now ? new Date(options.now) : new Date();
  const cutoff = new Date(now.getTime() - FOLLOW_WINDOW_MS);
  const deps = options.deps || {};
  const RecModel = deps.FrontierRecommendation || FrontierRecommendation;

  const updated = await RecModel.updateOne(
    {
      userId: ownerId,
      topicKey,
      generatedAt: { $gte: cutoff },
      "items.nodeId": nodeId,
    },
    { $addToSet: { followedNodeIds: nodeId } }
  );

  return Boolean(updated?.modifiedCount > 0);
}

/**
 * Owner-scoped 30-day frontier summary (counts only) for /insights.
 */
export async function getFrontierSummary(userId, topic, options = {}) {
  const ownerId = toObjectId(userId);
  const mode = normalizeMode(options.mode);
  const scope = normalizeScope(options.scope);
  const topicKey = normalizeTopicKey(topic);
  const now = options.now ? new Date(options.now) : new Date();
  const since30d = new Date(now.getTime() - 30 * MS_PER_DAY);
  const deps = options.deps || {};
  const RecModel = deps.FrontierRecommendation || FrontierRecommendation;
  const EventModel = deps.BehaviorEvent || BehaviorEvent;

  const [map, next, recDocs, eventDocs] = await Promise.all([
    getFrontierMap(userId, topic, { mode, scope, now, deps }),
    getFrontierNext(userId, topic, { mode, scope, limit: 5, now, deps }),
    RecModel.find({
      userId: ownerId,
      topicKey,
      generatedAt: { $gte: since30d },
    })
      .select("items followedNodeIds")
      .lean(),
    EventModel.find({
      userId: ownerId,
      topic: new RegExp(`^${escapeRegex(String(topic ?? "").trim())}$`, "i"),
      type: { $in: ["frontier_view", "frontier_click", "frontier_dismiss", "frontier_follow"] },
      createdAt: { $gte: since30d },
    })
      .select("type")
      .lean(),
  ]);

  const understoodCount = (map.counts.mastered || 0) + (map.counts.solid || 0);
  const readyCount = map.counts.frontier || 0;

  let shownCount = 0;
  let followedCount = 0;
  for (const r of recDocs || []) {
    shownCount += Array.isArray(r.items) ? r.items.length : 0;
    followedCount += Array.isArray(r.followedNodeIds) ? r.followedNodeIds.length : 0;
  }

  const eventCounts = { frontier_view: 0, frontier_click: 0, frontier_dismiss: 0, frontier_follow: 0 };
  for (const ev of eventDocs || []) {
    if (ev?.type in eventCounts) eventCounts[ev.type] += 1;
  }

  const blockedNodes = map.nodes
    .filter((n) => n.zone === "blocked" || n.zone === "beyond")
    .map((n) => ({
      nodeId: n.nodeId,
      title: n.title,
      zone: n.zone,
      mEff: n.mEff,
    }));

  const needsVerification = next.items
    .filter((i) => i.flags?.needsVerification)
    .map((i) => ({ nodeId: i.nodeId, title: i.title, mEff: i.mEff }));

  return {
    topicKey,
    mode,
    scope,
    counts: map.counts,
    understoodCount,
    readyCount,
    warnings: map.warnings,
    coldStart: map.coldStart,
    suggestExpand: map.suggestExpand,
    recommendations: next.items,
    blockedNodes,
    needsVerification,
    followThrough30d: {
      recommendationsShown: shownCount,
      recommendationsFollowed: followedCount,
      events: eventCounts,
    },
    configVersion: CONFIG_VERSION,
  };
}

/**
 * Admin-only edge review: updates ONLY status, reviewedBy, reviewedAt, and reviewNote
 * on the matching edge in KnowledgeGraph.edges.
 */
export async function reviewEdge(reviewerUserId, payload = {}, options = {}) {
  const { topic, mode = "general", scope = "subject", from, to, status, note = "" } = payload;
  if (!["accepted", "rejected"].includes(status)) {
    const err = new Error("status must be 'accepted' or 'rejected'");
    err.statusCode = 400;
    throw err;
  }
  const deps = options.deps || {};
  const GraphModel = deps.KnowledgeGraph || KnowledgeGraph;
  const graph = await loadGraph(topic, normalizeMode(mode), normalizeScope(scope), deps);
  if (!graph) {
    const err = new Error("Knowledge graph not found for this topic");
    err.statusCode = 404;
    throw err;
  }

  const edges = Array.isArray(graph.edges) ? [...graph.edges] : [];
  const idx = edges.findIndex(
    (e) => e.from === from && e.to === to && (e.relationship === "prerequisite" || !e.relationship)
  );
  if (idx === -1) {
    const err = new Error(`Edge ${from} -> ${to} not found`);
    err.statusCode = 404;
    throw err;
  }

  const reviewedAt = new Date();
  const updatedEdge = {
    ...edges[idx],
    status,
    reviewedBy: toObjectId(reviewerUserId),
    reviewedAt,
    reviewNote: String(note || "").trim(),
  };
  edges[idx] = updatedEdge;

  await GraphModel.updateOne({ _id: graph._id }, { $set: { edges } });
  return updatedEdge;
}

/**
 * Ordinary learner flag: increments flagCount on the edge. NEVER changes status.
 */
export async function flagEdge(_userId, payload = {}, options = {}) {
  const { topic, mode = "general", scope = "subject", from, to } = payload;
  const deps = options.deps || {};
  const GraphModel = deps.KnowledgeGraph || KnowledgeGraph;
  const graph = await loadGraph(topic, normalizeMode(mode), normalizeScope(scope), deps);
  if (!graph) {
    const err = new Error("Knowledge graph not found for this topic");
    err.statusCode = 404;
    throw err;
  }

  const edges = Array.isArray(graph.edges) ? [...graph.edges] : [];
  const idx = edges.findIndex((e) => e.from === from && e.to === to);
  if (idx === -1) {
    const err = new Error(`Edge ${from} -> ${to} not found`);
    err.statusCode = 404;
    throw err;
  }

  const nextFlagCount = (Number(edges[idx].flagCount) || 0) + 1;
  edges[idx] = { ...edges[idx], flagCount: nextFlagCount };

  await GraphModel.updateOne({ _id: graph._id }, { $set: { edges } });
  return { from, to, flagCount: nextFlagCount, status: edges[idx].status ?? "proposed" };
}
