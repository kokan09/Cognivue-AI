import mongoose from "mongoose";
import AssessmentAttempt from "../../models/AssessmentAttempt.model.js";
import LearnerConceptState from "../../models/LearnerConceptState.model.js";
import { READY_LEVEL } from "./frontier.config.js";

// Uncalibrated starting values — tune on real learner data before relying on predictions.
export const BKT_DEFAULTS = {
  model: "BKT",
  modelVersion: "bkt-v1",
  P_L0: 0.2, // uncalibrated starting value (initial prior knowledge probability)
  P_T: 0.15, // uncalibrated starting value (probability of learning per opportunity)
  P_S: 0.1, // uncalibrated starting value (slip probability when mastered)
  P_G: 0.25, // uncalibrated starting value (guess probability when unmastered)
};

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

function toObjectId(userId) {
  if (!userId) return userId;
  if (userId instanceof mongoose.Types.ObjectId) return userId;
  if (mongoose.Types.ObjectId.isValid(userId)) {
    return new mongoose.Types.ObjectId(userId);
  }
  return userId;
}

/**
 * Uncertainty is defined as 4 * p * (1 - p):
 * 0 when certain (p = 0 or p = 1), 1 when maximally uncertain (p = 0.5).
 */
export function computeUncertainty(p) {
  const safe = clamp01(Number.isFinite(p) ? p : 0.5);
  return 4 * safe * (1 - safe);
}

/**
 * Standard simplified BKT single-observation update:
 * - correct:   posterior = p(1 - S) / (p(1 - S) + (1 - p)G)
 * - incorrect: posterior = pS / (pS + (1 - p)(1 - G))
 * - transition: next = posterior + (1 - posterior)T
 */
export function bktStep(priorP, correct, params = BKT_DEFAULTS) {
  const p = clamp01(Number.isFinite(priorP) ? priorP : BKT_DEFAULTS.P_L0);
  const T = clamp01(Number.isFinite(params.P_T) ? params.P_T : BKT_DEFAULTS.P_T);
  const S = clamp01(Number.isFinite(params.P_S) ? params.P_S : BKT_DEFAULTS.P_S);
  const G = clamp01(Number.isFinite(params.P_G) ? params.P_G : BKT_DEFAULTS.P_G);

  const num = correct ? p * (1 - S) : p * S;
  const den = correct ? num + (1 - p) * G : num + (1 - p) * (1 - G);
  const posterior = den > 0 ? clamp01(num / den) : p;
  return clamp01(posterior + (1 - posterior) * T);
}

/**
 * Replays an array of observations ({ correct, t }) in chronological order.
 * Pure and idempotent.
 */
export function replayBkt(observations = [], params = BKT_DEFAULTS) {
  const sorted = [...(observations || [])]
    .filter((o) => o && typeof o.correct === "boolean")
    .sort((a, b) => new Date(a.t || 0).getTime() - new Date(b.t || 0).getTime());

  let p = clamp01(Number.isFinite(params.P_L0) ? params.P_L0 : BKT_DEFAULTS.P_L0);
  let lastObservedAt = null;
  const trace = [];

  for (const obs of sorted) {
    const pBefore = p;
    p = bktStep(p, obs.correct, params);
    lastObservedAt = obs.t ?? lastObservedAt;
    trace.push({ pBefore, correct: obs.correct, pAfter: p, t: obs.t ?? null });
  }

  return {
    masteryProbability: p,
    uncertainty: computeUncertainty(p),
    attemptCount: sorted.length,
    lastObservedAt,
    trace,
  };
}

/**
 * Replays a user's AssessmentAttempt items chronologically for one topic.
 * Read-only by default (never mutates AssessmentAttempt or ConceptMastery).
 * Optionally caches into LearnerConceptState when options.persistCache === true.
 */
export async function getBktLearnerState(userId, topicKey, options = {}) {
  const ownerId = toObjectId(userId);
  const cleanTopicKey = String(topicKey ?? "").trim().toLowerCase();
  const deps = options.deps || {};
  const AttemptModel = deps.AssessmentAttempt || AssessmentAttempt;
  const CacheModel = deps.LearnerConceptState || LearnerConceptState;
  const params = { ...BKT_DEFAULTS, ...(options.params || {}) };

  const attempts = await AttemptModel.find({
    userId: ownerId,
    topicKey: cleanTopicKey,
  })
    .select("conceptId nodeId items attemptedAt createdAt score")
    .lean();

  const obsByConcept = new Map();
  for (const att of attempts || []) {
    const cid = att?.conceptId || (att?.nodeId ? `${cleanTopicKey}::${att.nodeId}` : null);
    if (!cid) continue;
    const t = att.attemptedAt || att.createdAt || null;
    if (!obsByConcept.has(cid)) obsByConcept.set(cid, []);
    const bucket = obsByConcept.get(cid);

    if (Array.isArray(att.items) && att.items.length > 0) {
      for (const item of att.items) {
        if (typeof item?.correct === "boolean") {
          bucket.push({ correct: item.correct, t });
        }
      }
    } else if (Number.isFinite(att.score)) {
      bucket.push({ correct: att.score >= READY_LEVEL, t });
    }
  }

  const stateByConceptId = {};
  for (const [cid, obs] of obsByConcept.entries()) {
    const replayed = replayBkt(obs, params);
    const mEff = replayed.attemptCount > 0 ? replayed.masteryProbability * 100 : null;
    const c = replayed.attemptCount > 0 ? 1 - replayed.uncertainty : 0;

    stateByConceptId[cid] = {
      mEff,
      c,
      state:
        replayed.attemptCount === 0
          ? "not_assessed"
          : mEff >= 80 && c >= 0.6
            ? "mastered"
            : mEff >= 50
              ? "developing"
              : "emerging",
      assessmentCount: replayed.attemptCount,
      lastActivity: replayed.lastObservedAt,
      peakM: mEff,
      exposedOnly: false,
      decayed: false,
      wasUnderstood: mEff !== null && mEff >= READY_LEVEL,
      model: BKT_DEFAULTS.model,
      modelVersion: BKT_DEFAULTS.modelVersion,
      masteryProbability: replayed.masteryProbability,
      uncertainty: replayed.uncertainty,
    };

    if (options.persistCache) {
      const nodeId = cid.includes("::") ? cid.split("::")[1] : cid;
      await CacheModel.updateOne(
        { userId: ownerId, conceptId: cid, model: BKT_DEFAULTS.model },
        {
          $set: {
            userId: ownerId,
            conceptId: cid,
            topicKey: cleanTopicKey,
            nodeId,
            model: BKT_DEFAULTS.model,
            modelVersion: BKT_DEFAULTS.modelVersion,
            masteryProbability: replayed.masteryProbability,
            uncertainty: replayed.uncertainty,
            attemptCount: replayed.attemptCount,
            lastObservedAt: replayed.lastObservedAt,
          },
        },
        { upsert: true }
      ).catch(() => {});
    }
  }

  return stateByConceptId;
}
