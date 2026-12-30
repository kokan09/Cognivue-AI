/**
 * Cross-Domain Serendipity Model (CDSM) — Configurable Engineering Parameters.
 *
 * Proposed Cognivue framework parameters decoupled from KMM, TCDM, and CCWM.
 * Weights are normalized to sum to 1.0 over core scoring dimensions.
 */

export const SCORING_WEIGHTS = {
    relevance: 0.2,
    graphBridge: 0.22,
    semanticConnection: 0.28,
    domainNovelty: 0.18,
    exposureNovelty: 0.12,
};

export const TRAVERSAL_LIMITS = {
    maxDepth: 3,
    maxCandidatesPerSource: 40,
    maxFinalRecommendations: 12,
    maxPathsReturned: 1,
    maxGraphNeighborsPerNode: 12,
};

export const SEMANTIC_THRESHOLDS = {
    // Reject unrelated noise (prevents random cross-domain pairings)
    minSemanticSimilarity: 0.08,
    // Sweet-spot similarity for cross-domain surprise (too high in same domain = redundant)
    sweetSpotLow: 0.15,
    sweetSpotHigh: 0.78,
    // Minimum shared conceptual terms for a semantic-only candidate
    minSharedTerms: 1,
    // Max terms exposed as bridge evidence
    maxSharedTerms: 6,
};

export const DOMAIN_DISTANCE_VALUES = {
    same: 0.05,
    nearby: 0.45,
    cross_domain: 0.78,
    distant: 1.0,
};

// Supported KG relationship types for bridge traversal
export const SUPPORTED_EDGE_TYPES = new Set([
    "prerequisite",
    "PREREQUISITE_OF",
    "REQUIRES",
    "RELATED_TO",
    "SIMILAR_TO",
    "TAUGHT_BY",
    "TESTS",
    "PART_OF",
    "EXPLAINS",
    "DEPENDS_ON",
    "EXAMPLE_OF",
]);

// Exposure novelty decay (reduces novelty score for concepts the learner already visited repeatedly)
export const EXPOSURE_PENALTY = {
    perVisit: 0.18,
    maxPenalty: 0.85,
    knownOrDismissedPenalty: 1.0,
};

// Classification thresholds (0..100 overall score + domain relation + evidence)
export const CLASSIFICATION_THRESHOLDS = {
    distantMinScore: 42,
    crossDomainMinScore: 36,
    nearbyMinScore: 30,
    minEvidenceQualityForCore: "low",
};

// Domain hierarchy grouping for distance estimation
export const DOMAIN_FAMILIES = {
    programming_language: "software_engineering",
    web_development: "software_engineering",
    core_cs: "cs_foundations",
    advanced_cs: "cs_systems_ai",
    other_technical: "applied_tech",
    non_technical: "interdisciplinary",
};

// Common English & generic curriculum stopwords excluded from TF-IDF concept vectors
export const STOPWORDS = new Set([
    "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for", "of", "with", "by",
    "from", "as", "is", "was", "are", "were", "be", "been", "being", "have", "has", "had",
    "do", "does", "did", "will", "would", "could", "should", "may", "might", "must", "shall",
    "can", "this", "that", "these", "those", "it", "its", "into", "about", "how", "what",
    "why", "when", "where", "which", "who", "whom", "use", "used", "using", "used", "such",
    "also", "more", "most", "other", "than", "then", "only", "both", "each", "over", "between",
    "through", "during", "before", "after", "above", "below", "under", "again", "further",
    "understand", "understanding", "learn", "learning", "concepts", "concept", "basics",
    "basic", "introduction", "intro", "overview", "fundamentals", "fundamental", "advanced",
    "intermediate", "beginner", "explain", "explains", "covering", "covers", "including",
    "types", "different", "various", "common", "important", "key", "main", "core", "well",
    "based", "related", "work", "works", "working", "make", "makes", "making", "build",
    "building", "create", "creating", "implement", "implementation", "provide", "provides",
    "system", "systems", "data", "code", "programming", "software", "computer", "science",
]);

export const OLLAMA_EXPLANATION_TIMEOUT_MS = 12000;
