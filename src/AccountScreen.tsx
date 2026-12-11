import { useEffect, useState, type FormEvent } from "react";
import { LEVELS, MAX_CUSTOM_DUMMIES, MODELS, type SavedCustomDummy } from "../shared/dummies.ts";
import type { MeView, RunSummary } from "../shared/schema.ts";
import { changePassword, deleteCustomDummy, fetchMyRuns } from "./api.ts";
import { CustomDummyEditor } from "./CustomDummyEditor.tsx";

const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`;

export function AccountScreen({
  me,
  onChanged,
  onOpenRun,
}: {
  me: MeView;
  onChanged: () => void;
  onOpenRun: (id: string) => void;
}) {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [editing, setEditing] = useState<SavedCustomDummy | "new" | null>(null);
  const isOwner = me.user?.role === "owner";

  useEffect(() => {
    fetchMyRuns().then(setRuns, () => setRuns([]));
  }, []);

  if (!me.user) return <p className="muted">Sign in to see your account.</p>;

  const remove = async (d: SavedCustomDummy) => {
    if (!confirm(`Delete "${d.name}"? Past runs keep their results.`)) return;
    await deleteCustomDummy(d.id).catch(() => undefined);
    onChanged();
  };

  return (
    <div className="account">
      <section>
        <p className="eyebrow">My runs and account</p>
        <h1 className="account-title">{me.user.email}</h1>
        <p className="muted">
          {isOwner ? "Owner. No limits." : `${me.limits.runsLeftToday ?? "∞"} crash tests left today.`}
          {me.usage && ` ${me.usage.runsThisMonth} runs this month, about ${usd(me.usage.costThisMonthUsd)} of AI.`}
        </p>
      </section>

      <section className="panel">
        <h2 className="section-label">Your crash tests</h2>
        {runs === null ? (
          <p className="muted">Loading…</p>
        ) : runs.length === 0 ? (
          <p className="muted">Nothing yet. Runs you start while signed in show up here, and runs from this browser are added when you sign in.</p>
        ) : (
          <ul className="run-list">
            {runs.map((r) => (
              <li key={r.id}>
                <button className="run-item" onClick={() => onOpenRun(r.id)}>
                  <span className="hist-task">{r.task}</span>
                  <span className="hist-meta">
                    {r.dummies.map((d, i) => (
                      <span key={i} title={d.label}>
                        {d.emoji} {d.crashes ?? (d.status === "error" ? "!" : "…")}
                      </span>
                    ))}
                    <time dateTime={r.createdAt}>{new Date(r.createdAt).toLocaleString()}</time>
                    {r.parentRunId && <span className="muted">rerun</span>}
                  </span>
                  <span className="hist-docs" title={r.docNames.join(", ")}>
                    {r.docNames.length} {r.docNames.length === 1 ? "doc" : "docs"}: {r.docNames.slice(0, 4).join(", ")}
                    {r.docNames.length > 4 ? ", …" : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {me.site && (
        <section className="panel">
          <h2 className="section-label">Site spend (owner only)</h2>
          <ul className="stats">
            <li>
              <strong>{usd(me.site.publicCostTodayUsd)}</strong> of the {usd(me.site.dailyBudgetUsd)} public budget used
              today
            </li>
            <li>
              <strong>{me.site.gatewayCreditsThisPeriod.toFixed(1)}</strong> of {me.site.gatewayCreditCap} Netlify credits
              used on AI Gateway this billing period (the trainee falls back to Nemotron Nano after that)
            </li>
          </ul>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2 className="section-label">Custom dummies ({me.customDummies.length}/{MAX_CUSTOM_DUMMIES})</h2>
          {!editing && me.customDummies.length < MAX_CUSTOM_DUMMIES && (
            <button className="ghost small" onClick={() => setEditing("new")}>
              + New dummy
            </button>
          )}
        </div>
        {editing ? (
          <CustomDummyEditor
            initial={editing === "new" ? null : editing}
            isOwner={isOwner}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              onChanged();
            }}
          />
        ) : me.customDummies.length === 0 ? (
          <p className="muted">
            Describe a specific newcomer (a contractor, a support hire, an AI coding agent) and pick their experience level.
            They show up next to the trainee, junior and senior when you start a test.
          </p>
        ) : (
          <ul className="custom-list">
            {me.customDummies.map((d) => (
              <li key={d.id}>
                <span className="custom-emoji" aria-hidden="true">
                  {d.emoji}
                </span>
                <div>
                  <strong>{d.name}</strong>
                  <p className="muted small">
                    {LEVELS[d.baseLevel].label} · {MODELS[d.model].label} · {d.thinking} thinking
                    {d.strict ? " · AI agent mode" : ""}
                  </p>
                </div>
                <button className="ghost small" onClick={() => setEditing(d)}>
                  Edit
                </button>
                <button className="icon" onClick={() => void remove(d)} aria-label={`Delete ${d.name}`}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>


      <PasswordForm />
    </div>
  );
}

function PasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await changePassword(current, next);
      setMsg({ ok: true, text: "Password changed." });
      setCurrent("");
      setNext("");
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't change it." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <h2 className="section-label">Change password</h2>
      <form className="password-form" onSubmit={submit}>
        <label className="field">
          <span>Current password</span>
          <input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </label>
        <label className="field">
          <span>New password</span>
          <input type="password" autoComplete="new-password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} />
        </label>
        {msg && (
          <p className={msg.ok ? "ok" : "error"} role="status">
            {msg.text}
          </p>
        )}
        <button className="ghost" disabled={busy}>
          {busy ? "Saving…" : "Change password"}
        </button>
      </form>
    </section>
  );
}
