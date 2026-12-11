import { useCallback, useEffect, useState } from "react";
import type { MeView } from "../shared/schema.ts";
import { claimLocalRuns, fetchMe, signOut } from "./api.ts";
import { sendToSetup, type SetupDraft } from "./handoff.ts";
import { AuthDialog } from "./AuthDialog.tsx";
import { CompareScreen } from "./CompareScreen.tsx";
import { HomeScreen } from "./HomeScreen.tsx";
import { MyContextsScreen } from "./MyContextsScreen.tsx";
import { MyDummiesScreen } from "./MyDummiesScreen.tsx";
import { MyRunsScreen } from "./MyRunsScreen.tsx";
import { RunScreen } from "./RunScreen.tsx";
import { SECTIONS, UserMenu, type Section } from "./UserMenu.tsx";

type Route = { kind: "home" } | { kind: "run"; id: string } | { kind: "compare"; id: string } | { kind: Section };

function routeFromUrl(): Route {
  const q = new URLSearchParams(location.search);
  const run = q.get("run");
  if (run) return { kind: "run", id: run };
  const compare = q.get("compare");
  if (compare) return { kind: "compare", id: compare };
  for (const s of SECTIONS) if (q.has(s.id)) return { kind: s.id };
  if (q.has("account")) return { kind: "runs" };
  return { kind: "home" };
}

const urlFor = (r: Route) =>
  r.kind === "run" ? `?run=${r.id}` : r.kind === "compare" ? `?compare=${r.id}` : r.kind === "home" ? location.pathname : `?${r.kind}`;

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
    history.pushState(null, "", urlFor(next));
    setRoute(next);
    scrollTo({ top: 0 });
  };
  const openRun = (id: string | null) => go(id ? { kind: "run", id } : { kind: "home" });
  const openCompare = (id: string) => go({ kind: "compare", id });
  const openSetupWith = (draft: SetupDraft) => {
    sendToSetup(draft);
    go({ kind: "home" });
  };

  const doSignOut = async () => {
    await signOut().catch(() => undefined);
    refreshMe();
    if (route.kind !== "run") go({ kind: "home" });
  };

  const section = route.kind === "runs" || route.kind === "contexts" || route.kind === "dummies" ? route.kind : null;

  // The compare page belongs to My runs in the nav.
  const navSection = route.kind === "compare" ? "runs" : section;

  const page = () => {
    if (route.kind === "compare") {
      return <CompareScreen key={route.id} runId={route.id} onOpenRun={openRun} onBack={() => go({ kind: "runs" })} />;
    }
    if (route.kind === "run") {
      return <RunScreen key={route.id} id={route.id} onOpenRun={openRun} onUseSetup={openSetupWith} onCompare={openCompare} />;
    }
    if (section) {
      if (!me) return <p className="muted">Loading…</p>;
      if (!me.user) {
        return (
          <div className="account">
            <p className="muted">Sign in to see your runs, contexts and dummies.</p>
            <button className="primary" onClick={() => setAuthOpen(true)}>
              Sign in
            </button>
          </div>
        );
      }
      if (section === "runs") return <MyRunsScreen me={me} onOpenRun={openRun} onCompare={openCompare} />;
      if (section === "contexts") return <MyContextsScreen onUseSetup={openSetupWith} onOpenRun={openRun} />;
      return <MyDummiesScreen me={me} onChanged={refreshMe} />;
    }
    return (
      <HomeScreen
        me={me}
        onStarted={(id) => {
          openRun(id);
          refreshMe();
        }}
        onSignIn={() => setAuthOpen(true)}
        onAccount={() => go({ kind: "runs" })}
      />
    );
  };

  return (
    <div className="shell">
      <header className="topbar">
        <button className="brand" onClick={() => openRun(null)} aria-label="Miskontext home">
          <span className="target" aria-hidden="true" />
          <span className="wordmark">Miskontext</span>
        </button>
        <nav className="topnav" aria-label="Main">
          {me?.user ? (
            <>
              <div className="nav-links">
                {SECTIONS.map((s) => (
                  <button
                    key={s.id}
                    className={`nav-link ${navSection === s.id ? "is-on" : ""}`}
                    aria-current={navSection === s.id ? "page" : undefined}
                    onClick={() => go({ kind: s.id })}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <UserMenu me={me} current={section} onNavigate={(s) => go({ kind: s })} onSignOut={() => void doSignOut()} />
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
      <main className="page">{page()}</main>
      <footer className="footer">
        Miskontext simulates gaps in your docs with AI dummies. It doesn't measure real people.
      </footer>
      <AuthDialog
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onDone={() => {
          setAuthOpen(false);
          // Runs made in this browser before signing in now belong to the account (and save their contexts).
          claimLocalRuns()
            .catch(() => 0)
            .finally(refreshMe);
        }}
      />
    </div>
  );
}
