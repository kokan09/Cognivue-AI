import { ChatOllama } from "@langchain/ollama";
import { SystemMessage, HumanMessage } from "@langchain/core/messages";
import { z } from "zod";

export const SUBJECT_CATEGORIES = [
  "programming_language",
  "web_development",
  "core_cs",
  "advanced_cs",
  "other_technical",
  "non_technical",
];

export const CATEGORY_LABELS = {
  programming_language: "Programming Language",
  web_development: "Web Development",
  core_cs: "Core Computer Science",
  advanced_cs: "Advanced Computer Science",
  other_technical: "Technical / Engineering",
  non_technical: "Non-Technical",
};

const classificationSchema = z.object({
  category: z.enum([
    "programming_language",
    "web_development",
    "core_cs",
    "advanced_cs",
    "other_technical",
    "non_technical",
  ]),
  categoryLabel: z.string(),
  canonicalTopic: z.string(),
  isTechnical: z.boolean(),
  isAmbiguous: z.boolean(),
  clarificationHint: z.string(),
  isCodeHeavy: z.boolean(),
  recommendedTestStyle: z.enum(["coding", "problem_solving", "conceptual"]),
  isAcademicCoreSubject: z.boolean(),
  academicDiscipline: z.string(),
});

const ollamaModelName = process.env.OLLAMA_MODEL || "llama3.1:8b";

const classifierModel = new ChatOllama({
  model: ollamaModelName,
  temperature: 0,
  maxRetries: 1,
  keepAlive: "30m",
  numCtx: 1024,
  numPredict: 256,
});

/**
 * Basic input sanity check before invoking the LLM.
 * Rejects empty strings, single characters, or pure symbols/numbers.
 */
export function validateTopicInput(rawTopic) {
  if (typeof rawTopic !== "string") {
    return { valid: false, reason: "Please enter a valid subject or technical topic." };
  }
  const trimmed = rawTopic.trim();
  if (trimmed.length < 2) {
    return {
      valid: false,
      reason: "Topic is too short. Please enter a subject like 'Computer Networks', 'DBMS', or 'Python'.",
    };
  }
  if (trimmed.length > 140) {
    return {
      valid: false,
      reason: "Topic is too long. Please enter a concise subject, unit, or concept name.",
    };
  }
  if (!/[a-zA-Z]/.test(trimmed)) {
    return {
      valid: false,
      reason: "Please enter a recognizable Computer Science or technical topic name.",
    };
  }
  if (/^(asdf+|qwerty+|test+|xyz+|abc+|123+|hello|hi|help|nothing|none|null|undefined)$/i.test(trimmed)) {
    return {
      valid: false,
      reason: `"${trimmed}" does not appear to be a Computer Science or engineering topic. Try searching for a subject like "Operating Systems", "DBMS", "Python", or "Blockchain".`,
    };
  }
  return { valid: true, cleanTopic: trimmed };
}

export function heuristicFallbackClassify(topic, mode = "general") {
  const lower = topic.toLowerCase();

  if (/\b(python|java|c\+\+|cpp|javascript|typescript|rust|golang|go lang|c programming|kotlin|swift|ruby)\b/.test(lower) && !/\bjavascript framework|react|node\b/.test(lower)) {
    return {
      category: "programming_language",
      categoryLabel: "Programming Language",
      canonicalTopic: topic,
      isTechnical: true,
      isAmbiguous: false,
      clarificationHint: "",
      isCodeHeavy: true,
      recommendedTestStyle: "coding",
      isAcademicCoreSubject: false,
      academicDiscipline: "Computer Science",
    };
  }

  if (/\b(mern|react|node\.?js|express|next\.?js|angular|vue|rest api|graphql|html|css|web dev|frontend|backend)\b/.test(lower)) {
    return {
      category: "web_development",
      categoryLabel: "Web Development",
      canonicalTopic: topic,
      isTechnical: true,
      isAmbiguous: false,
      clarificationHint: "",
      isCodeHeavy: true,
      recommendedTestStyle: "coding",
      isAcademicCoreSubject: false,
      academicDiscipline: "Web Engineering",
    };
  }

  if (/\b(blockchain|distributed system|cloud computing|cybersecurity|cyber security|artificial intelligence|machine learning|deep learning|generative ai|llm|information retrieval|nlp|computer vision|big data|iot)\b/.test(lower)) {
    return {
      category: "advanced_cs",
      categoryLabel: "Advanced Computer Science",
      canonicalTopic: topic,
      isTechnical: true,
      isAmbiguous: false,
      clarificationHint: "",
      isCodeHeavy: /\b(machine learning|deep learning|generative ai)\b/.test(lower),
      recommendedTestStyle: "problem_solving",
      isAcademicCoreSubject: true,
      academicDiscipline: "Computer Engineering",
    };
  }

  if (/\b(computer network|dbms|database management|operating system|oop|object[- ]oriented|data structure|algorithm|dsa|theory of computation|toc|automata|compiler design|computer organization|computer architecture|coa|software engineering|computer graphics|microprocessor|digital logic)\b/.test(lower)) {
    const isCodeHeavy = /\b(oop|object[- ]oriented|data structure|algorithm|dsa)\b/.test(lower);
    return {
      category: "core_cs",
      categoryLabel: "Core Computer Science",
      canonicalTopic: topic,
      isTechnical: true,
      isAmbiguous: false,
      clarificationHint: "",
      isCodeHeavy,
      recommendedTestStyle: isCodeHeavy ? "coding" : "problem_solving",
      isAcademicCoreSubject: true,
      academicDiscipline: "Computer Engineering",
    };
  }

  return {
    category: "other_technical",
    categoryLabel: mode === "academic" ? "Engineering / Academic Subject" : "Technical Subject",
    canonicalTopic: topic,
    isTechnical: true,
    isAmbiguous: false,
    clarificationHint: "",
    isCodeHeavy: false,
    recommendedTestStyle: "conceptual",
    isAcademicCoreSubject: mode === "academic",
    academicDiscipline: "Computer Science & Engineering",
  };
}

