import { ChatOllama } from "@langchain/ollama";
import { SystemMessage, HumanMessage } from "@langchain/core/messages";
import { z } from "zod";
import { classifyTopic } from "./ai/topicClassifier.js";
import { buildGraphPrompt, buildModuleGroupPrompt, buildSingleModulePrompt } from "./ai/promptTemplates.js";
import { repairAndValidateGraph } from "./ai/graphValidator.js";

const ollamaBaseUrl = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
const ollamaModelName = process.env.OLLAMA_MODEL || "llama3.2";
const OLLAMA_NUM_CTX = Number(process.env.OLLAMA_NUM_CTX) || 4096;

const ollamaModel = new ChatOllama({
  baseUrl: ollamaBaseUrl,
  model: ollamaModelName,
  temperature: 0.1,
  maxRetries: 1,
  keepAlive: "30m",
  format: "json",
  numCtx: 4096,
  numPredict: 3072,
});

const ollamaStage1Model = new ChatOllama({
  model: ollamaModelName,
  temperature: 0.1,
  maxRetries: 1,
  keepAlive: "30m",
  format: "json",
  numCtx: 2048,
  numPredict: 900,
});

const ollamaStage2Model = new ChatOllama({
  model: ollamaModelName,
  temperature: 0.1,
  maxRetries: 1,
  keepAlive: "30m",
  format: "json",
  numCtx: 2048,
  numPredict: 1200,
});

const ollamaGraphJsonModel = new ChatOllama({
  baseUrl: ollamaBaseUrl,
  model: ollamaModelName,
  temperature: 0.1,
  maxRetries: 1,
  keepAlive: "30m",
  format: "json",
  numCtx: OLLAMA_NUM_CTX,
  numPredict: 2048,
  repeatPenalty: 1.1,
});

const ollamaModuleModel = new ChatOllama({
  baseUrl: ollamaBaseUrl,
  model: ollamaModelName,
  temperature: 0.1,
  maxRetries: 1,
  keepAlive: "30m",
  format: "json",
  numCtx: OLLAMA_NUM_CTX,
  numPredict: 1400,
});

const singleModuleModels = {
  concepts: new ChatOllama({
    baseUrl: ollamaBaseUrl,
    model: ollamaModelName,
    temperature: 0.1,
    maxRetries: 1,
    keepAlive: "30m",
    format: "json",
    numCtx: OLLAMA_NUM_CTX,
    numPredict: 1000,
  }),
  mcq: new ChatOllama({
    baseUrl: ollamaBaseUrl,
    model: ollamaModelName,
    temperature: 0.1,
    maxRetries: 1,
    keepAlive: "30m",
    format: "json",
    numCtx: OLLAMA_NUM_CTX,
    numPredict: 850,
  }),
  test: new ChatOllama({
    baseUrl: ollamaBaseUrl,
    model: ollamaModelName,
    temperature: 0.1,
    maxRetries: 1,
    keepAlive: "30m",
    format: "json",
    numCtx: OLLAMA_NUM_CTX,
    numPredict: 750,
  }),
  project: new ChatOllama({
    baseUrl: ollamaBaseUrl,
    model: ollamaModelName,
    temperature: 0.1,
    maxRetries: 1,
    keepAlive: "30m",
    format: "json",
    numCtx: OLLAMA_NUM_CTX,
    numPredict: 800,
    repeatPenalty: 1.1,
  }),
};

const graphSchema = z.object({
  rootTopic: z.string(),
  nodes: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string(),
      level: z.number().int().min(0),
      parentId: z.string().nullable(),
      prerequisites: z.array(z.string()),
    })
  ),
  edges: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      relationship: z.literal("prerequisite"),
    })
  ),
});

const mcqDifficultySchema = z
  .enum(["easy", "medium", "hard"])
  .optional()
  .default("medium");

function extractTextContent(resp) {
  return Array.isArray(resp?.content)
    ? resp.content
        .map((block) => (typeof block === "string" ? block : block.text ?? ""))
        .join("")
    : String(resp?.content ?? "");
}

function unwrapGraphPayload(parsed) {
  if (!parsed || typeof parsed !== "object") return null;
  if (Array.isArray(parsed.nodes)) return parsed;
  for (const key of ["graph", "knowledgeGraph", "data", "result", "properties"]) {
    if (parsed[key] && typeof parsed[key] === "object" && Array.isArray(parsed[key].nodes)) {
      return parsed[key];
    }
  }
  return null;
}

