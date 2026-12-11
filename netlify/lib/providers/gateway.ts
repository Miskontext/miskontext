import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { Thinking } from "../../../shared/dummies.ts";
import { DummyReportSchema, type DummyReport } from "../../../shared/schema.ts";
import { DummyError, ProviderUnavailable, type TokenTally } from "../errors.ts";

// Claude through Netlify AI Gateway. The gateway injects ANTHROPIC_API_KEY and
// ANTHROPIC_BASE_URL, and usage is paid from the site's Netlify credits, so
// callers check the monthly cap before using it (see netlify/lib/ai.ts).

const EFFORT: Record<Thinking, "low" | "medium" | "high"> = { none: "low", light: "low", deep: "high" };

let client: Anthropic | null = null;

export async function runGateway(opts: {
  model: string;
  thinking: Thinking;
  system: string;
  user: string;
  tally: TokenTally;
}): Promise<{ model: string; report: DummyReport }> {
  client ??= new Anthropic({ maxRetries: 2, timeout: 300_000 });
  let response;
  try {
    response = await client.messages.parse({
      model: opts.model,
      max_tokens: opts.thinking === "none" ? 8_000 : 16_000,
      ...(opts.thinking === "none" ? { thinking: { type: "disabled" as const } } : {}),
      output_config: { effort: EFFORT[opts.thinking], format: zodOutputFormat(DummyReportSchema) },
      system: opts.system,
      messages: [{ role: "user", content: opts.user }],
    });
  } catch (error) {
    console.warn("[gateway]", error instanceof Anthropic.APIError ? `${error.status} ${error.message}` : error instanceof Error ? error.message : error, "base:", process.env.ANTHROPIC_BASE_URL ? "set" : "unset", "key:", process.env.ANTHROPIC_API_KEY ? "set" : "unset");
    if (error instanceof Anthropic.APIError) {
      if (error.status === 429) throw new DummyError("The AI is busy right now. Retry in a minute.");
      if (error.status === 401 || error.status === 403) throw new ProviderUnavailable("Netlify AI Gateway isn't available for this site.");
      if (error.status && error.status >= 500) throw new DummyError("The AI service had a problem. Retry in a minute.");
    }
    if (error instanceof Anthropic.APIConnectionError || error instanceof Anthropic.AuthenticationError) {
      throw new ProviderUnavailable("Couldn't reach Netlify AI Gateway.");
    }
    if (error instanceof Error && /api ?key|auth/i.test(error.message)) {
      throw new ProviderUnavailable("Netlify AI Gateway isn't set up here.");
    }
    throw error;
  }
  opts.tally.input += response.usage.input_tokens;
  opts.tally.output += response.usage.output_tokens;

  // Server-side refusal fallbacks need a beta header that AI Gateway doesn't
  // pass through, so a refusal is reported as an error.
  if (response.stop_reason === "refusal") throw new DummyError("The model declined this request.");
  if (response.stop_reason === "max_tokens") throw new DummyError("The report was cut off before it finished.");
  if (!response.parsed_output) throw new DummyError("The model's report didn't match the expected format.");
  return { model: response.model, report: response.parsed_output };
}
