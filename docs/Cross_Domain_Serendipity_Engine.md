# Cross-Domain Serendipity Engine (CDSM)

> **Status:** Implemented (MVP with deterministic local TF-IDF concept vectors, multi-hop Knowledge Graph bridge traversal, configurable scoring, grounded explanation templates + optional Ollama LLM validation, feedback persistence, and Insights dashboard integration).

## 1. Introduction
The **Cross-Domain Serendipity Engine** extends Cognivue with the ability to discover unexpected, conceptually meaningful relationships between distant knowledge domains. Rather than recommending random unrelated topics or repeating same-domain prerequisites, it identifies an understandable conceptual bridge supported by Knowledge Graph paths and/or shared semantic terminology.

## 2. Problem Statement
Standard learning recommenders optimize for immediate relevance and similarity, which often traps learners inside a single topic silo. Conversely, pure random exploration creates irrelevant noise. Learners benefit from **serendipitous** discoveries that are both **unexpected** (cross-domain / distant) and **meaningful** (grounded in real conceptual bridges).

## 3. Objective
Implement a Cognivue-specific **Cross-Domain Serendipity Model (CDSM)** that:
- Reuses existing Knowledge Graphs, behavioral analytics, KMM mastery, and Curiosity Decay Modeling outputs.
- Combines graph-based multi-hop bridge discovery with semantic vector similarity.
- Computes transparent, normalized, backend-authoritative scores.
- Explains every discovery with retrieved evidence without inventing graph edges.
- Never modifies existing Knowledge Graphs or rebuilds prior Cognivue objectives.

## 4. Research Background
Established methods informing CDSM:
1. **Baumann & Schönfeld (2022)**, *Supporting Serendipitous Recommendations With Knowledge Graphs* (`https://ceur-ws.org/Vol-3178/CIRCLE_2022_paper_06.pdf`) — Motivates typed multi-hop graph traversal to surface unexpected connections linked through understandable intermediate concepts.
2. **Jin et al. (2024)**, *Cross-domain recommender system with embedding- and mapping-based knowledge correlation* (`https://doi.org/10.1016/j.knosys.2024.112514`) — Motivates pairing semantic vector correlation with cross-domain mapping rather than relying on either signal alone.
3. **Explainable KG Recommendations (MDPI Data, 2022, 7(7), 94)** (`https://www.mdpi.com/2306-5729/7/7/94`) — Motivates grounding explanations strictly in retrieved graph paths and explicit evidence.

**Distinction:** The CDSM scoring formula, weights, domain-family mapping, and classifications are a *proposed Cognivue engineering framework*, not a published universal algorithm.

## 5. Existing Cognivue Architecture Reused
- **KnowledgeGraph** (`backend/src/models/KnowledgeGraph.js`): Nodes, descriptions, learning objectives, prerequisites, `parentId`, and `edges[]`.
- **topicClassifier** (`backend/src/services/ai/topicClassifier.js`): Reused `heuristicFallbackClassify` and `CATEGORY_LABELS` when older graphs omit `category`.
- **BehaviorEvent** (`backend/src/models/BehaviorEvent.model.js`): Visit counts for exposure novelty decay and seed concept selection.
- **ConceptMastery** (`backend/src/models/ConceptMastery.model.js`): Optional prerequisite accessibility check (missing mastery stays `null`, never `0`).
- **CuriosityState** (`backend/src/models/CuriosityState.model.js`): Optional source-concept curiosity relevance signal (missing curiosity uses neutral `0.5` baseline).
- **Authentication** (`backend/src/middleware/auth.middleware.js`): `verifyToken`, scoping all records strictly to `req.user._id`.
- **Local Ollama** (`@langchain/ollama`): Optional human-readable explanation generation with strict grounding validation and deterministic fallback.

## 6. Proposed CDSM Framework Pipeline
```text
Learner Context (optional, fail-safe)
      ↓
Seed Concept Identification (recent / curious / cold-start diverse concepts)
      ↓
Cross-Domain Candidate Generation (Graph BFS + TF-IDF Vector Index)
      ↓
Domain Distance & Novelty Analysis
      ↓
Candidate Relevance & Quality Scoring (rejection guards for low similarity)
      ↓
Explainable Serendipity Ranking & Deduplication
      ↓
Grounded Explanation Generation (template fallback + optional Ollama)
      ↓
Cross-Domain Discovery Interface (Insights dashboard)
```

## 7. System Architecture & Files
### Backend
- `src/models/SerendipityDiscovery.model.js`
- `src/models/SerendipityFeedback.model.js`
- `src/services/serendipity/serendipity.config.js`
- `src/services/serendipity/domainDistance.service.js`
- `src/services/serendipity/graphBridge.service.js`
- `src/services/serendipity/semanticDiscovery.service.js`
- `src/services/serendipity/serendipityScoring.service.js`
- `src/services/serendipity/discoveryExplanation.service.js`
- `src/services/serendipity/serendipity.service.js`
- `src/controllers/serendipity.controller.js`
- `src/routes/serendipity.route.js`
- `src/services/serendipity/serendipity.test.js`

### Frontend
- `src/service/serendipityService.js`
- `src/hooks/useSerendipity.js`
- `src/components/CrossDomainDiscovery.jsx`
- `src/components/DiscoveryCard.jsx`
- `src/components/ConceptBridgeView.jsx`
- `src/styles/serendipity.css`

