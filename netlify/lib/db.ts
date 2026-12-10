import { getDatabase } from "@netlify/database";
import type { DummyId } from "../../shared/dummies.ts";
import type { Doc, DummyReport, DummyRunView, DummyStatus, RunView } from "../../shared/schema.ts";

export const db = getDatabase();

interface RunRow {
  id: string;
  task: string;
  docs: Doc[];
  created_at: Date | string;
  parent_run_id: string | null;
}

interface DummyRow {
  dummy: DummyId;
  status: DummyStatus;
  model: string | null;
  report: DummyReport | null;
  error: string | null;
  updated_at: Date | string;
}

// A dummy still pending after this long has lost its worker (crash or timeout).
const STALE_MS = 5 * 60 * 1000;

export async function runExists(id: string): Promise<boolean> {
  const rows = await db.sql<{ id: string }>`SELECT id FROM runs WHERE id = ${id}`;
  return rows.length > 0;
}

export async function createRun(
  id: string,
  task: string,
  docs: Doc[],
  dummies: DummyId[],
  parentRunId: string | null,
) {
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO runs (id, task, docs, parent_run_id) VALUES ($1, $2, $3::jsonb, $4)",
      [id, task, JSON.stringify(docs), parentRunId],
    );
    for (const dummy of dummies) {
      await client.query("INSERT INTO dummy_runs (run_id, dummy) VALUES ($1, $2)", [id, dummy]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function getDummies(runId: string): Promise<DummyRunView[]> {
  const rows = await db.sql<DummyRow>`
    SELECT dummy, status, model, report, error, updated_at
    FROM dummy_runs WHERE run_id = ${runId} ORDER BY dummy`;
  return rows.map((r) => {
    const pending = r.status === "queued" || r.status === "running";
    const stale = pending && Date.now() - new Date(r.updated_at).getTime() > STALE_MS;
    return {
      dummy: r.dummy,
      status: stale ? "error" : r.status,
      model: r.model,
      report: r.report,
      error: stale ? "This dummy took too long and gave up." : r.error,
    };
  });
}

export async function getRun(id: string): Promise<RunView | null> {
  const [run] = await db.sql<RunRow>`
    SELECT id, task, docs, created_at, parent_run_id FROM runs WHERE id = ${id}`;
  if (!run) return null;
  const [dummies, parentDummies] = await Promise.all([
    getDummies(id),
    run.parent_run_id ? getDummies(run.parent_run_id) : Promise.resolve(null),
  ]);
  return {
    id: run.id,
    task: run.task,
    docs: run.docs,
    createdAt: new Date(run.created_at).toISOString(),
    dummies,
    parent: run.parent_run_id && parentDummies ? { id: run.parent_run_id, dummies: parentDummies } : null,
  };
}

// Atomically moves a run's queued dummies to 'running' and returns them, so a
// repeated or retried worker call never re-runs (and re-bills) a dummy.
export async function claimQueuedDummies(
  runId: string,
): Promise<{ task: string; docs: Doc[]; dummies: DummyId[] } | null> {
  const [run] = await db.sql<RunRow>`SELECT id, task, docs FROM runs WHERE id = ${runId}`;
  if (!run) return null;
  const claimed = await db.sql<{ dummy: DummyId }>`
    UPDATE dummy_runs SET status = 'running', updated_at = NOW()
    WHERE run_id = ${runId} AND status = 'queued'
    RETURNING dummy`;
  return { task: run.task, docs: run.docs, dummies: claimed.map((r) => r.dummy) };
}

// Puts failed (or stuck) dummies back in the queue for another worker call.
export async function requeueFailed(runId: string): Promise<number> {
  const rows = await db.sql<{ dummy: DummyId }>`
    UPDATE dummy_runs SET status = 'queued', error = NULL, updated_at = NOW()
    WHERE run_id = ${runId}
      AND (status = 'error'
        OR (status IN ('queued', 'running') AND updated_at < NOW() - INTERVAL '5 minutes'))
    RETURNING dummy`;
  return rows.length;
}

export async function saveDummyReport(runId: string, dummy: DummyId, model: string, report: DummyReport) {
  await db.sql`
    UPDATE dummy_runs
    SET status = 'done', model = ${model}, report = ${JSON.stringify(report)}::jsonb,
        error = NULL, updated_at = NOW()
    WHERE run_id = ${runId} AND dummy = ${dummy}`;
}

export async function saveDummyError(runId: string, dummy: DummyId, message: string) {
  await db.sql`
    UPDATE dummy_runs SET status = 'error', error = ${message}, updated_at = NOW()
    WHERE run_id = ${runId} AND dummy = ${dummy}`;
}
