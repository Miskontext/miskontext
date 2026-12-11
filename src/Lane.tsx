import { useEffect, useState, type ReactNode } from "react";
import { modelLabel } from "../shared/dummies.ts";
import type { DummyRunView, Step } from "../shared/schema.ts";

export const VERDICT_LABEL = {
  doable: "Doable",
  doable_with_help: "Doable with help",
  impossible: "Impossible",
} as const;

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Reveals steps one by one, pausing longer after each crash. */
function useReveal(steps: Step[] | undefined, animate: boolean) {
  const total = steps?.length ?? 0;
  const [instant] = useState(() => !animate || reducedMotion());
  const [shown, setShown] = useState(() => (instant ? total : 0));

  useEffect(() => {
    if (!steps || shown >= total) return;
    if (instant) {
      setShown(total);
      return;
    }
    const previous = steps[shown - 1];
    const delay = shown === 0 ? 350 : previous?.outcome === "crash" ? 1100 : 520;
    const timer = setTimeout(() => setShown((s) => s + 1), delay);
    return () => clearTimeout(timer);
  }, [steps, shown, total, instant]);

  return { shown, done: shown >= total, skip: () => setShown(total) };
}

export function Lane({
  lane,
  animate,
  own,
  speed,
}: {
  lane: DummyRunView;
  animate: boolean;
  /** Shown while the lane waits for the owner's own model. */
  own?: ReactNode;
  /** Tokens per second of the owner's own model, when this browser ran it. */
  speed?: number | null;
}) {
  const info = lane.meta;
  const steps = lane.report?.steps;
  const { shown, done, skip } = useReveal(steps, animate);
  const visible = steps?.slice(0, shown) ?? [];
  const crashes = visible.filter((s) => s.outcome === "crash").length;
  const pending = lane.status === "queued" || lane.status === "running";

  return (
    <article className={`lane ${pending ? "is-pending" : ""}`} aria-busy={pending || !done}>
      <header className="lane-head">
        <span className="lane-dummy" aria-hidden="true">
          {info.emoji}
        </span>
        <div>
          <h3>{info.label}</h3>
          <p className="lane-blurb">{info.blurb}</p>
          {lane.model && modelLabel(lane.model) !== info.label && (
            <p className="lane-model">
              {modelLabel(lane.model)}
              {speed ? ` · ${speed} tokens/s` : ""}
            </p>
          )}
        </div>
        {lane.report && (
          <span className={`crash-count ${crashes > 0 ? "has-crashes" : ""}`} aria-label={`${crashes} crashes`}>
            💥 {crashes}
          </span>
        )}
      </header>

      {pending && (
        <div className="lane-waiting">
          <div className="hazard" aria-hidden="true" />
          <p>
            <span className="walker" aria-hidden="true">
              {info.emoji}
            </span>{" "}
            Reading your docs…
          </p>
        </div>
      )}

      {lane.status === "external" && own}

      {lane.status === "error" && <p className="error">This dummy couldn't finish. {lane.error}</p>}

      {steps && (
        <>
          <ol className="track">
            {visible.map((s, i) => (
              <StepRow key={i} step={s} n={i + 1} latest={!done && i === shown - 1} />
            ))}
            {!done && (
              <li className="step is-walking" aria-hidden="true">
                <span className="marker walker">{info.emoji}</span>
                <span className="step-body muted">Next step…</span>
              </li>
            )}
          </ol>

          {done && lane.report ? (
            <div className="lane-result">
              <span className={`stamp ${lane.report.verdict}`}>{VERDICT_LABEL[lane.report.verdict]}</span>
              <p className="lane-summary">{lane.report.summary}</p>
            </div>
          ) : (
            <button className="link small" onClick={skip}>
              Skip animation
            </button>
          )}
        </>
      )}
    </article>
  );
}

function StepRow({ step, n, latest }: { step: Step; n: number; latest: boolean }) {
  const crash = step.outcome === "crash";
  return (
    <li className={`step ${crash ? "is-crash" : "is-found"} ${latest ? "is-latest" : ""}`}>
      <span className="marker" aria-label={crash ? "Crash" : "Found"}>
        {crash ? "💥" : "✓"}
      </span>
      <div className="step-body">
        <p className="step-action">
          <span className="step-n">{n}.</span> {step.action}
        </p>
        {crash ? (
          <>
            <p className="step-question">{step.question}</p>
            {step.fix && <p className="step-fix">Fix: {step.fix}</p>}
          </>
        ) : (
          <blockquote className="step-quote">
            “{(step.quote ?? "").replace(/\*\*|__|`/g, "")}”<cite>{step.doc}</cite>
          </blockquote>
        )}
      </div>
    </li>
  );
}
