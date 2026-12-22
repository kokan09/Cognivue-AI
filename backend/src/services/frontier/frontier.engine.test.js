import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyZones,
  rank,
  score,
  understood,
  planPath,
  explain,
} from "./frontier.engine.js";
import {
  W_EVIDENCE,
  W_FIT,
  W_GAP,
  W_GOAL,
} from "./frontier.config.js";

function makeGuideFixture() {
  const graph = {
    nodes: [
      { id: "functions", title: "Functions", level: 1, difficulty: "beginner", prerequisites: [] },
      { id: "scope", title: "Scope", level: 2, difficulty: "beginner", prerequisites: ["functions"] },
      { id: "closures", title: "Closures", level: 2, difficulty: "intermediate", prerequisites: ["scope", "functions"] },
      { id: "promises", title: "Promises", level: 2, difficulty: "intermediate", prerequisites: ["closures"] },
      { id: "async-await", title: "Async/Await", level: 2, difficulty: "advanced", prerequisites: ["promises"] },
    ],
    edges: [
      { from: "functions", to: "scope", relationship: "prerequisite", status: "accepted", strength: "hard" },
      { from: "scope", to: "closures", relationship: "prerequisite", status: "accepted", strength: "hard" },
      { from: "closures", to: "promises", relationship: "prerequisite", status: "accepted", strength: "hard" },
      { from: "promises", to: "async-await", relationship: "prerequisite", status: "accepted", strength: "hard" },
      { from: "functions", to: "closures", relationship: "prerequisite", status: "accepted", strength: "hard" },
    ],
  };

  const mastery = {
    functions: { mEff: 94, c: 0.85, state: "mastered", assessmentCount: 3 },
    scope: { mEff: 86, c: 0.8, state: "mastered", assessmentCount: 3 },
    closures: { mEff: 48, c: 0.5, state: "emerging", assessmentCount: 1 },
    promises: { mEff: 12, c: 0.3, state: "unexplored", assessmentCount: 1 },
    "async-await": { mEff: 3, c: 0.2, state: "unexplored", assessmentCount: 1 },
  };

  return { graph, mastery };
}

test("Guide example: Closures is top frontier, Promises blocked, Async/Await beyond", () => {
  const { graph, mastery } = makeGuideFixture();
  const snapshotGraph = JSON.stringify(graph);
  const snapshotMastery = JSON.stringify(mastery);

  const z = classifyZones(graph, mastery);
  assert.equal(z.zones.functions, "mastered");
  assert.equal(z.zones.scope, "mastered");
  assert.equal(z.zones.closures, "frontier");
  assert.equal(z.zones.promises, "blocked");
  assert.equal(z.zones["async-await"], "beyond");

  const ranked = rank(graph, mastery, { limit: 5 });
  assert.equal(ranked.items.length, 1);
  assert.equal(ranked.items[0].nodeId, "closures");
  assert.equal(ranked.items[0].zone, "frontier");
  assert.match(ranked.items[0].reason, /prerequisite of Promises/);
  assert.match(ranked.items[0].explanation, /Functions \(94\)/);
  assert.match(ranked.items[0].explanation, /Scope \(86\)/);

  // Inputs are never mutated
  assert.equal(JSON.stringify(graph), snapshotGraph);
  assert.equal(JSON.stringify(mastery), snapshotMastery);
});

test("Behaviour-only prerequisite is NOT understood", () => {
  const graph = {
    nodes: [
      { id: "a", title: "A", level: 1, prerequisites: [] },
      { id: "b", title: "B", level: 2, prerequisites: ["a"] },
    ],
    edges: [],
  };
  const mastery = {
    a: { mEff: 60, c: 0, state: "developing", assessmentCount: 0, exposedOnly: true },
  };

  assert.equal(understood(mastery.a), false);
  const z = classifyZones(graph, mastery);
  assert.equal(z.zones.a, "frontier");
  assert.equal(z.zones.b, "blocked");

  const ranked = rank(graph, mastery);
  assert.equal(ranked.items[0].nodeId, "a");
  assert.equal(ranked.items[0].flags.exposedNotAssessed, true);
  assert.equal(ranked.items[0].recommendedResource, "mcq");
});

test("Decayed prerequisite re-enters the frontier and flags dependent blocked node", () => {
  const graph = {
    nodes: [
      { id: "a", title: "A", level: 1, prerequisites: [] },
      { id: "b", title: "B", level: 2, prerequisites: ["a"] },
    ],
    edges: [],
  };
  const mastery = {
    a: { mEff: 42, peakM: 88, c: 0.35, state: "emerging", assessmentCount: 2, decayed: true },
  };

  const z = classifyZones(graph, mastery);
  assert.equal(z.zones.a, "frontier");
  assert.equal(z.zones.b, "blocked");

  const ranked = rank(graph, mastery);
  assert.equal(ranked.items[0].nodeId, "a");
  assert.match(ranked.items[0].reason, /prerequisite of B/);
});

