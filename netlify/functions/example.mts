import type { Config } from "@netlify/functions";
import { getExampleRunId } from "../lib/db.ts";

// GET /api/example — the run the home page links as "a finished crash test".
// The owner picks it from a run page (POST /api/me/example).
export default async () => {
  const id = await getExampleRunId().catch(() => null);
  return Response.json({ id }, { headers: { "Cache-Control": "public, max-age=60" } });
};

export const config: Config = { path: "/api/example", method: "GET" };
