import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { postReviewEdgeController } from "../../controllers/frontier.controller.js";
import { flagEdge, getFrontierMap, reviewEdge } from "./frontier.service.js";

function makeGraphModel(initialGraph) {
  let doc = structuredClone(initialGraph);
  return {
    getDoc: () => doc,
    findOne: () => ({ lean: async () => structuredClone(doc) }),
    updateOne: async (_q, update) => {
      if (update?.$set?.edges) doc = { ...doc, edges: structuredClone(update.$set.edges) };
      return { modifiedCount: 1 };
    },
  };
}

function makeEmptyModel() {
  return {
    find: () => ({
      select() { return this; },
      lean: async () => [],
    }),
  };
}

test("Non-admin gets 403 on POST /api/frontier/edges/review", async () => {
  let statusCode = null;
  let body = null;
  const req = { user: { _id: new mongoose.Types.ObjectId(), role: "user" }, body: {} };
  const res = {
    status(code) { statusCode = code; return this; },
    json(payload) { body = payload; return this; },
  };
  await postReviewEdgeController(req, res);
  assert.equal(statusCode, 403);
  assert.equal(body.success, false);
});

test("Rejected edge disappears from frontier and flags never alter zones", async () => {
  const adminId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const GraphModel = makeGraphModel({
    _id: new mongoose.Types.ObjectId(),
    rootTopic: "JavaScript",
    mode: "general",
    scope: "subject",
    nodes: [
      { id: "a", title: "A", level: 1, prerequisites: [] },
      { id: "b", title: "B", level: 2, prerequisites: [] },
    ],
    edges: [
      { from: "a", to: "b", relationship: "prerequisite", status: "proposed", strength: "hard", flagCount: 0 },
    ],
  });
  const deps = {
    KnowledgeGraph: GraphModel,
    ConceptMastery: makeEmptyModel(),
    AssessmentAttempt: makeEmptyModel(),
  };

  // Before review/flag: b is blocked by a
  const before = await getFrontierMap(userId, "JavaScript", { deps });
  assert.equal(before.nodes.find((n) => n.nodeId === "b").zone, "blocked");

  // Learner flags edge -> flagCount increments, status stays "proposed", b stays blocked
  const flagRes = await flagEdge(userId, { topic: "JavaScript", from: "a", to: "b" }, { deps });
  assert.equal(flagRes.flagCount, 1);
  assert.equal(flagRes.status, "proposed");
  const afterFlag = await getFrontierMap(userId, "JavaScript", { deps });
  assert.equal(afterFlag.nodes.find((n) => n.nodeId === "b").zone, "blocked");

  // Admin rejects edge -> b is no longer blocked and enters frontier
  await reviewEdge(adminId, { topic: "JavaScript", from: "a", to: "b", status: "rejected", note: "Not required" }, { deps });
  const afterReject = await getFrontierMap(userId, "JavaScript", { deps });
  assert.equal(afterReject.nodes.find((n) => n.nodeId === "b").zone, "frontier");
});
