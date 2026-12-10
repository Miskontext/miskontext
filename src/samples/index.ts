import type { Doc } from "../../shared/schema.ts";

// Sample projects for demos and for tuning the dummies. Their gaps are on
// purpose. Each sample also carries the answers its "team" would give, so a
// demo can show the full fix-and-rerun loop without anyone typing.

export interface Sample {
  id: string;
  label: string;
  blurb: string;
  task: string;
  docs: Doc[];
  /** Filled into the answer boxes when a question mentions any keyword. */
  answers: { keywords: string[]; answer: string }[];
}

export const LANTERN: Sample = {
  id: "lantern",
  label: "Lantern (code)",
  blurb: "A web app's README and setup guide",
  task: "Fix a typo on the login page and get the fix live in production.",
  docs: [
    {
      name: "README.md",
      content: `# Lantern

Lantern is our customer portal. It's a React app with a small Node API.

## Getting started

Clone the repo and grab the standard env file from the usual place. Then run:

    npm install
    npm run dev

The app runs on http://localhost:3000.

## Making changes

Branch off main, make your change, and open a PR. Someone from the core team will review it. **Don't merge your own PRs.**

## Deploying

We deploy like always, once the PR is approved. Ping the usual person if you're unsure.`,
    },
    {
      name: "setup-guide.md",
      content: `# Setup guide

1. Ask for repo access in #eng-access.
2. Install Node 22.
3. Copy the env file (ask around if you don't have it).
4. Start the dev server. It listens on port 5173.
5. Log in with the test account.

Pages live under src/pages. The login page is src/pages/Login.tsx.`,
    },
  ],
  answers: [
    {
      keywords: ["env", "environment"],
      answer: "The .env file is in 1Password, vault 'Lantern Dev', item 'lantern .env'. Copy it to the repo root as .env.",
    },
    {
      keywords: ["deploy", "live", "production", "release", "usual person", "ping"],
      answer:
        "Merging to main deploys automatically to production through Netlify, so there's nothing to run. Check https://lantern.example.com after about 3 minutes. If something looks wrong, ask Dana Ortiz (@dana in Slack), who owns deploys.",
    },
    {
      keywords: ["repo", "repository", "clone", "git", "github", "gitlab"],
      answer: "The repo is github.com/lantern-team/lantern on GitHub. Ask in #eng-access for access, then clone it.",
    },
    {
      keywords: ["review", "core team", "approve", "approved", "pr", "merge", "merges"],
      answer: "Request a review from @dana or @luis on GitHub. One approval is enough, and the reviewer merges it.",
    },
    {
      keywords: ["port", "3000", "5173", "localhost", "dev server", "start"],
      answer: "Run npm run dev. The dev server runs on http://localhost:5173. The README's port 3000 is out of date.",
    },
    {
      keywords: ["typo", "correct text", "should it say", "misspel"],
      answer: "The login button says 'Sing in'. It should say 'Sign in'.",
    },
    {
      keywords: ["test account", "log in", "login", "credentials"],
      answer: "Test login: test@lantern.example / the password in 1Password item 'Lantern test user'.",
    },
  ],
};

export const NORTHWIND: Sample = {
  id: "northwind",
  label: "Northwind (support)",
  blurb: "A support team's refund policy and handbook",
  task: "Approve and send a $640 refund to a customer whose order arrived damaged.",
  docs: [
    {
      name: "refund-policy.md",
      content: `# Refund policy

Customers can get a full refund within 30 days of delivery if the item arrived damaged.

Refunds over the usual limit need sign-off from a lead before you send them.

Always log the refund in the tracker.`,
    },
    {
      name: "support-handbook.md",
      content: `# Support handbook

## Damaged items
Ask the customer for a photo of the damage. Damaged-item refunds are accepted within 14 days of delivery.

## Sending a refund
Open the order in the admin panel and issue the refund from there. Use the standard macro to tell the customer.

## Escalations
If you're stuck, ask in the usual channel.`,
    },
  ],
  answers: [
    {
      keywords: ["limit", "over", "exceed", "lead", "sign-off", "sign off", "approve", "approval"],
      answer:
        "Refunds over $500 need sign-off from a lead: Priya (EMEA) or Marco (Americas). Post the order number in #support-leads and wait for a ✅.",
    },
    {
      keywords: ["tracker", "log"],
      answer: "Log refunds in the 'Refunds 2026' sheet in the Support shared drive: date, order number, amount, reason.",
    },
    {
      keywords: ["14", "30", "days", "window"],
      answer: "The window is 30 days for damaged items. The handbook's 14 days is out of date.",
    },
    {
      keywords: ["admin panel", "admin", "issue the refund", "url"],
      answer: "Admin panel: https://admin.northwind.example (sign in with your work Google account).",
    },
    {
      keywords: ["macro", "template", "message", "tell the customer"],
      answer: "Use the Zendesk macro 'Refund issued - damaged item'.",
    },
    {
      keywords: ["channel", "stuck", "escalat"],
      answer: "Ask in #support-help.",
    },
  ],
};

export const SAMPLES: Sample[] = [LANTERN, NORTHWIND];

/** The sample a run came from, if its task and doc names match one. */
export function sampleFor(task: string, docs: Doc[]): Sample | undefined {
  return SAMPLES.find(
    (s) => s.task === task && s.docs.every((sd) => docs.some((d) => d.name === sd.name)),
  );
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The sample answer whose keywords best match the question (whole words only). */
export function sampleAnswer(sample: Sample, question: string): string {
  let best = { score: 0, answer: "" };
  for (const a of sample.answers) {
    // Short keywords ("pr", "14") must be whole words; longer ones may start a
    // word, so "deploy" also matches "deployment".
    const score = a.keywords.filter((k) =>
      new RegExp(`\\b${escape(k)}${k.length <= 3 ? "\\b" : ""}`, "i").test(question),
    ).length;
    if (score > best.score) best = { score, answer: a.answer };
  }
  return best.answer;
}

/**
 * A finished production run (a rerun, so it also shows before → after) linked
 * from the home page, so visitors see a result without waiting. It lives in
 * the production database; set it after creating that run on the live site.
 */
export const EXAMPLE_RUN_ID: string | null = "af55c6d72e77";
