import { useEffect, useRef, useState, type FormEvent } from "react";
import type { MeView } from "../shared/schema.ts";
import { changePassword } from "./api.ts";

export type Section = "runs" | "contexts" | "dummies";

export const SECTIONS: { id: Section; label: string }[] = [
  { id: "runs", label: "My runs" },
  { id: "contexts", label: "My contexts" },
  { id: "dummies", label: "My dummies" },
];

const usd = (n: number) => `$${n.toFixed(2)}`;

/** The round button in the corner: email, password, sign out (and the page links on phones). */
export function UserMenu({
  me,
  current,
  onNavigate,
  onSignOut,
}: {
  me: MeView;
  current: Section | null;
  onNavigate: (s: Section) => void;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const email = me.user?.email ?? "";

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  return (
    <div className="user-menu" ref={box}>
      <button
        className="avatar"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Account: ${email}`}
        title={email}
        onClick={() => setOpen((o) => !o)}
      >
        {email.charAt(0).toUpperCase() || "?"}
      </button>
      {open && (
        <div className="menu-box">
          <p className="menu-email">{email}</p>
          {me.site && (
            <p className="menu-spend">
              AI spend today: {usd(me.site.publicCostTodayUsd)} of {usd(me.site.dailyBudgetUsd)}
            </p>
          )}
          <div className="menu-sections">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                className={`menu-item ${current === s.id ? "is-on" : ""}`}
                onClick={pick(() => onNavigate(s.id))}
              >
                {s.label}
              </button>
            ))}
          </div>
          <button className="menu-item" onClick={pick(() => setPasswordOpen(true))}>
            Change password
          </button>
          <button className="menu-item" onClick={pick(onSignOut)}>
            Sign out
          </button>
        </div>
      )}
      <PasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </div>
  );
}

function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setMsg(null);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await changePassword(current, next);
      setMsg({ ok: true, text: "Password changed." });
      setCurrent("");
      setNext("");
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't change it." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} className="dialog" onClose={onClose} aria-labelledby="pw-title">
      <form className="dialog-body" onSubmit={submit}>
        <div className="dialog-head">
          <h2 id="pw-title">Change password</h2>
          <button type="button" className="icon" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <label className="field">
          <span>Current password</span>
          <input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </label>
        <label className="field">
          <span>New password</span>
          <input type="password" autoComplete="new-password" required minLength={10} value={next} onChange={(e) => setNext(e.target.value)} />
          <small className="muted">At least 10 characters.</small>
        </label>
        {msg && (
          <p className={msg.ok ? "ok" : "error"} role="status">
            {msg.text}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Saving…" : "Change password"}
        </button>
      </form>
    </dialog>
  );
}
