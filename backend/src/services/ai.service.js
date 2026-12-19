import { ChatOllama } from "@langchain/ollama";
import {
  SystemMessage,
  HumanMessage,
} from "@langchain/core/messages";
import { z } from "zod";

const ollamaModelName = process.env.OLLAMA_MODEL || "llama3.2";

const ollamaModel = new ChatOllama({
  model: ollamaModelName,
  temperature: 0,
  maxRetries: 2,
  keepAlive: "10m",
});

const ollamaModuleModel = new ChatOllama({
  model: ollamaModelName,
  temperature: 0,
  maxRetries: 1,
  keepAlive: "10m",
  format: "json",
  numPredict: 4096,
});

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

function validateKnowledgeGraph(graph) {
  const rootNodes = graph.nodes.filter(
    (node) => node.parentId === null
  );

  // Exactly one root node
  if (rootNodes.length !== 1) {
    throw new Error(
      `Expected exactly one root node. Found: ${rootNodes.length}`
    );
  }

  const root = rootNodes[0];

  // Validate root configuration
  // if (
  //   root.level !== 0 ||
  //   root.prerequisites.length !== 0
  // ) {
  //   throw new Error("Invalid root node configuration");
  // }

  // Validate root title
  if (
    root.title.trim().toLowerCase() !==
    graph.rootTopic.trim().toLowerCase()
  ) {
    throw new Error(
      `Root title mismatch: ${root.title} !== ${graph.rootTopic}`
    );
  }

  // Check unique node IDs
  const nodeIds = new Set(graph.nodes.map((node) => node.id));

  if (nodeIds.size !== graph.nodes.length) {
    throw new Error("Duplicate node IDs detected");
  }

  // Validate parent and prerequisite references
  for (const node of graph.nodes) {
    if (node.id !== root.id && node.parentId === null) {
      throw new Error(`Node ${node.id} has an invalid parent`);
    }

    if (node.parentId !== null && !nodeIds.has(node.parentId)) {
      throw new Error(`Invalid parentId in node ${node.id}`);
    }

    for (const prerequisite of node.prerequisites) {
      if (!nodeIds.has(prerequisite)) {
        throw new Error(
          `Invalid prerequisite ${prerequisite} in node ${node.id}`
        );
      }
    }
  }

  // Validate edges
  for (const edge of graph.edges) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
      throw new Error("Edge references a non-existing node");
    }

    if (edge.from === edge.to) {
      throw new Error("Self-referencing edge detected");
    }
  }

  return graph;
}

