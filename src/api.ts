import type { CustomDummy, SavedCustomDummy } from "../shared/dummies.ts";
import type { CompareView, ContextSummary, CreateRunInput, Doc, MeView, RunSummary, RunView, SavedContext, Settings } from "../shared/schema.ts";

async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? (init?.body === undefined ? "GET" : "POST"),
    headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    credentials: "same-origin",
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    if (res.status === 429 && !data.error) throw new Error("Too many requests at once. Wait a minute and try again.");
    throw new Error(data.error ?? `Something went wrong (HTTP ${res.status}). Try again.`);
  }
  return data;
}

// ---------- Runs ----------

export async function createRun(input: CreateRunInput): Promise<string> {
  const data = await call<{ id?: string; warning?: string }>("/api/runs", {
    body: { ...input, browserToken: browserToken() ?? undefined },
  });
  if (!data.id) throw new Error("Couldn't start the crash test.");
  // The server couldn't start the worker (e.g. the site is behind a login the
  // server can't pass), so start it from here. The worker only claims queued
  // dummies, so a duplicate start costs nothing.
  if (data.warning) void startWorker(data.id);
  rememberRun(data.id);
  return data.id;
}

// Runs started in this browser, so they can be added to the account on sign-in.
// The random token proves to the server that this browser started them.
const LOCAL_RUNS = "mk_recent_runs";
const TOKEN = "mk_browser_token";
function browserToken(): string | null {
  try {
    let t = localStorage.getItem(TOKEN);
    if (!t) {
      const bytes = crypto.getRandomValues(new Uint8Array(24));
      t = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      localStorage.setItem(TOKEN, t);
    }
    return t;
  } catch {
    return null;
  }
}
function rememberRun(id: string) {
  try {
    const ids = JSON.parse(localStorage.getItem(LOCAL_RUNS) ?? "[]") as string[];
    localStorage.setItem(LOCAL_RUNS, JSON.stringify([id, ...ids.filter((x) => x !== id)].slice(0, 20)));
  } catch {
    // Storage blocked: nothing to remember.
  }
}

/** Adds this browser's earlier anonymous runs to the signed-in account. */
export async function claimLocalRuns(): Promise<number> {
  let ids: string[] = [];
  try {
    ids = JSON.parse(localStorage.getItem(LOCAL_RUNS) ?? "[]") as string[];
  } catch {
    return 0;
  }
  const token = browserToken();
  if (ids.length === 0 || !token) return 0;
  const { claimed } = await call<{ claimed: number }>("/api/me/claim", { body: { runIds: ids, browserToken: token } });
  localStorage.removeItem(LOCAL_RUNS);
  return claimed;
}

function startWorker(runId: string) {
  return fetch("/api/run-worker", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ runId }),
    credentials: "same-origin",
  }).catch(() => undefined);
}

export async function retryRun(id: string): Promise<number> {
  const data = await call<{ retried?: number; warning?: string }>(`/api/runs/${id}/retry`, { body: {} });
  if (data.warning) void startWorker(id);
  return data.retried ?? 0;
}

export async function fetchRun(id: string): Promise<RunView> {
  const res = await fetch(`/api/runs/${id}`);
  if (!res.ok) throw new Error(res.status === 404 ? "This run doesn't exist." : "Couldn't load the run.");
  return (await res.json()) as RunView;
}

/** A GitHub repo link gives its most useful docs; any other public page gives one doc. */
export async function importLink(url: string): Promise<{ docs: Doc[]; source: string; found: number }> {
  return call("/api/import", { body: { url } });
}

// ---------- Account ----------

export const fetchMe = () => call<MeView>("/api/me");

export const signUp = (email: string, password: string) => call("/api/auth/signup", { body: { email, password } });
export const signIn = (email: string, password: string) => call("/api/auth/login", { body: { email, password } });
export const signOut = () => call("/api/auth/logout", { body: {} });

export const fetchMyRuns = async () => (await call<{ runs: RunSummary[] }>("/api/me/runs")).runs;
export const fetchComparison = (runId: string) => call<CompareView>(`/api/me/compare/${runId}`);
export const saveSettings = (settings: Settings) => call("/api/me/settings", { method: "PUT", body: settings });
export const changePassword = (current: string, next: string) => call("/api/me/password", { body: { current, next } });

export const createCustomDummy = async (d: CustomDummy) =>
  (await call<{ dummy: SavedCustomDummy }>("/api/me/dummies", { body: d })).dummy;
export const updateCustomDummy = async (id: string, d: CustomDummy) =>
  (await call<{ dummy: SavedCustomDummy }>(`/api/me/dummies/${id}`, { method: "PUT", body: d })).dummy;
export const deleteCustomDummy = (id: string) => call(`/api/me/dummies/${id}`, { method: "DELETE" });

export const fetchContexts = async () => (await call<{ contexts: ContextSummary[] }>("/api/me/contexts")).contexts;
export const fetchContext = async (id: string) => (await call<{ context: SavedContext }>(`/api/me/contexts/${id}`)).context;
export const renameContext = (id: string, name: string) => call(`/api/me/contexts/${id}`, { method: "PUT", body: { name } });
export const deleteContext = (id: string) => call(`/api/me/contexts/${id}`, { method: "DELETE" });

export async function fetchExampleRunId(): Promise<string | null> {
  try {
    return (await call<{ id: string | null }>("/api/example")).id;
  } catch {
    return null;
  }
}
