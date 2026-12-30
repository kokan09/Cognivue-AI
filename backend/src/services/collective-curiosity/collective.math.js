import {
    CONFIDENCE,
    EWMA_ALPHA,
    GROWTH_BASELINE_FLOOR,
    MAX_MODIFIED_Z,
    MIN_BASELINE_BUCKETS,
    MIN_MAD_FLOOR,
    MODIFIED_Z_CONSTANT,
} from "./collective.config.js";

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function roundTo(value, decimals = 2) {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
}

/**
 * Computes population-normalized concept interest:
 *   R(c, t) = (U(c, t) / A(t)) * 100
 * Returns null safely when activePopulation <= 0 or inputs are invalid.
 */
export function computeNormalizedInterest(uniqueLearners, activePopulation) {
    if (
        !Number.isFinite(uniqueLearners) ||
        !Number.isFinite(activePopulation) ||
        uniqueLearners < 0 ||
        activePopulation <= 0
    ) {
        return null;
    }
    const cappedUnique = Math.min(uniqueLearners, activePopulation);
    return roundTo((cappedUnique / activePopulation) * 100, 2);
}

/**
 * Computes sample median of finite numeric values; returns null when empty.
 */
export function computeMedian(values = []) {
    const sorted = values
        .filter((v) => Number.isFinite(v))
        .sort((a, b) => a - b);
    if (sorted.length === 0) return null;
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 1) return sorted[mid];
    return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Computes Median Absolute Deviation:
 *   MAD = median(|x_i - median(x)|)
 */
export function computeMAD(values = [], precomputedMedian = null) {
    const valid = values.filter((v) => Number.isFinite(v));
    if (valid.length === 0) return null;
    const med = Number.isFinite(precomputedMedian)
        ? precomputedMedian
        : computeMedian(valid);
    const deviations = valid.map((v) => Math.abs(v - med));
    return roundTo(computeMedian(deviations), 4);
}

/**
 * Computes historical baseline statistics (median, MAD, mean, sample count).
 * Requires at least MIN_BASELINE_BUCKETS observations for reliable anomaly scoring.
 */
export function computeBaseline(historicalValues = [], minBuckets = MIN_BASELINE_BUCKETS) {
    const valid = historicalValues.filter((v) => Number.isFinite(v));
    if (valid.length === 0) {
        return {
            median: null,
            mad: null,
            mean: null,
            count: 0,
            sufficient: false,
        };
    }

    const median = computeMedian(valid);
    const mad = computeMAD(valid, median);
    const mean = valid.reduce((sum, v) => sum + v, 0) / valid.length;

    return {
        median: roundTo(median, 2),
        mad,
        mean: roundTo(mean, 2),
        count: valid.length,
        sufficient: valid.length >= minBuckets,
    };
}

/**
 * Computes relative growth rate vs. baseline with a floor to avoid explosive zero-baseline division:
 *   growthRate = (current - baseline) / max(baseline, GROWTH_BASELINE_FLOOR)
 */
export function computeGrowthRate(current, baseline, floor = GROWTH_BASELINE_FLOOR) {
    if (!Number.isFinite(current) || !Number.isFinite(baseline)) {
        return null;
    }
    const denom = Math.max(Math.abs(baseline), floor);
    const rate = (current - baseline) / denom;
    return roundTo(clamp(rate, -10, 10), 4);
}

/**
 * Computes Iglewicz & Hoaglin (1993) Modified Z-score:
 *   Zr = 0.6745 * (x - median) / MAD
 * Safely handles MAD === 0, insufficient baseline, and extreme outliers (never returns Infinity/NaN).
 */
