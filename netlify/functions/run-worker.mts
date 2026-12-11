import type { Config } from "@netlify/functions";
import { z } from "zod";
import { MODELS } from "../../shared/dummies.ts";
import { DummyRunError, runDummy } from "../lib/ai.ts";
import { resolveDummy, type DummyConfig } from "../lib/config.ts";
import { claimQueuedDummies, saveDummyError, saveDummyReport } from "../lib/db.ts";

const BodySchema = z.object({ runId: z.string().regex(/^[a-f0-9]{12}$/) });

// Background worker: runs every queued dummy of a run in parallel and saves each
// report as soon as it lands, so the UI shows dummies finishing one by one.
// Only 'queued' dummies are claimed, so calling this twice costs nothing extra.
export default async (req: Request) => {
  const parsed = BodySchema.safeParse(await req.json().catch(() => undefined));
  if (!parsed.success) return;
  const { runId } = parsed.data;

  const claim = await claimQueuedDummies(runId);
  if (!claim || claim.dummies.length === 0) return;

  await Promise.allSettled(
    claim.dummies.map(async ({ id, config }) => {
      // Rows from before setups were stored only have an id.
      const setup: DummyConfig | null = config ?? (() => {
        const r = resolveDummy(id, { custom: [], isOwner: false });
        return r.ok ? r.config : null;
      })();
      if (!setup) {
        await saveDummyError(runId, id, "This dummy's setup is missing.");
        return;
      }
      try {
        const { report, usage } = await runDummy(setup, claim.task, claim.docs);
        // Only cache answers from the intended model, not from a fallback.
        await saveDummyReport(runId, id, report, usage, usage.provider === MODELS[setup.model].provider);
      } catch (error) {
        console.error(`[run-worker] ${runId}/${id}`, error instanceof DummyRunError ? error.cause ?? error : error);
        if (error instanceof DummyRunError) await saveDummyError(runId, id, error.userMessage, error.usage);
        else await saveDummyError(runId, id, "Something went wrong while this dummy ran.");
      }
    }),
  );
};

export const config: Config = { path: "/api/run-worker", method: "POST", background: true };
