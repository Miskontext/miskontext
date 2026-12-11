import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { CUSTOM_PREFIX, LEVELS, LEVEL_AI, LEVEL_IDS, MODELS, type DummyId } from "../shared/dummies.ts";
import type { Doc, DraftInput, MeView } from "../shared/schema.ts";
import { createRun, importLink } from "./api.ts";
import type { SaveState } from "./draft.ts";
import { MAX_DOC_CHARS, MAX_DOCS, readDocFiles } from "./files.ts";

// The three-step setup: 1. the task, 2. the docs, 3. who tests it. Everything is
// saved as a draft while you go (see draft.ts), so closing loses nothing.

const STEPS = ["Task", "Docs", "Who tests it"] as const;

const TASK_IDEAS = [
  "Fix a typo on the login page and get it live",
  "Answer a customer who wants a refund",
  "Hand the project over to a new freelancer",
];

interface Choice {
  id: DummyId;
  emoji: string;
  label: string;
  blurb: string;
  model: string;
}

function choicesFor(me: MeView | null): Choice[] {
  const levels = LEVEL_IDS.map((id) => ({
    id,
    emoji: LEVELS[id].emoji,
    label: LEVELS[id].label,
    blurb: LEVELS[id].blurb,
    model: `${MODELS[LEVEL_AI[id].model].label.replace(/ \(.*\)$/, "")}, ${LEVEL_AI[id].thinking} thinking`,
  }));
  const custom = (me?.customDummies ?? []).map((d) => ({
    id: `${CUSTOM_PREFIX}${d.id}`,
    emoji: d.emoji,
    label: d.name,
    blurb: d.description || "Your custom dummy.",
    model: `${MODELS[d.model].label.replace(/ \(.*\)$/, "")}, ${d.thinking} thinking`,
  }));
  return [...levels, ...custom];
}

const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : `${n}`);

