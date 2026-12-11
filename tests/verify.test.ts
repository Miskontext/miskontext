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