function parseGraphJsonResilient(rawText, topic) {
  const cleaned = String(rawText || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  // 1. Direct JSON parse
  try {
    const direct = unwrapGraphPayload(JSON.parse(cleaned));
    if (direct) return direct;
  } catch {
    // Fall through to recovery
  }

  // 2. Outermost {...} block
  const startIdx = cleaned.indexOf("{");
  const endIdx = cleaned.lastIndexOf("}");
  if (startIdx >= 0 && endIdx > startIdx) {
    try {
      const sliced = unwrapGraphPayload(JSON.parse(cleaned.slice(startIdx, endIdx + 1)));
      if (sliced) return sliced;
    } catch {
      // Fall through to truncated-array recovery
    }
  }

  // 3. Recover complete node objects if Ollama truncated the closing brackets
  const nodesMarker = cleaned.indexOf('"nodes"');
  if (nodesMarker >= 0) {
    const arrStart = cleaned.indexOf("[", nodesMarker);
    if (arrStart >= 0) {
      const slice = cleaned.slice(arrStart + 1);
      const recoveredNodes = [];
      let depth = 0;
      let objStart = -1;
      let inStr = false;
      let escaped = false;
      for (let i = 0; i < slice.length; i += 1) {
        const ch = slice[i];
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === "\\" && inStr) {
          escaped = true;
          continue;
        }
        if (ch === '"') {
          inStr = !inStr;
          continue;
        }
        if (inStr) continue;
        if (ch === "{") {
          if (depth === 0) objStart = i;
          depth += 1;
        } else if (ch === "}") {
          depth -= 1;
          if (depth === 0 && objStart >= 0) {
            try {
              const obj = JSON.parse(slice.slice(objStart, i + 1));
              if (obj && typeof obj.title === "string" && obj.title.trim()) {
                recoveredNodes.push(obj);
              }
            } catch {
              // Skip malformed partial node
            }
            objStart = -1;
          }
        }
      }
      if (recoveredNodes.length >= 4) {
        return { rootTopic: topic, nodes: recoveredNodes, edges: [] };
      }
    }
  }

  return null;
}

const GRAPH_JSON_FORMAT_INSTRUCTIONS = `
Return ONLY a single valid JSON object matching this exact shape (no markdown, no extra text):
{
  "rootTopic": "<exact requested topic>",
  "nodes": [
    { "id": "root", "title": "<exact requested topic>", "description": "<1 short sentence>", "level": 0, "parentId": null, "prerequisites": [] },
    { "id": "slug-1", "title": "<Level 1 Concept>", "description": "<1 short sentence>", "level": 1, "parentId": "root", "prerequisites": [] },
    { "id": "slug-1a", "title": "<Level 2 Sub-concept>", "description": "<1 short sentence>", "level": 2, "parentId": "slug-1", "prerequisites": [] }
  ],
  "edges": [
    { "from": "slug-1a", "to": "slug-1b", "relationship": "prerequisite" }
  ]
}
Keep total nodes between 13 and 19. Include 4 to 5 level-1 nodes and 2 to 3 level-2 nodes under EACH level-1 node. Keep every description concise (6 to 12 words).`;

/**
 * Safely parses a complete Ollama JSON response and detects token-limit truncation.
 * Never appends missing brackets or extracts fragile regex substrings.
 */
export function parseOllamaJsonResponse(resp, label = "ollama") {
  const doneReason = resp?.response_metadata?.done_reason || null;
  const evalCount = resp?.response_metadata?.eval_count ?? null;
  const rawContent = Array.isArray(resp?.content)
    ? resp.content
        .map((block) => (typeof block === "string" ? block : block?.text ?? ""))
        .join("")
    : String(resp?.content ?? "");

  if (doneReason === "length") {
    const tail = rawContent.slice(-160);
    const err = new Error(
      `Ollama output truncated at token limit (${evalCount ?? "unknown"} tokens) during ${label}`
    );
    err.code = "OLLAMA_TRUNCATED";
    err.statusCode = 502;
    err.diagnostics = { label, doneReason, evalCount, length: rawContent.length, tail };
    throw err;
  }

  let cleaned = rawContent.trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }

  if (!cleaned) {
    const err = new Error(`Ollama returned an empty response during ${label}`);
    err.code = "OLLAMA_INVALID_JSON";
    err.statusCode = 502;
    throw err;
  }

  try {
    return JSON.parse(cleaned);
  } catch (parseErr) {
    const tail = cleaned.slice(-160);
    const looksTruncated = !cleaned.endsWith("}") && !cleaned.endsWith("]");
    const err = new Error(
      looksTruncated
        ? `Ollama returned incomplete/truncated JSON during ${label}: ${parseErr.message}`
        : `Ollama returned malformed JSON during ${label}: ${parseErr.message}`,
      { cause: parseErr }
    );
    err.code = looksTruncated ? "OLLAMA_TRUNCATED" : "OLLAMA_INVALID_JSON";
    err.statusCode = 502;
    err.diagnostics = { label, doneReason, evalCount, length: cleaned.length, tail };
    throw err;
  }
}

