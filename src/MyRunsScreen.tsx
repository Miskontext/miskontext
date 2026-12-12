import { useEffect, useState, type CSSProperties } from "react";
import type { MeView, RunSummary } from "../shared/schema.ts";
import { fetchMyRuns } from "./api.ts";
import { SetDiffPanel } from "./SetDiff.tsx";

/** Runs shown per box before "Show all". */
const SHOWN = 3;

const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`;

/** One task on one exact set of docs, and its runs (newest first). */
export interface RunSet {
  key: string;
  color: string;
  task: string;
  docNames: string[];
  runs: RunSummary[];
}

export function MyRunsScreen({
  me,
  onOpenRun,
  onCompare,
}: {
  me: MeView;
  onOpenRun: (id: string) => void;
  onCompare: (runId: string) => void;
}) {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  // Comparing two boxes of one group: which group, and the boxes picked in it.
  const [comparing, setComparing] = useState<{ group: string; picked: string[] } | null>(null);
  useEffect(() => {
    fetchMyRuns().then(setRuns, () => setRuns([]));
  }, []);
  const isOwner = me.user?.role === "owner";
  const groups = groupRuns(runs ?? []);

  return (
    <div className="account">
      <header>
        <h1 className="page-title">My runs</h1>
        <p className="muted">
          {isOwner ? "No daily limit." : `${me.limits.runsLeftToday ?? 0} runs left today.`}
          {me.usage && ` ${me.usage.runsThisMonth} runs this month, about ${usd(me.usage.costThisMonthUsd)} of AI.`}
        </p>
        {groups.length > 0 && (
          <p className="muted small">
            Runs are grouped by context (the exact docs), with branches under the context they were copied from. Inside,
            each colored box is one task on those docs.
          </p>
        )}
      </header>
      {runs === null ? (
        <p className="muted">Loading…</p>
      ) : runs.length === 0 ? (
        <p className="muted">
          Nothing yet. Runs you start while signed in show up here, and runs from this browser are added when you sign in.
        </p>
      ) : (
        <div className="run-groups">
          {groups.map((g) => {
            const active = comparing?.group === g.key ? comparing : null;
            const [pa, pb] = (active?.picked ?? []).map((k) => g.sets.find((s) => s.key === k)!);
            const togglePick = (key: string) =>
              setComparing((c) => ({ group: g.key, picked: pick(g.sets, c?.group === g.key ? c.picked : [], key) }));
            return (
            <section
              key={g.key}
              className={`run-group ${g.parentId ? "is-branch" : ""}`}
              aria-label={g.parentId ? `${g.name}, branch of ${g.parentName}` : g.name}
            >
              <div className="run-group-head">
                <h2 className="run-group-title">
                  {g.parentId && <span aria-hidden="true">⑂ </span>}
                  {g.name}
                  {g.parentId && <span className="muted small context-branch-of"> · branch of {g.parentName}</span>}
                  <span className="muted small">
                    {" "}
                    · {g.runs.length} {g.runs.length === 1 ? "run" : "runs"}
                  </span>
                </h2>
                {g.sets.length > 1 &&
                  (active ? (
                    <span className="compare-hint">
                      {active.picked.length < 2 && <span className="muted small">Pick two tasks below</span>}
                      <button className="link small" onClick={() => setComparing(null)}>
                        {active.picked.length < 2 ? "Cancel" : "Close"}
                      </button>
                    </span>
                  ) : (
                    <button
                      className="ghost small"
                      title="See how two tasks on these docs went, side by side"
                      onClick={() =>
                        setComparing({ group: g.key, picked: g.sets.length === 2 ? g.sets.map((s) => s.key) : [] })
                      }
                    >
                      Compare tasks
                    </button>
                  ))}
              </div>
              {g.key !== "none" && (
                <p className="hist-docs run-group-docs" title={g.sets[0]!.docNames.join(", ")}>
                  {g.sets[0]!.docNames.length} {g.sets[0]!.docNames.length === 1 ? "doc" : "docs"}:{" "}
                  {g.sets[0]!.docNames.join(", ")}
                </p>
              )}
              {pa && pb && <SetDiffPanel a={pa} b={pb} onClose={() => setComparing(null)} />}
              <div className="run-sets">
                {g.sets.map((s) => (
                  <article
                    key={s.key}
                    className="run-set"
                    style={{ "--set": s.color } as CSSProperties}
                    aria-label={s.task}
                  >
                    <header className="run-set-head">
                      {active ? (
                        <button
                          className={`set-pick ${active.picked.includes(s.key) ? "is-on" : ""}`}
                          aria-pressed={active.picked.includes(s.key)}
                          aria-label={`Compare: ${s.task}`}
                          onClick={() => togglePick(s.key)}
                        >
                          {active.picked.includes(s.key) ? "✓" : ""}
                        </button>
                      ) : (
                        <span className="set-swatch" aria-hidden="true" />
                      )}
                      <div className="run-set-title">
                        <p className="run-set-task">{s.task}</p>
                        {g.key === "none" && (
                          <p className="hist-docs" title={s.docNames.join(", ")}>
                            {s.docNames.length} {s.docNames.length === 1 ? "doc" : "docs"}: {s.docNames.join(", ")}
                          </p>
                        )}
                      </div>
                      {s.runs.length > 1 && (
                        <button
                          className="ghost small run-set-compare"
                          title="Every run of this task on these docs, side by side: how steady the results are and which gaps keep coming up"
                          onClick={() => onCompare(s.runs[0]!.id)}
                        >
                          Review all {s.runs.length} runs
                        </button>
                      )}
                    </header>
                    <ul className="set-runs">
                      {(open.has(s.key) ? s.runs : s.runs.slice(0, SHOWN)).map((r) => (
                        <li key={r.id}>
                          <button className="set-run" onClick={() => onOpenRun(r.id)} title={`Open run #${r.id}`}>
                            <span className="mono run-id">#{r.id}</span>
                            <span className="set-run-lanes">
                              {r.dummies.map((d, i) => (
                                <span key={i} title={d.label}>
                                  {d.emoji} {d.crashes ?? (d.status === "error" ? "!" : "…")}
                                </span>
                              ))}
                            </span>
                            <time dateTime={r.createdAt}>{new Date(r.createdAt).toLocaleString()}</time>
                            <span className="set-run-go" aria-hidden="true">
                              →
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {s.runs.length > SHOWN && !open.has(s.key) && (
                      <button className="link small set-more" onClick={() => setOpen((o) => new Set(o).add(s.key))}>
                        Show all {s.runs.length}
                      </button>
                    )}
                  </article>
                ))}
              </div>
            </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface ContextGroup {
  key: string;
  name: string;
  /** Set on a branch: the context it was copied from. */
  parentId: string | null;
  parentName: string | null;
  runs: RunSummary[];
}

