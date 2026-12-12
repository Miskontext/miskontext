import { getDatabase } from "@netlify/database";
import { LEGACY, LEVELS, LEVEL_IDS, isLegacy, isLevel, type DummyMeta, type SavedCustomDummy } from "../../shared/dummies.ts";
import type {
  Doc,
  DummyReport,
  DummyRunView,
  DummyStatus,
  RunSummary,
  RunView,
  CompareView,
  ContextSummary,
  SavedContext,
  Settings,
} from "../../shared/schema.ts";
import type { DummyConfig } from "./config.ts";
import { normTask } from "../../shared/compare.ts";
import { compareKey, docsFingerprint } from "./contexts.ts";

export const db = getDatabase();

interface RunRow {
  id: string;
  task: string;
  docs: Doc[];
  created_at: Date | string;
  parent_run_id: string | null;
  context_id?: string | null;
  user_id?: string | null;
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
// How long an own-model lane waits for its owner's browser.
const EXTERNAL_WAIT_MS = 30 * 60 * 1000;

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
  contextId?: string | null;
}): Promise<{ queued: number }> {
  const client = await db.pool.connect();
  let queued = 0;
  try {
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO runs (id, task, docs, parent_run_id, user_id, visitor_hash, claim_hash, context_id) VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8)",
      [input.id, input.task, JSON.stringify(input.docs), input.parentRunId, input.userId, input.visitorHash, input.claimHash, input.contextId ?? null],
    );
    for (const d of input.dummies) {
      // Own-model lanes wait for the owner's browser, and are never served from the cache.
      if (d.config.external) {
        await client.query(
          "INSERT INTO dummy_runs (run_id, dummy, status, config) VALUES ($1, $2, 'external', $3::jsonb)",
          [input.id, d.id, JSON.stringify(d.config)],
        );
        continue;
      }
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
    const age = Date.now() - new Date(r.updated_at).getTime();
    const stale = pending && age > STALE_MS;
    // An own-model lane whose owner closed the tab: stop waiting so the page settles.
    const abandoned = r.status === "external" && age > EXTERNAL_WAIT_MS;
    return {
      dummy: r.dummy,
      meta: metaFor(r.dummy, r.config),
      status: stale || abandoned ? "error" : r.status,
      model: r.model,
      report: r.report,
      error: stale
        ? "This dummy took too long and gave up."
        : abandoned
          ? "The owner's model didn't report back. They can retry it from this page."
          : r.error,
      external: !!r.config?.external,
    };
  });
}

