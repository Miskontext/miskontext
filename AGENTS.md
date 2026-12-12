# AGENTS.md

Instructions for any coding agent working in this repository.

## What this is

**Miskontext** crash-tests a project's context. You give it docs (README, setup guide, wiki pages) and a real first task. AI "dummies" try the task using only those docs. Each step either finds what it needs (✅, with an exact quote) or crashes (💥, with the question a newcomer would have to ask). The result shows how hard, or impossible, the job is for someone being onboarded, or for an AI agent working from the same docs: is it the docs or the model? Users can also test their own model (any OpenAI-compatible address), called from their browser.

It's an entry for **Netlify Unwrapped, Track 2 (work tools)**. The plan and schedule are in [docs/PLAN.md](docs/PLAN.md).

## Hard constraints (the rules of the hackathon)

- **Deadline: Dec 14, 2026, 11:59pm PT.** Judges review the last production deploy before then. **No production deploys after the deadline** until winners are announced (Dec 18), or the entry can be disqualified.
- Must be hosted on **Netlify**, public, and free to use through Dec 31, 2026.
- **Netlify Database must power core features** (runs, live progress, reports, reruns). Don't move storage elsewhere.
- **AI stays cheap.** Two modes on the wizard's last step. People: three levels, all on Nemotron Super with light thinking via Nebius (`NEBIUS_API_KEY`), so only the persona differs. A weaker model makes a worse trainee (it assumes instead of noticing gaps) and a stronger one makes a pickier senior, so don't split levels across models. A full run is about 2¢. AI agents (`agent:<model>` ids): the strict agent persona on Nano, Super and Ultra, all light thinking, so only the model differs; about 3¢ for all three. "Got through" means zero crashes. Claude Haiku via Netlify AI Gateway is wired up (owner-only custom dummies, capped at `GATEWAY_CREDIT_CAP` credits, falls back to Nano) but AI Gateway isn't available on the free Netlify plan. Don't make an expensive model the default.
- **Netlify credits are scarce** (free plan, 300/month, resets the 10th; 0 credits pauses every site on the account). A production deploy costs 15. Batch changes into few production deploys.
- **Accounts are optional.** Judges must reach a full run with zero setup. Signed-in users get run history (runs made in the same browser before signing in are added on sign-in), saved contexts, higher limits and up to 3 custom dummies. The owner (`OWNER_EMAIL`) has no limits and can use owner-only models (Ultra, deep thinking) in custom dummies.
- **Saved contexts** (`contexts` table) are a signed-in user's doc sets, saved only when a run starts: identical docs (whitespace aside) reuse one; different docs are always a different context, and a saved context's docs never change. Changed docs from a context become a **branch** of it (`parent_id`, one level deep, shown under its original on My runs and My contexts): "Branch" in the context modal asks for a name, then the wizard shows a branch note; edits without "Branch" also branch ("Edit N"), and a rerun with answers becomes its "with team answers" branch. Deleting an original keeps its branches as "<original> › <branch>". Anything else gets a name from the docs (max `MAX_CONTEXTS`, 20; past that the run still starts and nothing is saved). Claimed runs become contexts too. Private to their owner: every query filters by `user_id`.
- **Spending guard** (`netlify/lib/config.ts` `LIMITS`): a daily public AI budget (`DAILY_BUDGET_USD`, $1), 10 runs a day per visitor and 25 per account, a 40k character doc limit for visitors (120k signed in). Identical reruns reuse the saved report for free. Never remove these before payments exist.
- Everything in English. No third-party trademarks, characters or logos.

## Commands

```bash
npm install
npm run db:migrate   # apply migrations to the LOCAL database (never automatic locally; needs netlify-cli)
npm run dev          # Vite + Netlify plugin: functions and database locally; AI from .env (see .env.example)
npm run dev:mock     # same, but a heuristic fake AI (netlify/lib/mock.ts): no gateway, no credits
npm run dev:netlify  # alternative: full `netlify dev` (needs netlify-cli installed globally)
npm run typecheck
npm test
npm run build
npm run check        # typecheck + tests + build; run before every commit
```

