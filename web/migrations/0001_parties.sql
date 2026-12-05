-- One row per Party. `party` is the Party as JSON (web/src/app/serialize.ts),
-- `access` holds hashed member keys and people waiting for the admin's approval.
CREATE TABLE IF NOT EXISTS parties (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  party TEXT NOT NULL,
  access TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
