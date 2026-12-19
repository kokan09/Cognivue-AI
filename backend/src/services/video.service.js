import axios from "axios";
import youtube from "../utils/ytVideo.js";
import config from "../config/config.js";
import VideoCache from "../models/VideoCache.model.js";

const VIDEO_CACHE_VERSION = 2;
const VIDEO_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const QUOTA_COOLDOWN_MS = 30 * 60 * 1000; // 30 min cooldown after quota exceeded

let quotaExhaustedUntil = 0;
const inFlightVideoSearches = new Map();

const CREDIBLE_EDU_CHANNELS = [
  // Broad cross-disciplinary educators & institutions
  "khan academy",
  "crashcourse",
  "ted-ed",
  "mit opencourseware",
  "stanford",
  "harvard",
  "oxford",
  "yale",
  "nptel",
  "coursera",
  "edx",
  "open university",
  "bozeman science",
  "amoeba sisters",
  "professor dave explains",
  "organic chemistry tutor",
  "3blue1brown",
  "numberphile",
  "veritasium",
  "kurzgesagt",
  "jacob clifford",
  "economics explained",
  "marginal revolution university",
  "corporate finance institute",
  "edspira",
  "accounting stuff",
  "hubspot",
  "aims uk",
  "supply chain",
  "statquest",
  // Technical & CS educators
  "neso academy",
  "gate smashers",
  "abdul bari",
  "freecodecamp",
  "computerphile",
  "jenny's lectures",
  "knowledgegate",
  "geeksforgeeks",
  "whiteboard crypto",
  "bytebytego",
  "corey schafer",
  "traversy media",
  "fireship",
];

const EDU_CHANNEL_SUFFIX_RE = /\b(academy|university|institute|school|college|lectures?|education|ocw|learning|prof\.?|professor)\b/i;
const EDU_TITLE_RE = /\b(lecture|explained|course|fundamentals|overview|introduction|guide|concepts?|principles?|lesson|class|tutorial|full course|basics|theory|deep dive)\b/i;

const EXCLUDE_TITLE_RE =
  /\b(#?shorts?|status|whatsapp|meme|roast|reaction|unboxing|trailer|bgm|song|music)\b/i;

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildCacheKey(topic, concept, query) {
  const t = String(topic || "").trim().toLowerCase();
  const c = String(concept || "").trim().toLowerCase();
  const q = String(query || "").trim().toLowerCase();
  return `${t}::${c}::${q}`;
}

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(
      (w) =>
        w.length > 2 &&
        !["the", "and", "for", "with", "tutorial", "explained", "introduction"].includes(w)
    );
}

function buildUniversalQueries({ query, topic = "", parentConcept = "", concept = "", level = "" }) {
  const candidates = [];
  const pushUnique = (q) => {
    const cleaned = String(q || "").replace(/\s+/g, " ").trim();
    if (!cleaned) return;
    if (!candidates.some((existing) => existing.toLowerCase() === cleaned.toLowerCase())) {
      candidates.push(cleaned);
    }
  };

  if (query && String(query).trim()) {
    pushUnique(query);
  }

  const c = String(concept || "").trim();
  const t = String(topic || "").trim();
  const p = String(parentConcept || "").trim();
  const lvl = String(level || "").trim().toLowerCase();
  const levelHint = lvl === "beginner" ? "for beginners" : "";

  if (c && t) {
    const cLower = c.toLowerCase();
    const tLower = t.toLowerCase();
    if (cLower.includes(tLower)) {
      pushUnique(`${c} explained ${levelHint}`);
    } else {
      pushUnique(`${c} ${t} explained ${levelHint}`);
    }
    if (p && p.toLowerCase() !== cLower && p.toLowerCase() !== tLower) {
      pushUnique(`${c} ${p} ${t}`);
    }
    pushUnique(`${c} explained`);
    pushUnique(c);
  } else if (c) {
    pushUnique(`${c} explained ${levelHint}`);
    pushUnique(c);
  } else if (t) {
    pushUnique(`${t} explained ${levelHint}`);
    pushUnique(t);
  }

  return candidates.slice(0, 3);
}

function scoreVideoRelevance(video, topic, concept) {
  const titleLower = String(video.title || "").toLowerCase();
  const channelLower = String(video.channelTitle || "").toLowerCase();
  const descLower = String(video.description || "").toLowerCase();

  if (!VIDEO_ID_RE.test(video.videoId || "")) return -100;
  if (EXCLUDE_TITLE_RE.test(titleLower)) return -100;

  let score = 0;
  const conceptTokens = tokenize(concept);
  const topicTokens = tokenize(topic);

  for (const tok of conceptTokens) {
    if (titleLower.includes(tok)) score += 6;
    else if (descLower.includes(tok)) score += 2;
  }

  for (const tok of topicTokens) {
    if (titleLower.includes(tok)) score += 3;
    else if (descLower.includes(tok)) score += 1;
  }

  if (
    CREDIBLE_EDU_CHANNELS.some((ch) => channelLower.includes(ch)) ||
    EDU_CHANNEL_SUFFIX_RE.test(channelLower)
  ) {
    score += 8;
  }

  if (EDU_TITLE_RE.test(titleLower)) {
    score += 3;
  }

  return score;
}

