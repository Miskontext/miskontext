# Miskontext

**Crash-test your project's context before a new teammate does.**

Give Miskontext your docs (a README, a setup guide, wiki pages) and a real first task. AI crash-test dummies try the task using only what you wrote. Every step either finds what it needs, with an exact quote, or crashes with the question a newcomer would have to ask.

You find out whether the job is **doable**, **doable with help**, or **impossible** for someone new, and exactly where your context runs out.

## The dummies

| | Dummy | How it reads your docs |
|---|---|---|
| 🧑‍💼 | Day-one newcomer | Smart, but knows nothing about your project or team |
| 🌍 | Non-native speaker | Trips on idioms, jargon and acronyms |
| ⏱️ | Impatient lead | Reads headings, lists and bold text only |
| 🤖 | AI agent | Follows everything literally and can't ask anyone |

## Built on Netlify

- **NVIDIA Nemotron** (on Nebius, about a cent a run) plays the dummies. Every report is checked against your docs, so a quote that doesn't exist becomes a crash.
- **Netlify AI Gateway** is an optional switch (`MISKONTEXT_PROVIDER=gateway`) to run the dummies on Claude instead.
- **Netlify Database** stores runs and each dummy's progress, so results appear as each dummy finishes and reports can be shared by link.

Miskontext simulates gaps in documentation. It doesn't measure real people.

## Run it locally

Requires Node 22+.

```bash
npm install -g netlify-cli
npm install
npm run db:migrate   # set up the local database
npm run dev
```

Copy `.env.example` to `.env` and add a Nebius key (or a free NVIDIA key), or use `npm run dev:mock` to try the flow without any AI. See `.agents/skills/miskontext-ship/SKILL.md` for deploying.

```bash
npm run check   # typecheck, tests, build
```

Built for Netlify Unwrapped 2026, Track 2 (work tools).
