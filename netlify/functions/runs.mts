import type { Config, Context } from "@netlify/functions";
import { CreateRunSchema } from "../../shared/schema.ts";
import { createRun, runExists } from "../lib/db.ts";
import { startWorker } from "../lib/worker.ts";

// POST /api/runs — store the task and docs, queue one row per dummy, then hand
// the slow AI work to the background worker. Returns the run id immediately.
export default async (req: Request, _context: Context) => {
  const body = await req.json().catch(() => undefined);
  const parsed = CreateRunSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid input", issues: parsed.error.issues }, { status: 400 });
  }

  const { task, docs, dummies, parentRunId } = parsed.data;
  if (parentRunId && !(await runExists(parentRunId))) {
    return Response.json({ error: "The run you're rerunning doesn't exist." }, { status: 400 });
  }
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  await createRun(id, task, docs, [...new Set(dummies)], parentRunId ?? null);

  if (!(await startWorker(req.url, id))) {
    return Response.json({ id, warning: "The run was saved but the worker didn't start." }, { status: 202 });
  }

  return Response.json({ id }, { status: 201 });
};

export const config: Config = {
  path: "/api/runs",
  method: "POST",
  // Each run is four paid AI calls, so keep visitors from hammering it.
  rateLimit: { windowLimit: 6, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
