const {
  getMusicUpNext,
  getMusicRelated,
  getMusicLyrics,
} = require("../services/ytmusicService");

const getUpNext = async (req, res) => {
  try {
    const { videoId } = req.params;
    if (!videoId?.trim()) {
      return res.status(400).json({ success: false, message: "videoId is required" });
    }
    const items = await getMusicUpNext(videoId);
    return res.status(200).json({ success: true, items });
  } catch (error) {
    console.error("getUpNext error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch up next tracks", items: [] });
  }
};

const getRelated = async (req, res) => {
  try {
    const { videoId } = req.params;
    const { title = "", artist = "" } = req.query;
    const items = await getMusicRelated(videoId, { title, artist });
    return res.status(200).json({ success: true, items });
  } catch (error) {
    console.error("getRelated error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch related tracks", items: [] });
  }
};

const getLyrics = async (req, res) => {
  try {
    const { videoId } = req.params;
    if (!videoId?.trim()) {
      return res.status(400).json({ success: false, message: "videoId is required" });
    }
    const lines = await getMusicLyrics(videoId);
    return res.status(200).json({ success: true, lines });
  } catch (error) {
    console.error("getLyrics error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch lyrics", lines: null });
  }
};

module.exports = { getUpNext, getRelated, getLyrics };
