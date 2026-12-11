import { afterEach, describe, expect, it, vi } from "vitest";
import { EndpointSchema, endpointUrlOk } from "../shared/dummies.ts";
import { resolveDummy } from "../netlify/lib/config.ts";
import { buildSystemPrompt } from "../netlify/lib/dummies.ts";
import { askModel, testConnection } from "../src/ownModel.ts";

const endpoint = {
  url: "https://example.test/v1",
  model: "tiny",
  contextWindow: null,
};
const report = {
  steps: [
    {
      action: "Open the panel",
      outcome: "crash",
      quote: null,
      doc: null,
      question: "Which panel?",
      fix: "Link it.",
    },
  ],
  contradictions: [],
  verdict: "doable_with_help",
  summary: "Stuck on the panel.",
};
const reply = (content: string, status = 200) =>
  new Response(
    JSON.stringify({
      model: "tiny-1",
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 100, completion_tokens: 50 },
    }),
    {
      status,
    },
  );

afterEach(() => vi.unstubAllGlobals());

describe("own endpoint settings", () => {
  it("allows https anywhere and http only on this computer", () => {
    expect(endpointUrlOk("https://openrouter.ai/api/v1")).toBe(true);
    expect(endpointUrlOk("http://localhost:1234/v1")).toBe(true);
    expect(endpointUrlOk("http://127.0.0.1:11434/v1")).toBe(true);
    expect(endpointUrlOk("http://example.com/v1")).toBe(false);
    expect(endpointUrlOk("https://user:pw@example.com/v1")).toBe(false);
    expect(endpointUrlOk("javascript:alert(1)")).toBe(false);
  });

  it("drops a trailing slash", () => {
    expect(EndpointSchema.parse({ ...endpoint, url: "https://example.test/v1/" }).url).toBe("https://example.test/v1");
  });

  const saved = {
    id: "abcdef123456",
    name: "Our bot",
    emoji: "🤖",
    description: "",
    baseLevel: "senior" as const,
    strict: false,
    model: "nemotron-super" as const,
    thinking: "light" as const,
    endpoint,
  };

  it("runs own-model dummies as strict agents with the hosted agents' prompt", () => {
    const r = resolveDummy("custom:abcdef123456", {
      custom: [{ ...saved, description: "Our support bot" }],
      isOwner: false,
    });
    expect(r.ok && [r.config.strict, r.config.external?.model]).toEqual([true, "tiny"]);
    // Exactly the hosted agents' prompt: no experience level, no extra description.
    const hosted = resolveDummy("agent:nemotron-super", {
      custom: [],
      isOwner: false,
    });
    expect(r.ok && hosted.ok && buildSystemPrompt(r.config)).toBe(hosted.ok && buildSystemPrompt(hosted.config));
  });

  it("drops the experience level in AI agent mode but keeps the description", () => {
    const strict = {
      ...saved,
      endpoint: null,
      strict: true,
      description: "A billing bot",
    };
    const r = resolveDummy("custom:abcdef123456", {
      custom: [strict],
      isOwner: false,
    });
    expect(r.ok && [r.config.level, r.config.legacy, r.config.description]).toEqual([null, "agent", "A billing bot"]);
  });
});

describe("asking your own model", () => {
  it("retries without structured output when the server refuses it", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { message: "response_format not supported" },
          }),
          { status: 400 },
        ),
      )
      .mockResolvedValueOnce(reply("Sure! ```json\n" + JSON.stringify(report) + "\n```"));
    vi.stubGlobal("fetch", fetch);
    const r = await askModel(endpoint, "k", "sys", "user");
    expect(r.report?.steps[0]?.question).toBe("Which panel?");
    expect(JSON.parse(fetch.mock.calls[0]![1].body).response_format).toBeDefined();
    expect(JSON.parse(fetch.mock.calls[1]![1].body).response_format).toBeUndefined();
    expect(fetch.mock.calls[0]![1].headers.Authorization).toBe("Bearer k");
  });

  it("repairs once, then says the model is likely too small", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(reply("I think it's fine"))
        .mockResolvedValueOnce(reply(JSON.stringify(report))),
    );
    expect((await askModel(endpoint, "", "s", "u")).report).toBeDefined();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => reply("no idea")),
    );
    const bad = await askModel(endpoint, "", "s", "u");
    expect(bad.report).toBeUndefined();
    expect(bad.error).toMatch(/too small/);
    expect(bad.outputTokens).toBe(100);
  });

  it("explains unreachable servers and bad keys", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(testConnection("http://localhost:1234/v1", "")).rejects.toThrow(/CORS/);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));
    await expect(testConnection("https://example.test/v1", "bad")).rejects.toThrow(/refused the API key/);
  });

  it("reads context windows from OpenRouter-style lists", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [{ id: "a", context_length: 32768 }, { id: "b" }],
          }),
        ),
      ),
    );
    expect(await testConnection("https://example.test/v1", "k")).toEqual([
      { id: "a", contextWindow: 32768 },
      { id: "b", contextWindow: null },
    ]);
  });
});

describe("LM Studio", () => {
  it("lists loaded chat models first and says when only embeddings are there", async () => {
    const list = (data: object[]) => vi.fn().mockResolvedValue(new Response(JSON.stringify({ data })));
    vi.stubGlobal(
      "fetch",
      list([
        { id: "embed", type: "embeddings", state: "loaded" },
        {
          id: "big",
          type: "llm",
          state: "not-loaded",
          max_context_length: 262144,
        },
        {
          id: "small",
          type: "llm",
          state: "loaded",
          loaded_context_length: 4096,
        },
      ]),
    );
    expect(await testConnection("http://localhost:1234/v1", "")).toEqual([
      { id: "small", contextWindow: 4096, loaded: true },
      { id: "big", contextWindow: 262144, loaded: false },
    ]);
    vi.stubGlobal("fetch", list([{ id: "embed", type: "embeddings", state: "loaded" }]));
    await expect(testConnection("http://localhost:1234/v1", "")).rejects.toThrow(/embedding/);
  });
});
