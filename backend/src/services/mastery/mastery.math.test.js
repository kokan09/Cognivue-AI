import test from "node:test";
import assert from "node:assert/strict";
import {
    applyUpdate,
    behaviourScore,
    classify,
    confidence,
    decay,
    explain,
    frontier,
    mcqScore,
    powScore,
} from "./mastery.math.js";
import { BEH_CAP, DECAY_FLOOR, MCQ_REFERENCE_SIZE } from "./mastery.config.js";

function approxEqual(actual, expected, tolerance = 0.15, msg) {
    assert.ok(
        Math.abs(actual - expected) <= tolerance,
        `${msg ? `${msg}: ` : ""}expected ${actual.toFixed(4)} to be within ${tolerance} of ${expected}`
    );
}

test("V2 Worked Example A: 40 -> 52.4 -> 53.1 -> 60.7", () => {
    // Initial state: M = 40, E = 1
    let state = { M: 40, E: 1, C: confidence(1), peakM: 40, lastWasSurprise: false };

    // Step 1: full-weight MCQ S = 80, medium difficulty
    state = applyUpdate(state, { type: "mcq", s: 80, n: MCQ_REFERENCE_SIZE, avgD: "medium" });
    approxEqual(state.M, 52.4, 0.1, "after MCQ");

    // Step 2: behaviour S = 60
    state = applyUpdate(state, { type: "beh", s: 60 });
    approxEqual(state.M, 53.1, 0.1, "after behaviour");

    // Step 3: proof-of-work S = 70
    state = applyUpdate(state, { type: "pow", s: 70 });
    approxEqual(state.M, 60.7, 0.1, "after POW");
});

test("V2 Worked Example B: slip guard 75 -> 68.6", () => {
    const start = { M: 75, E: 3, C: confidence(3), peakM: 75, lastWasSurprise: false };
    const next = applyUpdate(start, {
        type: "mcq",
        s: 10,
        n: MCQ_REFERENCE_SIZE,
        avgD: "hard",
    });

    approxEqual(next.M, 68.6, 0.1, "slip-guarded mastery");
    assert.equal(next.lastWasSurprise, true);
    assert.equal(next.needsConfirmation, true);

    // Second consecutive sharp drop is no longer damped by slip guard
    const followUp = applyUpdate(next, {
        type: "mcq",
        s: 10,
        n: MCQ_REFERENCE_SIZE,
        avgD: "hard",
    });
    assert.equal(followUp.lastWasSurprise, false);
    assert.equal(followUp.needsConfirmation, false);
    assert.ok(followUp.M < next.M);
});

test("V2 Worked Example C: blame weights 0.6 / 1.4", () => {
    const result = mcqScore(
        [
            { questionId: "q1", difficulty: "medium", correct: false, conceptIds: ["A", "B"] },
        ],
        { A: 70, B: 30 }
    );

    approxEqual(result.byConcept.A.weights[0], 0.6, 0.001, "blame weight A");
    approxEqual(result.byConcept.B.weights[0], 1.4, 0.001, "blame weight B");
});

test("No evidence stays not_assessed and explain reflects it", () => {
    assert.equal(classify(null, 0, 0), "not_assessed");
    assert.equal(classify(40, 0, 0), "not_assessed");
    assert.match(
        explain({ m: null, c: 0, E: 0, state: "not_assessed" }),
        /not yet assessed/i
    );
});

test("Behaviour alone never exceeds 60 or Mastered", () => {
    const beh = behaviourScore(
        {
            activeMs: 9_999_999,
            revisits: 50,
            skips: 0,
            itemsViewed: 100,
            sessionDays: 10,
            totalEvents: 100,
            saved: true,
            codeCopies: 10,
        },
        0
    );
    assert.equal(beh.score, BEH_CAP);
    assert.equal(beh.capped, true);

    let state = { M: null, E: 0, C: 0, peakM: null };
    for (let i = 0; i < 100; i += 1) {
        state = applyUpdate(state, { type: "beh", s: 100 });
        assert.ok(state.M <= BEH_CAP, `M exceeded BEH_CAP: ${state.M}`);
        assert.notEqual(state.state, "mastered");
    }

    // Already above BEH_CAP: behaviour must not pull mastery down
    const strong = applyUpdate({ M: 85, E: 4, C: confidence(4), peakM: 85 }, { type: "beh", s: 60 });
    assert.equal(strong.M, 85);
});

test("M >= 80 with C < 0.6 is classified as developing", () => {
    assert.equal(classify(85, 0.59, 2), "developing");
    assert.equal(classify(85, 0.6, 3), "mastered");
    assert.equal(classify(79.9, 0.9, 10), "developing");
});

test("Decay never goes below 0.5 * peakM", () => {
    const now = Date.parse("2026-12-19T00:00:00Z");
    const longAgo = Date.parse("2020-01-01T00:00:00Z");
    const res = decay(80, 4, 90, longAgo, now);

    assert.equal(res.m, DECAY_FLOOR * 90);
    assert.ok(res.E < 4);
    assert.equal(res.decayed, true);
});

test("Cold start sets M = S and E = min(1, n/ref)", () => {
    const res = applyUpdate(
        { M: null, E: 0, C: 0, peakM: null },
        { type: "mcq", s: 82, n: 2 }
    );
    assert.equal(res.coldStart, true);
    assert.equal(res.M, 82);
    approxEqual(res.E, 2 / MCQ_REFERENCE_SIZE, 0.001, "cold start E");
});

test("POW score uses median, r = 0.5, and flags spread > 20", () => {
    const wide = powScore([50, 75, 90]);
    assert.equal(wide.score, 75);
    assert.equal(wide.r, 0.5);
    assert.equal(wide.spread, 40);
    assert.equal(wide.needsReview, true);

    const tight = powScore([70, 75, 85]);
    assert.equal(tight.score, 75);
    assert.equal(tight.needsReview, false);
});

test("Frontier returns unmastered concepts whose prerequisites >= 50", () => {
    const concepts = [
        { conceptId: "a", m: 60 },
        { conceptId: "b", m: 30 },
        { conceptId: "c", m: 10 },
        { conceptId: "d", m: null },
    ];
    const prereqMap = {
        a: [],
        b: ["a"],
        c: ["b"],
        d: [],
    };
    const next = frontier(concepts, prereqMap).map((c) => c.conceptId);
    assert.deepEqual(next, ["b", "d"]);
});

test("Reachability: learner scoring ~90% on mcq, test, practice across 2 sessions reaches Mastered", () => {
    let state = { M: null, E: 0, C: 0, peakM: null };

    // Session 1: 2-question MCQ, 1 test, 1 practice at 90%
    state = applyUpdate(state, { type: "mcq", s: 90, n: 2, avgD: "medium" });
    state = applyUpdate(state, { type: "test", s: 90, avgD: "medium" });
    state = applyUpdate(state, { type: "practice", s: 90, avgD: "medium" });

    // Session 2: retake MCQ, test, practice at 90%
    state = applyUpdate(state, { type: "mcq", s: 90, n: 2, avgD: "medium", isRetake: true });
    state = applyUpdate(state, { type: "test", s: 90, avgD: "medium", isRetake: true });
    state = applyUpdate(state, { type: "practice", s: 90, avgD: "medium", isRetake: true });

    assert.ok(state.M >= 80, `Expected M >= 80, got ${state.M}`);
    assert.ok(state.C >= 0.6, `Expected C >= 0.6, got ${state.C}`);
    assert.equal(state.state, "mastered");
});