/**
 * Classifies a searched topic into a CS/Engineering domain using Ollama structured output,
 * with a deterministic fallback if the LLM call fails.
 */
export async function classifyTopic(rawTopic, options = {}) {
  const { mode = "general", scope = "subject" } = options;
  const check = validateTopicInput(rawTopic);
  if (!check.valid) {
    const err = new Error(check.reason);
    err.statusCode = 400;
    err.code = "INVALID_TOPIC";
    throw err;
  }

  const cleanTopic = check.cleanTopic;

  try {
    const structured = classifierModel.withStructuredOutput(classificationSchema);
    const result = await structured.invoke([
      new SystemMessage(`You are an expert Computer Science & Engineering curriculum classifier.
Classify the user's searched topic into one of these exact categories:
- "programming_language": Programming languages (Python, Java, C, C++, JavaScript, Rust, Go, etc.)
- "web_development": Web frameworks & stacks (MERN Stack, React, Node.js, Express, REST APIs, Next.js, etc.)
- "core_cs": Core undergraduate CS / Engineering subjects (Computer Networks, DBMS, Operating Systems, Object-Oriented Programming, Data Structures and Algorithms, Theory of Computation, Compiler Design, Computer Organization and Architecture, Software Engineering, Computer Graphics, etc.)
- "advanced_cs": Advanced CS topics (Blockchain Technology, Distributed Systems, Cloud Computing, Cybersecurity, Artificial Intelligence, Machine Learning, Deep Learning, Generative AI, Information Retrieval, etc.)
- "other_technical": Any other valid technical, math, electronics, engineering, science, business, management, or academic subject not listed above (e.g., Supply Chain Management, Operations Research, Discrete Mathematics, Embedded Systems, Economics — provide a clear specific categoryLabel).
- "non_technical": Only random gibberish, single words with no educational meaning, pure entertainment/celebrity gossip, or recipes (set isTechnical=false and provide a helpful clarificationHint).

Rules:
- Be accurate about whether the topic is code-heavy (isCodeHeavy=true for Python/Java/React/OOP/DSA, false for pure theory like TOC/CN/COA).
- Set recommendedTestStyle to "coding" for programming/web/OOP/DSA, "problem_solving" for DBMS/CN/OS/TOC/Compiler/COA/ML, or "conceptual" for purely descriptive topics.
- If mode is "academic", consider university engineering syllabi (such as Mumbai University Computer Engineering).`),
      new HumanMessage(`Topic: "${cleanTopic}"\nLearning mode: ${mode}\nScope: ${scope}`),
    ]);

    if (!result || !result.isTechnical || result.category === "non_technical") {
      const hint =
        result?.clarificationHint?.trim() ||
        `"${cleanTopic}" does not appear to be a Computer Science or technical subject. Please search for a programming, CS, or engineering topic.`;
      const err = new Error(hint);
      err.statusCode = 400;
      err.code = "NON_TECHNICAL_TOPIC";
      throw err;
    }

    if (result.isAmbiguous && result.clarificationHint) {
      // Allow known short abbreviations like OS, CN, DBMS, TOC, COA, OOP, DSA, AI, ML
      const knownAcronym = /^(os|cn|dbms|toc|coa|oop|dsa|ai|ml|dl|nlp|iot|mern|sql|http|tcp)$/i.test(cleanTopic);
      if (!knownAcronym && cleanTopic.split(/\s+/).length === 1 && cleanTopic.length <= 3) {
        const err = new Error(result.clarificationHint);
        err.statusCode = 400;
        err.code = "AMBIGUOUS_TOPIC";
        throw err;
      }
    }

    return {
      ...result,
      categoryLabel: result.categoryLabel || CATEGORY_LABELS[result.category] || "Technical Subject",
      canonicalTopic: result.canonicalTopic?.trim() || cleanTopic,
    };
  } catch (error) {
    if (error?.statusCode === 400) {
      throw error;
    }
    console.warn("Topic classification fallback triggered:", error?.message || error);
    return heuristicFallbackClassify(cleanTopic, mode);
  }
}
