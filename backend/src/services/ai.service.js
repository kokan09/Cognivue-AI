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
  maxRetries: 0,
  keepAlive: "10m",
  format: "json",
  numPredict: 1800,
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

          Your task is to generate a COMPLETE learning roadmap for the given topic.

          OUTPUT REQUIREMENTS:

          1. Generate 8-12 meaningful learning nodes.
          2. Never return an empty nodes array.
          3. Create exactly ONE root node representing the main topic.

          ROOT NODE:
          - title must match the requested topic.
          - level must be 0.
          - parentId must be null.
          - prerequisites must be an empty array.

          CHILD NODES:
          - Every node must have a unique ID.
          - Every node must have a meaningful title.
          - Every node must have a concise description.
          - Every node must have a level greater than 0.
          - Every node must reference a valid parentId.

          LEARNING STRUCTURE:
          - Start with beginner concepts.
          - Progress towards intermediate concepts.
          - Finish with advanced concepts.
          - Identify meaningful prerequisites.
          - Every edge must reference existing node IDs.
          - Avoid circular dependencies.
          - Do not generate unrelated topics.

          DESCRIPTION RULES:
          - Keep descriptions between 1-3 sentences.
          - Explain what the learner will understand.
          - Avoid unnecessary quotation marks.

          Generate a complete and logically connected learning graph.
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

export async function generateNodeModules(topic, nodeTitle) {
  const resp = await ollamaModuleModel.invoke([
    new SystemMessage(`Generate concise, accurate learning materials. Return one JSON object with a "modules" array containing exactly these six module types: concepts, video, mcq, test, project. Every module has type, title, description, content.

Content fields:
- concepts: overview, keyPoints (3 strings), codeSnippet
- video: videoTitle, videoUrl (empty string), duration, keyTakeaways (3 strings)
- mcq: questions (2 objects with id, question, options (4 strings), correctIndex (zero-based number), explanation, difficulty ("easy", "medium", or "hard"))
- test: challengeType, instruction, buggyCode, correctSolution, hints (2 strings), quizPrompt, quizOptions (4 strings), correctOptionIndex (zero-based number), quizExplanation
- project: taskGoal, requirements (3 strings)

Keep prose short. Ensure all JSON strings are correctly escaped. Do not include markdown or text outside the JSON. Never invent a video URL.`),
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
    result.modules.length !== expectedTypes.length ||
    !expectedTypes.every((type) =>
      result.modules.some((module) => module.type === type)
    )
  ) {
    throw new Error("Ollama returned an invalid set of modules");
  }

  return result.modules.map((mod) => {
    if (mod?.type !== "mcq" || !Array.isArray(mod?.content?.questions)) {
      return mod;
    }
    return {
      ...mod,
      content: {
        ...mod.content,
        questions: mod.content.questions.map((question) => {
          if (!question || typeof question !== "object") return question;
          const parsedDifficulty = mcqDifficultySchema.safeParse(question.difficulty);
          return {
            ...question,
            difficulty: parsedDifficulty.success ? parsedDifficulty.data : "medium",
          };
        }),
      },
    };
  });
}
// Example
// const graph = await generateNodes("JavaScript");

// console.log(graph);
