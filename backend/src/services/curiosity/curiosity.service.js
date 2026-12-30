import mongoose from "mongoose";
import BehaviorEvent from "../../models/BehaviorEvent.model.js";
import CuriosityState from "../../models/CuriosityState.model.js";
import { CORE_STATES, MS_PER_DAY, WINDOWS_DAYS } from "./curiosity.config.js";
import { evaluateConceptCuriosity } from "./curiosity.classifier.js";

// Max event lookback for full chronological replay per concept (covers long window + dormancy/resurfacing gaps)
const REPLAY_LOOKBACK_DAYS = 180;
const TOPIC_ROLLUP_NODE_ID = "__topic__";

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

function getLatestEventDate(events = []) {
    let latest = null;
    for (const ev of events) {
        const raw = ev?.clientTs || ev?.createdAt;
        if (!raw) continue;
        const d = raw instanceof Date ? raw : new Date(raw);
        if (Number.isNaN(d.getTime())) continue;
        if (!latest || d.getTime() > latest.getTime()) {
            latest = d;
        }
    }
    return latest;
}

function buildDistribution(records = []) {
    const distribution = {
        INCREASING: 0,
        STABLE: 0,
        DECLINING: 0,
        DORMANT: 0,
        RESURFACING: 0,
        INSUFFICIENT_DATA: 0,
        NO_EVIDENCE: 0,
    };
    for (const rec of records) {
        const key = rec?.state && keyInObj(distribution, rec.state) ? rec.state : "NO_EVIDENCE";
        distribution[key] += 1;
    }
    return distribution;
}

