import test from "node:test";
import assert from "node:assert/strict";
import {
    computeBaseline,
    computeEWMA,
    computeGrowthRate,
    computeMAD,
    computeModifiedZScore,
    computeNormalizedInterest,
} from "./collective.math.js";
import {
    buildTimeBucketsFromEvents,
    getIsoWeekBucket,
} from "./collective.aggregation.js";
import { evaluateCollectiveWave, mergeWaveHistory } from "./waveClassifier.js";
import {
    findRelatedCoGrowingConcepts,
    sanitizeWaveRecord,
} from "./collectiveCuriosity.service.js";
import { detectBurst } from "./burstDetection.service.js";

function makeBucket(weekOffset, interest, uniqueLearners = 15, activePop = 100, overrides = {}) {
    const start = new Date(Date.UTC(2026, 9, 5 + weekOffset * 7));
    const { timeBucket, bucketStart } = getIsoWeekBucket(start);
    return {
        conceptId: overrides.conceptId || "ai::rag",
        topicKey: overrides.topicKey || "ai",
        topic: overrides.topic || "AI",
        nodeId: overrides.nodeId || "rag",
        nodeTitle: overrides.nodeTitle || "RAG",
        timeBucket,
        bucketType: overrides.bucketType || "weekly",
        bucketStart,
        uniqueLearners,
        activePopulation: activePop,
        normalizedInterest: interest,
        suppressed: false,
        dataQuality: "ok",
        ...overrides,
    };
}

function makeDailyBucket(dayOffset, interest, uniqueLearners = 15, activePop = 100, overrides = {}) {
    const start = new Date(Date.UTC(2026, 11, 1 + dayOffset));
    return {
        conceptId: "ai::rag",
        topicKey: "ai",
        topic: "AI",
        nodeId: "rag",
        nodeTitle: "RAG",
        timeBucket: start.toISOString().slice(0, 10),
        bucketType: "daily",
        bucketStart: start,
        uniqueLearners,
        activePopulation: activePop,
        normalizedInterest: interest,
        suppressed: false,
        dataQuality: "ok",
        ...overrides,
    };
}

test("1. Concept with no historical activity stays INSUFFICIENT_DATA", () => {
    const res = evaluateCollectiveWave([]);
    assert.equal(res.waveState, "INSUFFICIENT_DATA");
    assert.equal(res.currentInterest, null);
    assert.equal(res.anomalyScore, null);
});

test("2. Concept with consistently low activity is STEADY", () => {
    const buckets = [
        makeBucket(0, 6),
        makeBucket(1, 5.5),
        makeBucket(2, 6.2),
        makeBucket(3, 5.8),
        makeBucket(4, 6.0),
    ];
    const res = evaluateCollectiveWave(buckets);
    assert.equal(res.waveState, "STEADY");
    assert.equal(res.isHistoricallyPopular, false);
});

test("3. Concept with steadily increasing unique learners accelerates", () => {
    const buckets = [
        makeBucket(0, 8, 8, 100),
        makeBucket(1, 11, 11, 100),
        makeBucket(2, 17, 17, 100),
        makeBucket(3, 39, 39, 100),
        makeBucket(4, 64, 64, 100),
    ];
    const res = evaluateCollectiveWave(buckets);
    assert.ok(["ACCELERATING", "EMERGING"].includes(res.waveState));
    assert.ok(res.growthRate > 0.35);
    assert.ok(res.anomalyScore > 1.8);
});

test("4. Concept with sudden unusual growth after steady baseline is EMERGING", () => {
    const buckets = [
        makeBucket(0, 8, 8, 100),
        makeBucket(1, 10, 10, 100),
        makeBucket(2, 9, 9, 100),
        makeBucket(3, 11, 11, 100),
        makeBucket(4, 28, 28, 100),
    ];
    // Give flat-ish prior state so momentum is first jump -> EMERGING
    const res = evaluateCollectiveWave(buckets, { previousState: "STEADY" });
    assert.ok(["EMERGING", "ACCELERATING"].includes(res.waveState));
    assert.ok(res.currentInterest > res.baseline);
});

test("5. Historically popular concept without new growth is STEADY, not EMERGING", () => {
    const buckets = [
        makeBucket(0, 58, 58, 100),
        makeBucket(1, 61, 61, 100),
        makeBucket(2, 60, 60, 100),
        makeBucket(3, 59, 59, 100),
        makeBucket(4, 61, 61, 100),
    ];
    const res = evaluateCollectiveWave(buckets);
    assert.equal(res.waveState, "STEADY");
    assert.equal(res.isHistoricallyPopular, true);
});

