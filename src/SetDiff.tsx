import { Fragment, useEffect, useState, type CSSProperties } from "react";
import { normTask } from "../shared/compare.ts";
import type { Doc, RunView } from "../shared/schema.ts";
import { fetchRun } from "./api.ts";
import { diffWords, docsDiff, hunks, wordOverlap, type DocsDiff, type Op } from "./diff.ts";
import type { RunSet } from "./MyRunsScreen.tsx";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const short = (task: string, max = 36) => (task.length > max ? `${task.slice(0, max - 1).trimEnd()}…` : task);

/** A box named by its color and (short) task. */
const Tag = ({ set, full = false }: { set: RunSet; full?: boolean }) => (
  <span className="set-tag" style={{ "--set": set.color } as CSSProperties} title={set.task}>
    <span className="set-swatch" aria-hidden="true" />
    {full ? set.task : short(set.task)}
  </span>
);

/** Two boxes of one group side by side: the tasks, the docs, and how each dummy did. */
export function SetDiffPanel({ a, b, onClose }: { a: RunSet; b: RunSet; onClose: () => void }) {
  const [runs, setRuns] = useState<[RunView, RunView] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The newest run of each box holds its task and docs. Keyed by run id: the box objects
  // are rebuilt on every render of the list.
  const idA = a.runs[0]!.id;
  const idB = b.runs[0]!.id;
  useEffect(() => {
    let stale = false;
    setRuns(null);
    Promise.all([fetchRun(idA), fetchRun(idB)]).then(
      (pair) => !stale && setRuns(pair),
      (e) => !stale && setError(e instanceof Error ? e.message : "Couldn't load the runs."),
    );
    return () => {
      stale = true;
    };
  }, [idA, idB]);

  const docs = runs ? docsDiff(runs[0].docs, runs[1].docs) : null;

  return (
    <section className="diff-panel" aria-label="Comparing two tasks">
      <div className="diff-panel-head">
        <h3>{runs && docs ? headline(runs[0], runs[1], docs) : "Comparing two tasks"}</h3>
        <button type="button" className="icon" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      {error ? (
        <p className="error small">{error}</p>
      ) : !runs || !docs ? (
        <p className="muted small">Loading…</p>
      ) : (
        <>
          <TaskDiff a={a} b={b} />
          <ResultsDiff a={a} b={b} />
          <DocsDiffView diff={docs} a={a} b={b} />
        </>
      )}
    </section>
  );
}

/** The whole difference in one line, e.g. "Different task · same docs". */
export function headline(runA: { task: string }, runB: { task: string }, d: DocsDiff): string {
  const task = normTask(runA.task) === normTask(runB.task) ? "Same task" : "Different task";
  const changes = d.onlyA.length + d.onlyB.length + d.changed.length;
  return `${task} · ${changes ? plural(changes, "doc") + " different" : "same docs"}`;
}

function TaskDiff({ a, b }: { a: RunSet; b: RunSet }) {
  const ops = diffWords(a.task, b.task);
  // A small edit reads best as a word diff; different tasks read best whole.
  if (normTask(a.task) !== normTask(b.task) && wordOverlap(ops) >= 0.5) {
    return (
      <div className="diff-section">
        <h4>Task</h4>
        <p className="diff-words">
          {ops.map((op, i) => (
            <Fragment key={i}>
              {i > 0 && " "}
              <Token op={op} />
            </Fragment>
          ))}
        </p>
        <p className="muted small diff-key">
          <del>struck out</del>: only in <Tag set={a} /> · <ins>highlighted</ins>: only in <Tag set={b} />
        </p>
      </div>
    );
  }
  return (
    <div className="diff-section">
      <h4>Tasks</h4>
      <div className="diff-tasks">
        <Tag set={a} full />
        <Tag set={b} full />
      </div>
    </div>
  );
}

const Token = ({ op }: { op: Op }) =>
  op.type === "same" ? <span>{op.text}</span> : op.type === "add" ? <ins>{op.text}</ins> : <del>{op.text}</del>;

const lineCount = (doc: Doc) => plural(doc.content.trim().split("\n").length, "line");

