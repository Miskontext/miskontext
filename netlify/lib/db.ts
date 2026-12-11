import { getDatabase } from "@netlify/database";
import { LEGACY, LEVELS, LEVEL_IDS, isLegacy, isLevel, type DummyMeta, type SavedCustomDummy } from "../../shared/dummies.ts";
import type {
  Doc,
  DummyReport,
  DummyRunView,
  DummyStatus,
  RunSummary,
  RunView,
  SavedSetup,
  SetupInput,
  Settings,
} from "../../shared/schema.ts";
import type { DummyConfig } from "./config.ts";

export const db = getDatabase();

interface RunRow {
  id: string;
  task: string;
  docs: Doc[];
  created_at: Date | string;
  parent_run_id: string | null;
}

interface DummyRow {
  dummy: string;
  status: DummyStatus;
  model: string | null;
  report: DummyReport | null;
  error: string | null;
  config: DummyConfig | null;
  updated_at: Date | string;
}

// A dummy still pending after this long has lost its worker (crash or timeout).
const STALE_MS = 5 * 60 * 1000;

/** Levels first (trainee → senior), then old dummies, then custom ones. */
function dummyOrder(id: string): number {
  if (isLevel(id)) return LEVEL_IDS.indexOf(id);
  if (isLegacy(id)) return 10;
  return 20;
}

/** Display info for a dummy, from its snapshot or, for old rows, its id. */
export function metaFor(dummy: string, config: DummyConfig | null): DummyMeta {
  if (config?.meta) return config.meta;
  if (isLevel(dummy)) return LEVELS[dummy];
  if (isLegacy(dummy)) return LEGACY[dummy];
  return { label: "Custom dummy", emoji: "🧪", blurb: "" };
}

export async function runExists(id: string): Promise<boolean> {
  const rows = await db.sql<{ id: string }>`SELECT id FROM runs WHERE id = ${id}`;
  return rows.length > 0;
}

export interface NewDummy {
  id: string;
  config: DummyConfig;
  cacheKey: string;
}

