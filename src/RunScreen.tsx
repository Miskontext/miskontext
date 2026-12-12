import { useEffect, useMemo, useState } from "react";
import { MODELS, agentModel, estimateCostUsd, formatCents, modelName } from "../shared/dummies.ts";
import type { RunView } from "../shared/schema.ts";
import type { SetupDraft } from "./handoff.ts";
import { createRun, fetchComparison, fetchRun, retryRun } from "./api.ts";
import { Lane, VERDICT_LABEL } from "./Lane.tsx";
import {
  coverage,
  crashCount,
  docsWithAnswers,
  isSettled,
  looksOffTopic,
  mergeContradictions,
  mergeQuestions,
  questionsMarkdown,
  totalCrashes,
  unusedDocs,
} from "./report.ts";
import { isPristineSample, plantedCaught, sampleAnswer, sampleFor } from "./samples/index.ts";
import { getKey, runOwnLane, savedSpeed, setKey, type LaneProgress } from "./ownModel.ts";

export function RunScreen({
  id,
  onOpenRun,
  onUseSetup,
  onCompare,
}: {
  id: string;
  onOpenRun: (id: string) => void;
  onUseSetup: (draft: SetupDraft) => void;
  onCompare: (runId: string) => void;
}) {
  const [run, setRun] = useState<RunView | null>(null);
  // For the owner: how many of their runs share this task and these docs (asked once, when the run is done).
  const [sameRuns, setSameRuns] = useState<number | null>(null);
  const done = !!run && isSettled(run.dummies);
  useEffect(() => {
    if (!run?.mine || !done || sameRuns !== null) return;
    fetchComparison(id).then(
      (v) => setSameRuns(v.runs.length),
      () => setSameRuns(0),
    );
  }, [id, run?.mine, done, sameRuns]);
  const [error, setError] = useState<string | null>(null);
  // Bumped after a retry to restart polling.
  const [pollKey, setPollKey] = useState(0);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    const poll = async () => {
      try {
        const next = await fetchRun(id);
        if (stopped) return;
        failures = 0;
        setRun(next);
        const settled = isSettled(next.dummies) && (!next.parent || isSettled(next.parent.dummies));
        if (!settled) timer = setTimeout(poll, 1500);
      } catch (e) {
        if (stopped) return;
        failures++;
        if (failures >= 3) setError(e instanceof Error ? e.message : "Couldn't load the run.");
        else timer = setTimeout(poll, 2000);
      }
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id, pollKey]);

  if (error) return <p className="error">{error}</p>;
  if (!run) return <p className="muted loading">Loading the test run…</p>;

  const settled = isSettled(run.dummies);

  return (
    <div className="run">
      <section className="run-head">
        <p className="eyebrow">
          Test run <span className="mono">#{run.id}</span>
          {run.parent && <span className="pill">Rerun</span>}
        </p>
        <h1 className="run-task">{run.task}</h1>
        <div className="run-meta">
          <span>
            {run.docs.length} {run.docs.length === 1 ? "doc" : "docs"} · {run.dummies.length}{" "}
            {run.dummies.length === 1 ? "dummy" : "dummies"}
          </span>
          <ShareButton />
          {sameRuns !== null && sameRuns > 1 && (
            <button
              className="ghost small"
              title="Every run of this task on these docs, side by side"
              onClick={() => onCompare(id)}
            >
              Review all {sameRuns} runs
            </button>
          )}
          <button
            className="ghost small"
            title="Open this run's task, docs and dummies in the setup wizard"
            onClick={() =>
              onUseSetup({
                task: run.task,
                docs: run.docs,
                dummies: run.dummies.map((d) => d.dummy),
                contextId: run.contextId,
                note: `Loaded the task, ${run.docs.length} ${run.docs.length === 1 ? "doc" : "docs"} and dummies from run #${run.id}. Edit anything, then run it again.`,
              })
            }
          >
            Edit and run again
          </button>
          <details className="docs-peek">
            <summary>View the docs</summary>
            {run.docs.map((d) => (
              <div key={d.name} className="docs-peek-doc">
                <p className="mono">{d.name}</p>
                <pre>{d.content}</pre>
              </div>
            ))}
          </details>
        </div>
      </section>

      {settled && <RetryBar run={run} onRetried={() => setPollKey((k) => k + 1)} />}

      {settled && looksOffTopic(run.dummies) && <OffTopicBanner run={run} />}

      {settled && <ModelVerdict run={run} />}
      {settled && <PlantedChecklist run={run} />}

      {run.parent && settled && isSettled(run.parent.dummies) && <BeforeAfter run={run} />}

      <section className="lanes" aria-label="Dummies">
        {run.dummies.map((d) => (
          <Lane
            key={d.dummy}
            lane={d}
            animate
            speed={d.external ? savedSpeed(run.id, d.dummy) : null}
            own={d.external ? <OwnModelPanel runId={run.id} dummy={d.dummy} mine={run.mine} /> : undefined}
          />
        ))}
      </section>

      {settled && run.dummies.some((d) => d.report) && <CombinedReport run={run} onOpenRun={onOpenRun} />}
    </div>
  );
}

