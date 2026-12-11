import { useState, type FormEvent } from "react";
import {
  LEVELS,
  LEVEL_IDS,
  MODELS,
  MODEL_IDS,
  OWNER_ONLY_THINKING,
  THINKING,
  estimateCostUsd,
  formatCents,
  type CustomDummy,
  type SavedCustomDummy,
} from "../shared/dummies.ts";
import { createCustomDummy, updateCustomDummy } from "./api.ts";

const THINKING_LABEL = { none: "None (fastest)", light: "Light", deep: "Deep (slow)" } as const;

const EMPTY: CustomDummy = {
  name: "",
  emoji: "🧪",
  description: "",
  baseLevel: "junior",
  strict: false,
  model: "nemotron-super",
  thinking: "light",
};

export function CustomDummyEditor({
  initial,
  isOwner,
  onSaved,
  onCancel,
}: {
  initial: SavedCustomDummy | null;
  isOwner: boolean;
  onSaved: (d: SavedCustomDummy) => void;
  onCancel: () => void;
}) {
  const [d, setD] = useState<CustomDummy>(() => {
    if (!initial) return EMPTY;
    const { id: _id, ...rest } = initial;
    return rest;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<CustomDummy>) => setD((cur) => ({ ...cur, ...patch }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved(initial ? await updateCustomDummy(initial.id, d) : await createCustomDummy(d));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
      setBusy(false);
    }
  };

  return (
    <form className="editor" onSubmit={submit}>
      <div className="editor-row">
        <label className="field emoji-field">
          <span>Emoji</span>
          <input value={d.emoji} maxLength={8} required onChange={(e) => set({ emoji: e.target.value })} />
        </label>
        <label className="field">
          <span>Name</span>
          <input
            value={d.name}
            maxLength={40}
            required
            placeholder="e.g. New support hire"
            onChange={(e) => set({ name: e.target.value })}
          />
        </label>
      </div>

      <label className="field">
        <span>Who they are</span>
        <textarea
          rows={4}
          maxLength={600}
          value={d.description}
          placeholder="e.g. A part-time contractor in another time zone who has never used our billing tool and reads docs on a phone."
          onChange={(e) => set({ description: e.target.value })}
        />
        <small className="muted">{d.description.length}/600. The honesty rules still apply: quotes must be exact, gaps become crashes.</small>
      </label>

      <fieldset className="field radio-row">
        <legend className="field-label">Starting level</legend>
        {LEVEL_IDS.map((id) => (
          <label key={id} className={`chip ${d.baseLevel === id ? "on" : ""}`}>
            <input type="radio" name="level" checked={d.baseLevel === id} onChange={() => set({ baseLevel: id })} />
            <span aria-hidden="true">{LEVELS[id].emoji}</span> {LEVELS[id].label}
          </label>
        ))}
      </fieldset>

      <label className="toggle">
        <input type="checkbox" checked={d.strict} onChange={(e) => set({ strict: e.target.checked })} />
        <span>
          <strong>AI agent mode.</strong> Follows the docs literally, can't ask anyone, and counts "the usual way" as
          missing.
        </span>
      </label>

      <div className="editor-row">
        <label className="field">
          <span>Model</span>
          <select value={d.model} onChange={(e) => set({ model: e.target.value as CustomDummy["model"] })}>
            {MODEL_IDS.map((id) => (
              <option key={id} value={id} disabled={MODELS[id].ownerOnly && !isOwner}>
                {MODELS[id].label}
                {MODELS[id].ownerOnly && !isOwner ? " (coming with paid plans)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Thinking</span>
          <select value={d.thinking} onChange={(e) => set({ thinking: e.target.value as CustomDummy["thinking"] })}>
            {THINKING.map((t) => (
              <option key={t} value={t} disabled={OWNER_ONLY_THINKING.includes(t) && !isOwner}>
                {THINKING_LABEL[t]}
                {OWNER_ONLY_THINKING.includes(t) && !isOwner ? " (coming with paid plans)" : ""}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted small">
        About {formatCents(estimateCostUsd(d.model, d.thinking))} per run on a small doc set. Free for you while
        Miskontext is in beta.
      </p>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="editor-actions">
        <button className="primary" disabled={busy}>
          {busy ? "Saving…" : initial ? "Save changes" : "Create dummy"}
        </button>
        <button type="button" className="ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