export async function generateNodes(topic) {
    try {
      const structuredModel = ollamaModel.withStructuredOutput(graphSchema);

      const graph = await structuredModel.invoke([
        new SystemMessage(`
          You are an expert curriculum designer and knowledge graph generator.

          Your task is to generate a COMPLETE 3-tier learning roadmap for the given topic.

          OUTPUT REQUIREMENTS:

          1. Create exactly ONE root node representing the main topic (level 0, parentId null).
          2. Create 4 to 6 CORE CONCEPT nodes directly under the root node (level 1, parentId = root.id).
          3. Under EVERY SINGLE level 1 core concept node, create 2 to 4 SUB-CONCEPT nodes (level 2, parentId = that level 1 node's id).
          4. Do NOT leave any level 1 core concept node without children (sub-concepts).
          5. Total nodes should be roughly 13 to 24 nodes. Never return an empty nodes array.

          ROOT NODE:
          - id: short unique slug (e.g. "root")
          - title must match the requested topic.
          - level must be 0.
          - parentId must be null.
          - prerequisites must be an empty array.

          LEVEL 1 CORE CONCEPT NODES:
          - Unique id, meaningful title, concise 1-2 sentence description.
          - level must be 1.
          - parentId must equal the EXACT id of the root node.

          LEVEL 2 SUB-CONCEPT NODES:
          - Unique id, specific focused title, concise 1-2 sentence description.
          - level must be 2.
          - parentId must equal the EXACT id of its parent level 1 node.
          - Every level 1 node MUST have at least 2 level 2 children.

          LEARNING STRUCTURE:
          - Start with beginner concepts, progress through intermediate, finish with advanced.
          - Identify meaningful prerequisites referencing existing node IDs.
          - Avoid circular dependencies and unrelated topics.

          DESCRIPTION RULES:
          - Keep descriptions between 1-3 sentences.
          - Explain what the learner will understand.
          - Avoid unnecessary quotation marks.

          Generate a complete, logically connected 3-tier learning graph.
        `),

        new HumanMessage(`
          Generate a learning graph for the following topic:

          ${topic}
        `),
      ]);

      return graph;

    } catch (error) {
      console.error("Knowledge Graph Generation Error:", error);

      throw new Error("Failed to generate a valid knowledge graph", {
        cause: error,
      });
    }


  // const content = Array.isArray(resp.content)
  //   ? resp.content
  //       .map((block) => (typeof block === "string" ? block : block.text ?? ""))
  //       .join("")
  //   : resp.content;

  // const json = content
  //   .replace(/^```(?:json)?\s*/i, "")
  //   .replace(/\s*```$/, "")
  //   .trim();



  // let graph;
  // console.log(json);
  

  // try {
  //   graph = JSON.parse(json);
  // } catch (error) {
  //   throw new Error("Ollama returned invalid knowledge graph JSON", {
  //     cause: error,
  //   });
  // }

  // if (
  //   !graph ||
  //   typeof graph !== "object" ||
  //   typeof graph.rootTopic !== "string" ||
  //   !Array.isArray(graph.nodes) ||
  //   !Array.isArray(graph.edges)
  // ) {
  //   throw new Error("Ollama returned an invalid knowledge graph structure");
  // }

  // return graph;
}
const mcqDifficultySchema = z
  .enum(["easy", "medium", "hard"])
  .optional()
  .default("medium");

function normalizeGeneratedModules(rawModules, topic, nodeTitle) {
  const byType = new Map();
  for (const mod of rawModules) {
    if (!mod || typeof mod !== "object" || !mod.type) continue;
    const typeKey = String(mod.type).trim().toLowerCase();
    byType.set(typeKey, mod);
  }

  const expectedTypes = ["concepts", "video", "mcq", "test", "project"];
  return expectedTypes.map((type) => {
    const mod = byType.get(type) || { type, title: `${nodeTitle} ${type}`, description: "", content: {} };
    const content = mod.content && typeof mod.content === "object" ? { ...mod.content } : {};

    if (type === "concepts") {
      const overview =
        (typeof content.overview === "string" && content.overview.trim()) ||
        (typeof content.explanation === "string" && content.explanation.trim()) ||
        (typeof content.summary === "string" && content.summary.trim()) ||
        (typeof mod.description === "string" && mod.description.trim()) ||
        "";
      const keyPoints = Array.isArray(content.keyPoints)
        ? content.keyPoints.filter((p) => typeof p === "string" && p.trim())
        : Array.isArray(content.bulletPoints)
          ? content.bulletPoints.filter((p) => typeof p === "string" && p.trim())
          : [];
      const detailedSections = Array.isArray(content.detailedSections)
        ? content.detailedSections.filter(
            (s) => s && typeof s.heading === "string" && typeof s.body === "string"
          )
        : [];
      const commonPitfalls = Array.isArray(content.commonPitfalls)
        ? content.commonPitfalls.filter((p) => typeof p === "string" && p.trim())
        : [];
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
          keyPoints,
          detailedSections,
          commonPitfalls,
          codeSnippet,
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
            question.id !== undefined && question.id !== null && String(question.id).trim()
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
            explanation: typeof question.explanation === "string" ? question.explanation : "",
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
      return {
        ...mod,
        type: "test",
        title: mod.title || `${nodeTitle} — Syntax & Debugging Challenge`,
        content: {
          ...content,
          challengeType: content.challengeType || "Syntax & Debugging Challenge",
          instruction:
            content.instruction ||
            content.prompt ||
            `Inspect and fix the ${nodeTitle} code snippet below, then answer the verification question.`,
          buggyCode:
            (typeof content.buggyCode === "string" && content.buggyCode) ||
            (typeof content.starterCode === "string" && content.starterCode) ||
            "",
          correctSolution:
            (typeof content.correctSolution === "string" && content.correctSolution) ||
            (typeof content.solution === "string" && content.solution) ||
            "",
          hints: Array.isArray(content.hints) ? content.hints : [],
          quizPrompt: content.quizPrompt || "",
          quizOptions: Array.isArray(content.quizOptions) ? content.quizOptions.slice(0, 4) : [],
          correctOptionIndex: Number.isInteger(Number(content.correctOptionIndex))
            ? Number(content.correctOptionIndex)
            : 0,
          quizExplanation: content.quizExplanation || "",
        },
      };
    }

    if (type === "project") {
      const requirements = Array.isArray(content.requirements)
        ? content.requirements.filter((r) => typeof r === "string" && r.trim())
        : Array.isArray(content.steps)
          ? content.steps.filter((r) => typeof r === "string" && r.trim())
          : Array.isArray(content.milestones)
            ? content.milestones.filter((r) => typeof r === "string" && r.trim())
            : [];
      return {
        ...mod,
        type: "project",
        title: mod.title || `${nodeTitle} — Practical Mini-Project`,
        content: {
          ...content,
          taskGoal:
            (typeof content.taskGoal === "string" && content.taskGoal.trim()) ||
            (typeof content.goal === "string" && content.goal.trim()) ||
            (typeof content.objective === "string" && content.objective.trim()) ||
            `Build a small ${topic} project demonstrating ${nodeTitle}.`,
          requirements,
        },
      };
    }

    return { ...mod, type, content };
  });
}

