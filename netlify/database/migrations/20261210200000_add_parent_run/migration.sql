-- A rerun points at the run it improves on, so we can show before/after.
ALTER TABLE runs ADD COLUMN parent_run_id TEXT REFERENCES runs (id) ON DELETE SET NULL;
CREATE INDEX runs_parent_run_id_idx ON runs (parent_run_id);
