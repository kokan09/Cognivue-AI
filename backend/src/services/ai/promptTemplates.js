import { resolveSyntaxContext } from "./syntaxResolver.js";

const CATEGORY_GRAPH_GUIDANCE = {
  programming_language: `Focus on language foundations, type system & memory/execution model, control flow & functions, object/module abstractions, error handling, standard library, concurrency/async, and testing/tooling.`,
  web_development: `Focus on architecture, core building blocks, state/data flow, routing/APIs, authentication/security, persistence/integration, performance, and deployment.`,
  core_cs: `Focus on formal foundations, layered/system architectures, core algorithms & protocols, internal mechanisms, trade-offs, and analysis/problem-solving techniques.
Examples of strong academic structuring:
- Computer Networks: Network Fundamentals, Network Models (OSI, TCP/IP, Encapsulation), Data Link Layer, Network Layer (IPv4/IPv6, Subnetting, Routing, ARP/ICMP), Transport Layer (TCP, UDP, Flow & Congestion Control), Application Layer, Network Security.
- DBMS: Database Fundamentals, Relational Model, SQL, Database Normalization (Functional Dependencies, 1NF, 2NF, 3NF, BCNF, Lossless Decomposition), Transactions (ACID, States, Serializability, Conflict Serializability), Concurrency Control, Recovery.
- Operating Systems: OS Overview, Process Management & Scheduling, Process Synchronization & Deadlocks, Memory Management & Virtual Memory, File Systems, I/O & Disk Scheduling.
- OOP: OOP Fundamentals, Classes & Objects, Encapsulation, Inheritance, Polymorphism, Abstraction, Composition/Aggregation & Design.
- Theory of Computation: Formal Languages & Finite Automata (DFA/NFA), Regular Expressions & Pumping Lemma, Context-Free Grammars & Pushdown Automata, Turing Machines, Decidability & Complexity.
- Compiler Design: Lexical Analysis, Syntax Analysis (LL/LR Parsing), Semantic Analysis, Intermediate Code Generation, Code Optimization, Code Generation.
- Computer Organization & Architecture: Digital Logic & Data Representation, CPU & Instruction Cycle, Microprogrammed vs Hardwired Control, Pipelining, Memory Hierarchy & Cache, I/O Organization.`,
  advanced_cs: `Focus on mathematical/cryptographic/distributed foundations, system architecture, core algorithms/models/consensus, implementation frameworks, security/limitations, and real-world applications.`,
  other_technical: `Structure the subject from foundational principles and terminology through core mechanisms, analytical methods, system design, and practical applications.`,
};

function getScopeGuidance(mode, scope) {
  if (mode !== "academic") {
    return `Learning Mode: General Technical Mastery.
Scope: ${scope}.
Organize into clear, progressive technical concepts.`;
  }

  const scopeMap = {
    subject: `Scope: Complete University Subject (e.g., Mumbai University Computer Engineering curriculum style).
- Level 1 nodes should represent major Academic Modules / Units of the subject (5 to 7 modules).
- Level 2 nodes under each Level 1 node should represent the specific Chapters / Core Concepts within that unit (2 to 4 per unit).
- Do NOT invent fake official Mumbai University module numbers (e.g. do not write "MU Module 3.2" unless verified). Use clean conceptual titles.`,
    unit: `Scope: Individual Academic Unit / Module.
- Level 1 nodes should represent the major Chapters / Topics inside this unit (4 to 6).
- Level 2 nodes should represent specific Sub-Concepts, Theorems, Algorithms, or Mechanisms inside each chapter (2 to 4 per chapter).`,
    chapter: `Scope: Individual Chapter.
- Level 1 nodes should represent the key Concepts / Mechanisms in this chapter (4 to 6).
- Level 2 nodes should represent specific Sub-Topics, Variants, or Worked Problem Types (2 to 4 per concept).`,
    concept: `Scope: Deep Concept Breakdown.
- Level 1 nodes should represent the Core Aspects (Definition & Intuition, Formal Rules/Mechanics, Algorithms/Protocols, Edge Cases & Applications) (4 to 5).
- Level 2 nodes should represent focused Sub-Concepts (2 to 3 per aspect).`,
  };

  return `Learning Mode: Academic / University Engineering Mode.
${scopeMap[scope] || scopeMap.subject}`;
}

