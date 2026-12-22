import test from "node:test";
import assert from "node:assert/strict";
import { BKT_DEFAULTS, bktStep, computeUncertainty, replayBkt } from "./bkt.service.js";

test("BKT equations update upward on correct and downward on incorrect (before transition)", () => {
  const p0 = 0.5;
  const afterCorrect = bktStep(p0, true, { P_L0: p0, P_T: 0, P_S: 0.1, P_G: 0.25 });
  const expectedCorrect = (0.5 * 0.9) / (0.5 * 0.9 + 0.5 * 0.25);
  assert.ok(Math.abs(afterCorrect - expectedCorrect) < 1e-9);

  const afterIncorrect = bktStep(p0, false, { P_L0: p0, P_T: 0, P_S: 0.1, P_G: 0.25 });
  const expectedIncorrect = (0.5 * 0.1) / (0.5 * 0.1 + 0.5 * 0.75);
  assert.ok(Math.abs(afterIncorrect - expectedIncorrect) < 1e-9);

  // Transition applies p + (1 - p) * T
  const withTransition = bktStep(p0, true, { P_L0: p0, P_T: 0.2, P_S: 0.1, P_G: 0.25 });
  assert.ok(Math.abs(withTransition - (expectedCorrect + (1 - expectedCorrect) * 0.2)) < 1e-9);
});

test("replayBkt is chronological and idempotent", () => {
  const obs = [
    { correct: true, t: "2026-12-03T00:00:00Z" },
    { correct: false, t: "2026-12-01T00:00:00Z" },
    { correct: true, t: "2026-12-02T00:00:00Z" },
  ];
  const r1 = replayBkt(obs, BKT_DEFAULTS);
  const r2 = replayBkt([...obs].reverse(), BKT_DEFAULTS);

  assert.equal(r1.attemptCount, 3);
  assert.equal(r1.masteryProbability, r2.masteryProbability);
  assert.equal(r1.uncertainty, r2.uncertainty);
  assert.equal(computeUncertainty(0.5), 1);
  assert.equal(computeUncertainty(1), 0);
  assert.equal(computeUncertainty(0), 0);
});
