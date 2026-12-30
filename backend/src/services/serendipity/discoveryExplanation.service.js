import { ChatOllama } from "@langchain/ollama";
import { SystemMessage, HumanMessage } from "@langchain/core/messages";
import { OLLAMA_EXPLANATION_TIMEOUT_MS } from "./serendipity.config.js";

/**
 * Builds a deterministic, evidence-grounded explanation when Ollama is unavailable,
 * times out, or produces an ungrounded claim.
 */
export function buildTemplateExplanation({
    source,
    target,
    connectionType,
    graphPath = [],
    sharedTerms = [],
    domainRelation,
    prerequisiteGap = [],
}) {
    const srcTitle = source?.title || source?.nodeId || "your current concept";
    const tgtTitle = target?.title || target?.nodeId || "this concept";
    const srcDomain = source?.domainLabel || source?.topic || "its domain";
    const tgtDomain = target?.domainLabel || target?.topic || "another domain";

    const parts = [];
    if (domainRelation === "distant") {
        parts.push(
            `While studying ${srcTitle} (${srcDomain}), ${tgtTitle} in ${tgtDomain} offers a contrasting perspective from a distant domain.`
        );
    } else if (domainRelation === "cross_domain") {
        parts.push(
            `${srcTitle} (${srcDomain}) connects across domains to ${tgtTitle} (${tgtDomain}).`
        );
    } else {
        parts.push(`${srcTitle} relates closely to ${tgtTitle} (${tgtDomain}).`);
    }

    if (Array.isArray(graphPath) && graphPath.length > 0) {
        const chain = [
            graphPath[0].fromTitle || srcTitle,
            ...graphPath.map((step) => step.toTitle || step.toConceptId),
        ];
        parts.push(
            `It is linked through a verified Knowledge Graph path: ${chain.join(" → ")}.`
        );
    } else if (sharedTerms.length > 0) {
        parts.push(
            `This is a semantic candidate based on shared conceptual terms (${sharedTerms.slice(0, 4).join(", ")}) — no direct Knowledge Graph edge has been verified yet.`
        );
    } else {
        parts.push(
            "This connection is surfaced as a semantic candidate for cross-domain exploration."
        );
    }

    if (Array.isArray(prerequisiteGap) && prerequisiteGap.length > 0) {
        parts.push(
            `Note: you may want to review ${prerequisiteGap.slice(0, 2).join(" and ")} first to bridge the prerequisite gap.`
        );
    }

    return parts.join(" ");
}

/**
 * Verifies that an LLM-generated explanation does not fabricate graph relationships
 * when no verified graph path exists, and stays grounded in known concepts.
 */
export function validateGroundedExplanation(text, { graphPath = [], connectionType }) {
    if (!text || typeof text !== "string") return false;
    const trimmed = text.trim();
    if (trimmed.length < 25 || trimmed.length > 900) return false;

    const hasGraphPath = Array.isArray(graphPath) && graphPath.length > 0;
    if (!hasGraphPath && connectionType === "semantic_candidate") {
        // Reject claims asserting a verified/direct graph edge when none exists
        const falseGraphClaim = /\b(verified graph edge|direct graph edge|explicitly linked in the knowledge graph|connected via a \d+-step path|direct prerequisite in the graph)\b/i;
        if (falseGraphClaim.test(trimmed)) return false;
    }

    return true;
}

/**
 * Generates a human-readable explanation grounded strictly in retrieved Knowledge Graph
 * evidence and semantic terms. Falls back cleanly to deterministic template output
 * whenever Ollama fails, times out, or fails grounding validation.
 */
export async function generateDiscoveryExplanation(payload, options = {}) {
    const fallback = buildTemplateExplanation(payload);
    if (!options.useOllama) {
        return { explanation: fallback, explanationSource: "template_fallback" };
    }

    const baseUrl = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
    const model = process.env.OLLAMA_MODEL || "llama3.1:8b";

    try {
        const llm =
            options.llmClient ||
            new ChatOllama({
                baseUrl,
                model,
                temperature: 0.2,
                maxRetries: 0,
                numCtx: 2048,
                numPredict: 180,
            });

        const pathSummary =
            Array.isArray(payload.graphPath) && payload.graphPath.length > 0
                ? payload.graphPath
                      .map((s) => `${s.fromTitle} -[${s.relationship}]-> ${s.toTitle}`)
                      .join("; ")
                : "NONE (semantic candidate only — do NOT claim a verified graph edge exists)";

        const systemMsg = new SystemMessage(
            "You are Cognivue's Cross-Domain Serendipity explainer. Write 2-3 concise, clear sentences explaining why the target concept offers a helpful new perspective relative to the source concept. Use ONLY the provided evidence. Never invent graph edges, relationships, or numeric scores. If no graph path exists, describe it as a semantic connection."
        );

        const humanMsg = new HumanMessage(
            `Source: ${payload.source?.title} (${payload.source?.domainLabel})
Target: ${payload.target?.title} (${payload.target?.domainLabel})
Connection Type: ${payload.connectionType}
Verified Graph Path: ${pathSummary}
Shared Terms: ${(payload.sharedTerms || []).slice(0, 5).join(", ") || "none"}
Prerequisite Gap: ${(payload.prerequisiteGap || []).slice(0, 3).join(", ") || "none"}`
        );

        const response = await Promise.race([
            llm.invoke([systemMsg, humanMsg]),
            new Promise((_, reject) =>
                setTimeout(() => reject(new Error("Ollama explanation timeout")), OLLAMA_EXPLANATION_TIMEOUT_MS)
            ),
        ]);

        const candidateText = typeof response?.content === "string" ? response.content.trim() : "";
        if (validateGroundedExplanation(candidateText, payload)) {
            return { explanation: candidateText, explanationSource: "ollama_grounded" };
        }
        return { explanation: fallback, explanationSource: "template_fallback" };
    } catch {
        return { explanation: fallback, explanationSource: "template_fallback" };
    }
}