export async function getRun(id: string, viewerId: string | null = null): Promise<RunView | null> {
  const [run] = await db.sql<RunRow>`
    SELECT id, task, docs, created_at, parent_run_id, context_id, user_id FROM runs WHERE id = ${id}`;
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
    contextId: run.context_id ?? null,
    mine: !!viewerId && run.user_id === viewerId,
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
    UPDATE dummy_runs
    SET status = CASE WHEN jsonb_typeof(config -> 'external') = 'object' THEN 'external' ELSE 'queued' END,
        error = NULL, updated_at = NOW()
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

// ---------- Own-model lanes (run from the owner's browser) ----------

export async function getExternalLane(runId: string, dummy: string) {
  const [row] = await db.sql<{ status: DummyStatus; config: DummyConfig | null; task: string; docs: Doc[]; user_id: string | null }>`
    SELECT d.status, d.config, r.task, r.docs, r.user_id
    FROM dummy_runs d JOIN runs r ON r.id = d.run_id
    WHERE d.run_id = ${runId} AND d.dummy = ${dummy}`;
  return row ?? null;
}

/** Saves an own-model lane's result. Only a lane still waiting accepts one, so it can't be overwritten. */
export async function finishExternal(
  runId: string,
  dummy: string,
  result: { report: DummyReport } | { error: string },
  usage: { model: string; inputTokens: number; outputTokens: number },
): Promise<boolean> {
  const rows =
    "report" in result
      ? await db.sql<{ dummy: string }>`
          UPDATE dummy_runs
          SET status = 'done', report = ${JSON.stringify(result.report)}::jsonb, error = NULL, model = ${usage.model},
              provider = 'own', input_tokens = ${usage.inputTokens}, output_tokens = ${usage.outputTokens},
              cost_usd = 0, updated_at = NOW()
          WHERE run_id = ${runId} AND dummy = ${dummy} AND status = 'external'
          RETURNING dummy`
      : await db.sql<{ dummy: string }>`
          UPDATE dummy_runs
          SET status = 'error', error = ${result.error}, model = ${usage.model}, provider = 'own', updated_at = NOW()
          WHERE run_id = ${runId} AND dummy = ${dummy} AND status = 'external'
          RETURNING dummy`;
  return rows.length > 0;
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

export async function listUserRuns(userId: string, limit = 60): Promise<RunSummary[]> {
  const runs = await db.sql<
    RunRow & {
      doc_names: string[] | null;
      context_name: string | null;
      context_parent_id: string | null;
      context_parent_name: string | null;
      docs_hash: string;
    }
  >`
    SELECT r.id, r.task, r.created_at, r.parent_run_id, c.id AS context_id, c.name AS context_name,
      p.id AS context_parent_id, p.name AS context_parent_name,
      md5(r.docs::text) AS docs_hash,
      (SELECT array_agg(d->>'name') FROM jsonb_array_elements(r.docs) d) AS doc_names
    FROM runs r LEFT JOIN contexts c ON c.id = r.context_id AND c.user_id = ${userId}
      LEFT JOIN contexts p ON p.id = c.parent_id
    WHERE r.user_id = ${userId} ORDER BY r.created_at DESC LIMIT ${limit}`;
  if (runs.length === 0) return [];
  const ids = runs.map((r) => r.id);
  const dummies = await db.sql<DummyRow & { run_id: string }>`
    SELECT run_id, dummy, status, report, config FROM dummy_runs WHERE run_id = ANY(${ids}) ORDER BY created_at, dummy`;
  const fingerprints = await fingerprintsFor(userId, runs.map((r) => r.docs_hash));
  return runs.map((r) => ({
    id: r.id,
    task: r.task,
    createdAt: new Date(r.created_at).toISOString(),
    parentRunId: r.parent_run_id,
    docNames: r.doc_names ?? [],
    contextId: r.context_id ?? null,
    contextName: r.context_name ?? null,
    contextParentId: r.context_parent_id ?? null,
    contextParentName: r.context_parent_name ?? null,
    compareKey: compareKey(fingerprints.get(r.docs_hash) ?? r.docs_hash, r.task),
    dummies: dummies
      .filter((d) => d.run_id === r.id)
      .sort((a, b) => dummyOrder(a.dummy) - dummyOrder(b.dummy))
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

/**
 * Docs fingerprints (whitespace ignored) for exact doc hashes, reading each distinct doc set
 * only once, so listing runs doesn't send every run's docs over the wire.
 */
async function fingerprintsFor(userId: string, hashes: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(hashes)];
  if (unique.length === 0) return new Map();
  const rows = await db.sql<{ h: string; docs: Doc[] }>`
    SELECT DISTINCT ON (md5(docs::text)) md5(docs::text) AS h, docs
    FROM runs WHERE user_id = ${userId} AND md5(docs::text) = ANY(${unique})`;
  return new Map(rows.map((r) => [r.h, docsFingerprint(r.docs)]));
}

/** The user's runs with the same docs (whitespace ignored) and task as one of theirs, newest first. */
export async function findSameRuns(userId: string, runId: string, limit = 40): Promise<string[] | null> {
  const [run] = await db.sql<{ task: string; docs: Doc[] }>`
    SELECT task, docs FROM runs WHERE id = ${runId} AND user_id = ${userId}`;
  if (!run) return null;
  const fingerprint = docsFingerprint(run.docs);
  const candidates = await db.sql<{ id: string; h: string }>`
    SELECT id, md5(docs::text) AS h FROM runs
    WHERE user_id = ${userId} AND lower(regexp_replace(btrim(task), '[[:space:]]+', ' ', 'g')) = ${normTask(run.task)}
    ORDER BY created_at DESC LIMIT 200`;
  const fingerprints = await fingerprintsFor(userId, candidates.map((c) => c.h));
  return candidates.filter((c) => fingerprints.get(c.h) === fingerprint).slice(0, limit).map((c) => c.id);
}

export async function getComparison(userId: string, runId: string): Promise<CompareView | null> {
  const ids = await findSameRuns(userId, runId);
  if (!ids) return null;
  const runs = await db.sql<{ id: string; task: string; created_at: Date | string }>`
    SELECT id, task, created_at FROM runs WHERE id = ANY(${ids}) ORDER BY created_at DESC`;
  const lanes = await db.sql<DummyRow & { run_id: string; provider: string | null }>`
    SELECT run_id, dummy, status, model, report, config, provider, updated_at
    FROM dummy_runs WHERE run_id = ANY(${ids}) ORDER BY created_at, dummy`;
  const newest = runs[0]!;
  const [{ docs }] = (await db.sql<{ docs: Doc[] }>`SELECT docs FROM runs WHERE id = ${newest.id}`) as [{ docs: Doc[] }];
  return {
    task: newest.task,
    docs,
    runs: runs.map((r) => ({
      id: r.id,
      createdAt: new Date(r.created_at).toISOString(),
      lanes: lanes
        .filter((l) => l.run_id === r.id)
        .sort((a, b) => dummyOrder(a.dummy) - dummyOrder(b.dummy))
        .map((l) => {
          const crashSteps = l.report?.steps.filter((s) => s.outcome === "crash") ?? [];
          return {
            dummy: l.dummy,
            meta: metaFor(l.dummy, l.config),
            // Own-model lanes name the user's model, not the hosted default in their config.
            model: l.config?.external ? `own:${l.config.external.model}` : (l.config?.model ?? l.model ?? null),
            status: l.status,
            reused: l.provider === "cache",
            crashes: l.status === "done" && l.report ? crashSteps.length : null,
            verdict: l.status === "done" ? (l.report?.verdict ?? null) : null,
            questions: crashSteps.map((s) => s.question ?? "").filter((q) => q.trim()),
            contradictions: (l.report?.contradictions ?? []).map((c) => `${c.a} ${c.b} ${c.note}`),
          };
        }),
    })),
  };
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

/**
 * Adds runs this browser made before signing in to the account. Only runs with
 * no owner that were started with the same browser token, so a leaked run link
 * can't be claimed by someone else.
 */
/** Adds this browser's anonymous runs to the account. Returns their ids and docs, oldest first. */
export async function claimRuns(
  userId: string,
  runIds: string[],
  claimHash: string,
): Promise<{ id: string; docs: Doc[] }[]> {
  if (runIds.length === 0) return [];
  const rows = await db.sql<{ id: string; docs: Doc[]; created_at: Date | string }>`
    UPDATE runs SET user_id = ${userId}
    WHERE id = ANY(${runIds}) AND user_id IS NULL AND claim_hash = ${claimHash}
    RETURNING id, docs, created_at`;
  return rows
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    .map((r) => ({ id: r.id, docs: r.docs }));
}

// ---------- Saved contexts ----------

/**
 * Saves the docs of a signed-in user's run as a context and returns its id:
 * identical docs reuse their context, anything else becomes a new one, a branch
 * when parentId is set (null once the user has MAX_CONTEXTS).
 */
export async function saveContextForRun(
  userId: string,
  docs: Doc[],
  opts: {
    name: string;
    parentId?: string | null;
    fingerprint: string;
    legacyFingerprint: string;
    newId: string;
    max: number;
  },
): Promise<string | null> {
  // Same docs: reuse that context. Contexts saved before whitespace was ignored
  // match by their old fingerprint and move to the new one.
  const [same] = await db.sql<{ id: string; fingerprint: string }>`
    SELECT id, fingerprint FROM contexts
    WHERE user_id = ${userId} AND fingerprint IN (${opts.fingerprint}, ${opts.legacyFingerprint})
    ORDER BY (fingerprint = ${opts.fingerprint}) DESC LIMIT 1`;
  if (same) {
    await db.sql`
      UPDATE contexts SET last_used_at = NOW(),
        fingerprint = CASE WHEN EXISTS (SELECT 1 FROM contexts WHERE user_id = ${userId} AND fingerprint = ${opts.fingerprint})
                           THEN fingerprint ELSE ${opts.fingerprint} END
      WHERE id = ${same.id}`;
    return same.id;
  }

  // Different docs are a different context: a saved context's docs never change.
  const [count] = await db.sql<{ n: string }>`SELECT COUNT(*) AS n FROM contexts WHERE user_id = ${userId}`;
  if (Number(count?.n ?? 0) >= opts.max) return null;
  const [row] = await db.sql<{ id: string }>`
    INSERT INTO contexts (id, user_id, name, docs, fingerprint, parent_id)
    VALUES (${opts.newId}, ${userId}, ${opts.name}, ${JSON.stringify(docs)}::jsonb, ${opts.fingerprint}, ${opts.parentId ?? null})
    ON CONFLICT (user_id, fingerprint) DO UPDATE SET last_used_at = NOW()
    RETURNING id`;
  return row?.id ?? null;
}

/**
 * The original a new branch goes under: the given context, or the original it is itself a
 * branch of (branches sit one level deep). From a context id, or from a run's context.
 * Null if it isn't this user's.
 */
export async function branchRoot(userId: string, from: { contextId?: string | null; runId?: string | null }) {
  const [row] = from.runId
    ? await db.sql<{ id: string }>`
        SELECT COALESCE(c.parent_id, c.id) AS id FROM runs r JOIN contexts c ON c.id = r.context_id
        WHERE r.id = ${from.runId} AND c.user_id = ${userId}`
    : from.contextId
      ? await db.sql<{ id: string }>`
          SELECT COALESCE(parent_id, id) AS id FROM contexts WHERE id = ${from.contextId} AND user_id = ${userId}`
      : [];
  return row?.id ?? null;
}

/** Names of the branches of one context, for naming a new one. */
export async function listBranchNames(userId: string, parentId: string): Promise<string[]> {
  const rows = await db.sql<{ name: string }>`SELECT name FROM contexts WHERE user_id = ${userId} AND parent_id = ${parentId}`;
  return rows.map((r) => r.name);
}

export async function setRunContext(runId: string, contextId: string) {
  await db.sql`UPDATE runs SET context_id = ${contextId} WHERE id = ${runId}`;
}

type ContextRow = {
  id: string;
  name: string;
  parent_id: string | null;
  parent_name: string | null;
  doc_count: number;
  chars: string | number;
  doc_names: string[];
  runs: string | number;
  created_at: Date | string;
  last_used_at: Date | string;
};

const toSummary = (r: ContextRow): ContextSummary => ({
  id: r.id,
  name: r.name,
  parentId: r.parent_id ?? null,
  parentName: r.parent_name ?? null,
  docCount: Number(r.doc_count),
  chars: Number(r.chars),
  docNames: r.doc_names ?? [],
  runs: Number(r.runs),
  createdAt: new Date(r.created_at).toISOString(),
  lastUsedAt: new Date(r.last_used_at).toISOString(),
});

export async function listContexts(userId: string): Promise<ContextSummary[]> {
  const rows = await db.sql<ContextRow>`
    SELECT c.id, c.name, c.parent_id, p.name AS parent_name, jsonb_array_length(c.docs) AS doc_count,
      (SELECT COALESCE(SUM(length(d->>'content')), 0) FROM jsonb_array_elements(c.docs) d) AS chars,
      (SELECT COALESCE(array_agg(d->>'name'), '{}') FROM jsonb_array_elements(c.docs) d) AS doc_names,
      (SELECT COUNT(*) FROM runs r WHERE r.context_id = c.id) AS runs,
      c.created_at, c.last_used_at
    FROM contexts c LEFT JOIN contexts p ON p.id = c.parent_id
    WHERE c.user_id = ${userId}
    ORDER BY c.last_used_at DESC`;
  return rows.map(toSummary);
}

/** One of the user's contexts with its docs; null if it isn't theirs. */
export async function getContext(userId: string, id: string): Promise<SavedContext | null> {
  const [r] = await db.sql<ContextRow & { docs: Doc[] }>`
    SELECT c.id, c.name, c.parent_id, p.name AS parent_name, c.docs, jsonb_array_length(c.docs) AS doc_count,
      (SELECT COALESCE(SUM(length(d->>'content')), 0) FROM jsonb_array_elements(c.docs) d) AS chars,
      (SELECT COALESCE(array_agg(d->>'name'), '{}') FROM jsonb_array_elements(c.docs) d) AS doc_names,
      (SELECT COUNT(*) FROM runs r WHERE r.context_id = c.id) AS runs,
      c.created_at, c.last_used_at
    FROM contexts c LEFT JOIN contexts p ON p.id = c.parent_id
    WHERE c.id = ${id} AND c.user_id = ${userId}`;
  return r ? { ...toSummary(r), docs: r.docs } : null;
}

export async function renameContext(userId: string, id: string, name: string): Promise<boolean> {
  const rows = await db.sql<{ id: string }>`
    UPDATE contexts SET name = ${name} WHERE id = ${id} AND user_id = ${userId} RETURNING id`;
  return rows.length > 0;
}

export async function deleteContext(userId: string, id: string): Promise<boolean> {
  // Its branches stay, on their own, with names that still say where they came from.
  await db.sql`
    UPDATE contexts b SET parent_id = NULL, name = left(p.name || ' › ' || b.name, 80)
    FROM contexts p WHERE p.id = ${id} AND p.user_id = ${userId} AND b.parent_id = p.id`;
  const rows = await db.sql<{ id: string }>`DELETE FROM contexts WHERE id = ${id} AND user_id = ${userId} RETURNING id`;
  return rows.length > 0;
}

// ---------- Home page example ----------

/**
 * The run the home page shows as "a finished crash test": the owner's latest
 * fully finished run of a sample project, preferring a rerun with answers.
 */
export async function findExampleRunId(sampleTasks: string[]): Promise<string | null> {
  const [row] = await db.sql<{ id: string }>`
    SELECT r.id FROM runs r JOIN users u ON u.id = r.user_id
    WHERE u.role = 'owner' AND r.task = ANY(${sampleTasks})
      AND EXISTS (SELECT 1 FROM dummy_runs d WHERE d.run_id = r.id)
      AND NOT EXISTS (SELECT 1 FROM dummy_runs d WHERE d.run_id = r.id AND d.status <> 'done')
    ORDER BY (r.parent_run_id IS NOT NULL) DESC, r.created_at DESC
    LIMIT 1`;
  return row?.id ?? null;
}
