const axios = require("axios");
const { incrementTmdbCalls } = require("./analyticsService");

const TMDB_BASE = "https://api.tmdb.org/3";
const TMDB_IMAGE = "https://image.tmdb.org/t/p/w500";

let movieGenreMap = null;
let tvGenreMap = null;

const getTmdbApiKey = () => {
  const key = (process.env.TMDB_API_KEY || process.env.TMDB_READ_TOKEN || process.env.TMDB_API || "")
    .trim()
    .replace(/^Bearer\s+/i, "");
  return key;
};

const tmdbGet = async (path, extraParams = {}) => {
  const apiKey = getTmdbApiKey();
  if (!apiKey) {
    throw new Error("Set TMDB_API_KEY or TMDB_READ_TOKEN in backend/.env");
  }

  const { data } = await axios.get(`${TMDB_BASE}${path}`, {
    params: { api_key: apiKey, language: "en-US", ...extraParams },
    headers: { Accept: "application/json" },
    timeout: 15000,
  });

  incrementTmdbCalls().catch(() => {});

  return data;
};

const loadGenreMaps = async () => {
  if (!movieGenreMap || Object.keys(movieGenreMap).length === 0) {
    try {
      const data = await tmdbGet("/genre/movie/list");
      movieGenreMap = Object.fromEntries((data.genres || []).map((g) => [g.id, g.name]));
    } catch (err) {
      console.error("Failed to load movie genres:", err.message);
      movieGenreMap = {};
    }
  }

  if (!tvGenreMap || Object.keys(tvGenreMap).length === 0) {
    try {
      const data = await tmdbGet("/genre/tv/list");
      tvGenreMap = Object.fromEntries((data.genres || []).map((g) => [g.id, g.name]));
    } catch (err) {
      console.error("Failed to load tv genres:", err.message);
      tvGenreMap = {};
    }
  }
};

const mapGenreIds = (ids, map) => (ids || []).map((id) => map[id]).filter(Boolean);
const posterUrl = (path) => (path ? `${TMDB_IMAGE}${path}` : "");

const normalizeType = (type) => {
  if (type === "show" || type === "series" || type === "web-shows") return "series";
  if (type === "book") return "book";
  if (type === "music") return "music";
  if (type === "character") return "character";
  return "movie";
};

const searchTmdb = async (query, type) => {
  await loadGenreMaps();
  const isSeries = normalizeType(type) === "series";

  const data = await tmdbGet(isSeries ? "/search/tv" : "/search/movie", {
    query: query.trim(),
    page: 1,
    include_adult: false,
  });

  const genreMap = isSeries ? tvGenreMap : movieGenreMap;
  const results = data.results || [];

  return results.slice(0, 8).map((item) => ({
    externalId: String(item.id),
    title: isSeries ? item.name : item.title,
    overview: item.overview || "",
    poster: posterUrl(item.poster_path),
    genres: mapGenreIds(item.genre_ids, genreMap),
    releaseDate: isSeries ? item.first_air_date || null : item.release_date || null,
    type: isSeries ? "series" : "movie",
    source: "tmdb",
  }));
};

const searchGoogleBooks = async (query) => {
  const key = process.env.GOOGLE_BOOKS_API_KEY?.trim();
  if (!key) throw new Error("GOOGLE_BOOKS_API_KEY is not set in backend/.env");

  const { data } = await axios.get("https://www.googleapis.com/books/v1/volumes", {
    params: { q: query.trim(), maxResults: 8, key },
    timeout: 12000,
  });

  return (data.items || []).map((item) => {
    const info = item.volumeInfo || {};
    const thumb = info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail || "";
    return {
      externalId: item.id,
      title: info.title || "Untitled",
      overview: (info.description || "").replace(/<[^>]+>/g, "").slice(0, 500),
      poster: thumb ? thumb.replace(/^http:/, "https:") : "",
      genres: info.categories || [],
      releaseDate: info.publishedDate || null,
      type: "book",
      source: "google_books",
    };
  });
};

const searchSuggestions = async (query, type) => {
  const q = (query || "").trim();
  if (q.length < 2) return [];

  const normalized = normalizeType(type);
  if (normalized === "book") return searchGoogleBooks(q);
  if (normalized === "music") {
    const { searchYTMusic } = require("./ytmusicService");
    return searchYTMusic(q);
  }
  return searchTmdb(q, normalized);
};

const getMediaDuration = async (externalId, type) => {
  if (!externalId) return 0;
  try {
    const isSeries = normalizeType(type) === "series";
    const data = await tmdbGet(isSeries ? `/tv/${externalId}` : `/movie/${externalId}`);
    if (isSeries) {
      let runTime = 0;
      if (data.episode_run_time && data.episode_run_time.length > 0) {
        runTime = data.episode_run_time[0];
      } else if (data.episode_run_time === undefined && data.runtime) {
        runTime = data.runtime;
      } else {
        runTime = 45; // default fallback for shows
      }
      const episodes = data.number_of_episodes || 1;
      return runTime * episodes;
    } else {
      return data.runtime || 0;
    }
  } catch (err) {
    console.error(`Failed to get duration for ${type} ${externalId}:`, err.message);
    return 0;
  }
};

