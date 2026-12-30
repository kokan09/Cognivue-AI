import CollectiveActivity from "../../models/CollectiveActivity.model.js";
import CuriosityWave from "../../models/CuriosityWave.model.js";
import KnowledgeGraph from "../../models/KnowledgeGraph.js";
import {
    CORE_WAVE_STATES,
    DEFAULT_SERIES_LIMIT,
    MIN_COHORT_SIZE,
    RELATED_EDGE_TYPES,
    STALE_AFTER_MS,
    SUPPRESSION_MESSAGE,
} from "./collective.config.js";
import { aggregateCollectiveActivity } from "./collective.aggregation.js";
import { evaluateCollectiveWave } from "./waveClassifier.js";

function normalizeTopicKey(topic) {
    return String(topic ?? "").trim().toLowerCase();
}

function escapeRegex(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseConceptId(conceptId) {
    const raw = String(conceptId ?? "").trim();
    const sep = raw.indexOf("::");
    if (sep <= 0 || sep + 2 >= raw.length) {
        const err = new Error("Invalid conceptId format; expected topicKey::nodeId");
        err.statusCode = 400;
        throw err;
    }
    const topicKey = normalizeTopicKey(raw.slice(0, sep));
    const nodeId = raw.slice(sep + 2).trim();
    return { topicKey, nodeId, conceptId: `${topicKey}::${nodeId}` };
}

/**
 * Strips any unexpected fields and guarantees suppressed records never expose
 * exact learner counts, population sizes, or identifiable time-series stats.
 */
export function sanitizeWaveRecord(doc) {
    if (!doc) return null;
    const isSuppressed = Boolean(doc.suppressed || doc.waveState === "SUPPRESSED");

    const base = {
        conceptId: doc.conceptId,
        topicKey: doc.topicKey,
        topic: doc.topic || doc.topicKey,
        nodeId: doc.nodeId,
        nodeTitle: doc.nodeTitle || doc.nodeId,
        bucketType: doc.bucketType || "weekly",
        waveState: isSuppressed ? "SUPPRESSED" : doc.waveState || "INSUFFICIENT_DATA",
        previousState: doc.previousState || null,
        suppressed: isSuppressed,
        isHistoricallyPopular: isSuppressed ? false : Boolean(doc.isHistoricallyPopular),
        detectedAt: isSuppressed ? null : doc.detectedAt || null,
        peakAt: isSuppressed ? null : doc.peakAt || null,
        lastBucket: doc.lastBucket || null,
        lastUpdatedAt: doc.lastUpdatedAt || null,
        reasons: isSuppressed
            ? [SUPPRESSION_MESSAGE]
            : Array.isArray(doc.reasons)
              ? doc.reasons
              : [],
        relatedConcepts: isSuppressed
            ? []
            : Array.isArray(doc.relatedConcepts)
              ? doc.relatedConcepts.map((rc) => ({
                    conceptId: rc.conceptId,
                    topicKey: rc.topicKey,
                    nodeId: rc.nodeId,
                    nodeTitle: rc.nodeTitle || rc.nodeId,
                    relationship: rc.relationship || "related",
                    waveState: rc.waveState || "INSUFFICIENT_DATA",
                    normalizedInterest: rc.normalizedInterest ?? null,
                    growthRate: rc.growthRate ?? null,
                    coGrowing: Boolean(rc.coGrowing),
                }))
              : [],
    };

    if (isSuppressed) {
        return {
            ...base,
            intensity: 0,
            currentInterest: null,
            smoothedActivity: null,
            baseline: null,
            baselineMad: null,
            anomalyScore: null,
            burstScore: 0,
            growthRate: null,
            confidence: 0,
            confidenceLabel: "insufficient",
            uniqueLearners: null,
            activePopulation: null,
            suppressionMessage: SUPPRESSION_MESSAGE,
        };
    }

    return {
        ...base,
        intensity: Number.isFinite(doc.intensity) ? doc.intensity : 0,
        currentInterest: doc.currentInterest ?? null,
        smoothedActivity: doc.smoothedActivity ?? null,
        baseline: doc.baseline ?? null,
        baselineMad: doc.baselineMad ?? null,
        anomalyScore: doc.anomalyScore ?? null,
        burstScore: Number.isFinite(doc.burstScore) ? doc.burstScore : 0,
        growthRate: doc.growthRate ?? null,
        confidence: Number.isFinite(doc.confidence) ? doc.confidence : 0,
        confidenceLabel: doc.confidenceLabel || "insufficient",
        uniqueLearners: doc.uniqueLearners ?? null,
        activePopulation: doc.activePopulation ?? null,
    };
}

/**
 * Pure helper to identify KnowledgeGraph-linked concepts showing simultaneous activity growth.
 * Uses only real relationships present in the graph (edges + sibling parentId links).
 * Reports temporal co-growth, NEVER causal influence.
 */
export function findRelatedCoGrowingConcepts(targetWave, graph, wavesByConceptId) {
    if (!targetWave || !graph || !Array.isArray(graph.nodes) || graph.nodes.length === 0) {
        return [];
    }

    const topicKey = targetWave.topicKey;
    const nodeId = targetWave.nodeId;
    const nodesById = new Map(graph.nodes.map((n) => [n.id, n]));
    const targetNode = nodesById.get(nodeId);
    const relations = new Map(); // relatedNodeId -> relationship label

    // 1. Direct prerequisites array on the target node
    if (Array.isArray(targetNode?.prerequisites)) {
        for (const pid of targetNode.prerequisites) {
            if (pid && pid !== nodeId && nodesById.has(pid)) {
                relations.set(pid, "prerequisite");
            }
        }
    }

    // 2. Direct graph edges in either direction (only existing supported edge types)
    if (Array.isArray(graph.edges)) {
        for (const edge of graph.edges) {
            if (!edge || !RELATED_EDGE_TYPES.has(edge.relationship)) continue;
            if (edge.from === nodeId && edge.to && edge.to !== nodeId && nodesById.has(edge.to)) {
                relations.set(edge.to, edge.relationship);
            } else if (edge.to === nodeId && edge.from && edge.from !== nodeId && nodesById.has(edge.from)) {
                relations.set(edge.from, edge.relationship);
            }
        }
    }

    // 3. Sibling concepts sharing the same Level 1 parent
    if (targetNode?.parentId) {
        for (const other of graph.nodes) {
            if (other.id === nodeId || other.parentId !== targetNode.parentId) continue;
            if (!relations.has(other.id)) {
                relations.set(other.id, "sibling_concept");
            }
        }
    }

    const related = [];
    for (const [relNodeId, relationship] of relations.entries()) {
        const relConceptId = `${topicKey}::${relNodeId}`;
        const relNode = nodesById.get(relNodeId);
        const relWave = wavesByConceptId instanceof Map
            ? wavesByConceptId.get(relConceptId)
            : wavesByConceptId?.[relConceptId];

        if (!relWave || relWave.suppressed) continue;

        const targetGrowing =
            ["EMERGING", "ACCELERATING", "PEAK"].includes(targetWave.waveState) ||
            (Number.isFinite(targetWave.growthRate) && targetWave.growthRate >= 0.2);
        const relGrowing =
            ["EMERGING", "ACCELERATING", "PEAK"].includes(relWave.waveState) ||
            (Number.isFinite(relWave.growthRate) && relWave.growthRate >= 0.2);

        related.push({
            conceptId: relConceptId,
            topicKey,
            nodeId: relNodeId,
            nodeTitle: relWave.nodeTitle || relNode?.title || relNodeId,
            relationship,
            waveState: relWave.waveState,
            normalizedInterest: relWave.currentInterest ?? null,
            growthRate: relWave.growthRate ?? null,
            coGrowing: Boolean(targetGrowing && relGrowing),
        });
    }

    related.sort((a, b) => {
        if (a.coGrowing !== b.coGrowing) return a.coGrowing ? -1 : 1;
        return (b.growthRate ?? -999) - (a.growthRate ?? -999);
    });

    return related.slice(0, 8);
}

/**
 * Runs aggregation + wave classification + related-concept co-growth analysis
 * for a given bucketType ("daily" | "weekly"). Fully idempotent.
 */
export async function recomputeCollectiveWaves(options = {}) {
    const bucketType = options.bucketType === "daily" ? "daily" : "weekly";
    const now = options.now ? new Date(options.now) : new Date();
    const deps = options.deps || {};
    const ActivityModel = deps.CollectiveActivity || CollectiveActivity;
    const WaveModel = deps.CuriosityWave || CuriosityWave;
    const GraphModel = deps.KnowledgeGraph || KnowledgeGraph;

    await aggregateCollectiveActivity({
        bucketType,
        now,
        windowDays: options.windowDays,
        minCohort: options.minCohort,
        minActivePopulation: options.minActivePopulation,
        deps,
    });

    const [allBuckets, existingWaves] = await Promise.all([
        ActivityModel.find({ bucketType }).sort({ bucketStart: 1 }).lean(),
        WaveModel.find({ bucketType }).lean(),
    ]);

    const bucketsByConcept = new Map();
    for (const b of allBuckets) {
        if (!bucketsByConcept.has(b.conceptId)) {
            bucketsByConcept.set(b.conceptId, []);
        }
        bucketsByConcept.get(b.conceptId).push(b);
    }

    const priorByConcept = new Map(existingWaves.map((w) => [w.conceptId, w]));
    const evaluatedByConcept = new Map();
    const topicKeys = new Set();

    for (const [conceptId, buckets] of bucketsByConcept.entries()) {
        const latest = buckets[buckets.length - 1];
        const prior = priorByConcept.get(conceptId) || null;
        topicKeys.add(latest.topicKey);

        const evaluated = evaluateCollectiveWave(buckets, {
            previousState: prior?.waveState || null,
            priorHistory: prior?.history || [],
            detectedAt: prior?.detectedAt || null,
            peakAt: prior?.peakAt || null,
            minCohort: options.minCohort ?? MIN_COHORT_SIZE,
            now,
        });

        evaluatedByConcept.set(conceptId, {
            conceptId,
            topicKey: latest.topicKey,
            topic: latest.topic || latest.topicKey,
            nodeId: latest.nodeId,
            nodeTitle: latest.nodeTitle || latest.nodeId,
            bucketType,
            previousState:
                prior?.waveState && prior.waveState !== evaluated.waveState
                    ? prior.waveState
                    : prior?.previousState || null,
            ...evaluated,
            lastUpdatedAt: now,
        });
    }

    // Load KnowledgeGraphs once per topic for related-concept co-growth analysis
    const graphsByTopic = new Map();
    for (const tk of topicKeys) {
        const graph = await GraphModel.findOne({
            rootTopic: new RegExp(`^${escapeRegex(tk)}$`, "i"),
        }).lean();
        if (graph) graphsByTopic.set(tk, graph);
    }

    const waveOps = [];
    const activityOps = [];

    for (const wave of evaluatedByConcept.values()) {
        const graph = graphsByTopic.get(wave.topicKey) || null;
        const relatedConcepts = wave.suppressed
            ? []
            : findRelatedCoGrowingConcepts(wave, graph, evaluatedByConcept);
        wave.relatedConcepts = relatedConcepts;

        const { series, ...persistable } = wave;
        waveOps.push({
            updateOne: {
                filter: { conceptId: wave.conceptId, bucketType },
                update: { $set: persistable },
                upsert: true,
            },
        });

        // Update latest CollectiveActivity bucket with derived smoothed/baseline/anomaly metrics
        if (wave.lastBucket && !wave.suppressed) {
            activityOps.push({
                updateOne: {
                    filter: {
                        topicKey: wave.topicKey,
                        nodeId: wave.nodeId,
                        bucketType,
                        timeBucket: wave.lastBucket,
                    },
                    update: {
                        $set: {
                            growthRate: wave.growthRate,
                            smoothedActivity: wave.smoothedActivity,
                            baseline: wave.baseline,
                            baselineMad: wave.baselineMad,
                            anomalyScore: wave.anomalyScore,
                            burstIntensity: wave.burstScore,
                        },
                    },
                },
            });
        }
    }

    if (waveOps.length > 0) {
        await WaveModel.bulkWrite(waveOps, { ordered: false });
    }
    if (activityOps.length > 0) {
        await ActivityModel.bulkWrite(activityOps, { ordered: false });
    }

    return {
        updatedWaves: waveOps.length,
        bucketType,
    };
}

async function ensureFreshWaves(bucketType = "weekly", options = {}) {
    const deps = options.deps || {};
    const WaveModel = deps.CuriosityWave || CuriosityWave;
    const now = options.now ? new Date(options.now) : new Date();
    const staleBefore = new Date(now.getTime() - (options.staleAfterMs ?? STALE_AFTER_MS));

    const latestDoc = await WaveModel.findOne({ bucketType })
        .sort({ lastUpdatedAt: -1 })
        .select("lastUpdatedAt")
        .lean();

    if (!latestDoc || !latestDoc.lastUpdatedAt || new Date(latestDoc.lastUpdatedAt) < staleBefore) {
        await recomputeCollectiveWaves({ bucketType, now, deps });
    }
}

export async function getCollectiveOverview({ bucketType = "weekly", topic } = {}, options = {}) {
    const bt = bucketType === "daily" ? "daily" : "weekly";
    const deps = options.deps || {};
    const WaveModel = deps.CuriosityWave || CuriosityWave;

    await ensureFreshWaves(bt, options);

    const query = { bucketType: bt };
    if (topic && String(topic).trim()) {
        query.topicKey = normalizeTopicKey(topic);
    }

    const docs = await WaveModel.find(query).sort({ intensity: -1, lastUpdatedAt: -1 }).lean();
    const waves = docs.map(sanitizeWaveRecord);

    const distribution = {
        EMERGING: 0,
        ACCELERATING: 0,
        PEAK: 0,
        STABILIZING: 0,
        DECLINING: 0,
        STEADY: 0,
        INSUFFICIENT_DATA: 0,
        SUPPRESSED: 0,
    };

    for (const w of waves) {
        distribution[w.waveState] = (distribution[w.waveState] || 0) + 1;
    }

    const visible = waves.filter((w) => !w.suppressed);
    const grouped = {
        EMERGING: visible.filter((w) => w.waveState === "EMERGING"),
        ACCELERATING: visible.filter((w) => w.waveState === "ACCELERATING"),
        PEAK: visible.filter((w) => w.waveState === "PEAK"),
        STABILIZING: visible.filter((w) => w.waveState === "STABILIZING"),
        DECLINING: visible.filter((w) => w.waveState === "DECLINING"),
        STEADY: visible.filter((w) => w.waveState === "STEADY"),
    };

    const topics = [...new Set(waves.map((w) => w.topicKey).filter(Boolean))].sort();

    return {
        bucketType: bt,
        minCohortSize: MIN_COHORT_SIZE,
        suppressionMessage: distribution.SUPPRESSED > 0 ? SUPPRESSION_MESSAGE : null,
        totalConcepts: waves.length,
        visibleConcepts: visible.length,
        suppressedConcepts: distribution.SUPPRESSED,
        distribution,
        grouped,
        topics,
        waves: visible.filter((w) => CORE_WAVE_STATES.includes(w.waveState) || w.waveState === "STEADY"),
    };
}

export async function getTrendingCollectiveWaves(
    { bucketType = "weekly", topic, state, limit = 12 } = {},
    options = {}
) {
    const bt = bucketType === "daily" ? "daily" : "weekly";
    const deps = options.deps || {};
    const WaveModel = deps.CuriosityWave || CuriosityWave;

    await ensureFreshWaves(bt, options);

    const query = {
        bucketType: bt,
        suppressed: false,
    };
    if (topic && String(topic).trim()) {
        query.topicKey = normalizeTopicKey(topic);
    }
    if (state && String(state).trim() && state !== "ALL") {
        query.waveState = String(state).trim().toUpperCase();
    } else {
        query.waveState = { $in: CORE_WAVE_STATES };
    }

    const docs = await WaveModel.find(query)
        .sort({ intensity: -1, anomalyScore: -1 })
        .limit(Math.min(Math.max(Number(limit) || 12, 1), 50))
        .lean();

    return {
        bucketType: bt,
        minCohortSize: MIN_COHORT_SIZE,
        items: docs.map(sanitizeWaveRecord),
    };
}

export async function getCollectiveConceptDetail(conceptIdInput, { bucketType = "weekly" } = {}, options = {}) {
    const parsed = parseConceptId(conceptIdInput);
    const bt = bucketType === "daily" ? "daily" : "weekly";
    const deps = options.deps || {};
    const WaveModel = deps.CuriosityWave || CuriosityWave;
    const ActivityModel = deps.CollectiveActivity || CollectiveActivity;

    await ensureFreshWaves(bt, options);

    const waveDoc = await WaveModel.findOne({
        conceptId: parsed.conceptId,
        bucketType: bt,
    }).lean();

    if (!waveDoc) {
        return null;
    }

    const sanitized = sanitizeWaveRecord(waveDoc);
    if (sanitized.suppressed) {
        return {
            wave: sanitized,
            series: [],
            history: [],
        };
    }

    const rawBuckets = await ActivityModel.find({
        conceptId: parsed.conceptId,
        bucketType: bt,
    })
        .sort({ bucketStart: 1 })
        .limit(DEFAULT_SERIES_LIMIT)
        .lean();

    const series = rawBuckets
        .filter((b) => !b.suppressed)
        .map((b) => ({
            timeBucket: b.timeBucket,
            bucketStart: b.bucketStart,
            uniqueLearners: b.uniqueLearners,
            activePopulation: b.activePopulation,
            normalizedInterest: b.normalizedInterest,
            smoothedActivity: b.smoothedActivity,
            exploratoryActivity: b.exploratoryActivity,
            engagementActivity: b.engagementActivity,
            assessmentActivity: b.assessmentActivity,
            anomalyScore: b.anomalyScore,
            burstIntensity: b.burstIntensity,
        }));

    return {
        wave: sanitized,
        series,
        history: Array.isArray(waveDoc.history) ? waveDoc.history : [],
    };
}

export async function getCollectiveHistory(
    { topic, nodeId, bucketType = "weekly" } = {},
    options = {}
) {
    const bt = bucketType === "daily" ? "daily" : "weekly";
    const deps = options.deps || {};
    const WaveModel = deps.CuriosityWave || CuriosityWave;

    await ensureFreshWaves(bt, options);

    const query = {
        bucketType: bt,
        suppressed: false,
    };
    if (topic && String(topic).trim()) {
        query.topicKey = normalizeTopicKey(topic);
    }
    if (nodeId && String(nodeId).trim()) {
        query.nodeId = String(nodeId).trim();
    }

    const docs = await WaveModel.find(query)
        .select("conceptId topicKey topic nodeId nodeTitle waveState previousState history lastUpdatedAt")
        .sort({ lastUpdatedAt: -1 })
        .lean();

    const transitions = [];
    for (const doc of docs) {
        for (const entry of doc.history || []) {
            transitions.push({
                conceptId: doc.conceptId,
                topicKey: doc.topicKey,
                topic: doc.topic || doc.topicKey,
                nodeId: doc.nodeId,
                nodeTitle: doc.nodeTitle || doc.nodeId,
                ...entry,
            });
        }
    }

    transitions.sort((a, b) => new Date(b.t).getTime() - new Date(a.t).getTime());

    return {
        bucketType: bt,
        transitions: transitions.slice(0, 100),
    };
}

export async function getRelatedCollectiveWaves(
    conceptIdInput,
    { bucketType = "weekly" } = {},
    options = {}
) {
    const detail = await getCollectiveConceptDetail(conceptIdInput, { bucketType }, options);
    if (!detail) return null;

    return {
        conceptId: detail.wave.conceptId,
        topicKey: detail.wave.topicKey,
        nodeId: detail.wave.nodeId,
        nodeTitle: detail.wave.nodeTitle,
        waveState: detail.wave.waveState,
        suppressed: detail.wave.suppressed,
        relatedConcepts: detail.wave.relatedConcepts || [],
        note: "Related concepts represent temporal co-growth within the Knowledge Graph, not causal influence.",
    };
}
