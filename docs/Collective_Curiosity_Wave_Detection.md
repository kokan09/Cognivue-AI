# Collective Curiosity Wave Detection (CCWD) in Cognivue

**Proposed Framework:** Collective Curiosity Wave Model (**CCWM**)  
**System:** Cognivue (MERN + Local Ollama AI Personalized Learning Platform)  
**Scope:** Population-level, privacy-preserving temporal trend and burst detection over Knowledge Graph concepts.

---

## 1. Introduction

Personalized learning platforms traditionally optimize for a single learner's trajectory—measuring individual reading time, assessment accuracy, or interest decay. While individual metrics explain *what one learner knows or revisits*, they cannot answer population-level questions such as:

- *Which concepts are suddenly attracting widespread independent exploration across the learner cohort?*
- *Is a rise in activity caused by genuine collective curiosity, or merely platform user growth or a single hyper-active learner?*
- *Which connected concepts in the Knowledge Graph are rising simultaneously?*

**Collective Curiosity Wave Detection (CCWD)** addresses this gap by aggregating anonymized behavioral events across Cognivue's learner population, normalizing interest against active platform size, comparing current activity against robust historical baselines, and classifying collective temporal dynamics into five wave states (`EMERGING`, `ACCELERATING`, `PEAK`, `STABILIZING`, `DECLINING`).

Importantly, CCWD is **strictly decoupled** from Cognivue's existing **Curiosity Decay Modeling (CDM / TCDM)** and **Knowledge Mastery Modeling (KMM_Final_V2)**. Rather than averaging individual curiosity scores, CCWD independently aggregates unique learner participation per concept and time bucket.

---

## 2. Problem Statement

Conventional learning analytics dashboards rely on raw event counts or simple popularity rankings. These suffer from four structural limitations:

1. **Event-volume distortion:** One learner generating 100 searches or page views can inflate a concept's count as much as 100 independent learners.
2. **Population-growth confounding:** If Cognivue's total active users double, raw visits to every concept double even when relative interest is completely flat.
3. **Popularity vs. emergence confusion:** Historically popular core topics (e.g., JavaScript basics or SQL fundamentals) dominate leaderboards even when they exhibit zero new growth.
4. **Transient spike sensitivity:** Unsmoothed day-to-day fluctuations trigger false "trending" alerts from isolated single-day spikes.

Furthermore, surfacing collective trends in educational systems carries inherent **privacy risks** when learner counts per concept-period are small.

---

## 3. Objectives

**Primary Objective:** Analyze aggregated, anonymized topic and concept activity across Cognivue's learner population to detect emerging knowledge trends and unusual growth patterns while preserving learner privacy.

**Sub-Objectives:**
1. Reuse existing `BehaviorEvent` records without introducing duplicate tracking pipelines or inventing event types.
2. Deduplicate learners within each `(concept, timeBucket)` so unique learner count $U(c,t)$ drives interest metrics rather than raw event volume.
3. Normalize concept interest by the eligible active population $A(t)$ to remain invariant to overall platform growth.
4. Build robust median/MAD historical baselines and apply EWMA smoothing to suppress transient single-period noise.
5. Detect unusual growth and classify five wave states (`EMERGING`, `ACCELERATING`, `PEAK`, `STABILIZING`, `DECLINING`) alongside honest guard states (`STEADY`, `INSUFFICIENT_DATA`, `SUPPRESSED`).
6. Identify related Knowledge Graph concepts exhibiting **temporal co-growth** (without claiming causal influence).
7. Enforce privacy-preserving aggregation and minimum cohort suppression across database schemas and authenticated API responses.
8. Expose an accessible, theme-aware dashboard section inside Cognivue's existing `/insights` page.

---

## 4. Research Background

### 4.1 Methodological Evaluation for Cognivue's Scale

