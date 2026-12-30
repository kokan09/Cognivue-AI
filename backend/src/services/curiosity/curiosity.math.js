import {
    DAILY_POSITIVE_CAP,
    DECAY_LAMBDA_PER_DAY,
    DISENGAGEMENT_BETA,
    ENGAGEMENT_THRESHOLDS,
    EVENT_CLASSIFICATION,
    MS_PER_DAY,
    REPEAT_DAMPING,
    SCORE_SATURATION_SCALE,
    TREND_EPSILON,
    WINDOWS_DAYS,
    CONFIDENCE_SCALE,
    CONFIDENCE_LABELS,
} from "./curiosity.config.js";

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

export function getEventTimestamp(ev) {
    const candidates = [ev?.clientTs, ev?.createdAt];
    for (const raw of candidates) {
        if (!raw) continue;
        const d = raw instanceof Date ? raw : new Date(raw);
        if (!Number.isNaN(d.getTime())) return d;
    }
    return null;
}

export function toUtcDayKey(date) {
    const d = date instanceof Date ? date : new Date(date);
    return d.toISOString().slice(0, 10);
}

export function buildEventFingerprint(ev) {
    if (typeof ev?.eventId === "string" && ev.eventId.trim()) {
        return `id:${ev.eventId.trim()}`;
    }
    if (
        ev?.value &&
        typeof ev.value === "object" &&
        typeof ev.value.eventId === "string" &&
        ev.value.eventId.trim()
    ) {
        return `id:${ev.value.eventId.trim()}`;
    }
    const ts = getEventTimestamp(ev);
    const tsMs = ts ? ts.getTime() : 0;
    const type = String(ev?.type || "").trim();
    const topic = String(ev?.topic || "").trim().toLowerCase();
    const nodeId = String(ev?.nodeId || "").trim();
    const moduleType = String(ev?.moduleType || "").trim();
    const sessionId = String(ev?.sessionId || "").trim();
    return `${type}|${topic}|${nodeId}|${moduleType}|${sessionId}|${tsMs}`;
}

/**
 * Deduplicates events deterministically and returns them sorted ascending by timestamp.
 */
export function normalizeAndSortEvents(events = []) {
    if (!Array.isArray(events)) return [];
    const seen = new Set();
    const valid = [];

    for (const ev of events) {
        if (!ev || typeof ev !== "object" || typeof ev.type !== "string") continue;
        const ts = getEventTimestamp(ev);
        if (!ts) continue;
        const fp = buildEventFingerprint(ev);
        if (seen.has(fp)) continue;
        seen.add(fp);
        valid.push({ ev, ts, tsMs: ts.getTime() });
    }

    valid.sort((a, b) => a.tsMs - b.tsMs);
    return valid;
}

/**
 * Computes the base signed weight and category of a single BehaviorEvent.
 */
export function scoreSingleEvent(ev) {
    const meta = EVENT_CLASSIFICATION[ev?.type] || { category: "neutral", baseWeight: 0 };
    const { category, baseWeight } = meta;

    if (category === "neutral" || baseWeight === 0) {
        return { category, weight: 0, qualifies: false };
    }

    if (category === "disengagement") {
        return { category, weight: baseWeight, qualifies: true };
    }

    // Refine engagement signals using actual duration/depth/engagement quality
    if (ev.type === "module_view") {
        const ms = Number(ev.durationMs) || 0;
        if (ms >= ENGAGEMENT_THRESHOLDS.sustainedModuleViewMs) {
            return { category, weight: baseWeight, qualifies: true };
        }
        if (ms >= ENGAGEMENT_THRESHOLDS.minModuleViewMs) {
            return { category, weight: baseWeight * 0.375, qualifies: true };
        }
        return { category, weight: 0, qualifies: false };
    }

    if (ev.type === "concept_close") {
        const ms = Number(ev.durationMs) || 0;
        if (ms >= ENGAGEMENT_THRESHOLDS.minConceptCloseMs) {
            return { category, weight: baseWeight, qualifies: true };
        }
        return { category, weight: 0, qualifies: false };
    }

    if (ev.type === "scroll_depth") {
        const depth =
            ev.value && typeof ev.value === "object"
                ? Number(ev.value.depth ?? ev.value.maxDepth)
                : Number(ev.value);
        if (!Number.isFinite(depth) || depth <= 0) {
            return { category, weight: 0, qualifies: false };
        }
        const weight = depth >= ENGAGEMENT_THRESHOLDS.highScrollDepth
            ? baseWeight
            : baseWeight * 0.43;
        return { category, weight, qualifies: true };
    }

    if (ev.type === "video_watch_summary") {
        const engagedMs = Number(ev.value?.engagedMs) || 0;
        const playedMs = Number(ev.value?.playedMs) || 0;
        if (engagedMs <= 0) {
            return { category, weight: 0, qualifies: false };
        }
        const ratio = playedMs > 0 ? clamp(engagedMs / playedMs, 0, 1) : 0.5;
        return { category, weight: baseWeight * ratio, qualifies: ratio >= 0.2 };
    }

    return { category, weight: baseWeight, qualifies: true };
}

