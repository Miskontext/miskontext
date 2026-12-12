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

const OPEN_KEY = "mk_runs_open";

/** Which context cards are open on My runs: all closed until opened, remembered in this browser. */
function useOpenCards() {
  const [openCards, setOpenCards] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  const save = (next: Set<string>) => {
    setOpenCards(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify([...next]));
    } catch {
      // Storage blocked: it just isn't remembered.
    }
  };
  return [openCards, save] as const;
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
  const [openCards, setOpenCards] = useOpenCards();
  // Per context: the tasks ticked to compare (up to two), and the context whose comparison is showing.
  const [picked, setPicked] = useState<Map<string, string[]>>(new Map());
  const [comparing, setComparing] = useState<string | null>(null);
  useEffect(() => {
    fetchMyRuns().then(setRuns, () => setRuns([]));
  }, []);
  const isOwner = me.user?.role === "owner";
  const families = familiesOf(groupRuns(runs ?? []));
  const allOpen = families.length > 0 && families.every((f) => openCards.has(f.root.key));

  const toggleCard = (key: string) => {
    const next = new Set(openCards);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setOpenCards(next);
  };

  const renderGroup = (g: Group) => {
    const ticks = picked.get(g.key) ?? [];
    const [pa, pb] = comparing === g.key && ticks.length === 2 ? ticks.map((k) => g.sets.find((s) => s.key === k)!) : [];
    const tick = (key: string) => {
      const next = pick(g.sets, ticks, key);
      setPicked((m) => new Map(m).set(g.key, next));
      if (next.length < 2 && comparing === g.key) setComparing(null);
    };
    return (
      <>
        {g.key !== "none" && (
          <p className="hist-docs run-group-docs" title={g.sets[0]!.docNames.join(", ")}>
            {g.sets[0]!.docNames.length} {g.sets[0]!.docNames.length === 1 ? "doc" : "docs"}:{" "}
            {g.sets[0]!.docNames.join(", ")}
          </p>
        )}
        {g.sets.length > 1 && (
          <div className="compare-bar">
            {ticks.length < 2 ? (
              <span className="muted small">Tick two tasks to compare them.</span>
            ) : comparing === g.key ? null : (
              <button className="primary small" onClick={() => setComparing(g.key)}>
                Compare these 2
              </button>
            )}
          </div>
        )}
        {pa && pb && (
          <SetDiffPanel
            a={pa}
            b={pb}
            onClose={() => {
              setComparing(null);
              setPicked((m) => new Map(m).set(g.key, []));
            }}
          />
        )}
        <div className="run-sets">
          {g.sets.map((s) => {
            const on = ticks.includes(s.key);
            return (
              <article key={s.key} className="run-set" style={{ "--set": s.color } as CSSProperties} aria-label={s.task}>
                <header className="run-set-head">
                  {g.sets.length > 1 ? (
                    <button
                      className={`set-pick ${on ? "is-on" : ""}`}
                      aria-pressed={on}
                      aria-label={`Tick to compare: ${s.task}`}
                      title="Tick to compare"
                      onClick={() => tick(s.key)}
                    >
                      {on ? "✓" : ""}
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
            );
          })}
        </div>
      </>
    );
  };

  return (
    <div className="account">
      <header>
        <h1 className="page-title">My runs</h1>
        <p className="muted">
          {isOwner ? "No daily limit." : `${me.limits.runsLeftToday ?? 0} runs left today.`}
          {me.usage && ` ${me.usage.runsThisMonth} runs this month, about ${usd(me.usage.costThisMonthUsd)} of AI.`}
        </p>
        {families.length > 0 && (
          <p className="muted small">
            One card per context (the exact docs), with its branches inside. Open a card to see its tasks: each colored
            box is one task on those docs.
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
        <>
          <button
            className="link small cards-toggle"
            onClick={() => setOpenCards(allOpen ? new Set() : new Set(families.map((f) => f.root.key)))}
          >
            {allOpen ? "Collapse all" : "Expand all"}
          </button>
          <div className="run-groups">
            {families.map(({ root, branches }) => {
              const isOpen = openCards.has(root.key);
              const total = root.runs.length + branches.reduce((n, b) => n + b.runs.length, 0);
              return (
                <section key={root.key} className={`family-card ${isOpen ? "is-open" : ""}`} aria-label={root.name}>
                  <button className="family-head" aria-expanded={isOpen} onClick={() => toggleCard(root.key)}>
                    <span className="family-caret" aria-hidden="true">
                      {isOpen ? "▾" : "▸"}
                    </span>
                    <span className="run-group-title">
                      {root.parentId && <span aria-hidden="true">⑂ </span>}
                      {root.name}
                      {root.parentId && <span className="muted small context-branch-of"> · branch of {root.parentName}</span>}
                    </span>
                    <span className="muted small family-meta">
                      {total} {total === 1 ? "run" : "runs"}
                      {root.sets.length > 1 && ` · ${root.sets.length} tasks`}
                      {branches.length > 0 && ` · ${branches.length} ${branches.length === 1 ? "branch" : "branches"}`}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="family-body">
                      <div className="run-group">{renderGroup(root)}</div>
                      {branches.map((b) => (
                        <section key={b.key} className="run-group is-branch" aria-label={`${b.name}, branch of ${b.parentName}`}>
                          <h3 className="run-group-title">
                            <span aria-hidden="true">⑂ </span>
                            {b.name}
                            <span className="muted small">
                              {" "}
                              · branch · {b.runs.length} {b.runs.length === 1 ? "run" : "runs"}
                            </span>
                          </h3>
                          {renderGroup(b)}
                        </section>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

type Group = ReturnType<typeof groupRuns>[number];

/** Each original with its branches (a branch whose original has no runs listed stands alone). */
export function familiesOf(groups: Group[]): { root: Group; branches: Group[] }[] {
  const keys = new Set(groups.map((g) => g.key));
  return groups
    .filter((g) => !g.parentId || !keys.has(g.parentId))
    .map((root) => ({ root, branches: groups.filter((b) => b.parentId === root.key) }));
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

/** The tasks ticked after clicking one, in list order: a click toggles it, and a third tick replaces the oldest. */
export function pick(sets: RunSet[], current: string[], key: string): string[] {
  const order = (keys: string[]) => sets.map((s) => s.key).filter((k) => keys.includes(k));
  if (current.includes(key)) return current.filter((k) => k !== key);
  return order(current.length < 2 ? [...current, key] : [current[1]!, key]);
}
