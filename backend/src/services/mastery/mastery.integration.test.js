import test from "node:test";
import assert from "node:assert/strict";
import {
    applyEvent,
    getFrontier,
    getTopicRollup,
    listConcepts,
} from "./mastery.service.js";
import { checkSubmittedCode, getLatestAttempts, submitAssessment } from "./assessment.service.js";
import { MCQ_REFERENCE_SIZE, RETAKE_DECAY } from "./mastery.config.js";

function makeLean(value) {
    return {
        lean: async () => (value ? structuredClone(value) : value),
    };
}

function createFakeStore() {
    const masteryMap = new Map();
    const attempts = [];
    let writeCount = 0;

    const key = (userId, conceptId) => `${String(userId)}::${conceptId}`;

    const ConceptMastery = {
        findOne: (q) => makeLean(masteryMap.get(key(q.userId, q.conceptId)) || null),
        find: (q) => {
            const rows = [...masteryMap.values()].filter((doc) => {
                if (String(doc.userId) !== String(q.userId)) return false;
                if (q.topicKey && doc.topicKey !== q.topicKey) return false;
                return true;
            });
            return makeLean(rows);
        },
        updateOne: async (filter, update) => {
            writeCount += 1;
            const k = key(filter.userId, filter.conceptId);
            const existing = masteryMap.get(k) || { history: [] };
            const next = {
                ...existing,
                ...(update.$set || {}),
                history: [...(existing.history || [])],
            };
            if (update.$push?.history) {
                next.history.push(update.$push.history);
            }
            masteryMap.set(k, next);
            return { acknowledged: true };
        },
    };

    const AssessmentAttempt = {
        findOne: (q) => {
            const found = attempts.find(
                (a) => String(a.userId) === String(q.userId) && a.attemptId === q.attemptId
            );
            return makeLean(found || null);
        },
        countDocuments: async (q) =>
            attempts.filter(
                (a) =>
                    String(a.userId) === String(q.userId) &&
                    a.conceptId === q.conceptId &&
                    a.source === q.source
            ).length,
        create: async (doc) => {
            const dup = attempts.find(
                (a) => String(a.userId) === String(doc.userId) && a.attemptId === doc.attemptId
            );
            if (dup) {
                const err = new Error("duplicate key");
                err.code = 11000;
                throw err;
            }
            const stored = structuredClone(doc);
            attempts.push(stored);
            return { toObject: () => structuredClone(stored) };
        },
    };

    return {
        masteryMap,
        attempts,
        getWriteCount: () => writeCount,
        ConceptMastery,
        AssessmentAttempt,
    };
}

const sampleCacheDoc = {
    topicKey: "javascript",
    nodeTitleKey: "closures",
    modules: [
        {
            type: "mcq",
            content: {
                questions: [
                    { id: "q1", correctIndex: 1, difficulty: "medium" },
                    { id: "q2", correctIndex: 0, difficulty: "hard" },
                ],
            },
        },
        {
            type: "test",
            content: {
                id: "t1",
                correctOptionIndex: 2,
            },
        },
        {
            type: "project",
            content: {
                requirements: ["req1", "req2", "req3"],
            },
        },
    ],
};

test("applyEvent persists with lazy decay and listConcepts reads decayed values without saving", async () => {
    const store = createFakeStore();
    const deps = { ConceptMastery: store.ConceptMastery };
    const t0 = new Date("2026-10-01T00:00:00Z");
    const tLater = new Date("2026-12-19T00:00:00Z");

    const res = await applyEvent("u1", "javascript::closures", {
        type: "mcq",
        s: 80,
        n: MCQ_REFERENCE_SIZE,
        t: t0,
    }, { deps });

    assert.equal(res.m, 80);
    assert.ok(res.explanation.includes("80"));
    assert.equal(store.getWriteCount(), 1);

    const list = await listConcepts("u1", { topic: "JavaScript" }, { deps, now: tLater });
    assert.equal(list.length, 1);
    assert.ok(list[0].m < 80, "expected lazy decay on read");
    assert.equal(store.getWriteCount(), 1, "listConcepts must NOT save");
});

