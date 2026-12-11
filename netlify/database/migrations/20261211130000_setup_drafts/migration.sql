-- Named setups are replaced by one automatically saved draft per user: the
-- task, docs and dummy picks they were last working on in the setup wizard.
DROP TABLE IF EXISTS saved_setups;

CREATE TABLE setup_drafts (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  task TEXT NOT NULL,
  docs JSONB NOT NULL,
  dummies JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
