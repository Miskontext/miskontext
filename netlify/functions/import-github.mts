import type { Config } from "@netlify/functions";
import { z } from "zod";
import { isJsonRequest } from "../lib/auth.ts";
import { importRepo, parseRepoUrl } from "../lib/github.ts";

const BodySchema = z.object({ url: z.string().trim().min(3).max(300) });

// POST /api/import/github — returns the docs picked from a public repo, for the
// user to review before running. Nothing is stored here.
export default async (req: Request) => {
  if (!isJsonRequest(req)) return Response.json({ error: "Send JSON." }, { status: 415 });
  const parsed = BodySchema.safeParse(await req.json().catch(() => undefined));
  const ref = parsed.success ? parseRepoUrl(parsed.data.url) : null;
  if (!ref) {
    return Response.json({ error: "Paste a GitHub repo link, like github.com/owner/repo." }, { status: 400 });
  }
  const result = await importRepo(ref);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json(result);
};

export const config: Config = {
  path: "/api/import/github",
  method: "POST",
  rateLimit: { windowLimit: 8, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