async function generateGraphTwoStage(topic, classification, options = {}) {
  const { mode = "general", scope = "subject" } = options;

  // Stage 1: Root topic + major Level 1 branches (small JSON, never truncates)
  const stage1Resp = await ollamaStage1Model.invoke([
    new SystemMessage(`You are an expert curriculum architect.
Return ONLY valid JSON:
{"rootTopic":"${topic}","branches":[{"id":"kebab-id","title":"Short Branch Title","description":"1 concise sentence.","prerequisites":[]}]}
Rules:
- Generate all major Level 1 concepts appropriate for "${topic}" (${classification?.categoryLabel || "General"}).
- Use short unique kebab-case IDs.
- prerequisites may only reference earlier branch IDs (no cycles).
- Keep descriptions to 1 concise sentence.`),
    new HumanMessage(`Topic: "${topic}" (mode: ${mode}, scope: ${scope})`),
  ]);

  const stage1 = parseOllamaJsonResponse(stage1Resp, "graph-stage1");
  const branches = Array.isArray(stage1?.branches) ? stage1.branches : [];
  if (branches.length === 0) {
    const err = new Error(`Stage 1 returned no branches for "${topic}"`);
    err.code = "GRAPH_VALIDATION_FAILED";
    err.statusCode = 502;
    throw err;
  }

  const branchSummary = branches.map((b) => `${b.id}: "${b.title}"`).join(", ");

  // Stage 2: Level 2 subtopics referencing exact Stage 1 branch IDs
  const stage2Resp = await ollamaStage2Model.invoke([
    new SystemMessage(`You are an expert curriculum architect.
Given the Level 1 branches for "${topic}": ${branchSummary}
Return ONLY valid JSON:
{"subtopics":[{"id":"kebab-id","title":"Specific Subtopic","description":"1 concise sentence.","parentId":"exact-branch-id","prerequisites":[]}]}
Rules:
- Generate 2 relevant, domain-specific subtopics for each branch where helpful.
- parentId MUST match an exact branch ID from the list above.
- Keep descriptions to 1 concise sentence. No generic filler titles.`),
    new HumanMessage(`Generate Level 2 subtopics for "${topic}".`),
  ]);

  const stage2 = parseOllamaJsonResponse(stage2Resp, "graph-stage2");
  const subtopics = Array.isArray(stage2?.subtopics) ? stage2.subtopics : [];

  const rootNode = {
    id: "root",
    title: stage1?.rootTopic?.trim() || topic,
    description: `Comprehensive learning roadmap for ${topic}.`,
    level: 0,
    parentId: null,
    prerequisites: [],
  };

  const level1Nodes = branches.map((b) => ({
    id: String(b.id || b.title),
    title: String(b.title || b.id),
    description: String(b.description || ""),
    level: 1,
    parentId: "root",
    prerequisites: Array.isArray(b.prerequisites) ? b.prerequisites : [],
  }));

  const level2Nodes = subtopics.map((s) => ({
    id: String(s.id || s.title),
    title: String(s.title || s.id),
    description: String(s.description || ""),
    level: 2,
    parentId: String(s.parentId || "root"),
    prerequisites: Array.isArray(s.prerequisites) ? s.prerequisites : [],
  }));

  return {
    rootTopic: rootNode.title,
    nodes: [rootNode, ...level1Nodes, ...level2Nodes],
    edges: [],
  };
}

/**
 * Generates a domain-aware, validated 3-tier Knowledge Graph for ANY topic.
 * Uses native Ollama JSON mode with truncation detection, safe parsing,
 * and automatic 2-stage generation fallback when single-shot output truncates.
 */
