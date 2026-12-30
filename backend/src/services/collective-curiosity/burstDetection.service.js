import {
    BURST_INTENSITY_THRESHOLD,
    BURST_WEIGHTS,
    BURST_Z_THRESHOLD,
} from "./collective.config.js";

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function roundTo(value, decimals = 2) {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
}

/**
 * Lightweight burst detection adapted from the conceptual foundation of Kleinberg (2002).
 *
 * Unlike Kleinberg's full infinite-state Viterbi automaton (designed for dense continuous
 * arrival streams), Cognivue uses a bounded, interpretable multi-factor burst score that
 * is resilient to small educational cohorts and sparse time buckets:
 *   - Positive anomaly magnitude (Modified Z-score)
 *   - Positive normalized growth over historical baseline
 *   - Persistence (consecutive upward smoothed buckets)
 *
 * A single isolated spike receives low persistence credit and is dampened.
 */
export function detectBurst({
    anomalyScore = null,
    growthRate = null,
    upStreak = 0,
    baselineSufficient = false,
} = {}) {
    if (!baselineSufficient) {
        return {
            isBurst: false,
            burstScore: 0,
            isIsolatedSpike: false,
            components: { anomalyTerm: 0, growthTerm: 0, persistenceTerm: 0 },
        };
    }

    const posZ = Number.isFinite(anomalyScore) && anomalyScore > 0 ? anomalyScore : 0;
    const posGrowth = Number.isFinite(growthRate) && growthRate > 0 ? growthRate : 0;

    // Normalize each signal cleanly into [0, 1]
    const anomalyTerm = clamp(posZ / 4.0, 0, 1);
    const growthTerm = clamp(posGrowth / 1.5, 0, 1);
    const persistenceTerm = clamp(Math.max(0, upStreak) / 3.0, 0, 1);

    const rawScore =
        100 *
        (BURST_WEIGHTS.anomaly * anomalyTerm +
            BURST_WEIGHTS.growth * growthTerm +
            BURST_WEIGHTS.persistence * persistenceTerm);

    const burstScore = roundTo(clamp(rawScore, 0, 100), 1);

    // Flag single-period spikes so callers do not mistake temporary noise for sustained acceleration
    const isIsolatedSpike =
        posZ >= BURST_Z_THRESHOLD && upStreak <= 1 && posGrowth >= 0.35;

    const isBurst =
        burstScore >= BURST_INTENSITY_THRESHOLD &&
        (posZ >= BURST_Z_THRESHOLD || upStreak >= 2);

    return {
        isBurst,
        burstScore,
        isIsolatedSpike,
        components: {
            anomalyTerm: roundTo(anomalyTerm, 3),
            growthTerm: roundTo(growthTerm, 3),
            persistenceTerm: roundTo(persistenceTerm, 3),
        },
    };
}
