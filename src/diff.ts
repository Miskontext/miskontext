// What changed between two runs' tasks and docs: a small LCS diff, by line for docs and by word for tasks.
import type { Doc } from "../shared/schema.ts";

export type Op = { type: "same" | "add" | "del"; text: string };

/** Above this many cells the LCS table is too big for a browser tab; show it as replaced instead. */
const MAX_CELLS = 4_000_000;

/** Longest-common-subsequence diff of two token lists, common start and end trimmed first. */
export function diff(a: string[], b: string[]): Op[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const head: Op[] = a.slice(0, start).map((text) => ({ type: "same", text }));
  const tail: Op[] = a.slice(endA).map((text) => ({ type: "same", text }));
  const x = a.slice(start, endA);
  const y = b.slice(start, endB);
  if (x.length * y.length > MAX_CELLS) {
    return [...head, ...x.map((text): Op => ({ type: "del", text })), ...y.map((text): Op => ({ type: "add", text })), ...tail];
  }
  // lcs[i][j] = length of the LCS of x[i..] and y[j..], in one flat array.
  const w = y.length + 1;
  const lcs = new Uint32Array((x.length + 1) * w);
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      lcs[i * w + j] = x[i] === y[j] ? lcs[(i + 1) * w + j + 1]! + 1 : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!);
    }
  }
  const middle: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) {
      middle.push({ type: "same", text: x[i]! });
      i++;
      j++;
    } else if (lcs[(i + 1) * w + j]! >= lcs[i * w + j + 1]!) middle.push({ type: "del", text: x[i++]! });
    else middle.push({ type: "add", text: y[j++]! });
  }
  while (i < x.length) middle.push({ type: "del", text: x[i++]! });
  while (j < y.length) middle.push({ type: "add", text: y[j++]! });
  return [...head, ...middle, ...tail];
}

/** Lines, ignoring what the app ignores everywhere: line endings, trailing spaces and extra blank lines. */
const lines = (text: string) =>
  text.replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim().split("\n");

export const diffLines = (a: string, b: string) => diff(lines(a), lines(b));

/** Word diff; render the ops with a space between words. */
export const diffWords = (a: string, b: string) => diff(a.trim().split(/\s+/), b.trim().split(/\s+/));

/** Share of words two texts have in common, in order (1 = same words). Below about half, a word diff is noise. */
export function wordOverlap(ops: Op[]): number {
  const same = ops.filter((o) => o.type === "same").length;
  const a = ops.filter((o) => o.type !== "add").length;
  const b = ops.filter((o) => o.type !== "del").length;
  return Math.max(a, b) === 0 ? 1 : same / Math.max(a, b);
}

export type Hunk = Op | { type: "skip"; count: number };

/** Changed lines with a little context around them; long unchanged stretches fold into a count. */
export function hunks(ops: Op[], context = 2): Hunk[] {
  const near = ops.map(() => false);
  ops.forEach((op, i) => {
    if (op.type === "same") return;
    for (let k = Math.max(0, i - context); k <= Math.min(ops.length - 1, i + context); k++) near[k] = true;
  });
  const out: Hunk[] = [];
  ops.forEach((op, i) => {
    if (near[i]) return out.push(op);
    const last = out[out.length - 1];
    if (last?.type === "skip") last.count++;
    else out.push({ type: "skip", count: 1 });
  });
  return out;
}

export interface DocsDiff {
  onlyA: Doc[];
  onlyB: Doc[];
  changed: { name: string; ops: Op[]; added: number; removed: number }[];
  same: string[];
}

/** Docs matched by name: which exist on one side only, which changed (whitespace aside), which are the same. */
export function docsDiff(a: Doc[], b: Doc[]): DocsDiff {
  const out: DocsDiff = { onlyA: [], onlyB: [], changed: [], same: [] };
  for (const doc of a) {
    const other = b.find((d) => d.name === doc.name);
    if (!other) {
      out.onlyA.push(doc);
      continue;
    }
    const ops = diffLines(doc.content, other.content);
    const added = ops.filter((o) => o.type === "add").length;
    const removed = ops.filter((o) => o.type === "del").length;
    if (added || removed) out.changed.push({ name: doc.name, ops, added, removed });
    else out.same.push(doc.name);
  }
  out.onlyB = b.filter((d) => !a.some((x) => x.name === d.name));
  return out;
}