export async function generateNodeModules(topic, nodeTitle) {
  const resp = await ollamaModuleModel.invoke([
    new SystemMessage(`Generate thorough, accurate learning materials. Return ONE JSON object with a "modules" array containing EXACTLY these 5 module types: concepts, video, mcq, test, project. Every module has type, title, description, content.

Content fields (do NOT rename keys):
- concepts:
  - overview (3-4 comprehensive paragraphs explaining what it is, how it works internally, why it matters, and real-world use cases so a learner understands completely)
  - detailedSections (array of 3 objects with heading, body — each body 2-3 detailed sentences covering core mechanics, practical patterns, and edge cases)
  - keyPoints (6 clear, specific takeaway strings)
  - commonPitfalls (3 common mistakes and how to avoid them)
  - codeSnippet (a complete, well-commented runnable code example demonstrating the concept)
- video: videoTitle, videoUrl (empty string), duration, keyTakeaways (3 strings)
- mcq: questions (EXACTLY 5 objects with unique id "q1".."q5", question, options (4 strings), correctIndex (zero-based number 0-3), explanation, difficulty ("easy", "medium", or "hard"))
- test: challengeType, instruction, buggyCode (short realistic snippet with 1-2 clear bugs), correctSolution (the exact fixed code snippet), hints (3 helpful strings), quizPrompt, quizOptions (4 strings), correctOptionIndex (zero-based number 0-3), quizExplanation
- project: taskGoal (detailed practical goal), requirements (4 concrete actionable milestone strings to implement and push to GitHub)

Ensure all JSON strings are correctly escaped. Do not include markdown fences or text outside the JSON. Never invent a video URL.`),
    new HumanMessage(`Topic: ${topic}\nNode: ${nodeTitle}`),
  ]);

  const text = Array.isArray(resp.content)
    ? resp.content
        .map((block) => (typeof block === "string" ? block : block.text ?? ""))
        .join("")
    : resp.content;

  const json = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  let result;

  try {
    result = JSON.parse(json);
  } catch (error) {
    throw new Error("Ollama returned invalid module JSON", { cause: error });
  }

  const expectedTypes = [
    "concepts",
    "video",
    "mcq",
    "test",
    "project",
  ];

  if (
    !Array.isArray(result.modules) ||
    !expectedTypes.every((type) =>
      result.modules.some((module) => String(module?.type || "").toLowerCase() === type)
    )
  ) {
    throw new Error("Ollama returned an invalid set of modules");
  }

  return normalizeGeneratedModules(result.modules, topic, nodeTitle);
}
// Example
// const graph = await generateNodes("JavaScript");

// console.log(graph);
