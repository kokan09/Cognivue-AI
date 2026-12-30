import {
    DORMANCY,
    MAX_HISTORY_ENTRIES,
    MIN_EVIDENCE,
    MIN_SHORT_WINDOW_DAYS_FOR_INCREASING,
    MS_PER_DAY,
    RESURFACING,
    TREND_THRESHOLDS,
} from "./curiosity.config.js";
import {
    aggregateDailyBuckets,
    computeConfidence,
    computeCuriosityTrend,
    computeDecayedScore,
    computeWindowIntensities,
    normalizeAndSortEvents,
    scoreSingleEvent,
    toUtcDayKey,
} from "./curiosity.math.js";

function daysBetween(laterMs, earlierDateOrMs) {
    if (earlierDateOrMs === null || earlierDateOrMs === undefined) return null;
    const earlierMs = earlierDateOrMs instanceof Date ? earlierDateOrMs.getTime() : Number(earlierDateOrMs);
    if (!Number.isFinite(earlierMs)) return null;
    return Math.max(0, (laterMs - earlierMs) / MS_PER_DAY);
}

/**
 * Replays chronological events to detect historical dormancy gaps and subsequent
 * exploratory resurfacing without ever erasing prior dormancy history.
 */
export function detectDormancyAndResurfacing(sortedEntries = [], nowMs = Date.now(), priorHistory = []) {
    let hasEverBeenDormant = Array.isArray(priorHistory)
        && priorHistory.some((h) => h?.toState === "DORMANT" || h?.fromState === "DORMANT");
    const detectedTransitions = [];

    let lastMeaningfulTsMs = null;
    let lastExploratoryTsMs = null;
    let qualifyingSoFar = 0;
    const activeDaysSoFar = new Set();

    let inResurfacing = false;
    let resurfacingStartMs = null;
    let postReturnEvents = 0;
    const postReturnDays = new Set();
    let peakScoreSeen = 0;

    for (let i = 0; i < sortedEntries.length; i += 1) {
        const entry = sortedEntries[i];
        if (entry.tsMs > nowMs) break;

        const { category, weight, qualifies } = scoreSingleEvent(entry.ev);
        if (!qualifies || weight <= 0) continue;

        const gapSinceMeaningful = lastMeaningfulTsMs !== null
            ? (entry.tsMs - lastMeaningfulTsMs) / MS_PER_DAY
            : 0;
        const hadSufficientPriorHistory =
            qualifyingSoFar >= DORMANCY.minQualifyingEvents &&
            activeDaysSoFar.size >= DORMANCY.minDistinctDays;

        // If a concept with sufficient history experienced a gap >= dormancy threshold
        // before this new event, record the dormancy transition first.
        if (hadSufficientPriorHistory && gapSinceMeaningful >= DORMANCY.inactivityDays) {
            const dormantAt = new Date(lastMeaningfulTsMs + DORMANCY.inactivityDays * MS_PER_DAY);
            hasEverBeenDormant = true;
            inResurfacing = false;
            resurfacingStartMs = null;
            postReturnEvents = 0;
            postReturnDays.clear();

            detectedTransitions.push({
                t: dormantAt,
                fromState: null,
                toState: "DORMANT",
                reason: `No meaningful concept activity for ${Math.round(gapSinceMeaningful)} days after prior engagement.`,
                transitionKey: `DORMANT:${toUtcDayKey(dormantAt)}`,
            });

            // Voluntary exploratory return after dormancy triggers RESURFACING
            if (category === "exploratory") {
                inResurfacing = true;
                resurfacingStartMs = entry.tsMs;
                postReturnEvents = 1;
                postReturnDays.add(toUtcDayKey(entry.ts));

                detectedTransitions.push({
                    t: entry.ts,
                    fromState: "DORMANT",
                    toState: "RESURFACING",
                    reason: `Learner returned after dormancy with exploratory action (${entry.ev.type}).`,
                    transitionKey: `RESURFACING:${toUtcDayKey(entry.ts)}`,
                });
            }
        } else if (inResurfacing && category !== "disengagement") {
            postReturnEvents += 1;
            postReturnDays.add(toUtcDayKey(entry.ts));
            if (
                postReturnEvents >= RESURFACING.minPostReturnEvents &&
                postReturnDays.size >= RESURFACING.minPostReturnDays
            ) {
                inResurfacing = false;
            }
        }

        // Update running counters
        if (category !== "disengagement") {
            qualifyingSoFar += 1;
            activeDaysSoFar.add(toUtcDayKey(entry.ts));
            lastMeaningfulTsMs = entry.tsMs;
            if (category === "exploratory") {
                lastExploratoryTsMs = entry.tsMs;
            }
        }
        // Track rough peak proxy from cumulative daily count
        const roughPeak = Math.min(100, 100 * (1 - Math.exp(-qualifyingSoFar * 0.2)));
        if (roughPeak > peakScoreSeen) peakScoreSeen = roughPeak;
    }

    // Also check if an active resurfacing window has expired (still inside observation window)
    if (inResurfacing && resurfacingStartMs !== null) {
        const elapsedSinceReturn = (nowMs - resurfacingStartMs) / MS_PER_DAY;
        if (elapsedSinceReturn > RESURFACING.observationWindowDays) {
            inResurfacing = false;
        }
    }

    return {
        hasEverBeenDormant,
        isCurrentlyResurfacing: inResurfacing,
        resurfacingStartMs,
        postReturnEvents,
        postReturnDays: postReturnDays.size,
        detectedTransitions,
        lastExploratoryTsMs,
        lastMeaningfulTsMs,
        peakScoreSeen,
    };
}

