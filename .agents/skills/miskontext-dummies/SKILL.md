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
| Model call | `netlify/lib/ai.ts` |
| Samples (Lantern, Northwind) and their team answers | `src/samples/index.ts` |

## Add a dummy

1. Add the id to `DUMMY_IDS` and its label in `DUMMIES` (`shared/dummies.ts`).
2. Add its persona to `PERSONAS` (`netlify/lib/dummies.ts`). Describe what the persona knows, what blocks it, and how it reads. Don't repeat the shared rules.
3. Run it on the Lantern sample and check it behaves differently from the others in a believable way.

## What a good report looks like (on the Lantern sample)

Lantern has planted gaps. A good newcomer run crashes on at least:
- "the standard env file from the usual place" (where? who?)
- "deploy like always" and "ping the usual person" (how? who?)
- who reviews PRs ("someone from the core team")

…and reports the **contradiction**: README says port 3000, the setup guide says 5173.

It should **find** (✅ with a quote): the login page path `src/pages/Login.tsx`, `npm install` / `npm run dev`, and "Don't merge your own PRs."

Persona differences to expect:
- **Skimmer** misses "Don't merge your own PRs" if it's buried in a paragraph. In Lantern it's bold, so the skimmer should see it.
- **Non-native** crashes on idioms like "ping", "grab", "ask around".
- **Agent** crashes on every vague word ("usual", "standard", "like always") and on any missing credential.

## Tuning rules

- Fix a bad behavior in the **shared rules** only if every dummy has it; otherwise fix the persona.
- Never loosen `verify.ts` to make results look better. If the model keeps citing quotes that don't exist, tighten the prompt ("copy word for word from a single doc").
- Keep the schema free of zod min/max/regex. Structured outputs may not support them; enforce rules in `verify.ts`.
- The model and effort are set in `netlify/lib/ai.ts` (`MISKONTEXT_MODEL` env var overrides the model). Change effort only after comparing runs on the sample.
- Each run of four dummies is four model calls. Test with one dummy while iterating.

## Verify

```bash
npm test          # verify.ts rules and prompt building
npm run dev:mock  # full flow with a fake AI, no credits
npm run dev       # real AI (after the first production deploy): click a sample card
```