export function buildGraphPrompt(topic, classification, options = {}) {
  const { mode = "general", scope = "subject", retryErrors = [] } = options;
  const category = classification?.category || "other_technical";
  const domainGuidance =
    CATEGORY_GRAPH_GUIDANCE[category] || CATEGORY_GRAPH_GUIDANCE.other_technical;
  const scopeGuidance = getScopeGuidance(mode, scope);

  const retryBlock =
    Array.isArray(retryErrors) && retryErrors.length > 0
      ? `\nPREVIOUS ATTEMPT FAILED VALIDATION. FIX ALL OF THESE ISSUES:\n- ${retryErrors.join("\n- ")}\n`
      : "";

  const systemPrompt = `You are an expert Computer Science & Engineering curriculum architect.
Your task is to generate a COMPLETE, accurate, domain-specific 3-tier learning Knowledge Graph for the given subject.

DETECTED DOMAIN: ${classification?.categoryLabel || category}
DOMAIN GUIDANCE:
${domainGuidance}

${scopeGuidance}

STRICT STRUCTURAL & QUALITY RULES:
1. Create EXACTLY ONE root node (level: 0, parentId: null, prerequisites: []). Its title must match "${topic}".
2. NODE COUNT (balanced for clarity and completeness):
   - Create 5 to 6 Level 1 major concepts (parentId = root id, level = 1).
   - Under EVERY Level 1 node, create 2 to 3 distinct, domain-specific Level 2 sub-concepts (parentId = that Level 1 node's id, level = 2).
   - Target roughly 15 to 24 total nodes. Do NOT dump all sub-concepts under one parent.
   - NEVER repeat variations of the same hook/concept or invent filler nodes.
3. Spread Level 2 sub-concepts evenly across ALL Level 1 parents (do NOT attach more than 4 children to any single Level 1 node).
4. Use short, stable kebab-case IDs (e.g., "root", "network-layer", "subnetting"). Every ID and concept title must be unique (no semantic duplicates).
5. NEVER use generic filler titles like "<Topic> Fundamentals", "<Topic> Patterns & Usage", or "<Topic> Best Practices" as sub-concepts when real subject-specific concepts exist.
6. Prerequisites must form a valid DAG (Directed Acyclic Graph):
   - Only reference existing non-root node IDs.
   - NO circular dependencies.
   - Every prerequisite in a node's "prerequisites" array must also appear as an edge { from: prereqId, to: nodeId, relationship: "prerequisite" }.
   - Order concepts logically from foundational to advanced.
7. Descriptions must be 1–2 concise sentences explaining what the learner will understand.${retryBlock}`;

  const humanPrompt = `Generate a complete 3-tier Knowledge Graph for: "${topic}"`;

  return { systemPrompt, humanPrompt };
}

