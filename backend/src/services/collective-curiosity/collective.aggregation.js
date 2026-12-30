import BehaviorEvent from "../../models/BehaviorEvent.model.js";
import CollectiveActivity from "../../models/CollectiveActivity.model.js";
import { EVENT_CLASSIFICATION } from "../curiosity/curiosity.config.js";
import {
    CATEGORY_WEIGHTS,
    MIN_ACTIVE_POPULATION,
    MIN_COHORT_SIZE,
    MIN_CONCEPT_CLOSE_MS,
    MIN_MODULE_VIEW_MS,
    MS_PER_DAY,
    WINDOWS_DAYS,
} from "./collective.config.js";
import { computeNormalizedInterest } from "./collective.math.js";

function roundTo(value, decimals = 2) {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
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

export function getUtcDayBucket(date) {
    const d = date instanceof Date ? date : new Date(date);
    const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    return {
        timeBucket: start.toISOString().slice(0, 10),
        bucketStart: start,
    };
}

export function getIsoWeekBucket(date) {
    const d = date instanceof Date ? date : new Date(date);
    const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const dayNum = target.getUTCDay() || 7; // Mon=1 .. Sun=7
    target.setUTCDate(target.getUTCDate() - (dayNum - 1));
    const weekStart = new Date(target);

    // ISO-8601 week numbering based on Thursday of the week
    const thursday = new Date(weekStart);
    thursday.setUTCDate(thursday.getUTCDate() + 3);
    const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((thursday - yearStart) / MS_PER_DAY + 1) / 7);
    const timeBucket = `${thursday.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;

    return { timeBucket, bucketStart: weekStart };
}

export function getTimeBucket(date, bucketType = "weekly") {
    return bucketType === "daily" ? getUtcDayBucket(date) : getIsoWeekBucket(date);
}

/**
 * Classifies a BehaviorEvent using the existing CDM EVENT_CLASSIFICATION table (read-only).
 * Never invents event types and discounts mandatory assessment activity.
 */
export function classifyPopulationEvent(ev) {
    if (!ev || typeof ev.type !== "string") {
        return { category: "neutral", weight: 0, qualifies: false };
    }
    const meta = EVENT_CLASSIFICATION[ev.type];
    if (!meta) {
        return { category: "neutral", weight: 0, qualifies: false };
    }

    const catWeight = CATEGORY_WEIGHTS[meta.category] ?? 0;
    if (catWeight <= 0) {
        return { category: meta.category, weight: 0, qualifies: false };
    }

    // Filter out accidental ultra-short passive views so noise does not inflate interest
    if (ev.type === "module_view") {
        const dur = Number(ev.durationMs);
        if (Number.isFinite(dur) && dur > 0 && dur < MIN_MODULE_VIEW_MS) {
            return { category: meta.category, weight: 0, qualifies: false };
        }
    }
    if (ev.type === "concept_close") {
        const dur = Number(ev.durationMs);
        if (Number.isFinite(dur) && dur > 0 && dur < MIN_CONCEPT_CLOSE_MS) {
            return { category: meta.category, weight: 0, qualifies: false };
        }
    }
    if (ev.type === "video_watch_summary" && ev.value && typeof ev.value === "object") {
        const engagedMs = Number(ev.value.engagedMs);
        if (Number.isFinite(engagedMs) && engagedMs <= 0) {
            return { category: meta.category, weight: 0, qualifies: false };
        }
    }

    return {
        category: meta.category,
        weight: catWeight,
        qualifies: true,
    };
}

function getLearnerKey(ev) {
    const raw = ev?.userId;
    if (!raw) return null;
    return String(raw).trim() || null;
}

/**
 * Pure, DB-free population aggregation.
 *
 * Guarantees:
 * - Out-of-order events are bucketed strictly by event timestamp and sorted chronologically.
 * - One learner generating 100 events counts ONCE per (concept, timeBucket) for U(c,t)
 *   and at most once per category (exploratory / engagement / assessment).
 * - Learner Sets exist ONLY in local memory and are NEVER returned or persisted.
 * - Cohort privacy suppression omits counts below minCohort / minActivePopulation.
 */
export function buildTimeBucketsFromEvents(events = [], options = {}) {
    const bucketType = options.bucketType === "daily" ? "daily" : "weekly";
    const nowDate = options.now ? new Date(options.now) : new Date();
    const nowMs = Number.isNaN(nowDate.getTime()) ? Date.now() : nowDate.getTime();
    const windowDays = Number.isFinite(options.windowDays) ? options.windowDays : WINDOWS_DAYS.long;
    const windowStartMs = nowMs - windowDays * MS_PER_DAY;
    const minCohort = Number.isFinite(options.minCohort) ? options.minCohort : MIN_COHORT_SIZE;
    const minActivePop = Number.isFinite(options.minActivePopulation)
        ? options.minActivePopulation
        : MIN_ACTIVE_POPULATION;

    // Track distinct active platform learners per time bucket: timeBucket -> Set<learnerKey>
    const activePopByBucket = new Map();
    const bucketStartByKey = new Map();

    // Track per-concept per-bucket anonymized accumulator
    // key: `${conceptId}\0${timeBucket}`
    const conceptBuckets = new Map();

    for (const ev of events) {
        if (!ev || typeof ev !== "object") continue;
        const learnerKey = getLearnerKey(ev);
        if (!learnerKey) continue;

        const ts = getEventTimestamp(ev);
        if (!ts) continue;
        const tsMs = ts.getTime();
        if (tsMs < windowStartMs || tsMs > nowMs) continue;

        const { timeBucket, bucketStart } = getTimeBucket(ts, bucketType);
        if (!activePopByBucket.has(timeBucket)) {
            activePopByBucket.set(timeBucket, new Set());
            bucketStartByKey.set(timeBucket, bucketStart);
        }
        // Any valid platform event counts toward eligible active population A(t)
        activePopByBucket.get(timeBucket).add(learnerKey);

        const rawTopic = typeof ev.topic === "string" ? ev.topic.trim() : "";
        const rawNodeId = typeof ev.nodeId === "string" ? ev.nodeId.trim() : "";
        if (!rawTopic || !rawNodeId) continue;

        const { category, qualifies } = classifyPopulationEvent(ev);
        if (!qualifies) continue;

        const topicKey = rawTopic.toLowerCase();
        const conceptId = `${topicKey}::${rawNodeId}`;
        const accKey = `${conceptId}\0${timeBucket}`;

        let acc = conceptBuckets.get(accKey);
        if (!acc) {
            acc = {
                conceptId,
                topicKey,
                topic: rawTopic,
                nodeId: rawNodeId,
                nodeTitle: typeof ev.nodeTitle === "string" && ev.nodeTitle.trim() ? ev.nodeTitle.trim() : rawNodeId,
                timeBucket,
                bucketType,
                bucketStart,
                // In-memory Sets only — NEVER returned or stored
                uniqueSet: new Set(),
                exploratorySet: new Set(),
                engagementSet: new Set(),
                assessmentSet: new Set(),
            };
            conceptBuckets.set(accKey, acc);
        } else if (typeof ev.nodeTitle === "string" && ev.nodeTitle.trim()) {
            acc.nodeTitle = ev.nodeTitle.trim();
        }

        acc.uniqueSet.add(learnerKey);
        if (category === "exploratory") acc.exploratorySet.add(learnerKey);
        else if (category === "engagement") acc.engagementSet.add(learnerKey);
        else if (category === "assessment") acc.assessmentSet.add(learnerKey);
    }

    const records = [];
    for (const acc of conceptBuckets.values()) {
        const activeSet = activePopByBucket.get(acc.timeBucket);
        const activePopulation = activeSet ? activeSet.size : 0;
        const uniqueLearners = acc.uniqueSet.size;

        const isZeroPop = activePopulation <= 0;
        const isSuppressed = isZeroPop || activePopulation < minActivePop || uniqueLearners < minCohort;

        const exploratoryActivity = acc.exploratorySet.size;
        const engagementActivity = acc.engagementSet.size;
        const assessmentActivity = acc.assessmentSet.size;
        const totalWeightedInterest = roundTo(
            exploratoryActivity * CATEGORY_WEIGHTS.exploratory +
                engagementActivity * CATEGORY_WEIGHTS.engagement +
                assessmentActivity * CATEGORY_WEIGHTS.assessment,
            2
        );

        const normalizedInterest = isSuppressed
            ? null
            : computeNormalizedInterest(uniqueLearners, activePopulation);

        records.push({
            conceptId: acc.conceptId,
            topicKey: acc.topicKey,
            topic: acc.topic,
            nodeId: acc.nodeId,
            nodeTitle: acc.nodeTitle,
            timeBucket: acc.timeBucket,
            bucketType: acc.bucketType,
            bucketStart: acc.bucketStart,
            uniqueLearners: isSuppressed ? null : uniqueLearners,
            activePopulation: isSuppressed ? null : activePopulation,
            normalizedInterest,
            exploratoryActivity: isSuppressed ? 0 : exploratoryActivity,
            engagementActivity: isSuppressed ? 0 : engagementActivity,
            assessmentActivity: isSuppressed ? 0 : assessmentActivity,
            totalWeightedInterest: isSuppressed ? 0 : totalWeightedInterest,
            suppressed: isSuppressed,
            dataQuality: isZeroPop ? "zero_population" : isSuppressed ? "suppressed" : "ok",
        });
    }

    records.sort((a, b) => {
        const timeDiff = a.bucketStart.getTime() - b.bucketStart.getTime();
        if (timeDiff !== 0) return timeDiff;
        return a.conceptId.localeCompare(b.conceptId);
    });

    const activePopulations = {};
    for (const [tb, set] of activePopByBucket.entries()) {
        activePopulations[tb] = set.size >= minActivePop ? set.size : null;
    }

    return {
        records,
        bucketType,
        activePopulations,
    };
}

/**
 * Queries BehaviorEvent within the analysis window, aggregates population-level
 * buckets strictly without persisting user IDs, and idempotently upserts CollectiveActivity.
 */
export async function aggregateCollectiveActivity(options = {}) {
    const bucketType = options.bucketType === "daily" ? "daily" : "weekly";
    const now = options.now ? new Date(options.now) : new Date();
    const windowDays = Number.isFinite(options.windowDays) ? options.windowDays : WINDOWS_DAYS.long;
    const windowStart = new Date(now.getTime() - windowDays * MS_PER_DAY);

    const deps = options.deps || {};
    const EventModel = deps.BehaviorEvent || BehaviorEvent;
    const ActivityModel = deps.CollectiveActivity || CollectiveActivity;

    const query = {
        $or: [
            { clientTs: { $gte: windowStart, $lte: now } },
            { createdAt: { $gte: windowStart, $lte: now } },
        ],
    };

    const events = await EventModel.find(query)
        .select("userId type topic nodeId nodeTitle durationMs value clientTs createdAt")
        .lean();

    const { records } = buildTimeBucketsFromEvents(events, {
        bucketType,
        now,
        windowDays,
        minCohort: options.minCohort,
        minActivePopulation: options.minActivePopulation,
    });

    if (records.length === 0) {
        return { aggregated: 0, records: [], bucketType };
    }

    // Idempotent upsert keyed strictly on (topicKey, nodeId, bucketType, timeBucket)
    const ops = records.map((rec) => ({
        updateOne: {
            filter: {
                topicKey: rec.topicKey,
                nodeId: rec.nodeId,
                bucketType: rec.bucketType,
                timeBucket: rec.timeBucket,
            },
            update: { $set: rec },
            upsert: true,
        },
    }));

    await ActivityModel.bulkWrite(ops, { ordered: false });

    return {
        aggregated: records.length,
        records,
        bucketType,
    };
}
