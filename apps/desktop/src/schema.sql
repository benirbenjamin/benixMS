-- Local offline SQLite schema for the BenixMS Windows (Tauri) app.
-- The device keeps its own SQLite database and syncs with the central backend
-- through /api/businesses/:id/sync/push and /sync/pull.

CREATE TABLE IF NOT EXISTS local_entities (
  entity_type TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (entity_type, id)
);

CREATE TABLE IF NOT EXISTS pending_ops (
  client_id TEXT PRIMARY KEY,
  entity TEXT NOT NULL,
  op TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_entities_updated ON local_entities (entity_type, updated_at);
CREATE INDEX IF NOT EXISTS idx_pending_created ON pending_ops (created_at);
