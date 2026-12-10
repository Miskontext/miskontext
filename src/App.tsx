import { useEffect, useState } from "react";
import { RunScreen } from "./RunScreen.tsx";
import { SetupScreen } from "./SetupScreen.tsx";

const runIdFromUrl = () => new URLSearchParams(location.search).get("run");

export function App() {
  const [runId, setRunId] = useState<string | null>(runIdFromUrl);

  useEffect(() => {
    const onPop = () => setRunId(runIdFromUrl());
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);

  const openRun = (id: string | null) => {
    history.pushState(null, "", id ? `?run=${id}` : location.pathname);
    setRunId(id);
    scrollTo({ top: 0 });
  };

  return (
    <div className="shell">
      <header className="topbar">
        <button className="brand" onClick={() => openRun(null)} aria-label="Miskontext home">
          <span className="target" aria-hidden="true" />
          <span className="wordmark">Miskontext</span>
        </button>
        {runId && (
          <button className="ghost" onClick={() => openRun(null)}>
            New test
          </button>
        )}
      </header>
      <main className="page">
        {runId ? <RunScreen key={runId} id={runId} onOpenRun={openRun} /> : <SetupScreen onStarted={openRun} />}
      </main>
      <footer className="footer">
        Miskontext simulates gaps in your docs with AI dummies. It doesn't measure real people.
      </footer>
    </div>
  );
}
