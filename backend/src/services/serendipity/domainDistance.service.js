import { heuristicFallbackClassify, CATEGORY_LABELS } from "../ai/topicClassifier.js";
import { DOMAIN_DISTANCE_VALUES, DOMAIN_FAMILIES } from "./serendipity.config.js";

function normalizeTopicKey(topic) {
    return String(topic ?? "").trim().toLowerCase();
}

/**
 * Derives a topic's domain transparently from existing KnowledgeGraph metadata
 * without mutating the graph document or inventing silent arbitrary labels.
 */
export function resolveGraphDomain(graph) {
    const rawCategory =
        (typeof graph?.category === "string" && graph.category.trim()) ||
        (typeof graph?.classification?.category === "string" && graph.classification.category.trim()) ||
        "";

    if (rawCategory && rawCategory !== "other_technical") {
        const domain = rawCategory.toLowerCase();
        return {
            domain,
            domainLabel:
                graph?.categoryLabel ||
                CATEGORY_LABELS[domain] ||
                domain.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()),
            family: DOMAIN_FAMILIES[domain] || "applied_tech",
            source: graph?.category ? "knowledge_graph" : "classification_metadata",
        };
    }

    const rootTopic = String(graph?.rootTopic || "").trim();
    if (!rootTopic) {
        return {
            domain: "unknown",
            domainLabel: "Unknown Domain",
            family: "unknown",
            source: "missing",
        };
    }

    const lower = rootTopic.toLowerCase();

    // Specialized topic-level sub-domain hints to avoid collapsing distinct subjects into "other_technical"
    const subDomainPatterns = [
        { regex: /\b(blockchain|crypto|web3|solidity|distributed ledger)\b/, domain: "blockchain", label: "Blockchain & Distributed Systems", family: "cs_systems_ai" },
        { regex: /\b(dbms|database|sql|mongodb|mongoose|postgres|mysql|nosql|redis)\b/, domain: "databases", label: "Database Systems", family: "cs_data" },
        { regex: /\b(network|networking|tcp|udp|http|socket|dns)\b/, domain: "networking", label: "Computer Networks", family: "cs_systems_ai" },
        { regex: /\b(operating system|os|monolithic|kernel|process scheduling)\b/, domain: "operating_systems", label: "Operating Systems", family: "cs_foundations" },
        { regex: /\b(theory of computation|automata|turing|compiler|formal language)\b/, domain: "theory_cs", label: "Theory of Computation", family: "cs_theory" },
        { regex: /\b(machine learning|deep learning|neural network|ai|artificial intelligence|nlp|llm)\b/, domain: "ai_ml", label: "Artificial Intelligence & ML", family: "cs_systems_ai" },
        { regex: /\b(ethical hacking|cybersecurity|security|cryptography|pentest)\b/, domain: "cybersecurity", label: "Cybersecurity", family: "cs_systems_ai" },
        { regex: /\b(data structure|algorithm|dsa|graph theory|dynamic programming)\b/, domain: "algorithms", label: "Algorithms & Data Structures", family: "cs_theory" },
    ];

    for (const pattern of subDomainPatterns) {
        if (pattern.regex.test(lower)) {
            return {
                domain: pattern.domain,
                domainLabel: pattern.label,
                family: pattern.family,
                source: "derived_from_root_topic",
            };
        }
    }

    const inferred = heuristicFallbackClassify(rootTopic, graph?.mode || "general");
    const inferredDomain = inferred.category || "other_technical";
    return {
        domain: inferredDomain,
        domainLabel: inferred.categoryLabel || CATEGORY_LABELS[inferredDomain] || "Technical Subject",
        family: DOMAIN_FAMILIES[inferredDomain] || "applied_tech",
        source: "derived_from_classifier",
    };
}

/**
 * Computes hierarchical domain distance between two resolved domains.
 * Same topic => same (0.05)
 * Same domain label, different topic => nearby (0.45)
 * Different domain, same family => cross_domain (0.78)
 * Different domain AND different family => distant (1.0)
 */
export function computeDomainDistance(sourceInfo, targetInfo) {
    const srcTopic = normalizeTopicKey(sourceInfo?.topicKey);
    const tgtTopic = normalizeTopicKey(targetInfo?.topicKey);

    if (srcTopic && tgtTopic && srcTopic === tgtTopic) {
        return { relation: "same", distance: DOMAIN_DISTANCE_VALUES.same };
    }

    const srcDomain = String(sourceInfo?.domain || "unknown").toLowerCase();
    const tgtDomain = String(targetInfo?.domain || "unknown").toLowerCase();
    const srcFamily = String(sourceInfo?.family || "unknown").toLowerCase();
    const tgtFamily = String(targetInfo?.family || "unknown").toLowerCase();

    if (srcDomain === "unknown" || tgtDomain === "unknown") {
        return { relation: "cross_domain", distance: DOMAIN_DISTANCE_VALUES.cross_domain };
    }

    if (srcDomain === tgtDomain) {
        return { relation: "nearby", distance: DOMAIN_DISTANCE_VALUES.nearby };
    }

    if (srcFamily === tgtFamily) {
        return { relation: "cross_domain", distance: DOMAIN_DISTANCE_VALUES.cross_domain };
    }

    return { relation: "distant", distance: DOMAIN_DISTANCE_VALUES.distant };
}
