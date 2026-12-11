import { z } from "zod";

// The dummy roster and AI model catalog, shared by the UI and the server.
// Persona prompts live server-side in netlify/lib/dummies.ts.

export const LEVEL_IDS = ["trainee", "junior", "senior"] as const;
export type LevelId = (typeof LEVEL_IDS)[number];

/** Dummies from before the skill levels. Kept so old runs and their reruns still work. */
export const LEGACY_IDS = ["newcomer", "non_native", "skimmer", "agent"] as const;
export type LegacyId = (typeof LEGACY_IDS)[number];

/** A dummy in a run: a level, a legacy dummy, or "custom:<id>". */
export type DummyId = string;

export interface DummyMeta {
  label: string;
  emoji: string;
  blurb: string;
}

export const LEVELS: Record<LevelId, DummyMeta & { aiNote: string }> = {
  trainee: {
    label: "Trainee",
    emoji: "🌱",
    blurb: "New to the field. Needs every step and term written down.",
    aiNote: "Nemotron Super, light thinking",
  },
  junior: {
    label: "Junior",
    emoji: "🧑‍💻",
    blurb: "Knows the common tools of the field, but nothing about your team.",
    aiNote: "Nemotron Super, light thinking",
  },
  senior: {
    label: "Senior",
    emoji: "🎓",
    blurb: "Experienced. Gets stuck only on things specific to your team.",
    aiNote: "Nemotron Super, light thinking",
  },
};

export const LEGACY: Record<LegacyId, DummyMeta> = {
  newcomer: { label: "Day-one newcomer", emoji: "🧑‍💼", blurb: "Smart, but knows nothing about this project or team." },
  non_native: { label: "Non-native speaker", emoji: "🌍", blurb: "Fluent in the work, trips on idioms, jargon and acronyms." },
  skimmer: { label: "Impatient lead", emoji: "⏱️", blurb: "Reads headings, lists and bold text only." },
  agent: { label: "AI agent", emoji: "🤖", blurb: "Follows everything literally and can't ask anyone." },
};

export const isLevel = (id: string): id is LevelId => (LEVEL_IDS as readonly string[]).includes(id);
export const isLegacy = (id: string): id is LegacyId => (LEGACY_IDS as readonly string[]).includes(id);
export const CUSTOM_PREFIX = "custom:";
export const isCustom = (id: string) => id.startsWith(CUSTOM_PREFIX) && /^custom:[a-f0-9]{12}$/.test(id);

// ---------- Models ----------

export const THINKING = ["none", "light", "deep"] as const;
export type Thinking = (typeof THINKING)[number];

export const MODEL_IDS = ["nemotron-nano", "nemotron-super", "nemotron-ultra", "claude-haiku"] as const;
export type ModelId = (typeof MODEL_IDS)[number];

export interface ModelInfo {
  label: string;
  provider: "nebius" | "gateway";
  /** The provider's model id. */
  model: string;
  /** USD per million tokens. */
  price: { input: number; output: number };
  /** Only the owner can pick it until paid plans exist. */
  ownerOnly: boolean;
}

export const MODELS: Record<ModelId, ModelInfo> = {
  "nemotron-nano": {
    label: "Nemotron Nano",
    provider: "nebius",
    model: "nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B",
    price: { input: 0.06, output: 0.24 },
    ownerOnly: false,
  },
  "nemotron-super": {
    label: "Nemotron Super",
    provider: "nebius",
    model: "nvidia/Nemotron-3.5-Super-VL",
    price: { input: 0.3, output: 0.9 },
    ownerOnly: false,
  },
  "claude-haiku": {
    label: "Claude Haiku (Netlify AI Gateway, paid Netlify plans)",
    provider: "gateway",
    model: "claude-haiku-5-5",
    price: { input: 0.1, output: 0.5 },
    // AI Gateway isn't available on the free Netlify plan; runs fall back to Nano.
    ownerOnly: true,
  },
  "nemotron-ultra": {
    label: "Nemotron Ultra",
    provider: "nebius",
    model: "nvidia/Nemotron-3-Ultra-550b-a55b",
    price: { input: 1, output: 3 },
    ownerOnly: true,
  },
};

/** Deep thinking is owner-only until paid plans exist. */
export const OWNER_ONLY_THINKING: Thinking[] = ["deep"];

// Rough token use per dummy, for showing an estimate before a run.
const EST_OUTPUT_TOKENS: Record<Thinking, number> = { none: 1_500, light: 7_000, deep: 16_000 };

