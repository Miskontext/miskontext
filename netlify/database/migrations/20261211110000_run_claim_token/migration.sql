-- A hash of a random token kept in the browser that started an anonymous run,
-- so that browser (and only it) can add the run to an account after signing in.
ALTER TABLE runs ADD COLUMN claim_hash TEXT;
CREATE INDEX runs_claim_idx ON runs (claim_hash) WHERE user_id IS NULL;
