import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BEHAVIOR_EVENT_TYPES } from "../../models/BehaviorEvent.model.js";
import {
    DECAY_LAMBDA_PER_DAY,
    DORMANCY,
    EVENT_CLASSIFICATION,
    MS_PER_DAY,
    RESURFACING,
} from "./curiosity.config.js";
import {
    aggregateDailyBuckets,
    computeConfidence,
    computeCuriosityTrend,
    computeDecayedScore,
    computeWindowIntensities,
    exponentialDecayWeight,
    normalizeAndSortEvents,
    repetitionFactor,
    saturateDailyPositive,
} from "./curiosity.math.js";
import { evaluateConceptCuriosity } from "./curiosity.classifier.js";
import {
    getConceptCuriosity,
    listCuriosityStates,
    updateConceptCuriosity,
} from "./curiosity.service.js";

const NOW = new Date("2026-12-30T12:00:00.000Z");

function daysAgo(days, hourOffset = 0) {
    return new Date(NOW.getTime() - days * MS_PER_DAY + hourOffset * 3600 * 1000);
}

function ev(type, days, extra = {}) {
    return {
        type,
        topic: extra.topic ?? "Machine Learning",
        nodeId: extra.nodeId ?? "neural-networks",
        nodeTitle: extra.nodeTitle ?? "Neural Networks",
        sessionId: extra.sessionId ?? `sess-d${days}`,
        durationMs: extra.durationMs ?? 0,
        value: extra.value,
        clientTs: daysAgo(days, extra.hourOffset ?? 0),
        ...extra.raw,
    };
}

// Lightweight in-memory Mongoose-like model stubs for isolated service tests (user isolation, etc.)
function makeInMemoryModels() {
    const eventsStore = [];
    const statesStore = [];

    const matchesQuery = (doc, query = {}) => {
        for (const [k, v] of Object.entries(query)) {
            if (k === "$or") {
                if (!v.some((clause) => matchesQuery(doc, clause))) return false;
                continue;
            }
            const docVal = doc[k];
            if (v instanceof RegExp) {
                if (!v.test(String(docVal ?? ""))) return false;
            } else if (v && typeof v === "object" && !Array.isArray(v)) {
                if ("$gte" in v) {
                    const t = docVal ? new Date(docVal).getTime() : NaN;
                    if (!Number.isFinite(t) || t < new Date(v.$gte).getTime()) return false;
                }
                if ("$exists" in v) {
                    const exists = docVal !== undefined;
                    if (exists !== v.$exists) return false;
                }
                if ("$ne" in v && docVal === v.$ne) return false;
                if ("$type" in v && v.$type === "string" && typeof docVal !== "string") return false;
            } else {
                if (String(docVal ?? "") !== String(v ?? "")) return false;
            }
        }
        return true;
    };

    const BehaviorEventStub = {
        seed(docs) {
            eventsStore.push(...docs);
        },
        find(query) {
            return {
                lean: async () => eventsStore.filter((d) => matchesQuery(d, query)),
            };
        },
        findOne(query) {
            let sortSpec = null;
            const chain = {
                sort(s) {
                    sortSpec = s;
                    return chain;
                },
                select() {
                    return chain;
                },
                lean: async () => {
                    let list = eventsStore.filter((d) => matchesQuery(d, query));
                    if (sortSpec) {
                        list = [...list].sort((a, b) => {
                            const ta = new Date(a.clientTs || a.createdAt || 0).getTime();
                            const tb = new Date(b.clientTs || b.createdAt || 0).getTime();
                            return tb - ta;
                        });
                    }
                    return list[0] || null;
                },
            };
            return chain;
        },
        aggregate: async (pipeline) => {
            const match = pipeline[0]?.$match || {};
            const filtered = eventsStore.filter((d) => matchesQuery(d, match));
            const groups = new Map();
            for (const d of filtered) {
                const tk = String(d.topic || "").toLowerCase();
                const nid = d.nodeId || "__topic__";
                const key = `${tk}\0${nid}`;
                groups.set(key, {
                    _id: { topicKey: tk, nodeId: nid },
                    topic: d.topic,
                    nodeTitle: d.nodeTitle,
                });
            }
            return [...groups.values()];
        },
    };

    const CuriosityStateStub = {
        find(query) {
            return {
                lean: async () => statesStore.filter((d) => matchesQuery(d, query)),
                select() {
                    return this;
                },
                sort() {
                    return this;
                },
            };
        },
        findOne(query) {
            return {
                lean: async () => statesStore.find((d) => matchesQuery(d, query)) || null,
            };
        },
        findOneAndUpdate(query, update) {
            return {
                lean: async () => {
                    const idx = statesStore.findIndex((d) => matchesQuery(d, query));
                    const nextDoc = { ...(update.$set || {}) };
                    if (idx >= 0) {
                        statesStore[idx] = { ...statesStore[idx], ...nextDoc };
                        return statesStore[idx];
                    }
                    statesStore.push(nextDoc);
                    return nextDoc;
                },
            };
        },
    };

    return {
        eventsStore,
        statesStore,
        deps: { BehaviorEvent: BehaviorEventStub, CuriosityState: CuriosityStateStub },
    };
}

