import type { CreateRunInput, RunView } from "../shared/schema.ts";

export async function createRun(input: CreateRunInput): Promise<string> {
  const res = await fetch("/api/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (res.status === 429) throw new Error("Too many runs at once. Wait a minute and try again.");
  const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!res.ok || !data.id) throw new Error(data.error ?? "Couldn't start the crash test.");
  return data.id;
}

export async function retryRun(id: string): Promise<number> {
  const res = await fetch(`/api/runs/${id}/retry`, { method: "POST" });
  if (res.status === 429) throw new Error("Too many retries at once. Wait a minute and try again.");
  const data = (await res.json().catch(() => ({}))) as { retried?: number; error?: string };
  if (!res.ok) throw new Error(data.error ?? "Couldn't retry the dummies.");
  return data.retried ?? 0;
}

export async function fetchRun(id: string): Promise<RunView> {
  const res = await fetch(`/api/runs/${id}`);
  if (!res.ok) throw new Error(res.status === 404 ? "This run doesn't exist." : "Couldn't load the run.");
  return (await res.json()) as RunView;
}