function classifyYouTubeApiError(error) {
  const status = error?.response?.status;
  const reason =
    error?.response?.data?.error?.errors?.[0]?.reason ||
    error?.response?.data?.error?.status ||
    "";
  const message = String(error?.response?.data?.error?.message || error?.message || "");

  if (
    status === 400 &&
    (/api key not valid/i.test(message) || reason === "keyInvalid")
  ) {
    return {
      code: "INVALID_API_KEY",
      statusCode: 502,
      message: "YouTube API key is invalid.",
    };
  }

  if (
    (status === 403 || status === 429) &&
    (/quota/i.test(reason) || /quota/i.test(message) || reason === "dailyLimitExceeded")
  ) {
    quotaExhaustedUntil = Date.now() + QUOTA_COOLDOWN_MS;
    return {
      code: "QUOTA_EXCEEDED",
      statusCode: 429,
      message: "Video search quota has been reached. Please try again later.",
    };
  }

  if (error?.code === "ECONNABORTED" || /timeout/i.test(message)) {
    return {
      code: "TIMEOUT",
      statusCode: 504,
      message: "Video search timed out.",
    };
  }

  return {
    code: "PROVIDER_UNAVAILABLE",
    statusCode: 502,
    message: "YouTube search is temporarily unavailable.",
  };
}

async function withBoundedRetry(fn, maxAttempts = 2) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const classified = classifyYouTubeApiError(err);
      if (classified.code === "INVALID_API_KEY" || classified.code === "QUOTA_EXCEEDED") {
        throw err;
      }
      if (attempt < maxAttempts) {
        await sleep(300 * attempt);
      }
    }
  }
  throw lastErr;
}

async function verifyVideoPlayable(video) {
  if (!VIDEO_ID_RE.test(video?.videoId || "")) return false;
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${video.videoId}`
    )}&format=json`;
    const resp = await axios.get(oembedUrl, { timeout: 3500 });
    return Boolean(resp.data && resp.data.title);
  } catch {
    return false;
  }
}

function formatIsoDuration(iso) {
  const m = String(iso || "").match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return { formatted: "", seconds: 0 };
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const sec = Number(m[3] || 0);
  const totalSeconds = h * 3600 + min * 60 + sec;
  const pad = (n) => String(n).padStart(2, "0");
  const formatted = h > 0 ? `${h}:${pad(min)}:${pad(sec)}` : `${min}:${pad(sec)}`;
  return { formatted, seconds: totalSeconds };
}

async function searchViaYouTubeApi(searchQuery, maxFetch = 12, apiKeyOverride = null) {
  const params = {
    part: "snippet",
    q: searchQuery,
    type: "video",
    videoEmbeddable: "true",
    maxResults: maxFetch,
    regionCode: "IN",
    relevanceLanguage: "en",
  };
  if (apiKeyOverride) {
    params.key = apiKeyOverride;
  }

  const response = await youtube.get("/search", { params, timeout: 6500 });
  const items = response.data?.items;
  if (!Array.isArray(items)) {
    throw new Error("Invalid YouTube API response structure");
  }

  const baseVideos = items
    .filter((item) => VIDEO_ID_RE.test(item?.id?.videoId || ""))
    .map((video) => ({
      videoId: video.id.videoId,
      title: video.snippet?.title || "Untitled Video",
      description: video.snippet?.description || "",
      channelTitle: video.snippet?.channelTitle || "YouTube Educator",
      channelId: video.snippet?.channelId || "",
      publishedAt: video.snippet?.publishedAt || null,
      duration: "",
      durationSeconds: 0,
      thumbnail:
        video.snippet?.thumbnails?.high?.url ||
        video.snippet?.thumbnails?.medium?.url ||
        `https://i.ytimg.com/vi/${video.id.videoId}/hqdefault.jpg`,
      videoUrl: `https://www.youtube.com/watch?v=${video.id.videoId}`,
    }));

  // Single batched /videos call (1 quota unit) to attach real ISO durations and exclude Shorts (<= 60s)
  if (baseVideos.length > 0) {
    try {
      const idList = baseVideos.map((v) => v.videoId).join(",");
      const detailParams = { part: "contentDetails", id: idList };
      if (apiKeyOverride) detailParams.key = apiKeyOverride;
      const detailsResp = await youtube.get("/videos", { params: detailParams, timeout: 5000 });
      const durationMap = new Map();
      for (const dItem of detailsResp.data?.items || []) {
        durationMap.set(dItem.id, formatIsoDuration(dItem.contentDetails?.duration));
      }
      return baseVideos
        .map((v) => {
          const d = durationMap.get(v.videoId);
          return d ? { ...v, duration: d.formatted, durationSeconds: d.seconds } : v;
        })
        .filter((v) => v.durationSeconds === 0 || v.durationSeconds > 60);
    } catch {
      return baseVideos;
    }
  }

  return baseVideos;
}

