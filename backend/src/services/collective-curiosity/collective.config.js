/**
 * Collective Curiosity Wave Model (CCWM) — Initial Engineering Configuration.
 *
 * All threshold and smoothing constants below are configurable engineering starting
 * values for Cognivue's proposed CCWM framework. They are intentionally decoupled
 * from KMM (knowledge mastery) and TCDM (individual curiosity decay) parameters.
 */

export const MS_PER_DAY = 1000 * 60 * 60 * 24;

// Temporal analysis windows (days)
export const WINDOWS_DAYS = {
    short: 7,
    medium: 30,
    long: 90,
};

// Privacy safeguards — minimum cohort thresholds (configurable via env)
const envMinCohort = Number(process.env.COLLECTIVE_MIN_COHORT);
export const MIN_COHORT_SIZE =
    Number.isFinite(envMinCohort) && envMinCohort >= 2 ? Math.floor(envMinCohort) : 5;

const envMinPop = Number(process.env.COLLECTIVE_MIN_ACTIVE_POPULATION);
export const MIN_ACTIVE_POPULATION =
    Number.isFinite(envMinPop) && envMinPop >= 2 ? Math.floor(envMinPop) : 5;

export const SUPPRESSION_MESSAGE =
    `Aggregated statistics are suppressed when fewer than ${MIN_COHORT_SIZE} unique learners are represented to protect learner privacy.`;

// Population-level weighting per CDM event category.
// Mandatory assessments are discounted so quizzes/tests do not dominate curiosity waves.
export const CATEGORY_WEIGHTS = {
    exploratory: 1.0,
    engagement: 0.55,
    assessment: 0.2,
    disengagement: 0.0,
    neutral: 0.0,
};

// Passive engagement qualification thresholds (mirrors CDM safeguards)
export const MIN_MODULE_VIEW_MS = 5000;
export const MIN_CONCEPT_CLOSE_MS = 15000;

// Exponentially Weighted Moving Average (Roberts, 1959) smoothing factor
export const EWMA_ALPHA = 0.4;

// Modified Z-score (Iglewicz & Hoaglin, 1993): 0.6745 * (x - median) / MAD
export const MODIFIED_Z_CONSTANT = 0.6745;
export const MIN_MAD_FLOOR = 1.0; // percentage-point floor when MAD === 0
export const MAX_MODIFIED_Z = 10.0; // clamp extreme ratios to keep anomaly scores bounded
export const MIN_BASELINE_BUCKETS = 3; // minimum prior historical buckets before computing anomaly scores

// Growth rate denominator floor (percentage points) to avoid explosive ratios from near-zero baselines
export const GROWTH_BASELINE_FLOOR = 1.0;

// Burst detection weights (lightweight adaptation inspired by Kleinberg, 2002)
export const BURST_WEIGHTS = {
    anomaly: 0.4,
    growth: 0.35,
    persistence: 0.25,
};
export const BURST_Z_THRESHOLD = 1.8;
export const BURST_INTENSITY_THRESHOLD = 45;

// Wave classification thresholds
export const WAVE_THRESHOLDS = {
    emergingGrowthRate: 0.35, // >= +35% over baseline
    emergingZScore: 1.8,
    emergingMinInterest: 5.0, // at least 5% of active population (or cohort met)
    acceleratingGrowthRate: 0.2,
    acceleratingMinMomentum: 0.08, // >= +8% consecutive EWMA rise
    acceleratingConsecutiveBuckets: 2,
    peakNearMaxRatio: 0.9, // within 90% of local maximum
    peakStallMomentum: 0.05, // growth slowing or reversing
    stabilizingMaxAbsMomentum: 0.12,
    decliningGrowthRate: -0.2,
    decliningMomentum: -0.1,
    decliningConsecutiveBuckets: 2,
    popularBaselineFloor: 25.0, // R >= 25% historically considered naturally popular
};

// Confidence saturation parameters
export const CONFIDENCE = {
    bucketScale: 6.0, // history depth factor
    cohortScale: 20.0, // learner cohort size factor
    lowMax: 0.35,
    mediumMax: 0.65,
};

// Maximum stored transition history entries per concept wave
export const MAX_WAVE_HISTORY_ENTRIES = 60;

// Cache staleness before lazy refresh on read (15 minutes)
export const STALE_AFTER_MS = 15 * 60 * 1000;

// Default bucket count retained for trend visualizations
export const DEFAULT_SERIES_LIMIT = 12;

// Supported KnowledgeGraph edge types for related-concept co-growth analysis
export const RELATED_EDGE_TYPES = new Set([
    "prerequisite",
    "PREREQUISITE_OF",
    "PART_OF",
    "RELATED_TO",
    "EXPLAINS",
    "DEPENDS_ON",
    "EXAMPLE_OF",
    "REQUIRES",
    "SIMILAR_TO",
]);

export const CORE_WAVE_STATES = [
    "EMERGING",
    "ACCELERATING",
    "PEAK",
    "STABILIZING",
    "DECLINING",
];
