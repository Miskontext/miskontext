import type { Doc, DummyReport, Step } from "./schema.ts";

// The honesty layer: the model may only claim it "found" something if the quote
// really appears in the docs. Anything it can't back up becomes a crash.

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[*_`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();

export function quoteExists(quote: string, docs: Doc[], docName?: string | null): boolean {
  const needle = normalize(quote);
  if (needle.length < 3) return false;
  const pool = docName ? docs.filter((d) => d.name === docName) : docs;
  const searchIn = pool.length > 0 ? pool : docs;
  return searchIn.some((d) => normalize(d.content).includes(needle));
}

export function verifyStep(step: Step, docs: Doc[]): Step {
  if (step.outcome === "crash") {
    return {
      ...step,
      quote: null,
      doc: null,
      question: step.question ?? "The docs don't say how to do this.",
    };
  }
  if (step.quote && quoteExists(step.quote, docs, step.doc)) return step;
  return {
    action: step.action,
    outcome: "crash",
    quote: null,
    doc: null,
    question: "The dummy claimed the docs cover this, but the quote it gave isn't in any doc.",
    fix: step.fix ?? null,
  };
}

/** One quote can back at most this many steps; more means it's padding, not proof. */
export const MAX_STEPS_PER_QUOTE = 2;

/** Small models sometimes write the outcome ("found", "crash") where the step's action belongs. */
const NOT_AN_ACTION = /^\s*(found|crash(ed)?|ok|done|stuck|missing|n\/?a|none|step)?\s*\d*[.:]?\s*$/i;

export function verifyReport(report: DummyReport, docs: Doc[]): DummyReport {
  const uses = new Map<string, number>();
  const steps = report.steps.map((raw, i) => {
    const s = NOT_AN_ACTION.test(raw.action) ? { ...raw, action: `Step ${i + 1}` } : raw;
    const step = verifyStep(s, docs);
    if (step.outcome !== "found" || !step.quote) return step;
    const key = normalize(step.quote);
    const n = (uses.get(key) ?? 0) + 1;
    uses.set(key, n);
    if (n <= MAX_STEPS_PER_QUOTE) return step;
    return {
      action: step.action,
      outcome: "crash" as const,
      quote: null,
      doc: null,
      question: "The dummy reused the same quote for several different steps, so the docs don't really cover this one.",
      fix: step.fix ?? null,
    };
  });
  const contradictions = report.contradictions.filter(
    (c) => quoteExists(c.a, docs) && quoteExists(c.b, docs),
  );
  // A step can't be "found" on one side of a disagreement the dummy itself
  // reported: picking a side is a guess, and the guess is exactly what we test for.
  const sides = contradictions.map((c) => ({ c, a: normalize(c.a), b: normalize(c.b) }));
  const overlaps = (x: string, y: string) => x.length >= 8 && y.length >= 8 && (x.includes(y) || y.includes(x));
  const checked = steps.map((step) => {
    if (step.outcome !== "found" || !step.quote) return step;
    const q = normalize(step.quote);
    const hit = sides.find((s) => overlaps(q, s.a) || overlaps(q, s.b));
    if (!hit) return step;
    return {
      action: step.action,
      outcome: "crash" as const,
      quote: null,
      doc: null,
      question: `The docs disagree here ("${hit.c.a}" vs "${hit.c.b}"). Which one is right?`,
      fix: "Keep one version of this rule and delete or correct the other.",
    };
  });
  const crashes = checked.filter((s) => s.outcome === "crash").length;
  // Never let the verdict claim more than the verified steps support.
  const verdict =
    crashes === 0 ? report.verdict : report.verdict === "doable" ? "doable_with_help" : report.verdict;
  return { ...report, steps: checked, contradictions, verdict };
}
