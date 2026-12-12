import { z } from "zod";
import type { DummyId, DummyMeta, SavedCustomDummy } from "./dummies.ts";

// ---------- Input ----------

export const DocSchema = z.object({
  name: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(60_000),
});
export type Doc = z.infer<typeof DocSchema>;

export const CreateRunSchema = z.object({
  task: z.string().trim().min(5).max(500),
  docs: z.array(DocSchema).min(1).max(12),
  // Level ids, legacy ids (for reruns of old runs) or "custom:<id>". Checked on the server.
  dummies: z.array(z.string().max(40)).min(1).max(6),
  parentRunId: z
    .string()
    .regex(/^[a-f0-9]{12}$/)
    .optional(),
  // The saved context the docs came from (edited docs become a branch of it, named
  // branchName), and a name for a new context, e.g. the imported repo. Signed-in runs only.
  contextId: z
    .string()
    .regex(/^[a-f0-9]{12}$/)
    .optional(),
  branchName: z.string().trim().max(60).optional(),
  contextName: z.string().trim().max(80).optional(),
  /** Random per-browser token; lets this browser add the run to an account later. */
  browserToken: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).optional(),
});
export type CreateRunInput = z.infer<typeof CreateRunSchema>;

// ---------- Model output (structured output schema) ----------
// Keep this schema simple: no min/max/regex, so it stays compatible with
// structured outputs. Business rules are enforced in shared/verify.ts.

export const StepSchema = z.object({
  action: z.string().describe("What the dummy tries to do in this step, as a short instruction. Never just 'found' or 'crash'."),
  outcome: z.enum(["found", "crash"]),
  quote: z
    .string()
    .nullable()
    .describe("For 'found': exact text copied from one doc that answers the step. Null for 'crash'."),
  doc: z.string().nullable().describe("Name of the doc the quote comes from. Null for 'crash'."),
  question: z
    .string()
    .nullable()
    .describe("For 'crash': the exact question the dummy would have to ask a human. Null for 'found'."),
  fix: z
    .string()
    .nullable()
    .describe("For 'crash': one concrete sentence to add to the docs so nobody crashes here. Null for 'found'."),
});
export type Step = z.infer<typeof StepSchema>;

export const ContradictionSchema = z.object({
  a: z.string().describe("Exact text from the first doc."),
  b: z.string().describe("Exact text from the second doc that disagrees."),
  note: z.string().describe("One sentence explaining the conflict."),
});

export const DummyReportSchema = z.object({
  steps: z.array(StepSchema),
  contradictions: z.array(ContradictionSchema),
  verdict: z.enum(["doable", "doable_with_help", "impossible"]),
  summary: z.string().describe("One or two plain sentences on how the attempt went."),
});
export type DummyReport = z.infer<typeof DummyReportSchema>;

// ---------- Stored / API views ----------

/** "external": waiting for the run owner's browser to run it on their own model. */
export type DummyStatus = "queued" | "running" | "external" | "done" | "error";

export interface DummyRunView {
  dummy: DummyId;
  /** Name, emoji and description to show (from the snapshot taken when the run started). */
  meta: DummyMeta;
  status: DummyStatus;
  model: string | null;
  report: DummyReport | null;
  error: string | null;
  /** Runs on the run owner's own model, from their browser. */
  external: boolean;
}

export interface RunView {
  id: string;
  task: string;
  docs: Doc[];
  createdAt: string;
  /** The saved context these docs belong to (only its owner can open it). */
  contextId: string | null;
  /** The viewer started this run (signed in as its owner). */
  mine: boolean;
  dummies: DummyRunView[];
  /** The run this one reruns, with its per-dummy results for before/after. */
  parent: { id: string; dummies: DummyRunView[] } | null;
}

// ---------- Accounts ----------

/** New passwords need this many characters; signing in accepts any existing password. */
export const MIN_PASSWORD = 10;