test("6. Temporary one-day spike in daily buckets is not classified as ACCELERATING or EMERGING", () => {
    const buckets = [
        makeDailyBucket(0, 8, 8, 100),
        makeDailyBucket(1, 9, 9, 100),
        makeDailyBucket(2, 7, 7, 100),
        makeDailyBucket(3, 8, 8, 100),
        makeDailyBucket(4, 30, 30, 100),
    ];
    const res = evaluateCollectiveWave(buckets);
    assert.equal(res.waveState, "STEADY");
    assert.match(res.reasons[0], /single-period spike/i);
});

test("7. Concept with sustained acceleration across multiple buckets is ACCELERATING", () => {
    const buckets = [
        makeBucket(0, 6, 6, 100),
        makeBucket(1, 7, 7, 100),
        makeBucket(2, 12, 12, 100),
        makeBucket(3, 22, 22, 100),
        makeBucket(4, 35, 35, 100),
    ];
    const res = evaluateCollectiveWave(buckets, { previousState: "EMERGING" });
    assert.equal(res.waveState, "ACCELERATING");
    assert.ok(res.burstScore >= 45);
});

test("8. Concept reaching a local activity peak transitions to PEAK", () => {
    const buckets = [
        makeBucket(0, 10, 10, 100),
        makeBucket(1, 12, 12, 100),
        makeBucket(2, 11, 11, 100),
        makeBucket(3, 38, 38, 100),
        makeBucket(4, 48, 48, 100),
        makeBucket(5, 45, 45, 100),
    ];
    const res = evaluateCollectiveWave(buckets, { previousState: "ACCELERATING" });
    assert.equal(res.waveState, "PEAK");
    assert.ok(res.peakAt instanceof Date);
});

test("9. Concept with stabilizing activity after prior peak transitions to STABILIZING", () => {
    const buckets = [
        makeBucket(0, 10, 10, 100),
        makeBucket(1, 10, 10, 100),
        makeBucket(2, 11, 11, 100),
        makeBucket(3, 40, 40, 100),
        makeBucket(4, 31, 31, 100),
        makeBucket(5, 29, 29, 100),
        makeBucket(6, 28, 28, 100),
    ];
    const res = evaluateCollectiveWave(buckets, { previousState: "PEAK" });
    assert.equal(res.waveState, "STABILIZING");
});

test("10. Concept with sustained declining activity is DECLINING", () => {
    const buckets = [
        makeBucket(0, 40, 40, 100),
        makeBucket(1, 42, 42, 100),
        makeBucket(2, 38, 38, 100),
        makeBucket(3, 25, 25, 100),
        makeBucket(4, 16, 16, 100),
        makeBucket(5, 10, 10, 100),
    ];
    const res = evaluateCollectiveWave(buckets, { previousState: "STABILIZING" });
    assert.equal(res.waveState, "DECLINING");
});

test("11. Platform population growing while normalized interest remains stable stays STEADY", () => {
    // Unique learners double 5x (10 -> 50), but active population also grows 5x (50 -> 250) => R = 20% every week
    const buckets = [
        makeBucket(0, computeNormalizedInterest(10, 50), 10, 50),
        makeBucket(1, computeNormalizedInterest(20, 100), 20, 100),
        makeBucket(2, computeNormalizedInterest(30, 150), 30, 150),
        makeBucket(3, computeNormalizedInterest(40, 200), 40, 200),
        makeBucket(4, computeNormalizedInterest(50, 250), 50, 250),
    ];
    const res = evaluateCollectiveWave(buckets);
    assert.equal(res.waveState, "STEADY");
    assert.equal(res.growthRate, 0);
});

test("12. One learner generating 100 repeated events counts as 1 unique learner", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    const events = [
        ...Array.from({ length: 100 }, () => ({
            userId: "u-spammer",
            type: "search",
            topic: "AI",
            nodeId: "rag",
            nodeTitle: "RAG",
            clientTs: "2026-12-18T10:00:00Z",
        })),
        ...["u2", "u3", "u4", "u5", "u6"].map((uid) => ({
            userId: uid,
            type: "search",
            topic: "AI",
            nodeId: "rag",
            nodeTitle: "RAG",
            clientTs: "2026-12-18T11:00:00Z",
        })),
    ];

    const { records } = buildTimeBucketsFromEvents(events, {
        bucketType: "weekly",
        now,
        minCohort: 5,
        minActivePopulation: 5,
    });
    assert.equal(records.length, 1);
    assert.equal(records[0].uniqueLearners, 6);
    assert.equal(records[0].exploratoryActivity, 6);
    assert.equal(records[0].normalizedInterest, 100);
});

