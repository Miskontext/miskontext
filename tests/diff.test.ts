import { describe, expect, it } from "vitest";
import { diffLines, diffWords, docsDiff, hunks, wordOverlap } from "../src/diff.ts";

describe("diff", () => {
  it("finds changed words in a task", () => {
    const ops = diffWords("Fix a typo on the login page", "Fix two typos on the login page");
    expect(ops.filter((o) => o.type === "del").map((o) => o.text)).toEqual(["a", "typo"]);
    expect(ops.filter((o) => o.type === "add").map((o) => o.text)).toEqual(["two", "typos"]);
    expect(ops.filter((o) => o.type !== "add").map((o) => o.text).join(" ")).toBe("Fix a typo on the login page");
    expect(wordOverlap(ops)).toBeGreaterThan(0.5);
    // Two unrelated tasks share few words, so the page shows them whole instead.
    expect(wordOverlap(diffWords("Set up the project on a new laptop", "Fix a typo on the login page"))).toBeLessThan(0.5);
  });

  it("diffs lines and folds unchanged stretches", () => {
    const a = ["one", "two", "three", "four", "five", "six", "seven", "eight"].join("\n");
    const b = a.replace("five", "FIVE");
    const ops = diffLines(a, b);
    expect(ops.filter((o) => o.type !== "same")).toEqual([
      { type: "del", text: "five" },
      { type: "add", text: "FIVE" },
    ]);
    const h = hunks(ops, 1);
    expect(h[0]).toEqual({ type: "skip", count: 3 });
    expect(h.at(-1)).toEqual({ type: "skip", count: 2 });
  });

  it("ignores trailing spaces and line endings", () => {
    expect(diffLines("a\r\nb  \n", "a\nb").every((o) => o.type === "same")).toBe(true);
  });

  it("matches docs by name: added, removed, changed, same", () => {
    const d = docsDiff(
      [{ name: "README.md", content: "# Hi\nRun it." }, { name: "old.md", content: "x" }, { name: "same.md", content: "s" }],
      [{ name: "README.md", content: "# Hi\nRun it twice." }, { name: "team-answers.md", content: "y" }, { name: "same.md", content: "s" }],
    );
    expect(d.onlyB.map((x) => x.name)).toEqual(["team-answers.md"]);
    expect(d.onlyA.map((x) => x.name)).toEqual(["old.md"]);
    expect(d.changed).toMatchObject([{ name: "README.md", added: 1, removed: 1 }]);
    expect(d.same).toEqual(["same.md"]);
  });
});

describe("What's different: results", () => {
  it("takes each dummy's latest finished result in a box", async () => {
    const { latestByDummy } = await import("../src/SetDiff.tsx");
    const run = (dummies: { emoji: string; label: string; crashes: number | null }[]) => ({ dummies }) as never;
    const set = {
      runs: [run([{ emoji: "🧪", label: "Gemma", crashes: 0 }]), run([{ emoji: "🤖", label: "Nano", crashes: null }]), run([{ emoji: "🤖", label: "Nano", crashes: 2 }])],
    } as never;
    expect([...latestByDummy(set).values()].map((d) => `${d.label}:${d.crashes}`)).toEqual(["Gemma:0", "Nano:2"]);
  });

  it("doesn't count extra blank lines as a change", () => {
    expect(docsDiff([{ name: "a.md", content: "# A\n\n\n\nText" }], [{ name: "a.md", content: "# A\n\nText" }]).same).toEqual(["a.md"]);
  });
});

describe("Why different", () => {
  it("says the whole difference in one line", async () => {
    const { headline } = await import("../src/SetDiff.tsx");
    const d = docsDiff(
      [{ name: "a.md", content: "x" }, { name: "team-answers.md", content: "q" }],
      [{ name: "a.md", content: "x" }],
    );
    expect(headline({ task: "Refund" }, { task: "refund " }, d)).toBe("Same task · 1 doc different");
    expect(headline({ task: "Fix a typo" }, { task: "Set up" }, docsDiff([], []))).toBe("Different task · same docs");
  });

  it("picks boxes: one click with two boxes, a third pick replaces the oldest", async () => {
    const { pick } = await import("../src/MyRunsScreen.tsx");
    const sets = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `k${i}` })) as never;
    expect(pick(sets(2), [], "k1")).toEqual(["k0", "k1"]);
    expect(pick(sets(2), ["k0", "k1"], "k0")).toEqual([]);
    expect(pick(sets(3), [], "k2")).toEqual(["k2"]);
    expect(pick(sets(3), ["k2"], "k0")).toEqual(["k0", "k2"]);
    expect(pick(sets(3), ["k0", "k2"], "k1")).toEqual(["k1", "k2"]);
  });
});
