import mongoose from "mongoose";
import BehaviorEvent, { MODULE_TYPES } from "../../models/BehaviorEvent.model.js";
import LearningProgress from "../../models/LearningProgress.model.js";
import ConceptMastery from "../../models/ConceptMastery.model.js";
import {
    EXPECTED_ACTIVE_MS_PER_NODE,
    MIN_BEH_EVENTS,
    MIN_SESSION_DAYS,
    R_CAP,
    SESSION_DAYS_CAP,
    WINDOW_DAYS,
} from "./mastery.config.js";
import { behaviourScore } from "./mastery.math.js";

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const MAX_EVENT_DURATION_MS = 30 * 60 * 1000;
const VALID_MODULES = new Set(MODULE_TYPES);
const VIEW_EVENT_TYPES = new Set([
    "module_view",
    "module_switch",
    "scroll_depth",
    "code_copy",
    "mcq_answer",
    "test_attempt",
    "project_step",
    "video_watch_summary",
]);

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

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

function getEventTimestamp(ev) {
    const candidates = [ev?.clientTs, ev?.createdAt];
    for (const raw of candidates) {
        if (!raw) continue;
        const d = raw instanceof Date ? raw : new Date(raw);
        if (!Number.isNaN(d.getTime())) return d;
    }
    return null;
}

function getEventId(ev) {
    if (typeof ev?.eventId === "string" && ev.eventId.trim()) {
        return ev.eventId.trim();
    }
    if (
        ev?.value &&
        typeof ev.value === "object" &&
        typeof ev.value.eventId === "string" &&
        ev.value.eventId.trim()
    ) {
        return ev.value.eventId.trim();
    }
    return null;
}

function sanitizePositiveMs(raw, maxMs = MAX_EVENT_DURATION_MS) {
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Math.min(num, maxMs);
}

function toUtcDayKey(date) {
    return date.toISOString().slice(0, 10);
}

function extractLastBehSessionId(masteryDoc) {
    if (!Array.isArray(masteryDoc?.history)) return null;
    for (let i = masteryDoc.history.length - 1; i >= 0; i -= 1) {
        const entry = masteryDoc.history[i];
        if (entry?.type === "beh" && typeof entry.note === "string") {
            const match = entry.note.match(/session:([^\s;]+)/);
            if (match?.[1]) return match[1];
        }
    }
    return null;
}

export function computeSkipRate(skips, itemsViewed) {
    const s = Number.isFinite(skips) && skips > 0 ? skips : 0;
    const v = Number.isFinite(itemsViewed) && itemsViewed > 0 ? itemsViewed : 0;
    const total = s + v;
    return total > 0 ? s / total : 0;
}

export function dedupeEvents(events = []) {
    if (!Array.isArray(events)) return [];
    const seenIds = new Set();
    const result = [];

    for (const ev of events) {
        if (!ev || typeof ev !== "object") continue;
        if (typeof ev.type !== "string" || !ev.type.trim()) continue;

        const eventId = getEventId(ev);
        if (eventId) {
            if (seenIds.has(eventId)) continue;
            seenIds.add(eventId);
        }

        result.push(ev);
    }

    return result;
}

export function shouldApplyBehaviour({
    lastBehAt = null,
    latestEventAt = null,
    lastBehSessionId = null,
    currentSessionId = null,
} = {}) {
    if (!latestEventAt) {
        return { apply: false, reason: "no_activity" };
    }

    const latestDate = latestEventAt instanceof Date ? latestEventAt : new Date(latestEventAt);
    if (Number.isNaN(latestDate.getTime())) {
        return { apply: false, reason: "invalid_activity_timestamp" };
    }

    if (lastBehAt) {
        const lastDate = lastBehAt instanceof Date ? lastBehAt : new Date(lastBehAt);
        if (!Number.isNaN(lastDate.getTime()) && latestDate.getTime() <= lastDate.getTime()) {
            return { apply: false, reason: "no_new_activity" };
        }
    }

    if (
        typeof lastBehSessionId === "string" &&
        lastBehSessionId.trim() &&
        typeof currentSessionId === "string" &&
        currentSessionId.trim() &&
        lastBehSessionId.trim() === currentSessionId.trim()
    ) {
        return { apply: false, reason: "same_session" };
    }

    return { apply: true, reason: null };
}

