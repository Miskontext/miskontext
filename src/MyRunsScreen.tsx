import { useEffect, useState } from "react";
import type { MeView, RunSummary } from "../shared/schema.ts";
import { fetchMyRuns } from "./api.ts";

const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`;

export function MyRunsScreen({ me, onOpenRun }: { me: MeView; onOpenRun: (id: string) => void }) {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  useEffect(() => {
    fetchMyRuns().then(setRuns, () => setRuns([]));
  }, []);
  const isOwner = me.user?.role === "owner";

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
        <ul className="run-list">
          {runs.map((r) => (
            <li key={r.id}>
              <button className="run-item" onClick={() => onOpenRun(r.id)}>
                <span className="hist-task">{r.task}</span>
                <span className="hist-meta">
                  {r.dummies.map((d, i) => (
                    <span key={i} title={d.label}>
                      {d.emoji} {d.crashes ?? (d.status === "error" ? "!" : "…")}
                    </span>
                  ))}
                  <time dateTime={r.createdAt}>{new Date(r.createdAt).toLocaleString()}</time>
                  {r.parentRunId && <span>rerun</span>}
                </span>
                <span className="hist-docs" title={r.docNames.join(", ")}>
                  {r.docNames.length} {r.docNames.length === 1 ? "doc" : "docs"}: {r.docNames.slice(0, 4).join(", ")}
                  {r.docNames.length > 4 ? ", …" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