export function computeModifiedZScore(current, baselineStats = {}, options = {}) {
    if (!Number.isFinite(current)) {
        return { zScore: null, madZeroFallback: false };
    }
    const { median, mad, sufficient } = baselineStats || {};
    if (!sufficient || !Number.isFinite(median)) {
        return { zScore: null, madZeroFallback: false };
    }

    const diff = current - median;
    if (diff === 0) {
        return { zScore: 0, madZeroFallback: mad === 0 };
    }

    const minMadFloor = Number.isFinite(options.minMadFloor) ? options.minMadFloor : MIN_MAD_FLOOR;
    const maxZ = Number.isFinite(options.maxZ) ? options.maxZ : MAX_MODIFIED_Z;

    if (!Number.isFinite(mad) || mad <= 0) {
        // Bounded scale fallback when historical series is constant (MAD === 0)
        const fallbackScale = Math.max(Math.abs(median) * 0.25, minMadFloor);
        const z = MODIFIED_Z_CONSTANT * (diff / fallbackScale);
        return {
            zScore: roundTo(clamp(z, -maxZ, maxZ), 3),
            madZeroFallback: true,
        };
    }

    const z = (MODIFIED_Z_CONSTANT * diff) / mad;
    return {
        zScore: roundTo(clamp(z, -maxZ, maxZ), 3),
        madZeroFallback: false,
    };
}

/**
 * Computes Exponentially Weighted Moving Average (Roberts, 1959) over a chronological series:
 *   EWMA(t) = alpha * X(t) + (1 - alpha) * EWMA(t - 1)
 * Null entries preserve the previous EWMA value without inventing zeros.
 */
export function computeEWMA(series = [], alpha = EWMA_ALPHA) {
    if (!Array.isArray(series) || series.length === 0) return [];
    const a = clamp(Number.isFinite(alpha) ? alpha : EWMA_ALPHA, 0.05, 1.0);
    const out = [];
    let prev = null;

    for (const raw of series) {
        if (!Number.isFinite(raw)) {
            out.push(prev !== null ? roundTo(prev, 2) : null);
            continue;
        }
        prev = prev === null ? raw : a * raw + (1 - a) * prev;
        out.push(roundTo(prev, 2));
    }

    return out;
}

/**
 * Computes consecutive upward and downward step streaks from the end of a smoothed series.
 * Ignores tiny sub-noise jitter (default epsilon = 0.25 percentage points) so a baseline
 * wobble followed by a single spike is never counted as sustained multi-period growth.
 */
export function computeDirectionalStreaks(values = [], epsilon = 0.25) {
    const valid = values.filter((v) => Number.isFinite(v));
    let upStreak = 0;
    let downStreak = 0;

    for (let i = valid.length - 1; i > 0; i -= 1) {
        const diff = valid[i] - valid[i - 1];
        if (diff > epsilon) {
            if (downStreak > 0) break;
            upStreak += 1;
        } else if (diff < -epsilon) {
            if (upStreak > 0) break;
            downStreak += 1;
        } else {
            break;
        }
    }

    return { upStreak, downStreak };
}

/**
 * Estimates confidence in a collective wave classification based on historical
 * bucket depth and unique learner cohort size (never relies on raw event volume).
 */
export function computeWaveConfidence({
    baselineBuckets = 0,
    uniqueLearners = 0,
    suppressed = false,
} = {}) {
    if (suppressed || !Number.isFinite(uniqueLearners) || uniqueLearners <= 0) {
        return { confidence: 0, confidenceLabel: "insufficient" };
    }

    const depthFactor = 1 - Math.exp(-Math.max(0, baselineBuckets) / CONFIDENCE.bucketScale);
    const cohortFactor = 1 - Math.exp(-Math.max(0, uniqueLearners) / CONFIDENCE.cohortScale);
    const confidence = roundTo(clamp(0.55 * depthFactor + 0.45 * cohortFactor, 0, 1), 3);

    let confidenceLabel = "low";
    if (baselineBuckets < MIN_BASELINE_BUCKETS) {
        confidenceLabel = "insufficient";
    } else if (confidence >= CONFIDENCE.mediumMax) {
        confidenceLabel = "high";
    } else if (confidence >= CONFIDENCE.lowMax) {
        confidenceLabel = "medium";
    }

    return { confidence, confidenceLabel };
}
