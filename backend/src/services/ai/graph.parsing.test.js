import test from "node:test";
import assert from "node:assert/strict";
import { parseOllamaJsonResponse } from "./../ai.service.js";

test("Detects intentionally truncated JSON matching the cyber-security edge failure", () => {
  const truncated = `{"rootTopic":"Cyber Security","nodes":[{"id":"cyber-security","title":"Cyber Security","description":"Root","level":0,"parentId":null,"prerequisites":[]}],"edges":[{"from":"cyber-security","to":"threat-modeling","relationship":"`;

  assert.throws(
    () => parseOllamaJsonResponse({ content: truncated, response_metadata: {} }, "test-truncated"),
    (err) => {
      assert.equal(err.code, "OLLAMA_TRUNCATED");
      assert.ok(err.diagnostics?.tail.includes("threat-modeling"));
      return true;
    }
  );
});

test("Detects token exhaustion via Ollama done_reason === 'length'", () => {
  assert.throws(
    () =>
      parseOllamaJsonResponse(
        { content: `{"rootTopic":"X","nodes":[],"edges":[]}`, response_metadata: { done_reason: "length", eval_count: 2048 } },
        "test-length"
      ),
    (err) => {
      assert.equal(err.code, "OLLAMA_TRUNCATED");
      assert.equal(err.diagnostics?.evalCount, 2048);
      return true;
    }
  );
});

test("Rejects malformed JSON ending with brace as OLLAMA_INVALID_JSON", () => {
  assert.throws(
    () => parseOllamaJsonResponse({ content: `{bad json}`, response_metadata: { done_reason: "stop" } }, "test-bad"),
    (err) => {
      assert.equal(err.code, "OLLAMA_INVALID_JSON");
      return true;
    }
  );
});

test("Strips surrounding markdown fences for otherwise valid JSON", () => {
  const parsed = parseOllamaJsonResponse(
    { content: "```json\n{\"rootTopic\":\"Sqoop\",\"nodes\":[],\"edges\":[]}\n```", response_metadata: { done_reason: "stop" } },
    "test-fenced"
  );
  assert.equal(parsed.rootTopic, "Sqoop");
});

test("Rejects empty response as OLLAMA_INVALID_JSON", () => {
  assert.throws(
    () => parseOllamaJsonResponse({ content: "   ", response_metadata: {} }, "test-empty"),
    (err) => err.code === "OLLAMA_INVALID_JSON"
  );
});
