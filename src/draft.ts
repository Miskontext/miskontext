import { useCallback, useEffect, useRef, useState } from "react";
import { LEVEL_IDS } from "../shared/dummies.ts";
import type { DraftInput, MeView } from "../shared/schema.ts";
import { clearDraftRemote, fetchDraft, saveDraftRemote } from "./api.ts";

// The setup wizard's draft: task, docs and dummy picks. It's saved automatically,
// to this browser right away and, when signed in, to the account shortly after
// the last change, so it follows the user to other devices. The newer copy wins.

const KEY = "mk_draft";
const REMOTE_DELAY_MS = 1200;

export type SaveState = "idle" | "saving" | "saved" | "local" | "error";

interface Stored extends DraftInput {
  updatedAt: string;
}

export const emptyDraft = (dummies: string[] = [...LEVEL_IDS]): DraftInput => ({ task: "", docs: [], dummies });

export function hasContent(d: DraftInput): boolean {
  return d.task.trim().length > 0 || d.docs.some((doc) => doc.content.trim().length > 0);
}

function readLocal(): Stored | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

function writeLocal(d: DraftInput) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...d, updatedAt: new Date().toISOString() }));
  } catch {
    // Storage full or blocked: the account copy (if signed in) still works.
  }
}

/** Forget this browser's copy, e.g. on sign-out so the next person doesn't see it. */
export function forgetLocalDraft() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to do
  }
}

export function useDraft(me: MeView | null) {
  const [draft, setDraftState] = useState<DraftInput>(() => readLocal() ?? emptyDraft());
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const signedIn = !!me?.user;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedFor = useRef<string | null>(null);

  // On sign-in (or page load while signed in), take the account's copy if it's newer.
  useEffect(() => {
    if (!me?.user || loadedFor.current === me.user.email) return;
    loadedFor.current = me.user.email;
    const local = readLocal();
    fetchDraft().then(
      (remote) => {
        if (remote && (!local || remote.updatedAt > local.updatedAt)) {
          setDraftState({ task: remote.task, docs: remote.docs, dummies: remote.dummies });
          writeLocal(remote);
        } else if (!local && !remote && me.settings.dummies?.length) {
          setDraftState((d) => ({ ...d, dummies: me.settings.dummies! }));
        } else if (local && hasContent(local) && (!remote || local.updatedAt > remote.updatedAt)) {
          // Work started before signing in: keep it on the account too.
          void saveDraftRemote(local).catch(() => undefined);
        }
      },
      () => undefined,
    );
  }, [me]);

  useEffect(() => {
    if (!me?.user) loadedFor.current = null;
  }, [me]);

  const current = useRef(draft);
  current.current = draft;

  const setDraft = useCallback(
    (update: DraftInput | ((d: DraftInput) => DraftInput)) => {
      const next = typeof update === "function" ? update(current.current) : update;
      current.current = next;
      setDraftState(next);
      writeLocal(next);
      if (timer.current) clearTimeout(timer.current);
      if (!signedIn) {
        setSaveState("local");
        return;
      }
      setSaveState("saving");
      timer.current = setTimeout(() => {
        saveDraftRemote(next).then(
          () => setSaveState("saved"),
          () => setSaveState("error"),
        );
      }, REMOTE_DELAY_MS);
    },
    [signedIn],
  );

  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    const fresh = emptyDraft(draft.dummies.length ? draft.dummies : undefined);
    setDraftState(fresh);
    forgetLocalDraft();
    setSaveState("idle");
    if (signedIn) void clearDraftRemote().catch(() => undefined);
  }, [draft.dummies, signedIn]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return { draft, setDraft, clear, saveState };
}
