import type { Doc } from "../shared/schema.ts";

// Task ideas read from the docs themselves, in the browser, with no AI: headings
// and "How to …" lines that describe something a newcomer would do. Basic on
// purpose; when nothing fits, the wizard shows generic examples instead.

const MAX = 4;

/** Headings that are never tasks. */
const SKIP =
  /^(introduction|intro|overview|about( us| this)?|license|licen[cs]e|changelog|change log|history|table of contents|contents|toc|faq|faqs|contributors|credits|acknowledg(e)?ments?|authors?|summary|notes?|references?|links|appendix|glossary|background|contact|status|roadmap|todo|to do|examples?|usage|features|requirements|installation requirements|prerequisites|dependencies|screenshots?|demo|sponsors?|support|community|code of conduct|security|team|who we are|goals?|scope|context|purpose|questions|open questions|next steps|agenda|attendees|decisions?|action items|misc|other|general|details|description|api|reference|configuration options|options|settings|environment variables|project structure|structure|architecture|tech stack|stack)$/i;

/** -ing words → the imperative ("Deploying to production" → "Deploy to production"). */
const GERUNDS: Record<string, string> = {
  adding: "Add", approving: "Approve", backing: "Back", booking: "Book", building: "Build", cancelling: "Cancel",
  canceling: "Cancel", changing: "Change", checking: "Check", closing: "Close", configuring: "Configure",
  connecting: "Connect", contributing: "Contribute", creating: "Create", debugging: "Debug", deleting: "Delete",
  deploying: "Deploy", editing: "Edit", escalating: "Escalate", filing: "File", fixing: "Fix", getting: "Get",
  handing: "Hand", handling: "Handle", hiring: "Hire", installing: "Install", inviting: "Invite", invoicing: "Invoice",
  issuing: "Issue", launching: "Launch", making: "Make", managing: "Manage", merging: "Merge", migrating: "Migrate",
  moving: "Move", onboarding: "Onboard", opening: "Open", ordering: "Order", paying: "Pay", preparing: "Prepare",
  processing: "Process", publishing: "Publish", refunding: "Refund", releasing: "Release", removing: "Remove",
  reporting: "Report", requesting: "Request", resetting: "Reset", restoring: "Restore", reviewing: "Review",
  rolling: "Roll", rotating: "Rotate", running: "Run", scheduling: "Schedule", sending: "Send", setting: "Set",
  shipping: "Ship", signing: "Sign", starting: "Start", submitting: "Submit", testing: "Test", tracking: "Track",
  troubleshooting: "Troubleshoot", updating: "Update", upgrading: "Upgrade", uploading: "Upload", writing: "Write",
};

const VERBS = new Set(Object.values(GERUNDS).map((v) => v.toLowerCase()));

/** Whole headings that name a process; each becomes a task. */
const PROCESS: [RegExp, string][] = [
  [/^(getting started|quick ?start|setup|set ?up|local (setup|development)|development setup|installation|install)$/i, "Set up the project on a new laptop"],
  [/^(deployment|deploys?|deploying)$/i, "Deploy a change to production"],
  [/^(releases?|release process|releasing)$/i, "Ship a new release"],
  [/^(testing|tests|running tests)$/i, "Run the tests and fix one that fails"],
  [/^(contributing|how to contribute)$/i, "Make a first contribution and get it merged"],
  [/^(refunds?|refund policy)$/i, "Handle a refund request"],
  [/^(onboarding)$/i, "Onboard a new teammate"],
  [/^(hand ?off|handover|hand-over)$/i, "Hand the project over to someone new"],
  [/^(invoicing|billing|invoices)$/i, "Send a client invoice"],
  [/^(troubleshooting|common problems|known issues)$/i, "Fix a common problem a user reports"],
  [/^(escalations?|escalation process)$/i, "Escalate an urgent customer issue"],
  [/^(making changes|making a change|changes|editing content)$/i, "Make a small change and get it live"],
  [/^(access|accounts|access and accounts|logins|credentials)$/i, "Get access to every account the work needs"],
  [/^(payment|payments|getting paid)$/i, "Send the client an invoice"],
  [/^(revisions?|change requests?|feedback rounds?)$/i, "Handle a client's revision request"],
];

function clean(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#]/g, "")
    .replace(/^\s*(\d+[.)]|step \d+[:.)]?)\s*/i, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/[:.?!]+\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Turns one heading or line into a task, or null if it isn't one. */
export function toTask(line: string): string | null {
  const text = clean(line);
  if (text.length < 4 || text.length > 80 || SKIP.test(text)) return null;

  const howTo = text.match(/^how (?:to|do (?:i|we|you)|can (?:i|we|you))\s+(.+)$/i);
  if (howTo) return capitalize(howTo[1]!);

  for (const [pattern, task] of PROCESS) if (pattern.test(text)) return task;

  const [first = "", ...rest] = text.split(" ");
  const lower = first.toLowerCase();
  if (GERUNDS[lower] && rest.length > 0) return `${GERUNDS[lower]} ${rest.join(" ")}`;
  if (VERBS.has(lower) && rest.length > 0) return capitalize(text);
  return null;
}

export function suggestTasks(docs: Doc[]): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  // READMEs and onboarding/setup docs first: they describe the usual first tasks.
  const ordered = [...docs].sort((a, b) => rank(b.name) - rank(a.name));
  for (const doc of ordered) {
    for (const line of doc.content.split("\n")) {
      const heading = line.match(/^#{1,4}\s+(.+)$/)?.[1];
      const howTo = heading ? null : line.match(/^\s*(?:[-*]\s+)?(how to .{4,70})$/i)?.[1];
      const source = heading ?? howTo;
      if (!source) continue;
      const task = toTask(source);
      if (!task) continue;
      const key = task.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(task);
      if (found.length >= MAX) return found;
    }
  }
  return found;
}

function rank(name: string): number {
  const n = name.toLowerCase();
  if (/readme/.test(n)) return 3;
  if (/(onboard|setup|getting|contribut|handoff|hand-off|runbook|process|guide|handbook)/.test(n)) return 2;
  return 0;
}
