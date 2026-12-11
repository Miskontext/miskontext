---
name: miskontext-ship
description: Use when deploying Miskontext to Netlify for the first time, setting its AI key, activating Netlify Database, preparing or submitting the Netlify Unwrapped entry, or checking what is allowed around the Dec 14 2026 deadline.
---

# Ship Miskontext

## First deploy (creates the database)

Needs a Netlify account on a **credit-based plan** (the free plan works).

```bash
npm install -g netlify-cli@latest
netlify login
netlify init                 # link or create the site
npm run check
netlify deploy               # preview first: creates the database branch and applies migrations
netlify env:set NEBIUS_API_KEY <key>   # the user runs this; never paste the key into chat. netlify-cli 27.27 silently saves nothing when --scope is added
netlify deploy --prod        # production
```

- If the first `--prod` deploy fails with `401 Access Denied` on database creation, deploy a preview first (`netlify deploy`), then `--prod`. If the preview also fails, stop and read the deploy log; don't work around it with API calls.
- Migrations in `netlify/database/migrations/` apply automatically on every deploy. A failed migration blocks publishing.
- Optional env var (Functions scope): `MISKONTEXT_MODEL` to switch models without a code change.

## Before submitting

- [ ] Production URL works in a private window, on desktop and on a phone.
- [ ] "Try a sample project" → "Crash test it" finishes with the trainee, junior and senior.
- [ ] No login required anywhere.
- [ ] Rate limit on `POST /api/runs` is in place (each run is 4 paid AI calls).
- [ ] Footer line about simulating doc gaps is visible.
- [ ] Repo is public (optional but helps), README explains the idea in one screen.

## Submit

Form: https://www.netlify.com/unwrapped/submit (signed in to Netlify). It asks for:
- Live site URL
- Track: **Track 2**, theme: **work tools**
- Featured primitive used: **Netlify Database** (AI Gateway only if the Claude switch is on)
- Netlify team slug
- App name: **Miskontext**
- One-line description
- One line on how the app uses the primitives

Draft lines:
- *One-liner:* "Is it your docs or your model? Miskontext crash-tests your context: AI agents (including your own model) and dummy new hires try a real task using only your docs, and crash exactly where an agent would guess and a new teammate would have to ask."
- *Primitive use:* "Netlify Database is the backbone: each run and each dummy's progress is a row that a background function updates, so lanes fill in live, reports are shareable links, and reruns link to their original for the before/after."

**Submit by Sunday Dec 14 afternoon (Mexico City), not at the deadline.**

## After the deadline (Dec 14, 11:59pm PT)

**Do not publish any production deploy** until winners are announced (Dec 18). Preview deploys and local work are fine.

## Before submitting: make the site public

The site is kept private with Netlify team login until submission. Judging requires it to be public, so turn it off (dashboard: Project configuration → Access & security → Visitor access, or `netlify api updateSite` with `sso_login: false`) and open it in a private browser window to confirm.

## Credits (free plan)

300 credits a month (period Dec 10 → Jan 10). Each production deploy costs 15; deploy previews are free. At zero, Netlify pauses every site on the account. Test with `netlify deploy` (preview) and keep production deploys rare.

## Hard-won notes (Dec 11)

- Draft deploys have no database, so they can't test anything. Test locally (`npm run dev`, real AI or `dev:mock`), then deploy to production in as few deploys as possible (15 credits each, 300/month on the free plan).
- The home page example is picked automatically: the owner's newest finished run of a sample (a rerun with answers first). To refresh it after a deploy, sign in on the live site as the owner, click the Northwind sample (AI agents), then "Fill in the sample team's answers" and rerun. No deploy needed.
- The built site sends a strict Content-Security-Policy (`npm run build:deploy` writes `dist/_headers`). After deploying, open the live site with the browser console open and check there are no CSP errors. If the local dev server is running during a deploy, restart it: it applies `dist/_headers` too and hot reload breaks.
- Owner password: `npm run owner:password`, then `netlify env:set OWNER_PASSWORD_HASH <hash>` (hashes use `:`, so no quoting trouble). Env changes need a deploy to reach functions.