function keyInObj(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Recomputes and persists CuriosityState for one (userId, topic, nodeId) target.
 * Safe to call incrementally after event batches or on-demand for stale caches.
 */
export async function updateConceptCuriosity(userId, topicInput, nodeIdInput, options = {}) {
    const ownerId = toObjectId(userId);
    const topic = String(topicInput ?? "").trim();
    const topicKey = normalizeTopicKey(topic);
    const nodeId = String(nodeIdInput ?? "").trim() || TOPIC_ROLLUP_NODE_ID;

    if (!ownerId || !topicKey) {
        const err = new Error("userId and topic are required to compute curiosity state");
        err.statusCode = 400;
        throw err;
    }

    const now = options.now ? new Date(options.now) : new Date();
    const lookbackStart = new Date(now.getTime() - REPLAY_LOOKBACK_DAYS * MS_PER_DAY);
    const deps = options.deps || {};
    const EventModel = deps.BehaviorEvent || BehaviorEvent;
    const StateModel = deps.CuriosityState || CuriosityState;

    const topicRegex = new RegExp(`^${escapeRegex(topicKey)}$`, "i");
    const eventQuery =
        nodeId === TOPIC_ROLLUP_NODE_ID
            ? {
                  userId: ownerId,
                  topic: topicRegex,
                  $or: [{ nodeId: { $exists: false } }, { nodeId: null }, { nodeId: "" }],
                  createdAt: { $gte: lookbackStart },
              }
            : {
                  userId: ownerId,
                  topic: topicRegex,
                  nodeId,
                  $or: [
                      { clientTs: { $gte: lookbackStart } },
                      { createdAt: { $gte: lookbackStart } },
                  ],
              };

    const [events, existing, lastPlatformEv] = await Promise.all([
        EventModel.find(eventQuery).lean(),
        StateModel.findOne({ userId: ownerId, topicKey, nodeId }).lean(),
        options.lastPlatformActivity !== undefined
            ? Promise.resolve(null)
            : EventModel.findOne({ userId: ownerId })
                  .sort({ clientTs: -1, createdAt: -1 })
                  .select("clientTs createdAt")
                  .lean(),
    ]);

    const lastPlatformActivity =
        options.lastPlatformActivity !== undefined
            ? options.lastPlatformActivity
            : lastPlatformEv?.clientTs || lastPlatformEv?.createdAt || null;

    const evaluated = evaluateConceptCuriosity(events, {
        now,
        previousState: existing?.state || null,
        priorHistory: existing?.history || [],
        lastPlatformActivity,
    });

    const nodeTitle =
        options.nodeTitle ||
        [...events].reverse().find((e) => typeof e?.nodeTitle === "string" && e.nodeTitle.trim())?.nodeTitle ||
        existing?.nodeTitle ||
        (nodeId === TOPIC_ROLLUP_NODE_ID ? topic : nodeId);

    const lastProcessedEventAt = getLatestEventDate(events) || existing?.lastProcessedEventAt || null;
    const previousState =
        existing?.state && existing.state !== evaluated.state
            ? existing.state
            : existing?.previousState || null;

    const updateDoc = {
        userId: ownerId,
        topicKey,
        topic: topic || existing?.topic || topicKey,
        nodeId,
        nodeTitle,
        curiosityScore: evaluated.curiosityScore,
        shortTermIntensity: evaluated.shortTermIntensity,
        mediumTermIntensity: evaluated.mediumTermIntensity,
        longTermIntensity: evaluated.longTermIntensity,
        curiosityTrend: evaluated.curiosityTrend,
        state: evaluated.state,
        previousState,
        confidence: evaluated.confidence,
        confidenceLabel: evaluated.confidenceLabel,
        insufficientData: evaluated.insufficientData,
        reasons: evaluated.reasons,
        lastExploratoryActivity: evaluated.lastExploratoryActivity,
        lastMeaningfulActivity: evaluated.lastMeaningfulActivity,
        lastProcessedEventAt,
        lastProcessedAt: now,
        evidenceSummary: evaluated.evidenceSummary,
        history: evaluated.history,
    };

    const saved = await StateModel.findOneAndUpdate(
        { userId: ownerId, topicKey, nodeId },
        { $set: updateDoc },
        { upsert: true, returnDocument: "after" }
    ).lean();

    return saved || updateDoc;
}

/**
 * Incrementally triggers curiosity updates for all unique (topic, nodeId) targets
 * present in a newly recorded batch of BehaviorEvents. Fail-safe and idempotent.
 */
export async function processCuriosityForBatch(userId, events = [], options = {}) {
    if (!userId || !Array.isArray(events) || events.length === 0) {
        return { updated: 0 };
    }

    const targets = new Map();
    let maxTs = null;

    for (const ev of events) {
        if (!ev || typeof ev.topic !== "string" || !ev.topic.trim()) continue;
        const topic = ev.topic.trim();
        const topicKey = normalizeTopicKey(topic);
        const nodeId =
            typeof ev.nodeId === "string" && ev.nodeId.trim()
                ? ev.nodeId.trim()
                : TOPIC_ROLLUP_NODE_ID;
        const key = `${topicKey}\0${nodeId}`;
        if (!targets.has(key)) {
            targets.set(key, {
                topic,
                nodeId,
                nodeTitle: typeof ev.nodeTitle === "string" && ev.nodeTitle.trim() ? ev.nodeTitle.trim() : "",
            });
        }

        const tsRaw = ev.clientTs || ev.createdAt;
        if (tsRaw) {
            const d = tsRaw instanceof Date ? tsRaw : new Date(tsRaw);
            if (!Number.isNaN(d.getTime()) && (!maxTs || d.getTime() > maxTs.getTime())) {
                maxTs = d;
            }
        }
    }

    if (targets.size === 0) {
        return { updated: 0 };
    }

    let updated = 0;
    const now = options.now || maxTs || new Date();

    for (const target of targets.values()) {
        try {
            await updateConceptCuriosity(userId, target.topic, target.nodeId, {
                nodeTitle: target.nodeTitle,
                now,
                lastPlatformActivity: maxTs || now,
                deps: options.deps,
            });
            updated += 1;
        } catch (err) {
            console.error("TCDM curiosity batch update error:", err);
        }
    }

    return { updated };
}

/**
 * Ensures any stale cached CuriosityState records older than maxAgeMs are lazily refreshed
 * so time decay, dormancy, and trends remain accurate even without new events.
 */
async function ensureFreshForUser(userId, topicKey = null, options = {}) {
    const ownerId = toObjectId(userId);
    const deps = options.deps || {};
    const StateModel = deps.CuriosityState || CuriosityState;
    const EventModel = deps.BehaviorEvent || BehaviorEvent;
    const now = options.now ? new Date(options.now) : new Date();
    const staleThreshold = new Date(now.getTime() - (options.staleAfterMs ?? 60 * 60 * 1000)); // 1 hour

    const query = { userId: ownerId };
    if (topicKey) query.topicKey = normalizeTopicKey(topicKey);

    let existing = await StateModel.find(query).lean();

    // Cold backfill: if no CuriosityState exists yet for this user/topic, discover distinct targets from BehaviorEvent
    if (existing.length === 0) {
        const matchStage = {
            userId: ownerId,
            topic: { $type: "string", $ne: "" },
        };
        if (topicKey) {
            matchStage.topic = new RegExp(`^${escapeRegex(normalizeTopicKey(topicKey))}$`, "i");
        }
        const pairs = await EventModel.aggregate([
            { $match: matchStage },
            {
                $group: {
                    _id: {
                        topicKey: { $toLower: "$topic" },
                        nodeId: { $ifNull: ["$nodeId", TOPIC_ROLLUP_NODE_ID] },
                    },
                    topic: { $last: "$topic" },
                    nodeTitle: { $last: "$nodeTitle" },
                },
            },
            { $limit: 100 },
        ]);

        if (pairs.length > 0) {
            const lastPlatformEv = await EventModel.findOne({ userId: ownerId })
                .sort({ clientTs: -1, createdAt: -1 })
                .select("clientTs createdAt")
                .lean();
            const lastPlatformActivity = lastPlatformEv?.clientTs || lastPlatformEv?.createdAt || null;

            for (const pair of pairs) {
                const nodeId = pair._id.nodeId && String(pair._id.nodeId).trim()
                    ? String(pair._id.nodeId).trim()
                    : TOPIC_ROLLUP_NODE_ID;
                await updateConceptCuriosity(ownerId, pair.topic || pair._id.topicKey, nodeId, {
                    nodeTitle: pair.nodeTitle || "",
                    now,
                    lastPlatformActivity,
                    deps,
                });
            }
            existing = await StateModel.find(query).lean();
        }
        return existing;
    }

    // Refresh only stale records (no full recalculation on every dashboard request)
    const stale = existing.filter(
        (doc) => !doc.lastProcessedAt || new Date(doc.lastProcessedAt) < staleThreshold
    );
    if (stale.length > 0) {
        const lastPlatformEv = await EventModel.findOne({ userId: ownerId })
            .sort({ clientTs: -1, createdAt: -1 })
            .select("clientTs createdAt")
            .lean();
        const lastPlatformActivity = lastPlatformEv?.clientTs || lastPlatformEv?.createdAt || null;

        for (const doc of stale) {
            await updateConceptCuriosity(ownerId, doc.topic || doc.topicKey, doc.nodeId, {
                nodeTitle: doc.nodeTitle,
                now,
                lastPlatformActivity,
                deps,
            });
        }
        existing = await StateModel.find(query).lean();
    }

    return existing;
}

export async function listCuriosityStates(userId, { topic } = {}, options = {}) {
    const topicKey = topic && String(topic).trim() ? normalizeTopicKey(topic) : null;
    const records = await ensureFreshForUser(userId, topicKey, options);

    const conceptRecords = records.filter((r) => r.nodeId !== TOPIC_ROLLUP_NODE_ID);
    const topicRollups = records.filter((r) => r.nodeId === TOPIC_ROLLUP_NODE_ID);

    // Sort core states first, then by descending curiosity score
    conceptRecords.sort((a, b) => {
        const aCore = CORE_STATES.includes(a.state) ? 0 : 1;
        const bCore = CORE_STATES.includes(b.state) ? 0 : 1;
        if (aCore !== bCore) return aCore - bCore;
        return (b.curiosityScore ?? -1) - (a.curiosityScore ?? -1);
    });

    const distribution = buildDistribution(conceptRecords);
    const grouped = {
        INCREASING: conceptRecords.filter((r) => r.state === "INCREASING"),
        STABLE: conceptRecords.filter((r) => r.state === "STABLE"),
        DECLINING: conceptRecords.filter((r) => r.state === "DECLINING"),
        DORMANT: conceptRecords.filter((r) => r.state === "DORMANT"),
        RESURFACING: conceptRecords.filter((r) => r.state === "RESURFACING"),
        INSUFFICIENT_DATA: conceptRecords.filter((r) => r.state === "INSUFFICIENT_DATA"),
        NO_EVIDENCE: conceptRecords.filter((r) => r.state === "NO_EVIDENCE"),
    };

    return {
        windowsDays: WINDOWS_DAYS,
        concepts: conceptRecords,
        topicLevel: topicRollups,
        distribution,
        grouped,
        totalTracked: conceptRecords.length,
    };
}

export async function getConceptCuriosity(userId, conceptIdOrNodeId, options = {}) {
    const ownerId = toObjectId(userId);
    const deps = options.deps || {};
    const StateModel = deps.CuriosityState || CuriosityState;

    const raw = String(conceptIdOrNodeId ?? "").trim();
    if (!raw) {
        const err = new Error("conceptId is required");
        err.statusCode = 400;
        throw err;
    }

    let query;
    const sepIndex = raw.indexOf("::");
    if (sepIndex > 0) {
        const topicKey = normalizeTopicKey(raw.slice(0, sepIndex));
        const nodeId = raw.slice(sepIndex + 2).trim();
        query = { userId: ownerId, topicKey, nodeId };
    } else if (options.topic) {
        query = { userId: ownerId, topicKey: normalizeTopicKey(options.topic), nodeId: raw };
    } else {
        query = { userId: ownerId, nodeId: raw };
    }

    const doc = await StateModel.findOne(query).lean();
    if (!doc) return null;

    // Refresh if stale
    const staleThreshold = Date.now() - (options.staleAfterMs ?? 60 * 60 * 1000);
    if (!doc.lastProcessedAt || new Date(doc.lastProcessedAt).getTime() < staleThreshold) {
        return updateConceptCuriosity(ownerId, doc.topic || doc.topicKey, doc.nodeId, {
            nodeTitle: doc.nodeTitle,
            now: options.now,
            deps,
        });
    }

    return doc;
}

export async function getTopicCuriosity(userId, topicKeyInput, options = {}) {
    const topicKey = normalizeTopicKey(topicKeyInput);
    if (!topicKey) {
        const err = new Error("topicKey is required");
        err.statusCode = 400;
        throw err;
    }
    const result = await listCuriosityStates(userId, { topic: topicKey }, options);
    const scored = result.concepts.filter(
        (c) => !c.insufficientData && Number.isFinite(c.curiosityScore)
    );
    const avgScore =
        scored.length > 0
            ? Math.round((scored.reduce((sum, c) => sum + c.curiosityScore, 0) / scored.length) * 10) / 10
            : null;

    return {
        topicKey,
        averageCuriosityScore: avgScore,
        hasSufficientEvidence: scored.length > 0,
        ...result,
    };
}

export async function getCuriosityHistory(userId, { topic, nodeId } = {}, options = {}) {
    const ownerId = toObjectId(userId);
    const deps = options.deps || {};
    const StateModel = deps.CuriosityState || CuriosityState;

    const query = { userId: ownerId };
    if (topic && String(topic).trim()) {
        query.topicKey = normalizeTopicKey(topic);
    }
    if (nodeId && String(nodeId).trim()) {
        query.nodeId = String(nodeId).trim();
    }

    const docs = await StateModel.find(query)
        .select("topicKey topic nodeId nodeTitle state previousState history updatedAt")
        .sort({ updatedAt: -1 })
        .lean();

    const transitions = [];
    for (const doc of docs) {
        for (const entry of doc.history || []) {
            transitions.push({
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
        concepts: docs,
        transitions,
    };
}
