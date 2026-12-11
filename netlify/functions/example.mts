import type { Config } from "@netlify/functions";
import { SAMPLES } from "../../src/samples/index.ts";
import { findExampleRunId } from "../lib/db.ts";

// GET /api/example — the run the home page links as "a finished crash test":
// the owner's latest finished run of a sample project (a rerun with answers if
// there is one). The page falls back to a built-in run id when this is null.
export default async () => {
  const id = await findExampleRunId(SAMPLES.map((s) => s.task)).catch(() => null);
  return Response.json({ id }, { headers: { "Cache-Control": "public, max-age=60" } });
};

export const config: Config = { path: "/api/example", method: "GET" };
