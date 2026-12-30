import {
    MAX_WAVE_HISTORY_ENTRIES,
    MIN_COHORT_SIZE,
    SUPPRESSION_MESSAGE,
    WAVE_THRESHOLDS,
} from "./collective.config.js";
import {
    computeBaseline,
    computeDirectionalStreaks,
    computeEWMA,
    computeGrowthRate,
    computeModifiedZScore,
    computeWaveConfidence,
} from "./collective.math.js";
import { detectBurst } from "./burstDetection.service.js";

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function roundTo(value, decimals = 2) {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
}

/**
 * Classifies a concept's collective curiosity wave state from an ordered sequence
 * of population-level time buckets (oldest -> newest).
 *
 * Strictly distinguishes:
 * - Suppressed small cohorts (< MIN_COHORT_SIZE)
 * - Insufficient historical baseline (cold-start concepts)
 * - Historically popular steady concepts (NOT classified as EMERGING)
 * - Temporary single-bucket spikes vs. sustained ACCELERATING waves
 * - EMERGING, ACCELERATING, PEAK, STABILIZING, DECLINING
 */
export function evaluateCollectiveWave(buckets = [], options = {}) {
    const previousState = options.previousState || null;
    const priorHistory = Array.isArray(options.priorHistory) ? options.priorHistory : [];
    const minCohort = Number.isFinite(options.minCohort) ? options.minCohort : MIN_COHORT_SIZE;
    const nowDate = options.now ? new Date(options.now) : new Date();

    const ordered = [...buckets]
        .filter((b) => b && b.timeBucket)
        .sort((a, b) => new Date(a.bucketStart).getTime() - new Date(b.bucketStart).getTime());

    if (ordered.length === 0) {
        return {
            waveState: "INSUFFICIENT_DATA",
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
            suppressed: false,
            isHistoricallyPopular: false,
            lastBucket: null,
            detectedAt: null,
            peakAt: null,
            reasons: ["No aggregated population activity recorded for this concept yet."],
            history: priorHistory,
            series: [],
        };
    }

    const latest = ordered[ordered.length - 1];
    const latestUnique = Number.isFinite(latest.uniqueLearners) ? latest.uniqueLearners : 0;

    // Privacy cohort suppression guard
    if (latest.suppressed || latestUnique < minCohort || !Number.isFinite(latest.normalizedInterest)) {
        const suppressedReason =
            latest.dataQuality === "zero_population"
                ? "No eligible active learner population recorded in the latest period."
                : SUPPRESSION_MESSAGE;
        return {
            waveState: "SUPPRESSED",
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
            suppressed: true,
            isHistoricallyPopular: false,
            lastBucket: latest.timeBucket,
            detectedAt: null,
            peakAt: null,
            reasons: [suppressedReason],
            history: priorHistory,
            series: [],
        };
    }

    // Build chronological interest series using unsuppressed buckets
    const interestSeries = ordered.map((b) =>
        b.suppressed || !Number.isFinite(b.normalizedInterest) ? null : b.normalizedInterest
    );
    const ewmaSeries = computeEWMA(interestSeries);
    const currentInterest = latest.normalizedInterest;
    const latestSmoothed = ewmaSeries[ewmaSeries.length - 1] ?? currentInterest;
    const prevSmoothed =
        ewmaSeries.length >= 2 && Number.isFinite(ewmaSeries[ewmaSeries.length - 2])
            ? ewmaSeries[ewmaSeries.length - 2]
            : null;

    // Historical baseline strictly excludes the latest observation
    const historicalValues = interestSeries.slice(0, -1).filter((v) => Number.isFinite(v));
    const baselineStats = computeBaseline(historicalValues);
    const isHistoricallyPopular =
        baselineStats.sufficient &&
        baselineStats.median >= WAVE_THRESHOLDS.popularBaselineFloor;

    const growthRate = baselineStats.sufficient
        ? computeGrowthRate(latestSmoothed, baselineStats.median)
        : null;
    const rawGrowthRate = baselineStats.sufficient
        ? computeGrowthRate(currentInterest, baselineStats.median)
        : null;

    const { zScore: anomalyScore, madZeroFallback } = computeModifiedZScore(
        currentInterest,
        baselineStats
    );

    const { upStreak, downStreak } = computeDirectionalStreaks(ewmaSeries);
    const momentum =
        prevSmoothed !== null
            ? computeGrowthRate(latestSmoothed, prevSmoothed)
            : null;

    const burst = detectBurst({
        anomalyScore,
        growthRate: rawGrowthRate,
        upStreak,
        baselineSufficient: baselineStats.sufficient,
    });

    const { confidence, confidenceLabel } = computeWaveConfidence({
        baselineBuckets: baselineStats.count,
        uniqueLearners: latestUnique,
        suppressed: false,
    });

    const recentWindowEwma = ewmaSeries.slice(-6).filter((v) => Number.isFinite(v));
    const localMax =
        recentWindowEwma.length > 0 ? Math.max(...recentWindowEwma) : latestSmoothed;
    const recentRawWindow = interestSeries.slice(-6).filter((v) => Number.isFinite(v));
    const rawLocalMax =
        recentRawWindow.length > 0 ? Math.max(...recentRawWindow) : currentInterest;
    const prevRaw =
        interestSeries.length >= 2 && Number.isFinite(interestSeries[interestSeries.length - 2])
            ? interestSeries[interestSeries.length - 2]
            : null;
    const rawMomentum =
        prevRaw !== null ? computeGrowthRate(currentInterest, prevRaw) : null;

    const nearLocalMax =
        (localMax > 0 && latestSmoothed / localMax >= WAVE_THRESHOLDS.peakNearMaxRatio) ||
        (rawLocalMax > 0 && currentInterest / rawLocalMax >= WAVE_THRESHOLDS.peakNearMaxRatio);

    const growthStalledOrReversed =
        (momentum !== null && momentum <= WAVE_THRESHOLDS.peakStallMomentum) ||
        (rawMomentum !== null && rawMomentum <= 0);

    const cooledFromPeak =
        rawLocalMax > 0 &&
        currentInterest <= rawLocalMax * 0.85 &&
        prevRaw !== null &&
        Math.abs(rawMomentum ?? 0) <= WAVE_THRESHOLDS.stabilizingMaxAbsMomentum;

    const hadPriorGrowthPhase =
        ["EMERGING", "ACCELERATING", "PEAK", "STABILIZING"].includes(previousState) ||
        priorHistory.some((h) => ["EMERGING", "ACCELERATING", "PEAK"].includes(h?.toState)) ||
        (baselineStats.sufficient && Math.max(localMax, rawLocalMax) >= baselineStats.median * 1.25);

    let waveState = "STEADY";
    const reasons = [];

    if (!baselineStats.sufficient) {
        waveState = "INSUFFICIENT_DATA";
        reasons.push(
            `Only ${baselineStats.count} prior baseline period(s) available; more historical data is needed before classifying a wave.`
        );
    } else if (
        // 1. Sustained decline over multiple buckets
        downStreak >= WAVE_THRESHOLDS.decliningConsecutiveBuckets &&
        ((momentum !== null && momentum <= WAVE_THRESHOLDS.decliningMomentum) ||
            (growthRate !== null && growthRate <= WAVE_THRESHOLDS.decliningGrowthRate))
    ) {
        waveState = "DECLINING";
        reasons.push(
            `Smoothed collective interest decreased across ${downStreak} consecutive periods.`
        );
        if (growthRate !== null) {
            reasons.push(
                `Current smoothed activity (${latestSmoothed}%) is ${Math.round(Math.abs(growthRate) * 100)}% below the historical baseline (${baselineStats.median}%).`
            );
        }
    } else if (
        // 2. Stabilizing: post-peak plateau above historical baseline (checked before PEAK so PEAK does not stick)
        hadPriorGrowthPhase &&
        cooledFromPeak &&
        latestSmoothed >= baselineStats.median * 1.1 &&
        ["EMERGING", "ACCELERATING", "PEAK", "STABILIZING"].includes(previousState)
    ) {
        waveState = "STABILIZING";
        reasons.push(
            `Previous growth phase has levelled off near ${currentInterest}% interest (smoothed ${latestSmoothed}%).`
        );
        reasons.push(
            `Activity remains above historical baseline (${baselineStats.median}%) without active acceleration.`
        );
    } else if (
        // 3. Peak: near local maximum after prior growth while growth stalls/reverses
        hadPriorGrowthPhase &&
        nearLocalMax &&
        Math.max(localMax, rawLocalMax) > baselineStats.median * 1.2 &&
        growthStalledOrReversed &&
        (previousState === "ACCELERATING" ||
            previousState === "EMERGING" ||
            previousState === "PEAK" ||
            rawGrowthRate >= WAVE_THRESHOLDS.emergingGrowthRate * 0.8)
    ) {
        waveState = "PEAK";
        reasons.push(
            `Collective interest reached a local maximum (${rawLocalMax}% raw / ${localMax}% smoothed) after prior growth.`
        );
        reasons.push(
            `Further growth has slowed or reversed, indicating peak collective attention.`
        );
    } else if (
        // 4. Accelerating: persistent upward movement across >= 2 consecutive buckets
        upStreak >= WAVE_THRESHOLDS.acceleratingConsecutiveBuckets &&
        growthRate !== null &&
        growthRate >= WAVE_THRESHOLDS.acceleratingGrowthRate &&
        momentum !== null &&
        momentum >= WAVE_THRESHOLDS.acceleratingMinMomentum
    ) {
        waveState = "ACCELERATING";
        reasons.push(
            `Normalized interest climbed across ${upStreak} consecutive periods (momentum +${Math.round(momentum * 100)}%).`
        );
        reasons.push(
            `Smoothed activity (${latestSmoothed}%) is +${Math.round(growthRate * 100)}% above baseline (${baselineStats.median}%).`
        );
    } else if (
        // 5. Emerging: unusual growth above baseline (guarded against isolated 1-day noise)
        rawGrowthRate !== null &&
        rawGrowthRate >= WAVE_THRESHOLDS.emergingGrowthRate &&
        anomalyScore !== null &&
        anomalyScore >= WAVE_THRESHOLDS.emergingZScore &&
        currentInterest >= WAVE_THRESHOLDS.emergingMinInterest &&
        (!burst.isIsolatedSpike || upStreak >= 2 || ordered[ordered.length - 1].bucketType === "weekly")
    ) {
        waveState = "EMERGING";
        reasons.push(
            `Recent normalized interest (${currentInterest}%) rose +${Math.round(rawGrowthRate * 100)}% above the historical baseline (${baselineStats.median}%).`
        );
        reasons.push(
            `Modified Z-score is ${anomalyScore}${madZeroFallback ? " (bounded fallback; historical MAD=0)" : ""}, indicating unusual growth.`
        );
    } else if (
        // 6. Fallback stabilizing check for gentle post-wave plateaus
        hadPriorGrowthPhase &&
        momentum !== null &&
        Math.abs(momentum) <= WAVE_THRESHOLDS.stabilizingMaxAbsMomentum &&
        latestSmoothed >= baselineStats.median * 1.1 &&
        ["EMERGING", "ACCELERATING", "PEAK", "STABILIZING"].includes(previousState)
    ) {
        waveState = "STABILIZING";
        reasons.push(
            `Previous growth phase has levelled off near ${latestSmoothed}% smoothed interest.`
        );
        reasons.push(
            `Activity remains above historical baseline (${baselineStats.median}%) without active acceleration.`
        );
    } else {
        // 6. Steady (includes naturally popular concepts without unusual growth and isolated spikes)
        waveState = "STEADY";
        if (burst.isIsolatedSpike) {
            reasons.push(
                "A single-period spike was detected, but sustained multi-period growth is required before classifying as EMERGING or ACCELERATING."
            );
        } else if (isHistoricallyPopular) {
            reasons.push(
                `Historically popular concept (baseline ${baselineStats.median}%), showing no unusual new growth (current ${currentInterest}%).`
            );
        } else {
            reasons.push(
                `Normalized collective interest (${currentInterest}%) remains consistent with its historical baseline (${baselineStats.median}%).`
            );
        }
    }

    // Wave intensity (0–100): blends burst score with positive smoothed lift
    const liftTerm = growthRate !== null && growthRate > 0 ? clamp(growthRate * 40, 0, 100) : 0;
    const intensity =
        waveState === "DECLINING"
            ? roundTo(clamp(Math.abs(growthRate || 0) * 60, 0, 100), 1)
            : roundTo(clamp(Math.max(burst.burstScore, 0.65 * burst.burstScore + 0.35 * liftTerm), 0, 100), 1);

    // Peak timestamp tracking
    let peakAt = null;
    if (waveState === "PEAK") {
        peakAt = new Date(latest.bucketStart);
    } else {
        const priorPeak = options.peakAt ? new Date(options.peakAt) : null;
        peakAt = priorPeak && !Number.isNaN(priorPeak.getTime()) ? priorPeak : null;
    }

    // Detected timestamp for active growth wave
    let detectedAt = options.detectedAt ? new Date(options.detectedAt) : null;
    if (["EMERGING", "ACCELERATING"].includes(waveState) && !detectedAt) {
        detectedAt = new Date(latest.bucketStart);
    }

    const history = mergeWaveHistory(priorHistory, {
        t: nowDate,
        bucket: latest.timeBucket,
        fromState: previousState,
        toState: waveState,
        intensity,
        normalizedInterest: currentInterest,
        smoothedActivity: latestSmoothed,
        anomalyScore,
        growthRate: rawGrowthRate,
        confidence,
        reason: reasons[0] || "",
    });

    const series = ordered.map((b, idx) => ({
        timeBucket: b.timeBucket,
        bucketStart: b.bucketStart,
        uniqueLearners: b.suppressed ? null : b.uniqueLearners,
        activePopulation: b.suppressed ? null : b.activePopulation,
        normalizedInterest: b.suppressed ? null : b.normalizedInterest,
        smoothedActivity: ewmaSeries[idx],
        suppressed: Boolean(b.suppressed),
    }));

    return {
        waveState,
        intensity,
        currentInterest,
        smoothedActivity: latestSmoothed,
        baseline: baselineStats.sufficient ? baselineStats.median : null,
        baselineMad: baselineStats.sufficient ? baselineStats.mad : null,
        anomalyScore,
        burstScore: burst.burstScore,
        growthRate: rawGrowthRate,
        confidence,
        confidenceLabel,
        uniqueLearners: latestUnique,
        activePopulation: latest.activePopulation,
        suppressed: false,
        isHistoricallyPopular,
        lastBucket: latest.timeBucket,
        detectedAt,
        peakAt,
        reasons,
        history,
        series,
    };
}

