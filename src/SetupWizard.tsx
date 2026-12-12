import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from "react";
import {
  AGENT_IDS,
  AGENT_MODELS,
  AGENT_SIZE,
  CUSTOM_PREFIX,
  LEVELS,
  LEVEL_AI,
  LEVEL_IDS,
  agentId,
  estimateCostUsd,
  formatCents,
  modelName,
  type DummyId,
} from "../shared/dummies.ts";
import { MAX_CONTEXTS, fullContextName, type ContextSummary, type Doc, type MeView } from "../shared/schema.ts";
import { createRun, fetchContext, fetchContexts, importLink } from "./api.ts";
import { MAX_DOC_CHARS, MAX_DOCS, readDocFiles } from "./files.ts";
import { suggestTasks } from "./suggest.ts";
import { approxTokens, PROMPT_OVERHEAD_TOKENS } from "./ownModel.ts";

// The three-step setup: 1. the docs, 2. the task, 3. who tests it. It opens
// empty. Nothing is saved until the test starts; then, for signed-in users, the
// server keeps the docs as a saved context.

const STEPS = ["Docs", "Task", "Who tests it"] as const;

const TASK_EXAMPLES = [
  "Fix a typo on the login page and get it live",
  "Answer a customer who wants a refund",
  "Hand the project over to a new freelancer",
];

export interface Setup {
  task: string;
  docs: { name: string; content: string }[];
  dummies: string[];
  /** The saved context the docs came from: unchanged docs reuse it, edited ones become a branch of it. */
  contextId: string | null;
  /** A name for a new saved context, e.g. the imported repo. */
  contextName: string | null;
  /** The docs as that context saved them, to tell when they've been changed. */
  baseDocs: Doc[] | null;
  /** The original a branch goes under (the context itself, or the one it's a branch of). */
  branchOf: string | null;
  /** Opened with "Branch", so the branch note shows before anything changes. */
  branching: boolean;
  branchName: string;
}

const squash = (t: string) => t.replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
const byName = (a: Doc, b: Doc) => a.name.trim().localeCompare(b.name.trim());

/** The docs differ from the saved ones (whitespace aside, as the server compares them). */
export function docsChanged(docs: Doc[], base: Doc[] | null): boolean {
  if (!base) return false;
  if (docs.length !== base.length) return true;
  const [a, b] = [[...docs].sort(byName), [...base].sort(byName)];
  return a.some((d, i) => d.name.trim() !== b[i]!.name.trim() || squash(d.content) !== squash(b[i]!.content));
}

export const emptySetup = (dummies: string[] = [...LEVEL_IDS]): Setup => ({
  task: "",
  docs: [],
  dummies,
  contextId: null,
  contextName: null,
  baseDocs: null,
  branchOf: null,
  branching: false,
  branchName: "",
});

const hasContent = (s: Setup) => s.task.trim().length > 0 || s.docs.length > 0;

type SetSetup = (u: (s: Setup) => Setup) => void;

/** People: same AI, different experience. AI agents: same strict rules, different models. */
export type Mode = "people" | "agents";

const MODES: { id: Mode; label: string; blurb: string }[] = [
  { id: "people", label: "People", blurb: "Same AI, different experience. What would a new hire have to ask?" },
  { id: "agents", label: "AI agents", blurb: "Same strict rules, different models. Which model can do this without guessing?" },
];

interface Choice {
  id: DummyId;
  mode: Mode;
  emoji: string;
  label: string;
  blurb: string;
  model: string;
  /** Own models: the docs may not fit the context window. */
  warning?: string;
}

