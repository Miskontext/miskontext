import type { DummyId } from "../../shared/dummies.ts";
import type { Doc, DummyReport } from "../../shared/schema.ts";
import { verifyReport } from "../../shared/verify.ts";
import { buildSystemPrompt, buildUserPrompt } from "./dummies.ts";
import { mockDummy } from "./mock.ts";
import { runGateway } from "./providers/gateway.ts";
import { runHosted } from "./providers/openai-compatible.ts";

export { DummyError } from "./errors.ts";

// Which AI runs the dummies. MISKONTEXT_PROVIDER picks one explicitly:
//   nebius  Nemotron on Nebius (NEBIUS_API_KEY), about a cent a run
//   nvidia  Nemotron on build.nvidia.com (NVIDIA_API_KEY), free, rate-limited
//   gateway Claude through Netlify AI Gateway, spends Netlify credits
//   mock    local heuristic, no AI at all (MISKONTEXT_MOCK=1 also works)
// Unset: Nebius if its key is set, otherwise NVIDIA.
type Provider = "nebius" | "nvidia" | "gateway" | "mock";

function provider(): Provider {
  if (process.env.MISKONTEXT_MOCK === "1") return "mock";
  const p = process.env.MISKONTEXT_PROVIDER;
  if (p === "nebius" || p === "nvidia" || p === "gateway" || p === "mock") return p;
  return process.env.NEBIUS_API_KEY ? "nebius" : "nvidia";
}

export async function runDummy(
  dummy: DummyId,
  task: string,
  docs: Doc[],
): Promise<{ model: string; report: DummyReport }> {
  const p = provider();
  if (p === "mock") {
    return { model: "mock", report: verifyReport(await mockDummy(dummy, task, docs), docs) };
  }
  const system = buildSystemPrompt(dummy);
  const user = buildUserPrompt(task, docs);
  const { model, report } = p === "gateway" ? await runGateway(system, user) : await runHosted(p, system, user);
  // Every provider's output goes through the same honesty checks.
  return { model, report: verifyReport(report, docs) };
}
