-- Named setups a signed-in user can save and load: task, docs and dummy picks.
CREATE TABLE saved_setups (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  task TEXT NOT NULL,
  docs JSONB NOT NULL,
  dummies JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX saved_setups_user_idx ON saved_setups (user_id, updated_at DESC);
