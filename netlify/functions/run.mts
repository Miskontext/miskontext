import type { Config, Context } from "@netlify/functions";
import { getRun } from "../lib/db.ts";

// GET /api/runs/:id — the run plus each dummy's status and report. The UI polls
// this while dummies are still running.
export default async (_req: Request, context: Context) => {
  const id = context.params.id;
  if (!id || !/^[a-f0-9]{12}$/.test(id)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const run = await getRun(id);
  if (!run) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(run, { headers: { "Cache-Control": "no-store" } });
};

export const config: Config = { path: "/api/runs/:id", method: "GET" };
