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

export function verifyReport(report: DummyReport, docs: Doc[]): DummyReport {
  const steps = report.steps.map((s) => verifyStep(s, docs));
  const contradictions = report.contradictions.filter(
    (c) => quoteExists(c.a, docs) && quoteExists(c.b, docs),
  );
  const crashes = steps.filter((s) => s.outcome === "crash").length;
  // Never let the verdict claim more than the verified steps support.
  const verdict =
    crashes === 0 ? report.verdict : report.verdict === "doable" ? "doable_with_help" : report.verdict;
  return { ...report, steps, contradictions, verdict };
}
