import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { DummyReportSchema, type DummyReport } from "../../../shared/schema.ts";
import { DummyError } from "../errors.ts";

// Optional paid path: Claude through Netlify AI Gateway (uses Netlify credits).
// Enable with MISKONTEXT_PROVIDER=gateway. The gateway injects
// ANTHROPIC_API_KEY and ANTHROPIC_BASE_URL after one production deploy.

export async function runGateway(
  system: string,
  user: string,
): Promise<{ model: string; report: DummyReport }> {
  const client = new Anthropic();
  const model = process.env.MISKONTEXT_MODEL ?? "claude-opus-5-5";
  const response = await client.messages.parse({
    model,
    max_tokens: 16000,
    output_config: { effort: "medium", format: zodOutputFormat(DummyReportSchema) },
    system,
    messages: [{ role: "user", content: user }],
  });

  // Server-side refusal fallbacks need a beta header, which AI Gateway doesn't
  // pass through, so a refusal is reported as an error.
  if (response.stop_reason === "refusal") throw new DummyError("The model declined this request.");
  if (response.stop_reason === "max_tokens") throw new DummyError("The report was cut off before it finished.");
  if (!response.parsed_output) throw new DummyError("The model's report didn't match the expected format.");
  return { model: response.model, report: response.parsed_output };
}