test("Weakest eligible prerequisite is selected for blocked concept", () => {
  const graph = {
    nodes: [
      { id: "p1", title: "P1", level: 1, prerequisites: [] },
      { id: "p2", title: "P2", level: 1, prerequisites: [] },
      { id: "target", title: "Target", level: 2, prerequisites: ["p1", "p2"] },
    ],
    edges: [],
  };
  const mastery = {
    p1: { mEff: 45, c: 0.5, state: "emerging", assessmentCount: 1 },
    // p2 unassessed -> counts as 0 for weakest selection
  };

  const ranked = rank(graph, mastery);
  const p2Item = ranked.items.find((i) => i.nodeId === "p2");
  assert.ok(p2Item);
  assert.equal(p2Item.reason, "prerequisite of Target");
});

test("Cold start returns entry points with personalize hint", () => {
  const graph = {
    nodes: [
      { id: "e1", title: "Entry One", level: 1, prerequisites: [] },
      { id: "e2", title: "Entry Two", level: 1, prerequisites: [] },
      { id: "c1", title: "Child", level: 2, prerequisites: ["e1"] },
    ],
    edges: [],
  };

  const ranked = rank(graph, {});
  assert.equal(ranked.coldStart, true);
  assert.equal(ranked.hint, "take a quiz to personalize");
  assert.deepStrictEqual(ranked.items.map((i) => i.nodeId).sort(), ["e1", "e2"]);
  assert.equal(ranked.items[0].flags.noEvidence, true);
  assert.equal(ranked.items[0].recommendedResource, "concepts");
});

test("All mastered returns empty frontier and suggestExpand true", () => {
  const graph = {
    nodes: [
      { id: "root", title: "Topic", level: 0, parentId: null, prerequisites: [] },
      { id: "a", title: "A", level: 1, parentId: "root", prerequisites: [] },
      { id: "b", title: "B", level: 1, parentId: "root", prerequisites: ["a"] },
    ],
    edges: [],
  };
  const mastery = {
    a: { mEff: 92, c: 0.8, state: "mastered", assessmentCount: 3 },
    b: { mEff: 85, c: 0.75, state: "mastered", assessmentCount: 3 },
  };

  const ranked = rank(graph, mastery);
  assert.equal(ranked.suggestExpand, true);
  assert.deepStrictEqual(ranked.items, []);
});

test("Soft edge does not block and rejected edge is ignored", () => {
  const graph = {
    nodes: [
      { id: "a", title: "A", level: 1, prerequisites: [] },
      { id: "b", title: "B", level: 1, prerequisites: [] },
      { id: "c", title: "C", level: 2, prerequisites: [] },
    ],
    edges: [
      { from: "a", to: "c", relationship: "prerequisite", strength: "soft" },
      { from: "b", to: "c", relationship: "prerequisite", status: "rejected" },
    ],
  };

  const z = classifyZones(graph, {});
  assert.equal(z.zones.c, "frontier");
});

test("Score parts sum to rawTotal and ranking is deterministic", () => {
  const s = score(
    { id: "x", title: "X", difficulty: "intermediate" },
    {
      entry: { mEff: 40, c: 0.5, assessmentCount: 1 },
      prereqEntries: [{ c: 0.8 }, { c: 0.6 }],
      isSaved: true,
      recentlyOpened: true,
      recentLevel: 0.4,
    }
  );
  const expectedSum =
    W_GAP * s.factors.gap +
    W_GOAL * s.factors.goal +
    W_FIT * s.factors.fit +
    W_EVIDENCE * s.factors.evidence;
  assert.ok(Math.abs(s.rawTotal - expectedSum) < 0.001);
  assert.ok(
    Math.abs(
      s.parts.gap + s.parts.goal + s.parts.fit + s.parts.evidence - s.rawTotal
    ) < 0.001
  );
  assert.equal(s.total, s.rawTotal);

  const { graph, mastery } = makeGuideFixture();
  const r1 = rank(graph, mastery);
  const r2 = rank(graph, mastery);
  assert.deepStrictEqual(r1, r2);
  assert.ok(explain(r1.items[0]).length > 0);
});

test("planPath orders unmet ancestors and flags parallelizable waves", () => {
  const graph = {
    nodes: [
      { id: "p1", title: "P1", level: 1, prerequisites: [] },
      { id: "p2", title: "P2", level: 1, prerequisites: [] },
      { id: "t", title: "Target", level: 2, prerequisites: ["p1", "p2"] },
    ],
    edges: [],
  };

  const path = planPath(graph, {}, "t");
  assert.deepStrictEqual(path.steps.map((s) => s.nodeId), ["p1", "p2", "t"]);
  assert.equal(path.steps[0].parallelizable, true);
  assert.equal(path.steps[1].parallelizable, true);
  assert.equal(path.steps[2].isTarget, true);
  assert.equal(path.steps[2].parallelizable, false);
});
