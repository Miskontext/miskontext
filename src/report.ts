import { keywords, similar as sameAsk } from "../shared/compare.ts";
import type { DummyId } from "../shared/dummies.ts";
import type { Doc, DummyRunView } from "../shared/schema.ts";

// Pure helpers that turn per-dummy reports into the combined report.

export const ANSWERS_DOC = "team-answers.md";

export function crashCount(lane: DummyRunView): number {
  return lane.report?.steps.filter((s) => s.outcome === "crash").length ?? 0;
}

export function totalCrashes(lanes: DummyRunView[]): number {
  return lanes.reduce((sum, l) => sum + crashCount(l), 0);
}

/**
 * How much of the task the docs cover: steps that found a verified quote, out of
 * all steps, across every finished dummy. Computed from the checked reports, not
 * from the model's own verdict.
 */
export function coverage(lanes: DummyRunView[]): { found: number; total: number } {
  let found = 0;
  let total = 0;
  for (const l of lanes) {
    for (const s of l.report?.steps ?? []) {
      total++;
      if (s.outcome === "found") found++;
    }
  }
  return { found, total };
}

/** The phrase the dummies are told to open their summary with when the docs don't fit the task. */
export const OFF_TOPIC_PHRASE = "these docs don't cover this task";

/**
 * True when the docs answer almost none of the task's steps (checked from the
 * verified steps), or when at least half the finished dummies say so.
 */
export function looksOffTopic(lanes: DummyRunView[]): boolean {
  const { found, total } = coverage(lanes);
  if (total >= 3 && found / total < 0.15) return true;
  const done = lanes.filter((l) => l.report);
  const votes = done.filter((l) => l.report!.summary.toLowerCase().replace(/’/g, "'").startsWith(OFF_TOPIC_PHRASE)).length;
  return done.length > 0 && votes * 2 >= done.length;
}

export function isSettled(lanes: DummyRunView[]): boolean {
  return lanes.every((l) => l.status === "done" || l.status === "error");
}

export interface MergedQuestion {
  question: string;
  fix: string | null;
  dummies: DummyId[];
}

const STOP = new Set(
  "a an the is are do does did i we you it its this that to of in on at for with what which who whom where how when why should be can could would will my our your there here exactly or and if then need know have has get mean means".split(
    " ",
  ),
);

function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 1 && !STOP.has(w)),
  );
}

function similar(a: Set<string>, b: Set<string>): boolean {
  if (a.size === 0 || b.size === 0) return false;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  // Jaccard similarity: strict enough that distinct questions stay apart.
  return shared / (a.size + b.size - shared) >= 0.6;
}

/**
 * Questions from every dummy's crashes, with near-duplicates merged: the same words, or the same
 * key words once the task's own words are left out ("refund" says nothing when the task is a
 * refund). A question joins a group only if it matches every question already in it, so two
 * different gaps that each resemble a third stay apart.
 */
export function mergeQuestions(lanes: DummyRunView[], task = ""): MergedQuestion[] {
  const taskWords = keywords(task);
  const keyOf = (q: string) => {
    const all = keywords(q);
    const own = new Set([...all].filter((w) => !taskWords.has(w) && !STOP.has(w)));
    return own.size > 0 ? own : all;
  };
  const merged: (MergedQuestion & { members: { words: Set<string>; key: Set<string> }[] })[] = [];
  for (const lane of lanes) {
    for (const step of lane.report?.steps ?? []) {
      if (step.outcome !== "crash" || !step.question) continue;
      const me = { words: words(step.question), key: keyOf(step.question) };
      const match = merged.find((m) =>
        m.members.every((x) => similar(x.words, me.words) || sameAsk(x.key, me.key)),
      );
      if (match) {
        match.members.push(me);
        if (!match.dummies.includes(lane.dummy)) match.dummies.push(lane.dummy);
        if (!match.fix && step.fix) match.fix = step.fix;
      } else {
        merged.push({ question: step.question, fix: step.fix, dummies: [lane.dummy], members: [me] });
      }
    }
  }
  return merged
    .sort((a, b) => b.dummies.length - a.dummies.length)
    .map(({ members: _members, ...rest }) => rest);
}

export function mergeContradictions(lanes: DummyRunView[]) {
  const seen = new Set<string>();
  const out: { a: string; b: string; note: string }[] = [];
  for (const lane of lanes) {
    for (const c of lane.report?.contradictions ?? []) {
      const id = [c.a, c.b].sort().join("|");
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(c);
    }
  }
  return out;
}

/** Docs that no dummy ever quoted. */
export function unusedDocs(docs: Doc[], lanes: DummyRunView[]): string[] {
  const used = new Set<string>();
  for (const lane of lanes) {
    for (const s of lane.report?.steps ?? []) if (s.outcome === "found" && s.doc) used.add(s.doc);
  }
  return docs.map((d) => d.name).filter((n) => !used.has(n) && n !== ANSWERS_DOC);
}

/** Adds the answered questions to the docs as (or into) team-answers.md. */
export function docsWithAnswers(docs: Doc[], answers: { question: string; answer: string }[]): Doc[] {
  const filled = answers.filter((a) => a.answer.trim());
  if (filled.length === 0) return docs;
  const block = filled.map((a) => `**Q: ${a.question.trim()}**\n\nA: ${a.answer.trim()}`).join("\n\n");
  const existing = docs.find((d) => d.name === ANSWERS_DOC);
  if (existing) {
    return docs.map((d) => (d.name === ANSWERS_DOC ? { ...d, content: `${d.content}\n\n${block}` } : d));
  }
  const header = "# Team answers\n\nAnswers to the questions a newcomer would otherwise have to ask.";
  return [...docs, { name: ANSWERS_DOC, content: `${header}\n\n${block}` }];
}

export function questionsMarkdown(task: string, questions: MergedQuestion[]): string {
  const lines = questions.map((q) => `- [ ] ${q.question}${q.fix ? `\n  - Suggested fix: ${q.fix}` : ""}`);
  return `# Questions a newcomer would ask\n\nTask: ${task}\n\n${lines.join("\n")}\n`;
}
