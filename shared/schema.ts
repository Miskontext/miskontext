import { z } from "zod";
import { DUMMY_IDS } from "./dummies.ts";

// ---------- Input ----------

export const DocSchema = z.object({
  name: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(60_000),
});
export type Doc = z.infer<typeof DocSchema>;

export const CreateRunSchema = z.object({
  task: z.string().trim().min(5).max(500),
  docs: z.array(DocSchema).min(1).max(12),
  dummies: z.array(z.enum(DUMMY_IDS)).min(1).max(DUMMY_IDS.length),
  parentRunId: z
    .string()
    .regex(/^[a-f0-9]{12}$/)
    .optional(),
});
export type CreateRunInput = z.infer<typeof CreateRunSchema>;

// ---------- Model output (structured output schema) ----------
// Keep this schema simple: no min/max/regex, so it stays compatible with
// structured outputs. Business rules are enforced in shared/verify.ts.

export const StepSchema = z.object({
  action: z.string().describe("What the dummy tries to do in this step."),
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

export type DummyStatus = "queued" | "running" | "done" | "error";

export interface DummyRunView {
  dummy: (typeof DUMMY_IDS)[number];
  status: DummyStatus;
  model: string | null;
  report: DummyReport | null;
  error: string | null;
}

export interface RunView {
  id: string;
  task: string;
  docs: Doc[];
  createdAt: string;
  dummies: DummyRunView[];
  /** The run this one reruns, with its per-dummy results for before/after. */
  parent: { id: string; dummies: DummyRunView[] } | null;
}
