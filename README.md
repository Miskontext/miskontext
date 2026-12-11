# Miskontext

**Is it your docs or your model? Find out before your agent guesses.**

Give Miskontext your docs (a README, a support handbook, wiki pages) and a real task. AI crash-test dummies try the task using only what you wrote. Every step either finds what it needs, with an exact quote, or crashes with the question someone would have to ask.

Where a dummy crashes, an AI agent working from the same docs would guess, and a new teammate would have to ask. You find out whether the job is **doable**, **doable with help**, or **impossible**, and exactly where your context runs out. Answer the questions, rerun, and see the crashes go away.

## Who tests it

**AI agents.** The same strict rules (follow the docs literally, no one to ask) on models of different sizes. The run shows the cheapest model that got through.

| | Model | Size | About |
|---|---|---|---|
| 🤖 | NVIDIA Nemotron Nano | Small and fast | 0.2¢ a run |
| 🤖 | NVIDIA Nemotron Super | Medium | 0.7¢ a run |
| 🤖 | NVIDIA Nemotron Ultra | Large and slow | 2.2¢ a run |
| 🧪 | **Your own model** | Any OpenAI-compatible address: LM Studio, Ollama, OpenRouter, a company gateway | free for us: it runs on yours |

Your own model runs from your browser with a key that never leaves it. Miskontext sends the prompt and checks the report like any other. Next to a hosted model, it answers the real question: if a strong model gets through and yours doesn't, it's the model; if yours "finds" steps a strong model flags as missing, it's guessing.

**People.** The same model (Nemotron Super), different experience: what would a new hire have to ask?

| | Dummy | How it reads your docs |
|---|---|---|
| 🌱 | Trainee | New to the trade: every term and step must be spelled out |
| 🧑‍💻 | Junior | Knows the trade's tools, nothing about your team |
| 🎓 | Senior | Fills in the craft; stops only on facts only your team knows |

The two samples on the home page show both: **Northwind** (a support team's refund docs, tested by the three models) and **Lantern** (a web app's README, tested by the three people). Each has problems planted on purpose, and the run shows which ones each dummy caught.

## Setting up a test

A three-step wizard: your docs (upload files or a zip, paste text, or import a public GitHub repo or any public page), the task (with suggestions read from your docs), and who tests it. Signed in, the docs you test are kept as **contexts** you can test again with a new task, and you get your run history, "Edit and run again" on any run, and up to three **custom dummies**: describe who they are, pick a level, and run them on a hosted model or your own.

## Built on Netlify

- **Honesty checks.** Every report is checked against your docs: a quote that doesn't exist, one quote stretched over many steps, or a step "found" on one side of a disagreement the dummy itself reported becomes a crash. When the docs don't fit the task at all, the report says so.
- **Netlify Database** stores runs, each dummy's progress and cost, accounts, sessions, saved contexts and custom dummies. Results appear as each dummy finishes, reports can be shared by link, and an identical rerun reuses the saved report for free.
- **Netlify Functions** with built-in rate limits and a background worker do the slow AI work (NVIDIA Nemotron on Nebius); a daily budget keeps the free demo affordable. A strict Content-Security-Policy protects the keys of people who bring their own model.

Miskontext simulates gaps in documentation. It doesn't measure real people.

## Run it locally

Requires Node 22+.

```bash
npm install -g netlify-cli
npm install
npm run db:migrate   # set up the local database
npm run dev
```

Copy `.env.example` to `.env` and add a Nebius key, or use `npm run dev:mock` to try the flow without any AI. To test your own model, start LM Studio's server (Developer tab, turn on CORS) and add a custom dummy at `http://localhost:1234/v1`. See `.agents/skills/miskontext-ship/SKILL.md` for deploying.

```bash
npm run check   # typecheck, tests, build
```

Built for Netlify Unwrapped 2026, Track 2 (work tools).