describe("TCDM configuration & mathematical kernels", () => {
    it("maps all 33 BehaviorEvent types explicitly without missing entries", () => {
        for (const eventType of BEHAVIOR_EVENT_TYPES) {
            assert.ok(
                eventType in EVENT_CLASSIFICATION,
                `Missing event classification for "${eventType}"`
            );
        }
        assert.equal(Object.keys(EVENT_CLASSIFICATION).length, BEHAVIOR_EVENT_TYPES.length);
    });

    it("applies exponential time decay accurately", () => {
        assert.equal(exponentialDecayWeight(0), 1);
        const halfLifeDays = Math.log(2) / DECAY_LAMBDA_PER_DAY;
        assert.ok(Math.abs(exponentialDecayWeight(halfLifeDays) - 0.5) < 1e-6);
        assert.ok(exponentialDecayWeight(30) < exponentialDecayWeight(7));
        assert.ok(exponentialDecayWeight(90) < 0.02);
    });

    it("applies diminishing returns and daily positive saturation", () => {
        assert.equal(repetitionFactor(1), 1);
        assert.ok(repetitionFactor(2) < 1);
        assert.ok(repetitionFactor(5) < repetitionFactor(2));
        const satLow = saturateDailyPositive(1.0);
        const satHigh = saturateDailyPositive(20.0);
        assert.ok(satHigh > satLow);
        assert.ok(satHigh <= 3.0);
    });

    it("computes window intensities and bounded trend independently", () => {
        const sorted = normalizeAndSortEvents([
            ev("search", 1),
            ev("revisit", 2),
            ev("save", 3),
        ]);
        const { days } = aggregateDailyBuckets(sorted, NOW.getTime());
        const w = computeWindowIntensities(days, NOW.getTime());
        assert.ok(w.shortTermIntensity > w.mediumTermIntensity);
        assert.ok(w.mediumTermIntensity > w.longTermIntensity);
        assert.equal(w.shortActiveDays, 3);
        const trend = computeCuriosityTrend(w.shortTermIntensity, w.priorBaselineIntensity, w.longTermIntensity);
        assert.ok(trend > 0.2 && trend <= 1);
        const decayed = computeDecayedScore(days, NOW.getTime());
        assert.ok(decayed.curiosityScore > 0 && decayed.curiosityScore <= 100);
        const conf = computeConfidence({ exploratoryEvents: 3, distinctActiveDays: 3 });
        assert.ok(conf.confidence > 0 && conf.confidence <= 1);
    });
});

