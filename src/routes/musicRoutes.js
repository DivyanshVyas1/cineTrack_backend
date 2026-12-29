const express = require("express");
const { getUpNext, getRelated, getLyrics } = require("../controllers/musicController");

const router = express.Router();

router.get("/upnext/:videoId", getUpNext);
router.get("/related/:videoId", getRelated);
router.get("/lyrics/:videoId", getLyrics);

module.exports = router;
