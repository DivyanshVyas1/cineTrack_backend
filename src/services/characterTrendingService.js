const User = require("../models/User");

// Strips leading articles like "The ", "A ", "An " for dedup key
const normalizeName = (name) =>
  name
    .toLowerCase()
    .replace(/^(the|a|an)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();

const aggregateCharacterField = (users, field) => {
  // key is ONLY the normalized name — source/description is ignored for dedup
  const counts = new Map();

  for (const user of users) {
    for (const c of user[field] || []) {
      const name = c.name?.trim();
      if (!name) continue;
      const source = (c.source || "").trim();
      const key = normalizeName(name); // <-- name only, not source

      if (counts.has(key)) {
        const existing = counts.get(key);
        existing.count += 1;
        existing.nameCounts.set(name, (existing.nameCounts.get(name) || 0) + 1);
        // Only track non-empty, non-generic sources
        if (source && source.toLowerCase() !== "wikidata") {
          existing.sourceCounts.set(source, (existing.sourceCounts.get(source) || 0) + 1);
        }
      } else {
        const nameCounts = new Map([[name, 1]]);
        const sourceCounts = new Map();
        if (source && source.toLowerCase() !== "wikidata") {
          sourceCounts.set(source, 1);
        }
        counts.set(key, { count: 1, nameCounts, sourceCounts });
      }
    }
  }

  // Pick most-used spelling as display name, most-used source as description
  return [...counts.values()]
    .map(({ nameCounts, sourceCounts, count }) => {
      const bestName = [...nameCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const bestSourceEntry = [...sourceCounts.entries()].sort((a, b) => b[1] - a[1])[0];
      const bestSource = bestSourceEntry ? bestSourceEntry[0] : "";
      return { name: bestName, source: bestSource, count };
    })
    .sort((a, b) => b.count - a.count);
};


const getTrendingCharacters = async (limit = 12) => {
  const users = await User.find({})
    .select("favoriteCharacters ganduCharacters")
    .lean();

  return {
    favorite: aggregateCharacterField(users, "favoriteCharacters").slice(0, limit),
    gandu: aggregateCharacterField(users, "ganduCharacters").slice(0, limit),
  };
};

module.exports = { getTrendingCharacters, aggregateCharacterField };
