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
  endpointUrlOk,
  type CustomDummy,
  type SavedCustomDummy,
} from "../shared/dummies.ts";
import { createCustomDummy, updateCustomDummy } from "./api.ts";
import {
  getKey,
  isLocal,
  setKey,
  testConnection,
  type ModelInfo,
} from "./ownModel.ts";

const THINKING_LABEL = {
  none: "None (fastest)",
  light: "Light",
  deep: "Deep (slow)",
} as const;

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
  const set = (patch: Partial<CustomDummy>) =>
    setD((cur) => ({ ...cur, ...patch }));
  const own = !!d.endpoint;
  const [key, setKeyInput] = useState(() =>
    initial ? getKey(initial.id) : "",
  );
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const setEndpoint = (patch: Partial<NonNullable<CustomDummy["endpoint"]>>) =>
    setD((cur) => ({
      ...cur,
      endpoint: {
        url: "",
        model: "",
        contextWindow: null,
        ...cur.endpoint,
        ...patch,
      },
    }));

  const test = async () => {
    if (!d.endpoint || !endpointUrlOk(d.endpoint.url)) {
      setTesting(
        "Use an https:// address, or http://localhost for a model on this computer.",
      );
      return;
    }
    setTesting("Testing…");
    setModels(null);
    try {
      const found = await testConnection(d.endpoint.url, key);
      const loaded = found.filter((m) => m.loaded !== false);
      setModels(found);
      const current =
        found.find((m) => m.id === d.endpoint?.model) ??
        (loaded.length === 1 ? loaded[0] : undefined);
      if (current)
        setEndpoint({
          model: current.id,
          contextWindow: current.contextWindow,
        });
      setTesting(
        found.length === 0
          ? "Connected, but it lists no models. Load one first."
          : `Connected. ${found.length} ${found.length === 1 ? "model" : "models"} found.`,
      );
    } catch (err) {
      setTesting(err instanceof Error ? err.message : "Couldn't connect.");
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const saved = initial
        ? await updateCustomDummy(initial.id, d)
        : await createCustomDummy(d);
      if (own) setKey(saved.id, key);
      onSaved(saved);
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
          <input
            value={d.emoji}
            maxLength={8}
            required
            onChange={(e) => set({ emoji: e.target.value })}
          />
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
        <small className="muted">
          {d.description.length}/600. The honesty rules still apply: quotes must
          be exact, gaps become crashes.
        </small>
      </label>

      <fieldset className="field radio-row">
        <legend className="field-label">Starting level</legend>
        {LEVEL_IDS.map((id) => (
          <label key={id} className={`chip ${d.baseLevel === id ? "on" : ""}`}>
            <input
              type="radio"
              name="level"
              checked={d.baseLevel === id}
              onChange={() => set({ baseLevel: id })}
            />
            <span aria-hidden="true">{LEVELS[id].emoji}</span>{" "}
            {LEVELS[id].label}
          </label>
        ))}
      </fieldset>

      <fieldset className="field radio-row">
        <legend className="field-label">Runs on</legend>
        <label className={`chip ${!own ? "on" : ""}`}>
          <input
            type="radio"
            name="runs-on"
            checked={!own}
            onChange={() => set({ endpoint: null })}
          />{" "}
          Our hosted models
        </label>
        <label className={`chip ${own ? "on" : ""}`}>
          <input
            type="radio"
            name="runs-on"
            checked={own}
            onChange={() =>
              set({
                endpoint: {
                  url: "http://localhost:1234/v1",
                  model: "",
                  contextWindow: null,
                },
              })
            }
          />{" "}
          Your own model
        </label>
      </fieldset>

      {own && d.endpoint ? (
        <div className="own-endpoint">
          <p className="muted small">
            Any OpenAI-compatible server: LM Studio, Ollama, OpenRouter, your
            company's gateway. Your browser calls it directly when you run a
            test, so it runs as an AI agent with the same honesty checks.
          </p>
          <label className="field">
            <span>Address</span>
            <input
              value={d.endpoint.url}
              required
              placeholder="https://openrouter.ai/api/v1"
              onChange={(e) => setEndpoint({ url: e.target.value })}
            />
          </label>
          <label className="field">
            <span>
              API key{" "}
              {isLocal(d.endpoint.url)
                ? "(often not needed on this computer)"
                : ""}
            </span>
            <input
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKeyInput(e.target.value)}
            />
            <small className="muted">
              Kept only in this browser. Miskontext's server never sees it.
            </small>
          </label>
          <div className="editor-row">
            <label className="field">
              <span>Model</span>
              {models && models.length > 0 ? (
                <select
                  value={d.endpoint.model}
                  required
                  onChange={(e) => {
                    const m = models.find((x) => x.id === e.target.value);
                    setEndpoint({
                      model: e.target.value,
                      contextWindow: m?.contextWindow ?? null,
                    });
                  }}
                >
                  <option value="">Pick a model</option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id}
                      {m.loaded === false ? " (not loaded: LM Studio loads it first)" : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={d.endpoint.model}
                  required
                  placeholder="e.g. qwen/qwen3-4b"
                  onChange={(e) => setEndpoint({ model: e.target.value })}
                />
              )}
            </label>
            <label className="field">
              <span>Context window (tokens)</span>
              <input
                type="number"
                min={512}
                value={d.endpoint.contextWindow ?? ""}
                placeholder="Unknown"
                onChange={(e) =>
                  setEndpoint({
                    contextWindow: e.target.value
                      ? Number(e.target.value)
                      : null,
                  })
                }
              />
            </label>
          </div>
          <div className="editor-actions">
            <button type="button" className="ghost" onClick={test}>
              Test connection
            </button>
            {testing && (
              <span className="small" role="status">
                {testing}
              </span>
            )}
          </div>
        </div>
      ) : (
        <>
          <label className="toggle">
            <input
              type="checkbox"
              checked={d.strict}
              onChange={(e) => set({ strict: e.target.checked })}
            />
            <span>
              <strong>AI agent mode.</strong> Follows the docs literally, can't
              ask anyone, and counts "the usual way" as missing.
            </span>
          </label>

          <div className="editor-row">
            <label className="field">
              <span>Model</span>
              <select
                value={d.model}
                onChange={(e) =>
                  set({ model: e.target.value as CustomDummy["model"] })
                }
              >
                {MODEL_IDS.map((id) => (
                  <option
                    key={id}
                    value={id}
                    disabled={MODELS[id].ownerOnly && !isOwner}
                  >
                    {MODELS[id].label}
                    {MODELS[id].ownerOnly && !isOwner ? " (owner only)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Thinking</span>
              <select
                value={d.thinking}
                onChange={(e) =>
                  set({ thinking: e.target.value as CustomDummy["thinking"] })
                }
              >
                {THINKING.map((t) => (
                  <option
                    key={t}
                    value={t}
                    disabled={OWNER_ONLY_THINKING.includes(t) && !isOwner}
                  >
                    {THINKING_LABEL[t]}
                    {OWNER_ONLY_THINKING.includes(t) && !isOwner
                      ? " (owner only)"
                      : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="muted small">
            About {formatCents(estimateCostUsd(d.model, d.thinking))} of AI per
            run on a small doc set. You don't pay for it.
          </p>
        </>
      )}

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
