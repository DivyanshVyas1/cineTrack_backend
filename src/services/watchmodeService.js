const WATCHMODE_BASE = "https://api.watchmode.com/v1";
const CATALOG_TTL_MS = 24 * 60 * 60 * 1000; // 24h
const TITLE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6h

let catalogCache = { data: null, expiresAt: 0 };
const titleCache = new Map();

const TYPE_MAP = {
  sub: "stream",
  free: "free",
  tve: "stream",
  rent: "rent",
  buy: "buy",
};

const TYPE_RANK = {
  free: 0,
  stream: 1,
  rent: 2,
  buy: 3,
};

const FORMAT_RANK = {
  "4K": 3,
  HD: 2,
  SD: 1,
};

const getApiKey = () => (process.env.WATCHMODE_API_KEY || "").trim();

const fetchJson = async (url) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

const getSourceCatalog = async (apiKey) => {
  const now = Date.now();
  if (catalogCache.data && catalogCache.expiresAt > now) {
    return catalogCache.data;
  }

  const data = await fetchJson(
    `${WATCHMODE_BASE}/sources/?apiKey=${encodeURIComponent(apiKey)}&regions=IN,US`
  );

  if (!Array.isArray(data)) {
    return catalogCache.data || new Map();
  }

  const map = new Map();
  for (const s of data) {
    if (s && s.id != null) {
      map.set(s.id, {
        name: s.name || "",
        logo: s.logo_100px || "",
      });
    }
  }

  catalogCache = { data: map, expiresAt: now + CATALOG_TTL_MS };
  return map;
};

const normalizeAndDedupe = (rawList, catalogMap) => {
  const bestByKey = new Map();

  for (const s of rawList) {
    const normType = TYPE_MAP[s?.type];
    if (!normType || !s?.source_id || !s?.web_url) continue;

    const region = s.region || "IN";
    const key = `${region}:${s.source_id}:${normType}`;
    const currentRank = FORMAT_RANK[s.format] || 0;
    const prev = bestByKey.get(key);

    if (!prev || currentRank > (FORMAT_RANK[prev.format] || 0)) {
      const catalog = catalogMap.get(s.source_id);
      bestByKey.set(key, {
        id: `${s.source_id}-${normType}-${region}`,
        sourceId: s.source_id,
        name: catalog?.name || s.name || "Streaming",
        logo: catalog?.logo || "",
        type: normType,
        region,
        webUrl: s.web_url,
        format: s.format || "",
        price: s.price != null ? Number(s.price) : null,
        seasons: s.seasons || 0,
        episodes: s.episodes || 0,
        source: "watchmode",
      });
    }
  }

  return Array.from(bestByKey.values()).sort((a, b) => {
    const typeDiff = (TYPE_RANK[a.type] ?? 9) - (TYPE_RANK[b.type] ?? 9);
    if (typeDiff !== 0) return typeDiff;
    return a.name.localeCompare(b.name);
  });
};

const getWatchmodeSources = async (tmdbId, postType = "movie") => {
  const apiKey = getApiKey();
  const id = String(tmdbId || "").trim();
  if (!apiKey || !id) return [];

  const isSeries = postType === "series" || postType === "show";
  const cacheKey = `${isSeries ? "tv" : "movie"}:${id}`;
  const now = Date.now();
  const cached = titleCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  try {
    const searchField = isSeries ? "tmdb_tv_id" : "tmdb_movie_id";
    const [searchData, catalogMap] = await Promise.all([
      fetchJson(
        `${WATCHMODE_BASE}/search/?apiKey=${encodeURIComponent(apiKey)}&search_field=${searchField}&search_value=${encodeURIComponent(id)}`
      ),
      getSourceCatalog(apiKey),
    ]);

    const watchmodeId = searchData?.title_results?.[0]?.id;
    if (!watchmodeId) {
      titleCache.set(cacheKey, { data: [], expiresAt: now + TITLE_CACHE_TTL_MS });
      return [];
    }

    const sourcesData = await fetchJson(
      `${WATCHMODE_BASE}/title/${watchmodeId}/sources/?apiKey=${encodeURIComponent(apiKey)}&regions=IN,US`
    );

    if (!Array.isArray(sourcesData)) {
      return [];
    }

    const normalized = normalizeAndDedupe(sourcesData, catalogMap);
    titleCache.set(cacheKey, { data: normalized, expiresAt: now + TITLE_CACHE_TTL_MS });
    return normalized;
  } catch (error) {
    console.error("Watchmode API error:", error.message);
    return [];
  }
};

module.exports = { getWatchmodeSources };
