// Starts the background worker for a run. On Netlify, background functions
// answer 202 at once and keep running for up to 15 minutes. The local dev
// server instead holds the request open until the whole run is done, which can
// outlast the request that started it, so stop waiting after a few seconds and
// treat "still running" as started.
const START_WAIT_MS = 4000;

export async function startWorker(requestUrl: string, runId: string): Promise<boolean> {
  const start = fetch(new URL("/api/run-worker", requestUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ runId }),
  }).then(
    (res) => {
      if (!res.ok) console.error(`[worker] start failed for ${runId}: HTTP ${res.status}`);
      return res.ok;
    },
    (error) => {
      console.error(`[worker] start failed for ${runId}:`, error);
      return false;
    },
  );
  const stillRunning = new Promise<boolean>((resolve) => setTimeout(() => resolve(true), START_WAIT_MS));
  return Promise.race([start, stillRunning]);
}