function extractVideosFromInitialData(html) {
  const marker = "var ytInitialData = ";
  const start = html.indexOf(marker);
  if (start === -1) return [];
  const jsonStart = start + marker.length;
  const end = html.indexOf(";</script>", jsonStart);
  if (end === -1) return [];

  let data;
  try {
    data = JSON.parse(html.slice(jsonStart, end));
  } catch {
    return [];
  }

  const contents =
    data?.contents?.twoColumnSearchResultsRenderer?.primaryContents
      ?.sectionListRenderer?.contents || [];

  const videos = [];
  for (const section of contents) {
    const items = section?.itemSectionRenderer?.contents || [];
    for (const item of items) {
      const vr = item?.videoRenderer;
      if (!vr || !VIDEO_ID_RE.test(vr.videoId || "")) continue;

      const title =
        vr.title?.runs?.map((r) => r.text).join("") ||
        vr.title?.simpleText ||
        "";
      const channelTitle =
        vr.ownerText?.runs?.[0]?.text ||
        vr.longBylineText?.runs?.[0]?.text ||
        "YouTube Educator";
      const description =
        vr.detailedMetadataSnippets?.[0]?.snippetText?.runs
          ?.map((r) => r.text)
          .join("") || "";
      const durationText = vr.lengthText?.simpleText || "";

      if (/^0:\d{2}$/.test(durationText.trim())) continue;

      videos.push({
        videoId: vr.videoId,
        title,
        description,
        channelTitle,
        channelId:
          vr.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || "",
        publishedAt: null,
        duration: durationText || "",
        thumbnail:
          vr.thumbnail?.thumbnails?.slice(-1)?.[0]?.url ||
          `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`,
        videoUrl: `https://www.youtube.com/watch?v=${vr.videoId}`,
      });
    }
  }

  return videos;
}