test("13. Multiple learners independently exploring the same concept aggregate cleanly", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    const events = [
        ...["u1", "u2", "u3", "u4", "u5"].map((uid) => ({
            userId: uid,
            type: "revisit",
            topic: "DBMS",
            nodeId: "bcnf",
            nodeTitle: "BCNF",
            clientTs: "2026-12-18T10:00:00Z",
        })),
        ...["u6", "u7", "u8", "u9", "u10"].map((uid) => ({
            userId: uid,
            type: "session_start",
            clientTs: "2026-12-18T10:00:00Z",
        })),
    ];

    const { records } = buildTimeBucketsFromEvents(events, {
        bucketType: "weekly",
        now,
        minCohort: 5,
        minActivePopulation: 5,
    });
    assert.equal(records.length, 1);
    assert.equal(records[0].uniqueLearners, 5);
    assert.equal(records[0].activePopulation, 10);
    assert.equal(records[0].normalizedInterest, 50);
});

test("14. Duplicate aggregation processing does not duplicate wave history entries", () => {
    const snap = {
        t: new Date("2026-12-20T10:00:00Z"),
        bucket: "2026-W51",
        fromState: "STEADY",
        toState: "EMERGING",
        intensity: 62,
        normalizedInterest: 30,
        smoothedActivity: 24,
        anomalyScore: 2.5,
        growthRate: 1.5,
        confidence: 0.7,
        reason: "Unusual growth",
    };

    const h1 = mergeWaveHistory([], snap);
    const h2 = mergeWaveHistory(h1, snap);
    const h3 = mergeWaveHistory(h2, { ...snap, bucket: "2026-W52" }); // same state, no dup transition
    assert.equal(h1.length, 1);
    assert.equal(h2.length, 1);
    assert.equal(h3.length, 1);
});

test("15. Zero active learner population returns null safely", () => {
    assert.equal(computeNormalizedInterest(5, 0), null);
    assert.equal(computeNormalizedInterest(0, 0), null);
    assert.equal(computeNormalizedInterest(5, -3), null);
});

test("16. Insufficient historical baseline yields INSUFFICIENT_DATA and null anomalyScore", () => {
    const buckets = [makeBucket(0, 10, 10, 100), makeBucket(1, 20, 20, 100)];
    const res = evaluateCollectiveWave(buckets);
    assert.equal(res.waveState, "INSUFFICIENT_DATA");
    assert.equal(res.baseline, null);
    assert.equal(res.anomalyScore, null);
    assert.equal(detectBurst({ baselineSufficient: false }).isBurst, false);
});

test("17. MAD equal to zero uses bounded fallback and never returns Infinity or NaN", () => {
    const base = computeBaseline([10, 10, 10, 10]);
    assert.equal(base.mad, 0);
    const same = computeModifiedZScore(10, base);
    assert.equal(same.zScore, 0);
    assert.equal(same.madZeroFallback, true);

    const higher = computeModifiedZScore(100, base);
    assert.ok(Number.isFinite(higher.zScore));
    assert.ok(higher.zScore > 0 && higher.zScore <= 10);
    assert.equal(higher.madZeroFallback, true);
    assert.equal(computeMAD([10, 10, 10]), 0);
});

test("18. New concept with no prior baseline does not falsely emit EMERGING", () => {
    const res = evaluateCollectiveWave([makeBucket(0, 45, 45, 100)]);
    assert.equal(res.waveState, "INSUFFICIENT_DATA");
    assert.equal(res.growthRate, null);
});

test("19. Small cohort suppression hides counts and emits SUPPRESSED", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    const events = ["u1", "u2", "u3"].map((uid) => ({
        userId: uid,
        type: "search",
        topic: "AI",
        nodeId: "secret-node",
        clientTs: "2026-12-18T10:00:00Z",
    }));
    const { records } = buildTimeBucketsFromEvents(events, {
        bucketType: "weekly",
        now,
        minCohort: 5,
        minActivePopulation: 5,
    });
    assert.equal(records.length, 1);
    assert.equal(records[0].suppressed, true);
    assert.equal(records[0].uniqueLearners, null);
    assert.equal(records[0].normalizedInterest, null);

    const wave = evaluateCollectiveWave(records, { minCohort: 5 });
    assert.equal(wave.waveState, "SUPPRESSED");
    assert.equal(wave.suppressed, true);
});

