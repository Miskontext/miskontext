import { useEffect, useState } from "react";
import { LEVEL_IDS } from "../shared/dummies.ts";
import type { MeView } from "../shared/schema.ts";
import { createRun, fetchExampleRunId } from "./api.ts";
import { hasContent, useDraft } from "./draft.ts";
import { takeSetupDraft } from "./handoff.ts";
import { RecentRuns } from "./MyStuff.tsx";
import { EXAMPLE_RUN_ID, SAMPLES, type Sample } from "./samples/index.ts";
import { SetupWizard } from "./SetupWizard.tsx";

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
  const { draft, setDraft, clear, saveState } = useDraft(me);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exampleId, setExampleId] = useState<string | null>(EXAMPLE_RUN_ID);

  useEffect(() => {
    fetchExampleRunId().then((id) => id && setExampleId(id));
    // "Edit and run again" on a run page sends its setup here.
    const handoff = takeSetupDraft();
    if (handoff) {
      setDraft({ task: handoff.task, docs: handoff.docs, dummies: handoff.dummies });
      setNote(handoff.note ?? null);
      setWizardOpen(true);
    }
    // Runs once on arrival.
  }, []);

  const outOfRuns = me?.limits.runsLeftToday === 0 || me?.limits.budgetOpen === false;
  const resume = hasContent(draft);

  const runSample = async (s: Sample) => {
    setBusy(s.id);
    setError(null);
    try {
      onStarted(await createRun({ task: s.task, docs: s.docs, dummies: [...LEVEL_IDS] }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the crash test.");
      setBusy(null);
    }
  };

  return (
    <div className="setup">
      <section className="hero">
        <p className="eyebrow">Context crash test</p>
        <h1>Could someone new actually do the job with your docs?</h1>
        <p className="lede">
          Give Miskontext your docs and a real first task. A trainee, a junior and a senior dummy try it using only what
          you wrote. Every place they get stuck is a question a new teammate would have to ask.
        </p>
        <div className="hero-actions">
          <button className="primary" onClick={() => (setNote(null), setWizardOpen(true))}>
            {resume ? "Continue your setup →" : "Test your own docs →"}
          </button>
          {exampleId && (
            <button type="button" className="link" onClick={() => onStarted(exampleId)}>
              See a finished crash test
            </button>
          )}
        </div>
        {resume && (
          <p className="muted small resume-note">
            Your draft: {draft.task.trim() ? `“${draft.task.trim().slice(0, 80)}”` : "no task yet"} ·{" "}
            {draft.docs.length} {draft.docs.length === 1 ? "doc" : "docs"}
          </p>
        )}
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
        <h2 className="section-label">Or try a sample: one click, no setup</h2>
        <div className="sample-grid">
          {SAMPLES.map((s) => (
            <button key={s.id} className="sample-card" onClick={() => void runSample(s)} disabled={!!busy || outOfRuns}>
              <span className="sample-name">{s.label}</span>
              <span className="sample-blurb">{s.blurb}</span>
              <span className="sample-task">“{s.task}”</span>
              <span className="sample-cta">{busy === s.id ? "Starting…" : "Crash-test it →"}</span>
            </button>
          ))}
        </div>
      </section>

      {me?.user && <RecentRuns onOpenRun={onStarted} onSeeAll={onAccount} />}

      <SetupWizard
        open={wizardOpen}
        me={me}
        draft={draft}
        setDraft={setDraft}
        saveState={saveState}
        onClear={clear}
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
