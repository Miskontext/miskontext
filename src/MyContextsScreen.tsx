import { useEffect, useRef, useState } from "react";
import { MAX_CONTEXTS, fullContextName, type ContextSummary, type Doc, type RunSummary } from "../shared/schema.ts";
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
          The docs from your runs, saved when you start a test. Open one to read the docs, see its runs, test it with a
          new task, or branch it to try changes on a copy. {contexts ? `${contexts.length} of ${MAX_CONTEXTS}.` : ""}
        </p>
      </header>
      {error && <p className="error">{error}</p>}
      {contexts === null ? (
        <p className="muted">Loading…</p>
      ) : contexts.length === 0 ? (
        <p className="muted">Nothing yet. When you run a test while signed in, its docs are saved here.</p>
      ) : (
        <ul className="context-list">
          {nestBranches(contexts).map((c) => (
            <li key={c.id} className={c.parentId ? "is-branch" : undefined}>
              <button className="context-card" onClick={() => setOpenId(c.id)}>
                <span className="context-card-name">
                  {c.parentId && <span aria-hidden="true">⑂ </span>}
                  {c.name}
                  {c.parentId && <span className="muted small context-branch-of"> · branch of {c.parentName}</span>}
                </span>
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
          branches={contexts?.filter((c) => c.parentId === open.id) ?? []}
          onOpenContext={setOpenId}
          runs={runs.filter((r) => r.contextId === open.id)}
          onClose={() => setOpenId(null)}
          onRenamed={(name) =>
            setContexts(
              (all) =>
                all?.map((c) =>
                  c.id === open.id ? { ...c, name } : c.parentId === open.id ? { ...c, parentName: name } : c,
                ) ?? null,
            )
          }
          onDeleted={() => {
            setOpenId(null);
            // Its branches stay, renamed on the server to say where they came from.
            fetchContexts().then(setContexts, () => setContexts((all) => all?.filter((c) => c.id !== open.id) ?? null));
          }}
          onUseSetup={onUseSetup}
          onOpenRun={onOpenRun}
        />
      )}
    </div>
  );
}

/** Originals in their order, each followed by its branches. */
export function nestBranches<T extends { id: string; parentId: string | null }>(list: T[]): T[] {
  const ids = new Set(list.map((c) => c.id));
  const top = list.filter((c) => !c.parentId || !ids.has(c.parentId));
  return top.flatMap((c) => [c, ...list.filter((b) => b.parentId === c.id)]);
}

function ContextDialog({
  context: c,
  branches,
  onOpenContext,
  runs,
  onClose,
  onRenamed,
  onDeleted,
  onUseSetup,
  onOpenRun,
}: {
  context: ContextSummary;
  branches: ContextSummary[];
  onOpenContext: (id: string) => void;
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
  // "Branch" asks for a name first, like naming a copy before working on it.
  const [branchName, setBranchName] = useState<string | null>(null);
  const original = c.parentName ?? c.name;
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
    onUseSetup({ task: "", docs, dummies: [], contextId: c.id, contextName: c.name, note: `Loaded "${fullContextName(c)}".` });
  };

  const startBranch = () => {
    if (!docs) return;
    setBusy(true);
    onUseSetup({
      task: "",
      docs,
      dummies: [],
      contextId: c.id,
      contextName: c.name,
      branch: { of: original, name: branchName?.trim() ?? "" },
    });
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
        {c.parentId && (
          <p className="small context-branch-line">
            <span aria-hidden="true">⑂</span> Branch of{" "}
            <button className="link small" onClick={() => onOpenContext(c.parentId!)}>
              {c.parentName}
            </button>
          </p>
        )}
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
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {branches.length > 0 && (
          <section className="context-section" aria-labelledby="context-branches">
            <h3 id="context-branches">
              {branches.length} {branches.length === 1 ? "branch" : "branches"}
            </h3>
            <ul className="context-runs">
              {branches.map((b) => (
                <li key={b.id}>
                  <button className="context-run" onClick={() => onOpenContext(b.id)}>
                    <span className="hist-task">
                      <span aria-hidden="true">⑂ </span>
                      {b.name}
                    </span>
                    <span className="hist-meta">
                      {b.docCount} {b.docCount === 1 ? "doc" : "docs"} · {b.runs} {b.runs === 1 ? "run" : "runs"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {branchName === null ? (
          <>
            <div className="context-dialog-actions">
              <button className="primary" disabled={!docs || busy} onClick={testAgain}>
                {busy ? "Opening…" : "Test with a new task"}
              </button>
              <button className="ghost" disabled={!docs || busy} onClick={() => setBranchName("")}>
                <span aria-hidden="true">⑂</span> Branch
              </button>
              <button className="ghost danger" onClick={() => void remove()}>
                Delete
              </button>
            </div>
            <p className="muted small">
              Branch makes a copy of these docs to try changes on. {original} stays as it is, and the branch is listed
              under it.
            </p>
          </>
        ) : (
          <form
            className="branch-form"
            onSubmit={(e) => {
              e.preventDefault();
              startBranch();
            }}
          >
            <label className="branch-name">
              <span className="small">
                <strong>Name your branch</strong> (what you'll try)
              </span>
              <input
                value={branchName}
                autoFocus
                maxLength={60}
                placeholder="e.g. clearer refund steps"
                onChange={(e) => setBranchName(e.target.value)}
              />
            </label>
            <p className="muted small">
              Next you edit the copy and run a test. {original} itself never changes.
            </p>
            <div className="context-dialog-actions">
              <button className="primary" disabled={!docs || busy}>
                {busy ? "Opening…" : "Branch and edit the docs"}
              </button>
              <button type="button" className="ghost" onClick={() => setBranchName(null)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
