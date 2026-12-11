import type { Config, Context } from "@netlify/functions";
import { randomBytes } from "node:crypto";
import { CustomDummySchema, MAX_CUSTOM_DUMMIES, MODELS, OWNER_ONLY_THINKING } from "../../shared/dummies.ts";
import {
  ChangePasswordSchema,
  ClaimRunsSchema,
  SettingsSchema,
  MAX_CONTEXTS,
  RenameContextSchema,
  type MeView,
} from "../../shared/schema.ts";
import { changePassword, getUser, isJsonRequest } from "../lib/auth.ts";
import { LIMITS, claimHash, creditPeriodStart, visitorHash } from "../lib/config.ts";
import { contextName, docsFingerprint, legacyDocsFingerprint } from "../lib/contexts.ts";
import {
  claimRuns,
  deleteCustomDummy,
  deleteContext,
  getComparison,
  getContext,
  listContexts,
  renameContext,
  saveContextForRun,
  setRunContext,
  gatewaySpendSince,
  getSettings,
  listCustomDummies,
  listUserRuns,
  publicCostToday,
  runsToday,
  saveCustomDummy,
  saveSettings,
  userUsageSince,
} from "../lib/db.ts";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// GET  /api/me                   who is signed in, their settings, custom dummies and limits
// GET  /api/me/runs              their recent runs
// PUT  /api/me/settings          save settings
// POST /api/me/password          change password
// POST /api/me/dummies           create a custom dummy
// PUT  /api/me/dummies/:id       update one
// DELETE /api/me/dummies/:id     delete one
// GET  /api/me/contexts          saved contexts (doc sets), newest first
// GET|PUT|DELETE /api/me/contexts/:id  one context's docs | rename | delete
// GET  /api/me/compare/:runId   their runs with the same docs and task as this one
// POST /api/me/claim             add runs this browser made before signing in (and save their contexts)
export default async (req: Request, context: Context) => {
  const user = await getUser(req);
  const section = context.params.section ?? "";
  const itemId = context.params.id;

  if (req.method === "GET" && section === "") {
    const isOwner = user?.role === "owner";
    const visitor = visitorHash(context.ip);
    const [settings, customDummies, used, spentToday] = await Promise.all([
      user ? getSettings(user.id) : Promise.resolve({}),
      user ? listCustomDummies(user.id) : Promise.resolve([]),
      user ? runsToday({ userId: user.id }) : visitor ? runsToday({ visitorHash: visitor }) : Promise.resolve(0),
      publicCostToday(),
    ]);
    const tier = isOwner ? "owner" : user ? "user" : "visitor";
    const view: MeView = {
      user: user ? { email: user.email, role: user.role } : null,
      settings,
      customDummies,
      limits: {
        runsLeftToday: isOwner ? null : Math.max(0, LIMITS.runsPerDay[user ? "user" : "visitor"] - used),
        maxDocChars: LIMITS.maxDocChars[tier],
        budgetOpen: isOwner || spentToday < LIMITS.dailyBudgetUsd(),
      },
      usage: null,
      site: null,
    };
    if (user) {
      const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
      const u = await userUsageSince(user.id, monthStart);
      view.usage = { runsThisMonth: u.runs, costThisMonthUsd: u.costUsd };
    }
    if (isOwner) {
      view.site = {
        publicCostTodayUsd: spentToday,
        dailyBudgetUsd: LIMITS.dailyBudgetUsd(),
        gatewayCreditsThisPeriod: (await gatewaySpendSince(creditPeriodStart())) * LIMITS.creditsPerUsd,
        gatewayCreditCap: LIMITS.gatewayCreditCap(),
      };
    }
    return json(view);
  }

  if (!user) return json({ error: "Sign in first." }, 401);
  // DELETE needs a CORS preflight cross-site, so only bodies need the JSON check.
  if ((req.method === "POST" || req.method === "PUT") && !isJsonRequest(req)) return json({ error: "Send JSON." }, 415);
  const body = req.method === "GET" || req.method === "DELETE" ? undefined : await req.json().catch(() => undefined);

  if (req.method === "GET" && section === "runs") return json({ runs: await listUserRuns(user.id) });

  if (req.method === "GET" && section === "compare") {
    if (!itemId || !/^[a-f0-9]{12}$/.test(itemId)) return json({ error: "Not found" }, 404);
    const view = await getComparison(user.id, itemId);
    return view ? json(view) : json({ error: "Not found" }, 404);
  }

  if (section === "contexts") {
    if (req.method === "GET" && !itemId) return json({ contexts: await listContexts(user.id) });
    if (!itemId || !/^[a-f0-9]{12}$/.test(itemId)) return json({ error: "Not found" }, 404);
    if (req.method === "GET") {
      const ctx = await getContext(user.id, itemId);
      return ctx ? json({ context: ctx }) : json({ error: "Not found" }, 404);
    }
    if (req.method === "PUT") {
      const parsed = RenameContextSchema.safeParse(body);
      if (!parsed.success) return json({ error: "Give it a name (up to 80 characters)." }, 400);
      return (await renameContext(user.id, itemId, parsed.data.name)) ? json({ ok: true }) : json({ error: "Not found" }, 404);
    }
    if (req.method === "DELETE") {
      return (await deleteContext(user.id, itemId)) ? json({ ok: true }) : json({ error: "Not found" }, 404);
    }
  }

  if (req.method === "POST" && section === "claim") {
    const parsed = ClaimRunsSchema.safeParse(body);
    if (!parsed.success) return json({ claimed: 0 });
    const claimed = await claimRuns(user.id, parsed.data.runIds, claimHash(parsed.data.browserToken)!);
    // The docs of those runs become saved contexts, like runs made while signed in.
    for (const run of claimed) {
      const contextId = await saveContextForRun(user.id, run.docs, {
        name: contextName(run.docs),
        fingerprint: docsFingerprint(run.docs),
        legacyFingerprint: legacyDocsFingerprint(run.docs),
        newId: randomBytes(6).toString("hex"),
        max: MAX_CONTEXTS,
      });
      if (contextId) await setRunContext(run.id, contextId);
    }
    return json({ claimed: claimed.length });
  }

  if (req.method === "PUT" && section === "settings") {
    const parsed = SettingsSchema.safeParse(body);
    if (!parsed.success) return json({ error: "Invalid settings." }, 400);
    await saveSettings(user.id, parsed.data);
    return json({ ok: true });
  }

  if (req.method === "POST" && section === "password") {
    const parsed = ChangePasswordSchema.safeParse(body);
    if (!parsed.success) return json({ error: "Use a new password of at least 10 characters." }, 400);
    const ok = await changePassword(user, parsed.data.current, parsed.data.next);
    return ok ? json({ ok: true }) : json({ error: "Your current password is wrong." }, 400);
  }

  if (section === "dummies") {
    if (req.method === "DELETE" && itemId) {
      return (await deleteCustomDummy(user.id, itemId)) ? json({ ok: true }) : json({ error: "Not found" }, 404);
    }
    if (req.method === "POST" || (req.method === "PUT" && itemId)) {
      const parsed = CustomDummySchema.safeParse(body);
      if (!parsed.success) return json({ error: "Check the custom dummy's fields.", issues: parsed.error.issues }, 400);
      if (user.role !== "owner" && (MODELS[parsed.data.model].ownerOnly || OWNER_ONLY_THINKING.includes(parsed.data.thinking))) {
        return json({ error: "That model or thinking level isn't available on your account yet." }, 403);
      }
      const existing = await listCustomDummies(user.id);
      if (req.method === "POST" && existing.length >= MAX_CUSTOM_DUMMIES) {
        return json({ error: `You can keep up to ${MAX_CUSTOM_DUMMIES} custom dummies.` }, 400);
      }
      if (req.method === "PUT" && !existing.some((d) => d.id === itemId)) return json({ error: "Not found" }, 404);
      const id = req.method === "PUT" && itemId ? itemId : randomBytes(6).toString("hex");
      await saveCustomDummy(user.id, id, parsed.data);
      return json({ dummy: { ...parsed.data, id } }, req.method === "POST" ? 201 : 200);
    }
  }

  return json({ error: "Not found" }, 404);
};

export const config: Config = {
  path: ["/api/me", "/api/me/:section", "/api/me/:section/:id"],
  method: ["GET", "POST", "PUT", "DELETE"],
};
