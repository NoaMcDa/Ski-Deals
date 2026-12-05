-- Answers from the deal sources, shared by every Party: one row per search (site, resort, week).
-- `data` is the JSON list of offers the site returned; `error` is set when the search failed.
CREATE TABLE IF NOT EXISTS source_cache (
  key TEXT PRIMARY KEY,
  fetched_at TEXT NOT NULL,
  data TEXT,
  error TEXT
);
