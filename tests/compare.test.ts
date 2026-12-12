import { describe, expect, it } from "vitest";
import { keywords, normTask, recurringGaps, similar, summarizeLanes } from "../shared/compare.ts";
import type { CompareLane, CompareRun } from "../shared/schema.ts";
import { compareKey, docsFingerprint } from "../netlify/lib/contexts.ts";
import { verdict } from "../src/CompareScreen.tsx";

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

describe("My runs: boxes", () => {
  it("splits each context into boxes of the same task and docs, colored per group", async () => {
    const { groupRuns, SET_COLORS } = await import("../src/MyRunsScreen.tsx");
    const r = (id: string, contextId: string, compareKey: string) =>
      ({ id, contextId, contextName: contextId, compareKey, task: `task ${compareKey}`, docNames: [] }) as never;
    const groups = groupRuns([r("1", "c1", "x"), r("2", "c2", "z"), r("3", "c1", "y"), r("4", "c1", "x")]);
    expect(groups.map((g) => g.sets.map((s) => s.runs.map((x) => x.id).join("")))).toEqual([["14", "3"], ["2"]]);
    // Colors only need to tell boxes apart within a group, so each group starts again.
    expect(groups.map((g) => g.sets.map((s) => s.color))).toEqual([[SET_COLORS[0], SET_COLORS[1]], [SET_COLORS[0]]]);
  });
});

describe("branches", () => {
  it("names branches: the answers branch, the next free \"Edit N\", and no duplicates", async () => {
    const { ANSWERS_BRANCH, nextEditName, uniqueName } = await import("../netlify/lib/contexts.ts");
    expect(ANSWERS_BRANCH).toBe("with team answers");
    expect(nextEditName([])).toBe("Edit 1");
    expect(nextEditName(["Edit 1", "Edit 3"])).toBe("Edit 2");
    expect(uniqueName("with team answers", [])).toBe("with team answers");
    expect(uniqueName("with team answers", ["with team answers"])).toBe("with team answers (2)");
    expect(uniqueName("  clearer   steps ", ["x"])).toBe("clearer steps");
    expect(uniqueName("   ", [])).toBe("Edit");
  });

  it("reads a branch as \"original › branch\" outside its original", async () => {
    const { fullContextName } = await import("../shared/schema.ts");
    expect(fullContextName({ name: "with team answers", parentName: "Northwind" })).toBe("Northwind › with team answers");
    expect(fullContextName({ name: "Northwind", parentName: null })).toBe("Northwind");
  });

  it("lists each original followed by its branches", async () => {
    const { nestBranches } = await import("../src/MyContextsScreen.tsx");
    const c = (id: string, parentId: string | null = null) => ({ id, parentId });
    expect(nestBranches([c("b1", "a"), c("x"), c("a"), c("b2", "a")]).map((x) => x.id)).toEqual(["x", "a", "b1", "b2"]);
  });

  it("puts branch groups right after their original on My runs", async () => {
    const { groupByContext } = await import("../src/MyRunsScreen.tsx");
    const r = (id: string, contextId: string | null, parent: string | null = null) =>
      ({ id, contextId, contextName: contextId, contextParentId: parent, contextParentName: parent }) as never;
    const groups = groupByContext([r("1", "br", "nw"), r("2", "lantern"), r("3", "nw"), r("4", null)]);
    // The branch has the newest run, so its whole family comes first.
    expect(groups.map((g) => g.key)).toEqual(["nw", "br", "lantern", "none"]);
    // A branch whose original has no runs listed still shows, on its own.
    expect(groupByContext([r("1", "br", "gone")]).map((g) => g.key)).toEqual(["br"]);
  });

  it("knows when docs differ from the saved ones, ignoring order and whitespace", async () => {
    const { docsChanged } = await import("../src/SetupWizard.tsx");
    const base = [
      { name: "a.md", content: "# A\nhello" },
      { name: "b.md", content: "b" },
    ];
    expect(docsChanged([base[1]!, { name: "a.md", content: "# A  \r\nhello\n\n\n" }], base)).toBe(false);
    expect(docsChanged([base[0]!, { name: "b.md", content: "b!" }], base)).toBe(true);
    expect(docsChanged([base[0]!], base)).toBe(true);
    expect(docsChanged(base, null)).toBe(false);
  });
});