export function buildModulePrompt(topic, nodeTitle, classification, options = {}) {
  const { mode = "general", scope = "subject" } = options;
  const category = classification?.category || "other_technical";
  const isCodeHeavy = Boolean(classification?.isCodeHeavy);
  const testStyle = classification?.recommendedTestStyle || (isCodeHeavy ? "coding" : "problem_solving");

  const testGuidance =
    testStyle === "coding"
      ? `- test: Coding & Debugging Challenge. Provide a realistic buggy code snippet in "buggyCode", the exact fixed code in "correctSolution", 3 hints, and a 4-option verification quiz.`
      : testStyle === "problem_solving"
        ? `- test: Analytical / Problem-Solving Challenge tailored to ${topic} (e.g., SQL query/normalization fix for DBMS, subnetting/protocol trace for CN, CPU scheduling/deadlock trace for OS, grammar/automata transition fix for TOC, instruction/cache calculation for COA, Solidity/consensus trace for Blockchain). Put the flawed/incomplete problem, expression, query, or scenario in "buggyCode" and the exact worked solution/query/answer in "correctSolution", plus 3 hints and a 4-option verification quiz. Do NOT force unrelated Python/JS code if the concept is theoretical.`
        : `- test: Conceptual & Scenario Analysis Challenge. Put a flawed technical statement, architecture, or scenario in "buggyCode" and the corrected technical formulation in "correctSolution", plus 3 hints and a 4-option verification quiz.`;

  const projectGuidance = isCodeHeavy
    ? `- project: Practical implementation activity ("activityType": "coding"). Provide "taskGoal" and 4 concrete build milestones in "requirements".`
    : `- project: Practical academic/engineering activity tailored to ${topic} ("activityType": "academic") — such as designing a normalized schema, simulating a network topology, tracing an OS scheduling algorithm, constructing a DFA/CFG, or building a small contract/prototype. Provide "taskGoal" and 4 concrete actionable milestones in "requirements".`;

  const codeSnippetRule = isCodeHeavy
    ? `a complete, well-commented runnable code example demonstrating ${nodeTitle}`
    : `a relevant code, SQL, pseudocode, or formal notation snippet ONLY if directly applicable to ${nodeTitle}; otherwise empty string ""`;

  const systemPrompt = `You are an expert Computer Science educator creating structured learning materials.
Return ONE valid JSON object with a "modules" array containing EXACTLY these 5 module types: "concepts", "video", "mcq", "test", "project".
Every module must have: "type", "title", "description", "content".

Context:
- Subject: ${topic} (${classification?.categoryLabel || category})
- Concept: ${nodeTitle}
- Mode: ${mode} (${scope})

Content fields (use these exact keys):
1. concepts:
   - "overview": 3 comprehensive paragraphs explaining what ${nodeTitle} is, how it works internally, and why it matters.
   - "simpleExplanation": 2-3 sentences explaining the intuition in plain, beginner-friendly language.
   - "detailedSections": array of 3 objects { "heading", "body" } covering core mechanics, practical/academic depth, and edge cases.
   - "realWorldExamples": array of 2 concrete real-world examples.
   - "technicalExamples": array of 2 technical/engineering examples.
   - "terminology": array of 3-4 objects { "term", "definition" }.
   - "keyPoints": 5-6 concise takeaway strings.
   - "commonPitfalls": 3 common mistakes or misconceptions and how to avoid them.
   - "diagram": optional clean ASCII diagram illustrating the concept (or "" if not needed).
   - "mathExample": optional worked mathematical/formula example if applicable (or "" if not applicable).
   - "codeSnippet": ${codeSnippetRule}.
2. video:
   - "videoTitle": descriptive educational video title for ${nodeTitle}
   - "videoUrl": "" (NEVER invent a YouTube URL)
   - "searchQueries": array of 2-3 specific YouTube search queries to find high-quality lectures/tutorials on "${nodeTitle}" in "${topic}" (e.g. "${topic} ${nodeTitle} gate lecture", "${nodeTitle} explained computer science")
   - "duration": estimated duration string (e.g. "12 mins")
   - "keyTakeaways": 3 key learning points to watch for
3. mcq:
   - "questions": EXACTLY 5 objects with unique "id" ("q1".."q5"), "question", "options" (4 strings), "correctIndex" (0-3), "explanation", "difficulty" ("easy", "medium", or "hard"). All 5 must test "${nodeTitle}" accurately.
4. ${testGuidance}
   Fields: "challengeType", "instruction", "buggyCode", "correctSolution", "hints" (3 strings), "quizPrompt", "quizOptions" (4 strings), "correctOptionIndex" (0-3), "quizExplanation".
5. ${projectGuidance}
   Fields: "activityType" ("coding" or "academic"), "taskGoal", "requirements" (4 concrete strings).

Ensure all JSON strings are properly escaped. Return ONLY the JSON object.`;

  const humanPrompt = `Subject: ${topic}\nConcept: ${nodeTitle}`;

  return { systemPrompt, humanPrompt };
}