/**
 * Exponential time-decay kernel: w(deltaDays) = exp(-lambda * deltaDays).
 */
export function exponentialDecayWeight(deltaDays, lambda = DECAY_LAMBDA_PER_DAY) {
    if (!Number.isFinite(deltaDays) || deltaDays <= 0) return 1;
    if (!Number.isFinite(lambda) || lambda <= 0) return 1;
    return Math.exp(-lambda * deltaDays);
}

/**
 * Diminishing-returns factor for repeated occurrences of the same event type on one day.
 */
export function repetitionFactor(occurrenceIndex, damping = REPEAT_DAMPING) {
    const idx = Number.isFinite(occurrenceIndex) && occurrenceIndex > 1 ? occurrenceIndex : 1;
    return 1 / (1 + damping * (idx - 1));
}

/**
 * Soft exponential saturation for daily positive signal mass.
 */
export function saturateDailyPositive(rawPositive, cap = DAILY_POSITIVE_CAP) {
    if (!Number.isFinite(rawPositive) || rawPositive <= 0) return 0;
    return cap * (1 - Math.exp(-rawPositive / cap));
}

/**
 * Aggregates chronologically sorted events into UTC-day buckets with diminishing returns
 * and soft daily saturation caps.
 */
export function aggregateDailyBuckets(sortedEntries = [], maxTimestampMs = Infinity) {
    const buckets = new Map(); // dayKey -> bucket
    const counts = {
        totalEvents: 0,
        qualifyingEvents: 0,
        exploratoryEvents: 0,
        engagementEvents: 0,
        assessmentEvents: 0,
        disengagementEvents: 0,
    };

    let lastExploratoryTs = null;
    let lastMeaningfulTs = null;

    for (const entry of sortedEntries) {
        if (entry.tsMs > maxTimestampMs) continue;
        counts.totalEvents += 1;

        const { category, weight, qualifies } = scoreSingleEvent(entry.ev);
        if (!qualifies || weight <= 0) continue;

        counts.qualifyingEvents += 1;
        if (category === "exploratory") {
            counts.exploratoryEvents += 1;
            if (!lastExploratoryTs || entry.tsMs > lastExploratoryTs.getTime()) {
                lastExploratoryTs = entry.ts;
            }
            if (!lastMeaningfulTs || entry.tsMs > lastMeaningfulTs.getTime()) {
                lastMeaningfulTs = entry.ts;
            }
        } else if (category === "engagement") {
            counts.engagementEvents += 1;
            if (!lastMeaningfulTs || entry.tsMs > lastMeaningfulTs.getTime()) {
                lastMeaningfulTs = entry.ts;
            }
        } else if (category === "assessment") {
            counts.assessmentEvents += 1;
            if (!lastMeaningfulTs || entry.tsMs > lastMeaningfulTs.getTime()) {
                lastMeaningfulTs = entry.ts;
            }
        } else if (category === "disengagement") {
            counts.disengagementEvents += 1;
        }

        const dayKey = toUtcDayKey(entry.ts);
        let bucket = buckets.get(dayKey);
        if (!bucket) {
            bucket = {
                dayKey,
                dayTsMs: entry.tsMs,
                typeCounts: new Map(),
                rawPositive: 0,
                rawNegative: 0,
                exploratoryRaw: 0,
                engagementRaw: 0,
                assessmentRaw: 0,
            };
            buckets.set(dayKey, bucket);
        } else if (entry.tsMs > bucket.dayTsMs) {
            bucket.dayTsMs = entry.tsMs;
        }

        const prevCount = bucket.typeCounts.get(entry.ev.type) || 0;
        const nextCount = prevCount + 1;
        bucket.typeCounts.set(entry.ev.type, nextCount);
        const effWeight = weight * repetitionFactor(nextCount);

        if (category === "disengagement") {
            bucket.rawNegative += effWeight;
        } else {
            bucket.rawPositive += effWeight;
            if (category === "exploratory") bucket.exploratoryRaw += effWeight;
            else if (category === "engagement") bucket.engagementRaw += effWeight;
            else if (category === "assessment") bucket.assessmentRaw += effWeight;
        }
    }

    const dayList = [];
    for (const bucket of buckets.values()) {
        const saturatedPos = saturateDailyPositive(bucket.rawPositive);
        const net = Math.max(0, saturatedPos - DISENGAGEMENT_BETA * bucket.rawNegative);
        dayList.push({
            dayKey: bucket.dayKey,
            dayTsMs: bucket.dayTsMs,
            rawPositive: bucket.rawPositive,
            saturatedPositive: saturatedPos,
            negative: bucket.rawNegative,
            net,
            exploratoryRaw: bucket.exploratoryRaw,
            engagementRaw: bucket.engagementRaw,
            assessmentRaw: bucket.assessmentRaw,
        });
    }

    dayList.sort((a, b) => a.dayTsMs - b.dayTsMs);

    return {
        days: dayList,
        counts: {
            ...counts,
            distinctActiveDays: dayList.length,
        },
        lastExploratoryTs,
        lastMeaningfulTs,
    };
}