function RetryBar({ run, onRetried }: { run: RunView; onRetried: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const failed = run.dummies.filter((d) => d.status === "error").length;
  if (failed === 0) return null;

  const retry = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await retryRun(run.id);
      onRetried();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Couldn't retry the dummies.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="retry-bar" role="status">
      <span>
        {failed === 1 ? "1 dummy" : `${failed} dummies`} couldn't finish.
      </span>
      <button type="button" className="primary" onClick={retry} disabled={busy}>
        {busy ? "Restarting…" : failed === 1 ? "Retry it" : "Retry them"}
      </button>
      {message && <span className="error">{message}</span>}
    </div>
  );
}

function ShareButton() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="ghost small"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(location.href);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          prompt("Copy this link:", location.href);
        }
      }}
    >
      {copied ? "Link copied" : "Copy share link"}
    </button>
  );
}

/** Sample runs: which of the gaps planted in the sample docs each dummy caught. */
function PlantedChecklist({ run }: { run: RunView }) {
  const sample = sampleFor(run.task, run.docs);
  if (!sample || !isPristineSample(sample, run.docs)) return null;
  const lanes = run.dummies.filter((d) => d.report).map((d) => ({ lane: d, caught: plantedCaught(sample, d.report!) }));
  if (lanes.length === 0) return null;
  const total = sample.planted.length;
  return (
    <section className="planted" aria-labelledby="planted-title">
      <h2 id="planted-title">Answer key: {total} problems planted in these docs</h2>
      <p className="muted small">
        We hid these on purpose. A dummy catches one when it asks about it or reports the disagreement.
      </p>
      <div className="planted-scroll">
        <table className="planted-table">
          <thead>
            <tr>
              <th scope="col">Planted problem</th>
              {lanes.map(({ lane, caught }) => (
                <th scope="col" key={lane.dummy}>
                  <span aria-hidden="true">{lane.meta.emoji}</span> {lane.meta.label}
                  <span className="planted-score">
                    {caught.filter(Boolean).length} of {total}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sample.planted.map((p, i) => (
              <tr key={p.problem}>
                <th scope="row">{p.problem}</th>
                {lanes.map(({ lane, caught }) => (
                  <td key={lane.dummy} className={caught[i] ? "is-caught" : "is-missed"}>
                    {caught[i] ? "✓ caught" : "✗ missed"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** A lane that runs on the run owner's own model, from this browser. */
function OwnModelPanel({ runId, dummy, mine }: { runId: string; dummy: string; mine: boolean }) {
  const [progress, setProgress] = useState<LaneProgress | null>(null);
  const [key, setKeyInput] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (mine) void runOwnLane(runId, dummy, setProgress);
  }, [mine, runId, dummy, attempt]);

  if (!mine) {
    return (
      <div className="lane-waiting">
        <p>Waiting for the owner's model. It runs from their browser, with their key.</p>
      </div>
    );
  }
  if (progress?.state === "needs-key") {
    return (
      <form
        className="own-key"
        onSubmit={(e) => {
          e.preventDefault();
          setKey(dummy, key);
          setProgress(null);
          setAttempt((n) => n + 1);
        }}
      >
        <label className="field">
          <span>API key for your model</span>
          <input type="password" autoComplete="off" value={key} onChange={(e) => setKeyInput(e.target.value)} required />
        </label>
        <small className="muted">Kept only in this browser. Miskontext's server never sees it.</small>
        <button className="primary small">Run it</button>
      </form>
    );
  }
  if (progress?.state === "failed") return <p className="error">{progress.message}</p>;
  return (
    <div className="lane-waiting">
      <div className="hazard" aria-hidden="true" />
      <p>
        <span className="walker" aria-hidden="true">
          🧪
        </span>{" "}
        {progress?.state === "sending" ? "Checking the report…" : "Running on your model. Keep this tab open."}
      </p>
      {!getKey(dummy) && progress === null && <small className="muted">No key needed for a model on this computer.</small>}
    </div>
  );
}

/** Is it the docs or the model? Compares the user's own model with the strongest hosted one. */
function docsOrModel(
  own: { name: string; through: boolean; gaps: number },
  ref: { name: string; through: boolean; gaps: number },
): string {
  if (own.through && ref.through) return `Both ${own.name} and ${ref.name} got through. Your docs are enough for your model.`;
  if (!own.through && ref.through)
    return `${ref.name} got through but ${own.name} didn't. Your docs are enough; your model is the weak part. Try a bigger model, or spell out the steps it missed.`;
  if (own.through && !ref.through)
    return `${own.name} got through but ${ref.name} didn't. Check your model's "found" steps: it may be filling gaps on its own.`;
  if (own.gaps < ref.gaps)
    return `Neither got through, but ${own.name} flagged ${own.gaps} ${own.gaps === 1 ? "gap" : "gaps"} where ${ref.name} flagged ${ref.gaps}. A model that sees fewer gaps than a stronger one is usually guessing past them: check its "found" steps. Fix the docs first, then test your model again.`;
  return `Neither ${own.name} nor ${ref.name} got through. Fix the docs first: answer the questions below and rerun.`;
}

/** AI agent mode: the cheapest model that finished the task with no crash. */
function ModelVerdict({ run }: { run: RunView }) {
  const lanes = run.dummies
    .map((d) => ({ lane: d, model: agentModel(d.dummy) }))
    .filter((x): x is { lane: (typeof run.dummies)[number]; model: NonNullable<typeof x.model> } => x.model !== null);
  const gaps = (l: (typeof run.dummies)[number]) => l.report?.steps.filter((s) => s.outcome === "crash").length ?? 0;
  const through = (l: (typeof run.dummies)[number]) => !!l.report && gaps(l) === 0;
  const own = run.dummies.find((d) => d.external && d.status === "done");
  const ref = [...lanes].filter((x) => x.lane.status === "done").sort((a, b) => MODELS[b.model].price.output - MODELS[a.model].price.output)[0];
  const compare =
    own && ref
      ? docsOrModel(
          { name: own.meta.label, through: through(own), gaps: gaps(own) },
          { name: modelName(ref.model), through: through(ref.lane), gaps: gaps(ref.lane) },
        )
      : null;
  if (lanes.length === 0) return null;
  const chars = run.docs.reduce((n, d) => n + d.content.length, 0);
  const passed = lanes
    .filter((x) => x.lane.report && x.lane.report.steps.every((s) => s.outcome === "found"))
    .sort((a, b) => MODELS[a.model].price.output - MODELS[b.model].price.output);
  const best = passed[0];
  return (
    <section className={`model-verdict ${best ? "is-pass" : ""}`} role="note">
      {best ? (
        <>
          <strong>Cheapest model that got through: {modelName(best.model)}</strong> (
          {formatCents(estimateCostUsd(best.model, "light", chars))} a run). It finished every step using only your docs.
        </>
      ) : (
        <>
          <strong>No model got through yet.</strong> Every model hit something your docs don't say, so an AI agent would
          have to guess there. Answer the questions below and rerun.
        </>
      )}
      {compare && <p className="model-compare">{compare}</p>}
    </section>
  );
}

function OffTopicBanner({ run }: { run: RunView }) {
  const { found, total } = coverage(run.dummies);
  return (
    <section className="offtopic" role="note">
      <strong>These docs barely cover this task.</strong> Only {found} of {total} steps found an answer in them. Check
      that the task matches the docs, or add the docs that explain it. The questions below are still what a newcomer
      would have to ask.
    </section>
  );
}

function BeforeAfter({ run }: { run: RunView }) {
  const before = totalCrashes(run.parent!.dummies);
  const after = totalCrashes(run.dummies);
  const better = after < before;
  return (
    <section className={`before-after ${better ? "is-better" : ""}`} aria-label="Before and after">
      <div className="ba-numbers">
        <span className="ba-before">
          <span className="ba-n">{before}</span> crashes before
        </span>
        <span className="ba-arrow" aria-hidden="true">
          →
        </span>
        <span className="ba-after">
          <span className="ba-n">{after}</span> now
        </span>
      </div>
      <ul className="ba-dummies">
        {run.dummies.map((d) => {
          const prev = run.parent!.dummies.find((p) => p.dummy === d.dummy);
          return (
            <li key={d.dummy}>
              {d.meta.emoji} {prev ? crashCount(prev) : "–"} → {crashCount(d)}
              {d.report && <span className={`mini-verdict ${d.report.verdict}`}>{VERDICT_LABEL[d.report.verdict]}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function CombinedReport({ run, onOpenRun }: { run: RunView; onOpenRun: (id: string) => void }) {
  const questions = useMemo(() => mergeQuestions(run.dummies, run.task), [run.dummies, run.task]);
  const contradictions = useMemo(() => mergeContradictions(run.dummies), [run.dummies]);
  const unused = useMemo(() => unusedDocs(run.docs, run.dummies), [run.docs, run.dummies]);
  const sample = sampleFor(run.task, run.docs);
  const [answers, setAnswers] = useState<string[]>(() => questions.map(() => ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const answered = answers.filter((a) => a.trim()).length;

  const fillSample = () => {
    if (!sample) return;
    setAnswers(questions.map((q, i) => answers[i]?.trim() || sampleAnswer(sample, q.question)));
  };

  const rerun = async () => {
    setBusy(true);
    setError(null);
    try {
      const docs = docsWithAnswers(
        run.docs,
        questions.map((q, i) => ({ question: q.question, answer: answers[i] ?? "" })),
      );
      const id = await createRun({
        task: run.task,
        docs,
        dummies: run.dummies.map((d) => d.dummy),
        parentRunId: run.id,
      });
      onOpenRun(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the rerun.");
      setBusy(false);
    }
  };

  const copyChecklist = async () => {
    try {
      await navigator.clipboard.writeText(questionsMarkdown(run.task, questions));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Couldn't copy to the clipboard.");
    }
  };

  return (
    <section className="report" aria-label="Combined report">
      <header className="report-head">
        <h2>
          {questions.length === 0
            ? "Nobody crashed. Your docs cover this task."
            : `${questions.length} ${questions.length === 1 ? "question" : "questions"} a newcomer would have to ask`}
        </h2>
        {questions.length > 0 && (
          <p className="muted">
            Answer what you can. Your answers become a <span className="mono">team-answers.md</span> doc, and the
            dummies run again to check they're enough.
          </p>
        )}
      </header>

      {questions.length > 0 && (
        <>
          <ol className="questions">
            {questions.map((q, i) => (
              <li key={q.question} className="question">
                <div className="question-head">
                  <p className="question-text">{q.question}</p>
                  <span className="question-who" title="Dummies that got stuck here">
                    {q.dummies.map((d) => run.dummies.find((x) => x.dummy === d)?.meta.emoji ?? "🧪").join(" ")}
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={answers[i] ?? ""}
                  onChange={(e) => setAnswers((all) => all.map((a, j) => (j === i ? e.target.value : a)))}
                  placeholder={q.fix ?? "Your answer"}
                  aria-label={`Answer: ${q.question}`}
                />
              </li>
            ))}
          </ol>

          <div className="report-actions">
            <button className="primary" disabled={answered === 0 || busy} onClick={rerun}>
              {busy ? "Starting rerun…" : `Rerun with ${answered} ${answered === 1 ? "answer" : "answers"}`}
            </button>
            {sample && (
              <button className="ghost" onClick={fillSample}>
                Fill in the sample team's answers
              </button>
            )}
            <button className="ghost" onClick={copyChecklist}>
              {copied ? "Copied" : "Copy as checklist"}
            </button>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </>
      )}

      {contradictions.length > 0 && (
        <div className="report-block">
          <h3>Your docs disagree</h3>
          {contradictions.map((c, i) => (
            <div key={i} className="contradiction">
              <blockquote>“{c.a}”</blockquote>
              <span className="vs" aria-hidden="true">
                vs
              </span>
              <blockquote>“{c.b}”</blockquote>
              <p className="muted">{c.note}</p>
            </div>
          ))}
        </div>
      )}

      {unused.length > 0 && (
        <div className="report-block">
          <h3>Docs nobody needed for this task</h3>
          <p className="muted">{unused.join(", ")}. No dummy quoted these. They may be outdated, or meant for other tasks.</p>
        </div>
      )}
    </section>
  );
}