export function buildBehaviourPayload({
    progress = null,
    events = [],
    now = new Date(),
    windowDays = WINDOW_DAYS,
    currentM = null,
} = {}) {
    const nowDate = now instanceof Date ? now : new Date(now);
    const nowMs = Number.isNaN(nowDate.getTime()) ? Date.now() : nowDate.getTime();
    const windowStartMs = nowMs - windowDays * MS_PER_DAY;

    const deduped = dedupeEvents(events);

    const inWindow = [];
    const sessionDayKeys = new Set();
    const viewedModules = new Set();
    let skips = 0;
    let conceptOpens = 0;
    let videoEngagedMs = 0;
    let hasVideoWatchSummary = false;
    let nonVideoActiveMs = 0;
    let videoFallbackActiveMs = 0;
    let latestEventAt = null;
    let latestSessionId = null;

    for (const ev of deduped) {
        const ts = getEventTimestamp(ev);
        if (!ts) continue;
        const tsMs = ts.getTime();
        if (tsMs < windowStartMs || tsMs > nowMs) continue;

        inWindow.push(ev);
        sessionDayKeys.add(toUtcDayKey(ts));

        if (!latestEventAt || tsMs > latestEventAt.getTime()) {
            latestEventAt = ts;
            latestSessionId =
                typeof ev.sessionId === "string" && ev.sessionId.trim()
                    ? ev.sessionId.trim()
                    : null;
        }

        if (ev.type === "skip") {
            skips += 1;
        }
        if (ev.type === "concept_open") {
            conceptOpens += 1;
        }

        if (
            VIEW_EVENT_TYPES.has(ev.type) &&
            typeof ev.moduleType === "string" &&
            VALID_MODULES.has(ev.moduleType)
        ) {
            viewedModules.add(ev.moduleType);
        }

        if (ev.type === "video_watch_summary" && ev.value && typeof ev.value === "object") {
            const engagedRaw = Number(ev.value.engagedMs);
            if (Number.isFinite(engagedRaw) && engagedRaw >= 0) {
                hasVideoWatchSummary = true;
                videoEngagedMs += Math.min(engagedRaw, MAX_EVENT_DURATION_MS);
            }
        } else if (ev.type === "module_view") {
            const ms = sanitizePositiveMs(ev.durationMs);
            if (ev.moduleType === "video") {
                videoFallbackActiveMs += ms;
            } else {
                nonVideoActiveMs += ms;
            }
        }
    }

    const totalEvents = inWindow.length;
    const sessionDays = sessionDayKeys.size;

    if (totalEvents < MIN_BEH_EVENTS || sessionDays < MIN_SESSION_DAYS) {
        return {
            sufficient: false,
            reason: totalEvents < MIN_BEH_EVENTS ? "insufficient_events" : "insufficient_session_days",
            payload: null,
            B: null,
            skipRate: computeSkipRate(skips, viewedModules.size),
            latestEventAt,
            latestSessionId,
            eventCount: totalEvents,
            sessionDays,
        };
    }

    const activeMs = nonVideoActiveMs + (hasVideoWatchSummary ? videoEngagedMs : videoFallbackActiveMs);
    const timeRatio = Math.min(activeMs / EXPECTED_ACTIVE_MS_PER_NODE, 1);

    const completion =
        Number.isFinite(progress?.completionPct) && progress.completionPct >= 0
            ? clamp(progress.completionPct / 100, 0, 1)
            : null;

    const rawVisits =
        Number.isFinite(progress?.visits) && progress.visits >= 0
            ? progress.visits
            : conceptOpens;
    const revisits = Math.max(rawVisits - 1, 0);
    const revisitRatio = Math.min(revisits / R_CAP, 1);

    const itemsViewed = viewedModules.size;
    const skipRate = computeSkipRate(skips, itemsViewed);
    const sessionDayRatio = Math.min(sessionDays / SESSION_DAYS_CAP, 1);

    const payload = {
        completion,
        activeMs,
        timeRatio,
        revisits,
        revisitRatio,
        skips,
        itemsViewed,
        skipRate,
        sessionDays,
        sessionDayRatio,
        totalEvents,
        usedVideoEngagedTime: hasVideoWatchSummary,
        ...(completion !== null ? { artifactScore: completion } : {}),
    };

    const scoreResult = behaviourScore(payload, currentM);

    return {
        sufficient: true,
        reason: null,
        payload,
        B: scoreResult.score,
        scoreResult,
        skipRate,
        latestEventAt,
        latestSessionId,
        eventCount: totalEvents,
        sessionDays,
    };
}