export async function generateNodes(topic, options = {}) {
  const { mode = "general", scope = "subject" } = options;
  const classification =
    options.classification || (await classifyTopic(topic, { mode, scope }));

  const lastErrors = [];
  let bestCandidate = null;
  let lastCode = "GRAPH_VALIDATION_FAILED";

  // Attempt 1: Single-shot native JSON mode with expanded numPredict=4096
  try {
    const { systemPrompt, humanPrompt } = buildGraphPrompt(topic, classification, {
      mode,
      scope,
      retryErrors: [],
    });

    const resp = await ollamaModel.invoke([
      new SystemMessage(
        `${systemPrompt}\n\nReturn ONLY a single valid JSON object with exact keys: "rootTopic" (string), "nodes" (array of {id, title, description, level, parentId, prerequisites}), and "edges" (array of {from, to, relationship: "prerequisite"}). No markdown fences, no commentary.`
      ),
      new HumanMessage(humanPrompt),
    ]);

    const rawGraph = parseOllamaJsonResponse(resp, "graph-single-shot");
    const schemaCheck = graphSchema.safeParse(rawGraph);
    const candidateInput = schemaCheck.success ? schemaCheck.data : rawGraph;

    const { valid, graph, errors } = repairAndValidateGraph(candidateInput, topic);
    if (graph) bestCandidate = graph;
    if (valid && graph) {
      return { ...graph, classification };
    }

    lastErrors.push(...errors);
    console.warn(`Knowledge graph validation (single-shot) failed for "${topic}":`, errors);
  } catch (error) {
    lastCode = error?.code || (/timeout/i.test(error?.message) ? "OLLAMA_TIMEOUT" : "OLLAMA_INVALID_JSON");
    console.warn(
      `Single-shot graph generation failed for "${topic}" [${lastCode}]:`,
      error?.message,
      error?.diagnostics || ""
    );
    lastErrors.push(error?.message || "Single-shot generation failed");
  }

  // Attempt 2: Controlled 2-stage generation fallback (branches -> subtopics -> merge & validate)
  try {
    console.info(`Falling back to 2-stage graph generation for "${topic}"...`);
    const mergedRaw = await generateGraphTwoStage(topic, classification, { mode, scope });
    const { valid, graph, errors } = repairAndValidateGraph(mergedRaw, topic);
    if (graph) bestCandidate = graph;
    if (valid && graph) {
      return { ...graph, classification };
    }
    lastErrors.push(...errors);
    console.warn(`Knowledge graph validation (2-stage) failed for "${topic}":`, errors);
  } catch (error) {
    lastCode = error?.code || (/timeout/i.test(error?.message) ? "OLLAMA_TIMEOUT" : "OLLAMA_INVALID_JSON");
    console.error(
      `2-stage graph generation failed for "${topic}" [${lastCode}]:`,
      error?.message,
      error?.diagnostics || ""
    );
    lastErrors.push(error?.message || "2-stage generation failed");
  }

  // Accept repaired candidate only if it is structurally complete (valid root + >= 3 L1 nodes)
  if (
    bestCandidate &&
    Array.isArray(bestCandidate.nodes) &&
    bestCandidate.nodes.filter((n) => n.level === 1).length >= 3
  ) {
    return { ...bestCandidate, classification };
  }

  const err = new Error(
    `Failed to generate a valid knowledge graph for "${topic}": ${lastErrors.join("; ")}`
  );
  err.code = lastCode;
  err.statusCode = lastCode === "OLLAMA_TIMEOUT" ? 504 : 502;
  throw err;
}

function normalizeStringArray(arr) {
  return Array.isArray(arr)
    ? arr.filter((item) => typeof item === "string" && item.trim()).map((s) => s.trim())
    : [];
}

