-- Per-person accounts (December 2026).
--
-- Each recipe now belongs to one person, and every query is scoped to the
-- signed-in person. The PASSPHRASE secret signs in only the owner (Roe),
-- who adds people and hands each of them a one-time sign-in link.
-- Recipes that exist before this migration are given to the owner.

CREATE TABLE users (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  is_owner   INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0, 1)),
  created_at INTEGER NOT NULL
);

-- At most one owner.
CREATE UNIQUE INDEX users_single_owner ON users (is_owner) WHERE is_owner = 1;

INSERT INTO users (id, name, is_owner, created_at)
VALUES (1, 'Roe', 1, CAST(strftime('%s', 'now') AS INTEGER) * 1000);

-- SQLite cannot add a NOT NULL column with a foreign key, so the column is
-- nullable and the two triggers below enforce that every recipe has an owner
-- that never changes.
ALTER TABLE recipes ADD COLUMN user_id INTEGER REFERENCES users (id);
UPDATE recipes SET user_id = 1;

CREATE INDEX recipes_by_user ON recipes (user_id, deleted_at, status, name);

CREATE TRIGGER recipes_require_user
BEFORE INSERT ON recipes
WHEN NEW.user_id IS NULL
BEGIN
  SELECT RAISE(ABORT, 'recipes.user_id is required');
END;

CREATE TRIGGER recipes_keep_user
BEFORE UPDATE OF user_id ON recipes
WHEN NEW.user_id IS NOT OLD.user_id
BEGIN
  SELECT RAISE(ABORT, 'recipes.user_id cannot change');
END;

-- Sessions now name the person. Existing sessions cannot be tied to a
-- person, so everyone signs in again once after this migration.
DROP TABLE sessions;

CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE INDEX sessions_by_user ON sessions (user_id);

-- One-time sign-in links. Only the SHA-256 hash of the link's secret is kept,
-- and the row is deleted when the link is used.
CREATE TABLE sign_in_links (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX sign_in_links_by_user ON sign_in_links (user_id, created_at);
