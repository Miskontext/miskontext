import OpenAI from "openai";
import { z } from "zod";
import { DummyReportSchema, type DummyReport } from "../../../shared/schema.ts";
import { extractJson } from "../json.ts";
import { DummyError } from "../errors.ts";

// Nemotron through an OpenAI-compatible API:
//   nebius  Nebius Token Factory (NEBIUS_API_KEY), pay per token, about a cent a run
//   nvidia  build.nvidia.com (NVIDIA_API_KEY), free and rate-limited

export type HostedProvider = "nebius" | "nvidia";

const HOSTS: Record<HostedProvider, { baseURL: string; keyVar: string; model: string; extra: Record<string, unknown> }> = {
  nebius: {
    baseURL: "https://api.tokenfactory.nebius.com/v1",
    keyVar: "NEBIUS_API_KEY",
    model: "nvidia/Nemotron-3.5-Super-VL",
    extra: {},
  },
  nvidia: {
    baseURL: "https://integrate.api.nvidia.com/v1",
    keyVar: "NVIDIA_API_KEY",
    model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    extra: {},
  },
};

const REPORT_JSON_SCHEMA = (() => {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(DummyReportSchema) as Record<string, unknown>;
  return schema;
})();

const clients = new Map<HostedProvider, OpenAI>();
function getClient(p: HostedProvider): OpenAI {
  const host = HOSTS[p];
  const apiKey = process.env[host.keyVar];
  if (!apiKey) throw new DummyError(`${host.keyVar} isn't set for this site.`);
  let client = clients.get(p);
  if (!client) {
    client = new OpenAI({ apiKey, baseURL: host.baseURL, timeout: 180_000, maxRetries: 3 });
    clients.set(p, client);
  }
  return client;
}

function friendlyError(error: unknown): Error {
  if (error instanceof OpenAI.APIError) {
    if (error.status === 429) return new DummyError("The AI is busy right now. Retry in a minute.");
    if (error.status === 401 || error.status === 403) return new DummyError("The AI key for this site isn't working.");
    if (error.status && error.status >= 500) return new DummyError("The AI service had a problem. Retry in a minute.");
  }
  if (error instanceof OpenAI.APIConnectionError) {
    return new DummyError("Couldn't reach the AI service. Retry in a minute.");
  }
  return error instanceof Error ? error : new Error(String(error));
}

export async function runHosted(
  p: HostedProvider,
  system: string,
  user: string,
): Promise<{ model: string; report: DummyReport }> {
  const host = HOSTS[p];
  const model = process.env.MISKONTEXT_MODEL ?? host.model;
  const messages: OpenAI.ChatCompletionMessageParam[] = [
    { role: "system", content: system },
    {
      role: "user",
      content: `${user}\n\nReply with only a JSON object that matches the dummy_report schema. No other text.`,
    },
  ];

  // Two attempts: if the first reply doesn't match the schema, show the model
  // what was wrong and ask again.
  let noReasoning = false;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const body = {
      model,
      messages,
      max_tokens: 12000,
      temperature: 0.2,
      response_format: {
        type: "json_schema",
        json_schema: { name: "dummy_report", strict: true, schema: REPORT_JSON_SCHEMA },
      },
      ...host.extra,
      // MISKONTEXT_REASONING: none | low | high. A cut-off reply retries with none.
      reasoning_effort: noReasoning ? "none" : (process.env.MISKONTEXT_REASONING ?? "low"),
    } as unknown as OpenAI.ChatCompletionCreateParamsNonStreaming;

    let completion: OpenAI.ChatCompletion;
    try {
      completion = await getClient(p).chat.completions.create(body);
    } catch (error) {
      throw friendlyError(error);
    }
    // Token counts in the function logs, for keeping an eye on cost.
    console.log(`[ai] ${model} attempt ${attempt}`, JSON.stringify(completion.usage ?? {}));
    const choice = completion.choices[0];
    const text = choice?.message.content ?? "";
    if (choice?.finish_reason === "length") {
      // Usually the model spent its budget reasoning. Try once more without it.
      if (attempt === 1) {
        noReasoning = true;
        continue;
      }
      throw new DummyError("The report was cut off before it finished.");
    }

    let problem: string;
    try {
      const parsed = DummyReportSchema.safeParse(extractJson(text));
      if (parsed.success) return { model: completion.model || model, report: parsed.data };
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