| Method | Role in CCWD | Rationale |
|---|---|---|
| **Population-normalized unique-learner share** | **Adopted** | Prevents raw event inflation and platform-growth bias; exact match for `BehaviorEvent` + MongoDB. |
| **Median & MAD / Modified Z-score** (Iglewicz & Hoaglin, 1993) | **Adopted** | High breakdown point (~50%), resists skewed baselines and prior outliers; fast and interpretable for small/medium educational series. |
| **EWMA smoothing** (Roberts, 1959) | **Adopted** | Low-cost recursive smoothing ($\alpha = 0.4$) that dampens single-day jitter while remaining sensitive to persistent shifts. |
| **Kleinberg's Burst Detection** (Kleinberg, 2002) | **Conceptually adapted (not full Viterbi automaton)** | Full infinite-state automaton assumes dense continuous inter-arrival streams and sensitive transition penalties unsuitable for sparse pilot cohorts; adapted into a bounded multi-factor burst score combining anomaly, growth, and persistence. |
| **Entity-linked trend tracking** (Marrone, 2019) | **Conceptually adapted** | Cognivue already maps activity to canonical Knowledge Graph node IDs (`topicKey::nodeId`), enabling disambiguated concept tracking and neighbor co-growth detection without external NLP entity linking. |
| **Anonymization threshold selection** (Takaki et al., 2022) | **Adopted** | Guides Cognivue's configurable minimum cohort suppression (`MIN_COHORT_SIZE = 5`, `MIN_ACTIVE_POPULATION = 5`) balancing privacy and utility. |
| **Differential Privacy** (Liu et al., 2025) | **Evaluated, NOT implemented yet** | Adding calibrated Laplace/Gaussian noise at small cohort sizes ($A(t) < 50$) severely degrades MAD/EWMA burst signal-to-noise ratio. Documented as future scope for larger deployments. |

### 4.2 Established Methods vs. Proposed Cognivue Framework
- **Established:** Population normalization, Median/MAD, Modified Z-score (`0.6745`), EWMA, Kleinberg's burst conceptualization, entity-linked concept graphs, and minimum cohort suppression.
- **Proposed (CCWM):** The Cognivue-specific integration of CDM's 33-event taxonomy (discounting mandatory assessments), unique-learner weighted bucketing, bounded MAD=0 fallback, multi-factor burst scoring, five-state wave transition machine with post-peak stabilization handling, and Knowledge Graph co-growth linkage.

---

## 5. Proposed Methodology (CCWM)

1. **Event Selection (Zero Duplication):** Reuses the existing read-only `EVENT_CLASSIFICATION` map from `backend/src/services/curiosity/curiosity.config.js` covering all 33 `BehaviorEvent` types.
   - **Exploratory** (`search`, `revisit`, `save`, `topic_switch`, `video_select`, `code_copy`, `back_to_search`): category weight `1.0`.
   - **Engagement** (`video_watch_summary`, `video_end`, `module_view` ≥ 5s, `scroll_depth`, `concept_open`, `concept_close` ≥ 15s, `module_switch`, `topic_open`, video playback events): category weight `0.55`.
   - **Assessment** (`project_step`, `mcq_answer`, `test_attempt`, `hint_toggle`, `solution_reveal`): category weight `0.2` (discounted so mandatory quizzes never dominate collective curiosity).
   - **Disengagement / Neutral**: weight `0.0` (do not contribute to curiosity interest; valid user events still establish eligible active population $A(t)$).
