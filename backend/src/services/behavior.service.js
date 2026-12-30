import mongoose from "mongoose";
import BehaviorEvent, { MODULE_TYPES } from "../models/BehaviorEvent.model.js";
import LearningProgress from "../models/LearningProgress.model.js";
import SavedItem from "../models/SavedItem.model.js";
import { computeBehaviourEvent } from "./mastery/behaviour.service.js";
import { applyEvent } from "./mastery/mastery.service.js";
import { markRecommendationFollowed } from "./frontier/frontier.service.js";
import { processCuriosityForBatch } from "./curiosity/curiosity.service.js";

export const MAX_DURATION_MS = 30 * 60 * 1000; // 30 minutes
const CONCEPTS_COMPLETE_MS = 20 * 1000; // 20 seconds active time
const CONCEPTS_COMPLETE_SCROLL_DEPTH = 80; // >= 80% scroll depth
const VIDEO_COMPLETE_DURATION_RATIO = 0.5; // engagedMs / duration >= 0.5
const VIDEO_COMPLETE_ENGAGED_RATIO = 0.6; // engagedMs / playedMs >= 0.6

function toObjectId(userId) {
    return userId instanceof mongoose.Types.ObjectId
        ? userId
        : new mongoose.Types.ObjectId(userId);
}

function sanitizeDuration(raw) {
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) return 0;
    return Math.min(Math.round(num), MAX_DURATION_MS);
}

function parseClientTs(raw) {
    if (!raw) return undefined;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? undefined : d;
}

function isModuleType(value) {
    return typeof value === "string" && MODULE_TYPES.includes(value);
}

function isConceptsScrollCompleted(ev) {
    if (ev.type !== "scroll_depth") return false;
    if (ev.moduleType && ev.moduleType !== "concepts") return false;
    const depth =
        ev.value && typeof ev.value === "object"
            ? Number(ev.value.depth ?? ev.value.maxDepth)
            : Number(ev.value);
    return Number.isFinite(depth) && depth >= CONCEPTS_COMPLETE_SCROLL_DEPTH;
}

function isVideoWatchCompleted(value) {
    if (!value || typeof value !== "object") return false;
    const durationMs = Number(value.durationSec) * 1000;
    const playedMs = Number(value.playedMs);
    const engagedMs = Number(value.engagedMs);
    if (!Number.isFinite(durationMs) || durationMs <= 0) return false;
    if (!Number.isFinite(playedMs) || playedMs <= 0) return false;
    if (!Number.isFinite(engagedMs) || engagedMs < 0) return false;
    return (
        engagedMs / durationMs >= VIDEO_COMPLETE_DURATION_RATIO &&
        engagedMs / playedMs >= VIDEO_COMPLETE_ENGAGED_RATIO
    );
}

function isMcqCompleted(value) {
    if (!value || typeof value !== "object") return false;
    if (value.allAnswered === true) return true;
    if (
        Number.isFinite(value.answered) &&
        Number.isFinite(value.total) &&
        value.total > 0 &&
        value.answered >= value.total
    ) {
        return true;
    }
    if (
        Number.isFinite(value.answeredCount) &&
        Number.isFinite(value.totalQuestions) &&
        value.totalQuestions > 0 &&
        value.answeredCount >= value.totalQuestions
    ) {
        return true;
    }
    return false;
}

function isProjectCompleted(value) {
    if (!value || typeof value !== "object") return false;
    if (value.allDone === true) return true;
    if (
        Number.isFinite(value.done) &&
        Number.isFinite(value.total) &&
        value.total > 0 &&
        value.done >= value.total
    ) {
        return true;
    }
    return false;
}

function normalizeNodeId(nodeId) {
    if (nodeId === undefined || nodeId === null) return null;
    const trimmed = String(nodeId).trim();
    return trimmed.length > 0 ? trimmed : null;
}