function choicesFor(me: MeView | null, docChars: number): Choice[] {
  const levels: Choice[] = LEVEL_IDS.map((id) => ({
    id,
    mode: "people",
    emoji: LEVELS[id].emoji,
    label: LEVELS[id].label,
    blurb: LEVELS[id].blurb,
    model: `${modelName(LEVEL_AI[id].model)}, ${LEVEL_AI[id].thinking} thinking`,
  }));
  const agents: Choice[] = AGENT_MODELS.map((m) => ({
    id: agentId(m),
    mode: "agents",
    emoji: "🤖",
    label: modelName(m),
    blurb: AGENT_SIZE[m] ?? "",
    model: `${formatCents(estimateCostUsd(m, "light", docChars))} a run`,
  }));
  // Custom dummies in AI agent mode go with the agents; the rest with the people.
  const custom: Choice[] = (me?.customDummies ?? []).map((d) => ({
    id: `${CUSTOM_PREFIX}${d.id}`,
    mode: d.strict || d.endpoint ? "agents" : "people",
    emoji: d.emoji,
    label: d.name,
    blurb: d.description || "Your custom dummy.",
    model: d.endpoint ? `Your model: ${d.endpoint.model}` : `${modelName(d.model)}, ${d.thinking} thinking`,
    warning:
      d.endpoint?.contextWindow && approxTokens(docChars) + PROMPT_OVERHEAD_TOKENS > d.endpoint.contextWindow
        ? `Your docs need about ${k(approxTokens(docChars) + PROMPT_OVERHEAD_TOKENS)} tokens; this model's context window is ${k(d.endpoint.contextWindow)}.`
        : undefined,
  }));
  return [...levels, ...agents, ...custom];
}

/** The mode a set of picked dummies belongs to (agents if any of them is one). */
function modeOf(dummies: string[], choices: Choice[]): Mode {
  return dummies.some((id) => choices.find((c) => c.id === id)?.mode === "agents") ? "agents" : "people";
}

const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : `${n}`);