2. **Time Bucketing:** Supports **weekly** (ISO-8601 week `YYYY-Www`, default) and **daily** (UTC day `YYYY-MM-DD`) buckets within a configurable 90-day lookback window (`WINDOWS_DAYS = { short: 7, medium: 30, long: 90 }`).
3. **Unique Learner Deduplication:** Within each `(conceptId, timeBucket)`, learner IDs are deduplicated strictly in memory via `Set` objects and **never persisted** in collective collections. One learner generating 100 events contributes **1** to $U(c,t)$ and at most 1 unit per event category.
4. **Cohort Privacy Gate:** If `activePopulation < MIN_ACTIVE_POPULATION` (default `5`), `activePopulation <= 0`, or `uniqueLearners < MIN_COHORT_SIZE` (default `5`), the bucket is flagged `suppressed: true` and all counts/ratios are stored as `null`.
5. **Chronological Ordering:** Out-of-order events are bucketed by resolved event timestamp (`clientTs`, falling back to `createdAt`) and sorted chronologically prior to baseline/EWMA computation.
6. **Historical Baseline:** Computed strictly over prior unsuppressed observations (excluding the latest bucket). Requires at least `MIN_BASELINE_BUCKETS = 3` observations.
7. **Temporal Smoothing & Anomaly Scoring:** Computes EWMA, relative growth rate, directional streaks (ignoring tiny sub-noise jitter $\le 0.25$ percentage points), and Modified Z-score with bounded `MAD = 0` fallback.
8. **Wave Classification & Transition History:** Assigns one wave state, updates `peakAt` / `detectedAt`, and appends deduplicated state transitions keyed by `${toState}:${bucket}`.
9. **Related-Concept Co-Growth:** Scans existing `KnowledgeGraph` edges (`prerequisite`, `PREREQUISITE_OF`, `PART_OF`, `RELATED_TO`, `EXPLAINS`, `DEPENDS_ON`, `EXAMPLE_OF`, `REQUIRES`, `SIMILAR_TO`), `node.prerequisites`, and sibling nodes sharing the same `parentId`. Reports temporal co-growth, never causation.

---

## 6. Mathematical Formulation

All constants below match `backend/src/services/collective-curiosity/collective.config.js` verbatim.

### 6.1 Population-Normalized Concept Interest
$$R(c, t) = \frac{\min\bigl(U(c, t), A(t)\bigr)}{A(t)} \times 100$$
Returns `null` safely if $A(t) \le 0$ or the cohort is suppressed.

### 6.2 Weighted Population Interest (Diagnostic Summary)
$$W(c, t) = 1.0 \cdot U_{\text{exp}}(c, t) + 0.55 \cdot U_{\text{eng}}(c, t) + 0.20 \cdot U_{\text{asm}}(c, t)$$
where each $U_{\text{cat}}$ counts **distinct learners** emitting at least one qualifying event in that category during bucket $t$.

### 6.3 Historical Baseline & MAD
For historical unsuppressed values $H = \{R_1, \dots, R_{k}\}$ ($k \ge 3$):
$$\tilde{R} = \operatorname{median}(H), \qquad \operatorname{MAD} = \operatorname{median}\bigl(|R_i - \tilde{R}|\bigr)$$

### 6.4 Relative Growth Rate
$$g(c, t) = \operatorname{clamp}\!\left(\frac{R - \tilde{R}}{\max(|\tilde{R}|, 1.0)},\ -10,\ 10\right)$$
where `GROWTH_BASELINE_FLOOR = 1.0` percentage point prevents division by zero on near-zero baselines.

### 6.5 Modified Z-Score (Iglewicz & Hoaglin, 1993)
$$Z_r = \begin{cases} 0 & \text{if } R = \tilde{R} \\ \operatorname{clamp}\!\left(\dfrac{0.6745 \cdot (R - \tilde{R})}{\operatorname{MAD}},\ -10,\ 10\right) & \text{if } \operatorname{MAD} > 0 \\ \operatorname{clamp}\!\left(\dfrac{0.6745 \cdot (R - \tilde{R})}{\max(0.25\,|\tilde{R}|,\ 1.0)},\ -10,\ 10\right) & \text{if } \operatorname{MAD} = 0 \end{cases}$$

### 6.6 Exponentially Weighted Moving Average (Roberts, 1959)
$$\operatorname{EWMA}(t) = \alpha R(t) + (1 - \alpha)\operatorname{EWMA}(t - 1), \qquad \alpha = 0.4$$
Missing/suppressed buckets carry forward the previous EWMA value without fabricating zeros.