/**
 * Computes the time-decayed curiosity score in [0, 100] from daily buckets.
 */
export function computeDecayedScore(days = [], nowMs = Date.now(), lambda = DECAY_LAMBDA_PER_DAY) {
    let decayedPositive = 0;
    let decayedNegative = 0;

    for (const day of days) {
        const deltaDays = Math.max(0, (nowMs - day.dayTsMs) / MS_PER_DAY);
        const decay = exponentialDecayWeight(deltaDays, lambda);
        decayedPositive += day.saturatedPositive * decay;
        decayedNegative += day.negative * decay;
    }

    const netDecayed = Math.max(0, decayedPositive - DISENGAGEMENT_BETA * decayedNegative);
    const score = 100 * (1 - Math.exp(-netDecayed / SCORE_SATURATION_SCALE));
    return {
        curiosityScore: Math.round(clamp(score, 0, 100) * 10) / 10,
        decayedPositive,
        decayedNegative,
        netDecayed,
    };
}

/**
 * Computes normalized temporal activity intensities across short (7d), medium (30d),
 * and long (90d) windows, plus a non-overlapping baseline intensity [7d, 30d).
 */
export function computeWindowIntensities(days = [], nowMs = Date.now(), windows = WINDOWS_DAYS) {
    const shortDays = windows.short;
    const mediumDays = windows.medium;
    const longDays = windows.long;

    let shortSum = 0;
    let mediumSum = 0;
    let longSum = 0;
    let baselineSum = 0;
    let shortActiveDays = 0;

    for (const day of days) {
        const deltaDays = (nowMs - day.dayTsMs) / MS_PER_DAY;
        if (deltaDays < 0) continue;

        if (deltaDays < shortDays) {
            shortSum += day.net;
            if (day.net > 0) shortActiveDays += 1;
        }
        if (deltaDays < mediumDays) {
            mediumSum += day.net;
        }
        if (deltaDays >= shortDays && deltaDays < mediumDays) {
            baselineSum += day.net;
        }
        if (deltaDays < longDays) {
            longSum += day.net;
        }
    }

    const baselineSpan = Math.max(1, mediumDays - shortDays);
    const shortTermIntensity = shortSum / shortDays;
    const mediumTermIntensity = mediumSum / mediumDays;
    const longTermIntensity = longSum / longDays;
    const priorBaselineIntensity = baselineSum / baselineSpan;

    return {
        shortTermIntensity: Math.round(shortTermIntensity * 1000) / 1000,
        mediumTermIntensity: Math.round(mediumTermIntensity * 1000) / 1000,
        longTermIntensity: Math.round(longTermIntensity * 1000) / 1000,
        priorBaselineIntensity: Math.round(priorBaselineIntensity * 1000) / 1000,
        shortActiveDays,
    };
}

/**
 * Normalized trend score in [-1, 1] comparing short-term intensity against prior/long baseline.
 */
export function computeCuriosityTrend(shortTermIntensity, priorBaselineIntensity, longTermIntensity) {
    const baseline = Math.max(priorBaselineIntensity || 0, longTermIntensity || 0);
    const s = Math.max(0, shortTermIntensity || 0);
    const denom = Math.max(s, baseline, TREND_EPSILON);
    const trend = (s - baseline) / denom;
    return Math.round(clamp(trend, -1, 1) * 1000) / 1000;
}

/**
 * Estimates confidence in [0, 1] from effective evidence volume (distinct days + weighted events).
 */
export function computeConfidence(counts = {}) {
    const exploratory = counts.exploratoryEvents || 0;
    const engagement = counts.engagementEvents || 0;
    const assessment = counts.assessmentEvents || 0;
    const distinctDays = counts.distinctActiveDays || 0;

    // Distinct days and exploratory events carry stronger weight for confidence
    const effectiveEvidence =
        Math.min(distinctDays, 10) * 0.65 +
        Math.min(exploratory, 12) * 0.45 +
        Math.min(engagement, 12) * 0.25 +
        Math.min(assessment, 8) * 0.1;

    if (effectiveEvidence <= 0) {
        return { confidence: 0, confidenceLabel: "none" };
    }

    const raw = clamp(1 - Math.exp(-effectiveEvidence / CONFIDENCE_SCALE), 0, 1);
    const confidence = Math.round(raw * 1000) / 1000;

    let confidenceLabel = "low";
    if (confidence >= CONFIDENCE_LABELS.mediumMax) confidenceLabel = "high";
    else if (confidence >= CONFIDENCE_LABELS.lowMax) confidenceLabel = "medium";

    return { confidence, confidenceLabel };
}
