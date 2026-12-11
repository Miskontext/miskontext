-- Accounts (anyone can sign up; one owner), sessions, saved settings,
-- custom dummies, and per-dummy usage and cost for the spending guard.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE custom_dummies (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  config JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX custom_dummies_user_idx ON custom_dummies (user_id);

ALTER TABLE runs ADD COLUMN user_id TEXT REFERENCES users (id) ON DELETE SET NULL;
ALTER TABLE runs ADD COLUMN visitor_hash TEXT;
CREATE INDEX runs_user_idx ON runs (user_id, created_at DESC);
CREATE INDEX runs_visitor_idx ON runs (visitor_hash, created_at DESC);

-- config: a snapshot of how the dummy was set up (level, model, persona), so
-- shared links keep working after a custom dummy is edited or deleted.
ALTER TABLE dummy_runs ADD COLUMN config JSONB;
ALTER TABLE dummy_runs ADD COLUMN cache_key TEXT;
ALTER TABLE dummy_runs ADD COLUMN provider TEXT;
ALTER TABLE dummy_runs ADD COLUMN input_tokens INTEGER;
ALTER TABLE dummy_runs ADD COLUMN output_tokens INTEGER;
ALTER TABLE dummy_runs ADD COLUMN cost_usd NUMERIC(12, 6);
ALTER TABLE dummy_runs ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE INDEX dummy_runs_cache_idx ON dummy_runs (cache_key) WHERE status = 'done';
CREATE INDEX dummy_runs_created_idx ON dummy_runs (created_at);
