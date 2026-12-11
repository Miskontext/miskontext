import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { CUSTOM_PREFIX, LEVELS, LEVEL_AI, LEVEL_IDS, MODELS, type DummyId } from "../shared/dummies.ts";
import type { Doc, MeView } from "../shared/schema.ts";
import { createRun, fetchExampleRunId, importGithub } from "./api.ts";
import { MAX_DOC_CHARS, MAX_DOCS, readDocFiles } from "./files.ts";
import { takeSetupDraft } from "./handoff.ts";
import { RecentRuns, SetupsBar } from "./MyStuff.tsx";
import { EXAMPLE_RUN_ID, SAMPLES, type Sample } from "./samples/index.ts";

interface Choice {
  id: DummyId;
  emoji: string;
  label: string;
  title: string;
}

function choicesFor(me: MeView | null): Choice[] {
  const levels = LEVEL_IDS.map((id) => ({
    id,
    emoji: LEVELS[id].emoji,
    label: LEVELS[id].label,
    title: `${LEVELS[id].blurb} (${LEVELS[id].aiNote})`,
  }));
  const custom = (me?.customDummies ?? []).map((d) => ({
    id: `${CUSTOM_PREFIX}${d.id}`,
    emoji: d.emoji,
    label: d.name,
    title: `${d.description || "Custom dummy"} (${MODELS[d.model].label}, ${d.thinking} thinking)`,
  }));
  return [...levels, ...custom];
}