function normalizeGeneratedModules(rawModules, topic, nodeTitle, classification) {
  const byType = new Map();
  for (const mod of rawModules) {
    if (!mod || typeof mod !== "object" || !mod.type) continue;
    const typeKey = String(mod.type).trim().toLowerCase();
    byType.set(typeKey, mod);
  }

  const isCodeHeavy = Boolean(classification?.isCodeHeavy);
  const expectedTypes = ["concepts", "video", "mcq", "test", "project"];

  return expectedTypes.map((type) => {
    const mod =
      byType.get(type) || {
        type,
        title: `${nodeTitle} ${type}`,
        description: "",
        content: {},
      };
    const content =
      mod.content && typeof mod.content === "object" ? { ...mod.content } : {};

    if (type === "concepts") {
      const overview =
        (typeof content.overview === "string" && content.overview.trim()) ||
        (typeof content.explanation === "string" && content.explanation.trim()) ||
        (typeof content.summary === "string" && content.summary.trim()) ||
        (typeof mod.description === "string" && mod.description.trim()) ||
        "";
      const simpleExplanation =
        typeof content.simpleExplanation === "string" ? content.simpleExplanation.trim() : "";
      const keyPoints = normalizeStringArray(
        Array.isArray(content.keyPoints) ? content.keyPoints : content.bulletPoints
      );
      const detailedSections = Array.isArray(content.detailedSections)
        ? content.detailedSections.filter(
            (s) => s && typeof s.heading === "string" && typeof s.body === "string"
          )
        : [];
      const realWorldExamples = normalizeStringArray(content.realWorldExamples);
      const technicalExamples = normalizeStringArray(content.technicalExamples);
      const terminology = Array.isArray(content.terminology)
        ? content.terminology.filter(
            (t) => t && typeof t.term === "string" && typeof t.definition === "string"
          )
        : [];
      const commonPitfalls = normalizeStringArray(content.commonPitfalls);
      const diagram = typeof content.diagram === "string" ? content.diagram.trim() : "";
      const mathExample =
        typeof content.mathExample === "string" ? content.mathExample.trim() : "";
      const codeSnippet =
        (typeof content.codeSnippet === "string" && content.codeSnippet) ||
        (typeof content.code === "string" && content.code) ||
        (typeof content.example === "string" && content.example) ||
        "";

      return {
        ...mod,
        type: "concepts",
        title: mod.title || `${nodeTitle} — Deep Dive Theory`,
        content: {
          ...content,
          overview,
          simpleExplanation,
          keyPoints,
          detailedSections,
          realWorldExamples,
          technicalExamples,
          terminology,
          commonPitfalls,
          diagram,
          mathExample,
          codeSnippet,
        },
      };
    }

    if (type === "video") {
      const searchQueries = normalizeStringArray(content.searchQueries);
      if (searchQueries.length === 0) {
        searchQueries.push(`${topic} ${nodeTitle} explained`);
      }
      return {
        ...mod,
        type: "video",
        title: mod.title || `${nodeTitle} — Video Masterclass`,
        content: {
          ...content,
          videoTitle: content.videoTitle || `${nodeTitle} (${topic})`,
          videoUrl: "",
          searchQueries,
          duration: content.duration || "12 mins",
          keyTakeaways: normalizeStringArray(content.keyTakeaways),
        },
      };
    }

    if (type === "mcq") {
      const rawQuestions = Array.isArray(content.questions) ? content.questions : [];
      const usedIds = new Set();
      const questions = rawQuestions
        .filter((q) => q && typeof q === "object" && typeof q.question === "string")
        .map((question, idx) => {
          let qid =
            question.id !== undefined &&
            question.id !== null &&
            String(question.id).trim()
              ? String(question.id).trim()
              : `q${idx + 1}`;
          if (usedIds.has(qid)) qid = `q${idx + 1}`;
          usedIds.add(qid);
          const parsedDifficulty = mcqDifficultySchema.safeParse(question.difficulty);
          return {
            ...question,
            id: qid,
            options: Array.isArray(question.options) ? question.options.slice(0, 4) : [],
            correctIndex: Number.isInteger(Number(question.correctIndex))
              ? Number(question.correctIndex)
              : 0,
            explanation:
              typeof question.explanation === "string" ? question.explanation : "",
            difficulty: parsedDifficulty.success ? parsedDifficulty.data : "medium",
          };
        });
      return {
        ...mod,
        type: "mcq",
        title: mod.title || `${nodeTitle} — Knowledge Check`,
        content: { ...content, questions },
      };
    }

    if (type === "test") {
      const defaultChallengeType = isCodeHeavy
        ? "Syntax & Debugging Challenge"
        : `${topic} Problem-Solving Challenge`;
      return {
        ...mod,
        type: "test",
        title: mod.title || `${nodeTitle} — ${defaultChallengeType}`,
        content: {
          ...content,
          challengeType: content.challengeType || defaultChallengeType,
          instruction:
            content.instruction ||
            content.prompt ||
            `Inspect and resolve the ${nodeTitle} problem below, then answer the verification question.`,
          buggyCode:
            (typeof content.buggyCode === "string" && content.buggyCode) ||
            (typeof content.starterCode === "string" && content.starterCode) ||
            "",
          correctSolution:
            (typeof content.correctSolution === "string" && content.correctSolution) ||
            (typeof content.solution === "string" && content.solution) ||
            "",
          hints: normalizeStringArray(content.hints),
          quizPrompt: content.quizPrompt || "",
          quizOptions: Array.isArray(content.quizOptions)
            ? content.quizOptions.slice(0, 4)
            : [],
          correctOptionIndex: Number.isInteger(Number(content.correctOptionIndex))
            ? Number(content.correctOptionIndex)
            : 0,
          quizExplanation: content.quizExplanation || "",
        },
      };
    }

    if (type === "project") {
      const requirements = normalizeStringArray(
        Array.isArray(content.requirements)
          ? content.requirements
          : Array.isArray(content.steps)
            ? content.steps
            : content.milestones
      );
      const activityType =
        content.activityType === "coding" || content.activityType === "academic"
          ? content.activityType
          : isCodeHeavy
            ? "coding"
            : "academic";

      return {
        ...mod,
        type: "project",
        title:
          mod.title ||
          (activityType === "coding"
            ? `${nodeTitle} — Practical Mini-Project`
            : `${nodeTitle} — Applied Lab & Design Task`),
        content: {
          ...content,
          activityType,
          taskGoal:
            (typeof content.taskGoal === "string" && content.taskGoal.trim()) ||
            (typeof content.goal === "string" && content.goal.trim()) ||
            (typeof content.objective === "string" && content.objective.trim()) ||
            `Apply ${nodeTitle} concepts in a practical ${topic} exercise.`,
          requirements,
        },
      };
    }

    return { ...mod, type, content };
  });
}