/**
 * Runs grouped by saved context, newest group first, each original followed by its branches;
 * runs without a context go last.
 */
export function groupByContext(runs: RunSummary[]): ContextGroup[] {
  const groups = new Map<string, ContextGroup>();
  for (const r of runs) {
    const key = r.contextId ?? "none";
    const group = groups.get(key) ?? {
      key,
      name: r.contextName ?? "Not saved as a context",
      parentId: r.contextParentId ?? null,
      parentName: r.contextParentName ?? null,
      runs: [],
    };
    group.runs.push(r);
    groups.set(key, group);
  }
  const list = [...groups.values()];
  const saved = list.filter((g) => g.key !== "none");
  // A family (an original and its branches) is as recent as its newest run.
  const rootOf = (g: ContextGroup) => (g.parentId && groups.has(g.parentId) ? g.parentId : g.key);
  const roots = [...new Set(saved.map(rootOf))];
  const nested = roots.flatMap((r) => [groups.get(r)!, ...saved.filter((b) => b.key !== r && rootOf(b) === r)]);
  return [...nested, ...list.filter((g) => g.key === "none")];
}

/** Colors for the boxes of one group: distinct hues that read on the light and dark themes. */
export const SET_COLORS = ["#3b82f6", "#a855f7", "#14b8a6", "#ec4899", "#f97316", "#0ea5e9", "#65a30d", "#b45309"];

/** Contexts, each split into boxes of runs with the same task and docs (newest box first), colored per group. */
export function groupRuns(runs: RunSummary[]) {
  return groupByContext(runs).map((g) => {
    let n = 0;
    const sets = new Map<string, RunSet>();
    for (const r of g.runs) {
      if (!sets.has(r.compareKey)) {
        const i = n++;
        sets.set(r.compareKey, {
          key: r.compareKey,
          color: SET_COLORS[i % SET_COLORS.length]!,
          task: r.task,
          docNames: r.docNames,
          runs: [],
        });
      }
      sets.get(r.compareKey)!.runs.push(r);
    }
    return { ...g, sets: [...sets.values()] };
  });
}

/**
 * Which boxes are picked after clicking one, kept in the order they're listed.
 * With only two boxes, one click picks the pair; clicking a picked box unpicks it; a third pick replaces the oldest.
 */
export function pick(sets: RunSet[], current: string[], key: string): string[] {
  const order = (keys: string[]) => sets.map((s) => s.key).filter((k) => keys.includes(k));
  if (current.includes(key)) return sets.length === 2 ? [] : current.filter((k) => k !== key);
  if (sets.length === 2) return order(sets.map((s) => s.key));
  return order(current.length < 2 ? [...current, key] : [current[1]!, key]);
}
