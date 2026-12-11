import { useEffect, useState } from "react";
import type { RunSummary } from "../shared/schema.ts";
import { fetchMyRuns } from "./api.ts";

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The signed-in user's latest runs, on the home page. */
export function RecentRuns({ onOpenRun, onSeeAll }: { onOpenRun: (id: string) => void; onSeeAll: () => void }) {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  useEffect(() => {
    fetchMyRuns().then(setRuns, () => setRuns([]));
  }, []);
  if (!runs || runs.length === 0) return null;

  return (
    <section className="recent" aria-label="Your recent crash tests">
      <div className="recent-head">
        <h2 className="section-label">Your recent crash tests</h2>
        <button className="link small" onClick={onSeeAll}>
          See all →
        </button>
      </div>
      <ul className="recent-list">
        {runs.slice(0, 3).map((r) => (
          <li key={r.id}>
            <button className="run-item" onClick={() => onOpenRun(r.id)}>
              <span className="hist-task">{r.task}</span>
              <span className="hist-meta">
                {r.dummies.map((d, i) => (
                  <span key={i} title={d.label}>
                    {d.emoji} {d.crashes ?? (d.status === "error" ? "!" : "…")}
                  </span>
                ))}
                <span>{r.docNames.length} {r.docNames.length === 1 ? "doc" : "docs"}</span>
                <time dateTime={r.createdAt}>{when(r.createdAt)}</time>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