/**
 * Classifies a concept's temporal curiosity state and builds human-readable explanations.
 */
export function evaluateConceptCuriosity(events = [], options = {}) {
    const nowDate = options.now ? new Date(options.now) : new Date();
    const nowMs = Number.isNaN(nowDate.getTime()) ? Date.now() : nowDate.getTime();
    const priorState = options.previousState || null;
    const priorHistory = Array.isArray(options.priorHistory) ? options.priorHistory : [];
    const lastPlatformActivity = options.lastPlatformActivity
        ? new Date(options.lastPlatformActivity)
        : null;

    const sorted = normalizeAndSortEvents(events);
    const { days, counts, lastExploratoryTs, lastMeaningfulTs } = aggregateDailyBuckets(sorted, nowMs);

    const daysSinceExploratory = daysBetween(nowMs, lastExploratoryTs);
    const daysSinceAnyConceptActivity = daysBetween(nowMs, lastMeaningfulTs);
    const daysSincePlatformActivity = daysBetween(nowMs, lastPlatformActivity);
    const platformInactive =
        daysSincePlatformActivity !== null && daysSincePlatformActivity >= DORMANCY.inactivityDays;

    // 1. No behavioral evidence at all (never treat as 0 curiosity or DORMANT)
    if (counts.totalEvents === 0 || counts.qualifyingEvents === 0) {
        return {
            curiosityScore: null,
            shortTermIntensity: 0,
            mediumTermIntensity: 0,
            longTermIntensity: 0,
            curiosityTrend: null,
            state: "NO_EVIDENCE",
            confidence: 0,
            confidenceLabel: "none",
            insufficientData: true,
            reasons: ["No qualifying interaction events recorded for this concept yet."],
            lastExploratoryActivity: null,
            lastMeaningfulActivity: null,
            evidenceSummary: {
                ...counts,
                shortTermActiveDays: 0,
                hasEverBeenDormant: false,
                platformInactive,
                daysSinceExploratory: null,
                daysSinceAnyConceptActivity: null,
                daysSincePlatformActivity: daysSincePlatformActivity !== null
                    ? Math.round(daysSincePlatformActivity * 10) / 10
                    : null,
            },
            history: [],
        };
    }

    const { curiosityScore } = computeDecayedScore(days, nowMs);
    const windows = computeWindowIntensities(days, nowMs);
    const curiosityTrend = computeCuriosityTrend(
        windows.shortTermIntensity,
        windows.priorBaselineIntensity,
        windows.longTermIntensity
    );
    const { confidence, confidenceLabel } = computeConfidence(counts);
    const replay = detectDormancyAndResurfacing(sorted, nowMs, priorHistory);

    const hasSufficientEvidence =
        counts.qualifyingEvents >= MIN_EVIDENCE.qualifyingEvents &&
        (counts.distinctActiveDays >= MIN_EVIDENCE.distinctDays ||
            counts.exploratoryEvents >= MIN_EVIDENCE.exploratoryAlternative);

    const hadSufficientDormancyHistory =
        counts.qualifyingEvents >= DORMANCY.minQualifyingEvents &&
        counts.distinctActiveDays >= DORMANCY.minDistinctDays &&
        (replay.peakScoreSeen >= DORMANCY.minPeakScore || curiosityScore >= 0);

    // Compute peak historical score across active days to guard dormancy
    let historicalPeak = curiosityScore;
    for (const day of days) {
        const atDay = computeDecayedScore(
            days.filter((d) => d.dayTsMs <= day.dayTsMs),
            day.dayTsMs
        );
        if (atDay.curiosityScore > historicalPeak) {
            historicalPeak = atDay.curiosityScore;
        }
    }

    let state;
    const reasons = [];
    let insufficientData = false;
    let finalConfidence = confidence;
    let finalConfidenceLabel = confidenceLabel;

    // 2. Insufficient evidence guard
    if (!hasSufficientEvidence) {
        state = "INSUFFICIENT_DATA";
        insufficientData = true;
        finalConfidenceLabel = "insufficient";
        reasons.push(
            `Only ${counts.qualifyingEvents} qualifying event(s) across ${counts.distinctActiveDays} day(s); more activity is needed before estimating a trend.`
        );
    } else if (
        // 3. Dormancy check (requires prior history + inactivity threshold + low decayed score)
        hadSufficientDormancyHistory &&
        historicalPeak >= DORMANCY.minPeakScore &&
        daysSinceAnyConceptActivity !== null &&
        daysSinceAnyConceptActivity >= DORMANCY.inactivityDays &&
        curiosityScore <= DORMANCY.maxDecayedScore
    ) {
        state = "DORMANT";
        reasons.push(
            `Prior interest observed (peak ${Math.round(historicalPeak)}/100), but no meaningful activity for ${Math.round(daysSinceAnyConceptActivity)} days.`
        );
        reasons.push(`Decayed curiosity intensity has fallen to ${curiosityScore}/100.`);
        if (platformInactive) {
            // Do not equate platform absence with psychological loss of interest
            finalConfidence = Math.round(finalConfidence * 0.65 * 1000) / 1000;
            finalConfidenceLabel = finalConfidence < 0.35 ? "low" : finalConfidenceLabel;
            reasons.push(
                "Learner has also been inactive on Cognivue overall; absence alone is not proof of lost interest."
            );
        }
    } else if (replay.isCurrentlyResurfacing) {
        // 4. Resurfacing check (exploratory return after prior dormancy)
        state = "RESURFACING";
        reasons.push("Concept previously reached a dormant period after earlier engagement.");
        reasons.push(
            `New voluntary exploratory activity detected (${replay.postReturnEvents} post-return event(s) across ${replay.postReturnDays} day(s)).`
        );
        reasons.push(
            `Sustained return across ${RESURFACING.minPostReturnDays}+ days and ${RESURFACING.minPostReturnEvents}+ events is required before transitioning to INCREASING or STABLE.`
        );
    } else if (
        // 5. Increasing check (positive trend + multi-day short window to avoid single-session spikes)
        curiosityTrend >= TREND_THRESHOLDS.increasing &&
        windows.shortActiveDays >= MIN_SHORT_WINDOW_DAYS_FOR_INCREASING &&
        counts.exploratoryEvents > 0
    ) {
        state = "INCREASING";
        reasons.push(
            `Recent 7-day activity intensity (${windows.shortTermIntensity}) is above the prior baseline (${Math.max(windows.priorBaselineIntensity, windows.longTermIntensity).toFixed(3)}).`
        );
        reasons.push(
            `Activity spans ${windows.shortActiveDays} distinct day(s) in the last 7 days with ${counts.exploratoryEvents} exploratory signal(s).`
        );
    } else if (
        // 6. Declining check
        curiosityTrend <= TREND_THRESHOLDS.declining
    ) {
        state = "DECLINING";
        reasons.push(
            `Recent 7-day activity intensity (${windows.shortTermIntensity}) dropped below the prior baseline (${Math.max(windows.priorBaselineIntensity, windows.longTermIntensity).toFixed(3)}).`
        );
        if (daysSinceExploratory !== null && daysSinceExploratory >= 7) {
            reasons.push(
                `No voluntary exploratory actions recorded in the last ${Math.floor(daysSinceExploratory)} days.`
            );
        }
        if (counts.disengagementEvents > 0) {
            reasons.push(
                `${counts.disengagementEvents} weak disengagement signal(s) (e.g., skips or unsaves) were observed.`
            );
        }
    } else {
        // 7. Stable (also catches single-day bursts that cannot yet be called sustained INCREASING)
        state = "STABLE";
        if (
            curiosityTrend >= TREND_THRESHOLDS.increasing &&
            windows.shortActiveDays < MIN_SHORT_WINDOW_DAYS_FOR_INCREASING
        ) {
            reasons.push(
                "Recent activity occurred in a single day; sustained multi-day exploration is needed before classifying as INCREASING."
            );
        } else if (counts.exploratoryEvents === 0 && counts.assessmentEvents > 0) {
            reasons.push(
                "Activity is driven mainly by assessment tasks rather than voluntary exploration, so curiosity is treated conservatively as STABLE."
            );
        } else {
            reasons.push(
                `Short-term activity (${windows.shortTermIntensity}) remains consistent with the longer-term baseline (${Math.max(windows.priorBaselineIntensity, windows.longTermIntensity).toFixed(3)}).`
            );
        }
    }

    // Build merged, deduplicated transition history preserving prior dormancy records
    const mergedHistory = mergeTransitionHistory(
        priorHistory,
        replay.detectedTransitions,
        {
            t: nowDate,
            fromState: priorState,
            toState: state,
            curiosityScore,
            trend: curiosityTrend,
            confidence: finalConfidence,
            reason: reasons[0] || "",
        }
    );

    return {
        curiosityScore,
        shortTermIntensity: windows.shortTermIntensity,
        mediumTermIntensity: windows.mediumTermIntensity,
        longTermIntensity: windows.longTermIntensity,
        curiosityTrend,
        state,
        confidence: finalConfidence,
        confidenceLabel: finalConfidenceLabel,
        insufficientData,
        reasons,
        lastExploratoryActivity: lastExploratoryTs,
        lastMeaningfulActivity: lastMeaningfulTs,
        evidenceSummary: {
            ...counts,
            shortTermActiveDays: windows.shortActiveDays,
            hasEverBeenDormant: replay.hasEverBeenDormant || state === "DORMANT",
            platformInactive,
            daysSinceExploratory: daysSinceExploratory !== null
                ? Math.round(daysSinceExploratory * 10) / 10
                : null,
            daysSinceAnyConceptActivity: daysSinceAnyConceptActivity !== null
                ? Math.round(daysSinceAnyConceptActivity * 10) / 10
                : null,
            daysSincePlatformActivity: daysSincePlatformActivity !== null
                ? Math.round(daysSincePlatformActivity * 10) / 10
                : null,
        },
        history: mergedHistory,
    };
}

