-- A crash-test run: one task tested against one set of context docs.
CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  task TEXT NOT NULL,
  docs JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One row per dummy in a run. The worker fills `report` as each dummy finishes,
-- so the UI can show dummies crashing one by one.
CREATE TABLE dummy_runs (
  run_id TEXT NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  dummy TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  model TEXT,
  report JSONB,
  error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (run_id, dummy)
);
