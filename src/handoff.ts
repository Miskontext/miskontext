import type { Doc } from "../shared/schema.ts";

// Carries a task + docs + dummy picks from a run ("Edit and run again")
// into the setup wizard, which reads it once when the home page opens.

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
