import type { Config, Context } from "@netlify/functions";
import { isCustom } from "../../shared/dummies.ts";
import { DummyReportSchema, ExternalResultSchema } from "../../shared/schema.ts";
import { verifyReport } from "../../shared/verify.ts";
import { getUser, isJsonRequest } from "../lib/auth.ts";
import { finishExternal, getExternalLane } from "../lib/db.ts";
import { buildSystemPrompt, buildUserPrompt } from "../lib/dummies.ts";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// /api/runs/:id/external/:dummy: lanes that run on the owner's own model.
// The owner's browser calls their model (the API key never reaches us):
//   GET  returns the prompts and where to send them,
//   POST takes the report back. It gets the same quote checks as every other lane.
export default async (req: Request, context: Context) => {
  const runId = context.params.id ?? "";
  const dummy = decodeURIComponent(context.params.dummy ?? "");
  if (!/^[a-f0-9]{12}$/.test(runId) || !isCustom(dummy)) return json({ error: "Not found" }, 404);

  const user = await getUser(req);
  const lane = await getExternalLane(runId, dummy);
  // Only the person who started the run may run or answer its own-model lanes.
  if (!user || !lane || lane.user_id !== user.id || !lane.config?.external) return json({ error: "Not found" }, 404);

  if (req.method === "GET") {
    if (lane.status !== "external") return json({ error: "This lane already has a result." }, 409);
    return json({
      endpoint: lane.config.external,
      system: buildSystemPrompt(lane.config),
      user: buildUserPrompt(lane.task, lane.docs),
    });
  }

  if (!isJsonRequest(req)) return json({ error: "Send JSON." }, 415);
  const parsed = ExternalResultSchema.safeParse(await req.json().catch(() => undefined));
  if (!parsed.success) return json({ error: "Invalid input" }, 400);
  const { report, error, model, inputTokens = 0, outputTokens = 0 } = parsed.data;
  const usage = { model: `own:${(model ?? lane.config.external.model).slice(0, 180)}`, inputTokens, outputTokens };

  let result: { report: ReturnType<typeof verifyReport> } | { error: string };
  if (report !== undefined) {
    const checked = DummyReportSchema.safeParse(report);
    result = checked.success
      ? { report: verifyReport(checked.data, lane.docs) }
      : { error: "Your model's reply didn't match the report format, so it couldn't be checked." };
  } else {
    result = { error: error || "Your model couldn't finish." };
  }
  const saved = await finishExternal(runId, dummy, result, usage);
  if (!saved) return json({ error: "This lane already has a result." }, 409);
  return json({ ok: true });
};

export const config: Config = {
  path: "/api/runs/:id/external/:dummy",
  method: ["GET", "POST"],
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