/**
 * Smaller, focused prompt builder for bounded parallel module generation.
 * group: "theory_video" | "mcq" | "test_project"
 */
export function buildModuleGroupPrompt(group, topic, nodeTitle, classification, options = {}) {
  const { mode = "general", scope = "subject" } = options;
  const category = classification?.category || "other_technical";
  const isCodeHeavy = Boolean(classification?.isCodeHeavy);
  const testStyle =
    classification?.recommendedTestStyle || (isCodeHeavy ? "coding" : "problem_solving");

  const header = `You are an expert Computer Science educator.
Subject: ${topic} (${classification?.categoryLabel || category})
Concept: ${nodeTitle}
Mode: ${mode} (${scope})
Return ONLY a valid JSON object with a "modules" array.`;

  if (group === "theory_video") {
    const codeSnippetRule = isCodeHeavy
      ? `a complete, well-commented runnable code example demonstrating ${nodeTitle}`
      : `a relevant code, SQL, pseudocode, or formal notation snippet ONLY if directly applicable to ${nodeTitle}; otherwise ""`;

    return {
      systemPrompt: `${header}
Generate EXACTLY 2 modules in "modules": "concepts" and "video". Each has "type", "title", "description", "content".
1. type="concepts":
   - overview (2-3 clear paragraphs explaining what ${nodeTitle} is, how it works internally, and why it matters)
   - simpleExplanation (2 sentences in plain beginner-friendly language)
   - detailedSections (3 objects { heading, body })
   - realWorldExamples (2 strings)
   - technicalExamples (2 strings)
   - terminology (3 objects { term, definition })
   - keyPoints (5 strings)
   - commonPitfalls (3 strings)
   - diagram (optional ASCII diagram or "")
   - mathExample (optional worked math example or "")
   - codeSnippet (${codeSnippetRule})
2. type="video":
   - videoTitle (educational title)
   - videoUrl ("")
   - searchQueries (3 specific YouTube search queries for "${nodeTitle}" in "${topic}", e.g. "${nodeTitle} ${topic} lecture explained")
   - duration (e.g. "12 mins")
   - keyTakeaways (3 strings)`,
      humanPrompt: `Subject: ${topic}\nConcept: ${nodeTitle}`,
    };
  }

  if (group === "mcq") {
    return {
      systemPrompt: `${header}
Generate EXACTLY 1 module in "modules" with type="mcq", "title", "description", "content".
content.questions: EXACTLY 5 objects with:
- id: "q1".."q5"
- question: clear question testing "${nodeTitle}"
- options: array of 4 strings
- correctIndex: zero-based integer 0..3
- explanation: concise explanation of why the answer is right
- difficulty: "easy" | "medium" | "hard" (include a mix)`,
      humanPrompt: `Subject: ${topic}\nConcept: ${nodeTitle}`,
    };
  }

  const testGuidance =
    testStyle === "coding"
      ? `Coding & Debugging Challenge: realistic buggy code in "buggyCode", exact fixed code in "correctSolution"`
      : `Analytical / Problem-Solving Challenge for ${topic}: flawed/incomplete problem, SQL/normalization, subnetting, scheduling, or scenario in "buggyCode" and worked solution in "correctSolution"`;

  const projectGuidance = isCodeHeavy
    ? `activityType="coding" with "taskGoal" and 4 concrete build milestones in "requirements"`
    : `activityType="academic" with "taskGoal" and 4 concrete practical/lab/design milestones in "requirements"`;

  return {
    systemPrompt: `${header}
Generate EXACTLY 2 modules in "modules": "test" and "project". Each has "type", "title", "description", "content".
1. type="test" (${testGuidance}):
   - challengeType, instruction, buggyCode, correctSolution, hints (3 strings), quizPrompt, quizOptions (4 strings), correctOptionIndex (0..3), quizExplanation
2. type="project" (${projectGuidance}):
   - activityType, taskGoal, requirements (4 strings)`,
    humanPrompt: `Subject: ${topic}\nConcept: ${nodeTitle}`,
  };
}