export function SetupWizard({
  open,
  initial,
  me,
  onClose,
  onStarted,
  onSignIn,
  note,
}: {
  open: boolean;
  /** What to start from; empty when null. */
  initial: Setup | null;
  me: MeView | null;
  onClose: () => void;
  onStarted: (id: string) => void;
  onSignIn: () => void;
  /** Shown at the top, e.g. "Loaded from run #…". */
  note?: string | null;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [setup, setSetupState] = useState<Setup>(emptySetup);
  const [step, setStep] = useState(0);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contexts, setContexts] = useState<ContextSummary[] | null>(null);
  const setSetup: SetSetup = (u) => setSetupState(u);

  const [mode, setModeState] = useState<Mode>("people");

  /** The user's last picks for a mode, or that mode's standard set. */
  const defaultDummies = (m: Mode) => {
    const all = choicesFor(me, 0);
    const saved = (me?.settings.dummies ?? []).filter((id) => all.find((c) => c.id === id)?.mode === m);
    return saved.length > 0 ? saved : m === "agents" ? [...AGENT_IDS] : [...LEVEL_IDS];
  };
  const setMode = (m: Mode) => {
    if (m === mode) return;
    setModeState(m);
    setSetupState((s) => ({ ...s, dummies: defaultDummies(m) }));
  };

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      const startMode = initial?.dummies.length ? modeOf(initial.dummies, choicesFor(me, 0)) : "people";
      const start = initial ?? emptySetup(defaultDummies(startMode));
      setModeState(startMode);
      setSetupState({ ...start, dummies: start.dummies.length ? start.dummies : defaultDummies(startMode) });
      // A branch starts on the docs, to change them; anything else with docs goes to the task.
      setStep(initial?.docs.length && !initial.branching ? 1 : 0);
      setTried(false);
      setError(null);
      setBusy(false);
      setContexts(null);
      // Saved contexts, fetched once per opening.
      if (me?.user) fetchContexts().then(setContexts, () => setContexts([]));
      d.showModal();
    }
    if (!open && d.open) d.close();
    // `initial` and `me` are read when the wizard opens, not tracked after.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Unsaved work: warn before the tab is closed or reloaded.
  const dirty = open && !busy && hasContent(setup);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);

  const requestClose = () => {
    if (hasContent(setup) && !confirm("Discard this setup? The docs and task aren't saved until you run the test.")) return;
    onClose();
  };

  const filled = setup.docs.filter((d) => d.content.trim());
  const chars = filled.reduce((n, d) => n + d.content.length, 0);
  const choices = choicesFor(me, chars).filter((c) => c.mode === mode);
  const available = new Set(choices.map((c) => c.id));
  const picked = setup.dummies.filter((id) => available.has(id));
  const maxChars = me?.limits.maxDocChars ?? Infinity;
  const outOfRuns = me?.limits.runsLeftToday === 0 || me?.limits.budgetOpen === false;

  const problem = [
    filled.length === 0
      ? "Add at least one doc: upload files, paste text or import from a link."
      : chars > maxChars
        ? `Your docs are ${chars.toLocaleString("en")} characters; the limit is ${maxChars.toLocaleString("en")}. Remove some.`
        : null,
    setup.task.trim().length < 5 ? "Describe the task in a few words (at least 5 characters)." : null,
    picked.length === 0
      ? mode === "agents"
        ? "Pick at least one model."
        : "Pick at least one dummy."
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
      const id = await createRun({
        task: setup.task.trim(),
        docs: filled,
        dummies: picked,
        contextId: setup.contextId ?? undefined,
        branchName: docsChanged(setup.docs, setup.baseDocs) ? setup.branchName.trim() || undefined : undefined,
        contextName: setup.contextName ?? undefined,
      });
      onStarted(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the crash test.");
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      className="wizard"
      aria-labelledby="wizard-title"
      onCancel={(e) => {
        // Escape: ask before throwing work away.
        e.preventDefault();
        requestClose();
      }}
    >
      <div className="wizard-head">
        <h2 id="wizard-title">Test your context</h2>
        <button type="button" className="icon" onClick={requestClose} aria-label="Close">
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
        {note && step <= 1 && <p className="notice">{note}</p>}
        {step === 0 && open && (
          <DocsStep
            setup={setup}
            setSetup={setSetup}
            chars={chars}
            maxChars={maxChars}
            me={me}
            contexts={contexts}
            onSignIn={onSignIn}
          />
        )}
        {step === 1 && <TaskStep setup={setup} setSetup={setSetup} docs={filled} onEnter={next} />}
        {step === 2 && (
          <DummiesStep
            mode={mode}
            setMode={setMode}
            choices={choices}
            picked={picked}
            setSetup={setSetup}
            me={me}
            onSignIn={onSignIn}
            summary={`${picked.length} ${mode === "agents" ? (picked.length === 1 ? "model" : "models") : picked.length === 1 ? "dummy" : "dummies"} · ${filled.length} ${filled.length === 1 ? "doc" : "docs"} · ${k(chars)} characters`}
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
        {step > 0 && (
          <button type="button" className="ghost" onClick={() => (setTried(false), setStep(step - 1))}>
            Back
          </button>
        )}
        {step < STEPS.length - 1 ? (
          <button type="button" className="primary" data-missing={problem[step] ? "" : undefined} onClick={next}>
            Next: {STEPS[step + 1]}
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
  setup,
  setSetup,
  docs,
  onEnter,
}: {
  setup: Setup;
  setSetup: SetSetup;
  docs: Doc[];
  onEnter: () => void;
}) {
  const suggestions = useMemo(() => suggestTasks(docs), [docs]);
  const ideas = suggestions.length > 0 ? suggestions : TASK_EXAMPLES;
  return (
    <div className="wizard-step">
      <label className="field">
        <span>What should a newcomer be able to do with these docs?</span>
        <textarea
          className="task-input"
          value={setup.task}
          rows={2}
          maxLength={500}
          autoFocus
          placeholder="e.g. Fix a typo on the login page and get it live"
          onChange={(e) => setSetup((s) => ({ ...s, task: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              onEnter();
            }
          }}
        />
      </label>
      <p className="muted small">Something you'd give a new hire in their first week.</p>
      <div className="task-ideas">
        <span className="muted small">{suggestions.length > 0 ? "Suggested from your docs:" : "Examples:"}</span>
        {ideas.map((t) => (
          <button key={t} type="button" className="chip" onClick={() => setSetup((s) => ({ ...s, task: t }))}>
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Says where edited docs go: a branch of the context they came from, which stays as it is.
 * Shows once the docs change, or from the start when opened with "Branch".
 */
function BranchNote({ setup, setSetup }: { setup: Setup; setSetup: SetSetup }) {
  const changed = docsChanged(setup.docs, setup.baseDocs);
  if (!setup.contextId || !setup.branchOf || !(changed || setup.branching)) return null;
  const of = setup.branchOf;
  return (
    <section className="branch-note" aria-label={`Branch of ${of}`}>
      <p className="branch-note-title">
        <span aria-hidden="true">⑂</span> New branch of {of}
      </p>
      <p className="small">
        {changed
          ? `Your changes are saved as a branch when you run the test. ${of} itself stays as it is.`
          : `Change, add or remove docs below: they're a copy. ${of} itself stays as it is.`}
      </p>
      <label className="branch-name">
        <span className="small">Branch name</span>
        <input
          value={setup.branchName}
          maxLength={60}
          placeholder="e.g. clearer refund steps"
          onChange={(e) => setSetup((s) => ({ ...s, branchName: e.target.value }))}
        />
      </label>
      {!changed && <p className="muted small">Nothing changed yet, so a run now would count for {of}.</p>}
      {changed && setup.baseDocs && (
        <button
          type="button"
          className="link small"
          onClick={() => setSetup((s) => ({ ...s, docs: s.baseDocs ?? s.docs, branching: false }))}
        >
          Undo my changes and use {of} as it is
        </button>
      )}
    </section>
  );
}

function DocsStep({
  setup,
  setSetup,
  chars,
  maxChars,
  me,
  contexts,
  onSignIn,
}: {
  setup: Setup;
  setSetup: SetSetup;
  chars: number;
  maxChars: number;
  me: MeView | null;
  contexts: ContextSummary[] | null;
  onSignIn: () => void;
}) {
  const [loadingContext, setLoadingContext] = useState<string | null>(null);
  const [openDoc, setOpenDoc] = useState<number | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState("");
  const [importing, setImporting] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const docs = setup.docs;
  const signedIn = !!me?.user;

  /** The first source of the docs names a new saved context. */
  const nameFrom = (source: string) => setSetup((s) => (s.contextName ? s : { ...s, contextName: source }));

  const loadContext = async (c: ContextSummary) => {
    if (docs.length > 0 && !confirm(`Replace the current docs with \"${c.name}\"?`)) return;
    setLoadingContext(c.id);
    try {
      const full = await fetchContext(c.id);
      setSetup((s) => ({
        ...s,
        docs: full.docs,
        contextId: full.id,
        contextName: full.name,
        baseDocs: full.docs,
        branchOf: full.parentName ?? full.name,
        branching: false,
        branchName: "",
      }));
      setMsg({ ok: true, text: `Loaded \"${full.name}\" (${full.docs.length} ${full.docs.length === 1 ? "doc" : "docs"}).` });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't load that context." });
    } finally {
      setLoadingContext(null);
    }
  };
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
    setSetup((s) => ({ ...s, docs: [...s.docs, ...kept] }));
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
      const zip = [...files].find((f) => /\.zip$/i.test(f.name));
      // "name (3).zip" is a browser download copy: drop the " (3)".
      if (zip) nameFrom(zip.name.replace(/\.zip$/i, "").replace(/ \(\d+\)$/, ""));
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
      nameFrom(result.source.replace(/ \(.*\)$/, ""));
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
    setSetup((s) => ({ ...s, docs: [...s.docs, { name: `notes-${n}.md`, content: "" }] }));
    setOpenDoc(docs.length);
    setMsg(null);
  };

  const update = (i: number, patch: Partial<Doc>) =>
    setSetup((s) => ({ ...s, docs: s.docs.map((doc, j) => (j === i ? { ...doc, ...patch } : doc)) }));
  const remove = (i: number) => {
    // Removing every doc starts a fresh context.
    setSetup((s) => {
      const rest = s.docs.filter((_, j) => j !== i);
      return rest.length > 0 ? { ...s, docs: rest } : { ...emptySetup(s.dummies), task: s.task };
    });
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
      {signedIn && <BranchNote setup={setup} setSetup={setSetup} />}

      {signedIn && contexts && contexts.length > 0 && (
        <details className="saved-contexts" open={docs.length === 0}>
          <summary>Use a saved context ({contexts.length})</summary>
          <ul>
            {contexts.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className={`saved-context ${setup.contextId === c.id ? "is-on" : ""}`}
                  disabled={loadingContext !== null}
                  onClick={() => void loadContext(c)}
                >
                  <span className="saved-context-name">{fullContextName(c)}</span>
                  <span className="saved-context-meta">
                    {loadingContext === c.id
                      ? "Loading…"
                      : `${c.docCount} ${c.docCount === 1 ? "doc" : "docs"} · ${k(c.chars)} chars · used ${new Date(c.lastUsedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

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
        {me && !me.user && chars > maxChars * 0.8 && (
          <span className="muted small">Signed-in accounts can use up to 120k characters.</span>
        )}
      </div>

      {me &&
        (signedIn ? (
          <p className="muted small save-note">
            {contexts && contexts.length >= MAX_CONTEXTS && !setup.contextId
              ? `You have ${MAX_CONTEXTS} saved contexts, so these docs won't be saved. Delete one in My contexts to make room.`
              : "These docs are saved to your account when you run the test. Delete them anytime in My contexts."}
          </p>
        ) : (
          <p className="muted small save-note">
            <button type="button" className="link small" onClick={onSignIn}>
              Sign in
            </button>{" "}
            to keep your contexts.
          </p>
        ))}

      <div className="add-docs" role="group" aria-label="Add docs">
        <button type="button" className="ghost" onClick={() => fileInput.current?.click()} disabled={room <= 0}>
          Upload files or .zip
        </button>
        <button type="button" className="ghost" onClick={writeNew} disabled={room <= 0}>
          Write or paste
        </button>
        <button
          type="button"
          className={`ghost ${linkOpen ? "is-on" : ""}`}
          onClick={() => setLinkOpen((o) => !o)}
          disabled={room <= 0}
          aria-expanded={linkOpen}
        >
          Import from a link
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
            Download a sample zip to try it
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
  mode,
  setMode,
  choices,
  picked,
  setSetup,
  me,
  onSignIn,
  summary,
}: {
  mode: Mode;
  setMode: (m: Mode) => void;
  choices: Choice[];
  picked: DummyId[];
  setSetup: SetSetup;
  me: MeView | null;
  onSignIn: () => void;
  summary: string;
}) {
  const toggle = (id: DummyId) =>
    setSetup((s) => {
      const has = s.dummies.includes(id);
      return { ...s, dummies: has ? s.dummies.filter((x) => x !== id) : [...s.dummies, id].slice(0, 6) };
    });

  return (
    <div className="wizard-step">
      <div className="mode-switch" role="radiogroup" aria-label="Who tests it">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={mode === m.id}
            className={`mode-option ${mode === m.id ? "is-on" : ""}`}
            onClick={() => setMode(m.id)}
          >
            <strong>{m.label}</strong>
            <span>{m.blurb}</span>
          </button>
        ))}
      </div>
      <fieldset className="dummy-cards">
        <legend className="field-label">{mode === "agents" ? "Pick the models to compare" : "Pick the dummies that try the task"}</legend>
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
                {c.warning && <span className="dummy-warning">{c.warning}</span>}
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
          {me.limits.runsLeftToday} free {me.limits.runsLeftToday === 1 ? "run" : "runs"} left today.
        </p>
      )}
    </div>
  );
}