### 6.7 Multi-Factor Burst Intensity (Kleinberg-Inspired Adaptation)
$$B = 100 \cdot \left(0.40 \cdot \operatorname{clamp}\!\left(\frac{Z_r^+}{4}, 0, 1\right) + 0.35 \cdot \operatorname{clamp}\!\left(\frac{g_{\text{raw}}^+}{1.5}, 0, 1\right) + 0.25 \cdot \operatorname{clamp}\!\left(\frac{s_{\uparrow}}{3}, 0, 1\right)\right)$$
where $Z_r^+ = \max(Z_r, 0)$, $g_{\text{raw}}^+ = \max(g_{\text{raw}}, 0)$, and $s_{\uparrow}$ is the consecutive upward EWMA streak (minimum step delta `epsilon = 0.25` percentage points).

A burst is flagged when $B \ge 45$ and ($Z_r \ge 1.8$ or $s_{\uparrow} \ge 2$). A single-period surge with $Z_r \ge 1.8$, $s_{\uparrow} \le 1$, and $g_{\text{raw}} \ge 0.35$ is marked `isIsolatedSpike = true`.

### 6.8 Confidence Estimation
$$\text{depthFactor} = 1 - e^{-k / 6.0}, \qquad \text{cohortFactor} = 1 - e^{-U / 20.0}$$
$$\text{confidence} = 0.55 \cdot \text{depthFactor} + 0.45 \cdot \text{cohortFactor}$$
Labels: `insufficient` ($k < 3$ or suppressed), `low` ($< 0.35$), `medium` ($< 0.65$), `high` ($\ge 0.65$).

---

## 7. System Architecture

```mermaid
flowchart LR
    A["Behavioral Learning Analytics (BehaviorEvent)"] --> B["Privacy-Preserving Aggregation (collective.aggregation.js)"]
    B --> C["Anonymized Buckets (CollectiveActivity Model)"]
    C --> D["Math & Anomaly Engine (collective.math.js + burstDetection.service.js)"]
    D --> E["Wave Classifier (waveClassifier.js)"]
    G["KnowledgeGraph (edges + prerequisites + parentId)"] --> E
    E --> F["Detected Waves (CuriosityWave Model)"]
    F --> H["Authenticated APIs (/api/collective-curiosity/*)"]
    H --> I["Insights Dashboard (CollectiveCuriosityOverview.jsx)"]
```

### Integration with Existing Cognivue Modules
- **Behavioral Learning Analytics:** Supplies the underlying `BehaviorEvent` stream; ingestion speed is unaffected because collective aggregation runs lazily on stale reads (`STALE_AFTER_MS = 15 min`).
- **Curiosity Decay Modeling (TCDM):** Operates independently at the *individual* level. CCWD reuses only the read-only `EVENT_CLASSIFICATION` taxonomy and never averages individual curiosity scores.
- **Knowledge Mastery Modeling (KMM):** Measures *competence/retention*, never curiosity. Mastery calculations remain untouched.
- **Cognitive Frontier Mapping:** Supplies the `KnowledgeGraph` structure used to identify related concepts experiencing simultaneous co-growth.

---

## 8. Database Design

### 8.1 `CollectiveActivity` (`backend/src/models/CollectiveActivity.model.js`)
- **Fields:** `conceptId`, `topicKey`, `topic`, `nodeId`, `nodeTitle`, `timeBucket`, `bucketType` (`daily|weekly`), `bucketStart`, `uniqueLearners` (nullable), `activePopulation` (nullable), `normalizedInterest` (nullable), `exploratoryActivity`, `engagementActivity`, `assessmentActivity`, `totalWeightedInterest`, `growthRate`, `smoothedActivity`, `baseline`, `baselineMad`, `anomalyScore`, `burstIntensity`, `suppressed`, `dataQuality` (`ok|suppressed|zero_population|sparse`).
- **No PII:** Zero `userId`, `sessionId`, or `email` fields.
- **Indexes:**
  - Unique: `{ topicKey: 1, nodeId: 1, bucketType: 1, timeBucket: 1 }`
  - Query: `{ bucketType: 1, bucketStart: -1 }`, `{ conceptId: 1, bucketType: 1, bucketStart: 1 }`.

