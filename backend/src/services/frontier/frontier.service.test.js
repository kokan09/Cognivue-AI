import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  getFrontierExplain,
  getFrontierMap,
  getFrontierNext,
  getFrontierPath,
} from "./frontier.service.js";

function makeInMemoryModel(initialDocs = []) {
  const docs = [...initialDocs];
  let writes = 0;

  const matchQuery = (doc, query = {}) => {
    for (const [key, val] of Object.entries(query)) {
      if (key === "$or") {
        if (!val.some((sub) => matchQuery(doc, sub))) return false;
        continue;
      }
      if (val && typeof val === "object" && val.$gte) {
        if (!doc[key] || new Date(doc[key]).getTime() < new Date(val.$gte).getTime()) return false;
        continue;
      }
      if (val && typeof val === "object" && val.$exists === false) {
        if (doc[key] !== undefined) return false;
        continue;
      }
      if (val instanceof RegExp) {
        if (!val.test(String(doc[key] ?? ""))) return false;
        continue;
      }
      if (String(doc[key]) !== String(val)) return false;
    }
    return true;
  };

  const wrap = (result) => ({
    select() { return wrap(result); },
    lean: async () => result,
  });

  return {
    docs,
    getWrites: () => writes,
    findOne: (query) => wrap(docs.find((d) => matchQuery(d, query)) || null),
    find: (query) => wrap(docs.filter((d) => matchQuery(d, query))),
    create: async (doc) => {
      writes += 1;
      docs.push(doc);
      return doc;
    },
    updateOne: async () => {
      writes += 1;
      return { modifiedCount: 1 };
    },
  };
}

function makeDeps({ graphs = [], mastery = [], attempts = [], saved = [], events = [], recs = [] } = {}) {
  return {
    KnowledgeGraph: makeInMemoryModel(graphs),
    ConceptMastery: makeInMemoryModel(mastery),
    AssessmentAttempt: makeInMemoryModel(attempts),
    SavedItem: makeInMemoryModel(saved),
    BehaviorEvent: makeInMemoryModel(events),
    FrontierRecommendation: makeInMemoryModel(recs),
  };
}

const SAMPLE_GRAPH = {
  rootTopic: "JavaScript",
  mode: "general",
  scope: "subject",
  nodes: [
    { id: "root", title: "JavaScript", level: 0, parentId: null, prerequisites: [] },
    { id: "functions", title: "Functions", level: 1, parentId: "root", difficulty: "beginner", prerequisites: [] },
    { id: "closures", title: "Closures", level: 2, parentId: "functions", difficulty: "intermediate", prerequisites: ["functions"] },
  ],
  edges: [
    { from: "functions", to: "closures", relationship: "prerequisite", status: "accepted", strength: "hard" },
  ],
};

test("Owner isolation: user B never sees user A's mastery map", async () => {
  const userA = new mongoose.Types.ObjectId();
  const userB = new mongoose.Types.ObjectId();
  const now = new Date("2026-12-22T10:00:00Z");

  const deps = makeDeps({
    graphs: [SAMPLE_GRAPH],
    mastery: [
      { userId: userA, conceptId: "javascript::functions", topicKey: "javascript", nodeId: "functions", m: 92, peakM: 92, E: 6, lastActivity: now },
    ],
    attempts: [
      { userId: userA, conceptId: "javascript::functions", topicKey: "javascript", nodeId: "functions", attemptedAt: now },
    ],
  });

  const mapA = await getFrontierMap(userA, "JavaScript", { deps, now });
  const mapB = await getFrontierMap(userB, "JavaScript", { deps, now });

  assert.equal(mapA.nodes.find((n) => n.nodeId === "functions").zone, "mastered");
  assert.equal(mapA.nodes.find((n) => n.nodeId === "closures").zone, "frontier");

  assert.equal(mapB.nodes.find((n) => n.nodeId === "functions").zone, "frontier");
  assert.equal(mapB.nodes.find((n) => n.nodeId === "functions").mEff, null);
  assert.equal(mapB.nodes.find((n) => n.nodeId === "closures").zone, "blocked");
});

test("Unassessed prerequisite blocks dependent concept", async () => {
  const user = new mongoose.Types.ObjectId();
  const deps = makeDeps({ graphs: [SAMPLE_GRAPH] });

  const map = await getFrontierMap(user, "JavaScript", { deps });
  assert.equal(map.nodes.find((n) => n.nodeId === "closures").zone, "blocked");
  assert.equal(map.nodes.find((n) => n.nodeId === "functions").mEff, null);
});

test("Reading frontier map, next, path, and explain never writes to ConceptMastery", async () => {
  const user = new mongoose.Types.ObjectId();
  const now = new Date("2026-12-22T10:00:00Z");
  const deps = makeDeps({
    graphs: [SAMPLE_GRAPH],
    mastery: [
      { userId: user, conceptId: "javascript::functions", topicKey: "javascript", nodeId: "functions", m: 80, peakM: 80, E: 3, lastActivity: new Date("2026-11-01T10:00:00Z") },
    ],
    attempts: [
      { userId: user, conceptId: "javascript::functions", topicKey: "javascript", nodeId: "functions", attemptedAt: now },
    ],
  });

  await getFrontierMap(user, "JavaScript", { deps, now });
  await getFrontierNext(user, "JavaScript", { deps, now });
  await getFrontierPath(user, "JavaScript", "closures", { deps, now });
  await getFrontierExplain(user, "JavaScript", "closures", { deps, now });

  assert.equal(deps.ConceptMastery.getWrites(), 0);
  // Logging throttle: second call within 10 minutes does not add a second recommendation row
  await getFrontierNext(user, "JavaScript", { deps, now: new Date(now.getTime() + 60 * 1000) });
  assert.equal(deps.FrontierRecommendation.getWrites(), 1);
});

test("Missing graph returns empty result without throwing", async () => {
  const user = new mongoose.Types.ObjectId();
  const deps = makeDeps();

  const map = await getFrontierMap(user, "NonExistentTopic", { deps });
  const next = await getFrontierNext(user, "NonExistentTopic", { deps });
  const path = await getFrontierPath(user, "NonExistentTopic", "x", { deps });
  const exp = await getFrontierExplain(user, "NonExistentTopic", "x", { deps });

  assert.deepStrictEqual(map.nodes, []);
  assert.deepStrictEqual(next.items, []);
  assert.deepStrictEqual(path.steps, []);
  assert.equal(exp, null);
});
