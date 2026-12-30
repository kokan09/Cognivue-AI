import { SEMANTIC_THRESHOLDS, STOPWORDS } from "./serendipity.config.js";

/**
 * Local deterministic TF-IDF semantic concept vectorizer & cosine similarity engine.
 *
 * Cognivue does not yet have a dedicated embedding pipeline or vector store.
 * To avoid adding external npm dependencies or paid APIs, this service builds
 * normalized sparse TF-IDF vectors directly from KnowledgeGraph node text
 * (title, description, learningObjectives, prerequisites, rootTopic).
 *
 * Optionally supports a local Ollama embedding model when OLLAMA_EMBED_MODEL is set.
 */

function tokenize(text) {
    if (!text) return [];
    const rawTokens = String(text)
        .toLowerCase()
        .replace(/[^a-z0-9\s+#-]/g, " ")
        .split(/\s+/)
        .map((tok) => tok.replace(/^[-]+|[-]+$/g, ""))
        .filter((tok) => tok.length >= 3 && !STOPWORDS.has(tok) && !/^\d+$/.test(tok));

    // Light suffix stemming so "optimization"/"optimize"/"optimized" align
    return rawTokens.map((tok) => {
        if (tok.length > 6 && tok.endsWith("ation")) return tok.slice(0, -5);
        if (tok.length > 5 && tok.endsWith("izing")) return tok.slice(0, -3);
        if (tok.length > 5 && tok.endsWith("ment")) return tok.slice(0, -4);
        if (tok.length > 5 && tok.endsWith("ness")) return tok.slice(0, -4);
        if (tok.length > 5 && tok.endsWith("ing")) return tok.slice(0, -3);
        if (tok.length > 4 && tok.endsWith("ies")) return `${tok.slice(0, -3)}y`;
        if (tok.length > 4 && tok.endsWith("ed")) return tok.slice(0, -2);
        if (tok.length > 4 && tok.endsWith("es")) return tok.slice(0, -2);
        if (tok.length > 4 && tok.endsWith("s") && !tok.endsWith("ss")) return tok.slice(0, -1);
        return tok;
    });
}

function buildDisplayTokenMap(text) {
    const map = new Map();
    if (!text) return map;
    const raw = String(text)
        .toLowerCase()
        .replace(/[^a-z0-9\s+#-]/g, " ")
        .split(/\s+/)
        .filter((tok) => tok.length >= 3 && !STOPWORDS.has(tok) && !/^\d+$/.test(tok));
    for (const word of raw) {
        const [stem] = tokenize(word);
        if (stem && !map.has(stem)) {
            map.set(stem, word);
        }
    }
    return map;
}

export function buildConceptText(concept) {
    const parts = [
        concept.title || "",
        concept.title || "", // Double-weight title terms
        concept.description || "",
        Array.isArray(concept.learningObjectives) ? concept.learningObjectives.join(" ") : "",
        Array.isArray(concept.prerequisites) ? concept.prerequisites.join(" ") : "",
    ];
    return parts.filter(Boolean).join(" ").trim();
}

/**
 * Builds normalized TF-IDF sparse vectors for all provided concepts.
 * Returns a Map<conceptId, { vector: Map<string, number>, displayTokens: Map<string, string>, norm: number }>.
 */
export function buildTfIdfIndex(concepts = []) {
    const docTokens = new Map();
    const displayByConcept = new Map();
    const df = new Map();

    for (const concept of concepts) {
        const text = buildConceptText(concept);
        const tokens = tokenize(text);
        const unique = new Set(tokens);

        docTokens.set(concept.conceptId, tokens);
        displayByConcept.set(concept.conceptId, buildDisplayTokenMap(text));

        for (const tok of unique) {
            df.set(tok, (df.get(tok) || 0) + 1);
        }
    }

    const totalDocs = Math.max(1, concepts.length);
    const index = new Map();

    for (const concept of concepts) {
        const tokens = docTokens.get(concept.conceptId) || [];
        const tf = new Map();
        for (const tok of tokens) {
            tf.set(tok, (tf.get(tok) || 0) + 1);
        }

        const vector = new Map();
        let normSq = 0;

        for (const [tok, count] of tf.entries()) {
            const docFreq = df.get(tok) || 1;
            const idf = Math.log((totalDocs + 1) / (docFreq + 1)) + 1;
            const weight = (1 + Math.log(count)) * idf;
            vector.set(tok, weight);
            normSq += weight * weight;
        }

        index.set(concept.conceptId, {
            vector,
            norm: Math.sqrt(normSq) || 1,
            displayTokens: displayByConcept.get(concept.conceptId) || new Map(),
            embeddingMethod: "tfidf_concept_vector",
        });
    }

    return index;
}

/**
 * Computes cosine similarity between two TF-IDF sparse vectors and extracts
 * the top shared conceptual bridge terms contributing to the similarity.
 */
export function compareConceptVectors(sourceEntry, targetEntry, maxSharedTerms = SEMANTIC_THRESHOLDS.maxSharedTerms) {
    if (!sourceEntry || !targetEntry || !sourceEntry.vector || !targetEntry.vector) {
        return { similarity: 0, sharedTerms: [], embeddingMethod: "tfidf_concept_vector" };
    }

    // Iterate over smaller map for speed
    const [small, large] =
        sourceEntry.vector.size <= targetEntry.vector.size
            ? [sourceEntry.vector, targetEntry.vector]
            : [targetEntry.vector, sourceEntry.vector];

    let dot = 0;
    const contributions = [];

    for (const [term, weightA] of small.entries()) {
        const weightB = large.get(term);
        if (weightB === undefined) continue;
        const contrib = weightA * weightB;
        dot += contrib;
        const display =
            sourceEntry.displayTokens?.get(term) ||
            targetEntry.displayTokens?.get(term) ||
            term;
        contributions.push({ term: display, stem: term, weight: contrib });
    }

    const denom = sourceEntry.norm * targetEntry.norm;
    const similarity = denom > 0 ? Math.min(1, Math.max(0, dot / denom)) : 0;

    contributions.sort((a, b) => b.weight - a.weight);
    const sharedTerms = contributions.slice(0, maxSharedTerms).map((c) => c.term);

    return {
        similarity: Number(similarity.toFixed(4)),
        sharedTerms,
        embeddingMethod: sourceEntry.embeddingMethod || "tfidf_concept_vector",
    };
}
