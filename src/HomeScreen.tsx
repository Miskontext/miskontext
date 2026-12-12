import { useEffect, useState } from "react";
import type { MeView } from "../shared/schema.ts";
import { createRun, fetchExampleRunId } from "./api.ts";
import { takeSetupDraft } from "./handoff.ts";
import { RecentRuns } from "./MyStuff.tsx";
import { EXAMPLE_RUN_ID, SAMPLES, type Sample } from "./samples/index.ts";
import { SetupWizard, type Setup } from "./SetupWizard.tsx";

// The home page: what Miskontext does, one-click samples, the signed-in user's
// runs, and one button that opens the setup wizard.

export function HomeScreen({
  me,
  onStarted,
  onSignIn,
  onAccount,
}: {
  me: MeView | null;
  onStarted: (id: string) => void;
  onSignIn: () => void;
  onAccount: () => void;
}) {
  const [wizardOpen, setWizardOpen] = useState(false);
  const [initial, setInitial] = useState<Setup | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exampleId, setExampleId] = useState<string | null>(EXAMPLE_RUN_ID);

  useEffect(() => {
    fetchExampleRunId().then((id) => id && setExampleId(id));
    // "Edit and run again" on a run page sends its setup here.
    const handoff = takeSetupDraft();
    if (handoff) {
      setInitial({
        task: handoff.task,
        docs: handoff.docs,
        dummies: handoff.dummies,
        contextId: handoff.contextId ?? null,
        contextName: handoff.contextName ?? null,
        baseDocs: handoff.contextId ? handoff.docs : null,
        branchOf: handoff.branch?.of ?? (handoff.contextId ? (handoff.contextName ?? null) : null),
        branching: !!handoff.branch,
        branchName: handoff.branch?.name ?? "",
      });
      setNote(handoff.note ?? null);
      setWizardOpen(true);
    }
    // Runs once on arrival.
  }, []);

  const outOfRuns = me?.limits.runsLeftToday === 0 || me?.limits.budgetOpen === false;

  const runSample = async (s: Sample) => {
    setBusy(s.id);
    setError(null);
    try {
      onStarted(await createRun({ task: s.task, docs: s.docs, dummies: s.dummies, contextName: s.label.replace(/ \(.*\)$/, "") }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the crash test.");
      setBusy(null);
    }
  };

  return (
    <div className="setup">
      <section className="hero">
        <h1>
          Is it your docs or your model? <span className="hero-sub">Find out before your agent guesses.</span>
        </h1>
        <p className="lede">
          Give Miskontext your docs and a real task. AI models (yours too) or dummy new hires try it using only what you
          wrote. Every place they get stuck is something your docs don't say: an AI agent would guess there, and a new
          teammate would have to ask.
        </p>
        <div className="hero-actions">
          <button
            className="primary"
            onClick={() => {
              setNote(null);
              setInitial(null);
              setWizardOpen(true);
            }}
          >
            Test your context
          </button>
          {exampleId && (
            <button type="button" className="link" onClick={() => onStarted(exampleId)}>
              See a finished crash test
            </button>
          )}
        </div>
      </section>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {outOfRuns && (
        <p className="error" role="alert">
          {me?.limits.budgetOpen === false
            ? "Today's free AI budget is used up. Try again tomorrow, or look at the finished example."
            : `You've used today's free crash tests.${me && !me.user ? " Sign in for more." : ""}`}
        </p>
      )}

      <section className="samples" aria-label="Sample projects">
        <h2 className="section-label">Or run a sample project</h2>
        <div className="sample-grid">
          {SAMPLES.map((s) => (
            <button key={s.id} className="sample-card" onClick={() => void runSample(s)} disabled={!!busy || outOfRuns}>
              <span className="sample-name">{s.label}</span>
              <span className="sample-blurb">{s.blurb}</span>
              <span className="sample-task">“{s.task}”</span>
              <span className="sample-tested">{s.testedBy}</span>
              <span className="sample-cta">{busy === s.id ? "Starting…" : "Run this sample"}</span>
            </button>
          ))}
        </div>
      </section>

      {me?.user && <RecentRuns onOpenRun={onStarted} onSeeAll={onAccount} />}

      <SetupWizard
        open={wizardOpen}
        initial={initial}
        me={me}
        onClose={() => setWizardOpen(false)}
        onStarted={(id) => {
          setWizardOpen(false);
          onStarted(id);
        }}
        onSignIn={() => {
          setWizardOpen(false);
          onSignIn();
        }}
        note={note}
      />
    </div>
  );
}
