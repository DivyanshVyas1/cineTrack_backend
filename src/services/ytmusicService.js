const YTMusic = require("ytmusic-api");

const ytmusic = new YTMusic();
let initialized = false;

const initYTMusic = async () => {
  if (!initialized) {
    await ytmusic.initialize();
    initialized = true;
  }
};

const parseDurationToSeconds = (value) => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return 0;
  const parts = value
    .trim()
    .split(":")
    .map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return 0;
};

const formatDurationLabel = (seconds) => {
  const s = Number(seconds);
  if (!s || s < 1) return "";
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
};

const pickArtistName = (raw) => {
  if (typeof raw === "string") return raw.trim();
  if (Array.isArray(raw)) {
    return raw
      .map((a) => (typeof a === "string" ? a : a?.name || ""))
      .filter(Boolean)
      .join(", ");
  }
  if (raw && typeof raw === "object" && raw.name) return String(raw.name).trim();
  return "";
};

const upgradeThumbRes = (url) => {
  if (typeof url !== "string" || !url) return "";
  if (url.includes("googleusercontent.com") && /=w\d+-h\d+/.test(url)) {
    return url.replace(/=w\d+-h\d+/, "=w544-h544");
  }
  return url;
};

const pickPoster = (item) => {
  if (typeof item?.thumbnail === "string" && item.thumbnail) {
    return upgradeThumbRes(item.thumbnail);
  }
  if (Array.isArray(item?.thumbnails) && item.thumbnails.length > 0) {
    return upgradeThumbRes(item.thumbnails[item.thumbnails.length - 1]?.url || "");
  }
  return "";
};

const normalizeTrack = (item) => {
  const videoId = item?.videoId || "";
  if (!videoId) return null;

  const title = (item.title || item.name || "").trim();
  const artist = pickArtistName(item.artists || item.artist);
  const poster = pickPoster(item);
  const durationSeconds = parseDurationToSeconds(item.duration);
  const durationLabel =
    typeof item.duration === "string" && item.duration.includes(":")
      ? item.duration.trim()
      : formatDurationLabel(durationSeconds);

  const params = new URLSearchParams();
  params.set("type", "music");
  if (title) params.set("title", title);
  params.set("externalId", videoId);

  return {
    videoId,
    title: title || "Unknown Track",
    artist,
    poster,
    durationSeconds,
    durationLabel,
    href: `/title?${params.toString()}`,
  };
};

const searchYTMusic = async (query) => {
  const q = (query || "").trim();
  if (q.length < 2) return [];

  try {
    await initYTMusic();
    // Search strictly for songs to avoid weird video names
    const results = await ytmusic.searchSongs(q);

    return (results || []).slice(0, 8).map((item) => {
      const videoId = item.videoId || "";
      const title = item.name || "";
      const artist = item.artist ? item.artist.name : "";
      const album = item.album ? item.album.name : "";

      const poster = item.thumbnails && item.thumbnails.length > 0 
        ? item.thumbnails[item.thumbnails.length - 1].url 
        : "";

      return {
        externalId: videoId,
        videoId,
        title,
        artistName: artist,
        artist,
        album,
        overview: artist,
        poster,
        duration: item.duration || 0,
        durationLabel: "",
        // We provide the raw videoId. The frontend MusicAudioPlayer 
        // will pass this to react-youtube to play seamlessly via iframe.
        previewUrl: videoId, 
        youtubeUrl: videoId ? `https://music.youtube.com/watch?v=${videoId}` : "",
        genres: [],
        releaseDate: null,
        type: "music",
        source: "ytmusic",
      };
    });
  } catch (error) {
    console.error("ytmusic-api search error:", error);
    return [];
  }
};

const getMusicUpNext = async (videoId) => {
  const id = (videoId || "").trim();
  if (!id) return [];

  await initYTMusic();
  const raw = await ytmusic.getUpNexts(id);
  const seen = new Set([id]);
  const items = [];

  for (const entry of raw || []) {
    const normalized = normalizeTrack(entry);
    if (!normalized || seen.has(normalized.videoId)) continue;
    seen.add(normalized.videoId);
    items.push(normalized);
    if (items.length >= 25) break;
  }

  return items;
};

const getMusicRelated = async (videoId, { title = "", artist = "" } = {}) => {
  const id = (videoId || "").trim();
  await initYTMusic();

  const seen = new Set(id ? [id] : []);
  const currentTitleKey = title.trim().toLowerCase();
  const items = [];

  // Search using artist first (or title fallback) to surface related songs
  const queries = [];
  if (artist.trim()) queries.push(`${artist.trim()} songs`);
  if (title.trim()) queries.push(title.trim());

  if (queries.length === 0 && id) {
    try {
      const song = await ytmusic.getSong(id);
      const songArtist = pickArtistName(song?.artist || song?.artists);
      if (songArtist) queries.push(`${songArtist} songs`);
      else if (song?.name) queries.push(song.name);
    } catch {
      // ignore song lookup failure
    }
  }

  for (const q of queries) {
    if (items.length >= 16) break;
    try {
      const results = await ytmusic.searchSongs(q);
      for (const entry of results || []) {
        const normalized = normalizeTrack(entry);
        if (!normalized || seen.has(normalized.videoId)) continue;
        if (currentTitleKey && normalized.title.toLowerCase() === currentTitleKey) continue;
        seen.add(normalized.videoId);
        items.push(normalized);
        if (items.length >= 16) break;
      }
    } catch (error) {
      console.error("ytmusic-api related search error:", error);
    }
  }

  return items;
};

const getMusicLyrics = async (videoId) => {
  const id = (videoId || "").trim();
  if (!id) return null;

  await initYTMusic();
  const lines = await ytmusic.getLyrics(id);
  if (!Array.isArray(lines) || lines.length === 0) return null;
  return lines;
};

module.exports = {
  searchYTMusic,
  getMusicUpNext,
  getMusicRelated,
  getMusicLyrics,
};