/** Creates a run. Dummies whose exact input ran before reuse that report for free. */
export async function createRun(input: {
  id: string;
  task: string;
  docs: Doc[];
  dummies: NewDummy[];
  parentRunId: string | null;
  userId: string | null;
  visitorHash: string | null;
  claimHash: string | null;
}): Promise<{ queued: number }> {
  const client = await db.pool.connect();
  let queued = 0;
  try {
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO runs (id, task, docs, parent_run_id, user_id, visitor_hash, claim_hash) VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7)",
      [input.id, input.task, JSON.stringify(input.docs), input.parentRunId, input.userId, input.visitorHash, input.claimHash],
    );
    for (const d of input.dummies) {
      const cached = await client.query<{ model: string | null; report: DummyReport }>(
        "SELECT model, report FROM dummy_runs WHERE cache_key = $1 AND status = 'done' ORDER BY updated_at DESC LIMIT 1",
        [d.cacheKey],
      );
      const hit = cached.rows[0];
      if (hit) {
        await client.query(
          `INSERT INTO dummy_runs (run_id, dummy, status, model, report, config, cache_key, provider, cost_usd)
           VALUES ($1, $2, 'done', $3, $4::jsonb, $5::jsonb, $6, 'cache', 0)`,
          [input.id, d.id, hit.model, JSON.stringify(hit.report), JSON.stringify(d.config), d.cacheKey],
        );
      } else {
        queued++;
        await client.query(
          "INSERT INTO dummy_runs (run_id, dummy, config, cache_key) VALUES ($1, $2, $3::jsonb, $4)",
          [input.id, d.id, JSON.stringify(d.config), d.cacheKey],
        );
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return { queued };
}

async function getDummies(runId: string): Promise<DummyRunView[]> {
  const rows = await db.sql<DummyRow>`
    SELECT dummy, status, model, report, error, config, updated_at
    FROM dummy_runs WHERE run_id = ${runId} ORDER BY created_at, dummy`;
  return rows.sort((a, b) => dummyOrder(a.dummy) - dummyOrder(b.dummy)).map((r) => {
    const pending = r.status === "queued" || r.status === "running";
    const stale = pending && Date.now() - new Date(r.updated_at).getTime() > STALE_MS;
    return {
      dummy: r.dummy,
      meta: metaFor(r.dummy, r.config),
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

/** Each dummy's stored setup in a run, so reruns of shared links can reuse it. */
export async function getRunDummyConfigs(id: string): Promise<Map<string, DummyConfig>> {
  const rows = await db.sql<{ dummy: string; config: DummyConfig | null }>`
    SELECT dummy, config FROM dummy_runs WHERE run_id = ${id}`;
  return new Map(rows.filter((r) => r.config).map((r) => [r.dummy, r.config!]));
}

// Atomically moves a run's queued dummies to 'running' and returns them, so a
// repeated or retried worker call never re-runs (and re-bills) a dummy.
export async function claimQueuedDummies(
  runId: string,
): Promise<{ task: string; docs: Doc[]; dummies: { id: string; config: DummyConfig | null }[] } | null> {
  const [run] = await db.sql<RunRow>`SELECT id, task, docs FROM runs WHERE id = ${runId}`;
  if (!run) return null;
  const claimed = await db.sql<{ dummy: string; config: DummyConfig | null }>`
    UPDATE dummy_runs SET status = 'running', updated_at = NOW()
    WHERE run_id = ${runId} AND status = 'queued'
    RETURNING dummy, config`;
  return { task: run.task, docs: run.docs, dummies: claimed.map((r) => ({ id: r.dummy, config: r.config })) };
}

// Puts failed (or stuck) dummies back in the queue for another worker call.
export async function requeueFailed(runId: string): Promise<number> {
  const rows = await db.sql<{ dummy: string }>`
    UPDATE dummy_runs SET status = 'queued', error = NULL, updated_at = NOW()
    WHERE run_id = ${runId}
      AND (status = 'error'
        OR (status IN ('queued', 'running') AND updated_at < NOW() - INTERVAL '5 minutes'))
    RETURNING dummy`;
  return rows.length;
}

export interface Usage {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/** `cacheable: false` (e.g. a fallback model answered) keeps the report out of the reuse cache. */
export async function saveDummyReport(runId: string, dummy: string, report: DummyReport, usage: Usage, cacheable = true) {
  await db.sql`
    UPDATE dummy_runs
    SET status = 'done', cache_key = CASE WHEN ${cacheable} THEN cache_key ELSE NULL END, model = ${usage.model}, report = ${JSON.stringify(report)}::jsonb, error = NULL,
        provider = ${usage.provider}, input_tokens = ${usage.inputTokens}, output_tokens = ${usage.outputTokens},
        cost_usd = ${usage.costUsd}, updated_at = NOW()
    WHERE run_id = ${runId} AND dummy = ${dummy}`;
}

export async function saveDummyError(runId: string, dummy: string, message: string, usage?: Usage) {
  await db.sql`
    UPDATE dummy_runs
    SET status = 'error', error = ${message}, updated_at = NOW(),
        provider = COALESCE(${usage?.provider ?? null}, provider),
        input_tokens = COALESCE(input_tokens, 0) + ${usage?.inputTokens ?? 0},
        output_tokens = COALESCE(output_tokens, 0) + ${usage?.outputTokens ?? 0},
        cost_usd = COALESCE(cost_usd, 0) + ${usage?.costUsd ?? 0}
    WHERE run_id = ${runId} AND dummy = ${dummy}`;
}

// ---------- Limits and spend ----------

export async function runsToday(by: { userId: string } | { visitorHash: string }): Promise<number> {
  const rows =
    "userId" in by
      ? await db.sql<{ n: string }>`
          SELECT COUNT(*) AS n FROM runs WHERE user_id = ${by.userId} AND created_at >= date_trunc('day', NOW())`
      : await db.sql<{ n: string }>`
          SELECT COUNT(*) AS n FROM runs WHERE visitor_hash = ${by.visitorHash} AND user_id IS NULL
            AND created_at >= date_trunc('day', NOW())`;
  return Number(rows[0]?.n ?? 0);
}

/** Today's AI spend on runs not started by the owner. */
export async function publicCostToday(): Promise<number> {
  const rows = await db.sql<{ total: string | null }>`
    SELECT SUM(dr.cost_usd) AS total
    FROM dummy_runs dr JOIN runs r ON r.id = dr.run_id LEFT JOIN users u ON u.id = r.user_id
    WHERE dr.created_at >= date_trunc('day', NOW()) AND (u.role IS NULL OR u.role <> 'owner')`;
  return Number(rows[0]?.total ?? 0);
}

/** AI Gateway spend since `since`, in USD. */
export async function gatewaySpendSince(since: Date): Promise<number> {
  const rows = await db.sql<{ total: string | null }>`
    SELECT SUM(cost_usd) AS total FROM dummy_runs WHERE provider = 'gateway' AND created_at >= ${since.toISOString()}`;
  return Number(rows[0]?.total ?? 0);
}

export async function userUsageSince(userId: string, since: Date): Promise<{ runs: number; costUsd: number }> {
  const [row] = await db.sql<{ runs: string; cost: string | null }>`
    SELECT COUNT(DISTINCT r.id) AS runs, SUM(dr.cost_usd) AS cost
    FROM runs r LEFT JOIN dummy_runs dr ON dr.run_id = r.id
    WHERE r.user_id = ${userId} AND r.created_at >= ${since.toISOString()}`;
  return { runs: Number(row?.runs ?? 0), costUsd: Number(row?.cost ?? 0) };
}

// ---------- Accounts ----------

export async function listUserRuns(userId: string, limit = 30): Promise<RunSummary[]> {
  const runs = await db.sql<RunRow & { doc_names: string[] | null }>`
    SELECT id, task, created_at, parent_run_id,
      (SELECT array_agg(d->>'name') FROM jsonb_array_elements(docs) d) AS doc_names
    FROM runs WHERE user_id = ${userId} ORDER BY created_at DESC LIMIT ${limit}`;
  if (runs.length === 0) return [];
  const ids = runs.map((r) => r.id);
  const dummies = await db.sql<DummyRow & { run_id: string }>`
    SELECT run_id, dummy, status, report, config FROM dummy_runs WHERE run_id = ANY(${ids}) ORDER BY created_at, dummy`;
  return runs.map((r) => ({
    id: r.id,
    task: r.task,
    createdAt: new Date(r.created_at).toISOString(),
    parentRunId: r.parent_run_id,
    docNames: r.doc_names ?? [],
    dummies: dummies
      .filter((d) => d.run_id === r.id)
      .map((d) => {
        const meta = metaFor(d.dummy, d.config);
        return {
          emoji: meta.emoji,
          label: meta.label,
          status: d.status,
          crashes: d.report ? d.report.steps.filter((s) => s.outcome === "crash").length : null,
        };
      }),
  }));
}

export async function getSettings(userId: string): Promise<Settings> {
  const [row] = await db.sql<{ settings: Settings }>`SELECT settings FROM users WHERE id = ${userId}`;
  return row?.settings ?? {};
}

export async function saveSettings(userId: string, settings: Settings) {
  await db.sql`UPDATE users SET settings = settings || ${JSON.stringify(settings)}::jsonb WHERE id = ${userId}`;
}

export async function listCustomDummies(userId: string): Promise<SavedCustomDummy[]> {
  const rows = await db.sql<{ id: string; config: Omit<SavedCustomDummy, "id"> }>`
    SELECT id, config FROM custom_dummies WHERE user_id = ${userId} ORDER BY created_at`;
  return rows.map((r) => ({ ...r.config, id: r.id }));
}

export async function saveCustomDummy(userId: string, id: string, config: Omit<SavedCustomDummy, "id">) {
  await db.sql`
    INSERT INTO custom_dummies (id, user_id, config) VALUES (${id}, ${userId}, ${JSON.stringify(config)}::jsonb)
    ON CONFLICT (id) DO UPDATE SET config = EXCLUDED.config, updated_at = NOW()
    WHERE custom_dummies.user_id = ${userId}`;
}

export async function deleteCustomDummy(userId: string, id: string): Promise<boolean> {
  const rows = await db.sql<{ id: string }>`
    DELETE FROM custom_dummies WHERE id = ${id} AND user_id = ${userId} RETURNING id`;
  return rows.length > 0;
}

// ---------- Saved setups ----------

export async function listSetups(userId: string): Promise<SavedSetup[]> {
  const rows = await db.sql<{ id: string; name: string; task: string; docs: Doc[]; dummies: string[]; updated_at: Date | string }>`
    SELECT id, name, task, docs, dummies, updated_at FROM saved_setups
    WHERE user_id = ${userId} ORDER BY updated_at DESC`;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    task: r.task,
    docs: r.docs,
    dummies: r.dummies,
    updatedAt: new Date(r.updated_at).toISOString(),
  }));
}

/** Creates or overwrites (same name) a setup. */
export async function saveSetup(userId: string, id: string, s: SetupInput): Promise<string> {
  const [existing] = await db.sql<{ id: string }>`
    SELECT id FROM saved_setups WHERE user_id = ${userId} AND lower(name) = lower(${s.name})`;
  if (existing) {
    await db.sql`
      UPDATE saved_setups SET task = ${s.task}, docs = ${JSON.stringify(s.docs)}::jsonb,
        dummies = ${JSON.stringify(s.dummies)}::jsonb, updated_at = NOW()
      WHERE id = ${existing.id} AND user_id = ${userId}`;
    return existing.id;
  }
  await db.sql`
    INSERT INTO saved_setups (id, user_id, name, task, docs, dummies)
    VALUES (${id}, ${userId}, ${s.name}, ${s.task}, ${JSON.stringify(s.docs)}::jsonb, ${JSON.stringify(s.dummies)}::jsonb)`;
  return id;
}

export async function deleteSetup(userId: string, id: string): Promise<boolean> {
  const rows = await db.sql<{ id: string }>`DELETE FROM saved_setups WHERE id = ${id} AND user_id = ${userId} RETURNING id`;
  return rows.length > 0;
}

/**
 * Adds runs this browser made before signing in to the account. Only runs with
 * no owner that were started with the same browser token, so a leaked run link
 * can't be claimed by someone else.
 */
export async function claimRuns(userId: string, runIds: string[], claimHash: string): Promise<number> {
  if (runIds.length === 0) return 0;
  const rows = await db.sql<{ id: string }>`
    UPDATE runs SET user_id = ${userId}
    WHERE id = ANY(${runIds}) AND user_id IS NULL AND claim_hash = ${claimHash}
    RETURNING id`;
  return rows.length;
}

// ---------- Site settings ----------

export async function getExampleRunId(): Promise<string | null> {
  const [row] = await db.sql<{ value: { runId?: string } }>`SELECT value FROM site_settings WHERE key = 'example_run'`;
  return row?.value.runId ?? null;
}

export async function setExampleRunId(runId: string) {
  await db.sql`
    INSERT INTO site_settings (key, value) VALUES ('example_run', ${JSON.stringify({ runId })}::jsonb)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
}