async function invokeModuleGroup(group, topic, nodeTitle, classification, options) {
  const { systemPrompt, humanPrompt } = buildModuleGroupPrompt(
    group,
    topic,
    nodeTitle,
    classification,
    options
  );

  const model = ollamaModuleModel;
  let lastError = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const resp = await model.invoke([
        new SystemMessage(systemPrompt),
        new HumanMessage(humanPrompt),
      ]);
      const text = Array.isArray(resp.content)
        ? resp.content
            .map((block) => (typeof block === "string" ? block : block.text ?? ""))
            .join("")
        : resp.content;
      const json = String(text)
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "")
        .trim();
      const parsed = JSON.parse(json);
      if (!Array.isArray(parsed?.modules) || parsed.modules.length === 0) {
        throw new Error(`Module group "${group}" returned empty modules`);
      }
      return parsed.modules;
    } catch (err) {
      lastError = err;
      console.warn(`Module group "${group}" attempt ${attempt} failed for "${nodeTitle}":`, err?.message);
    }
  }
  throw lastError || new Error(`Module group "${group}" failed`);
}

export async function generateNodeModules(topic, nodeTitle, options = {}) {
  const { mode = "general", scope = "subject" } = options;
  const classification =
    options.classification || (await classifyTopic(topic, { mode, scope }));

  const groups = ["theory_video", "mcq", "test_project"];
  // Process groups sequentially with per-group fault isolation so local Ollama never drops connections
  // while ensuring one failed group never blocks the remaining modules.
  const settled = [];
  for (const group of groups) {
    try {
      const mods = await invokeModuleGroup(group, topic, nodeTitle, classification, { mode, scope });
      settled.push({ status: "fulfilled", value: mods });
    } catch (err) {
      settled.push({ status: "rejected", reason: err });
    }
  }

  const collected = [];
  const failedGroups = [];

  settled.forEach((outcome, idx) => {
    if (outcome.status === "fulfilled") {
      collected.push(...outcome.value);
    } else {
      failedGroups.push(groups[idx]);
    }
  });

  if (collected.length === 0) {
    throw new Error("Ollama failed to generate learning modules for all groups", {
      cause: settled[0]?.reason,
    });
  }

  const normalized = normalizeGeneratedModules(
    collected,
    topic,
    nodeTitle,
    classification
  );

  // Attach non-fatal partial failure metadata so callers know if a module group used fallback
  if (failedGroups.length > 0) {
    normalized._partialFailures = failedGroups;
  }

  return normalized;
}

