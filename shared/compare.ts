// Comparing runs of the same task on the same docs: which lanes are steady,
// and which gaps come up again and again. Pure functions, shared by the server and the page.
import type { CompareRun } from "./schema.ts";

/** Tasks match when only case and spacing differ. */
export const normTask = (task: string) => task.trim().replace(/\s+/g, " ").toLowerCase();

/** A lane is one dummy on one model: the same dummy on another model is compared separately. */
export const laneKey = (lane: { dummy: string; model: string | null }) => `${lane.dummy}|${lane.model ?? ""}`;

export interface LaneSummary {
  key: string;
  emoji: string;
  label: string;
  model: string | null;
  /** Finished results, newest run first; null where the lane wasn't in that run or didn't finish. */
  crashes: (number | null)[];
  min: number | null;
  max: number | null;
  /** Finished results with 0 crashes. */
  through: number;
  finished: number;
  /** Fresh answers (not reused from an earlier identical run). */
  fresh: number;
}

/** One column per lane, in the order lanes first appear (runs are newest first). */
export function summarizeLanes(runs: CompareRun[]): LaneSummary[] {
  const lanes = new Map<string, LaneSummary>();
  for (const run of runs) {
    for (const l of run.lanes) {
      const key = laneKey(l);
      if (!lanes.has(key)) {
        lanes.set(key, {
          key,
          emoji: l.meta.emoji,
          label: l.meta.label,
          model: l.model,
          crashes: [],
          min: null,
          max: null,
          through: 0,
          finished: 0,
          fresh: 0,
        });
      }
    }
  }
  for (const lane of lanes.values()) {
    for (const run of runs) {
      const l = run.lanes.find((x) => laneKey(x) === lane.key);
      const crashes = l?.crashes ?? null;
      lane.crashes.push(crashes);
      if (crashes === null) continue;
      lane.finished++;
      if (!l!.reused) lane.fresh++;
      if (crashes === 0) lane.through++;
      lane.min = lane.min === null ? crashes : Math.min(lane.min, crashes);
      lane.max = lane.max === null ? crashes : Math.max(lane.max, crashes);
    }
  }
  return [...lanes.values()];
}

// ---------- Recurring gaps ----------

const STOP = new Set(
  (
    "the a an and or of to in on for with from by at as is are be was were do does did done i we you it its " +
    "this that these those what which who whom whose where when how why can could should would will shall may " +
    "might must have has had get got use used using need needs there their them they my our your me us any " +
    "some into about than then so if not no yes one all just also only exactly exact specific"
  ).split(" "),
);

/** The words that carry a question's meaning, lightly stemmed ("ports" = "port"). */
export function keywords(question: string): Set<string> {
  const text = question.toLowerCase().replace(/\bpull[- ]requests?\b/g, "pr").replace(/\brepositor(y|ies)\b/g, "repo");
  const words = text.match(/[a-z0-9]+/g) ?? [];
  return new Set(words.filter((w) => w.length > 1 && !STOP.has(w)).map(stem));
}

/** Rough stemming, enough for "deploys", "deployed", "deployment" to match "deploy". */
function stem(w: string): string {
  if (w.length > 6 && w.endsWith("ment")) return w.slice(0, -4);
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

/** Two questions ask the same thing when most of the shorter one's key words are in the other. */
export function similar(a: Set<string>, b: Set<string>): boolean {
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  const smaller = Math.min(a.size, b.size);
  if (smaller === 0) return false;
  // A short question matches only a slightly longer one that contains all its key words.
  if (smaller <= 2) return shared === smaller && Math.max(a.size, b.size) <= smaller + 2;
  return shared >= 2 && shared / smaller >= 0.6;
}

export interface Gap {
  /** The wording asked most often. */
  question: string;
  /** Other wordings grouped with it. */
  variants: string[];
  /** Runs where any lane asked it. */
  runIds: string[];
  /** Lanes that asked it at least once. */
  laneKeys: string[];
}

/** Crash questions across runs, grouped when they ask the same thing; most frequent first. */
export function recurringGaps(runs: CompareRun[]): Gap[] {
  const groups: { words: Set<string>; wordings: Map<string, number>; runIds: Set<string>; laneKeys: Set<string> }[] =
    [];
  // Oldest first, so a group's key words come from the first time it was asked.
  for (const run of [...runs].reverse()) {
    for (const lane of run.lanes) {
      for (const question of lane.questions) {
        const words = keywords(question);
        const exact = question.trim().toLowerCase();
        const group =
          groups.find((g) => [...g.wordings.keys()].some((w) => w.trim().toLowerCase() === exact)) ??
          groups.find((g) => similar(g.words, words));
        if (group) {
          group.wordings.set(question, (group.wordings.get(question) ?? 0) + 1);
          group.runIds.add(run.id);
          group.laneKeys.add(laneKey(lane));
        } else {
          groups.push({
            words,
            wordings: new Map([[question, 1]]),
            runIds: new Set([run.id]),
            laneKeys: new Set([laneKey(lane)]),
          });
        }
      }
    }
  }
  return groups
    .map((g) => {
      const [top, ...rest] = [...g.wordings.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w);
      return { question: top!, variants: rest, runIds: [...g.runIds], laneKeys: [...g.laneKeys] };
    })
    .sort((a, b) => b.runIds.length - a.runIds.length || b.laneKeys.length - a.laneKeys.length);
}
