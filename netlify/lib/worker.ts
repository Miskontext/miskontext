// Starts the background worker for a run. Background functions answer 202 at
// once and keep running for up to 15 minutes.
export async function startWorker(requestUrl: string, runId: string): Promise<boolean> {
  const res = await fetch(new URL("/api/run-worker", requestUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ runId }),
  });
  return res.ok;
}
