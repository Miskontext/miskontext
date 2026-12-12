import type { Doc } from "../shared/schema.ts";

// Carries a task, docs and dummy picks from another page ("Edit and run again"
// on a run, "Test again" on a saved context) into the setup wizard, which reads
// it once when the home page opens.

export interface SetupDraft {
  task: string;
  docs: Doc[];
  /** Empty means the user's usual picks. */
  dummies: string[];
  /** The saved context the docs belong to, if any. */
  contextId?: string | null;
  contextName?: string | null;
  /** Opened with "Branch": edits go to a new branch of this original, with this name. */
  branch?: { of: string; name: string };
  /** Shown at the top of the wizard, e.g. "Loaded from run #…". */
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
