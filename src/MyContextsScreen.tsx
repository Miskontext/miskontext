import { useEffect, useRef, useState } from "react";
import { MAX_CONTEXTS, type ContextSummary, type Doc, type RunSummary } from "../shared/schema.ts";
import { deleteContext, fetchContext, fetchContexts, fetchMyRuns, renameContext } from "./api.ts";
import type { SetupDraft } from "./handoff.ts";

const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : `${n}`);
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** The doc sets saved from the user's runs. A card opens everything about one: docs, runs, rename, test, delete. */
export function MyContextsScreen({
  onUseSetup,
  onOpenRun,
}: {
  onUseSetup: (draft: SetupDraft) => void;
  onOpenRun: (id: string) => void;
}) {
  const [contexts, setContexts] = useState<ContextSummary[] | null>(null);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchContexts().then(setContexts, (e) => {
      setContexts([]);
      setError(e instanceof Error ? e.message : "Couldn't load your contexts.");
    });
    fetchMyRuns().then(setRuns, () => setRuns([]));
  }, []);

  const open = contexts?.find((c) => c.id === openId) ?? null;

  return (
    <div className="account">
      <header>
        <h1 className="page-title">My contexts</h1>
        <p className="muted">
          The docs from your runs, saved when you start a test. Open one to read the docs, see its runs, or test it with a
          new task. {contexts ? `${contexts.length} of ${MAX_CONTEXTS}.` : ""}
        </p>
      </header>
      {error && <p className="error">{error}</p>}
      {contexts === null ? (
        <p className="muted">Loading…</p>
      ) : contexts.length === 0 ? (
        <p className="muted">Nothing yet. When you run a test while signed in, its docs are saved here.</p>
      ) : (
        <ul className="context-list">
          {contexts.map((c) => (
            <li key={c.id}>
              <button className="context-card" onClick={() => setOpenId(c.id)}>
                <span className="context-card-name">{c.name}</span>
                <span className="context-meta">
                  {c.docCount} {c.docCount === 1 ? "doc" : "docs"} · {k(c.chars)} characters · {c.runs}{" "}
                  {c.runs === 1 ? "run" : "runs"} · last used {day(c.lastUsedAt)}
                </span>
                <span className="hist-docs">{c.docNames.join(", ")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <ContextDialog
          key={open.id}
          context={open}
          runs={runs.filter((r) => r.contextId === open.id)}
          onClose={() => setOpenId(null)}
          onRenamed={(name) => setContexts((all) => all?.map((c) => (c.id === open.id ? { ...c, name } : c)) ?? null)}
          onDeleted={() => {
            setOpenId(null);
            setContexts((all) => all?.filter((c) => c.id !== open.id) ?? null);
          }}
          onUseSetup={onUseSetup}
          onOpenRun={onOpenRun}
        />
      )}
    </div>
  );
}

function ContextDialog({
  context: c,
  runs,
  onClose,
  onRenamed,
  onDeleted,
  onUseSetup,
  onOpenRun,
}: {
  context: ContextSummary;
  runs: RunSummary[];
  onClose: () => void;
  onRenamed: (name: string) => void;
  onDeleted: () => void;
  onUseSetup: (draft: SetupDraft) => void;
  onOpenRun: (id: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [tab, setTab] = useState(0);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(c.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ref.current?.showModal();
    fetchContext(c.id).then(
      (full) => setDocs(full.docs),
      (e) => setError(e instanceof Error ? e.message : "Couldn't load the docs."),
    );
  }, [c.id]);

  const saveName = async () => {
    const next = name.trim();
    setRenaming(false);
    if (!next || next === c.name) return setName(c.name);
    try {
      await renameContext(c.id, next);
      onRenamed(next);
    } catch (e) {
      setName(c.name);
      setError(e instanceof Error ? e.message : "Couldn't rename it.");
    }
  };

  const testAgain = () => {
    if (!docs) return;
    setBusy(true);
    onUseSetup({ task: "", docs, dummies: [], contextId: c.id, contextName: c.name, note: `Loaded "${c.name}".` });
  };

  const remove = async () => {
    if (!confirm(`Delete "${c.name}"? Its runs stay, but these docs are no longer saved here.`)) return;
    try {
      await deleteContext(c.id);
      onDeleted();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't delete it.");
    }
  };

  const doc = docs?.[tab];

  return (
    <dialog
      ref={ref}
      className="dialog context-dialog"
      onClose={onClose}
      aria-labelledby="context-title"
      // A click on the backdrop (the dialog element itself, outside its body) closes it.
      onClick={(e) => e.target === ref.current && ref.current?.close()}
    >
      <div className="dialog-body">
        <div className="dialog-head">
          {renaming ? (
            <input
              className="context-rename"
              value={name}
              maxLength={80}
              autoFocus
              aria-label="Context name"
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void saveName()}
              onKeyDown={(e) => {
                if (e.key === "Enter") void saveName();
                if (e.key === "Escape") {
                  e.preventDefault();
                  setName(c.name);
                  setRenaming(false);
                }
              }}
            />
          ) : (
            <h2 id="context-title">
              <button className="context-name" title="Rename" onClick={() => setRenaming(true)}>
                {name} <span aria-hidden="true">✎</span>
              </button>
            </h2>
          )}
          <button type="button" className="icon" onClick={() => ref.current?.close()} aria-label="Close">
            ✕
          </button>
        </div>
        <p className="context-meta">
          {c.docCount} {c.docCount === 1 ? "doc" : "docs"} · {k(c.chars)} characters · saved {day(c.createdAt)} · last
          used {day(c.lastUsedAt)}
        </p>
        {error && <p className="error small">{error}</p>}

        <section className="context-section" aria-label="Docs">
          {docs === null ? (
            <p className="muted small">Loading the docs…</p>
          ) : (
            <>
              <div className="doc-tabs" role="tablist">
                {docs.map((d, i) => (
                  <button
                    key={d.name}
                    role="tab"
                    aria-selected={i === tab}
                    className={`doc-tab ${i === tab ? "is-on" : ""}`}
                    onClick={() => setTab(i)}
                  >
                    {d.name}
                  </button>
                ))}
              </div>
              {doc && (
                <pre className="doc-view" role="tabpanel">
                  {doc.content}
                </pre>
              )}
            </>
          )}
        </section>

        <section className="context-section" aria-labelledby="context-runs">
          <h3 id="context-runs">
            {runs.length === 0 ? "No runs yet" : `${runs.length} ${runs.length === 1 ? "run" : "runs"} with these docs`}
          </h3>
          {runs.length > 0 && (
            <ul className="context-runs">
              {runs.map((r) => (
                <li key={r.id}>
                  <button className="context-run" onClick={() => onOpenRun(r.id)}>
                    <span className="hist-task">{r.task}</span>
                    <span className="hist-meta">
                      {r.dummies.map((d, i) => (
                        <span key={i} title={d.label}>
                          {d.emoji} {d.crashes ?? (d.status === "error" ? "!" : "…")}
                        </span>
                      ))}
                      <time dateTime={r.createdAt}>{day(r.createdAt)}</time>
                      {r.parentRunId && <span>rerun with answers</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="context-dialog-actions">
          <button className="primary" disabled={!docs || busy} onClick={testAgain}>
            {busy ? "Opening…" : "Test with a new task"}
          </button>
          <button className="ghost danger" onClick={() => void remove()}>
            Delete
          </button>
        </div>
      </div>
    </dialog>
  );
}