describe("TCDM behavioral scenarios (1–16)", () => {
    it("1. New concept with no behavioral evidence -> NO_EVIDENCE (never DORMANT or 0)", () => {
        const result = evaluateConceptCuriosity([], { now: NOW });
        assert.equal(result.state, "NO_EVIDENCE");
        assert.equal(result.curiosityScore, null);
        assert.equal(result.insufficientData, true);
        assert.equal(result.confidence, 0);
        assert.equal(result.confidenceLabel, "none");
    });

    it("2. Concept with increasing exploratory activity -> INCREASING", () => {
        const events = [
            ev("concept_open", 20),
            ev("search", 18),
            ev("revisit", 5),
            ev("search", 3),
            ev("save", 2),
            ev("video_select", 1),
            ev("code_copy", 0.5),
        ];
        const result = evaluateConceptCuriosity(events, { now: NOW });
        assert.equal(result.state, "INCREASING");
        assert.ok(result.curiosityTrend >= 0.2);
        assert.ok(result.curiosityScore > 50);
    });

    it("3. Concept with consistent engagement -> STABLE", () => {
        const events = [
            ev("search", 25),
            ev("revisit", 21),
            ev("search", 17),
            ev("revisit", 13),
            ev("search", 9),
            ev("revisit", 5),
            ev("search", 1),
        ];
        const result = evaluateConceptCuriosity(events, { now: NOW });
        assert.equal(result.state, "STABLE");
        assert.ok(Math.abs(result.curiosityTrend) < 0.25);
    });

    it("4. Concept with gradually declining engagement -> DECLINING", () => {
        const events = [
            ev("search", 26),
            ev("revisit", 24),
            ev("save", 22),
            ev("code_copy", 19),
            ev("video_select", 16),
            ev("search", 14),
            ev("revisit", 12),
            ev("skip", 3),
        ];
        const result = evaluateConceptCuriosity(events, { now: NOW });
        assert.equal(result.state, "DECLINING");
        assert.ok(result.curiosityTrend <= -0.2);
    });

    it("5. Concept becoming dormant after prolonged inactivity -> DORMANT", () => {
        const events = [
            ev("search", 60),
            ev("revisit", 58),
            ev("save", 56),
            ev("video_select", 55),
            ev("code_copy", 54),
        ];
        const result = evaluateConceptCuriosity(events, {
            now: NOW,
            lastPlatformActivity: daysAgo(1), // User is active elsewhere on Cognivue
        });
        assert.equal(result.state, "DORMANT");
        assert.equal(result.evidenceSummary.platformInactive, false);
        assert.ok(result.evidenceSummary.daysSinceAnyConceptActivity >= DORMANCY.inactivityDays);
        assert.ok(result.history.some((h) => h.toState === "DORMANT"));
    });

    it("6. Concept resurfacing after dormancy -> RESURFACING (preserves DORMANT history)", () => {
        const events = [
            ev("search", 60),
            ev("revisit", 58),
            ev("save", 56),
            ev("search", 54),
            // 52-day dormancy gap
            ev("revisit", 1),
        ];
        const result = evaluateConceptCuriosity(events, {
            now: NOW,
            lastPlatformActivity: daysAgo(1),
        });
        assert.equal(result.state, "RESURFACING");
        assert.equal(result.evidenceSummary.hasEverBeenDormant, true);
        assert.ok(result.history.some((h) => h.toState === "DORMANT"));
        assert.ok(result.history.some((h) => h.toState === "RESURFACING"));

        // Sustained post-return evidence promotes out of RESURFACING
        const sustained = [
            ...events,
            ev("search", 0.9),
            ev("save", 0.1),
        ];
        const afterReturn = evaluateConceptCuriosity(sustained, {
            now: NOW,
            lastPlatformActivity: NOW,
        });
        assert.ok(
            RESURFACING.minPostReturnDays >= 2 && afterReturn.state !== "DORMANT"
        );
    });

    it("7. Repeated low-value interactions cannot artificially inflate curiosity", () => {
        const spam = [];
        for (let i = 0; i < 40; i += 1) {
            spam.push(ev("click", 0.1, { hourOffset: i * 0.01 }));
            spam.push(ev("module_view", 0.1, { durationMs: 500, hourOffset: i * 0.01 }));
        }
        const spamResult = evaluateConceptCuriosity(spam, { now: NOW });
        assert.equal(spamResult.state, "NO_EVIDENCE");

        const singleDayOpens = [];
        for (let i = 0; i < 30; i += 1) {
            singleDayOpens.push(ev("concept_open", 1, { hourOffset: i * 0.02 }));
        }
        const openResult = evaluateConceptCuriosity(singleDayOpens, { now: NOW });
        assert.equal(openResult.state, "INSUFFICIENT_DATA");
        assert.ok(openResult.curiosityScore < 65);
    });

    it("8. High assessment activity but low exploratory activity is discounted", () => {
        const assessmentsOnly = [
            ev("mcq_answer", 5),
            ev("mcq_answer", 4),
            ev("test_attempt", 3),
            ev("mcq_answer", 2),
            ev("test_attempt", 1),
        ];
        const res = evaluateConceptCuriosity(assessmentsOnly, { now: NOW });
        assert.equal(res.state, "STABLE"); // Never promoted to INCREASING without exploration
        assert.ok(res.curiosityScore < 35);
    });

    it("9. Insufficient historical data -> INSUFFICIENT_DATA", () => {
        const events = [
            ev("concept_open", 2),
            ev("module_view", 2, { durationMs: 25000 }),
        ];
        const res = evaluateConceptCuriosity(events, { now: NOW });
        assert.equal(res.state, "INSUFFICIENT_DATA");
        assert.equal(res.insufficientData, true);
        assert.equal(res.confidenceLabel, "insufficient");
    });

    it("10. Duplicate event processing produces identical state and no duplicate history", () => {
        const base = [
            ev("search", 6, { value: { eventId: "e1" } }),
            ev("revisit", 4, { value: { eventId: "e2" } }),
            ev("save", 1, { value: { eventId: "e3" } }),
        ];
        const duplicated = [...base, ...base, base[0]];
        const r1 = evaluateConceptCuriosity(base, { now: NOW });
        const r2 = evaluateConceptCuriosity(duplicated, { now: NOW });
        assert.equal(r1.state, r2.state);
        assert.equal(r1.curiosityScore, r2.curiosityScore);
        assert.equal(r1.evidenceSummary.qualifyingEvents, r2.evidenceSummary.qualifyingEvents);
        assert.equal(r1.history.length, r2.history.length);
    });

    it("11. Multiple sessions on the same day do NOT trigger sustained INCREASING", () => {
        const sameDay = [
            ev("search", 0.5, { sessionId: "s1", hourOffset: 0 }),
            ev("revisit", 0.5, { sessionId: "s2", hourOffset: 2 }),
            ev("save", 0.5, { sessionId: "s3", hourOffset: 4 }),
            ev("video_select", 0.5, { sessionId: "s4", hourOffset: 6 }),
        ];
        const res = evaluateConceptCuriosity(sameDay, { now: NOW });
        assert.notEqual(res.state, "INCREASING");
        assert.equal(res.evidenceSummary.shortTermActiveDays, 1);
    });

    it("12. Events arriving out of chronological order produce identical result", () => {
        const ordered = [
            ev("search", 50),
            ev("revisit", 48),
            ev("save", 46),
            ev("search", 44),
            ev("revisit", 2),
        ];
        const shuffled = [ordered[4], ordered[1], ordered[3], ordered[0], ordered[2]];
        const rOrdered = evaluateConceptCuriosity(ordered, { now: NOW });
        const rShuffled = evaluateConceptCuriosity(shuffled, { now: NOW });
        assert.equal(rOrdered.state, rShuffled.state);
        assert.equal(rOrdered.curiosityScore, rShuffled.curiosityScore);
        assert.equal(rOrdered.curiosityTrend, rShuffled.curiosityTrend);
        assert.deepEqual(
            rOrdered.history.map((h) => h.toState),
            rShuffled.history.map((h) => h.toState)
        );
    });

    it("13. Different users interacting with the same concept remain strictly isolated", async () => {
        const { deps } = makeInMemoryModels();
        deps.BehaviorEvent.seed([
            { ...ev("search", 5), userId: "user-a" },
            { ...ev("revisit", 3), userId: "user-a" },
            { ...ev("save", 1), userId: "user-a" },
            { ...ev("search", 60), userId: "user-b" },
            { ...ev("revisit", 58), userId: "user-b" },
            { ...ev("save", 55), userId: "user-b" },
            { ...ev("search", 54), userId: "user-b" },
        ]);

        await updateConceptCuriosity("user-a", "Machine Learning", "neural-networks", { now: NOW, deps });
        await updateConceptCuriosity("user-b", "Machine Learning", "neural-networks", {
            now: NOW,
            lastPlatformActivity: daysAgo(1),
            deps,
        });

        const stateA = await getConceptCuriosity("user-a", "machine learning::neural-networks", { now: NOW, deps });
        const stateB = await getConceptCuriosity("user-b", "machine learning::neural-networks", { now: NOW, deps });
        assert.equal(stateA.state, "INCREASING");
        assert.equal(stateB.state, "DORMANT");
    });

    it("14. Same user interacting with different concepts produces independent states", async () => {
        const { deps } = makeInMemoryModels();
        deps.BehaviorEvent.seed([
            { ...ev("search", 4, { nodeId: "backprop", nodeTitle: "Backpropagation" }), userId: "user-x" },
            { ...ev("revisit", 2, { nodeId: "backprop", nodeTitle: "Backpropagation" }), userId: "user-x" },
            { ...ev("save", 1, { nodeId: "backprop", nodeTitle: "Backpropagation" }), userId: "user-x" },
            { ...ev("search", 60, { nodeId: "svm", nodeTitle: "SVM" }), userId: "user-x" },
            { ...ev("revisit", 57, { nodeId: "svm", nodeTitle: "SVM" }), userId: "user-x" },
            { ...ev("save", 55, { nodeId: "svm", nodeTitle: "SVM" }), userId: "user-x" },
        ]);

        const list = await listCuriosityStates("user-x", { topic: "Machine Learning" }, { now: NOW, deps });
        const byNode = new Map(list.concepts.map((c) => [c.nodeId, c]));
        assert.equal(byNode.get("backprop").state, "INCREASING");
        assert.equal(byNode.get("svm").state, "DORMANT");
    });

    it("15. No Cognivue activity for an extended period flags platformInactive and lowers confidence", () => {
        const events = [
            ev("search", 60),
            ev("revisit", 58),
            ev("save", 56),
            ev("search", 54),
        ];
        const activeElsewhere = evaluateConceptCuriosity(events, {
            now: NOW,
            lastPlatformActivity: daysAgo(1),
        });
        const absentFromPlatform = evaluateConceptCuriosity(events, {
            now: NOW,
            lastPlatformActivity: daysAgo(54),
        });

        assert.equal(absentFromPlatform.state, "DORMANT");
        assert.equal(absentFromPlatform.evidenceSummary.platformInactive, true);
        assert.ok(absentFromPlatform.confidence < activeElsewhere.confidence);
        assert.ok(
            absentFromPlatform.reasons.some((r) => /inactive on Cognivue/i.test(r))
        );
    });

    it("16. User returning to Cognivue after a long absence triggers RESURFACING cleanly", () => {
        const events = [
            ev("search", 90),
            ev("revisit", 88),
            ev("save", 86),
            ev("video_select", 85),
            // User absent from Cognivue for 84 days, then returns today
            ev("search", 0.2),
        ];
        const res = evaluateConceptCuriosity(events, {
            now: NOW,
            lastPlatformActivity: daysAgo(0.2),
        });
        assert.equal(res.state, "RESURFACING");
        assert.equal(res.evidenceSummary.platformInactive, false);
        assert.equal(res.evidenceSummary.hasEverBeenDormant, true);
        assert.ok(res.reasons.some((r) => /dormant/i.test(r)));
    });
});
