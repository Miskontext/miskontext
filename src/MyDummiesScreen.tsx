import { useState } from "react";
import { LEVELS, MAX_CUSTOM_DUMMIES, MODELS, type SavedCustomDummy } from "../shared/dummies.ts";
import type { MeView } from "../shared/schema.ts";
import { deleteCustomDummy } from "./api.ts";
import { CustomDummyEditor } from "./CustomDummyEditor.tsx";

export function MyDummiesScreen({ me, onChanged }: { me: MeView; onChanged: () => void }) {
  const [editing, setEditing] = useState<SavedCustomDummy | "new" | null>(null);
  const isOwner = me.user?.role === "owner";

  const remove = async (d: SavedCustomDummy) => {
    if (!confirm(`Delete "${d.name}"? Past runs keep their results.`)) return;
    await deleteCustomDummy(d.id).catch(() => undefined);
    onChanged();
  };

  return (
    <div className="account">
      <header className="page-head">
        <div>
          <h1 className="page-title">My dummies</h1>
          <p className="muted">
            Your own testers: a new hire you describe (a contractor, a support hire), or your own AI model next to ours.
            People show up next to the trainee, junior and senior; AI agents next to Nano, Super and Ultra.{" "}
            {me.customDummies.length} of {MAX_CUSTOM_DUMMIES}.
          </p>
        </div>
        {!editing && me.customDummies.length < MAX_CUSTOM_DUMMIES && (
          <button className="ghost" onClick={() => setEditing("new")}>
            New dummy
          </button>
        )}
      </header>

      {editing ? (
        <section className="panel">
          <CustomDummyEditor
            initial={editing === "new" ? null : editing}
            isOwner={isOwner}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              onChanged();
            }}
          />
        </section>
      ) : me.customDummies.length === 0 ? (
        <p className="muted">None yet.</p>
      ) : (
        <ul className="custom-list">
          {me.customDummies.map((d) => (
            <li key={d.id} className="panel-row">
              <span className="custom-emoji" aria-hidden="true">
                {d.emoji}
              </span>
              <div>
                <strong>{d.name}</strong>
                <p className="muted small">
                  {d.endpoint
                    ? `Your own model · ${d.endpoint.model} · AI agent mode`
                    : d.strict
                      ? `AI agent mode · ${MODELS[d.model].label} · ${d.thinking} thinking`
                      : `${LEVELS[d.baseLevel].label} · ${MODELS[d.model].label} · ${d.thinking} thinking`}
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
    </div>
  );
}
