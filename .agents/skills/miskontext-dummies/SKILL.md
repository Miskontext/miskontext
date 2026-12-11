---
name: miskontext-dummies
description: Use when adding or tuning a Miskontext crash-test dummy, changing persona prompts, editing the crash report schema, changing how quotes are verified, or when dummies report fake crashes, miss real gaps, or invent facts. Covers netlify/lib/dummies.ts, netlify/lib/ai.ts, shared/schema.ts, shared/verify.ts and the sample project.
---

# Miskontext dummies

A dummy is a persona prompt plus a shared set of rules. It attempts a task using only the docs it's given and returns a structured crash report.

## Where things live

| Concern | File |
|---|---|
| Public roster (id, label, emoji, blurb) | `shared/dummies.ts` |
| Persona prompts and shared rules | `netlify/lib/dummies.ts` |
| Report schema (structured output) | `shared/schema.ts` → `DummyReportSchema` |
| Honesty checks | `shared/verify.ts` |
| Model call, fallback, cost | `netlify/lib/ai.ts`, `netlify/lib/providers/` |
| Level → model mapping, prices | `shared/dummies.ts` (`LEVEL_AI`, `MODELS`) |
| Samples (Lantern, Northwind) and their team answers | `src/samples/index.ts` |

## The levels

1. 🌱 **Trainee**: needs every trade term and step spelled out. Crashes on jargon ("PR", "staging", "net 15").
2. 🧑‍💻 **Junior**: knows the trade, nothing about the team. Crashes on missing team facts.
3. 🎓 **Senior**: decides the craft alone (tools, formats, process). Crashes only on facts that must come from the team: access, people, exact values, links, and which source wins in a contradiction.

Personas live in `LEVEL_PERSONAS` (`netlify/lib/dummies.ts`). Custom dummies add a user description (fenced in `<persona>`, placed before the shared rules) and optional **AI agent mode** (`STRICT_MODE`). Old runs used the legacy ids (newcomer, non_native, skimmer, agent); keep them so old share links still render.

After any prompt or `verify.ts` change, bump `PROMPT_VERSION`, or the reuse cache serves old reports.

Small models (Nano) pad reports by quoting one real but unrelated line for many steps; `verify.ts` caps a quote at 2 steps. Tasks the docs don't cover should get verdict `impossible` and a summary starting "These docs don't cover this task." (the UI banner keys on that phrase and on low coverage).

## What a good report looks like

On Lantern, a junior crashes on "the standard env file from the usual place", "deploy like always", "ping the usual person" and who reviews PRs, and reports the port 3000 vs 5173 **contradiction**. It finds `npm install` / `npm run dev` and "Don't merge your own PRs."

On the freelance zip (`examples/freelance-handoff`, answer key next to it), a senior asks about credentials, the staging password, the "usual inbox", the live branch name, the terracotta hex and where the invoice goes, and lists the launch date, payment terms and revision contradictions. It should **not** ask about video formats, testing tools or how sign-off "works".

Expect: trainee crashes ≥ junior crashes ≥ senior crashes on most docs, with the senior's questions the most team-specific. All levels run on the same model (Super) on purpose: on Nano the trainee assumed instead of noticing gaps (fewest crashes), and on Ultra the senior out-noticed the junior. Checked on prompt v10: Lantern 7/4/3, Northwind 7/6/5.

Consistency on prompt v11 (fresh runs, planted problems caught from the samples' answer key, `plantedCaught` in `src/samples/index.ts`):
- Lantern, people (4 runs): crashes trainee 5–7, junior 4–5, senior 4–5. Planted caught: trainee 3–5 of 5, junior and senior 4 of 5 every time (both usually miss "who reviews").
- Northwind, AI agents (4 runs): planted caught: Super 5–6 of 6, Ultra 5–6 (sometimes accepts "the admin panel"), Nano 0–2 (fabricates quotes, which become generic crashes, and misses the 30 vs 14 day disagreement). Super matches Ultra at a third of the price.
- Only crash questions count as catching a problem, not step names, so a step that merely mentions "the lead" doesn't score.

## Tuning rules

- Fix a bad behavior in the **shared rules** only if every dummy has it; otherwise fix the persona.
- Never loosen `verify.ts` to make results look better. If the model keeps citing quotes that don't exist, tighten the prompt ("copy word for word from a single doc").
- Keep the schema free of zod min/max/regex. Structured outputs may not support them; enforce rules in `verify.ts`.
- The model and effort are set in `netlify/lib/ai.ts` (`MISKONTEXT_MODEL` env var overrides the model). Change effort only after comparing runs on the sample.
- Each run is one model call per dummy (three levels by default). Test with one dummy while iterating; change the task text to skip the reuse cache, or bump `PROMPT_VERSION` after prompt edits.

## Verify

```bash
npm test          # verify.ts rules and prompt building
npm run dev:mock  # full flow with a fake AI, no credits
npm run dev       # real AI (after the first production deploy): click a sample card
```