export async function computeBehaviourEvent(userId, topicKey, nodeId, options = {}) {
    const cleanTopicKey = String(topicKey ?? "").trim().toLowerCase();
    const cleanNodeId = String(nodeId ?? "").trim();

    if (!userId || !cleanTopicKey || !cleanNodeId) {
        return {
            sufficient: false,
            reason: "invalid_key",
            payload: null,
            B: null,
            shouldApply: false,
        };
    }

    const now = options.now ? new Date(options.now) : new Date();
    const windowDays = Number.isFinite(options.windowDays) ? options.windowDays : WINDOW_DAYS;
    const windowStart = new Date(now.getTime() - windowDays * MS_PER_DAY);

    const deps = options.deps || {};
    const ProgressModel = deps.LearningProgress || LearningProgress;
    const EventModel = deps.BehaviorEvent || BehaviorEvent;
    const MasteryModel = deps.ConceptMastery || ConceptMastery;

    const ownerId = toObjectId(userId);
    const topicRegex = new RegExp(`^${escapeRegex(cleanTopicKey)}$`, "i");
    const conceptId = `${cleanTopicKey}::${cleanNodeId}`;

    const [progress, events, masteryDoc] = await Promise.all([
        ProgressModel.findOne({
            userId: ownerId,
            topic: topicRegex,
            nodeId: cleanNodeId,
        }).lean(),
        EventModel.find({
            userId: ownerId,
            topic: topicRegex,
            nodeId: cleanNodeId,
            $or: [
                { clientTs: { $gte: windowStart } },
                { createdAt: { $gte: windowStart } },
            ],
        }).lean(),
        options.lastBehAt !== undefined && options.currentM !== undefined
            ? Promise.resolve(null)
            : MasteryModel.findOne({ userId: ownerId, conceptId }).lean(),
    ]);

    const currentM =
        options.currentM !== undefined
            ? options.currentM
            : masteryDoc?.m ?? null;

    const built = buildBehaviourPayload({
        progress,
        events,
        now,
        windowDays,
        currentM,
    });

    const lastBehAt =
        options.lastBehAt !== undefined
            ? options.lastBehAt
            : masteryDoc?.lastBehAt ?? null;
    const lastBehSessionId =
        options.lastBehSessionId !== undefined
            ? options.lastBehSessionId
            : extractLastBehSessionId(masteryDoc);

    if (!built.sufficient) {
        return {
            sufficient: false,
            reason: built.reason,
            payload: null,
            B: null,
            shouldApply: false,
            skipReason: built.reason,
            eventCount: built.eventCount,
            sessionDays: built.sessionDays,
            lastBehAt,
        };
    }

    const idempotency = shouldApplyBehaviour({
        lastBehAt,
        latestEventAt: built.latestEventAt,
        lastBehSessionId,
        currentSessionId: built.latestSessionId,
    });

    return {
        sufficient: true,
        payload: built.payload,
        B: built.B,
        shouldApply: idempotency.apply,
        skipReason: idempotency.reason,
        latestEventAt: built.latestEventAt,
        latestSessionId: built.latestSessionId,
        eventCount: built.eventCount,
        sessionDays: built.sessionDays,
        lastBehAt,
    };
}
