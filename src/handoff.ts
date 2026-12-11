import type { Doc } from "../shared/schema.ts";

// Carries a task + docs + dummy picks from another screen (a run, a saved setup)
// into the setup form, which reads it once when it opens.

export interface SetupDraft {
  task: string;
  docs: Doc[];
  dummies: string[];
  /** Shown above the form, e.g. "Loaded from your run of Dec 11". */
  note?: string;
}

const KEY = "mk_setup_draft";

export function sendToSetup(draft: SetupDraft) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Storage blocked: the form just opens empty.
  }
}

export function takeSetupDraft(): SetupDraft | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return raw ? (JSON.parse(raw) as SetupDraft) : null;
  } catch {
    return null;
  }
}