### 8.2 `CuriosityWave` (`backend/src/models/CuriosityWave.model.js`)
- **Fields:** `conceptId`, `topicKey`, `topic`, `nodeId`, `nodeTitle`, `bucketType`, `waveState`, `previousState`, `intensity`, `currentInterest`, `smoothedActivity`, `baseline`, `baselineMad`, `anomalyScore`, `burstScore`, `growthRate`, `confidence`, `confidenceLabel`, `uniqueLearners`, `activePopulation`, `suppressed`, `isHistoricallyPopular`, `detectedAt`, `peakAt`, `lastBucket`, `lastUpdatedAt`, `reasons[]`, `relatedConcepts[]`, `history[]` (capped at `MAX_WAVE_HISTORY_ENTRIES = 60`).
- **Indexes:**
  - Unique: `{ conceptId: 1, bucketType: 1 }`
  - Query: `{ bucketType: 1, waveState: 1, intensity: -1 }`, `{ topicKey: 1, bucketType: 1, waveState: 1 }`.

---

## 9. Implementation Details

### Backend Files
- `backend/src/models/CollectiveActivity.model.js`
- `backend/src/models/CuriosityWave.model.js`
- `backend/src/services/collective-curiosity/collective.config.js`
- `backend/src/services/collective-curiosity/collective.math.js`
- `backend/src/services/collective-curiosity/collective.aggregation.js`
- `backend/src/services/collective-curiosity/burstDetection.service.js`
- `backend/src/services/collective-curiosity/waveClassifier.js`
- `backend/src/services/collective-curiosity/collectiveCuriosity.service.js`
- `backend/src/services/collective-curiosity/collectiveCuriosity.test.js`
- `backend/src/controllers/collectiveCuriosity.controller.js`
- `backend/src/routes/collectiveCuriosity.route.js`
- Mounted in `backend/src/app.js` at `/api/collective-curiosity`.

### API Endpoints (all protected by `verifyToken`)
- `GET /api/collective-curiosity/overview?bucketType=weekly&topic=`
- `GET /api/collective-curiosity/trending?bucketType=weekly&topic=&state=&limit=12`
- `GET /api/collective-curiosity/concept/:conceptId?bucketType=weekly`
- `GET /api/collective-curiosity/history?topic=&nodeId=&bucketType=weekly`
- `GET /api/collective-curiosity/related/:conceptId?bucketType=weekly`

### Frontend Files
- `frontend/my-app/src/service/collectiveCuriosityService.js`
- `frontend/my-app/src/hooks/useCollectiveCuriosity.js`
- `frontend/my-app/src/components/CollectiveCuriosityOverview.jsx`
- `frontend/my-app/src/components/EmergingTopics.jsx`
- `frontend/my-app/src/components/CuriosityWaveChart.jsx`
- `frontend/my-app/src/components/RelatedTopicWaves.jsx`
- `frontend/my-app/src/components/CollectiveWaveHistory.jsx`
- `frontend/my-app/src/styles/collectiveCuriosity.css`
- Mounted additively inside `frontend/my-app/src/pages/InsightsPage.jsx` below `<CuriosityOverview />`.

---

## 10. Wave Classification

