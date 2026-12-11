import { MODELS, type ModelId } from "../../shared/dummies.ts";
import type { Doc, DummyReport } from "../../shared/schema.ts";
import { verifyReport } from "../../shared/verify.ts";
import { LIMITS, creditPeriodStart, type DummyConfig } from "./config.ts";
import { gatewaySpendSince, type Usage } from "./db.ts";
import { buildSystemPrompt, buildUserPrompt } from "./dummies.ts";
import { DummyError, ProviderUnavailable, type TokenTally } from "./errors.ts";
import { mockDummy } from "./mock.ts";
import { runGateway } from "./providers/gateway.ts";
import { runNebius } from "./providers/nebius.ts";

export { DummyError } from "./errors.ts";

// Runs one dummy. MISKONTEXT_MOCK=1 swaps the AI for a local heuristic.

function costUsd(model: ModelId, tally: TokenTally): number {
  const p = MODELS[model].price;
  return (tally.input * p.input + tally.output * p.output) / 1_000_000;
}

/** True while this period's AI Gateway spend is under the cap. */
async function gatewayAllowed(): Promise<boolean> {
  const spent = await gatewaySpendSince(creditPeriodStart());
  return spent * LIMITS.creditsPerUsd < LIMITS.gatewayCreditCap();
}

export class DummyRunError extends Error {
  constructor(
    readonly userMessage: string,
    readonly usage: Usage,
    readonly cause?: unknown,
  ) {
    super(userMessage);
  }
}

export async function runDummy(
  config: DummyConfig,
  task: string,
  docs: Doc[],
): Promise<{ report: DummyReport; usage: Usage }> {
  if (process.env.MISKONTEXT_MOCK === "1") {
    const report = await mockDummy(config, task, docs);
    return { report: verifyReport(report, docs), usage: { provider: "mock", model: "mock", inputTokens: 0, outputTokens: 0, costUsd: 0 } };
  }

  const modelId = config.model;
  // The fallback is a small model; give it light thinking so it still lists every step.
  const fallbackConfig: DummyConfig = { ...config, thinking: config.thinking === "none" ? "light" : config.thinking };
  if (MODELS[modelId].provider === "gateway" && config.fallback && !(await gatewayAllowed())) {
    return runModel(config.fallback, fallbackConfig, task, docs);
  }
  try {
    return await runModel(modelId, config, task, docs);
  } catch (error) {
    // AI Gateway missing (e.g. local dev) or unreachable: use the fallback model.
    if (config.fallback && modelId !== config.fallback && error instanceof DummyRunError && error.cause instanceof ProviderUnavailable) {
      console.warn(`[ai] ${modelId} unavailable (${error.cause.message}), falling back to ${config.fallback}`);
      return runModel(config.fallback, fallbackConfig, task, docs);
    }
    throw error;
  }
}

async function runModel(
  modelId: ModelId,
  config: DummyConfig,
  task: string,
  docs: Doc[],
): Promise<{ report: DummyReport; usage: Usage }> {
  const model = MODELS[modelId];
  const tally: TokenTally = { input: 0, output: 0 };
  const usage = (actualModel: string): Usage => ({
    provider: model.provider,
    model: actualModel,
    inputTokens: tally.input,
    outputTokens: tally.output,
    costUsd: costUsd(modelId, tally),
  });

  const args = {
    model: model.model,
    thinking: config.thinking,
    system: buildSystemPrompt(config),
    user: buildUserPrompt(task, docs),
    tally,
  };
  try {
    const result = model.provider === "gateway" ? await runGateway(args) : await runNebius(args);
    console.log(`[ai] ${result.model} in=${tally.input} out=${tally.output}`);
    // Every model's output goes through the same honesty checks.
    return { report: verifyReport(result.report, docs), usage: usage(result.model) };
  } catch (error) {
    const message = error instanceof DummyError ? error.message : "Something went wrong while this dummy ran.";
    throw new DummyRunError(message, usage(model.model), error);
  }
}
