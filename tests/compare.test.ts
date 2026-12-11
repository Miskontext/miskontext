import { describe, expect, it } from "vitest";
import { keywords, normTask, recurringGaps, similar, summarizeLanes } from "../shared/compare.ts";
import type { CompareLane, CompareRun } from "../shared/schema.ts";
import { compareKey, docsFingerprint } from "../netlify/lib/contexts.ts";
import { verdict } from "../src/CompareScreen.tsx";
import { firstOfSet } from "../src/MyRunsScreen.tsx";

const lane = (dummy: string, model: string, crashes: number | null, questions: string[] = [], reused = false): CompareLane => ({
  dummy,
  meta: { label: dummy, emoji: "🤖", blurb: "" },
  model,
  status: crashes === null ? "running" : "done",
  reused,
  crashes,
  verdict: crashes === null ? null : crashes === 0 ? "doable" : "impossible",
  questions,
  contradictions: [],
});
const run = (id: string, lanes: CompareLane[]): CompareRun => ({ id, createdAt: "2026-12-11T00:00:00Z", lanes });

describe("compare: matching runs", () => {
  it("treats tasks that differ only in case and spacing as the same", () => {
    expect(normTask("  Fix a  typo\non the Login page ")).toBe("fix a typo on the login page");
  });

  it("keys runs by docs (whitespace ignored) and task", () => {
    const docs = [{ name: "README.md", content: "# Lantern\nRun it." }];
    const spaced = [{ name: "README.md", content: "# Lantern  \nRun it.\n\n" }];
    const other = [{ name: "README.md", content: "# Lantern\nRun it twice." }];
    expect(compareKey(docsFingerprint(spaced), "Fix a typo")).toBe(compareKey(docsFingerprint(docs), "fix a  typo"));
    expect(compareKey(docsFingerprint(other), "Fix a typo")).not.toBe(compareKey(docsFingerprint(docs), "Fix a typo"));
    expect(compareKey(docsFingerprint(docs), "Fix two typos")).not.toBe(compareKey(docsFingerprint(docs), "Fix a typo"));
  });

  it("puts the Compare button on the newest run of each set only", () => {
    const r = (id: string, compareKey: string) => ({ id, compareKey }) as never;
    expect(firstOfSet([r("1", "a"), r("2", "b"), r("3", "a")]).map((x) => x.first)).toEqual([true, true, false]);
  });
});

describe("compare: lanes", () => {
  it("lines up each dummy and model across runs, newest first", () => {
    const runs = [
      run("new", [lane("senior", "ultra", 3), lane("junior", "super", 0, [], true)]),
      run("mid", [lane("senior", "ultra", 5), lane("junior", "super", 0)]),
      run("old", [lane("senior", "super", 6)]),
    ];
    const [seniorUltra, junior, seniorSuper] = summarizeLanes(runs);
    expect(seniorUltra).toMatchObject({ crashes: [3, 5, null], min: 3, max: 5, through: 0, finished: 2, fresh: 2 });
    expect(junior).toMatchObject({ crashes: [0, 0, null], through: 2, fresh: 1 });
    // The same dummy on another model is its own column.
    expect(seniorSuper).toMatchObject({ crashes: [null, null, 6] });
  });
});

describe("compare: recurring gaps", () => {
  it("groups the same question in different words", () => {
    expect(similar(keywords("Which port does the dev server use, 3000 or 5173?"), keywords("Does the dev server run on port 3000 or 5173?"))).toBe(true);
    expect(similar(keywords("How do I open a pull request?"), keywords("Where do I open a PR?"))).toBe(true);
    expect(similar(keywords("Which port does the dev server use?"), keywords("Where is the standard env file?"))).toBe(false);
  });

  it("counts runs, not repeats, and sorts the most common first", () => {
    const runs = [
      run("1", [lane("a", "m", 2, ["Where is the env file?", "Which port does the dev server use?"]), lane("b", "m", 1, ["Where is the standard env file kept?"])]),
      run("2", [lane("a", "m", 1, ["Where exactly is the env file?"])]),
      run("3", [lane("a", "m", 1, ["Where is the env file?"])]),
    ];
    const gaps = recurringGaps(runs);
    expect(gaps).toHaveLength(2);
    expect(gaps[0]).toMatchObject({ question: "Where is the env file?", laneKeys: ["a|m", "b|m"] });
    expect(gaps[0]!.runIds.sort()).toEqual(["1", "2", "3"]);
    expect(gaps[0]!.variants).toHaveLength(2);
    expect(gaps[1]!.runIds).toEqual(["1"]);
  });

  it("sums it up in one sentence", () => {
    const runs = [run("1", [lane("a", "m", 1, ["Where is the env file?"])]), run("2", [lane("a", "m", 0)])];
    const text = verdict(runs, summarizeLanes(runs), recurringGaps(runs));
    expect(text).toContain("a (m) got through in 1 of 2");
    expect(text).toContain("No gap came up in every run");
    const stuck = [run("1", [lane("a", "m", 1, ["Where is the env file?"])]), run("2", [lane("a", "m", 1, ["Where is the env file?"])])];
    expect(verdict(stuck, summarizeLanes(stuck), recurringGaps(stuck))).toBe(
      "No lane got through in any of the 2 runs. 1 gap came up in every run: those are real holes in the docs, not a model having a bad day. Fix them first.",
    );
  });
});