/**
 * Generates a single learning module independently ("concepts" | "mcq" | "test" | "project").
 * Used for instant progressive loading so M01 Theory never waits for MCQs/Syntax/Project.
 */
export async function generateSingleModule(topic, nodeTitle, moduleType, options = {}) {
  const { mode = "general", scope = "subject" } = options;
  const normalizedType = String(moduleType || "").trim().toLowerCase();
  if (!["concepts", "mcq", "test", "project"].includes(normalizedType)) {
    const err = new Error(`Unsupported single moduleType: ${moduleType}`);
    err.statusCode = 400;
    throw err;
  }

  const classification =
    options.classification || (await classifyTopic(topic, { mode, scope }));

  const { systemPrompt, humanPrompt } = buildSingleModulePrompt(
    normalizedType,
    topic,
    nodeTitle,
    classification,
    { mode, scope }
  );

  const model = singleModuleModels[normalizedType] || ollamaModuleModel;
  let lastError = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const resp = await model.invoke([
        new SystemMessage(systemPrompt),
        new HumanMessage(humanPrompt),
      ]);
      const text = Array.isArray(resp.content)
        ? resp.content
            .map((block) => (typeof block === "string" ? block : block.text ?? ""))
            .join("")
        : resp.content;
      const json = String(text)
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "")
        .trim();
      const parsed = JSON.parse(json);
      const rawMod = parsed?.module || (Array.isArray(parsed?.modules) ? parsed.modules[0] : parsed);
      if (!rawMod || typeof rawMod !== "object" || !rawMod.content) {
        throw new Error(`Invalid module JSON for type "${normalizedType}"`);
      }
      rawMod.type = normalizedType;

      const normalizedList = normalizeGeneratedModules(
        [rawMod],
        topic,
        nodeTitle,
        classification
      );
      return normalizedList.find((m) => m.type === normalizedType);
    } catch (err) {
      lastError = err;
      console.warn(
        `Single module "${normalizedType}" attempt ${attempt} failed for "${nodeTitle}":`,
        err?.message
      );
    }
  }

  throw new Error(`Failed to generate ${normalizedType} module`, {
    cause: lastError,
  });
}

const expansionSchema = z.object({
  newNodes: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string(),
      level: z.number().int().min(1).max(2),
      parentId: z.string(),
      difficulty: z.enum(["beginner", "intermediate", "advanced"]).optional(),
      category: z.string().optional(),
      learningObjectives: z.array(z.string()).optional(),
      prerequisites: z.array(z.string()).optional(),
    })
  ),
  newEdges: z
    .array(
      z.object({
        from: z.string(),
        to: z.string(),
        relationship: z.enum([
          "prerequisite",
          "PREREQUISITE_OF",
          "PART_OF",
          "RELATED_TO",
          "EXPLAINS",
          "DEPENDS_ON",
          "EXAMPLE_OF",
        ]),
      })
    )
    .optional(),
});

/**
 * Discovers genuinely new, semantically unique concepts missing from an existing graph.
 */
export async function discoverAdditionalConcepts(topic, existingNodes = [], classification = null) {
  const existingTitles = existingNodes.map((n) => `${n.id}: "${n.title}" (L${n.level})`).join(", ");
  const structured = ollamaModel.withStructuredOutput(expansionSchema);
  const result = await structured.invoke([
    new SystemMessage(`You are an expert Computer Science curriculum architect expanding an existing knowledge graph for "${topic}".
Existing nodes (DO NOT duplicate or rephrase these concepts):
${existingTitles}

Identify 2 to 6 genuinely NEW, important, semantically distinct concepts missing from the existing graph.
- Use short kebab-case unique IDs.
- Set parentId to the exact ID of an existing node (or root for level 1).
- Assign difficulty ("beginner"|"intermediate"|"advanced"), category, and 1-2 learningObjectives.
- Include meaningful newEdges using relationship types: "PREREQUISITE_OF", "PART_OF", "RELATED_TO", "EXPLAINS", "DEPENDS_ON", "EXAMPLE_OF".
- Do NOT repeat concepts like "ACID Properties" vs "Properties of ACID".`),
    new HumanMessage(`Expand the knowledge graph for "${topic}" (${classification?.categoryLabel || "Computer Science"}) with important missing concepts.`),
  ]);

  return {
    newNodes: Array.isArray(result?.newNodes) ? result.newNodes : [],
    newEdges: Array.isArray(result?.newEdges) ? result.newEdges : [],
  };
}