test("submitAssessment scores MCQ server-side, rejects unknown IDs, is idempotent, and decays retakes", async () => {
    const store = createFakeStore();
    const appliedEvents = [];
    const deps = {
        ConceptMastery: store.ConceptMastery,
        AssessmentAttempt: store.AssessmentAttempt,
        ModuleCache: { findOne: () => makeLean(sampleCacheDoc) },
        applyEvent: async (uid, cid, ev, opts) => {
            appliedEvents.push(ev);
            return applyEvent(uid, cid, ev, { ...opts, deps: { ConceptMastery: store.ConceptMastery } });
        },
    };

    // Unknown questionId rejected
    await assert.rejects(
        () =>
            submitAssessment("u1", {
                topic: "JavaScript",
                nodeId: "closures",
                nodeTitle: "Closures",
                source: "mcq",
                attemptId: "a-bad",
                answers: [{ questionId: "fake-q", selectedIndex: 1 }],
            }, { deps }),
        /Unknown questionId/
    );

    // First valid attempt: 1 right, 1 wrong -> 50
    const first = await submitAssessment("u1", {
        topic: "JavaScript",
        nodeId: "closures",
        nodeTitle: "Closures",
        source: "mcq",
        attemptId: "a-1",
        answers: [
            { questionId: "q1", selectedIndex: 1 },
            { questionId: "q2", selectedIndex: 3 },
        ],
    }, { deps });

    assert.equal(first.duplicate, false);
    assert.equal(first.attempt.score, 50);
    assert.equal(first.attempt.attemptNumber, 1);
    assert.equal(appliedEvents.length, 1);

    // Retry with same attemptId -> idempotent, no second applyEvent
    const retry = await submitAssessment("u1", {
        topic: "JavaScript",
        nodeId: "closures",
        nodeTitle: "Closures",
        source: "mcq",
        attemptId: "a-1",
        answers: [
            { questionId: "q1", selectedIndex: 1 },
            { questionId: "q2", selectedIndex: 0 },
        ],
    }, { deps });

    assert.equal(retry.duplicate, true);
    assert.equal(retry.attempt.score, 50);
    assert.equal(appliedEvents.length, 1);

    // Second attempt (retake) -> attemptNumber = 2, omega scaled by RETAKE_DECAY
    const second = await submitAssessment("u1", {
        topic: "JavaScript",
        nodeId: "closures",
        nodeTitle: "Closures",
        source: "mcq",
        attemptId: "a-2",
        answers: [
            { questionId: "q1", selectedIndex: 1 },
            { questionId: "q2", selectedIndex: 0 },
        ],
    }, { deps });

    assert.equal(second.duplicate, false);
    assert.equal(second.attempt.attemptNumber, 2);
    assert.equal(second.attempt.score, 100);
    assert.ok(
        Math.abs(appliedEvents[1].omega - appliedEvents[0].omega * RETAKE_DECAY) < 1e-9,
        "retake omega should be multiplied by RETAKE_DECAY^(attemptNumber-1)"
    );
});

test("submitAssessment scores test rules and practice step bounds on the server", async () => {
    const store = createFakeStore();
    const deps = {
        ConceptMastery: store.ConceptMastery,
        AssessmentAttempt: store.AssessmentAttempt,
        ModuleCache: { findOne: () => makeLean(sampleCacheDoc) },
    };

    // Test: correct after wrong attempt (50) - 1 hint (10) = 40, solutionRevealed caps at 30
    const testRes = await submitAssessment("u1", {
        topic: "JavaScript",
        nodeId: "closures",
        nodeTitle: "Closures",
        source: "test",
        attemptId: "t-1",
        answers: { questionId: "t1", selectedIndex: 2, attempts: 2, hintsUsed: 1, solutionRevealed: true },
    }, { deps });
    assert.equal(testRes.attempt.score, 30);

    // Practice: reject invalid step index
    await assert.rejects(
        () =>
            submitAssessment("u1", {
                topic: "JavaScript",
                nodeId: "closures",
                nodeTitle: "Closures",
                source: "practice",
                attemptId: "p-bad",
                answers: { checkedSteps: [0, 99] },
            }, { deps }),
        /Unknown practice step id/
    );

    // Practice: 2 of 3 steps checked -> 66.67
    const practiceRes = await submitAssessment("u1", {
        topic: "JavaScript",
        nodeId: "closures",
        nodeTitle: "Closures",
        source: "practice",
        attemptId: "p-1",
        answers: { checkedSteps: [0, 2] },
    }, { deps });
    assert.ok(Math.abs(practiceRes.attempt.score - (200 / 3)) < 0.01);
});

