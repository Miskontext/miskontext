-- Saved contexts: the doc sets a signed-in user has tested, saved when a run
-- starts. They replace the automatic setup draft, and the home page example is
-- now picked automatically, so both of those tables go.
DROP TABLE IF EXISTS setup_drafts;
DROP TABLE IF EXISTS site_settings;

CREATE TABLE contexts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  docs JSONB NOT NULL,
  -- sha256 of the docs, so identical doc sets are saved once per user
  fingerprint TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, fingerprint)
);

CREATE INDEX contexts_user_idx ON contexts (user_id, last_used_at DESC);

ALTER TABLE runs ADD COLUMN context_id TEXT REFERENCES contexts(id) ON DELETE SET NULL;
CREATE INDEX runs_context_idx ON runs (context_id) WHERE context_id IS NOT NULL;
