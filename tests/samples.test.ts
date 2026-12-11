import { describe, expect, it } from "vitest";
import { LANTERN, NORTHWIND, isPristineSample, plantedCaught } from "../src/samples/index.ts";

const crash = (question: string, action = "Do the step") => ({ action, outcome: "crash" as const, quote: null, doc: null, question, fix: null });
const found = (action: string) => ({ action, outcome: "found" as const, quote: "q", doc: "d", question: null, fix: null });
const report = (steps: ReturnType<typeof crash>[], contradictions: { a: string; b: string; note: string }[] = []) => ({
  steps,
  contradictions,
  verdict: "doable_with_help" as const,
  summary: "",
});

describe("planted problems", () => {
  it("counts a gap only when the dummy asks about it, not when a step merely names it", () => {
    const r = report([crash("What is the usual limit for refunds?", "Get sign-off from a lead if over the limit"), found("Log the refund in the tracker") as never]);
    expect(plantedCaught(NORTHWIND, r)).toEqual([false, true, false, false, false, false]);
  });

  it("counts a reported disagreement", () => {
    const r = report([], [{ a: "within 30 days of delivery", b: "within 14 days of delivery", note: "The docs disagree." }]);
    expect(plantedCaught(NORTHWIND, r)[0]).toBe(true);
  });

  it("matches short keywords as whole words only", () => {
    // "env" must not match "environment" in a deploy question.
    const r = report([crash("Which environment should I check after the deploy?")]);
    expect(plantedCaught(LANTERN, r)).toEqual([false, false, true, false, false]);
  });

  it("only applies to the sample docs as shipped", () => {
    expect(isPristineSample(NORTHWIND, NORTHWIND.docs)).toBe(true);
    expect(isPristineSample(NORTHWIND, [...NORTHWIND.docs, { name: "team-answers.md", content: "x" }])).toBe(false);
    expect(isPristineSample(NORTHWIND, [{ ...NORTHWIND.docs[0]!, content: "edited" }, NORTHWIND.docs[1]!])).toBe(false);
    // Extra blank lines don't count as an edit.
    const spaced = NORTHWIND.docs.map((d) => ({ ...d, content: d.content.replace(/\n/g, "  \n\n") + "\n\n" }));
    expect(isPristineSample(NORTHWIND, spaced)).toBe(true);
  });
});
