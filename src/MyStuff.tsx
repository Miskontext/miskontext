import { useEffect, useState, type FormEvent } from "react";
import type { Doc, RunSummary, SavedSetup } from "../shared/schema.ts";
import { fetchMyRuns, fetchSetups, saveSetup } from "./api.ts";

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The signed-in user's latest runs, at the top of the setup screen. */
export function RecentRuns({ onOpenRun, onSeeAll }: { onOpenRun: (id: string) => void; onSeeAll: () => void }) {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  useEffect(() => {
    fetchMyRuns().then(setRuns, () => setRuns([]));
  }, []);
  if (!runs || runs.length === 0) return null;

  return (
    <section className="recent" aria-label="Your recent crash tests">
      <div className="recent-head">
        <h2 className="section-label">Your recent crash tests</h2>
        <button className="link small" onClick={onSeeAll}>
          See all →
        </button>
      </div>
      <ul className="recent-list">
        {runs.slice(0, 3).map((r) => (
          <li key={r.id}>
            <button className="run-item" onClick={() => onOpenRun(r.id)}>
              <span className="hist-task">{r.task}</span>
              <span className="hist-meta">
                {r.dummies.map((d, i) => (
                  <span key={i} title={d.label}>
                    {d.emoji} {d.crashes ?? (d.status === "error" ? "!" : "…")}
                  </span>
                ))}
                <span>{r.docNames.length} {r.docNames.length === 1 ? "doc" : "docs"}</span>
                <time dateTime={r.createdAt}>{when(r.createdAt)}</time>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Load a saved setup into the form, or save the form as a named setup. */
export function SetupsBar({
  current,
  onLoad,
}: {
  current: { task: string; docs: Doc[]; dummies: string[] };
  onLoad: (s: SavedSetup) => void;
}) {
  const [setups, setSetups] = useState<SavedSetup[]>([]);
  const [picked, setPicked] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = () => fetchSetups().then(setSetups, () => undefined);
  useEffect(() => {
    void refresh();
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const docs = current.docs.filter((d) => d.content.trim());
    if (!name.trim()) return;
    setSaving(true);
    setMsg(null);
    try {
      const r = await saveSetup({ name: name.trim(), task: current.task, docs, dummies: current.dummies });
      setMsg({ ok: true, text: r.replaced ? `Updated "${name.trim()}".` : `Saved "${name.trim()}".` });
      setName("");
      await refresh();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't save." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="setups-bar" aria-label="Saved setups">
      {setups.length > 0 && (
        <div className="setups-row">
          <label className="field setups-pick">
            <span>Load a saved setup</span>
            <select value={picked} onChange={(e) => setPicked(e.target.value)}>
              <option value="">Choose…</option>
              {setups.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.docs.length} {s.docs.length === 1 ? "doc" : "docs"})
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="ghost"
            disabled={!picked}
            onClick={() => {
              const s = setups.find((x) => x.id === picked);
              if (s) {
                onLoad(s);
                setMsg({ ok: true, text: `Loaded "${s.name}".` });
              }
            }}
          >
            Load
          </button>
        </div>
      )}
      <form className="setups-row" onSubmit={save}>
        <label className="field setups-pick">
          <span>Save this task, docs and dummies as a setup</span>
          <input value={name} maxLength={60} placeholder="e.g. Juniper & Rye handoff" onChange={(e) => setName(e.target.value)} />
        </label>
        <button className="ghost" disabled={saving || !name.trim()}>
          {saving ? "Saving…" : "Save setup"}
        </button>
      </form>
      {msg && (
        <p className={`small ${msg.ok ? "ok" : "error"}`} role="status">
          {msg.text}
        </p>
      )}
    </section>
  );
}