/**
 * Fetches Trailer + OTT Providers + Cast/Crew + Recommendations from TMDB in parallel.
 * Returns gracefully empty arrays/nulls if any sub-call fails.
 */
const getTmdbEnrichedData = async (externalId, type) => {
  if (!externalId) return { trailer: null, watchProviders: [], cast: [], crew: [], recommendations: [] };

  const isSeries = normalizeType(type) === "series";
  const base = isSeries ? `/tv/${externalId}` : `/movie/${externalId}`;

  const safe = async (fn) => { try { return await fn(); } catch { return null; } };

  const [videosData, providersData, creditsData, recsData] = await Promise.all([
    safe(() => tmdbGet(`${base}/videos`)),
    safe(() => tmdbGet(`${base}/watch/providers`)),
    safe(() => tmdbGet(`${base}/credits`)),
    safe(() => tmdbGet(`${base}/recommendations`, { page: 1 })),
  ]);

  // --- Trailer: pick official YouTube trailer first ---
  const videos = videosData?.results || [];
  const trailer =
    videos.find((v) => v.type === "Trailer" && v.site === "YouTube" && v.official) ||
    videos.find((v) => v.type === "Trailer" && v.site === "YouTube") ||
    videos.find((v) => v.site === "YouTube") ||
    null;

  // --- OTT Providers (India IN region, flatrate = subscription) ---
  const inProviders = providersData?.results?.IN || {};
  const flatrate = inProviders.flatrate || [];
  const rent = inProviders.rent || [];
  const buy = inProviders.buy || [];
  // Combine, deduplicate by provider_id
  const allProviders = [...flatrate, ...rent, ...buy];
  const seenIds = new Set();
  const watchProviders = allProviders
    .filter((p) => { if (seenIds.has(p.provider_id)) return false; seenIds.add(p.provider_id); return true; })
    .map((p) => ({
      id: p.provider_id,
      name: p.provider_name,
      logo: p.logo_path ? `https://image.tmdb.org/t/p/original${p.logo_path}` : null,
      type: flatrate.some((f) => f.provider_id === p.provider_id) ? "stream" : rent.some((r) => r.provider_id === p.provider_id) ? "rent" : "buy",
    }))
    .slice(0, 8);

  // --- Cast (top 15) ---
  const cast = (creditsData?.cast || []).slice(0, 15).map((c) => ({
    id: c.id,
    name: c.name,
    character: c.character || "",
    photo: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : null,
    order: c.order,
  }));

  // --- Crew: director(s) + writer ---
  const crew = (creditsData?.crew || [])
    .filter((c) => ["Director", "Writer", "Screenplay", "Creator"].includes(c.job))
    .slice(0, 5)
    .map((c) => ({ id: c.id, name: c.name, job: c.job, photo: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : null }));

  // --- Recommendations (top 8) ---
  const recommendations = (recsData?.results || []).slice(0, 8).map((item) => ({
    externalId: String(item.id),
    title: isSeries ? (item.name || item.title) : (item.title || item.name),
    poster: item.poster_path ? `https://image.tmdb.org/t/p/w342${item.poster_path}` : null,
    type: isSeries ? "show" : "movie",
    rating: item.vote_average ? Math.round(item.vote_average * 10) / 10 : null,
  }));

  return {
    trailer: trailer ? { key: trailer.key, name: trailer.name } : null,
    watchProviders,
    cast,
    crew,
    recommendations,
  };
};

/**
 * Fetches basic title info from TMDB by ID (movie or TV).
 * Used as fallback when no CineTrack posts exist for the title.
 */
const getTmdbTitleById = async (externalId, type) => {
  await loadGenreMaps();
  const isSeries = normalizeType(type) === "series";
  const data = await tmdbGet(isSeries ? `/tv/${externalId}` : `/movie/${externalId}`);
  const genreMap = isSeries ? tvGenreMap : movieGenreMap;

  const title = isSeries ? (data.name || data.original_name) : (data.title || data.original_title);
  const poster = data.poster_path ? `https://image.tmdb.org/t/p/w500${data.poster_path}` : "";
  const backdrop = data.backdrop_path ? `https://image.tmdb.org/t/p/w1280${data.backdrop_path}` : "";
  const genres = (data.genres || []).map((g) => g.name).filter(Boolean);
  const overview = data.overview || "";
  const duration = isSeries
    ? (data.episode_run_time?.[0] || 45)
    : (data.runtime || 0);

  return { title, poster, backdrop, overview, genres, duration };
};

module.exports = { searchSuggestions, normalizeType, getMediaDuration, getTmdbEnrichedData, getTmdbTitleById };
