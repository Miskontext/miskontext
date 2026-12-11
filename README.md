# Miskontext

**Crash-test your project's context before a new teammate does.**

Give Miskontext your docs (a README, a setup guide, wiki pages) and a real first task. AI crash-test dummies try the task using only what you wrote. Every step either finds what it needs, with an exact quote, or crashes with the question a newcomer would have to ask.

You find out whether the job is **doable**, **doable with help**, or **impossible** for someone new, and exactly where your context runs out.

## The dummies

| | Dummy | How it reads your docs | Runs on |
|---|---|---|---|
| 🌱 | Trainee | New to the trade: every term and step must be spelled out | NVIDIA Nemotron Super, light thinking |
| 🧑‍💻 | Junior | Knows the trade's tools, nothing about your team | NVIDIA Nemotron Super, light thinking |
| 🎓 | Senior | Fills in the craft; stops only on facts only your team knows | NVIDIA Nemotron Super, light thinking |

Setting up a test is a three-step wizard: your docs (upload files or a zip, paste text, or import from a link: a GitHub repo or any public page), the task (with suggestions read from your docs), and who tests it. Signed in, the docs you test are kept as **contexts** you can test again with a new task, and you get your run history, "Edit and run again" on any run, and up to three **custom dummies**: describe who they are, pick a level, the model and how hard it thinks, and turn on **AI agent mode** (follows the docs literally, can't ask anyone).

Docs come from pasting, files, a `.zip`, or a **public GitHub repo** (Miskontext picks the README, contributing guide and docs folder).

## Built on Netlify

- **NVIDIA Nemotron** on Nebius plays all three dummies. Every report is checked against your docs: a quote that doesn't exist, or one quote stretched over many steps, becomes a crash. When the docs don't fit the task at all, the report says so.
- **Netlify Database** stores runs, each dummy's progress and cost, accounts, sessions, saved contexts and custom dummies. Results appear as each dummy finishes, reports can be shared by link, and an identical rerun reuses the saved report for free.
- **Netlify Functions** with built-in rate limits and a background worker do the slow AI work; a daily budget keeps the free demo affordable.

Miskontext simulates gaps in documentation. It doesn't measure real people.

## Run it locally

Requires Node 22+.

```bash
npm install -g netlify-cli
npm install
npm run db:migrate   # set up the local database
npm run dev
```

Copy `.env.example` to `.env` and add a Nebius key, or use `npm run dev:mock` to try the flow without any AI. See `.agents/skills/miskontext-ship/SKILL.md` for deploying.

```bash
npm run check   # typecheck, tests, build
```

Built for Netlify Unwrapped 2026, Track 2 (work tools).