## 8. Candidate Generation
### A. Graph-Based (`graphBridge.service.js`)
- Bounded BFS traversal (`maxDepth: 3`, `maxCandidatesPerSource: 40`, `maxGraphNeighborsPerNode: 12`).
- Uses actual `edges[]` matching supported types (`prerequisite`, `RELATED_TO`, `REQUIRES`, `SIMILAR_TO`, `PART_OF`, etc.), `parentId` hierarchy, explicit cross-graph `prerequisites` title matches, and exact-title cross-graph bridges.
- Never writes synthetic edges back to `KnowledgeGraph`.

### B. Semantic-Based (`semanticDiscovery.service.js`)
- **Note:** Cognivue had no pre-existing embedding pipeline or vector store. To satisfy the zero-new-packages and no-paid-APIs constraints, this implementation builds **local deterministic sparse TF-IDF concept vectors** over each node's title (double-weighted), description, learning objectives, and prerequisites, with light stemming and stopword filtering.
- Computes cosine similarity and extracts the top contributing **shared conceptual terms** as interpretable bridge evidence.
- Marks results clearly with `embeddingMethod: "tfidf_concept_vector"`.

## 9. Domain Distance Calculation (`domainDistance.service.js`)
Resolves each graph's domain from `KnowledgeGraph.category` → `classification.category` → topic-level sub-domain rules → `heuristicFallbackClassify(rootTopic)`.
- `same` (0.05): same topic
- `nearby` (0.45): same domain, different topic
- `cross_domain` (0.78): different domain, same family
- `distant` (1.0): different domain and different family

## 10. Serendipity Scoring Formula (`serendipityScoring.service.js`)
Normalized weights (`SCORING_WEIGHTS`, sum = 1.0):
- `semanticConnection`: 0.28
- `graphBridge`: 0.22
- `relevance`: 0.20
- `domainNovelty`: 0.18
- `exposureNovelty`: 0.12

Key safeguards:
- Rejects candidates with `semanticSimilarity < 0.08` and no graph path.
- Dampens same-domain scores (`× 0.55`) and prevents same-domain classification as cross-domain or distant.
- Missing curiosity uses neutral `0.5` relevance (never `0`).
- Missing mastery keeps `accessibility: null` (never `0`).
- Dismissed/known targets receive maximum exposure penalty and are excluded from future recommendations.

## 11. Discovery Classifications
- `NEARBY_CONNECTION`
- `CROSS_DOMAIN_CONNECTION`
- `DISTANT_CONNECTION`
- `INSUFFICIENT_EVIDENCE`

Each discovery also records `evidenceQuality` (`none`, `low`, `medium`, `high`).

## 12. Explanation Generation (`discoveryExplanation.service.js`)
- Deterministic evidence-based template fallback is always available.
- Optional local Ollama explanation (`?useOllama=true`) passes only minimal concept/path/term metadata.
- `validateGroundedExplanation()` rejects LLM output asserting a verified/direct graph edge when `connectionType === "semantic_candidate"` and no graph path exists.

## 13. API Documentation
All routes are mounted under `/api/serendipity` and require `verifyToken`.
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/serendipity/recommendations` | Personalized discoveries (`?limit=12&useOllama=false`) |
| `GET` | `/api/serendipity/concept/:conceptId` | Discoveries for a specific `topicKey::nodeId` |
| `GET` | `/api/serendipity/discovery/:discoveryId` | Fetch a single discovery owned by `req.user._id` |
| `GET` | `/api/serendipity/history` | Learner's discovery history (`?status=&limit=`) |
| `POST` | `/api/serendipity/feedback` | Save action (`useful`, `not_useful`, `explored`, `saved`, `known`, `dismissed`) |

## 14. Testing & Validation
Executed with `node --test`:
- **CDSM:** 18/18 tests passed (`serendipity.test.js`).
- **TCDM (Curiosity Decay):** 20/20 tests passed (`curiosity.test.js`).
- **CCWM (Collective Curiosity):** 23/23 tests passed (`collectiveCuriosity.test.js`).
- **KMM (Mastery):** 22/22 tests passed (`mastery.math.test.js`, `behaviour.service.test.js`, `mastery.integration.test.js`).
- **Total:** **83/83 passed, 0 failed**.

## 15. Limitations & Planned Future Improvements
- **TF-IDF vs Dense Embeddings:** Current vectors are lexical TF-IDF vectors, which capture shared terminology well but may miss pure synonyms without lexical overlap. Future work: add optional local Ollama dense embeddings (`nomic-embed-text`) persisted in MongoDB.
- **Offline vs User-Study Serendipity:** Automated scores and offline tests serve as engineering proxies. True serendipity requires longitudinal learner studies evaluating surprise, usefulness, and comprehension gains.
- **Cross-Graph Edge Sparsity:** Existing MongoDB graphs primarily store intra-topic `prerequisite` edges; cross-domain bridges currently rely heavily on exact-title matches and TF-IDF semantic candidates.
- **Interactive Graph Canvas:** Current `ConceptBridgeView` uses a clean monochrome HTML/CSS node chain. Future work can link directly into the main `KnowledgeGraphView` canvas when approved.

## 16. References
1. Baumann, J., & Schönfeld, M. (2022). *Supporting Serendipitous Recommendations With Knowledge Graphs*. CEUR Workshop Proceedings, Vol-3178. https://ceur-ws.org/Vol-3178/CIRCLE_2022_paper_06.pdf
2. Jin, et al. (2024). *Cross-domain recommender system with embedding- and mapping-based knowledge correlation*. Knowledge-Based Systems. https://doi.org/10.1016/j.knosys.2024.112514
3. MDPI Data (2022), 7(7), 94 — Explainable knowledge graph recommendation research. https://www.mdpi.com/2306-5729/7/7/94
