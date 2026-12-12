import { describe, expect, it } from "vitest";
import type { DummyRunView, Step } from "../shared/schema.ts";
import { LANTERN, NORTHWIND, sampleAnswer } from "../src/samples/index.ts";
import {
  ANSWERS_DOC,
  docsWithAnswers,
  looksOffTopic,
  mergeQuestions,
  totalCrashes,
  unusedDocs,
} from "../src/report.ts";

const crash = (question: string): Step => ({
  action: "x",
  outcome: "crash",
  quote: null,
  doc: null,
  question,
  fix: "Write it down.",
});
const found = (doc: string): Step => ({
  action: "y",
  outcome: "found",
  quote: "q",
  doc,
  question: null,
  fix: null,
});

const lane = (dummy: DummyRunView["dummy"], steps: Step[]): DummyRunView => ({
  dummy,
  meta: { label: dummy, emoji: "🧪", blurb: "" },
  status: "done",
  model: "m",
  error: null,
  external: false,
  report: { steps, contradictions: [], verdict: "doable_with_help", summary: "" },
});

const lanes = [
  lane("newcomer", [crash("Where is the standard env file?"), found("README.md")]),
  lane("agent", [crash("Where exactly is the standard env file kept?"), crash("Who reviews PRs?")]),
];

describe("mergeQuestions", () => {
  it("merges near-duplicate questions and records which dummies hit them", () => {
    const merged = mergeQuestions(lanes);
    expect(merged).toHaveLength(2);
    expect(merged[0]?.dummies).toEqual(["newcomer", "agent"]);
  });
});

describe("mergeQuestions keeps distinct questions apart", () => {
  it("doesn't merge questions that only share filler words", () => {
    const merged = mergeQuestions([
      lane("newcomer", [
        crash('What exactly does "the usual" mean here? Who or where is it?'),
        crash('What exactly does "someone" mean here? Who or where is it?'),
      ]),
    ]);
    expect(merged).toHaveLength(2);
  });
});

describe("mergeQuestions with the task", () => {
  const task = "Approve and send a $640 refund to a customer whose order arrived damaged.";
  // Real questions from a Northwind run: 10 wordings of 6 gaps.
  const merged = mergeQuestions(
    [
      lane("nano", [crash("Which timeframe (30 days or 14 days) applies to damaged-item refunds?"), crash("What is the usual limit for refunds?")]),
      lane("super", [
        crash("What is the exact dollar amount of the usual refund limit?"),
        crash("Who is the lead that must approve refunds over the usual limit?"),
        crash("Which admin panel do I use to issue refunds?"),
        crash("Which tracker should I use to log the refund?"),
        crash("Which standard macro should I use to notify the customer?"),
      ]),
      lane("ultra", [
        crash("Which time limit applies for damaged-item refunds: 30 days or 14 days?"),
        crash("Which admin panel do I use and how do I access it?"),
        crash("Which macro is the standard macro for refund notifications?"),
      ]),
    ] as never,
    task,
  );
  const group = (q: string) => merged.find((m) => m.question === q)?.dummies;

  it("merges the same question asked in other words", () => {
    expect(merged).toHaveLength(6);
    expect(group("Which admin panel do I use to issue refunds?")).toEqual(["super", "ultra"]);
    expect(group("What is the usual limit for refunds?")).toEqual(["nano", "super"]);
  });

  it("keeps different gaps apart even when they share the task's words", () => {
    // A time limit and a dollar limit are different questions.
    expect(group("Which timeframe (30 days or 14 days) applies to damaged-item refunds?")).toEqual(["nano", "ultra"]);
    expect(group("Who is the lead that must approve refunds over the usual limit?")).toEqual(["super"]);
  });
});

describe("totalCrashes", () => {
  it("counts crashes across lanes", () => {
    expect(totalCrashes(lanes)).toBe(3);
  });
});

describe("unusedDocs", () => {
  it("lists docs no dummy quoted", () => {
    const docs = [
      { name: "README.md", content: "a" },
      { name: "old-wiki.md", content: "b" },
    ];
    expect(unusedDocs(docs, lanes)).toEqual(["old-wiki.md"]);
  });
});

describe("docsWithAnswers", () => {
  const docs = [{ name: "README.md", content: "hello" }];

  it("adds a team-answers doc with only the answered questions", () => {
    const out = docsWithAnswers(docs, [
      { question: "Who reviews PRs?", answer: "Dana on the core team." },
      { question: "Skipped?", answer: "  " },
    ]);
    expect(out).toHaveLength(2);
    expect(out[1]?.name).toBe(ANSWERS_DOC);
    expect(out[1]?.content).toContain("Dana on the core team.");
    expect(out[1]?.content).not.toContain("Skipped?");
  });

  it("appends to an existing team-answers doc on later reruns", () => {
    const once = docsWithAnswers(docs, [{ question: "A?", answer: "1" }]);
    const twice = docsWithAnswers(once, [{ question: "B?", answer: "2" }]);
    expect(twice).toHaveLength(2);
    expect(twice[1]?.content).toContain("A?");
    expect(twice[1]?.content).toContain("B?");
  });
});

describe("sampleAnswer", () => {
  it("picks the best-matching answer using whole words", () => {
    expect(sampleAnswer(LANTERN, "Where is the standard env file kept?")).toContain("1Password");
    expect(sampleAnswer(LANTERN, "How do I get the fix to production?")).toContain("Merging to main");
    expect(sampleAnswer(NORTHWIND, "What is the usual limit for refunds?")).toContain("$500");
  });

  it("returns nothing when no keyword matches", () => {
    expect(sampleAnswer(LANTERN, "What colour is the logo?")).toBe("");
  });
});

describe("looksOffTopic", () => {
  it("flags runs where almost no step found an answer", () => {
    const crashes = Array.from({ length: 8 }, () => crash("q"));
    expect(looksOffTopic([lane("trainee", crashes)])).toBe(true);
    expect(looksOffTopic([lane("trainee", [...crashes, found("a.md"), found("a.md")])])).toBe(false);
    expect(looksOffTopic([lane("trainee", [crash("q")])])).toBe(false);
  });
});

describe("looksOffTopic votes", () => {
  it("trusts it when half the dummies say the docs don't cover the task", () => {
    const l = lane("trainee", [found("a.md"), found("a.md"), found("a.md")]);
    l.report!.summary = "These docs don't cover this task. They are about a website.";
    expect(looksOffTopic([l, lane("junior", [found("a.md"), found("a.md")])])).toBe(true);
    expect(looksOffTopic([lane("junior", [found("a.md"), found("a.md")])])).toBe(false);
  });
});

describe("My runs", () => {
  it("groups runs by context, newest first, with unsaved runs last", async () => {
    const { groupByContext } = await import("../src/MyRunsScreen.tsx");
    const run = (id: string, contextId: string | null, contextName: string | null) => ({
      id, task: "t", createdAt: "2026-12-11T00:00:00Z", parentRunId: null, docNames: [], contextId, contextName, dummies: [], compareKey: "k", contextParentId: null, contextParentName: null,
    });
    const groups = groupByContext([run("1", null, null), run("2", "c1", "Lantern"), run("3", "c2", "Northwind"), run("4", "c1", "Lantern")]);
    expect(groups.map((g) => [g.name, g.runs.map((r) => r.id).join("")])).toEqual([
      ["Lantern", "24"],
      ["Northwind", "3"],
      ["Not saved as a context", "1"],
    ]);
  });
});
