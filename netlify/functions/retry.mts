import type { Config, Context } from "@netlify/functions";
import { requeueFailed } from "../lib/db.ts";
import { startWorker } from "../lib/worker.ts";

// POST /api/runs/:id/retry — run the dummies that failed or got stuck again.
export default async (req: Request, context: Context) => {
  const id = context.params.id;
  if (!id || !/^[a-f0-9]{12}$/.test(id)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const count = await requeueFailed(id);
  if (count === 0) return Response.json({ retried: 0 });
  if (!(await startWorker(req.url, id))) {
    // The browser starts the worker instead (see src/api.ts).
    return Response.json({ retried: count, warning: "The worker didn't start from the server." }, { status: 202 });
  }
  return Response.json({ retried: count });
};

export const config: Config = {
  path: "/api/runs/:id/retry",
  method: "POST",
  rateLimit: { windowLimit: 6, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