| State | Primary Condition | Interpretation |
|---|---|---|
| **EMERGING** | `rawGrowthRate >= 0.35`, `Z_r >= 1.8`, `currentInterest >= 5%`, not an isolated daily spike | Significant unusual lift above historical baseline. |
| **ACCELERATING** | `upStreak >= 2`, `growthRate >= 0.20`, `momentum >= 0.08` | Sustained multi-period upward acceleration. |
| **PEAK** | Prior growth phase, near local max (`>= 90%` of raw or smoothed window peak), growth stalled/reversed | Local maximum after expansion phase. |
| **STABILIZING** | Prior wave state, cooled from peak (`<= 85%` raw peak) or flat momentum (`\|m\| <= 0.12`), still `>= 1.1x` baseline | Post-wave plateau above earlier baseline. |
| **DECLINING** | `downStreak >= 2`, and (`momentum <= -0.10` or `growthRate <= -0.20`) | Sustained downward trend across multiple buckets. |
| **STEADY** | Sufficient data & cohort, no unusual growth/decline (includes historically popular `baseline >= 25%` and isolated daily spikes) | Consistent baseline participation. |
| **INSUFFICIENT_DATA** | `< 3` prior baseline buckets | Cold-start concept; refuses to emit speculative waves. |
| **SUPPRESSED** | `uniqueLearners < 5` or `activePopulation < 5` | Hidden to protect small cohorts. |

---

## 11. Uniqueness and Research Contribution

Within Cognivue, CCWM contributes a practical, transparent integration of:
1. Population-level concept curiosity estimation distinct from individual CDM scores.
2. Unique-learner-based per-bucket aggregation resisting event-spam inflation.
3. Active-population normalization neutral to platform growth.
4. Robust median/MAD Modified Z-score anomaly detection with bounded `MAD = 0` fallback.
5. EWMA temporal smoothing and sub-noise streak gating.
6. Lightweight Kleinberg-inspired multi-factor burst detection tailored to small educational cohorts.
7. Knowledge Graph neighbor co-growth detection (explicitly non-causal).
8. Cohort-suppressed, zero-PII aggregate storage and API sanitization.
9. Clear separation between knowledge mastery (`KMM`), individual interest (`TCDM`), and collective waves (`CCWM`).
10. Zero-dependency, accessible pure-CSS visualization integrated into the existing `/insights` workspace.

This is a proposed engineering integration built on established statistical and learning-analytics literature, not a claim of being the first system of its kind.

---

## 12. Privacy and Ethical Considerations

- **Implemented safeguards:** No `userId`, `sessionId`, `email`, or individual event timestamps are stored in `CollectiveActivity` or `CuriosityWave`; `sanitizeWaveRecord` strips unexpected fields and blanks counts/metrics when `suppressed === true`; all endpoints require `verifyToken`; arbitrary per-user filtering is disallowed.
- **Configurable thresholds:** `COLLECTIVE_MIN_COHORT` (default `5`) and `COLLECTIVE_MIN_ACTIVE_POPULATION` (default `5`) suppress small cohorts.
- **Honest limitations:** Aggregation and minimum cohort thresholds reduce direct exposure **but do not provide formal mathematical anonymity** (e.g., against differencing attacks across overlapping time windows or auxiliary knowledge). Formal **Differential Privacy** (Liu et al., 2025) is **not implemented** in this version because Laplace/Gaussian noise would degrade trend utility at pilot cohort sizes; it should be added once the active population grows sufficiently to calibrate privacy budget ($\varepsilon, \delta$) cleanly.

---

## 13. Testing and Validation

All tests use Node's built-in `node:test` + `node:assert/strict` (zero new packages):

- **CCWD suite** (`node --test backend/src/services/collective-curiosity/collectiveCuriosity.test.js`): **23/23 passed**, `0` failed.
  - Covers empty history, steady low activity, steadily increasing learners, `EMERGING`, historically popular `STEADY`, isolated 1-day daily spike suppression, `ACCELERATING`, `PEAK`, `STABILIZING`, `DECLINING`, platform growth invariance, single-learner spam resistance (100 events = 1 learner), multi-learner aggregation, duplicate/idempotent history merge, zero active population, insufficient baseline, `MAD = 0` bounded fallback, cold-start concept, small-cohort suppression, user/concept isolation, Knowledge Graph co-growth, out-of-order events, and API privacy sanitization.
