import type { Config } from "@netlify/functions";
import { z } from "zod";
import { DummyError, runDummy } from "../lib/ai.ts";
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
    claim.dummies.map(async (dummy) => {
      try {
        const { model, report } = await runDummy(dummy, claim.task, claim.docs);
        await saveDummyReport(runId, dummy, model, report);
      } catch (error) {
        const message =
          error instanceof DummyError ? error.message : "Something went wrong while this dummy ran.";
        console.error(`[run-worker] ${runId}/${dummy}`, error);
        await saveDummyError(runId, dummy, message);
      }
    }),
  );
};

export const config: Config = { path: "/api/run-worker", method: "POST", background: true };