/**
 * Deduplicates wave state transition history entries across repeated processing runs.
 */
export function mergeWaveHistory(priorHistory = [], snapshot = null) {
    const byKey = new Map();
    const out = [];

    for (const entry of priorHistory) {
        if (!entry || !entry.toState || !entry.transitionKey) continue;
        if (byKey.has(entry.transitionKey)) continue;
        byKey.set(entry.transitionKey, true);
        out.push({
            t: entry.t instanceof Date ? entry.t : new Date(entry.t),
            bucket: entry.bucket,
            fromState: entry.fromState || null,
            toState: entry.toState,
            intensity: entry.intensity ?? 0,
            normalizedInterest: entry.normalizedInterest ?? null,
            smoothedActivity: entry.smoothedActivity ?? null,
            anomalyScore: entry.anomalyScore ?? null,
            growthRate: entry.growthRate ?? null,
            confidence: entry.confidence ?? 0,
            reason: entry.reason || "",
            transitionKey: entry.transitionKey,
        });
    }

    if (snapshot && snapshot.toState && snapshot.bucket) {
        const last = out[out.length - 1];
        const transitionKey = `${snapshot.toState}:${snapshot.bucket}`;
        // Append only on first entry or genuine state change
        if ((!last || last.toState !== snapshot.toState) && !byKey.has(transitionKey)) {
            out.push({
                ...snapshot,
                fromState: last ? last.toState : snapshot.fromState || null,
                transitionKey,
            });
        }
    }

    out.sort((a, b) => new Date(a.t).getTime() - new Date(b.t).getTime());
    return out.slice(-MAX_WAVE_HISTORY_ENTRIES);
}
