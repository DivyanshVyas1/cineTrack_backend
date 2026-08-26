const express = require("express");
const { globalSearch, searchUsers, mediaSearch, magicSearch } = require("../controllers/searchController");
const optionalAuth = require("../middleware/optionalAuthMiddleware");

const router = express.Router();

router.get("/users", searchUsers);
router.get("/suggestions", mediaSearch);
router.get("/local", globalSearch);
router.post("/magic", optionalAuth, magicSearch);

module.exports = router;
