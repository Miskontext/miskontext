import type { Config, Context } from "@netlify/functions";
import { CredentialsSchema, MIN_PASSWORD } from "../../shared/schema.ts";
import { endSession, isJsonRequest, signIn, signUp } from "../lib/auth.ts";

// POST /api/auth/signup | /api/auth/login | /api/auth/logout
export default async (req: Request, context: Context) => {
  if (!isJsonRequest(req)) return Response.json({ error: "Send JSON." }, { status: 415 });
  const action = context.params.action;

  if (action === "logout") {
    return Response.json({ ok: true }, { headers: { "Set-Cookie": await endSession(req) } });
  }
  if (action !== "signup" && action !== "login") return Response.json({ error: "Not found" }, { status: 404 });

  const parsed = CredentialsSchema.safeParse(await req.json().catch(() => undefined));
  if (!parsed.success) {
    const badPassword = parsed.error.issues.some((i) => i.path[0] === "password");
    const error = badPassword ? "Enter your password." : "Enter a valid email address.";
    return Response.json({ error }, { status: 400 });
  }
  const { email, password } = parsed.data;
  if (action === "signup" && password.length < MIN_PASSWORD) {
    return Response.json({ error: `Use a password of at least ${MIN_PASSWORD} characters.` }, { status: 400 });
  }
  const result = action === "signup" ? await signUp(req, email, password) : await signIn(req, email, password);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json(
    { user: { email: result.user.email, role: result.user.role } },
    { headers: { "Set-Cookie": result.cookie } },
  );
};

export const config: Config = {
  path: "/api/auth/:action",
  method: "POST",
  // Slows down password guessing and mass sign-ups.
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
