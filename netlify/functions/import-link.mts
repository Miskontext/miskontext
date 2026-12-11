import type { Config } from "@netlify/functions";
import { z } from "zod";
import { isJsonRequest } from "../lib/auth.ts";
import { importRepo, parseRepoUrl } from "../lib/github.ts";
import { importPage } from "../lib/webpage.ts";

const BodySchema = z.object({ url: z.string().trim().min(3).max(500) });

// POST /api/import — turns a link into docs for the user to review before running.
// A GitHub repo link imports its most useful docs; any other public page becomes
// one doc. Nothing is stored here.
export default async (req: Request) => {
  if (!isJsonRequest(req)) return Response.json({ error: "Send JSON." }, { status: 415 });
  const parsed = BodySchema.safeParse(await req.json().catch(() => undefined));
  if (!parsed.success) return Response.json({ error: "Paste a link first." }, { status: 400 });
  const { url } = parsed.data;

  const repo = parseRepoUrl(url);
  if (repo) {
    const result = await importRepo(repo);
    if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
    return Response.json({
      docs: result.docs,
      source: `${result.repo} (${result.ref})`,
      found: result.found,
    });
  }

  const page = await importPage(url);
  if (!page.ok) return Response.json({ error: page.error }, { status: page.status });
  return Response.json({ docs: [page.doc], source: new URL(page.url).hostname, found: 1 });
};

export const config: Config = {
  path: "/api/import",
  method: "POST",
  rateLimit: { windowLimit: 8, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
