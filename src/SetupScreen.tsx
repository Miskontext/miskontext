import { useRef, useState, type DragEvent } from "react";
import { DUMMIES, DUMMY_IDS, type DummyId } from "../shared/dummies.ts";
import type { Doc } from "../shared/schema.ts";
import { createRun } from "./api.ts";
import { MAX_DOC_CHARS, MAX_DOCS, readDocFiles } from "./files.ts";
import { EXAMPLE_RUN_ID, SAMPLES, type Sample } from "./samples/index.ts";


export function SetupScreen({ onStarted }: { onStarted: (id: string) => void }) {
  const [task, setTask] = useState("");
  const [docs, setDocs] = useState<Doc[]>([{ name: "README.md", content: "" }]);
  const [dummies, setDummies] = useState<DummyId[]>([...DUMMY_IDS]);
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

  const filledDocs = docs.filter((d) => d.content.trim());
  const ready = task.trim().length >= 5 && filledDocs.length > 0 && dummies.length > 0 && !busy;

  return (
    <div className="setup">
      <section className="hero">
        <p className="eyebrow">Context crash test</p>
        <h1>Could someone new actually do the job with your docs?</h1>
        <p className="lede">
          Give Miskontext your docs and a real first task. Four crash-test dummies try it using only what you wrote.
          Every place they get stuck is a question a new teammate would have to ask.
        </p>
        {EXAMPLE_RUN_ID && (
          <button type="button" className="link example-link" onClick={() => onStarted(EXAMPLE_RUN_ID!)}>
            See a finished crash test first →
          </button>
        )}
      </section>

      <section className="samples" aria-label="Sample projects">
        <h2 className="section-label">Try a sample: one click, no setup</h2>
        <div className="sample-grid">
          {SAMPLES.map((s) => (
            <button key={s.id} className="sample-card" onClick={() => runSample(s)} disabled={!!busy}>
              <span className="sample-name">{s.label}</span>
              <span className="sample-blurb">{s.blurb}</span>
              <span className="sample-task">“{s.task}”</span>
              <span className="sample-cta">{busy === s.id ? "Starting…" : "Crash-test it →"}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="form" aria-label="Your own project">
        <h2 className="section-label">Or test your own project</h2>

        <label className="field">
          <span>The task a newcomer has to do</span>
          <input
            value={task}
            onChange={(e) => setTask(e.target.value)}
            placeholder="e.g. Fix a typo on the login page and get it live"
            maxLength={500}
          />
        </label>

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
            <span className="field-label">The context ({filledDocs.length}/{MAX_DOCS} docs)</span>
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
          {DUMMY_IDS.map((id) => (
            <label key={id} className={`chip ${dummies.includes(id) ? "on" : ""}`} title={DUMMIES[id].blurb}>
              <input type="checkbox" checked={dummies.includes(id)} onChange={() => toggleDummy(id)} />
              <span aria-hidden="true">{DUMMIES[id].emoji}</span> {DUMMIES[id].label}
            </label>
          ))}
        </fieldset>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <button className="primary" disabled={!ready} onClick={() => start({ task, docs: filledDocs }, "own")}>
          {busy === "own" ? "Starting…" : "Crash-test my docs"}
        </button>
      </section>
    </div>
  );
}