test("20. Different users and concepts are isolated cleanly during aggregation", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    const events = [
        ...["u1", "u2", "u3", "u4", "u5"].map((uid) => ({
            userId: uid,
            type: "search",
            topic: "AI",
            nodeId: "rag",
            clientTs: "2026-12-18T10:00:00Z",
        })),
        ...["u6", "u7", "u8", "u9", "u10"].map((uid) => ({
            userId: uid,
            type: "search",
            topic: "DBMS",
            nodeId: "acid",
            clientTs: "2026-12-18T10:00:00Z",
        })),
    ];
    const { records } = buildTimeBucketsFromEvents(events, {
        bucketType: "weekly",
        now,
        minCohort: 5,
        minActivePopulation: 5,
    });
    assert.equal(records.length, 2);
    const rag = records.find((r) => r.conceptId === "ai::rag");
    const acid = records.find((r) => r.conceptId === "dbms::acid");
    assert.equal(rag.uniqueLearners, 5);
    assert.equal(acid.uniqueLearners, 5);
    assert.equal(rag.activePopulation, 10);
    assert.equal(rag.normalizedInterest, 50);
    assert.equal(acid.normalizedInterest, 50);
});

test("21. Related concepts in KnowledgeGraph show simultaneous co-growth", () => {
    const graph = {
        nodes: [
            { id: "embeddings", title: "Embeddings", parentId: "ai-core", prerequisites: [] },
            { id: "rag", title: "RAG", parentId: "ai-core", prerequisites: ["embeddings"] },
            { id: "fine-tuning", title: "Fine-Tuning", parentId: "ai-core", prerequisites: [] },
        ],
        edges: [
            { from: "embeddings", to: "rag", relationship: "prerequisite" },
            { from: "rag", to: "fine-tuning", relationship: "RELATED_TO" },
        ],
    };

    const waves = new Map([
        ["ai::rag", { conceptId: "ai::rag", topicKey: "ai", nodeId: "rag", nodeTitle: "RAG", waveState: "EMERGING", growthRate: 0.8 }],
        ["ai::embeddings", { conceptId: "ai::embeddings", topicKey: "ai", nodeId: "embeddings", nodeTitle: "Embeddings", waveState: "ACCELERATING", growthRate: 0.6, currentInterest: 32 }],
        ["ai::fine-tuning", { conceptId: "ai::fine-tuning", topicKey: "ai", nodeId: "fine-tuning", nodeTitle: "Fine-Tuning", waveState: "STEADY", growthRate: 0.02, currentInterest: 15 }],
    ]);

    const related = findRelatedCoGrowingConcepts(waves.get("ai::rag"), graph, waves);
    assert.equal(related.length, 2);
    assert.equal(related[0].nodeId, "embeddings");
    assert.equal(related[0].coGrowing, true);
    assert.equal(related[1].nodeId, "fine-tuning");
    assert.equal(related[1].coGrowing, false);
});

test("22. Out-of-order events are bucketed and sorted chronologically before EWMA", () => {
    const now = new Date("2026-12-30T12:00:00Z");
    const users = ["u1", "u2", "u3", "u4", "u5"];
    const events = [
        // Later week first
        ...users.map((uid) => ({ userId: uid, type: "search", topic: "AI", nodeId: "rag", clientTs: "2026-12-22T10:00:00Z" })),
        // Earlier week second
        ...users.map((uid) => ({ userId: uid, type: "search", topic: "AI", nodeId: "rag", clientTs: "2026-12-08T10:00:00Z" })),
    ];

    const { records } = buildTimeBucketsFromEvents(events, {
        bucketType: "weekly",
        now,
        minCohort: 5,
        minActivePopulation: 5,
    });
    assert.equal(records.length, 2);
    assert.ok(records[0].bucketStart < records[1].bucketStart);

    const ewma = computeEWMA([10, 20, 30], 0.5);
    assert.deepEqual(ewma, [10, 15, 22.5]);
    assert.ok(computeGrowthRate(20, 10) === 1);
});

test("23. Privacy verification: sanitized API payloads never expose userId, sessionId, or email", () => {
    const rawDoc = {
        conceptId: "ai::rag",
        topicKey: "ai",
        topic: "AI",
        nodeId: "rag",
        nodeTitle: "RAG",
        userId: "should-never-leak",
        sessionId: "sess-secret",
        email: "learner@example.com",
        waveState: "EMERGING",
        suppressed: false,
        uniqueLearners: 14,
        activePopulation: 50,
        currentInterest: 28,
        reasons: ["Rising"],
        relatedConcepts: [],
    };
    const clean = sanitizeWaveRecord(rawDoc);
    assert.equal("userId" in clean, false);
    assert.equal("sessionId" in clean, false);
    assert.equal("email" in clean, false);

    const suppressed = sanitizeWaveRecord({ ...rawDoc, suppressed: true, waveState: "SUPPRESSED" });
    assert.equal(suppressed.uniqueLearners, null);
    assert.equal(suppressed.activePopulation, null);
    assert.equal(suppressed.currentInterest, null);
    assert.ok(suppressed.suppressionMessage);
});