export async function recordEventsBatch(userId, rawEvents) {
    const ownerId = toObjectId(userId);

    const sanitizedDocs = rawEvents.map((ev) => {
        const doc = {
            userId: ownerId,
            type: ev.type,
            durationMs: sanitizeDuration(ev.durationMs),
        };

        if (typeof ev.sessionId === "string" && ev.sessionId.trim()) {
            doc.sessionId = ev.sessionId.trim();
        }
        if (typeof ev.topic === "string" && ev.topic.trim()) {
            doc.topic = ev.topic.trim();
        }
        if (typeof ev.nodeId === "string" && ev.nodeId.trim()) {
            doc.nodeId = ev.nodeId.trim();
        }
        if (typeof ev.nodeTitle === "string" && ev.nodeTitle.trim()) {
            doc.nodeTitle = ev.nodeTitle.trim();
        }
        if (isModuleType(ev.moduleType)) {
            doc.moduleType = ev.moduleType;
        }
        if (ev.value !== undefined) {
            doc.value = ev.value;
        }
        const clientTs = parseClientTs(ev.clientTs);
        if (clientTs) {
            doc.clientTs = clientTs;
        }

        return doc;
    });

    const inserted = await BehaviorEvent.insertMany(sanitizedDocs, {
        ordered: false,
    });

    // Group events by (topic, nodeId) for LearningProgress upserts
    const groups = new Map();
    for (const ev of sanitizedDocs) {
        if (!ev.topic || !ev.nodeId) continue;
        const key = `${ev.topic}\0${ev.nodeId}`;
        let group = groups.get(key);
        if (!group) {
            group = {
                topic: ev.topic,
                nodeId: ev.nodeId,
                events: [],
            };
            groups.set(key, group);
        }
        group.events.push(ev);
    }

    const revisitDocs = [];

    for (const group of groups.values()) {
        const { topic, nodeId, events } = group;

        const inc = {};
        const set = {};
        let conceptOpenCount = 0;
        let hasConceptsScroll80 = false;
        let hasVideoWatchCompleted = false;
        let hasMcqAllAnswered = false;
        let hasTestAttempt = false;
        let hasProjectAllDone = false;
        let latestVisitedAt = null;
        const conceptOpenEvents = [];

        for (const ev of events) {
            if (ev.durationMs > 0) {
                inc.readingTimeMs = (inc.readingTimeMs || 0) + ev.durationMs;
                if (ev.moduleType) {
                    const timePath = `moduleStats.${ev.moduleType}.timeMs`;
                    inc[timePath] = (inc[timePath] || 0) + ev.durationMs;
                }
            }

            if (ev.nodeTitle) {
                set.nodeTitle = ev.nodeTitle;
            }
            if (ev.value && typeof ev.value === "object" && typeof ev.value.parentId === "string") {
                set.parentId = ev.value.parentId;
            }

            if (ev.moduleType) {
                set.lastModuleType = ev.moduleType;
                if (ev.type === "module_view" || ev.type === "module_switch") {
                    const visitsPath = `moduleStats.${ev.moduleType}.visits`;
                    inc[visitsPath] = (inc[visitsPath] || 0) + 1;
                }
            }

            if (ev.type === "concept_open") {
                conceptOpenCount += 1;
                inc.visits = (inc.visits || 0) + 1;
                conceptOpenEvents.push(ev);
            }

            if (ev.type === "skip") {
                inc.skips = (inc.skips || 0) + 1;
            }

            if (isConceptsScrollCompleted(ev)) {
                hasConceptsScroll80 = true;
            }
            if (ev.type === "video_watch_summary" && isVideoWatchCompleted(ev.value)) {
                hasVideoWatchCompleted = true;
            }
            if (ev.type === "mcq_answer" && isMcqCompleted(ev.value)) {
                hasMcqAllAnswered = true;
            }
            if (ev.type === "test_attempt") {
                hasTestAttempt = true;
            }
            if (ev.type === "project_step" && isProjectCompleted(ev.value)) {
                hasProjectAllDone = true;
            }

            const ts = ev.clientTs || new Date();
            if (!latestVisitedAt || ts > latestVisitedAt) {
                latestVisitedAt = ts;
            }
        }

        if (latestVisitedAt) {
            set.lastVisitedAt = latestVisitedAt;
        }

        const update = {
            $setOnInsert: {
                userId: ownerId,
                topic,
                nodeId,
            },
        };
        if (Object.keys(inc).length > 0) update.$inc = inc;
        if (Object.keys(set).length > 0) update.$set = set;

        const progressDoc = await LearningProgress.findOneAndUpdate(
            { userId: ownerId, topic, nodeId },
            update,
            { upsert: true, returnDocument: "after" }
        );

        // Emit revisit events for concept_open occurrences where visits > 1
        if (conceptOpenCount > 0) {
            const totalVisitsAfter = progressDoc.visits || 0;
            const priorVisits = totalVisitsAfter - conceptOpenCount;
            for (let i = 0; i < conceptOpenEvents.length; i += 1) {
                const visitNumber = priorVisits + i + 1;
                if (visitNumber > 1) {
                    const src = conceptOpenEvents[i];
                    const revisitEvent = {
                        userId: ownerId,
                        type: "revisit",
                        topic,
                        nodeId,
                        durationMs: 0,
                        value: { visitNumber },
                    };
                    if (src.sessionId) revisitEvent.sessionId = src.sessionId;
                    if (src.nodeTitle) revisitEvent.nodeTitle = src.nodeTitle;
                    if (src.clientTs) revisitEvent.clientTs = src.clientTs;
                    revisitDocs.push(revisitEvent);
                }
            }
        }

        // Recompute module completion flags (monotonic: once completed, stays true)
        const stats = progressDoc.moduleStats || {};
        const conceptsTime = stats.concepts?.timeMs || 0;

        const nextCompleted = {
            concepts:
                Boolean(stats.concepts?.completed) ||
                conceptsTime >= CONCEPTS_COMPLETE_MS ||
                hasConceptsScroll80,
            video: Boolean(stats.video?.completed) || hasVideoWatchCompleted,
            mcq: Boolean(stats.mcq?.completed) || hasMcqAllAnswered,
            test: Boolean(stats.test?.completed) || hasTestAttempt,
            project: Boolean(stats.project?.completed) || hasProjectAllDone,
        };

        const completedCount = MODULE_TYPES.reduce(
            (count, key) => count + (nextCompleted[key] ? 1 : 0),
            0
        );
        const completionPct = (completedCount / MODULE_TYPES.length) * 100;

        const completionUpdates = {};
        let needsCompletionUpdate = progressDoc.completionPct !== completionPct;

        for (const key of MODULE_TYPES) {
            if (Boolean(stats[key]?.completed) !== nextCompleted[key]) {
                completionUpdates[`moduleStats.${key}.completed`] = nextCompleted[key];
                needsCompletionUpdate = true;
            }
        }

        if (needsCompletionUpdate) {
            completionUpdates.completionPct = completionPct;
            await LearningProgress.updateOne(
                { _id: progressDoc._id },
                { $set: completionUpdates }
            );
        }
    }

    if (revisitDocs.length > 0) {
        await BehaviorEvent.insertMany(revisitDocs, { ordered: false });
    }

    // Fail-safe KMM behaviour trigger: only on concept_close or session_end for a node
    const behTargets = new Map();
    for (const ev of sanitizedDocs) {
        if (ev.type !== "concept_close" && ev.type !== "session_end") continue;
        if (!ev.topic || !ev.nodeId) continue;
        const topicKey = ev.topic.trim().toLowerCase();
        const nodeId = ev.nodeId.trim();
        const key = `${topicKey}::${nodeId}`;
        if (!behTargets.has(key)) {
            behTargets.set(key, { topicKey, nodeId });
        }
    }

    for (const [conceptId, target] of behTargets.entries()) {
        try {
            const behResult = await computeBehaviourEvent(
                ownerId,
                target.topicKey,
                target.nodeId
            );
            if (behResult?.sufficient && behResult?.shouldApply) {
                const note = behResult.latestSessionId
                    ? `session:${behResult.latestSessionId}`
                    : "behaviour update";
                await applyEvent(ownerId, conceptId, {
                    type: "beh",
                    s: behResult.B,
                    latestEventAt: behResult.latestEventAt,
                    insufficientData: false,
                    note,
                });
            }
        } catch (masteryError) {
            console.error("KMM behaviour trigger error:", masteryError);
        }
    }

    // Fail-safe frontier recommendation follow tracking on concept_open
    for (const ev of sanitizedDocs) {
        if (ev.type !== "concept_open" || !ev.topic || !ev.nodeId) continue;
        try {
            await markRecommendationFollowed(ownerId, ev.topic, ev.nodeId);
        } catch (followErr) {
            console.error("Frontier follow tracking error:", followErr);
        }
    }

    // Fail-safe TCDM curiosity update trigger (completely independent of KMM)
    try {
        const curiosityEvents =
            revisitDocs.length > 0 ? [...sanitizedDocs, ...revisitDocs] : sanitizedDocs;
        await processCuriosityForBatch(ownerId, curiosityEvents);
    } catch (curiosityError) {
        console.error("TCDM curiosity trigger error:", curiosityError);
    }

    return { accepted: inserted.length };
}

