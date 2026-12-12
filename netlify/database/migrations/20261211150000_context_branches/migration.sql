-- Branches: a context can be a branch of another one, a copy of its docs with
-- changes, shown under it. The original's docs never change.
ALTER TABLE contexts ADD COLUMN parent_id TEXT REFERENCES contexts(id) ON DELETE SET NULL;
CREATE INDEX contexts_parent_idx ON contexts (parent_id) WHERE parent_id IS NOT NULL;

-- Reruns with answers were saved as "<name> + team answers": make them branches of "<name>".
UPDATE contexts b SET parent_id = p.id, name = 'with team answers'
FROM contexts p
WHERE b.user_id = p.user_id AND b.id <> p.id AND b.name = p.name || ' + team answers';
