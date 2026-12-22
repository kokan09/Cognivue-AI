import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPrerequisiteGraph,
  detectCycles,
  topologicalOrder,
  ancestorsOf,
  descendantsOf,
  hopsFromSet,
  unmetAncestorsInOrder,
  boundaryEdges,
} from "./graph.analysis.js";

function makeGuideGraph() {
  return {
    nodes: [
      { id: "functions", title: "Functions", level: 1, prerequisites: [] },
      { id: "scope", title: "Scope", level: 2, prerequisites: ["functions"] },
      { id: "closures", title: "Closures", level: 2, prerequisites: ["scope", "functions"] },
      { id: "promises", title: "Promises", level: 2, prerequisites: ["closures"] },
      { id: "async-await", title: "Async/Await", level: 2, prerequisites: ["promises"] },
    ],
    edges: [
      { from: "functions", to: "scope", relationship: "prerequisite", status: "accepted", strength: "hard" },
      { from: "scope", to: "closures", relationship: "prerequisite", status: "accepted", strength: "hard" },
      { from: "closures", to: "promises", relationship: "prerequisite" },
      { from: "promises", to: "async-await", relationship: "prerequisite" },
      { from: "functions", to: "closures", relationship: "prerequisite" },
    ],
  };
}

test("Guide example: Functions -> Scope -> Closures -> Promises -> Async/Await plus Functions -> Closures", () => {
  const g = buildPrerequisiteGraph(makeGuideGraph());

  assert.equal(g.edges.length, 5);
  assert.deepStrictEqual(g.prereqsOf.get("closures").sort(), ["functions", "scope"]);
  assert.deepStrictEqual(topologicalOrder(g), [
    "functions",
    "scope",
    "closures",
    "promises",
    "async-await",
  ]);
  assert.deepStrictEqual(ancestorsOf(g, "async-await"), [
    "functions",
    "scope",
    "closures",
    "promises",
  ]);
  assert.deepStrictEqual(descendantsOf(g, "functions"), [
    "scope",
    "closures",
    "promises",
    "async-await",
  ]);

  const hops = hopsFromSet(g, new Set(["functions"]));
  assert.equal(hops.get("functions"), 0);
  assert.equal(hops.get("scope"), 1);
  // Direct edge Functions -> Closures means shortest distance is 1 hop
  assert.equal(hops.get("closures"), 1);
  assert.equal(hops.get("promises"), 2);
  assert.equal(hops.get("async-await"), 3);

  const understood = new Set(["functions", "scope"]);
  assert.deepStrictEqual(
    unmetAncestorsInOrder(g, "async-await", (id) => understood.has(id)),
    ["closures", "promises"]
  );

  const bEdges = boundaryEdges(g, (id) => understood.has(id));
  assert.deepStrictEqual(
    bEdges.map((e) => `${e.from}->${e.to}`).sort(),
    ["functions->closures", "scope->closures"]
  );
});

test("Cycle detection (A->B, B->A) flags cycle, drops weakest edge for analysis only, and never loops forever", () => {
  const raw = {
    nodes: [
      { id: "a", title: "A", level: 1, prerequisites: [] },
      { id: "b", title: "B", level: 1, prerequisites: [] },
    ],
    edges: [
      { from: "a", to: "b", relationship: "prerequisite", strength: "hard", confidence: 0.9 },
      { from: "b", to: "a", relationship: "prerequisite", strength: "soft", confidence: 0.3 },
    ],
  };

  const g = buildPrerequisiteGraph(raw);
  const result = detectCycles(g);

  assert.equal(result.cycles.length, 1);
  assert.equal(result.droppedEdges.length, 1);
  assert.equal(result.droppedEdges[0].from, "b");
  assert.equal(result.droppedEdges[0].to, "a");
  assert.ok(result.warnings.length >= 1);

  // Original input graph is not mutated
  assert.equal(raw.edges.length, 2);
  assert.equal(g.edges.length, 2);

  // topologicalOrder terminates cleanly
  assert.deepStrictEqual(topologicalOrder(g), ["a", "b"]);
});

test("Rejected edges are ignored (and do not re-appear from node.prerequisites if only in edges)", () => {
  const g = buildPrerequisiteGraph({
    nodes: [
      { id: "a", title: "A", level: 1, prerequisites: [] },
      { id: "b", title: "B", level: 1, prerequisites: [] },
    ],
    edges: [
      { from: "a", to: "b", relationship: "prerequisite", status: "rejected" },
    ],
  });

  assert.equal(g.edges.length, 0);
  assert.deepStrictEqual(g.prereqsOf.get("b"), []);
});

test("Unknown node ids and self-edges are ignored with warnings", () => {
  const g = buildPrerequisiteGraph({
    nodes: [
      { id: "a", title: "A", level: 1, prerequisites: ["ghost", "a"] },
      { id: "b", title: "B", level: 1, prerequisites: [] },
    ],
    edges: [
      { from: "a", to: "missing", relationship: "prerequisite" },
      { from: "b", to: "b", relationship: "prerequisite" },
      { from: "a", to: "b", relationship: "prerequisite" },
    ],
  });

  assert.equal(g.edges.length, 1);
  assert.equal(g.edges[0].from, "a");
  assert.equal(g.edges[0].to, "b");
  assert.ok(g.warnings.length >= 4);
});

test("Parallel branches yield multiple eligible boundary targets", () => {
  const g = buildPrerequisiteGraph({
    nodes: [
      { id: "root", title: "JS", level: 0, prerequisites: [] },
      { id: "dom", title: "DOM", level: 1, prerequisites: ["root"] },
      { id: "events", title: "Events", level: 1, prerequisites: ["root"] },
      { id: "fetch", title: "Fetch API", level: 1, prerequisites: ["root"] },
    ],
    edges: [],
  });

  const known = new Set(["root"]);
  const bEdges = boundaryEdges(g, (id) => known.has(id));
  assert.deepStrictEqual(
    bEdges.map((e) => e.to).sort(),
    ["dom", "events", "fetch"]
  );
});

test("Deterministic topological order tie-breaks by level then title", () => {
  const g = buildPrerequisiteGraph({
    nodes: [
      { id: "z1", title: "Zebra", level: 1, prerequisites: [] },
      { id: "a2", title: "Alpha Two", level: 2, prerequisites: [] },
      { id: "b1", title: "Beta", level: 1, prerequisites: [] },
      { id: "a1", title: "Alpha One", level: 1, prerequisites: [] },
    ],
    edges: [],
  });

  assert.deepStrictEqual(topologicalOrder(g), ["a1", "b1", "z1", "a2"]);
});