test("getTopicRollup averages only nodes with evidence and getFrontier treats missing prereqs as unsatisfied", async () => {
    const store = createFakeStore();
    const graph = {
        rootTopic: "JavaScript",
        nodes: [
            { id: "root", title: "JavaScript", level: 0, parentId: null, prerequisites: [] },
            { id: "core", title: "Core", level: 1, parentId: "root", prerequisites: [] },
            { id: "scope", title: "Scope", level: 2, parentId: "core", prerequisites: [] },
            { id: "closures", title: "Closures", level: 2, parentId: "core", prerequisites: ["scope"] },
            { id: "async", title: "Async", level: 1, parentId: "root", prerequisites: ["core"] },
        ],
        edges: [],
    };
    const deps = {
        ConceptMastery: store.ConceptMastery,
        KnowledgeGraph: { findOne: () => makeLean(graph) },
    };

    const now = new Date("2026-12-19T00:00:00Z");
    await applyEvent("u1", "javascript::scope", { type: "mcq", s: 60, n: 3, t: now }, { deps });

    const rollup = await getTopicRollup("u1", "javascript", { deps, now });
    assert.equal(rollup.hasEvidence, true);
    // Only scope (60) has evidence under core; closures has no evidence so must NOT be averaged as 0
    const core = rollup.level1Concepts.find((c) => c.nodeId === "core");
    assert.equal(core.m, 60);
    const asyncNode = rollup.level1Concepts.find((c) => c.nodeId === "async");
    assert.equal(asyncNode.m, null);
    assert.equal(asyncNode.state, "not_assessed");
    assert.equal(rollup.topicMastery, 60);

    const frontierRes = await getFrontier("u1", "javascript", { deps, now });
    const ids = frontierRes.frontier.map((c) => c.nodeId);
    // core (no prereqs, unassessed) and closures (prereq scope = 60 >= 50) are frontier;
    // async depends on core (no evidence -> treated as M=0 < 50), so excluded
    assert.deepEqual(ids.sort(), ["closures", "core"]);
    // Returned unassessed items still keep m: null
    assert.equal(frontierRes.frontier.find((c) => c.nodeId === "core").m, null);
});

test("checkSubmittedCode validates syntax fixes and rejects empty code", () => {
    const exact = checkSubmittedCode(
        "const x = 1;\n// comment\nreturn x;",
        "const x = 1;\nreturn x;"
    );
    assert.equal(exact.passed, true);
    assert.equal(exact.matchPct, 100);

    const empty = checkSubmittedCode("   ", "const x = 1;");
    assert.equal(empty.passed, false);
    assert.equal(empty.matchPct, 0);

    const wrong = checkSubmittedCode("let y = 999;", "const result = items.map(i => i * 2);");
    assert.equal(wrong.passed, false);
    assert.ok(wrong.matchPct < 90);
});

test("submitAssessment stores code check, validates GitHub repo URL, and getLatestAttempts restores state", async () => {
    const store = createFakeStore();
    const cacheWithSolution = structuredClone(sampleCacheDoc);
    cacheWithSolution.modules[1].content.buggyCode = "const x = 1 +;";
    cacheWithSolution.modules[1].content.correctSolution = "const x = 1 + 2;";
    const deps = {
        ConceptMastery: store.ConceptMastery,
        AssessmentAttempt: {
            ...store.AssessmentAttempt,
            find: (q) => ({
                sort: () => makeLean(
                    store.attempts.filter(
                        (a) =>
                            String(a.userId) === String(q.userId) &&
                            a.conceptId === q.conceptId
                    ).reverse()
                ),
            }),
        },
        ModuleCache: { findOne: () => makeLean(cacheWithSolution) },
    };

    const testRes = await submitAssessment("u1", {
        topic: "JavaScript",
        nodeId: "closures",
        nodeTitle: "Closures",
        source: "test",
        attemptId: "t-code-1",
        answers: {
            questionId: "t1",
            submittedCode: "const x = 1 + 2;",
            selectedIndex: 2,
            hintsUsed: 0,
            solutionRevealed: false,
            attempts: 1,
        },
    }, { deps });
    assert.equal(testRes.attempt.meta.locked, true);
    assert.equal(testRes.attempt.meta.codeCheck.passed, true);
    assert.equal(testRes.attempt.score, 100);

    await assert.rejects(
        () =>
            submitAssessment("u1", {
                topic: "JavaScript",
                nodeId: "closures",
                nodeTitle: "Closures",
                source: "practice",
                attemptId: "p-bad-url",
                answers: { repoUrl: "https://evil.example.com/foo/bar", checkedSteps: [0] },
            }, { deps }),
        /valid GitHub repository URL/
    );

    const projRes = await submitAssessment("u1", {
        topic: "JavaScript",
        nodeId: "closures",
        nodeTitle: "Closures",
        source: "practice",
        attemptId: "p-repo-1",
        answers: { repoUrl: "https://github.com/octocat/hello-world", checkedSteps: [0, 1, 2] },
    }, { deps });
    assert.equal(projRes.attempt.meta.repoUrl, "https://github.com/octocat/hello-world");
    assert.equal(projRes.attempt.meta.locked, true);
    assert.equal(projRes.attempt.score, 100);

    const latest = await getLatestAttempts("u1", { topic: "JavaScript", nodeId: "closures" }, { deps });
    assert.equal(latest.test.meta.submittedCode, "const x = 1 + 2;");
    assert.equal(latest.practice.meta.repoUrl, "https://github.com/octocat/hello-world");
    assert.equal(latest.mcq, null);
});