/**
 * Merges historical transitions with newly detected replay transitions and the current state,
 * preventing duplicate entries for repeated processing on the same UTC day/state.
 */
export function mergeTransitionHistory(priorHistory = [], detectedTransitions = [], currentSnapshot = null) {
    const byKey = new Map();
    const out = [];

    const pushUnique = (entry) => {
        if (!entry || !entry.toState || !entry.transitionKey) return;
        if (byKey.has(entry.transitionKey)) return;
        byKey.set(entry.transitionKey, true);
        out.push({
            t: entry.t instanceof Date ? entry.t : new Date(entry.t),
            fromState: entry.fromState || null,
            toState: entry.toState,
            curiosityScore: entry.curiosityScore ?? null,
            trend: entry.trend ?? null,
            confidence: entry.confidence ?? 0,
            reason: entry.reason || "",
            transitionKey: entry.transitionKey,
        });
    };

    for (const h of priorHistory) {
        if (!h) continue;
        const tDate = h.t ? new Date(h.t) : new Date();
        const key = h.transitionKey || `${h.toState}:${toUtcDayKey(tDate)}`;
        pushUnique({ ...h, t: tDate, transitionKey: key });
    }

    for (const d of detectedTransitions) {
        pushUnique(d);
    }

    out.sort((a, b) => a.t.getTime() - b.t.getTime());

    if (currentSnapshot && currentSnapshot.toState) {
        const last = out[out.length - 1];
        const curDate = currentSnapshot.t instanceof Date
            ? currentSnapshot.t
            : new Date(currentSnapshot.t);
        const transitionKey = `${currentSnapshot.toState}:${toUtcDayKey(curDate)}`;

        // Only append if state actually changed or no entry exists yet
        if (!last || last.toState !== currentSnapshot.toState) {
            pushUnique({
                ...currentSnapshot,
                fromState: last ? last.toState : currentSnapshot.fromState || null,
                t: curDate,
                transitionKey,
            });
        }
    }

    out.sort((a, b) => a.t.getTime() - b.t.getTime());
    return out.slice(-MAX_HISTORY_ENTRIES);
}
