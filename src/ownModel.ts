import { z } from "zod";
import { extractJson } from "../shared/json.ts";
import { DummyReportSchema, type DummyReport } from "../shared/schema.ts";
import type { Endpoint } from "../shared/dummies.ts";

// Runs a lane on the user's own OpenAI-compatible model, straight from this
// browser. The API key lives only in this browser's storage: Miskontext's
// server sends the prompt and checks the report, but never sees the key.

const KEY_PREFIX = "miskontext:key:";

export const getKey = (dummyId: string) => localStorage.getItem(KEY_PREFIX + dummyId) ?? "";
export function setKey(dummyId: string, key: string) {
  if (key.trim()) localStorage.setItem(KEY_PREFIX + dummyId, key.trim());
  else localStorage.removeItem(KEY_PREFIX + dummyId);
}

export const isLocal = (url: string) => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
};

/** Rough token count for a context-window check (about 4 characters a token). */
export const approxTokens = (chars: number) => Math.ceil(chars / 4);
/** Room the model needs on top of the docs: our instructions plus its reply. */
export const PROMPT_OVERHEAD_TOKENS = 4_000;

export class OwnModelError extends Error {}

async function send(url: string, key: string, init?: { body?: unknown; timeoutMs?: number }): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init?.body === undefined ? "GET" : "POST",
      headers: {
        ...(init?.body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(init?.timeoutMs ?? 15_000),
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } catch (e) {
    if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new OwnModelError("Your model took too long to answer.");
    }
    throw new OwnModelError(
      isLocal(url)
        ? "Couldn't reach your model. Is the server running? It also has to allow requests from web pages (CORS). In LM Studio: Developer, then turn on Enable CORS."
        : "Couldn't reach your model. Check the address. The server also has to allow requests from web pages (CORS).",
    );
  }
  if (res.status === 401 || res.status === 403) throw new OwnModelError("Your model's server refused the API key.");
  if (res.status === 404) throw new OwnModelError("Nothing at that address. OpenAI-style addresses usually end in /v1.");
  return res;
}

export interface ModelInfo {
  id: string;
  contextWindow: number | null;
  /** LM Studio: false when the model is downloaded but not in memory (it loads on first use). */
  loaded?: boolean;
}

const ListSchema = z.object({ data: z.array(z.record(z.string(), z.unknown())) });
const num = (v: unknown) => (typeof v === "number" && v > 0 ? Math.round(v) : null);

/** Lists the endpoint's models and, where it says, each one's context window. */
export async function testConnection(url: string, key: string): Promise<ModelInfo[]> {
  const base = url.replace(/\/+$/, "");
  // LM Studio's own API says how big a context each model was loaded with.
  if (isLocal(base)) {
    try {
      const origin = new URL(base).origin;
      const res = await fetch(`${origin}/api/v0/models`, { signal: AbortSignal.timeout(5_000) });
      const parsed = ListSchema.safeParse(await res.json());
      if (res.ok && parsed.success) {
        const all = parsed.data.data;
        const models = all
          .filter((m) => m.type !== "embeddings")
          .map((m) => ({
            id: String(m.id),
            contextWindow: num(m.loaded_context_length) ?? num(m.max_context_length),
            loaded: m.state === "loaded",
          }))
          // Loaded models first: picking another makes LM Studio load it, which can take a while.
          .sort((a, b) => Number(b.loaded) - Number(a.loaded));
        if (models.length === 0 && all.length > 0) {
          throw new OwnModelError(
            "LM Studio only has embedding models, which can't chat. Load a chat model (any small instruct model) and test again.",
          );
        }
        return models;
      }
    } catch (e) {
      if (e instanceof OwnModelError) throw e;
      // Not LM Studio: fall back to the standard list below.
    }
  }
  const res = await send(`${base}/models`, key);
  if (!res.ok) throw new OwnModelError(`Your model's server answered HTTP ${res.status}.`);
  const parsed = ListSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new OwnModelError("That address answered, but not with an OpenAI-style model list.");
  return parsed.data.data.map((m) => {
    const top = m.top_provider as Record<string, unknown> | undefined;
    return {
      id: String(m.id),
      contextWindow: num(m.context_length) ?? num(top?.context_length) ?? num(m.max_context_length) ?? null,
    };
  });
}

const REPORT_JSON_SCHEMA = (() => {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(DummyReportSchema) as Record<string, unknown>;
  return schema;
})();

const REPAIR = `That reply wasn't a valid report. Reply again with only one JSON object, nothing else, shaped like:
{"steps":[{"action":"...","outcome":"found or crash","quote":"exact text or null","doc":"file name or null","question":"... or null","fix":"... or null"}],"contradictions":[{"a":"...","b":"...","note":"..."}],"verdict":"doable, doable_with_help or impossible","summary":"..."}`;

type Message = { role: "system" | "user" | "assistant"; content: string };

interface Reply {
  text: string;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
}

