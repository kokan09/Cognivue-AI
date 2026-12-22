import {
  FRONTIER_LEVEL,
  MASTERED_C as KMM_MASTERED_C,
  THRESHOLDS,
} from "../mastery/mastery.config.js";

// All thresholds and weights below are: starting value, product heuristic, not validated.
export const CONFIG_VERSION = "frontier-v1";
export const FRONTIER_LEARNER_MODEL =
  process.env.FRONTIER_LEARNER_MODEL === "bkt" ? "bkt" : "kmm"; // starting value, product heuristic, not validated

export const READY_LEVEL = FRONTIER_LEVEL; // 50 — starting value, product heuristic, not validated (reused from KMM)
export const MASTERED_LEVEL = THRESHOLDS.developing; // 80 — starting value, product heuristic, not validated
export const MASTERED_C = KMM_MASTERED_C; // 0.6 — starting value, product heuristic, not validated
export const VERIFY_C = 0.4; // starting value, product heuristic, not validated (weak-evidence flag)

export const W_GAP = 0.35; // starting value, product heuristic, not validated
export const W_GOAL = 0.25; // starting value, product heuristic, not validated
export const W_FIT = 0.25; // starting value, product heuristic, not validated
export const W_EVIDENCE = 0.15; // starting value, product heuristic, not validated

export const ZPD_STRETCH = 0.1; // starting value, product heuristic, not validated (target difficulty slightly above current level)
export const ZPD_COMFORTABLE_MAX_DELTA = 0.05; // starting value, product heuristic, not validated
export const ZPD_STRETCH_MAX_DELTA = 0.25; // starting value, product heuristic, not validated

export const RECENT_ASSESSMENTS = 5; // starting value, product heuristic, not validated
export const DEFAULT_LIMIT = 5; // starting value, product heuristic, not validated

export const GOAL_BASE = 0.3; // starting value, product heuristic, not validated (current topic baseline)
export const GOAL_SAVED_BOOST = 0.3; // starting value, product heuristic, not validated
export const GOAL_PARENT_OPEN_BOOST = 0.2; // starting value, product heuristic, not validated
export const GOAL_RECENT_OPEN_BOOST = 0.2; // starting value, product heuristic, not validated
export const GOAL_RECENT_DAYS = 7; // starting value, product heuristic, not validated

export const SOFT_UNMET_PENALTY = 0.05; // starting value, product heuristic, not validated
export const LOG_THROTTLE_MS = 10 * 60 * 1000; // starting value, product heuristic, not validated (10 min)
export const FOLLOW_WINDOW_MS = 24 * 60 * 60 * 1000; // starting value, product heuristic, not validated (24h)