- **Existing KMM regression suite** (`node --test backend/src/services/mastery/*.test.js`): **22/22 passed**, `0` failed.
- **Existing TCDM regression suite** (`node --test backend/src/services/curiosity/curiosity.test.js`): **20/20 passed**, `0` failed.
- **Frontend production build** (`npm --prefix frontend/my-app run build`): **passed** (`dist/` built in `3.60s`).
- **Inline style check:** `0` occurrences of `style=` across all new CCWD components.

---

## 14. Limitations and Future Scope

- **Small-cohort cold start:** Pilot deployments with fewer than 5 unique active learners per period will show `SUPPRESSED` until population grows.
- **Seasonal academic cycles:** Exam weeks and semester starts can create correlated platform-wide bursts across many topics simultaneously; future work can add seasonal decomposition or baseline stratification by academic calendar.
- **False positives on sparse daily series:** Weekly aggregation is recommended as default until daily active cohorts exceed ~30 learners.
- **Differential privacy:** Formal $(\varepsilon, \delta)$-DP noise addition can be layered onto `CollectiveActivity` once population size supports acceptable utility trade-offs.
- **Future personalized integration:** Collective waves may optionally highlight emerging prerequisites in learner recommendations—without overriding individual mastery gaps or learning goals.
- **Empirical evaluation:** All threshold constants in `collective.config.js` are initial engineering starting values and require empirical validation with longitudinal real-world learner datasets.

---

## 15. Conclusion

Collective Curiosity Wave Detection extends Cognivue from purely individual intelligence (KMM, TCDM, Cognitive Frontier) to privacy-conscious **population-level trend intelligence** via the Collective Curiosity Wave Model (CCWM). Implemented strictly with existing MERN dependencies, clean modular services, zero PII persistence, 23 passing CCWD tests, zero regressions across 42 existing KMM/TCDM tests, and an accessible light/dark dashboard section on `/insights`, the feature provides a scientifically grounded, maintainable foundation ready for longitudinal pilot evaluation.

---

## 16. References

1. **Kleinberg, J. (2002).** *Bursty and Hierarchical Structure in Streams.* Proceedings of the 8th ACM SIGKDD International Conference on Knowledge Discovery and Data Mining. https://snap.stanford.edu/class/cs224w-readings/kleinberg02streams.pdf
2. **Stanciu, I.-D., Hernández-García, Á., Conde, M. Á., & Nistor, N. (2025).** *Decoding a decade. Trends and evolution in learning analytics: A comprehensive synthesis.* Computers in Human Behavior, 165, 108526. https://doi.org/10.1016/j.chb.2024.108526
3. **Takaki, O., Hamamoto, N., Takefusa, A., Yokoyama, S., & Aida, K. (2022).** *Reasonable Setting Values for Anonymization Algorithms for Online Educational Data Analysis Support System.* Procedia Computer Science, 207, 2556–2566. https://doi.org/10.1016/j.procs.2022.09.314
4. **Liu, Q., Shakya, R., Khalil, M., & Jovanovic, J. (2025).** *Advancing Privacy in Learning Analytics Using Differential Privacy.* LAK25 / arXiv:2501.01786. https://arxiv.org/abs/2501.01786
5. **Marrone, M. (2019).** *Application of Entity Linking to Identify Research Fronts and Trends.* Scientometrics, 121(2), 1143–1156. https://link.springer.com/article/10.1007/s11192-019-03274-x
6. **Iglewicz, B., & Hoaglin, D. C. (1993).** *How to Detect and Handle Outliers.* ASQ Quality Press (ASQC Basic References in Quality Control: Statistical Techniques, Vol. 16).
7. **Roberts, S. W. (1959).** *Control Chart Tests Based on Geometric Moving Averages.* Technometrics, 1(3), 239–250.