/**
 * Single-module prompt builder for independent, progressive module loading
 * (M01 Theory -> M03 MCQs -> M04 Syntax/Formal Representation -> M05 Project).
 */
export function buildSingleModulePrompt(moduleType, topic, nodeTitle, classification, options = {}) {
  const { mode = "general", scope = "subject" } = options;
  const category = classification?.category || "other_technical";
  const isCodeHeavy = Boolean(classification?.isCodeHeavy);
  const syntaxCtx = resolveSyntaxContext(topic, nodeTitle, category);

  const header = `You are an expert Computer Science educator.
Subject: ${topic} (${classification?.categoryLabel || category})
Concept: ${nodeTitle}
Mode: ${mode} (${scope})
Preferred Syntax / Notation: ${syntaxCtx.language} (${syntaxCtx.guidance})
Return ONLY a valid JSON object with a single "module" object (type, title, description, content).`;

  if (moduleType === "concepts") {
    return {
      systemPrompt: `${header}
Return JSON {"module":{"type":"concepts","title":"...","description":"...","content":{
  "simpleExplanation":"2 plain sentences explaining intuition",
  "overview":"2 concise paragraphs: definition, why it matters, how it works",
  "detailedSections":[{"heading":"...","body":"2 clear sentences"}],
  "terminology":[{"term":"...","definition":"1 sentence"}],
  "realWorldExamples":["short example 1","short example 2"],
  "keyPoints":["4-5 crisp takeaways"],
  "commonPitfalls":["2 common mistakes"],
  "codeSnippet":"${syntaxCtx.isFormalNotation ? `short ${syntaxCtx.language} snippet or empty string` : `short commented ${syntaxCtx.language} snippet`}"
}}}
Keep every field concise, accurate, and high-signal. Include 2 detailedSections and 3 terminology items.`,
      humanPrompt: `Subject: ${topic}\nConcept: ${nodeTitle}`,
    };
  }

  if (moduleType === "mcq") {
    return {
      systemPrompt: `${header}
Return JSON {"module":{"type":"mcq","title":"...","description":"...","content":{"questions":[
  {"id":"q1","question":"...","options":["A","B","C","D"],"correctIndex":0,"explanation":"1 short sentence","difficulty":"easy"}
]}}}
Generate EXACTLY 5 accurate questions ("q1".."q5") mixing easy, medium, and hard. Keep explanations to 1 sentence.`,
      humanPrompt: `Subject: ${topic}\nConcept: ${nodeTitle}`,
    };
  }

  if (moduleType === "test") {
    return {
      systemPrompt: `${header}
${syntaxCtx.guidance}
Return JSON {"module":{"type":"test","title":"...","description":"...","content":{
  "syntaxLanguage":"${syntaxCtx.language}",
  "challengeType":"${syntaxCtx.language} Challenge",
  "instruction":"1-2 sentences describing the task",
  "buggyCode":"short flawed snippet or problem",
  "correctSolution":"exact fixed snippet or worked solution",
  "hints":["hint 1","hint 2"],
  "quizPrompt":"short verification question",
  "quizOptions":["A","B","C","D"],
  "correctOptionIndex":0,
  "quizExplanation":"1 short sentence"
}}}`,
      humanPrompt: `Subject: ${topic}\nConcept: ${nodeTitle}`,
    };
  }

  return {
    systemPrompt: `${header}
Return JSON {"module":{"type":"project","title":"...","description":"...","content":{
  "activityType":"${isCodeHeavy ? "coding" : "academic"}",
  "taskGoal":"1-2 sentence practical goal",
  "toolsRequired":["tool 1","tool 2"],
  "requirements":["milestone 1","milestone 2","milestone 3","milestone 4"],
  "expectedOutput":"1 sentence expected deliverable"
}}}`,
    humanPrompt: `Subject: ${topic}\nConcept: ${nodeTitle}`,
  };
}

