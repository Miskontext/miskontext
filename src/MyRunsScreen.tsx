import { useEffect, useState } from "react";
import type { MeView, RunSummary } from "../shared/schema.ts";
import { fetchMyRuns } from "./api.ts";

/** Runs shown per context before "Show all". */
const SHOWN = 3;

const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`;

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
  useEffect(() => {
    fetchMyRuns().then(setRuns, () => setRuns([]));
  }, []);
  const isOwner = me.user?.role === "owner";
  // How many runs share each task-and-docs set.
  const sameCount = new Map<string, number>();
  for (const r of runs ?? []) sameCount.set(r.compareKey, (sameCount.get(r.compareKey) ?? 0) + 1);

  return (
    <div className="account">
      <header>
        <h1 className="page-title">My runs</h1>
        <p className="muted">
          {isOwner ? "No daily limit." : `${me.limits.runsLeftToday ?? 0} runs left today.`}
          {me.usage && ` ${me.usage.runsThisMonth} runs this month, about ${usd(me.usage.costThisMonthUsd)} of AI.`}
        </p>
      </header>
      {runs === null ? (
        <p className="muted">Loading…</p>
      ) : runs.length === 0 ? (
        <p className="muted">
          Nothing yet. Runs you start while signed in show up here, and runs from this browser are added when you sign in.
        </p>
      ) : (
        <div className="run-groups">
          {groupByContext(runs).map((g) => (
            <section key={g.key} className="run-group" aria-label={g.name}>
              <h2 className="run-group-title">
                {g.name}
                <span className="muted small">
                  {" "}
                  · {g.runs.length} {g.runs.length === 1 ? "run" : "runs"}
                </span>
              </h2>
              <ul className="run-list">
                {firstOfSet(open.has(g.key) ? g.runs : g.runs.slice(0, SHOWN)).map(({ run: r, first }) => (
                  <li key={r.id} className="run-li">
                    <button className="run-item" onClick={() => onOpenRun(r.id)}>
                      <span className="hist-task">{r.task}</span>
                      <span className="hist-meta">
                        {r.dummies.map((d, i) => (
                          <span key={i} title={d.label}>
                            {d.emoji} {d.crashes ?? (d.status === "error" ? "!" : "…")}
                          </span>
                        ))}
                        <time dateTime={r.createdAt}>{new Date(r.createdAt).toLocaleString()}</time>
                        {r.parentRunId && <span>rerun with answers</span>}
                      </span>
                      <span className="hist-docs" title={r.docNames.join(", ")}>
                        {r.docNames.length} {r.docNames.length === 1 ? "doc" : "docs"}: {r.docNames.slice(0, 4).join(", ")}
                        {r.docNames.length > 4 ? ", …" : ""}
                      </span>
                    </button>
                    {first && (sameCount.get(r.compareKey) ?? 0) > 1 && (
                      <button
                        className="ghost small run-compare"
                        title="Every run of this task on these same docs, side by side"
                        onClick={() => onCompare(r.id)}
                      >
                        Compare all {sameCount.get(r.compareKey)}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {g.runs.length > SHOWN && !open.has(g.key) && (
                <button className="link small run-group-more" onClick={() => setOpen((s) => new Set(s).add(g.key))}>
                  Show all {g.runs.length}
                </button>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/** Runs grouped by saved context, newest group first; runs without one go last. */
export function groupByContext(runs: RunSummary[]): { key: string; name: string; runs: RunSummary[] }[] {
  const groups = new Map<string, { key: string; name: string; runs: RunSummary[] }>();
  for (const r of runs) {
    const key = r.contextId ?? "none";
    const group = groups.get(key) ?? { key, name: r.contextName ?? "Not saved as a context", runs: [] };
    group.runs.push(r);
    groups.set(key, group);
  }
  const list = [...groups.values()];
  return [...list.filter((g) => g.key !== "none"), ...list.filter((g) => g.key === "none")];
}

/** Each run, marking the first (newest) one of its task-and-docs set, which carries the Compare button. */
export function firstOfSet(runs: RunSummary[]): { run: RunSummary; first: boolean }[] {
  const seen = new Set<string>();
  return runs.map((run) => {
    const first = !seen.has(run.compareKey);
    seen.add(run.compareKey);
    return { run, first };
  });
}
