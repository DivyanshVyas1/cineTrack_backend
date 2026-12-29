const Post = require("../models/Post");
const { canViewPrivateUserContent } = require("./socialService");
const { getTmdbEnrichedData, getTmdbTitleById } = require("./mediaSearchService");
const { getWatchmodeSources } = require("./watchmodeService");

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const normalizePostType = (type) => {
  if (type === "show" || type === "web-shows") return "series";
  return type || "movie";
};

const buildTitleQuery = (type, title, externalId) => {
  const postType = normalizePostType(type);
  const trimmed = (title || "").trim();
  if (!trimmed) return null;

  const titleRegex = new RegExp(`^${escapeRegex(trimmed)}$`, "i");

  // For music, match by externalId OR title to catch all reviews for the same song
  if (postType === "music" && externalId?.trim()) {
    return {
      type: postType,
      $or: [
        { externalId: externalId.trim() },
        { title: titleRegex },
      ],
    };
  }

  const query = {
    type: postType,
    title: titleRegex,
  };
  if (externalId?.trim()) query.externalId = externalId.trim();
  return query;
};

const mapPostTypeToDisplay = (postType) => {
  if (postType === "series") return "show";
  return postType;
};

const getTitleDetail = async (type, title, externalId, viewerId) => {
  const query = buildTitleQuery(type, title, externalId);
  if (!query) {
    const err = new Error("Title and type are required");
    err.statusCode = 400;
    throw err;
  }

  const posts = await Post.find(query)
    .populate("user", "name username avatar isPrivate")
    .sort({ createdAt: -1 })
    .limit(100);

  // ── No DB posts: fall back to TMDB if we have an externalId ──
  if (!posts.length) {
    const postType = normalizePostType(type);
    const isTmdbType = ["movie", "series"].includes(postType);
    if (isTmdbType && externalId?.trim()) {
      const [tmdbInfo, enriched, watchmodeSources] = await Promise.all([
        getTmdbTitleById(externalId.trim(), postType).catch(() => null),
        getTmdbEnrichedData(externalId.trim(), postType).catch(() => ({})),
        getWatchmodeSources(externalId.trim(), postType).catch(() => []),
      ]);
      if (tmdbInfo) {
        const finalProviders = watchmodeSources.length > 0
          ? watchmodeSources
          : (enriched.watchProviders || []);
        return {
          title: {
            title: tmdbInfo.title,
            type: mapPostTypeToDisplay(postType),
            postType,
            externalId: externalId.trim(),
            poster: tmdbInfo.poster || "",
            backdrop: tmdbInfo.backdrop || tmdbInfo.poster || "",
            overview: tmdbInfo.overview || "",
            artistName: "",
            duration: tmdbInfo.duration || 0,
            previewUrl: "",
            youtubeVideoId: "",
            youtubeUrl: "",
            genres: tmdbInfo.genres || [],
            trailer: enriched.trailer || null,
            watchProviders: finalProviders,
            cast: enriched.cast || [],
            crew: enriched.crew || [],
            recommendations: enriched.recommendations || [],
          },
          reviews: [],
          stats: { count: 0, average: null },
          inWatchlist: false,
        };
      }
    }
    
    // Generic fallback for music, books, or failed TMDB fetches
    if (title && externalId) {
      return {
        title: {
          title: title.trim(),
          type: mapPostTypeToDisplay(postType),
          postType,
          externalId: externalId.trim(),
          poster: postType === "music" ? `https://i.ytimg.com/vi/${externalId.trim()}/hqdefault.jpg` : "",
          backdrop: postType === "music" ? `https://i.ytimg.com/vi/${externalId.trim()}/maxresdefault.jpg` : "",
          overview: "",
          artistName: "",
          duration: 0,
          previewUrl: postType === "music" ? externalId.trim() : "",
          youtubeVideoId: postType === "music" ? externalId.trim() : "",
          youtubeUrl: postType === "music" ? `https://music.youtube.com/watch?v=${externalId.trim()}` : "",
          genres: [],
          trailer: null,
          watchProviders: [],
          cast: [],
          crew: [],
          recommendations: [],
        },
        reviews: [],
        stats: { count: 0, average: null },
        inWatchlist: false,
      };
    }

    const err = new Error("Title not found");
    err.statusCode = 404;
    throw err;
  }

  const sample = posts.find((p) => p.poster) || posts[0];
  const visible = [];
  let totalCount = 0;
  const allRatings = [];

  for (const post of posts) {
    const authorId = String(post.user._id);
    const isAuthor = viewerId && authorId === String(viewerId);

    if (post.visibility === "private" && !isAuthor) continue;

    totalCount++;
    if (Number.isFinite(Number(post.rating))) {
      allRatings.push(Number(post.rating));
    }

    if (post.user.isPrivate && !isAuthor) {
      const allowed = await canViewPrivateUserContent(viewerId, post.user._id);
      if (!allowed) continue;
    }

    const obj = post.toObject();
    visible.push({
      ...obj,
      movie: {
        title: obj.title,
        poster: obj.poster,
        type: mapPostTypeToDisplay(obj.type),
      },
      user: obj.user,
    });
  }

  const average =
    allRatings.length > 0
      ? Math.round((allRatings.reduce((a, b) => a + b, 0) / allRatings.length) * 10) / 10
      : null;

  // Fetch TMDB + Watchmode data in parallel for movies/shows that have an externalId
  const isTmdbType = ["movie", "series"].includes(sample.type);
  const [enriched, tmdbBasic, watchmodeSources] = isTmdbType && sample.externalId
    ? await Promise.all([
        getTmdbEnrichedData(sample.externalId, sample.type).catch(() => ({})),
        getTmdbTitleById(sample.externalId, sample.type).catch(() => null),
        getWatchmodeSources(sample.externalId, sample.type).catch(() => []),
      ])
    : [{}, null, []];

  const finalProviders = watchmodeSources.length > 0
    ? watchmodeSources
    : (enriched.watchProviders || []);

  const titleInfo = {
    title: sample.title,
    type: mapPostTypeToDisplay(sample.type),
    postType: sample.type,
    externalId: sample.externalId || "",
    poster: sample.poster || tmdbBasic?.poster || "",
    backdrop: tmdbBasic?.backdrop || sample.poster || "",
    overview: tmdbBasic?.overview || sample.artistName || "",
    artistName: sample.artistName || "",
    duration: sample.duration || tmdbBasic?.duration || 0,
    previewUrl: sample.previewUrl || "",
    youtubeVideoId: sample.youtubeVideoId || "",
    youtubeUrl: sample.youtubeUrl || "",
    genres: (sample.genres?.length ? sample.genres : tmdbBasic?.genres) || [],
    // TMDB + Watchmode enriched
    trailer: enriched.trailer || null,
    watchProviders: finalProviders,
    cast: enriched.cast || [],
    crew: enriched.crew || [],
    recommendations: enriched.recommendations || [],
  };

  let inWatchlist = false;
  if (viewerId) {
    const UserListEntry = require("../models/UserListEntry");
    const Movie = require("../models/Movie");
    const movieDoc = await Movie.findOne({
      title: new RegExp(`^${escapeRegex(sample.title)}$`, "i"),
      type: { $in: [sample.type, mapPostTypeToDisplay(sample.type), "show", "series"] }
    });
    if (movieDoc) {
      const entry = await UserListEntry.findOne({
        user: viewerId,
        movie: movieDoc._id,
        listType: "watchlist"
      });
      if (entry) inWatchlist = true;
    }
  }

  return {
    title: titleInfo,
    reviews: visible,
    stats: { count: totalCount, average },
    inWatchlist,
  };
};

module.exports = { getTitleDetail, normalizePostType };
