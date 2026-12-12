import type { Config, Context } from "@netlify/functions";
import { CreateRunSchema, MAX_CONTEXTS, type Doc } from "../../shared/schema.ts";
import { ANSWERS_BRANCH, contextName, docsFingerprint, legacyDocsFingerprint, nextEditName, uniqueName } from "../lib/contexts.ts";
import { getUser, isJsonRequest } from "../lib/auth.ts";
import { LIMITS, cacheKey, claimHash, resolveDummy, visitorHash, type DummyConfig } from "../lib/config.ts";
import { MODELS, OWNER_ONLY_THINKING } from "../../shared/dummies.ts";
import {
  createRun,
  getRunDummyConfigs,
  listCustomDummies,
  publicCostToday,
  runExists,
  runsToday,
  branchRoot,
  listBranchNames,
  saveContextForRun,
  saveSettings,
} from "../lib/db.ts";
import { startWorker } from "../lib/worker.ts";

const json = (body: unknown, status = 200) => Response.json(body, { status });

// POST /api/runs — check limits, store the task, docs and each dummy's setup,
// then hand the slow AI work to the background worker. Returns the run id.
export default async (req: Request, context: Context) => {
  try {
    return await handle(req, context);
  } catch (error) {
    // Log the real cause for the function logs; the visitor gets a short reference.
    const ref = crypto.randomUUID().slice(0, 8);
    console.error(`[runs] ${ref}`, error);
    return json({ error: `The server hit an error starting this run (ref ${ref}). Try again in a minute.` }, 500);
  }
};

async function handle(req: Request, context: Context): Promise<Response> {
  if (!isJsonRequest(req)) return json({ error: "Send JSON." }, 415);
  const parsed = CreateRunSchema.safeParse(await req.json().catch(() => undefined));
  if (!parsed.success) return json({ error: "Invalid input", issues: parsed.error.issues }, 400);
  const { task, docs, dummies, parentRunId, browserToken, contextId, branchName, contextName: nameHint } = parsed.data;

  const user = await getUser(req);
  const isOwner = user?.role === "owner";
  const tier = isOwner ? "owner" : user ? "user" : "visitor";
  const visitor = visitorHash(context.ip);

  const chars = docs.reduce((n, d) => n + d.content.length, 0);
  const maxChars = LIMITS.maxDocChars[tier];
  if (chars > maxChars) {
    const hint = tier === "visitor" ? " Sign in to test bigger doc sets." : "";
    return json({ error: `Your docs are ${chars.toLocaleString("en")} characters; the limit is ${maxChars.toLocaleString("en")}.${hint}` }, 413);
  }

  if (!isOwner) {
    const used = user ? await runsToday({ userId: user.id }) : visitor ? await runsToday({ visitorHash: visitor }) : 0;
    const allowed = LIMITS.runsPerDay[user ? "user" : "visitor"];
    if (used >= allowed) {
      const hint = user ? "" : " Sign in for more.";
      return json({ error: `You've used today's ${allowed} free crash tests.${hint}` }, 429);
    }
    if ((await publicCostToday()) >= LIMITS.dailyBudgetUsd()) {
      return json({ error: "Today's free AI budget is used up. Try again tomorrow, or look at the finished example." }, 429);
    }
  }

  if (parentRunId && !(await runExists(parentRunId))) {
    return json({ error: "The run you're rerunning doesn't exist." }, 400);
  }

  const custom = user ? await listCustomDummies(user.id) : [];
  const parentConfigs = parentRunId ? await getRunDummyConfigs(parentRunId) : new Map<string, DummyConfig>();
  const setups = [];
  for (const id of [...new Set(dummies)]) {
    let resolved = resolveDummy(id, { custom, isOwner });
    // A rerun of someone else's link can reuse a custom dummy's stored setup,
    // as long as it only uses models this account may use.
    const stored = parentConfigs.get(id);
    // Someone else's own model can't run without their key in their browser: leave that lane out.
    if (!resolved.ok && stored?.external) continue;
    if (!resolved.ok && stored && (isOwner || (!MODELS[stored.model].ownerOnly && !OWNER_ONLY_THINKING.includes(stored.thinking)))) {
      resolved = { ok: true, config: stored };
    }
    if (!resolved.ok) return json({ error: resolved.error }, 400);
    setups.push({ id, config: resolved.config, cacheKey: cacheKey(task, docs, resolved.config) });
  }

  if (setups.length === 0) return json({ error: "None of these dummies can run on your account." }, 400);

  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  // Signed in: keep these docs as a saved context (skipped once the account has the maximum).
  // Different docs are a different context: the same docs reuse one. Docs edited from a saved
  // context, or rerun with answers, become a branch of it; anything else a new context.
  const savedContextId = !user
    ? null
    : await saveContextForRun(user.id, docs, {
        ...(await placeNewContext(user.id, docs, { contextId, parentRunId, branchName, nameHint })),
        fingerprint: docsFingerprint(docs),
        legacyFingerprint: legacyDocsFingerprint(docs),
        newId: crypto.randomUUID().replace(/-/g, "").slice(0, 12),
        max: MAX_CONTEXTS,
      });
  const { queued } = await createRun({
    id,
    task,
    docs,
    dummies: setups,
    parentRunId: parentRunId ?? null,
    userId: user?.id ?? null,
    visitorHash: visitor,
    claimHash: user ? null : claimHash(browserToken),
    contextId: savedContextId,
  });
  if (user) await saveSettings(user.id, { dummies: [...new Set(dummies)], lastTask: task });

  if (queued > 0 && !(await startWorker(req.url, id))) {
    return json({ id, warning: "The run was saved but the worker didn't start." }, 202);
  }
  return json({ id }, 201);
}

export const config: Config = {
  path: "/api/runs",
  method: "POST",
  // A burst guard on top of the daily limits above.
  rateLimit: { windowLimit: 6, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

/**
 * Where new docs go if they aren't saved yet: a rerun with answers becomes the "with team
 * answers" branch of the original's context, docs opened from a context a branch of it
 * (named by the user, else "Edit N"), anything else a new context named from the docs.
 */
async function placeNewContext(
  userId: string,
  docs: Doc[],
  from: { contextId?: string; parentRunId?: string; branchName?: string; nameHint?: string },
): Promise<{ name: string; parentId: string | null }> {
  const rerunOf = from.parentRunId ? await branchRoot(userId, { runId: from.parentRunId }) : null;
  const parentId = rerunOf ?? (from.contextId ? await branchRoot(userId, { contextId: from.contextId }) : null);
  if (!parentId) return { name: contextName(docs, from.nameHint), parentId: null };
  const taken = await listBranchNames(userId, parentId);
  const wanted = rerunOf ? ANSWERS_BRANCH : from.branchName?.trim() || nextEditName(taken);
  return { name: uniqueName(wanted, taken), parentId };
}
