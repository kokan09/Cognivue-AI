import dotenv from "dotenv";
dotenv.config({ path: "./.env" });

import mongoose from "mongoose";
import AssessmentAttempt from "../src/models/AssessmentAttempt.model.js";
import { BKT_DEFAULTS, bktStep } from "../src/services/frontier/bkt.service.js";
import { ALPHA_MCQ } from "../src/services/mastery/mastery.config.js";

function clampProb(p) {
  return Math.min(1 - 1e-6, Math.max(1e-6, p));
}

function logLoss(pairs) {
  if (pairs.length === 0) return null;
  const sum = pairs.reduce((acc, { y, p }) => {
    const pp = clampProb(p);
    return acc - (y * Math.log(pp) + (1 - y) * Math.log(1 - pp));
  }, 0);
  return sum / pairs.length;
}

function auc(pairs) {
  const pos = pairs.filter((x) => x.y === 1);
  const neg = pairs.filter((x) => x.y === 0);
  if (pos.length === 0 || neg.length === 0) return null;
  let wins = 0;
  for (const a of pos) {
    for (const b of neg) {
      if (a.p > b.p) wins += 1;
      else if (a.p === b.p) wins += 0.5;
    }
  }
  return wins / (pos.length * neg.length);
}

async function main() {
  const mongoUri = process.env.MONGO_URI || process.env.MONGO_DB;
  if (!mongoUri) {
    console.error("MONGO_URI is not defined.");
    process.exit(1);
  }
  await mongoose.connect(mongoUri);

  const attempts = await AssessmentAttempt.find({})
    .sort({ attemptedAt: 1, createdAt: 1 })
    .lean();

  const observations = [];
  for (const att of attempts) {
    const t = att.attemptedAt || att.createdAt || new Date(0);
    const items = Array.isArray(att.items) ? att.items : [];
    for (const item of items) {
      if (typeof item?.correct === "boolean") {
        observations.push({
          key: `${att.userId}::${att.conceptId}`,
          y: item.correct ? 1 : 0,
          t: new Date(t).getTime(),
        });
      }
    }
  }

  observations.sort((a, b) => a.t - b.t);
  const splitIdx = Math.floor(observations.length * 0.7);
  const testSet = observations.slice(splitIdx);

  console.log(`Total observations: ${observations.length} (train: ${splitIdx}, test: ${testSet.length})`);
  console.log("NOTE: Results on small datasets are indicative only — not statistically validated.");

  if (testSet.length < 5) {
    console.log("Insufficient assessment items for a meaningful chronological evaluation.");
    await mongoose.disconnect();
    return;
  }

  const pctState = new Map();
  const kmmState = new Map();
  const bktState = new Map();

  const pctPairs = [];
  const kmmPairs = [];
  const bktPairs = [];

  observations.forEach((obs, idx) => {
    const ps = pctState.get(obs.key) || { correct: 0, total: 0 };
    const pctPred = ps.total > 0 ? ps.correct / ps.total : 0.5;

    const kmmM = kmmState.has(obs.key) ? kmmState.get(obs.key) : 50;
    const kmmPred = kmmM / 100;

    const bktP = bktState.has(obs.key) ? bktState.get(obs.key) : BKT_DEFAULTS.P_L0;
    const bktPred =
      bktP * (1 - BKT_DEFAULTS.P_S) + (1 - bktP) * BKT_DEFAULTS.P_G;

    if (idx >= splitIdx) {
      pctPairs.push({ y: obs.y, p: pctPred });
      kmmPairs.push({ y: obs.y, p: kmmPred });
      bktPairs.push({ y: obs.y, p: bktPred });
    }

    ps.total += 1;
    ps.correct += obs.y;
    pctState.set(obs.key, ps);

    kmmState.set(obs.key, kmmM + ALPHA_MCQ * ((obs.y ? 100 : 0) - kmmM));
    bktState.set(obs.key, bktStep(bktP, obs.y === 1, BKT_DEFAULTS));
  });

  const format = (name, pairs) => {
    const a = auc(pairs);
    const l = logLoss(pairs);
    console.log(
      `${name.padEnd(18)} | AUC: ${a !== null ? a.toFixed(4) : "n/a"} | LogLoss: ${l !== null ? l.toFixed(4) : "n/a"}`
    );
  };

  format("Percent-Correct", pctPairs);
  format("KMM-derived", kmmPairs);
  format("BKT (uncalibrated)", bktPairs);

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("Evaluation failed:", err);
  process.exit(1);
});