export async function getProgress(userId, topic) {
    const query = { userId: toObjectId(userId) };
    if (typeof topic === "string" && topic.trim()) {
        query.topic = topic.trim();
    }

    return LearningProgress.find(query)
        .sort({ lastVisitedAt: -1, updatedAt: -1 })
        .lean();
}

export async function getSummary(userId) {
    const ownerId = toObjectId(userId);

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const startDate = new Date(today);
    startDate.setUTCDate(startDate.getUTCDate() - 13);

    const [
        progressAgg,
        topTopicsAgg,
        moduleEngagementAgg,
        revisitsCount,
        searchesCount,
        lastSearchesRaw,
        transitionsAgg,
        dailyAgg,
        videoEngagementAgg,
        attentionCheckAgg,
    ] = await Promise.all([
        LearningProgress.aggregate([
            { $match: { userId: ownerId } },
            {
                $group: {
                    _id: null,
                    totalReadingTimeMs: { $sum: "$readingTimeMs" },
                    topicsSet: { $addToSet: "$topic" },
                    nodesVisited: {
                        $sum: { $cond: [{ $gt: ["$visits", 0] }, 1, 0] },
                    },
                    avgCompletionPct: { $avg: "$completionPct" },
                    totalSkips: { $sum: "$skips" },
                },
            },
        ]),
        LearningProgress.aggregate([
            { $match: { userId: ownerId } },
            {
                $group: {
                    _id: "$topic",
                    totalTimeMs: { $sum: "$readingTimeMs" },
                    nodesCount: { $sum: 1 },
                    avgCompletionPct: { $avg: "$completionPct" },
                },
            },
            { $sort: { totalTimeMs: -1 } },
            { $limit: 5 },
            {
                $project: {
                    _id: 0,
                    topic: "$_id",
                    totalTimeMs: 1,
                    nodesCount: 1,
                    avgCompletionPct: { $round: ["$avgCompletionPct", 1] },
                },
            },
        ]),
        LearningProgress.aggregate([
            { $match: { userId: ownerId } },
            {
                $group: {
                    _id: null,
                    conceptsTimeMs: { $sum: "$moduleStats.concepts.timeMs" },
                    conceptsVisits: { $sum: "$moduleStats.concepts.visits" },
                    conceptsCompleted: { $sum: { $cond: ["$moduleStats.concepts.completed", 1, 0] } },
                    videoTimeMs: { $sum: "$moduleStats.video.timeMs" },
                    videoVisits: { $sum: "$moduleStats.video.visits" },
                    videoCompleted: { $sum: { $cond: ["$moduleStats.video.completed", 1, 0] } },
                    mcqTimeMs: { $sum: "$moduleStats.mcq.timeMs" },
                    mcqVisits: { $sum: "$moduleStats.mcq.visits" },
                    mcqCompleted: { $sum: { $cond: ["$moduleStats.mcq.completed", 1, 0] } },
                    testTimeMs: { $sum: "$moduleStats.test.timeMs" },
                    testVisits: { $sum: "$moduleStats.test.visits" },
                    testCompleted: { $sum: { $cond: ["$moduleStats.test.completed", 1, 0] } },
                    projectTimeMs: { $sum: "$moduleStats.project.timeMs" },
                    projectVisits: { $sum: "$moduleStats.project.visits" },
                    projectCompleted: { $sum: { $cond: ["$moduleStats.project.completed", 1, 0] } },
                },
            },
        ]),
        BehaviorEvent.countDocuments({ userId: ownerId, type: "revisit" }),
        BehaviorEvent.countDocuments({ userId: ownerId, type: "search" }),
        BehaviorEvent.find({ userId: ownerId, type: "search" })
            .sort({ createdAt: -1 })
            .limit(10)
            .select("value topic createdAt")
            .lean(),
        BehaviorEvent.aggregate([
            { $match: { userId: ownerId, type: "topic_switch" } },
            {
                $project: {
                    from: "$value.from",
                    to: { $ifNull: ["$value.to", "$topic"] },
                },
            },
            {
                $match: {
                    from: { $type: "string", $ne: "" },
                    to: { $type: "string", $ne: "" },
                },
            },
            {
                $group: {
                    _id: { from: "$from", to: "$to" },
                    count: { $sum: 1 },
                },
            },
            { $sort: { count: -1 } },
            {
                $project: {
                    _id: 0,
                    from: "$_id.from",
                    to: "$_id.to",
                    count: 1,
                },
            },
        ]),
        BehaviorEvent.aggregate([
            {
                $match: {
                    userId: ownerId,
                    createdAt: { $gte: startDate },
                    durationMs: { $gt: 0 },
                },
            },
            {
                $group: {
                    _id: {
                        $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
                    },
                    readingTimeMs: { $sum: "$durationMs" },
                },
            },
        ]),
        BehaviorEvent.aggregate([
            { $match: { userId: ownerId, type: "video_watch_summary" } },
            {
                $group: {
                    _id: null,
                    playedMs: { $sum: { $ifNull: ["$value.playedMs", 0] } },
                    engagedMs: { $sum: { $ifNull: ["$value.engagedMs", 0] } },
                    idlePlayMs: { $sum: { $ifNull: ["$value.idlePlayMs", 0] } },
                    sessions: { $sum: 1 },
                },
            },
        ]),
        BehaviorEvent.aggregate([
            {
                $match: {
                    userId: ownerId,
                    type: {
                        $in: [
                            "mouse_check_shown",
                            "mouse_check_passed",
                            "mouse_check_failed",
                        ],
                    },
                },
            },
            {
                $group: {
                    _id: "$type",
                    count: { $sum: 1 },
                },
            },
        ]),
    ]);

    const totalsRow = progressAgg[0] || {};
    const moduleRow = moduleEngagementAgg[0] || {};
    const videoRow = videoEngagementAgg[0] || {};
    const attentionCounts = new Map(attentionCheckAgg.map((row) => [row._id, row.count]));

    const moduleEngagement = {};
    for (const key of MODULE_TYPES) {
        moduleEngagement[key] = {
            timeMs: moduleRow[`${key}TimeMs`] || 0,
            visits: moduleRow[`${key}Visits`] || 0,
            completedCount: moduleRow[`${key}Completed`] || 0,
        };
    }

    const dailyMap = new Map(dailyAgg.map((d) => [d._id, d.readingTimeMs]));
    const dailyReadingTime = [];
    for (let i = 0; i < 14; i += 1) {
        const d = new Date(startDate);
        d.setUTCDate(startDate.getUTCDate() + i);
        const dateKey = d.toISOString().slice(0, 10);
        dailyReadingTime.push({
            date: dateKey,
            readingTimeMs: dailyMap.get(dateKey) || 0,
        });
    }

    const lastSearches = lastSearchesRaw.map((ev) => ({
        query:
            ev.value && typeof ev.value === "object"
                ? ev.value.query || ""
                : typeof ev.value === "string"
                  ? ev.value
                  : "",
        topic: ev.topic || null,
        createdAt: ev.createdAt,
    }));

    return {
        totals: {
            readingTimeMs: totalsRow.totalReadingTimeMs || 0,
            topicsExplored: totalsRow.topicsSet ? totalsRow.topicsSet.length : 0,
            nodesVisited: totalsRow.nodesVisited || 0,
            avgCompletionPct: totalsRow.avgCompletionPct
                ? Math.round(totalsRow.avgCompletionPct * 10) / 10
                : 0,
            skips: totalsRow.totalSkips || 0,
            revisits: revisitsCount,
            searches: searchesCount,
        },
        topTopics: topTopicsAgg,
        lastSearches,
        topicTransitions: transitionsAgg,
        moduleEngagement,
        videoEngagement: {
            playedMs: videoRow.playedMs || 0,
            engagedMs: videoRow.engagedMs || 0,
            idlePlayMs: videoRow.idlePlayMs || 0,
            sessions: videoRow.sessions || 0,
            mouseChecksShown: attentionCounts.get("mouse_check_shown") || 0,
            mouseChecksPassed: attentionCounts.get("mouse_check_passed") || 0,
            mouseChecksFailed: attentionCounts.get("mouse_check_failed") || 0,
        },
        dailyReadingTime,
    };
}