export const CredentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(1).max(200),
});

export const ChangePasswordSchema = z.object({
  current: z.string().min(1).max(200),
  next: z.string().min(10).max(200),
});

export const SettingsSchema = z.object({
  dummies: z.array(z.string().max(40)).max(6).optional(),
  lastTask: z.string().max(500).optional(),
});
export type Settings = z.infer<typeof SettingsSchema>;

export interface UserView {
  email: string;
  role: "owner" | "user";
}

export interface Limits {
  /** Runs left today for this visitor or account (null = unlimited). */
  runsLeftToday: number | null;
  maxDocChars: number;
  /** False when today's shared budget for public runs is used up. */
  budgetOpen: boolean;
}

export interface MeView {
  user: UserView | null;
  settings: Settings;
  customDummies: SavedCustomDummy[];
  limits: Limits;
  usage: { runsThisMonth: number; costThisMonthUsd: number } | null;
  /** Owner only: site-wide spend. */
  site: { publicCostTodayUsd: number; dailyBudgetUsd: number; gatewayCreditsThisPeriod: number; gatewayCreditCap: number } | null;
}

export interface RunSummary {
  id: string;
  task: string;
  createdAt: string;
  parentRunId: string | null;
  docNames: string[];
  /** The saved context these docs belong to, for grouping, and the original it's a branch of. */
  contextId: string | null;
  contextName: string | null;
  contextParentId: string | null;
  contextParentName: string | null;
  dummies: { emoji: string; label: string; crashes: number | null; status: DummyStatus }[];
  /** Runs in this list with the same docs (ignoring whitespace) and task share a key. */
  compareKey: string;
}

// ---------- Comparing runs of the same task and docs ----------

export interface CompareLane {
  dummy: string;
  meta: DummyMeta;
  model: string | null;
  status: DummyStatus;
  /** The answer was reused from an earlier run with exactly the same input, so it can't differ. */
  reused: boolean;
  crashes: number | null;
  verdict: DummyReport["verdict"] | null;
  questions: string[];
  /** Reported disagreements, as one text each (both quotes and the note). */
  contradictions: string[];
}

export interface CompareRun {
  id: string;
  createdAt: string;
  lanes: CompareLane[];
}

export interface CompareView {
  task: string;
  /** The newest run's docs (the others differ at most in whitespace). */
  docs: Doc[];
  /** Newest first. */
  runs: CompareRun[];
}

// ---------- Saved contexts ----------

/** A signed-in user can keep this many doc sets. */
export const MAX_CONTEXTS = 20;

/** A saved doc set, as listed on "My contexts" (without the doc contents). */
export interface ContextSummary {
  id: string;
  name: string;
  /** Set on a branch: the context it was copied from. */
  parentId: string | null;
  parentName: string | null;
  docCount: number;
  chars: number;
  docNames: string[];
  runs: number;
  createdAt: string;
  lastUsedAt: string;
}
/** "Northwind › with team answers": how a branch reads outside its original's list. */
export const fullContextName = (c: { name: string; parentName?: string | null }) =>
  c.parentName ? `${c.parentName} › ${c.name}` : c.name;

export interface SavedContext extends ContextSummary {
  docs: Doc[];
}

export const RenameContextSchema = z.object({ name: z.string().trim().min(1).max(80) });

/** Runs this browser made before signing in, to add to the account. */
export const ClaimRunsSchema = z.object({
  runIds: z.array(z.string().regex(/^[a-f0-9]{12}$/)).max(20),
  browserToken: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
});

/** What the browser sends back after running a lane on the user's own model. */
export const ExternalResultSchema = z.object({
  report: z.unknown().optional(),
  error: z.string().max(300).optional(),
  model: z.string().max(200).optional(),
  inputTokens: z.number().int().min(0).max(10_000_000).optional(),
  outputTokens: z.number().int().min(0).max(10_000_000).optional(),
});
