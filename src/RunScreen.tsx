import { useEffect, useMemo, useState } from "react";
import type { RunView } from "../shared/schema.ts";
import type { SetupDraft } from "./handoff.ts";
import { createRun, fetchRun, retryRun, setExampleRun } from "./api.ts";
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
import { sampleAnswer, sampleFor } from "./samples/index.ts";

export function RunScreen({
  id,
  onOpenRun,
  onUseSetup,
  isOwner = false,
}: {
  id: string;
  onOpenRun: (id: string) => void;
  onUseSetup: (draft: SetupDraft) => void;
  isOwner?: boolean;
}) {
  const [run, setRun] = useState<RunView | null>(null);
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
          <button
            className="ghost small"
            title="Open the task, docs and dummies of this run in the form, to edit and run again"
            onClick={() =>
              onUseSetup({
                task: run.task,
                docs: run.docs,
                dummies: run.dummies.map((d) => d.dummy),
                note: `Loaded the task, ${run.docs.length} ${run.docs.length === 1 ? "doc" : "docs"} and dummies from run #${run.id}. Edit anything, then run it again.`,
              })
            }
          >
            Edit and run again
          </button>
          {isOwner && <PinExampleButton runId={run.id} />}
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

      {run.parent && settled && isSettled(run.parent.dummies) && <BeforeAfter run={run} />}

      <section className="lanes" aria-label="Dummies">
        {run.dummies.map((d) => (
          <Lane key={d.dummy} lane={d} animate />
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

/** Owner only: make this run the home page's "finished crash test" example. */
function PinExampleButton({ runId }: { runId: string }) {
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");
  return (
    <button
      className="ghost small"
      disabled={state === "saving" || state === "done"}
      onClick={() => {
        setState("saving");
        setExampleRun(runId).then(
          () => setState("done"),
          () => setState("error"),
        );
      }}
    >
      {state === "done" ? "⭐ Home page example" : state === "error" ? "Couldn't pin. Retry?" : "⭐ Use as home page example"}
    </button>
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
  const questions = useMemo(() => mergeQuestions(run.dummies), [run.dummies]);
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
          <p className="muted">{unused.join(", ")}. Not wrong, just unused here: maybe outdated, maybe for another task.</p>
        </div>
      )}
    </section>
  );
}
