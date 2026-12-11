import OpenAI from "openai";
import { z } from "zod";
import type { Thinking } from "../../../shared/dummies.ts";
import { DummyReportSchema, type DummyReport } from "../../../shared/schema.ts";
import { DummyError, type TokenTally } from "../errors.ts";
import { extractJson } from "../../../shared/json.ts";

// Nemotron models on Nebius Token Factory (OpenAI-compatible API, paid per token).
// Needs NEBIUS_API_KEY in the Functions environment.

const BASE_URL = "https://api.tokenfactory.nebius.com/v1";

const REASONING: Record<Thinking, string> = { none: "none", light: "low", deep: "high" };
const MAX_TOKENS: Record<Thinking, number> = { none: 8_000, light: 12_000, deep: 24_000 };

const REPORT_JSON_SCHEMA = (() => {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(DummyReportSchema) as Record<string, unknown>;
  return schema;
})();

let client: OpenAI | null = null;
function getClient(): OpenAI {
  const apiKey = process.env.NEBIUS_API_KEY;
  if (!apiKey) throw new DummyError("NEBIUS_API_KEY isn't set for this site.");
  client ??= new OpenAI({ apiKey, baseURL: BASE_URL, timeout: 300_000, maxRetries: 2 });
  return client;
}

function friendlyError(error: unknown): Error {
  if (error instanceof OpenAI.APIError) {
    if (error.status === 429) return new DummyError("The AI is busy right now. Retry in a minute.");
    if (error.status === 401 || error.status === 403) return new DummyError("The AI key for this site isn't working.");
    if (error.status === 402) return new DummyError("The AI account is out of credit.");
    if (error.status && error.status >= 500) return new DummyError("The AI service had a problem. Retry in a minute.");
  }
  if (error instanceof OpenAI.APIConnectionError) {
    return new DummyError("Couldn't reach the AI service. Retry in a minute.");
  }
  return error instanceof Error ? error : new Error(String(error));
}

export async function runNebius(opts: {
  model: string;
  thinking: Thinking;
  system: string;
  user: string;
  tally: TokenTally;
}): Promise<{ model: string; report: DummyReport }> {
  const messages: OpenAI.ChatCompletionMessageParam[] = [
    { role: "system", content: opts.system },
    { role: "user", content: `${opts.user}\n\nReply with only a JSON object that matches the dummy_report schema. No other text.` },
  ];

  let thinking = opts.thinking;
  // Two attempts: a cut-off reply retries without reasoning; a reply that doesn't
  // match the schema is shown back to the model with what was wrong.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const body = {
      model: opts.model,
      messages,
      max_tokens: MAX_TOKENS[thinking],
      temperature: 0.2,
      response_format: {
        type: "json_schema",
        json_schema: { name: "dummy_report", strict: true, schema: REPORT_JSON_SCHEMA },
      },
      reasoning_effort: REASONING[thinking],
    } as unknown as OpenAI.ChatCompletionCreateParamsNonStreaming;

    let completion: OpenAI.ChatCompletion;
    try {
      completion = await getClient().chat.completions.create(body);
    } catch (error) {
      throw friendlyError(error);
    }
    opts.tally.input += completion.usage?.prompt_tokens ?? 0;
    opts.tally.output += completion.usage?.completion_tokens ?? 0;

    const choice = completion.choices[0];
    // Some models (Nemotron Nano with reasoning off) put the answer in `reasoning`.
    const message = choice?.message as (OpenAI.ChatCompletionMessage & { reasoning?: string | null }) | undefined;
    const text = message?.content || (thinking === "none" ? (message?.reasoning ?? "") : "");
    if (choice?.finish_reason === "length") {
      if (attempt === 1) {
        thinking = "none";
        continue;
      }
      throw new DummyError("The report was cut off before it finished.");
    }

    let problem: string;
    try {
      const parsed = DummyReportSchema.safeParse(extractJson(text));
      if (parsed.success) return { model: completion.model || opts.model, report: parsed.data };
      problem = parsed.error.issues
        .slice(0, 5)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ");
    } catch {
      problem = "the reply was not valid JSON";
    }
    messages.push(
      { role: "assistant", content: text },
      { role: "user", content: `That didn't match the schema (${problem}). Reply again with only the corrected JSON object.` },
    );
  }

  throw new DummyError("The model's report didn't match the expected format.");
}