export function SetupScreen({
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
  // A setup sent here from a run or the account page, read once.
  const [draft] = useState(takeSetupDraft);
  const [task, setTask] = useState(draft?.task ?? "");
  const [docs, setDocs] = useState<Doc[]>(draft?.docs.length ? draft.docs : [{ name: "README.md", content: "" }]);
  const [dummies, setDummies] = useState<DummyId[]>(draft?.dummies.length ? draft.dummies : [...LEVEL_IDS]);
  const [repoUrl, setRepoUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(draft?.note ?? null);
  const restored = useRef(!!draft);
  // The owner picks the example from a run page; the built-in one is the fallback.
  const [exampleId, setExampleId] = useState<string | null>(EXAMPLE_RUN_ID);
  useEffect(() => {
    fetchExampleRunId().then((id) => id && setExampleId(id));
  }, []);
  const formRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (draft) formRef.current?.scrollIntoView({ block: "start" });
  }, [draft]);
  const choices = choicesFor(me);

  // Restore the signed-in user's last dummy picks and task once.
  useEffect(() => {
    if (!me?.user || restored.current) return;
    restored.current = true;
    const available = new Set(choicesFor(me).map((c) => c.id));
    const saved = (me.settings.dummies ?? []).filter((id) => available.has(id));
    if (saved.length > 0) setDummies(saved);
    if (me.settings.lastTask) setTask((t) => t || me.settings.lastTask!);
  }, [me]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const start = async (input: { task: string; docs: Doc[] }, key: string) => {
    setBusy(key);
    setError(null);
    try {
      onStarted(await createRun({ ...input, dummies }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the crash test.");
      setBusy(null);
    }
  };

  const runSample = (s: Sample) => start({ task: s.task, docs: s.docs }, s.id);

  const updateDoc = (i: number, patch: Partial<Doc>) =>
    setDocs((all) => all.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  const removeDoc = (i: number) =>
    setDocs((all) => (all.length === 1 ? [{ name: "README.md", content: "" }] : all.filter((_, j) => j !== i)));

  const addFiles = async (files: FileList | File[]) => {
    let loaded: Doc[];
    let skipped: number;
    try {
      ({ docs: loaded, skipped } = await readDocFiles([...files]));
      setNotice(null);
    } catch {
      setError("Couldn't open that file. Is the zip damaged?");
      return;
    }
    if (loaded.length === 0) {
      setError("No readable docs found. Use Markdown or text files (.md, .txt), or a .zip of them.");
      return;
    }
    const kept = docs.filter((d) => d.content.trim());
    const room = MAX_DOCS - kept.length;
    const dropped = Math.max(0, loaded.length - room) + skipped;
    setError(
      dropped > 0
        ? `Added ${Math.min(loaded.length, room)} docs. Skipped ${dropped} (only .md and .txt files, up to ${MAX_DOCS} docs).`
        : null,
    );
    setDocs([...kept, ...loaded].slice(0, MAX_DOCS));
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void addFiles(e.dataTransfer.files);
  };

  const toggleDummy = (id: DummyId) =>
    setDummies((all) => (all.includes(id) ? all.filter((d) => d !== id) : [...all, id]));

  const importRepo = async (e: FormEvent) => {
    e.preventDefault();
    if (!repoUrl.trim()) return;
    setImporting(true);
    setError(null);
    setNotice(null);
    try {
      const result = await importGithub(repoUrl);
      setDocs(result.docs.length > 0 ? result.docs : [{ name: "README.md", content: "" }]);
      setNotice(
        `Imported ${result.docs.length} docs from ${result.repo} (${result.ref})` +
          (result.found > result.docs.length ? `, the most useful of ${result.found}. Remove any you don't need.` : "."),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't import that repo.");
    } finally {
      setImporting(false);
    }
  };

  const filledDocs = docs.filter((d) => d.content.trim());
  const chars = filledDocs.reduce((n, d) => n + d.content.length, 0);
  const maxChars = me?.limits.maxDocChars ?? Infinity;
  const tooBig = chars > maxChars;
  const outOfRuns = me?.limits.runsLeftToday === 0 || me?.limits.budgetOpen === false;
  // The first thing still missing, shown when the button is pressed too early.
  const missing =
    task.trim().length < 5
      ? "Write the task first (at least 5 characters)."
      : filledDocs.length === 0
        ? "Add at least one doc: paste text, upload files or a .zip, or import a GitHub repo."
        : dummies.length === 0
          ? "Pick at least one dummy under \"Send in\"."
          : tooBig
            ? "Your docs are over the size limit. Remove a few."
            : outOfRuns
              ? "No free crash tests left today."
              : null;
  const [tried, setTried] = useState(false);

  return (
    <div className="setup">
      <section className="hero">
        <p className="eyebrow">Context crash test</p>
        <h1>Could someone new actually do the job with your docs?</h1>
        <p className="lede">
          Give Miskontext your docs and a real first task. A trainee, a junior and a senior dummy check it using only
          what you wrote. Every place they get stuck is a question a new teammate would have to ask.
        </p>
        {exampleId && (
          <button type="button" className="link example-link" onClick={() => onStarted(exampleId)}>
            See a finished crash test first →
          </button>
        )}
      </section>

      {me?.user && <RecentRuns onOpenRun={onStarted} onSeeAll={onAccount} />}

      <section className="samples" aria-label="Sample projects">
        <h2 className="section-label">Try a sample: one click, no setup</h2>
        <div className="sample-grid">
          {SAMPLES.map((s) => (
            <button key={s.id} className="sample-card" onClick={() => runSample(s)} disabled={!!busy || outOfRuns}>
              <span className="sample-name">{s.label}</span>
              <span className="sample-blurb">{s.blurb}</span>
              <span className="sample-task">“{s.task}”</span>
              <span className="sample-cta">{busy === s.id ? "Starting…" : "Crash-test it →"}</span>
            </button>
          ))}
        </div>
      </section>

      <section ref={formRef} className="form" aria-label="Your own project">
        <h2 className="section-label">Or test your own project</h2>

        {me?.user && (
          <SetupsBar
            current={{ task, docs, dummies }}
            onLoad={(setup) => {
              setTask(setup.task);
              setDocs(setup.docs.length ? setup.docs : [{ name: "README.md", content: "" }]);
              const available = new Set(choices.map((c) => c.id));
              const picks = setup.dummies.filter((id) => available.has(id));
              setDummies(picks.length ? picks : [...LEVEL_IDS]);
              setError(null);
              setNotice(null);
            }}
          />
        )}

        <label className="field">
          <span>The task a newcomer has to do</span>
          <input
            value={task}
            onChange={(e) => setTask(e.target.value)}
            placeholder="e.g. Fix a typo on the login page and get it live"
            maxLength={500}
          />
        </label>

        <form className="repo-import" onSubmit={importRepo}>
          <label className="field">
            <span>Import docs from a public GitHub repo</span>
            <div className="repo-row">
              <input
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="github.com/owner/repo"
                maxLength={300}
                inputMode="url"
              />
              <button className="ghost" disabled={importing || !repoUrl.trim()}>
                {importing ? "Importing…" : "Import"}
              </button>
            </div>
          </label>
          <small className="muted">Picks the README, contributing and docs files, up to {MAX_DOCS}. Or upload files below.</small>
        </form>

        <div
          className={`dropzone ${dragging ? "is-dragging" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <div className="docs-head">
            <span className="field-label">
              The context ({filledDocs.length}/{MAX_DOCS} docs
              {Number.isFinite(maxChars) && chars > 0 ? `, ${Math.round((chars / maxChars) * 100)}% of your size limit` : ""})
            </span>
            <button className="link" onClick={() => fileInput.current?.click()}>
              Upload .md files or a .zip
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".md,.mdx,.txt,.markdown,.rst,.zip"
              multiple
              hidden
              onChange={(e) => e.target.files && void addFiles(e.target.files)}
            />
            <a className="link small sample-zip" href="/samples/freelance-handoff.zip" download>
              No docs handy? Get a sample zip
            </a>
          </div>

          {docs.map((doc, i) => (
            <div className="doc" key={i}>
              <div className="doc-bar">
                <input
                  className="doc-name"
                  value={doc.name}
                  onChange={(e) => updateDoc(i, { name: e.target.value })}
                  aria-label="Doc name"
                  maxLength={120}
                />
                <button className="icon" onClick={() => removeDoc(i)} aria-label={`Remove ${doc.name}`}>
                  ✕
                </button>
              </div>
              <textarea
                value={doc.content}
                onChange={(e) => updateDoc(i, { content: e.target.value.slice(0, MAX_DOC_CHARS) })}
                placeholder="Paste a README, setup guide, wiki page or process doc. Or drop files or a .zip here."
                rows={7}
              />
            </div>
          ))}
          {docs.length < MAX_DOCS && (
            <button
              className="link"
              onClick={() => setDocs((all) => [...all, { name: `doc-${all.length + 1}.md`, content: "" }])}
            >
              + Add another doc
            </button>
          )}
        </div>

        <fieldset className="dummy-picker">
          <legend className="field-label">Send in</legend>
          {choices.map((c) => (
            <label key={c.id} className={`chip ${dummies.includes(c.id) ? "on" : ""}`} title={c.title}>
              <input type="checkbox" checked={dummies.includes(c.id)} onChange={() => toggleDummy(c.id)} />
              <span aria-hidden="true">{c.emoji}</span> {c.label}
            </label>
          ))}
          {me && !me.user && (
            <button type="button" className="link small chip-hint" onClick={onSignIn}>
              Sign in to build your own dummy
            </button>
          )}
        </fieldset>
        <ul className="level-notes muted small">
          {LEVEL_IDS.map((id) => (
            <li key={id}>
              {LEVELS[id].emoji} <strong>{LEVELS[id].label}</strong>: {LEVELS[id].blurb} <span className="ai-note">{MODELS[LEVEL_AI[id].model].label}</span>
            </li>
          ))}
        </ul>

        {notice && <p className="notice">{notice}</p>}
        {tooBig && (
          <p className="error" role="alert">
            Your docs are {chars.toLocaleString("en")} characters; the limit is {maxChars.toLocaleString("en")}.
            {me && !me.user && " Sign in for a bigger limit."}
          </p>
        )}
        {outOfRuns && (
          <p className="error" role="alert">
            {me?.limits.budgetOpen === false
              ? "Today's free AI budget is used up. Try again tomorrow, or look at the finished example."
              : `You've used today's free crash tests.${me && !me.user ? " Sign in for more." : ""}`}
          </p>
        )}

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <button
          className="primary"
          disabled={!!busy}
          data-missing={missing ? "" : undefined}
          onClick={() => (missing ? setTried(true) : start({ task, docs: filledDocs }, "own"))}
        >
          {busy === "own" ? "Starting…" : "Crash-test my docs"}
        </button>
        {missing && tried && (
          <p className="error" role="alert">
            {missing}
          </p>
        )}
        {me && me.limits.runsLeftToday !== null && !outOfRuns && (
          <p className="muted small">
            {me.limits.runsLeftToday} free crash tests left today. Repeat runs of the same docs are instant and free.
          </p>
        )}
      </section>
    </div>
  );
}
