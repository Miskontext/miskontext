# Miskontext: plan

**Netlify Unwrapped, Track 2: work tools** · Deadline **Dec 14, 11:59pm PT** (Dec 15, 1:59am Mexico City) · Judged equally on creativity, use of the Netlify primitive, and polish.

> Crash-test your project's context before a new teammate does.

## The idea

Give Miskontext your project's context (README, setup guide, wiki pages, conventions) and a real first task. AI dummies with no other knowledge try the task using **only** that context. Wherever the context runs out, they crash. You learn how hard, or impossible, the job is for someone being onboarded, before a real person finds out.

**Why it matters**
- Onboarding fails silently. New people don't report "your docs have 9 gaps"; they lose days asking around.
- The same context now feeds AI agents, which follow docs literally and can't ask.
- Nobody tests docs.

## The flow

1. **Load context:** paste docs (stretch: public GitHub repo URL).
2. **Pick a task:** "Fix a typo on the login page and get it live," or a non-code one like "Process a refund over $500."
3. **Pick dummies:** 🧑‍💼 day-one newcomer · 🌍 non-native speaker · ⏱️ impatient lead (reads headings and bold only) · 🤖 AI agent (literal, can't ask).
4. **Watch the run:** each dummy walks the task step by step. ✅ found (with an exact quote) or 💥 crash (with the question a newcomer would have to ask, plus a suggested fix).
5. **Crash report:** verdict per dummy (**Doable / Doable with help / Impossible**), questions a newcomer would ask, contradictions between docs, docs nobody needed.
6. **Fix and rerun:** apply fixes, rerun, see "9 crashes → 2."

## Netlify primitives (both essential)

- **AI:** free NVIDIA Nemotron by default (user decision, Dec 10: nothing paid for now). Claude through AI Gateway stays as an opt-in switch. The entry relies on **Netlify Database** as its primitive.
- **Netlify Database:** runs, per-dummy progress, reports and history. Results stream in as each dummy finishes, reports get shareable links, and scores improve across reruns.

Judge fit: Netlify's CEO popularized "Agent Experience" (AX). The 🤖 dummy literally measures AX for your docs.

## Honesty rules (lessons from Known Enough)

- It **simulates documentation gaps**; it doesn't measure people. Say so once, briefly.
- Every ✅ quotes real text (enforced in `shared/verify.ts`). Every 💥 names what's missing.
- No accounts, no consent walls, no setup for judges.
- Polish goes into the run and report screens, not infrastructure.

## Schedule

| Day | Goal | Done when |
|---|---|---|
| **Wed Dec 10** ✅ | Skeleton + most features | Repo, AGENTS.md, skills, schema, verify layer + tests, functions, migrations, mock mode. Also pulled forward: crash-test visual identity, animated runs, combined report, answer-and-rerun with before/after, share links, .md upload, Northwind sample. Verified end to end in a headless browser **in mock mode only** |
| **Thu Dec 11** ✅ (done Dec 10) | First live run | Site created and deployed; real Nemotron runs on both samples catch every planted gap in 10–20s; rerun with answers → 0 crashes; sample-answer matching fixed for real questions |
| **Fri Dec 12** | Real-AI polish | ✅ stuck/failed dummies + retry, ✅ share preview image. ✅ site public, ✅ example run linked (14 → 1), ✅ live check on desktop and phone |
| **Sat Dec 13** | Stretch | Pick one: a pre-seeded example run so judges see results instantly, GitHub repo import, or a second Nemotron model for a cross-check |
| **Sun Dec 14** | Ship | Copy pass; final checks from the ship skill; **submit Sunday afternoon** |

**Cut unless ahead:** GitHub import, multi-provider dummies, link checking, team workspaces, history across projects.

## Open questions

- Solo or duo?
- Second sample: which non-code process reads best for judges (refund policy, expense claims, on-call handoff)?