async function searchViaPublicYouTube(searchQuery) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    searchQuery
  )}&hl=en`;
  const resp = await axios.get(url, {
    timeout: 7000,
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      "Accept-Language": "en-US,en;q=0.9",
    },
  });
  return extractVideosFromInitialData(String(resp.data || ""));
}

async function executeSearchPipeline({
  query,
  topic = "",
  parentConcept = "",
  concept = "",
  level = "",
  maxResults = 6,
  allowPublicFallback = true,
  apiKeyOverride = null,
}) {
  const queryPlan = buildUniversalQueries({ query, topic, parentConcept, concept, level });
  const cleanQuery = queryPlan[0] || String(query || `${topic} ${concept} explained`).trim();
  const limit = Math.min(Math.max(Number(maxResults) || 6, 1), 12);
  const cacheKey = buildCacheKey(topic, concept, cleanQuery);

  // 1. Check fresh VideoCache first
  let staleCache = null;
  try {
    const cached = await VideoCache.findOne({
      cacheKey,
      cacheVersion: VIDEO_CACHE_VERSION,
    }).lean();
    if (cached && Array.isArray(cached.videos) && cached.videos.length > 0) {
      if (new Date(cached.expiresAt).getTime() > Date.now()) {
        return {
          videos: cached.videos.slice(0, limit),
          provider: cached.provider,
          fromCache: true,
        };
      }
      staleCache = cached;
    }
  } catch {
    // Non-fatal if cache read fails (e.g. unit test without DB)
  }

  // 2. Try primary provider (YouTube Data API v3) if configured and not in quota cooldown
  let candidates = [];
  let usedProvider = "youtube_public";
  let primaryFailure = null;
  const effectiveKey =
    apiKeyOverride !== null ? apiKeyOverride : config.YOUTUBE_API_KEY;
  const hasApiKey = Boolean(effectiveKey && String(effectiveKey).trim());

  if (hasApiKey && Date.now() >= quotaExhaustedUntil) {
    for (const q of queryPlan) {
      try {
        const fetched = await withBoundedRetry(
          () => searchViaYouTubeApi(q, 12, apiKeyOverride),
          2
        );
        if (fetched.length > 0) {
          candidates = fetched;
          usedProvider = "youtube_api";
          break;
        }
      } catch (err) {
        primaryFailure = classifyYouTubeApiError(err);
        console.warn(
          `YouTube Data API error [${primaryFailure.code}]: ${primaryFailure.message}`
        );
        if (primaryFailure.code === "INVALID_API_KEY" || primaryFailure.code === "QUOTA_EXCEEDED") {
          break;
        }
      }
    }
  }

  // 3. Secondary fallback provider (public YouTube search) if primary unavailable/failed
  if (candidates.length === 0 && allowPublicFallback) {
    for (const q of queryPlan) {
      try {
        const fetched = await withBoundedRetry(
          () => searchViaPublicYouTube(q),
          2
        );
        if (fetched.length > 0) {
          candidates = fetched;
          usedProvider = "youtube_public";
          break;
        }
      } catch (fallbackErr) {
        if (!primaryFailure) {
          primaryFailure = classifyYouTubeApiError(fallbackErr);
        }
      }
    }
  }

  // 4. If all providers failed, serve stale cache if available, otherwise throw typed error
  if (candidates.length === 0) {
    if (staleCache && staleCache.videos.length > 0) {
      return {
        videos: staleCache.videos.slice(0, limit),
        provider: staleCache.provider,
        fromCache: true,
        stale: true,
      };
    }

    if (primaryFailure) {
      const err = new Error(primaryFailure.message);
      err.code = primaryFailure.code;
      err.statusCode = primaryFailure.statusCode;
      throw err;
    }

    return {
      videos: [],
      provider: "none",
      fromCache: false,
    };
  }

  // 5. Deduplicate, validate IDs, rank relevance, and verify playability via oEmbed
  const seen = new Set();
  const ranked = [];
  for (const v of candidates) {
    if (!v.videoId || !VIDEO_ID_RE.test(v.videoId) || seen.has(v.videoId)) continue;
    seen.add(v.videoId);
    const relevanceScore = scoreVideoRelevance(
      v,
      topic || cleanQuery,
      concept || cleanQuery
    );
    if (relevanceScore < 0) continue;
    ranked.push({
      ...v,
      videoUrl: `https://www.youtube.com/watch?v=${v.videoId}`,
      relevanceScore,
    });
  }

  ranked.sort((a, b) => b.relevanceScore - a.relevanceScore);

  const topCandidates = ranked.slice(0, Math.min(ranked.length, limit + 4));
  const checks = await Promise.all(
    topCandidates.map(async (v) => ({
      video: v,
      playable: await verifyVideoPlayable(v),
    }))
  );

  const verified = checks
    .filter((c) => c.playable)
    .map((c) => c.video)
    .slice(0, limit);

  // 6. Persist to VideoCache
  if (verified.length > 0) {
    try {
      await VideoCache.findOneAndUpdate(
        { cacheKey },
        {
          $set: {
            cacheKey,
            topicKey: String(topic || "").trim().toLowerCase(),
            conceptKey: String(concept || "").trim().toLowerCase(),
            query: cleanQuery,
            provider: usedProvider,
            cacheVersion: VIDEO_CACHE_VERSION,
            fetchedAt: new Date(),
            expiresAt: new Date(Date.now() + VIDEO_CACHE_TTL_MS),
            videos: verified,
          },
        },
        { upsert: true }
      );
    } catch {
      // Non-fatal if DB write fails
    }
  }

  return {
    videos: verified,
    provider: usedProvider,
    fromCache: false,
  };
}

/**
 * Searches, ranks, caches, and verifies playable educational YouTube videos for a concept.
 * Deduplicates concurrent in-flight requests for the same query.
 */
export async function findEducationalVideos(options = {}) {
  const { query, topic = "", concept = "", maxResults = 6 } = options;
  const cleanQuery = String(query || `${topic} ${concept} explained`).trim();
  const dedupeKey = buildCacheKey(topic, concept, cleanQuery);

  if (inFlightVideoSearches.has(dedupeKey)) {
    const res = await inFlightVideoSearches.get(dedupeKey);
    return res.videos.slice(0, Math.min(Math.max(Number(maxResults) || 6, 1), 12));
  }

  const promise = executeSearchPipeline(options).finally(() => {
    inFlightVideoSearches.delete(dedupeKey);
  });

  inFlightVideoSearches.set(dedupeKey, promise);
  const res = await promise;
  return res.videos;
}

export async function findEducationalVideosWithMeta(options = {}) {
  const { query, topic = "", concept = "" } = options;
  const cleanQuery = String(query || `${topic} ${concept} explained`).trim();
  const dedupeKey = buildCacheKey(topic, concept, cleanQuery);

  if (inFlightVideoSearches.has(dedupeKey)) {
    return inFlightVideoSearches.get(dedupeKey);
  }

  const promise = executeSearchPipeline(options).finally(() => {
    inFlightVideoSearches.delete(dedupeKey);
  });

  inFlightVideoSearches.set(dedupeKey, promise);
  return promise;
}