Real AI needs `NEBIUS_API_KEY` in `.env` locally and in the site's environment variables on Netlify. See `.env.example` for the rest (owner account, limits). `npm run owner:password` prints the owner's password hash; the password itself is never stored or shown.

**Test locally, then production.** Draft deploys (`netlify deploy` without `--prod`) get no database, so every function fails there with `MissingDatabaseConnectionError` (a 502). Behind the team login, the server can't call its own background function (401), so the browser starts the worker instead (`src/api.ts`).

## Layout

```
src/                     React UI (Vite)
  App.tsx                shell, routing (?run=<id>, ?compare=<id>, ?runs, ?contexts, ?dummies; old ?account goes to ?runs), top bar
  HomeScreen.tsx         hero, one-click samples, recent runs, and the button that opens the setup wizard
  SetupWizard.tsx        3 steps: docs (saved-context picker; upload, write, import from a link), task, who tests it
                         (People or AI agents).
                         Opens empty, asks before discarding, saves nothing itself
  suggest.ts             free task suggestions read from the docs' headings (no AI)
  MyStuff.tsx            recent runs strip
  handoff.ts             carries task/docs/dummies/context into the wizard ("Edit and run again", "Test again")
  AuthDialog.tsx         sign in / sign up
  UserMenu.tsx           round account button: email, owner's AI spend, change password, sign out (page links on phones)
  MyRunsScreen.tsx       run history: one collapsible card per context with its branches (closed by default,
                         remembered), colored boxes per task, tick two to compare; usage
  CompareScreen.tsx      every run in one box side by side: crashes per run, answer key across runs, recurring gaps
  SetDiff.tsx            comparing two ticked tasks inside one context: the two tasks, crashes per dummy, docs
  diff.ts                small LCS diff (lines for docs, words for tasks)
  MyContextsScreen.tsx   saved contexts, branches under their original: a card opens one modal with doc tabs, its runs,
                         branches, rename, test again, branch, delete
  MyDummiesScreen.tsx    custom dummies
  CustomDummyEditor.tsx  name, description, level, AI agent mode, model, thinking, cost estimate; or your own model
                         (address, model, context window; key only in this browser; Test connection)
  ownModel.ts            calls a user's own OpenAI-compatible model from the browser: test connection, structured
                         output with fallback and one repair try, context-window check, sends the report back
  RunScreen.tsx          polling, cheapest model that got through, docs-or-model line, own-model lanes, sample
                         answer key, before/after, combined report, answer-and-rerun
  Lane.tsx               one dummy's animated walk through the steps
  report.ts              pure helpers: merge questions, unused docs, team-answers doc
  files.ts               reads uploaded .md/.txt files and .zip archives into docs
  samples/index.ts       Lantern (code, people) and Northwind (support, AI agents) samples with team answers and
                         planted problems (the answer key)
shared/                  code used by both UI and functions
  dummies.ts             levels, legacy dummies, model catalog and prices, custom dummy schema
  schema.ts              zod schemas: input, model output, API views
  verify.ts              honesty layer: unverifiable quotes become crashes; one quote backs at most 2 steps
  compare.ts             same-task matching, lane summaries and recurring-gap grouping for the compare page
netlify/
  functions/runs.mts       POST /api/runs: validate, store, start the worker
  functions/run.mts        GET /api/runs/:id: run + per-dummy status (UI polls it)
  functions/external.mts   GET|POST /api/runs/:id/external/:dummy: own-model lanes (status 'external'): the run
                           owner's browser gets the prompt and posts the report, which gets the usual checks
  functions/run-worker.mts background function: runs dummies, saves reports
  functions/retry.mts      POST /api/runs/:id/retry: requeue failed or stuck dummies
  functions/auth.mts       POST /api/auth/signup|login|logout (rate-limited)
  functions/me.mts         /api/me: account, settings, runs, password, custom dummies, saved contexts, run claiming
  functions/example.mts    GET /api/example: the home page's example (owner's newest finished sample run, reruns first)
  functions/import-link.mts POST /api/import: a GitHub repo (up to 12 docs) or any public page (one doc)
  lib/auth.ts             sessions (HttpOnly cookie, sha256 in DB), sign up/in, owner bootstrap
  lib/passwords.ts        scrypt hashing
  lib/config.ts           dummy id -> stored setup, cache key, spending limits
  lib/github.ts           repo URL parsing and doc ranking
  lib/webpage.ts          public page import: https only, blocks private addresses (also after redirects), HTML to text
  lib/ai.ts               picks the model, gateway cap and fallback, cost, honesty checks
  lib/providers/nebius.ts Nemotron models (JSON schema, one repair retry)
  lib/providers/gateway.ts Claude Haiku through AI Gateway (paid Netlify plans only)
  lib/dummies.ts          persona prompts; bump PROMPT_VERSION when prompts or verify.ts rules change
  lib/db.ts               Netlify Database queries
  lib/contexts.ts         saved contexts: docs fingerprint, default name, branch names
  lib/worker.ts           starts the background worker for a run
  lib/mock.ts             local-only fake AI for MISKONTEXT_MOCK=1
  database/migrations/    SQL migrations, applied automatically on deploy
tests/                   vitest
examples/                freelance-handoff: 5 docs with planted problems + answer key (zip copy in public/samples)
```

