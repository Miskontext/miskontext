import { createHash } from "node:crypto";
import {
  CUSTOM_PREFIX,
  LEGACY,
  LEVELS,
  LEVEL_AI,
  MODELS,
  OWNER_ONLY_THINKING,
  isCustom,
  isLegacy,
  isLevel,
  type DummyMeta,
  type LegacyId,
  type LevelId,
  type ModelId,
  type SavedCustomDummy,
  type Thinking,
  agentModel,
  modelName,
  type Endpoint,
} from "../../shared/dummies.ts";
import type { Doc } from "../../shared/schema.ts";
import { PROMPT_VERSION } from "./dummies.ts";

/** How one dummy in a run is set up. Stored with the run as a snapshot. */
export interface DummyConfig {
  meta: DummyMeta;
  /** The persona's base: a level, or a legacy dummy. */
  level: LevelId | null;
  legacy: LegacyId | null;
  /** Extra persona details written by the user (custom dummies). */
  description: string | null;
  /** "AI agent mode": never assume, can't ask anyone. */
  strict: boolean;
  model: ModelId;
  thinking: Thinking;
  /** Used instead of `model` when the monthly AI Gateway cap is reached. */
  fallback: ModelId | null;
  /** Runs on the owner's own model from their browser; `model` is then unused. */
  external?: Endpoint | null;
}

export type Resolved = { ok: true; config: DummyConfig } | { ok: false; error: string };

export function resolveDummy(id: string, opts: { custom: SavedCustomDummy[]; isOwner: boolean }): Resolved {
  if (isLevel(id)) {
    const ai = LEVEL_AI[id];
    const { aiNote: _aiNote, ...meta } = LEVELS[id];
    return {
      ok: true,
      config: { meta, level: id, legacy: null, description: null, strict: false, model: ai.model, thinking: ai.thinking, fallback: ai.fallback ?? null },
    };
  }
  const agent = agentModel(id);
  if (agent) {
    // AI agent mode: the strict agent persona on a chosen model. Light thinking
    // for every model, so the model is the only thing that changes.
    return {
      ok: true,
      config: {
        meta: { label: modelName(agent), emoji: "🤖", blurb: "AI agent: follows the docs literally and can't ask anyone." },
        level: null,
        legacy: "agent",
        description: null,
        strict: true,
        model: agent,
        thinking: "light",
        fallback: null,
      },
    };
  }
  if (isLegacy(id)) {
    return {
      ok: true,
      config: { meta: LEGACY[id], level: null, legacy: id, description: null, strict: id === "agent", model: "nemotron-super", thinking: "light", fallback: null },
    };
  }
  if (isCustom(id)) {
    const saved = opts.custom.find((c) => `${CUSTOM_PREFIX}${c.id}` === id);
    if (!saved) return { ok: false, error: "That custom dummy doesn't exist or isn't yours." };
    // Own endpoints always run as AI agents: they stand in for a deployed bot.
    const agent = saved.strict || !!saved.endpoint;
    if (!saved.endpoint && !opts.isOwner && (MODELS[saved.model].ownerOnly || OWNER_ONLY_THINKING.includes(saved.thinking))) {
      return { ok: false, error: `"${saved.name}" uses a model or thinking level that isn't available on your account yet.` };
    }
    return {
      ok: true,
      config: {
        meta: { label: saved.name, emoji: saved.emoji, blurb: saved.description.slice(0, 140) },
        // AI agent mode and own models use the hosted agents' exact prompt, so
        // comparing them with Nano, Super and Ultra changes only the model.
        // Experience levels are for people. Own models also skip the
        // description: it would be one more difference from the hosted agents.
        level: agent ? null : saved.baseLevel,
        legacy: agent ? "agent" : null,
        description: saved.endpoint ? null : saved.description || null,
        strict: agent,
        model: saved.model,
        thinking: saved.thinking,
        fallback: MODELS[saved.model].provider === "gateway" ? "nemotron-nano" : null,
        external: saved.endpoint ?? null,
      },
    };
  }
  return { ok: false, error: `Unknown dummy "${id}".` };
}

/** Same task, docs and dummy setup → same key, so the saved report can be reused. */
export function cacheKey(task: string, docs: Doc[], config: DummyConfig): string {
  const { meta: _meta, ...setup } = config;
  return createHash("sha256")
    .update(JSON.stringify({ v: PROMPT_VERSION, task: task.trim(), docs: docs.map((d) => [d.name, d.content]), setup }))
    .digest("hex");
}

// ---------- Spending guard ----------

const num = (v: string | undefined, fallback: number) => (v && Number.isFinite(Number(v)) ? Number(v) : fallback);

export const LIMITS = {
  /** Shared daily AI budget for everyone except the owner. */
  dailyBudgetUsd: () => num(process.env.DAILY_BUDGET_USD, 1),
  /** Max Netlify credits per billing period spent on AI Gateway before falling back. */
  gatewayCreditCap: () => num(process.env.GATEWAY_CREDIT_CAP, 30),
  creditsPerUsd: 180,
  runsPerDay: { visitor: 10, user: 25 },
  maxDocChars: { visitor: 40_000, user: 120_000, owner: 400_000 },
};

/** Start of the current Netlify credit period (the plan's billing day each month). */
export function creditPeriodStart(now = new Date()): Date {
  const day = num(process.env.NETLIFY_CREDIT_PERIOD_DAY, 10);
  // Netlify periods start at midnight Pacific; 08:00 UTC is close enough.
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), day, 8));
  if (start > now) start.setUTCMonth(start.getUTCMonth() - 1);
  return start;
}

/** A visitor's IP, hashed with a server secret so raw addresses are never stored. */
export function visitorHash(ip: string | undefined): string | null {
  if (!ip) return null;
  const salt = process.env.VISITOR_SALT ?? "miskontext";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);
}

/** Stored instead of the browser token itself. */
export function claimHash(token: string | undefined): string | null {
  return token ? createHash("sha256").update(`claim:${token}`).digest("hex") : null;
}
