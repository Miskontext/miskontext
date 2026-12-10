# AGENTS.md

Instructions for any coding agent working in this repository.

## What this is

**Miskontext** crash-tests a project's context. You give it docs (README, setup guide, wiki pages) and a real first task. AI "dummies" try the task using only those docs. Each step either finds what it needs (✅, with an exact quote) or crashes (💥, with the question a newcomer would have to ask). The result shows how hard, or impossible, the job is for someone being onboarded.

It's an entry for **Netlify Unwrapped, Track 2 (work tools)**. The plan and schedule are in [docs/PLAN.md](docs/PLAN.md).

## Hard constraints (the rules of the hackathon)

- **Deadline: Dec 14, 2026, 11:59pm PT.** Judges review the last production deploy before then. **No production deploys after the deadline** until winners are announced (Dec 18), or the entry can be disqualified.
- Must be hosted on **Netlify**, public, and free to use through Dec 31, 2026.
- **Netlify Database must power core features** (runs, live progress, reports, reruns). Don't move storage elsewhere.
- **AI stays cheap:** Nemotron on Nebius (`NEBIUS_API_KEY`, about a cent a run) or on NVIDIA's free API (`NVIDIA_API_KEY`). Claude through Netlify AI Gateway is an opt-in (`MISKONTEXT_PROVIDER=gateway`) because it costs much more. Don't make an expensive provider the default.
- No logins or accounts. Judges must reach a full run with zero setup.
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

Real AI needs `NEBIUS_API_KEY` (or `NVIDIA_API_KEY`) in `.env` locally and in the site's environment variables on Netlify (Functions scope, secret).

## Layout

```
src/                     React UI (Vite)
  App.tsx                shell and routing (?run=<id>)
  SetupScreen.tsx        samples, task, docs (paste or upload), dummy picker
  RunScreen.tsx          polling, before/after, combined report, answer-and-rerun
  Lane.tsx               one dummy's animated walk through the steps
  report.ts              pure helpers: merge questions, unused docs, team-answers doc
  files.ts               reads uploaded .md/.txt files and .zip archives into docs
  samples/index.ts       Lantern (code) and Northwind (support) samples with team answers
shared/                  code used by both UI and functions
  dummies.ts             public dummy roster (ids, labels)
  schema.ts              zod schemas: input, model output, API views
  verify.ts              honesty layer: unverifiable quotes become crashes
netlify/
  functions/runs.mts       POST /api/runs: validate, store, start the worker
  functions/run.mts        GET /api/runs/:id: run + per-dummy status (UI polls it)
  functions/run-worker.mts background function: runs dummies, saves reports
  functions/retry.mts      POST /api/runs/:id/retry: requeue failed or stuck dummies
  lib/ai.ts               picks the provider and runs the honesty checks
  lib/providers/openai-compatible.ts Nemotron on Nebius or NVIDIA (JSON schema, one repair retry)
  lib/providers/gateway.ts opt-in Claude through AI Gateway (paid)
  lib/dummies.ts          persona prompts
  lib/db.ts               Netlify Database queries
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
- AI calls only in functions, never in the browser. Slow AI work goes in the background worker, never in a synchronous function (60s limit).
- Model output is validated against the zod schema in `shared/schema.ts`. Keep that schema free of min/max/regex constraints so structured outputs stay compatible; put rules in `verify.ts` instead.
- Never edit, rename or delete an applied migration. Add a new one with `netlify database migrations new -d "<purpose>"`.
- Each run is 4 AI calls (Nebius is paid per token; NVIDIA's free tier allows about 40 requests a minute). Keep the rate limit on `POST /api/runs`.
- Polish goes into the run and report screens. Don't add infrastructure the demo doesn't show.

## Git

- Commits are authored by the repository owner only.
- **Do not add AI co-author trailers** (`Co-Authored-By: ...`) or "generated with" lines to commits, PR descriptions or code comments.
- Run `npm run check` before committing.
