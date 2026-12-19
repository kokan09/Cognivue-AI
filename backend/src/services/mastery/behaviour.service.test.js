import test from "node:test";
import assert from "node:assert/strict";
import {
    buildBehaviourPayload,
    computeBehaviourEvent,
    computeSkipRate,
    dedupeEvents,
    shouldApplyBehaviour,
} from "./behaviour.service.js";
import { BEH_CAP } from "./mastery.config.js";

function makeQuery(result) {
    return {
        lean: async () => result,
    };
}

test("Skip-rate edge case: skips + itemsViewed = 0 returns 0", () => {
    assert.equal(computeSkipRate(0, 0), 0);
    assert.equal(computeSkipRate(null, undefined), 0);
    assert.equal(computeSkipRate(1, 3), 0.25);
});

test("Sufficiency gate rejects < MIN_BEH_EVENTS or < MIN_SESSION_DAYS", () => {
    const now = new Date("2026-12-19T12:00:00Z");

    // 4 events across 2 days -> fails MIN_BEH_EVENTS (5)
    const tooFewEvents = [
        { type: "module_view", moduleType: "concepts", durationMs: 30000, clientTs: "2026-12-18T10:00:00Z" },
        { type: "module_view", moduleType: "mcq", durationMs: 20000, clientTs: "2026-12-18T10:05:00Z" },
        { type: "module_view", moduleType: "test", durationMs: 20000, clientTs: "2026-12-19T10:00:00Z" },
        { type: "code_copy", moduleType: "concepts", clientTs: "2026-12-19T10:05:00Z" },
    ];
    const r1 = buildBehaviourPayload({ events: tooFewEvents, now });
    assert.equal(r1.sufficient, false);
    assert.equal(r1.B, null);
    assert.equal(r1.payload, null);

    // 6 events all on 1 day -> fails MIN_SESSION_DAYS (2)
    const singleDayEvents = Array.from({ length: 6 }, (_, i) => ({
        type: "module_view",
        moduleType: "concepts",
        durationMs: 10000,
        clientTs: `2026-12-19T10:0${i}:00Z`,
    }));
    const r2 = buildBehaviourPayload({ events: singleDayEvents, now });
    assert.equal(r2.sufficient, false);
    assert.equal(r2.B, null);
});

test("Deduplicates events by eventId and prefers video_watch_summary engagedMs", () => {
    const now = new Date("2026-12-19T12:00:00Z");
    const raw = [
        { eventId: "e1", type: "module_view", moduleType: "concepts", durationMs: 60000, clientTs: "2026-12-17T10:00:00Z" },
        { eventId: "e1", type: "module_view", moduleType: "concepts", durationMs: 60000, clientTs: "2026-12-17T10:00:00Z" },
        { eventId: "e2", type: "module_view", moduleType: "video", durationMs: 500000, clientTs: "2026-12-17T10:10:00Z" },
        {
            eventId: "e3",
            type: "video_watch_summary",
            moduleType: "video",
            value: { durationSec: 300, playedMs: 500000, engagedMs: 90000 },
            clientTs: "2026-12-17T10:15:00Z",
        },
        { eventId: "e4", type: "module_view", moduleType: "mcq", durationMs: 30000, clientTs: "2026-12-18T10:00:00Z" },
        { eventId: "e5", type: "concept_open", clientTs: "2026-12-18T10:05:00Z" },
    ];

    assert.equal(dedupeEvents(raw).length, 5);

    const res = buildBehaviourPayload({
        progress: { completionPct: 60, visits: 2 },
        events: raw,
        now,
    });
    assert.equal(res.sufficient, true);
    assert.equal(res.payload.activeMs, 60000 + 90000 + 30000);
    assert.equal(res.payload.usedVideoEngagedTime, true);
    assert.equal(res.payload.completion, 0.6);
    assert.equal(res.payload.revisits, 1);
    assert.equal(res.payload.itemsViewed, 3);
    assert.ok(res.B > 0 && res.B <= BEH_CAP);
});

test("Idempotency rule blocks repeat application without new activity or in same session", () => {
    const t1 = new Date("2026-12-18T10:00:00Z");
    const t2 = new Date("2026-12-19T10:00:00Z");

    assert.equal(
        shouldApplyBehaviour({ lastBehAt: t1, latestEventAt: t1 }).apply,
        false
    );
    assert.equal(
        shouldApplyBehaviour({ lastBehAt: t2, latestEventAt: t1 }).apply,
        false
    );
    assert.equal(
        shouldApplyBehaviour({
            lastBehAt: t1,
            latestEventAt: t2,
            lastBehSessionId: "s1",
            currentSessionId: "s1",
        }).apply,
        false
    );
    assert.equal(
        shouldApplyBehaviour({
            lastBehAt: t1,
            latestEventAt: t2,
            lastBehSessionId: "s1",
            currentSessionId: "s2",
        }).apply,
        true
    );
});

test("computeBehaviourEvent honours sufficiency and idempotency via injected models", async () => {
    const now = new Date("2026-12-19T12:00:00Z");
    const events = [
        { type: "concept_open", sessionId: "s1", clientTs: "2026-12-17T10:00:00Z" },
        { type: "module_view", moduleType: "concepts", sessionId: "s1", durationMs: 60000, clientTs: "2026-12-17T10:05:00Z" },
        { type: "module_view", moduleType: "mcq", sessionId: "s1", durationMs: 40000, clientTs: "2026-12-17T10:10:00Z" },
        { type: "module_view", moduleType: "test", sessionId: "s2", durationMs: 40000, clientTs: "2026-12-18T10:00:00Z" },
        { type: "code_copy", moduleType: "concepts", sessionId: "s2", clientTs: "2026-12-18T10:05:00Z" },
    ];

    const makeDeps = (masteryDoc) => ({
        LearningProgress: { findOne: () => makeQuery({ completionPct: 40, visits: 2 }) },
        BehaviorEvent: { find: () => makeQuery(events) },
        ConceptMastery: { findOne: () => makeQuery(masteryDoc) },
    });

    // First run (no lastBehAt) -> shouldApply: true
    const first = await computeBehaviourEvent("u1", "javascript", "closures", {
        now,
        deps: makeDeps(null),
    });
    assert.equal(first.sufficient, true);
    assert.equal(first.shouldApply, true);
    assert.ok(first.B > 0 && first.B <= BEH_CAP);

    // Repeat with lastBehAt at latest event -> shouldApply: false
    const second = await computeBehaviourEvent("u1", "javascript", "closures", {
        now,
        deps: makeDeps({ m: 45, lastBehAt: first.latestEventAt, history: [] }),
    });
    assert.equal(second.sufficient, true);
    assert.equal(second.shouldApply, false);
    assert.equal(second.skipReason, "no_new_activity");
});
