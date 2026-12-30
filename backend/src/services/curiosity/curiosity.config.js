/**
 * Temporal Curiosity Dynamics Model (TCDM) — Initial Engineering Configuration.
 *
 * All constants below are initial heuristic engineering parameters for Cognivue
 * and require empirical calibration against longitudinal learner feedback data.
 * They are intentionally decoupled from KMM knowledge-retention constants.
 */

export const MS_PER_DAY = 1000 * 60 * 60 * 24;

// Exponential time-decay rate per day for curiosity/interest signals.
// lambda_c = 0.05/day -> half-life = ln(2)/0.05 ≈ 13.86 days
// (Retains ~70% at 7d, ~22% at 30d, ~1.1% at 90d)
export const DECAY_LAMBDA_PER_DAY = 0.05;

// Temporal comparison windows (days)
export const WINDOWS_DAYS = {
    short: 7,
    medium: 30,
    long: 90,
};

// Diminishing returns for repeated occurrences of the same event type on the same UTC day:
// factor(k) = 1 / (1 + REPEAT_DAMPING * (k - 1))
export const REPEAT_DAMPING = 0.5;

// Soft daily saturation cap for positive net signal:
// sat(x) = DAILY_POSITIVE_CAP * (1 - exp(-x / DAILY_POSITIVE_CAP))
export const DAILY_POSITIVE_CAP = 3.0;

// Weight multiplier for disengagement indicators subtracted from positive signal
export const DISENGAGEMENT_BETA = 0.6;

// Scale factor mapping decayed signal mass to 0-100 curiosity score:
// score = 100 * (1 - exp(-netDecayed / SCORE_SATURATION_SCALE))
export const SCORE_SATURATION_SCALE = 3.5;

// Minimum intensity denominator floor to avoid division-by-zero / noisy spikes
export const TREND_EPSILON = 0.05;

// Trend classification thresholds (normalized difference in [-1, 1])
// Set to ±0.25 to avoid discrete sampling jitter on steady multi-day cadences (e.g., 2 events in 7d vs 5 in 23d)
export const TREND_THRESHOLDS = {
    increasing: 0.25,
    declining: -0.25,
};

// Minimum distinct active days in the short window to classify as sustained INCREASING
// (prevents a single intense session from appearing as sustained curiosity growth)
export const MIN_SHORT_WINDOW_DAYS_FOR_INCREASING = 2;

// Minimum evidence requirements before emitting a trend classification
export const MIN_EVIDENCE = {
    qualifyingEvents: 3,
    distinctDays: 2,
    exploratoryAlternative: 2, // allows 2+ exploratory events on distinct days or strong pair
};

// Dormancy thresholds (a concept with NO prior history is NEVER marked DORMANT)
export const DORMANCY = {
    inactivityDays: 21,
    minQualifyingEvents: 3,
    minDistinctDays: 2,
    maxDecayedScore: 25,
    minPeakScore: 15,
};

// Requirements to promote a concept out of RESURFACING into INCREASING/STABLE
export const RESURFACING = {
    minPostReturnEvents: 3,
    minPostReturnDays: 2,
    observationWindowDays: 14,
};

// Confidence saturation scale: confidence = 1 - exp(-E_cur / CONFIDENCE_SCALE)
export const CONFIDENCE_SCALE = 4.0;
export const CONFIDENCE_LABELS = {
    lowMax: 0.35,
    mediumMax: 0.65,
};

// Thresholds for passive engagement events so accidental opens/views do not inflate curiosity
export const ENGAGEMENT_THRESHOLDS = {
    minModuleViewMs: 5000,
    sustainedModuleViewMs: 15000,
    minConceptCloseMs: 20000,
    highScrollDepth: 50,
};

// Maximum stored transition history entries per user-topic-concept
export const MAX_HISTORY_ENTRIES = 50;

// Behavioral evidence classification covering ALL 33 event types in BehaviorEvent.model.js.
// Categories: "exploratory" | "engagement" | "assessment" | "disengagement" | "neutral"
export const EVENT_CLASSIFICATION = {
    // 1. Exploratory signals (voluntary curiosity proxies)
    search: { category: "exploratory", baseWeight: 1.0 },
    revisit: { category: "exploratory", baseWeight: 0.9 },
    save: { category: "exploratory", baseWeight: 0.85 },
    topic_switch: { category: "exploratory", baseWeight: 0.55 },
    video_select: { category: "exploratory", baseWeight: 0.5 },
    code_copy: { category: "exploratory", baseWeight: 0.45 },
    back_to_search: { category: "exploratory", baseWeight: 0.35 },

    // 2. Learning engagement signals (sustained study; passive opens kept weak)
    video_watch_summary: { category: "engagement", baseWeight: 0.5 },
    video_end: { category: "engagement", baseWeight: 0.4 },
    module_view: { category: "engagement", baseWeight: 0.4 },
    scroll_depth: { category: "engagement", baseWeight: 0.35 },
    concept_open: { category: "engagement", baseWeight: 0.25 },
    concept_close: { category: "engagement", baseWeight: 0.2 },
    module_switch: { category: "engagement", baseWeight: 0.2 },
    topic_open: { category: "engagement", baseWeight: 0.2 },
    video_play: { category: "engagement", baseWeight: 0.1 },
    video_seek: { category: "engagement", baseWeight: 0.1 },
    video_rate_change: { category: "engagement", baseWeight: 0.1 },
    video_pause: { category: "engagement", baseWeight: 0.05 },

    // 3. Assessment signals (compulsory learning activity, discounted vs voluntary exploration)
    project_step: { category: "assessment", baseWeight: 0.25 },
    mcq_answer: { category: "assessment", baseWeight: 0.15 },
    test_attempt: { category: "assessment", baseWeight: 0.15 },
    hint_toggle: { category: "assessment", baseWeight: 0.1 },
    solution_reveal: { category: "assessment", baseWeight: 0.0 },

    // 4. Disengagement indicators (weak negative evidence)
    skip: { category: "disengagement", baseWeight: 0.45 },
    unsave: { category: "disengagement", baseWeight: 0.35 },
    mouse_check_failed: { category: "disengagement", baseWeight: 0.15 },

    // 5. Neutral / telemetry-only events (do not score; session events track platform activity)
    session_start: { category: "neutral", baseWeight: 0.0 },
    session_end: { category: "neutral", baseWeight: 0.0 },
    attention_check: { category: "neutral", baseWeight: 0.0 },
    mouse_check_shown: { category: "neutral", baseWeight: 0.0 },
    mouse_check_passed: { category: "neutral", baseWeight: 0.0 },
    click: { category: "neutral", baseWeight: 0.0 },

    // 6. Cognitive Frontier navigation events
    frontier_view: { category: "neutral", baseWeight: 0.0 },
    frontier_click: { category: "exploratory", baseWeight: 0.35 },
    frontier_follow: { category: "exploratory", baseWeight: 0.45 },
    frontier_dismiss: { category: "disengagement", baseWeight: 0.25 },
};

// States considered active/core TCDM classifications
export const CORE_STATES = [
    "INCREASING",
    "STABLE",
    "DECLINING",
    "DORMANT",
    "RESURFACING",
];