export function SetupWizard({
  open,
  me,
  draft,
  setDraft,
  saveState,
  onClear,
  onClose,
  onStarted,
  onSignIn,
  note,
}: {
  open: boolean;
  me: MeView | null;
  draft: DraftInput;
  setDraft: (u: DraftInput | ((d: DraftInput) => DraftInput)) => void;
  saveState: SaveState;
  onClear: () => void;
  onClose: () => void;
  onStarted: (id: string) => void;
  onSignIn: () => void;
  /** Shown at the top, e.g. "Loaded from your run." */
  note?: string | null;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      setStep(0);
      setTried(false);
      setError(null);
    }
    if (!open && d.open) d.close();
  }, [open]);

  const choices = choicesFor(me);
  const available = new Set(choices.map((c) => c.id));
  const picked = draft.dummies.filter((id) => available.has(id));
  const filled = draft.docs.filter((d) => d.content.trim());
  const chars = filled.reduce((n, d) => n + d.content.length, 0);
  const maxChars = me?.limits.maxDocChars ?? Infinity;
  const outOfRuns = me?.limits.runsLeftToday === 0 || me?.limits.budgetOpen === false;

  const problem = [
    draft.task.trim().length < 5 ? "Describe the task in a few words (at least 5 characters)." : null,
    filled.length === 0
      ? "Add at least one doc: upload files, paste text or import from a link."
      : chars > maxChars
        ? `Your docs are ${chars.toLocaleString("en")} characters; the limit is ${maxChars.toLocaleString("en")}. Remove some.`
        : null,
    picked.length === 0
      ? "Pick at least one dummy."
      : outOfRuns
        ? me?.limits.budgetOpen === false
          ? "Today's free AI budget is used up. Try again tomorrow."
          : `You've used today's free crash tests.${me && !me.user ? " Sign in for more." : ""}`
        : null,
  ];

  const next = () => {
    if (problem[step]) return setTried(true);
    setTried(false);
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  const run = async () => {
    const firstBad = problem.findIndex(Boolean);
    if (firstBad !== -1) {
      setStep(firstBad);
      setTried(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const id = await createRun({ task: draft.task.trim(), docs: filled, dummies: picked });
      onStarted(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the crash test.");
    } finally {
      setBusy(false);
    }
  };

  const savedLabel =
    saveState === "saving"
      ? "Saving…"
      : saveState === "saved"
        ? "Saved to your account"
        : saveState === "local"
          ? "Saved in this browser"
          : saveState === "error"
            ? "Couldn't save to your account"
            : "";

  return (
    <dialog ref={ref} className="wizard" onClose={onClose} aria-labelledby="wizard-title">
      <div className="wizard-head">
        <h2 id="wizard-title">Test your own docs</h2>
        <span className={`wizard-saved ${saveState === "error" ? "error" : ""}`} aria-live="polite">
          {savedLabel}
        </span>
        <button type="button" className="icon" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>

      <ol className="wizard-steps">
        {STEPS.map((label, i) => (
          <li key={label}>
            <button
              type="button"
              className={i === step ? "is-current" : i < step ? "is-done" : ""}
              aria-current={i === step ? "step" : undefined}
              onClick={() => {
                // Go back freely; go forward only past steps that are complete.
                if (i <= step || problem.slice(0, i).every((p) => !p)) {
                  setTried(false);
                  setStep(i);
                } else setTried(true);
              }}
            >
              <span className="wizard-num">{i < step && !problem[i] ? "✓" : i + 1}</span> {label}
            </button>
          </li>
        ))}
      </ol>

      <div className="wizard-body">
        {note && step === 0 && <p className="notice">{note}</p>}
        {step === 0 && <TaskStep draft={draft} setDraft={setDraft} onEnter={next} />}
        {step === 1 && <DocsStep draft={draft} setDraft={setDraft} chars={chars} maxChars={maxChars} me={me} />}
        {step === 2 && (
          <DummiesStep
            choices={choices}
            picked={picked}
            setDraft={setDraft}
            me={me}
            onSignIn={onSignIn}
            summary={`${picked.length} ${picked.length === 1 ? "dummy" : "dummies"} · ${filled.length} ${filled.length === 1 ? "doc" : "docs"} · ${k(chars)} characters`}
          />
        )}
        {tried && problem[step] && (
          <p className="error" role="alert">
            {problem[step]}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>

      <div className="wizard-foot">
        {step > 0 ? (
          <button type="button" className="ghost" onClick={() => (setTried(false), setStep(step - 1))}>
            ← Back
          </button>
        ) : (
          <button
            type="button"
            className="link small wizard-clear"
            onClick={() => confirm("Clear the task and docs and start over?") && onClear()}
          >
            Start over
          </button>
        )}
        {step < STEPS.length - 1 ? (
          <button type="button" className="primary" data-missing={problem[step] ? "" : undefined} onClick={next}>
            Next: {STEPS[step + 1]} →
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            disabled={busy}
            data-missing={problem.some(Boolean) ? "" : undefined}
            onClick={() => void run()}
          >
            {busy ? "Starting…" : "Crash-test my docs"}
          </button>
        )}
      </div>
    </dialog>
  );
}

function TaskStep({
  draft,
  setDraft,
  onEnter,
}: {
  draft: DraftInput;
  setDraft: (u: (d: DraftInput) => DraftInput) => void;
  onEnter: () => void;
}) {
  return (
    <div className="wizard-step">
      <label className="field">
        <span>What should a newcomer be able to do with your docs?</span>
        <textarea
          className="task-input"
          value={draft.task}
          rows={2}
          maxLength={500}
          autoFocus
          placeholder="e.g. Fix a typo on the login page and get it live"
          onChange={(e) => setDraft((d) => ({ ...d, task: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              onEnter();
            }
          }}
        />
      </label>
      <p className="muted small">
        Pick a real first task, the kind you'd give someone in their first week. The dummies try to do it using only
        your docs.
      </p>
      <div className="task-ideas">
        <span className="muted small">Ideas:</span>
        {TASK_IDEAS.map((t) => (
          <button key={t} type="button" className="chip" onClick={() => setDraft((d) => ({ ...d, task: t }))}>
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}

function DocsStep({
  draft,
  setDraft,
  chars,
  maxChars,
  me,
}: {
  draft: DraftInput;
  setDraft: (u: (d: DraftInput) => DraftInput) => void;
  chars: number;
  maxChars: number;
  me: MeView | null;
}) {
  const [openDoc, setOpenDoc] = useState<number | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState("");
  const [importing, setImporting] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const docs = draft.docs;
  const room = MAX_DOCS - docs.length;

  /** Adds docs after the current ones, renaming duplicates and keeping the 12-doc cap. */
  const addDocs = (incoming: Doc[], source: string) => {
    const names = new Set(docs.map((d) => d.name));
    const fresh = incoming.map((d) => {
      let name = d.name;
      for (let n = 2; names.has(name); n++) name = d.name.replace(/(\.\w+)?$/, `-${n}$1`);
      names.add(name);
      return { ...d, name };
    });
    const kept = fresh.slice(0, room);
    const dropped = fresh.length - kept.length;
    setDraft((d) => ({ ...d, docs: [...d.docs, ...kept] }));
    setMsg({
      ok: dropped === 0,
      text:
        kept.length === 0
          ? `You already have ${MAX_DOCS} docs. Remove one to add more.`
          : `Added ${kept.length} ${kept.length === 1 ? "doc" : "docs"} from ${source}.` +
            (dropped > 0 ? ` Skipped ${dropped}: the limit is ${MAX_DOCS} docs.` : ""),
    });
  };

  const addFiles = async (files: FileList | File[]) => {
    try {
      const { docs: loaded, skipped } = await readDocFiles([...files]);
      if (loaded.length === 0) {
        setMsg({ ok: false, text: "No readable docs found. Use Markdown or text files (.md, .txt), or a .zip of them." });
        return;
      }
      addDocs(loaded, loaded.length === 1 ? loaded[0]!.name : "your files");
      if (skipped > 0) setMsg((m) => m && { ok: false, text: `${m.text} Skipped ${skipped} other files.` });
    } catch {
      setMsg({ ok: false, text: "Couldn't open that file. Is the zip damaged?" });
    }
  };

  const importFromLink = async (e: FormEvent) => {
    e.preventDefault();
    if (!link.trim()) return;
    setImporting(true);
    setMsg(null);
    try {
      const result = await importLink(link);
      addDocs(result.docs, result.source);
      if (result.found > result.docs.length) {
        setMsg((m) => m && { ...m, text: `${m.text} (the most useful of ${result.found}; remove any you don't need)` });
      }
      setLink("");
      setLinkOpen(false);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't import that link." });
    } finally {
      setImporting(false);
    }
  };

  const writeNew = () => {
    if (room <= 0) return setMsg({ ok: false, text: `You already have ${MAX_DOCS} docs. Remove one to add more.` });
    const names = new Set(docs.map((d) => d.name));
    let n = docs.length + 1;
    while (names.has(`notes-${n}.md`)) n++;
    setDraft((d) => ({ ...d, docs: [...d.docs, { name: `notes-${n}.md`, content: "" }] }));
    setOpenDoc(docs.length);
    setMsg(null);
  };

  const update = (i: number, patch: Partial<Doc>) =>
    setDraft((d) => ({ ...d, docs: d.docs.map((doc, j) => (j === i ? { ...doc, ...patch } : doc)) }));
  const remove = (i: number) => {
    setDraft((d) => ({ ...d, docs: d.docs.filter((_, j) => j !== i) }));
    setOpenDoc((o) => (o === i ? null : o !== null && o > i ? o - 1 : o));
  };

  const pct = Number.isFinite(maxChars) ? Math.min(100, Math.round((chars / maxChars) * 100)) : 0;

  return (
    <div
      className={`wizard-step docs-step ${dragging ? "is-dragging" : ""}`}
      onDragOver={(e: DragEvent) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e: DragEvent) => {
        e.preventDefault();
        setDragging(false);
        void addFiles(e.dataTransfer.files);
      }}
    >
      <div className="docs-meter">
        <span>
          <strong>{docs.length}</strong> of {MAX_DOCS} docs
          {Number.isFinite(maxChars) && (
            <>
              {" · "}
              <strong>{k(chars)}</strong> of {k(maxChars)} characters
            </>
          )}
        </span>
        {Number.isFinite(maxChars) && (
          <span className={`meter ${pct >= 100 ? "is-over" : pct >= 80 ? "is-near" : ""}`} aria-hidden="true">
            <span style={{ width: `${pct}%` }} />
          </span>
        )}
        {me && !me.user && chars > maxChars * 0.8 && <span className="muted small">Sign in for 3× more room.</span>}
      </div>

      <div className="add-docs" role="group" aria-label="Add docs">
        <button type="button" className="ghost" onClick={() => fileInput.current?.click()} disabled={room <= 0}>
          📄 Upload files or .zip
        </button>
        <button type="button" className="ghost" onClick={writeNew} disabled={room <= 0}>
          ✏️ Write or paste
        </button>
        <button
          type="button"
          className={`ghost ${linkOpen ? "is-on" : ""}`}
          onClick={() => setLinkOpen((o) => !o)}
          disabled={room <= 0}
          aria-expanded={linkOpen}
        >
          🔗 From a link
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".md,.mdx,.txt,.markdown,.rst,.zip"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) void addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {linkOpen && (
        <form className="link-import" onSubmit={importFromLink}>
          <input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="github.com/owner/repo, or any public page"
            maxLength={500}
            inputMode="url"
            autoFocus
            aria-label="Link to import"
          />
          <button className="ghost" disabled={importing || !link.trim()}>
            {importing ? "Importing…" : "Import"}
          </button>
          <small className="muted">
            A GitHub repo gives its README, contributing and docs files. Any other public page (a wiki, a docs site)
            becomes one doc.
          </small>
        </form>
      )}

      {msg && <p className={`small ${msg.ok ? "ok" : "error"}`}>{msg.text}</p>}

      {docs.length === 0 ? (
        <div className="docs-empty">
          <p>
            <strong>Drop files or a .zip here</strong>, or use the buttons above.
          </p>
          <a className="link small" href="/samples/freelance-handoff.zip" download>
            No docs handy? Get a sample zip
          </a>
        </div>
      ) : (
        <ul className="doc-list">
          {docs.map((doc, i) => {
            const isOpen = openDoc === i;
            const empty = !doc.content.trim();
            return (
              <li key={i} className={`doc-item ${isOpen ? "is-open" : ""}`}>
                <div className="doc-row">
                  <button
                    type="button"
                    className="doc-toggle"
                    aria-expanded={isOpen}
                    onClick={() => setOpenDoc(isOpen ? null : i)}
                  >
                    <span className="doc-caret" aria-hidden="true">
                      {isOpen ? "▾" : "▸"}
                    </span>
                    <span className="doc-title">{doc.name}</span>
                    <span className={`doc-size ${empty ? "error" : ""}`}>{empty ? "empty" : `${k(doc.content.length)} chars`}</span>
                  </button>
                  <button type="button" className="icon" onClick={() => remove(i)} aria-label={`Remove ${doc.name}`}>
                    ✕
                  </button>
                </div>
                {isOpen && (
                  <div className="doc-edit">
                    <input
                      className="doc-name"
                      value={doc.name}
                      onChange={(e) => update(i, { name: e.target.value })}
                      aria-label="Doc name"
                      maxLength={120}
                    />
                    <textarea
                      value={doc.content}
                      onChange={(e) => update(i, { content: e.target.value.slice(0, MAX_DOC_CHARS) })}
                      placeholder="Paste a README, setup guide, wiki page or process doc."
                      rows={12}
                      autoFocus={empty}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function DummiesStep({
  choices,
  picked,
  setDraft,
  me,
  onSignIn,
  summary,
}: {
  choices: Choice[];
  picked: DummyId[];
  setDraft: (u: (d: DraftInput) => DraftInput) => void;
  me: MeView | null;
  onSignIn: () => void;
  summary: string;
}) {
  const toggle = (id: DummyId) =>
    setDraft((d) => {
      const has = d.dummies.includes(id);
      return { ...d, dummies: has ? d.dummies.filter((x) => x !== id) : [...d.dummies, id].slice(0, 6) };
    });

  return (
    <div className="wizard-step">
      <fieldset className="dummy-cards">
        <legend className="field-label">Who should try it?</legend>
        {choices.map((c) => {
          const on = picked.includes(c.id);
          return (
            <label key={c.id} className={`dummy-card ${on ? "on" : ""}`}>
              <input type="checkbox" checked={on} onChange={() => toggle(c.id)} />
              <span className="dummy-emoji" aria-hidden="true">
                {c.emoji}
              </span>
              <span className="dummy-text">
                <strong>{c.label}</strong>
                <span className="muted small">{c.blurb}</span>
                <span className="dummy-model">{c.model}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
      {me && !me.user && (
        <button type="button" className="link small" onClick={onSignIn}>
          Sign in to build your own dummy
        </button>
      )}
      <p className="wizard-summary">{summary}</p>
      {me && me.limits.runsLeftToday !== null && me.limits.runsLeftToday > 0 && (
        <p className="muted small">
          {me.limits.runsLeftToday} free crash tests left today. Running the same docs again is instant and free.
        </p>
      )}
    </div>
  );
}
