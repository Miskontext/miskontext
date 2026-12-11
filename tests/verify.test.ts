import { describe, expect, it } from "vitest";
import type { DummyReport } from "../shared/schema.ts";
import { quoteExists, verifyReport } from "../shared/verify.ts";
import { buildUserPrompt } from "../netlify/lib/dummies.ts";
import { LANTERN } from "../src/samples/index.ts";

const docs = LANTERN.docs;

describe("quoteExists", () => {
  it("finds quotes despite markdown and whitespace differences", () => {
    expect(quoteExists("Don't merge your own PRs.", docs)).toBe(true);
    expect(quoteExists("The login page is   src/pages/Login.tsx", docs, "setup-guide.md")).toBe(true);
  });

  it("rejects invented quotes", () => {
    expect(quoteExists("Deploy with npm run deploy", docs)).toBe(false);
  });
});

describe("verifyReport", () => {
  const report: DummyReport = {
    steps: [
      { action: "Find the login page", outcome: "found", quote: "The login page is src/pages/Login.tsx.", doc: "setup-guide.md", question: null, fix: null },
      { action: "Deploy", outcome: "found", quote: "Run npm run deploy", doc: "README.md", question: null, fix: null },
    ],
    contradictions: [
      { a: "The app runs on http://localhost:3000.", b: "It listens on port 5173.", note: "Ports disagree." },
      { a: "made up", b: "also made up", note: "Fake." },
    ],
    verdict: "doable",
    summary: "Went fine.",
  };

  const verified = verifyReport(report, docs);

  it("keeps real quotes and turns invented ones into crashes", () => {
    expect(verified.steps[0]?.outcome).toBe("found");
    expect(verified.steps[1]?.outcome).toBe("crash");
  });

  it("drops contradictions that can't be quoted", () => {
    expect(verified.contradictions).toHaveLength(1);
  });

  it("never lets the verdict claim more than the steps support", () => {
    expect(verified.verdict).toBe("doable_with_help");
  });
});

describe("buildUserPrompt", () => {
  it("includes every doc and the task", () => {
    const prompt = buildUserPrompt(LANTERN.task, docs);
    for (const d of docs) expect(prompt).toContain(`<doc name="${d.name}">`);
    expect(prompt).toContain(LANTERN.task);
  });
});

describe("quote reuse", () => {
  it("turns the third use of one quote into a crash", () => {
    const docs = [{ name: "a.md", content: "Photos for the menu are in the shared drive." }];
    const step = (action: string) => ({ action, outcome: "found" as const, quote: "Photos for the menu are in the shared drive.", doc: "a.md", question: null, fix: null });
    const r = verifyReport({ steps: [step("a"), step("b"), step("c"), step("d")], contradictions: [], verdict: "doable", summary: "" }, docs);
    expect(r.steps.map((s) => s.outcome)).toEqual(["found", "found", "crash", "crash"]);
    expect(r.verdict).toBe("doable_with_help");
  });
});

describe("step names", () => {
  it("replaces an outcome word written as the step's action", () => {
    const docs = [{ name: "a.md", content: "Ask the customer for a photo." }];
    const report = verifyReport(
      {
        steps: [
          { action: "found", outcome: "found", quote: "Ask the customer for a photo.", doc: "a.md", question: null, fix: null },
          { action: "Crash", outcome: "crash", quote: null, doc: null, question: "Which limit?", fix: null },
          { action: "Check the refund window", outcome: "crash", quote: null, doc: null, question: "14 or 30 days?", fix: null },
        ],
        contradictions: [],
        verdict: "doable_with_help",
        summary: "",
      },
      docs,
    );
    expect(report.steps.map((s) => s.action)).toEqual(["Step 1", "Step 2", "Check the refund window"]);
  });
});

describe("contradictions", () => {
  it("turns a step found on one side of a reported disagreement into a crash", () => {
    const docs = [
      { name: "policy.md", content: "Customers can get a full refund within 30 days of delivery if the item arrived damaged." },
      { name: "handbook.md", content: "Damaged-item refunds are accepted within 14 days of delivery." },
    ];
    const report = verifyReport(
      {
        steps: [
          {
            action: "Check the refund window",
            outcome: "found",
            quote: "Customers can get a full refund within 30 days of delivery",
            doc: "policy.md",
            question: null,
            fix: null,
          },
        ],
        contradictions: [
          {
            a: "Customers can get a full refund within 30 days of delivery if the item arrived damaged.",
            b: "Damaged-item refunds are accepted within 14 days of delivery.",
            note: "30 vs 14 days",
          },
        ],
        verdict: "doable",
        summary: "",
      },
      docs,
    );
    expect(report.steps[0]!.outcome).toBe("crash");
    expect(report.steps[0]!.question).toMatch(/Which one is right/);
    expect(report.verdict).toBe("doable_with_help");
  });
});