export function estimateCostUsd(model: ModelId, thinking: Thinking, inputChars = 8_000): number {
  const p = MODELS[model].price;
  const inputTokens = 1_200 + inputChars / 4;
  return (inputTokens * p.input + EST_OUTPUT_TOKENS[thinking] * p.output) / 1_000_000;
}

export function formatCents(usd: number): string {
  const cents = usd * 100;
  if (cents < 0.1) return "<0.1¢";
  if (cents < 10) return `~${cents.toFixed(1)}¢`;
  return `~${Math.round(cents)}¢`;
}

/** How each level runs. A level on AI Gateway would fall back to `fallback` past the monthly cap. */
export const LEVEL_AI: Record<LevelId, { model: ModelId; thinking: Thinking; fallback?: ModelId }> = {
  // The trainee needs a capable model: playing someone who doesn't know a thing
  // means first noticing that the docs don't say it. Small models just assume.
  trainee: { model: "nemotron-super", thinking: "light" },
  junior: { model: "nemotron-super", thinking: "light" },
  senior: { model: "nemotron-super", thinking: "light" },
};

// ---------- AI agent mode ----------
// Every lane gets the same strict rules (follow the docs literally, can't ask
// anyone); only the model changes. Answers "which model can do this job?".

export const AGENT_PREFIX = "agent:";
/** Hosted models offered in AI agent mode, cheapest first. */
export const AGENT_MODELS: ModelId[] = ["nemotron-nano", "nemotron-super", "nemotron-ultra"];
export const AGENT_SIZE: Partial<Record<ModelId, string>> = {
  "nemotron-nano": "Small and fast",
  "nemotron-super": "Medium",
  "nemotron-ultra": "Large and slow",
};
export const agentId = (model: ModelId) => `${AGENT_PREFIX}${model}`;
export const AGENT_IDS = AGENT_MODELS.map(agentId);
export function agentModel(id: string): ModelId | null {
  if (!id.startsWith(AGENT_PREFIX)) return null;
  const model = id.slice(AGENT_PREFIX.length) as ModelId;
  return AGENT_MODELS.includes(model) ? model : null;
}
/** A model's short name, e.g. "Nemotron Nano". */
export const modelName = (model: ModelId) => MODELS[model].label.replace(/ \(.*\)$/, "");

// ---------- Custom dummies ----------

/**
 * Where a custom dummy's own endpoint may live: https anywhere, or plain http on
 * this computer (LM Studio, Ollama). The browser calls it, never our server.
 */
export function endpointUrlOk(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.username || u.password) return false;
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
}

/** Your own OpenAI-compatible model. The API key is never part of this: it stays in the browser. */
export const EndpointSchema = z.object({
  url: z
    .string()
    .trim()
    .max(300)
    .transform((u) => u.replace(/\/+$/, ""))
    .refine(endpointUrlOk, "Use an https:// address, or http://localhost for a model on this computer."),
  model: z.string().trim().min(1).max(200),
  contextWindow: z.number().int().min(512).max(10_000_000).nullable(),
});
export type Endpoint = z.infer<typeof EndpointSchema>;

export const CustomDummySchema = z.object({
  name: z.string().trim().min(1).max(40),
  emoji: z.string().trim().min(1).max(8),
  description: z.string().trim().max(600),
  baseLevel: z.enum(LEVEL_IDS),
  strict: z.boolean(),
  model: z.enum(MODEL_IDS),
  thinking: z.enum(THINKING),
  /** Set: runs on the user's own model (from their browser) instead of a hosted one. */
  endpoint: EndpointSchema.nullable().optional(),
});
export type CustomDummy = z.infer<typeof CustomDummySchema>;
export interface SavedCustomDummy extends CustomDummy {
  id: string;
}
export const MAX_CUSTOM_DUMMIES = 3;

/** A friendly name for a provider model id, e.g. "nvidia/Nemotron-3.5-Super-VL" → "Nemotron Super". */
export function modelLabel(providerModel: string | null): string | null {
  if (!providerModel) return null;
  if (providerModel === "mock") return "Fake AI (local)";
  if (providerModel.startsWith("own:")) return `${providerModel.slice(4).split("/").pop()} (your model)`;
  const known = Object.values(MODELS).find((m) => m.model === providerModel || providerModel.startsWith(m.model));
  return known ? known.label.replace(/ \(.*\)$/, "") : (providerModel.split("/").pop() ?? providerModel);
}
