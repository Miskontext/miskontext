import { useEffect, useState } from "react";
import { recurringGaps, summarizeLanes, type Gap, type LaneSummary } from "../shared/compare.ts";
import { MODELS, modelName, type ModelId } from "../shared/dummies.ts";
import type { CompareRun, CompareView } from "../shared/schema.ts";
import { fetchComparison } from "./api.ts";
import { isPristineSample, plantedCaught, sampleFor } from "./samples/index.ts";

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const modelLabel = (model: string | null) =>
  model && model in MODELS ? modelName(model as ModelId) : model ? model.replace(/^own:/, "") : null;

/** Gaps shown before "Show all". */
const SHOWN_GAPS = 8;

/** Every run of one task on one set of docs, side by side: how steady each lane is and which gaps keep coming up. */
export function CompareScreen({
  runId,
  onOpenRun,
  onBack,
}: {
  runId: string;
  onOpenRun: (id: string) => void;
  onBack: () => void;
}) {
  const [view, setView] = useState<CompareView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [allGaps, setAllGaps] = useState(false);

  useEffect(() => {
    fetchComparison(runId).then(setView, (e) => setError(e instanceof Error ? e.message : "Couldn't load the runs."));
  }, [runId]);

  if (error) return <p className="error">{error}</p>;
  if (!view) return <p className="muted loading">Loading the runs…</p>;

  const runs = view.runs;
  const lanes = summarizeLanes(runs);
  const gaps = recurringGaps(runs);
  const reused = runs.some((r) => r.lanes.some((l) => l.reused));
  const oldest = runs[runs.length - 1]!;

  return (
    <div className="account compare">
      <header>
        <button className="link small" onClick={onBack}>
          ← My runs
        </button>
        <h1 className="page-title">{plural(runs.length, "run")} of the same task</h1>
        <p className="compare-task">{view.task}</p>
        <p className="muted small">
          {view.docs.map((d) => d.name).join(", ")} ·{" "}
          {day(oldest.createdAt) === day(runs[0]!.createdAt)
            ? day(oldest.createdAt)
            : `${day(oldest.createdAt)} to ${day(runs[0]!.createdAt)}`}
        </p>
      </header>

      <p className="compare-verdict">{verdict(runs, lanes, gaps)}</p>

      <section className="compare-section" aria-labelledby="cmp-crashes">
        <h2 id="cmp-crashes">Crashes in each run</h2>
        <div className="planted-scroll">
          <table className="planted-table compare-table">
            <thead>
              <tr>
                <th scope="col">Run</th>
                {lanes.map((l) => (
                  <th scope="col" key={l.key}>
                    <span aria-hidden="true">{l.emoji}</span> {l.label}
                    {modelLabel(l.model) && modelLabel(l.model) !== l.label && (
                      <span className="planted-score">{modelLabel(l.model)}</span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {runs.map((r, i) => (
                <tr key={r.id}>
                  <th scope="row">
                    <button className="link small" onClick={() => onOpenRun(r.id)} title={`Open run #${r.id}`}>
                      {when(r.createdAt)}
                    </button>
                    <span className="mono run-id cmp-run-id">#{r.id}</span>
                  </th>
                  {lanes.map((l) => (
                    <Cell key={l.key} run={r} lane={l} crashes={l.crashes[i] ?? null} />
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Range</th>
                {lanes.map((l) => (
                  <td key={l.key}>
                    {l.min === null ? "–" : l.min === l.max ? `${l.min}` : `${l.min}–${l.max}`}
                    {l.fresh >= 2 && l.min !== null && (
                      <span className="planted-score">{l.min === l.max ? "steady" : `varies by ${l.max! - l.min}`}</span>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">Got through</th>
                {lanes.map((l) => (
                  <td key={l.key} className={l.through > 0 ? "is-caught" : undefined}>
                    {l.finished ? `${l.through} of ${l.finished}` : "–"}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
        {reused && (
          <p className="muted small">
            ↺ means the answer was reused: same docs, task, dummy and model as an earlier run, so it's that run's answer
            again, for free. Only fresh answers show how much a model varies.
          </p>
        )}
      </section>

      <AnswerKey view={view} lanes={lanes} />

      {gaps.length > 0 && (
        <section className="compare-section" aria-labelledby="cmp-gaps">
          <h2 id="cmp-gaps">Gaps that keep coming up</h2>
          <p className="muted small">
            The questions the dummies had to ask, grouped across runs. Similar questions are grouped by their key words,
            so check the wording.
          </p>
          <ol className="gap-list">
            {(allGaps ? gaps : gaps.slice(0, SHOWN_GAPS)).map((g) => (
              <GapRow key={g.question} gap={g} runs={runs.length} lanes={lanes} />
            ))}
          </ol>
          {gaps.length > SHOWN_GAPS && !allGaps && (
            <button className="link small run-group-more" onClick={() => setAllGaps(true)}>
              Show all {gaps.length}
            </button>
          )}
        </section>
      )}
    </div>
  );
}

function Cell({ run, lane, crashes }: { run: CompareRun; lane: LaneSummary; crashes: number | null }) {
  const l = run.lanes.find((x) => `${x.dummy}|${x.model ?? ""}` === lane.key);
  if (!l) return <td className="cmp-empty">–</td>;
  if (crashes === null) return <td className="cmp-empty">{l.status === "error" ? "failed" : "…"}</td>;
  return (
    <td className={crashes === 0 ? "is-caught" : undefined} title={l.reused ? "Reused from an earlier identical run" : undefined}>
      {crashes === 0 ? "0 ✓" : crashes}
      {l.reused && <span className="cmp-reused"> ↺</span>}
    </td>
  );
}

/** For the samples: how often each planted problem was caught, per lane, across all runs. */
function AnswerKey({ view, lanes }: { view: CompareView; lanes: LaneSummary[] }) {
  const sample = sampleFor(view.task, view.docs);
  if (!sample || !isPristineSample(sample, view.docs)) return null;
  const caught = (key: string) => {
    const results = view.runs
      .flatMap((r) => r.lanes.filter((l) => `${l.dummy}|${l.model ?? ""}` === key && l.crashes !== null))
      .map((l) =>
        plantedCaught(sample, {
          steps: l.questions.map((q) => ({ action: "", outcome: "crash", quote: null, doc: null, question: q, fix: null })),
          contradictions: l.contradictions.map((c) => ({ a: c, b: "", note: "" })),
          verdict: "impossible",
          summary: "",
        }),
      );
    return sample.planted.map((_, i) => ({ hits: results.filter((r) => r[i]).length, of: results.length }));
  };
  const cols = lanes.map((l) => ({ lane: l, rows: caught(l.key) })).filter((c) => c.rows[0]!.of > 0);
  return (
    <section className="compare-section" aria-labelledby="cmp-key">
      <h2 id="cmp-key">Answer key across runs</h2>
      <p className="muted small">How often each lane caught the problems we planted in this sample.</p>
      <div className="planted-scroll">
        <table className="planted-table compare-table">
          <thead>
            <tr>
              <th scope="col">Planted problem</th>
              {cols.map(({ lane }) => (
                <th scope="col" key={lane.key}>
                  <span aria-hidden="true">{lane.emoji}</span> {lane.label}
                  {modelLabel(lane.model) && modelLabel(lane.model) !== lane.label && (
                    <span className="planted-score">{modelLabel(lane.model)}</span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sample.planted.map((p, i) => (
              <tr key={p.problem}>
                <th scope="row">{p.problem}</th>
                {cols.map(({ lane, rows }) => {
                  const { hits, of } = rows[i]!;
                  return (
                    <td key={lane.key} className={hits === of ? "is-caught" : hits === 0 ? "is-missed" : undefined}>
                      {hits} of {of}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function GapRow({ gap, runs, lanes }: { gap: Gap; runs: number; lanes: LaneSummary[] }) {
  const n = gap.runIds.length;
  const share = n / runs;
  const who = lanes.filter((l) => gap.laneKeys.includes(l.key));
  return (
    <li className="gap-row">
      <span className={`gap-count ${share === 1 ? "is-every" : share >= 0.5 ? "is-most" : ""}`}>
        {share === 1 ? (runs === 1 ? "this run" : `all ${runs} runs`) : `${n} of ${runs} runs`}
      </span>
      <span className="gap-question">{gap.question}</span>
      <span className="gap-who" title={who.map((l) => l.label).join(", ")}>
        {who.map((l) => (
          <span key={l.key} aria-label={l.label}>
            {l.emoji}
          </span>
        ))}
      </span>
      {gap.variants.length > 0 && (
        <details className="gap-variants">
          <summary>{plural(gap.variants.length, "other wording")}</summary>
          <ul>
            {gap.variants.map((v) => (
              <li key={v}>{v}</li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

/** One plain sentence on what the runs add up to. */
export function verdict(runs: CompareRun[], lanes: LaneSummary[], gaps: Gap[]): string {
  if (runs.length === 1) return "Only one run so far. Run it again to see which results hold.";
  const every = gaps.filter((g) => g.runIds.length === runs.length).length;
  const through = lanes.filter((l) => l.through > 0);
  const parts: string[] = [];
  if (through.length === 0) parts.push(`No lane got through in any of the ${runs.length} runs.`);
  else
    parts.push(
      through
        .map((l) => `${l.label}${modelLabel(l.model) && modelLabel(l.model) !== l.label ? ` (${modelLabel(l.model)})` : ""} got through in ${l.through} of ${l.finished}`)
        .join("; ") + ".",
    );
  if (every > 0)
    parts.push(
      `${plural(every, "gap")} came up in every run: those are real holes in the docs, not a model having a bad day. Fix them first.`,
    );
  else if (gaps.length > 0) parts.push("No gap came up in every run, so look at the ones most runs hit.");
  return parts.join(" ");
}
