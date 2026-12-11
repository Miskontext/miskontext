import { createHash, randomBytes } from "node:crypto";
import type { UserView } from "../../shared/schema.ts";
import { db } from "./db.ts";
import { dummyPasswordHash, hashPassword, verifyPassword } from "./passwords.ts";

// Email + password accounts. Anyone can sign up; the owner account
// (OWNER_EMAIL, default martelaxe@gmail.com) is created on its first sign-in
// from OWNER_PASSWORD_HASH, which the owner generates with `npm run owner:password`.
// After that the password lives in the database and can be changed in the app.

const COOKIE = "mk_session";
const SESSION_DAYS = 30;

export interface User extends UserView {
  id: string;
}

export const ownerEmail = () => (process.env.OWNER_EMAIL ?? "martelaxe@gmail.com").trim().toLowerCase();

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const newId = () => randomBytes(6).toString("hex");

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

function cookieHeader(req: Request, value: string, maxAgeSeconds: number): string {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export async function getUser(req: Request): Promise<User | null> {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const [row] = await db.sql<{ id: string; email: string; role: string }>`
    SELECT u.id, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${sha256(token)} AND s.expires_at > NOW()`;
  return row ? { id: row.id, email: row.email, role: row.role === "owner" ? "owner" : "user" } : null;
}

/** Starts a session and returns the Set-Cookie header value. */
async function startSession(req: Request, userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.sql`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${sha256(token)}, ${userId}, NOW() + (${SESSION_DAYS} * INTERVAL '1 day'))`;
  // Opportunistic cleanup of expired sessions.
  await db.sql`DELETE FROM sessions WHERE expires_at < NOW()`;
  return cookieHeader(req, token, SESSION_DAYS * 24 * 60 * 60);
}

export async function endSession(req: Request): Promise<string> {
  const token = readCookie(req, COOKIE);
  if (token) await db.sql`DELETE FROM sessions WHERE token_hash = ${sha256(token)}`;
  return cookieHeader(req, "", 0);
}

export type AuthResult = { ok: true; user: User; cookie: string } | { ok: false; status: number; error: string };

export async function signUp(req: Request, email: string, password: string): Promise<AuthResult> {
  if (email === ownerEmail()) {
    return { ok: false, status: 400, error: "That email is reserved. Sign in instead." };
  }
  const hash = await hashPassword(password);
  const id = newId();
  const rows = await db.sql<{ id: string }>`
    INSERT INTO users (id, email, password_hash) VALUES (${id}, ${email}, ${hash})
    ON CONFLICT (email) DO NOTHING RETURNING id`;
  if (rows.length === 0) return { ok: false, status: 409, error: "An account with that email already exists." };
  return { ok: true, user: { id, email, role: "user" }, cookie: await startSession(req, id) };
}

export async function signIn(req: Request, email: string, password: string): Promise<AuthResult> {
  const fail: AuthResult = { ok: false, status: 401, error: "Wrong email or password." };
  const [row] = await db.sql<{ id: string; password_hash: string; role: string }>`
    SELECT id, password_hash, role FROM users WHERE email = ${email}`;

  if (!row) {
    // The owner account is created on its first successful sign-in.
    const ownerHash = process.env.OWNER_PASSWORD_HASH;
    if (email === ownerEmail() && ownerHash && (await verifyPassword(password, ownerHash))) {
      const id = newId();
      await db.sql`
        INSERT INTO users (id, email, password_hash, role) VALUES (${id}, ${email}, ${ownerHash}, 'owner')
        ON CONFLICT (email) DO NOTHING`;
      const [owner] = await db.sql<{ id: string }>`SELECT id FROM users WHERE email = ${email}`;
      if (!owner) return fail;
      return { ok: true, user: { id: owner.id, email, role: "owner" }, cookie: await startSession(req, owner.id) };
    }
    await verifyPassword(password, await dummyPasswordHash());
    return fail;
  }

  if (!(await verifyPassword(password, row.password_hash))) return fail;
  const role = row.role === "owner" ? "owner" : "user";
  return { ok: true, user: { id: row.id, email, role }, cookie: await startSession(req, row.id) };
}

export async function changePassword(user: User, current: string, next: string): Promise<boolean> {
  const [row] = await db.sql<{ password_hash: string }>`SELECT password_hash FROM users WHERE id = ${user.id}`;
  if (!row || !(await verifyPassword(current, row.password_hash))) return false;
  await db.sql`UPDATE users SET password_hash = ${await hashPassword(next)} WHERE id = ${user.id}`;
  return true;
}

/** Rejects cross-site form posts: every state-changing call must send JSON. */
export function isJsonRequest(req: Request): boolean {
  return (req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json");
}
