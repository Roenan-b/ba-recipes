-- Ba's Recipes initial schema (SRS section 5.3).
-- Timestamps are milliseconds since the Unix epoch (INTEGER).

CREATE TABLE recipes (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finished')),
  last_step   INTEGER NOT NULL DEFAULT 1 CHECK (last_step BETWEEN 1 AND 3),
  search_text TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  -- Opaque id of the browser that made the latest change. Used only to tell
  -- a device that the recipe was changed somewhere else (SRS 3.2).
  updated_by  TEXT NOT NULL DEFAULT '',
  deleted_at  INTEGER
);

CREATE INDEX recipes_listing ON recipes (deleted_at, status, name);

CREATE TABLE ingredients (
  id        TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  position  REAL NOT NULL,
  amount    TEXT NOT NULL DEFAULT '',
  name      TEXT NOT NULL DEFAULT '',
  note      TEXT NOT NULL DEFAULT ''
);

CREATE INDEX ingredients_order ON ingredients (recipe_id, position);

CREATE TABLE steps (
  id        TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  position  REAL NOT NULL,
  text      TEXT NOT NULL DEFAULT ''
);

CREATE INDEX steps_order ON steps (recipe_id, position);

CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE login_attempts (
  ip_hash      TEXT NOT NULL,
  attempted_at INTEGER NOT NULL
);

CREATE INDEX login_attempts_by_ip ON login_attempts (ip_hash, attempted_at);