function DocsDiffView({ diff: d, a, b }: { diff: DocsDiff; a: RunSet; b: RunSet }) {
  if (d.onlyA.length + d.onlyB.length + d.changed.length === 0) {
    return (
      <p className="muted small">
        Same docs: <span className="mono">{d.same.join(", ")}</span>
      </p>
    );
  }
  return (
    <div className="diff-section">
      <h4>Docs</h4>
      <ul className="diff-docs">
        {[...d.onlyA.map((doc) => ({ doc, set: a })), ...d.onlyB.map((doc) => ({ doc, set: b }))].map(({ doc, set }) => (
          <li key={`${set.key}${doc.name}`}>
            <details>
              <summary>
                <span className="mono">{doc.name}</span> <span className="muted small">only in</span> <Tag set={set} />{" "}
                <span className="muted small">· {lineCount(doc)}</span>
              </summary>
              <pre className="doc-view">{doc.content}</pre>
            </details>
          </li>
        ))}
        {d.changed.map((c) => (
          <li key={`~${c.name}`}>
            <details>
              <summary>
                <span className="mono">{c.name}</span> <span className="muted small">edited</span>
              </summary>
              <pre className="doc-view diff-view">
                {hunks(c.ops).map((h, i) =>
                  h.type === "skip" ? (
                    <span key={i} className="diff-line diff-skip">
                      ⋯ {plural(h.count, "unchanged line")}
                    </span>
                  ) : (
                    <span
                      key={i}
                      className={`diff-line is-${h.type}`}
                      style={h.type === "same" ? undefined : ({ "--set": (h.type === "del" ? a : b).color } as CSSProperties)}
                    >
                      <span className="diff-side" aria-label={h.type === "same" ? "both" : `only in ${(h.type === "del" ? a : b).task}`}>
                        {h.type === "same" ? "" : <span className="set-swatch" />}
                      </span>
                      {h.text || " "}
                    </span>
                  ),
                )}
              </pre>
            </details>
          </li>
        ))}
        {d.same.length > 0 && (
          <li className="muted small">
            In both: <span className="mono">{d.same.join(", ")}</span>
          </li>
        )}
      </ul>
    </div>
  );
}

/** Each dummy's latest result in each box (runs in a box may use different dummies). */
export function latestByDummy(set: RunSet): Map<string, { emoji: string; label: string; crashes: number }> {
  const out = new Map<string, { emoji: string; label: string; crashes: number }>();
  for (const run of set.runs) {
    for (const d of run.dummies) {
      const key = `${d.emoji} ${d.label}`;
      if (d.crashes !== null && !out.has(key)) out.set(key, { emoji: d.emoji, label: d.label, crashes: d.crashes });
    }
  }
  return out;
}

function ResultsDiff({ a, b }: { a: RunSet; b: RunSet }) {
  const x = latestByDummy(a);
  const y = latestByDummy(b);
  // Only dummies tested on both tasks can be compared.
  const both = [...x.keys()].filter((k) => y.has(k));
  if (both.length === 0) return <p className="muted small">No dummy ran both tasks yet, so there are no crashes to compare.</p>;
  return (
    <div className="diff-section">
      <h4>Crashes (each dummy's latest run)</h4>
      <div className="planted-scroll">
        <table className="planted-table compare-table diff-results">
          <thead>
            <tr>
              <th scope="col">Dummy</th>
              <th scope="col">
                <Tag set={a} />
              </th>
              <th scope="col">
                <Tag set={b} />
              </th>
            </tr>
          </thead>
          <tbody>
            {both.map((key) => {
              const ca = x.get(key)!.crashes;
              const cb = y.get(key)!.crashes;
              const cell = (n: number, other: number) => (
                <td className={n === 0 ? "is-caught" : n < other ? "is-better" : undefined}>{n === 0 ? "0 ✓" : n}</td>
              );
              return (
                <tr key={key}>
                  <th scope="row">
                    <span aria-hidden="true">{x.get(key)!.emoji}</span> {x.get(key)!.label}
                  </th>
                  {cell(ca, cb)}
                  {cell(cb, ca)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
