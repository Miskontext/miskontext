import { useEffect, useState } from "react";
import { MAX_CONTEXTS, type ContextSummary, type Doc } from "../shared/schema.ts";
import { deleteContext, fetchContext, fetchContexts, renameContext } from "./api.ts";
import type { SetupDraft } from "./handoff.ts";

const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : `${n}`);
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** The doc sets saved from the user's runs: rename, look inside, test again, delete. */
export function MyContextsScreen({ onUseSetup }: { onUseSetup: (draft: SetupDraft) => void }) {
  const [contexts, setContexts] = useState<ContextSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchContexts().then(setContexts, (e) => {
      setContexts([]);
      setError(e instanceof Error ? e.message : "Couldn't load your contexts.");
    });
  }, []);

  const update = (id: string, patch: Partial<ContextSummary>) =>
    setContexts((all) => all?.map((c) => (c.id === id ? { ...c, ...patch } : c)) ?? null);

  return (
    <div className="account">
      <header>
        <h1 className="page-title">My contexts</h1>
        <p className="muted">
          The docs from your runs, saved when you start a test. Test them again with a new task, or delete them.{" "}
          {contexts ? `${contexts.length} of ${MAX_CONTEXTS}.` : ""}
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
            <ContextRow
              key={c.id}
              context={c}
              onRenamed={(name) => update(c.id, { name })}
              onDeleted={() => setContexts((all) => all?.filter((x) => x.id !== c.id) ?? null)}
              onUseSetup={onUseSetup}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function ContextRow({
  context: c,
  onRenamed,
  onDeleted,
  onUseSetup,
}: {
  context: ContextSummary;
  onRenamed: (name: string) => void;
  onDeleted: () => void;
  onUseSetup: (draft: SetupDraft) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(c.name);
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [showDocs, setShowDocs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDocs = async () => {
    if (docs) return docs;
    const full = await fetchContext(c.id);
    setDocs(full.docs);
    return full.docs;
  };

  const saveName = async () => {
    const next = name.trim();
    if (!next || next === c.name) {
      setName(c.name);
      setRenaming(false);
      return;
    }
    try {
      await renameContext(c.id, next);
      onRenamed(next);
      setRenaming(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't rename it.");
    }
  };

  const testAgain = async () => {
    setBusy(true);
    setError(null);
    try {
      const all = await loadDocs();
      onUseSetup({ task: "", docs: all, dummies: [], contextId: c.id, contextName: c.name, note: `Loaded "${c.name}".` });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load it.");
      setBusy(false);
    }
  };

  const toggleDocs = async () => {
    if (showDocs) return setShowDocs(false);
    try {
      await loadDocs();
      setShowDocs(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the docs.");
    }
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

  return (
    <li className="context-row">
      <div className="context-main">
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
                setName(c.name);
                setRenaming(false);
              }
            }}
          />
        ) : (
          <button className="context-name" title="Rename" onClick={() => setRenaming(true)}>
            {c.name}
          </button>
        )}
        <p className="context-meta">
          {c.docCount} {c.docCount === 1 ? "doc" : "docs"} · {k(c.chars)} characters · {c.runs}{" "}
          {c.runs === 1 ? "run" : "runs"} · last used {day(c.lastUsedAt)}
        </p>
        <p className="hist-docs" title={c.docNames.join(", ")}>
          {c.docNames.join(", ")}
        </p>
        {error && <p className="error small">{error}</p>}
      </div>
      <div className="context-actions">
        <button className="primary small" disabled={busy} onClick={() => void testAgain()}>
          {busy ? "Opening…" : "Test again"}
        </button>
        <button className="ghost small" aria-expanded={showDocs} onClick={() => void toggleDocs()}>
          {showDocs ? "Hide docs" : "View docs"}
        </button>
        <button className="icon" onClick={() => void remove()} aria-label={`Delete ${c.name}`}>
          ✕
        </button>
      </div>
      {showDocs && docs && (
        <div className="context-docs">
          {docs.map((d) => (
            <details key={d.name}>
              <summary className="mono">{d.name}</summary>
              <pre>{d.content}</pre>
            </details>
          ))}
        </div>
      )}
    </li>
  );
}
