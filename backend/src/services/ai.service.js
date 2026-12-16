import { ChatOllama } from "@langchain/ollama";
import {
  SystemMessage,
  HumanMessage,
} from "@langchain/core/messages";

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

export async function generateNodes(topic) {
  console.log("In ollama AI is Running");

  const resp = await ollamaModel.invoke([
    new SystemMessage(`
    You are an expert curriculum designer and knowledge graph generator.

    Your  task is to take a learning topic and generate a structured
    learning graph containing the main topic, its subtopics, and
    the prerequisite relationships between them.

    Rules:
    1. Start with the main topic as the root node.
    2. Break the topic into meaningful learning topics.
    3. Each topic can have subtopics.
    4. Do not generate unnecessary or unrelated topics.
    5. Arrange topics from beginner to advanced.
    6. Identify prerequisite relationships.
    7. Every node must have a unique id.
    8. Return ONLY valid JSON.
    9. Do not include markdown, explanations, or code fences.

    Return JSON in this exact format:

    {
    "rootTopic": "string",
    "nodes": [
        {
        "id": "string",
        "title": "string",
        "description": "string",
        "level": 0,
        "parentId": null,
        "prerequisites": []
        }
    ],
    "edges": [
        {
        "from": "string",
        "to": "string",
        "relationship": "prerequisite"
        }
    ]
    }

    The root node must have:
    - level: 0
    - parentId: null
    - prerequisites: []

All other nodes must have a parentId.
`),

    new HumanMessage(`
      Generate a learning graph for the following topic:

      ${topic}
`),
  ]);


  const content = Array.isArray(resp.content)
    ? resp.content
        .map((block) => (typeof block === "string" ? block : block.text ?? ""))
        .join("")
    : resp.content;

  const json = content
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  let graph;

  try {
    graph = JSON.parse(json);
  } catch (error) {
    throw new Error("Ollama returned invalid knowledge graph JSON", {
      cause: error,
    });
  }

  if (
    !graph ||
    typeof graph !== "object" ||
    typeof graph.rootTopic !== "string" ||
    !Array.isArray(graph.nodes) ||
    !Array.isArray(graph.edges)
  ) {
    throw new Error("Ollama returned an invalid knowledge graph structure");
  }

  return graph;
}
export async function generateNodeModules(topic, nodeTitle) {
  const resp = await ollamaModuleModel.invoke([
    new SystemMessage(`Generate concise, accurate learning materials. Return one JSON object with a "modules" array containing exactly these six module types: concepts, video, code-examples, mcq, test, project. Every module has type, title, description, content.

Content fields:
- concepts: overview, keyPoints (3 strings), codeSnippet
- video: videoTitle, videoUrl (empty string), duration, keyTakeaways (3 strings)
- code-examples: examples (one object with title and code)
- mcq: questions (2 objects with id, question, options (4 strings), correctIndex (zero-based number), explanation)
- test: challengeType, instruction, buggyCode, correctSolution, hints (2 strings), quizPrompt, quizOptions (4 strings), correctOptionIndex (zero-based number), quizExplanation
- project: taskGoal, requirements (3 strings)

Keep prose short and code examples under 8 lines. Ensure all JSON strings are correctly escaped. Do not include markdown or text outside the JSON. Never invent a video URL.`),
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
    "code-examples",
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

  return result.modules;
}
// Example
// const graph = await generateNodes("JavaScript");

// console.log(graph);
