import { useCallback, useEffect, useState } from "react";
import type { MeView } from "../shared/schema.ts";
import { AccountScreen } from "./AccountScreen.tsx";
import { claimLocalRuns, fetchMe, signOut } from "./api.ts";
import { forgetLocalDraft } from "./draft.ts";
import { sendToSetup, type SetupDraft } from "./handoff.ts";
import { AuthDialog } from "./AuthDialog.tsx";
import { RunScreen } from "./RunScreen.tsx";
import { HomeScreen } from "./HomeScreen.tsx";

type Route = { kind: "setup" } | { kind: "run"; id: string } | { kind: "account" };

function routeFromUrl(): Route {
  const q = new URLSearchParams(location.search);
  const run = q.get("run");
  if (run) return { kind: "run", id: run };
  if (q.has("account")) return { kind: "account" };
  return { kind: "setup" };
}

export function App() {
  const [route, setRoute] = useState<Route>(routeFromUrl);
  const [me, setMe] = useState<MeView | null>(null);
  const [authOpen, setAuthOpen] = useState(false);

  const refreshMe = useCallback(() => {
    fetchMe().then(setMe, () => undefined);
  }, []);

  useEffect(() => {
    refreshMe();
    const onPop = () => setRoute(routeFromUrl());
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, [refreshMe]);

  const go = (next: Route) => {
    const url = next.kind === "run" ? `?run=${next.id}` : next.kind === "account" ? "?account" : location.pathname;
    history.pushState(null, "", url);
    setRoute(next);
    scrollTo({ top: 0 });
  };
  const openRun = (id: string | null) => go(id ? { kind: "run", id } : { kind: "setup" });
  const openSetupWith = (draft: SetupDraft) => {
    sendToSetup(draft);
    go({ kind: "setup" });
  };

  const doSignOut = async () => {
    await signOut().catch(() => undefined);
    // The draft lives on the account; don't leave a copy for the next person on this browser.
    forgetLocalDraft();
    refreshMe();
    if (route.kind === "account") go({ kind: "setup" });
  };

  return (
    <div className="shell">
      <header className="topbar">
        <button className="brand" onClick={() => openRun(null)} aria-label="Miskontext home">
          <span className="target" aria-hidden="true" />
          <span className="wordmark">Miskontext</span>
        </button>
        <nav className="topnav">
          {route.kind !== "setup" && (
            <button className="ghost new-test" onClick={() => openRun(null)}>
              New test
            </button>
          )}
          {me?.user ? (
            <>
              <button className="ghost" onClick={() => go({ kind: "account" })} title={me.user.email}>
                {me.user.role === "owner" ? "⭐ " : ""}My runs
              </button>
              <button className="link small topnav-out" onClick={() => void doSignOut()}>
                Sign out
              </button>
            </>
          ) : (
            me && (
              <button className="ghost" onClick={() => setAuthOpen(true)}>
                Sign in
              </button>
            )
          )}
        </nav>
      </header>
      <main className="page">
        {route.kind === "run" ? (
          <RunScreen
            key={route.id}
            id={route.id}
            onOpenRun={openRun}
            onUseSetup={openSetupWith}
            isOwner={me?.user?.role === "owner"}
          />
        ) : route.kind === "account" ? (
          me ? (
            <AccountScreen me={me} onChanged={refreshMe} onOpenRun={openRun} />
          ) : (
            <p className="muted">Loading…</p>
          )
        ) : (
          <HomeScreen
            me={me}
            onStarted={(id) => {
              openRun(id);
              refreshMe();
            }}
            onSignIn={() => setAuthOpen(true)}
            onAccount={() => go({ kind: "account" })}
          />
        )}
      </main>
      <footer className="footer">
        Miskontext simulates gaps in your docs with AI dummies. It doesn't measure real people.
      </footer>
      <AuthDialog
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onDone={() => {
          setAuthOpen(false);
          // Runs made in this browser before signing in now belong to the account.
          claimLocalRuns()
            .catch(() => 0)
            .finally(refreshMe);
        }}
      />
    </div>
  );
}