## Skills: read before touching these areas

- AI calls: `.agents/skills/netlify-ai-gateway/SKILL.md`
- Database, migrations: `.agents/skills/netlify-database/SKILL.md`
- Functions, routing, background work: `.agents/skills/netlify-functions/SKILL.md`
- Dummy prompts, report schema, verification: `.agents/skills/miskontext-dummies/SKILL.md`
- Deploying and submitting: `.agents/skills/miskontext-ship/SKILL.md`

All `netlify-*` skills come from Netlify's official skill set: the CLI installs them into `.agents/skills` automatically. The three listed above were copied from Netlify's official `netlify/context-and-tools` repo (MIT, see `.agents/skills/NETLIFY-SKILLS-LICENSE`).

## Rules

- **Honesty first.** A ✅ must quote text that really exists in the docs; `shared/verify.ts` enforces this. Never weaken it to make results look better.
- The UI says once, briefly, that this simulates documentation gaps and doesn't measure real people. Keep that line.
- Our AI calls (our keys, hosted models) only in functions, never in the browser. The one exception is a user's own model (custom dummy with an endpoint): the run owner's browser calls it with their key from localStorage (`src/ownModel.ts`), and the server only hands out the prompt and checks the report (`/api/runs/:id/external/:dummy`). Never send that key to our server or store it there. Slow AI work goes in the background worker, never in a synchronous function (60s limit).
- The built site sends a strict Content-Security-Policy (`dist/_headers`, written by `scripts/security-headers.mjs` in the deploy build only: `npm run build:deploy`) because the page holds users' keys. No inline scripts and no third-party scripts. The local dev server applies `dist/_headers` live and hot reload needs an inline script, so plain `npm run build` doesn't write it; after a deploy, restart the dev server (it deletes the file at start).
- Model output is validated against the zod schema in `shared/schema.ts`. Keep that schema free of min/max/regex constraints so structured outputs stay compatible; put rules in `verify.ts` instead.
- Never edit, rename or delete an applied migration. Add a new one with `netlify database migrations new -d "<purpose>"`.
- Each run is up to 6 AI calls. Keep the rate limits and the spending guard on `POST /api/runs`.
- Every state-changing endpoint requires a JSON body (blocks cross-site form posts). Owner-only models are enforced on the server, both when saving a custom dummy and when running it.
- Polish goes into the run and report screens. Don't add infrastructure the demo doesn't show.

## Git

- Commits are authored by the repository owner only.
- **Do not add AI co-author trailers** (`Co-Authored-By: ...`) or "generated with" lines to commits, PR descriptions or code comments.
- Run `npm run check` before committing.