export async function saveItem(userId, { topic, nodeId = null, nodeTitle }) {
    const ownerId = toObjectId(userId);
    const trimmedTopic = topic.trim();
    const normalizedNodeId = normalizeNodeId(nodeId);

    const setFields = {};
    if (typeof nodeTitle === "string" && nodeTitle.trim()) {
        setFields.nodeTitle = nodeTitle.trim();
    }

    const update = {
        $setOnInsert: {
            userId: ownerId,
            topic: trimmedTopic,
            nodeId: normalizedNodeId,
        },
    };
    if (Object.keys(setFields).length > 0) {
        update.$set = setFields;
    }

    return SavedItem.findOneAndUpdate(
        {
            userId: ownerId,
            topic: trimmedTopic,
            nodeId: normalizedNodeId,
        },
        update,
        { upsert: true, returnDocument: "after" }
    );
}

export async function unsaveItem(userId, { topic, nodeId = null }) {
    const ownerId = toObjectId(userId);
    const result = await SavedItem.deleteOne({
        userId: ownerId,
        topic: topic.trim(),
        nodeId: normalizeNodeId(nodeId),
    });

    return result.deletedCount > 0;
}

export async function getSavedItems(userId) {
    return SavedItem.find({ userId: toObjectId(userId) })
        .sort({ createdAt: -1 })
        .lean();
}