async function chat(endpoint: Endpoint, key: string, messages: Message[], schema: boolean): Promise<Reply | "schema-refused"> {
  const res = await send(`${endpoint.url}/chat/completions`, key, {
    timeoutMs: 10 * 60_000,
    body: {
      model: endpoint.model,
      messages,
      temperature: 0.2,
      ...(schema
        ? { response_format: { type: "json_schema", json_schema: { name: "dummy_report", strict: true, schema: REPORT_JSON_SCHEMA } } }
        : {}),
    },
  });
  const data = (await res.json().catch(() => null)) as {
    model?: string;
    choices?: { message?: { content?: string | null } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    error?: { message?: string } | string;
  } | null;
  if (!res.ok) {
    if (schema && (res.status === 400 || res.status === 422)) return "schema-refused";
    const detail = typeof data?.error === "string" ? data.error : data?.error?.message;
    throw new OwnModelError(`Your model's server answered HTTP ${res.status}${detail ? `: ${detail.slice(0, 160)}` : "."}`);
  }
  return {
    text: data?.choices?.[0]?.message?.content ?? "",
    model: data?.model ?? null,
    inputTokens: data?.usage?.prompt_tokens ?? 0,
    outputTokens: data?.usage?.completion_tokens ?? 0,
  };
}

function parseReport(text: string): DummyReport | null {
  try {
    const parsed = DummyReportSchema.safeParse(extractJson(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface OwnRunResult {
  report?: DummyReport;
  error?: string;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  tokensPerSecond: number | null;
}

/** Asks the model for a report: structured output first, then plain JSON, then one repair try. */
export async function askModel(endpoint: Endpoint, key: string, system: string, user: string): Promise<OwnRunResult> {
  const totals = { model: null as string | null, inputTokens: 0, outputTokens: 0, seconds: 0 };
  const timed = async (messages: Message[], schema: boolean) => {
    const start = performance.now();
    const reply = await chat(endpoint, key, messages, schema);
    totals.seconds += (performance.now() - start) / 1000;
    if (reply !== "schema-refused") {
      totals.model = reply.model ?? totals.model;
      totals.inputTokens += reply.inputTokens;
      totals.outputTokens += reply.outputTokens;
    }
    return reply;
  };
  const done = (extra: { report?: DummyReport; error?: string }): OwnRunResult => ({
    ...extra,
    model: totals.model,
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    tokensPerSecond: totals.outputTokens > 0 && totals.seconds > 0 ? Math.round(totals.outputTokens / totals.seconds) : null,
  });

  const messages: Message[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  let reply = await timed(messages, true);
  if (reply === "schema-refused") reply = await timed(messages, false);
  if (reply === "schema-refused") throw new OwnModelError("Your model's server rejected the request.");
  const first = parseReport(reply.text);
  if (first) return done({ report: first });

  const retry = await timed([...messages, { role: "assistant", content: reply.text.slice(0, 20_000) }, { role: "user", content: REPAIR }], false);
  const second = retry === "schema-refused" ? null : parseReport(retry.text);
  if (second) return done({ report: second });
  return done({
    error: "Your model couldn't write the report format, even on a second try. It's likely too small for agent work: try a bigger model.",
  });
}

// ---------- Running a lane of a run ----------

const inFlight = new Set<string>();

export type LaneProgress =
  | { state: "needs-key" }
  | { state: "running" }
  | { state: "sending" }
  | { state: "done"; tokensPerSecond: number | null }
  | { state: "failed"; message: string };

const SPEED_PREFIX = "miskontext:speed:";
export const savedSpeed = (runId: string, dummy: string) => {
  const v = Number(sessionStorage.getItem(`${SPEED_PREFIX}${runId}:${dummy}`));
  return v > 0 ? v : null;
};

/** Runs one waiting own-model lane: fetch the prompt, call the model, send the report back. */
export async function runOwnLane(runId: string, dummy: string, onProgress: (p: LaneProgress) => void): Promise<void> {
  const lane = `${runId}:${dummy}`;
  if (inFlight.has(lane)) return;
  inFlight.add(lane);
  const path = `/api/runs/${runId}/external/${encodeURIComponent(dummy)}`;
  const post = (body: object) =>
    fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
    });
  try {
    const res = await fetch(path, { credentials: "same-origin" });
    if (!res.ok) return; // Already answered (another tab), or not ours to run.
    const job = (await res.json()) as { endpoint: Endpoint; system: string; user: string };
    const key = getKey(dummy);
    if (!key && !isLocal(job.endpoint.url)) {
      onProgress({ state: "needs-key" });
      return;
    }
    const need = approxTokens(job.system.length + job.user.length) + PROMPT_OVERHEAD_TOKENS;
    if (job.endpoint.contextWindow && need > job.endpoint.contextWindow) {
      const message = `Your docs need about ${need.toLocaleString()} tokens, but this model's context window is ${job.endpoint.contextWindow.toLocaleString()}. Load it with a bigger context window, or test fewer docs.`;
      await post({ error: message, model: job.endpoint.model });
      onProgress({ state: "failed", message });
      return;
    }
    onProgress({ state: "running" });
    let result: OwnRunResult;
    try {
      result = await askModel(job.endpoint, key, job.system, job.user);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Your model couldn't finish.";
      await post({ error: message, model: job.endpoint.model });
      onProgress({ state: "failed", message });
      return;
    }
    onProgress({ state: "sending" });
    await post({
      report: result.report,
      error: result.error,
      model: result.model ?? job.endpoint.model,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    });
    if (result.tokensPerSecond) sessionStorage.setItem(`${SPEED_PREFIX}${lane}`, String(result.tokensPerSecond));
    onProgress(result.error ? { state: "failed", message: result.error } : { state: "done", tokensPerSecond: result.tokensPerSecond });
  } catch {
    onProgress({ state: "failed", message: "Lost contact with Miskontext. Reload the page to try again." });
  } finally {
    inFlight.delete(lane);
  }
}
