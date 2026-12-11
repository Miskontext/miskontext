import type { DummyConfig } from "./config.ts";
import type { Doc, DummyReport, Step } from "../../shared/schema.ts";

// Local-only stand-in for the AI, enabled with MISKONTEXT_MOCK=1. It lets the
// whole flow (DB, worker, polling, animation, reruns) run without AI Gateway or
// credits. It is a crude heuristic, never used in production.

const VAGUE = [
  "the usual",
  "usual place",
  "usual person",
  "usual channel",
  "usual limit",
  "standard",
  "like always",
  "as always",
  "ask around",
  "someone",
  "ping",
  "grab",
  "the tracker",
  "admin panel",
  "the test account",
];
const IDIOMS = ["ping", "grab", "ask around", "like always"];
const ANSWERS_DOC = "team-answers.md";

interface Line {
  doc: string;
  text: string;
  emphasized: boolean;
}

function linesOf(docs: Doc[]): Line[] {
  return docs
    .filter((d) => d.name !== ANSWERS_DOC)
    .flatMap((d) =>
      d.content
        .split("\n")
        .map((raw) => raw.trim())
        .filter((t) => t.length > 12 && !t.startsWith("#"))
        .map((t) => ({
          doc: d.name,
          text: t.replace(/^\d+\.\s*|^[-*]\s*/g, ""),
          emphasized: /^\d+\.|^[-*]|\*\*|`/.test(t) || /^(npm|git|yarn|pnpm) /.test(t),
        })),
    );
}

/** The answer line in team-answers.md that covers this keyword, if any. */
function answerFor(keyword: string, docs: Doc[]): string | null {
  const answers = docs.find((d) => d.name === ANSWERS_DOC)?.content;
  if (!answers) return null;
  const blocks = answers.split(/\n(?=\*\*Q:)/);
  const block = blocks.find((b) => b.toLowerCase().includes(keyword));
  return block?.split("\n").find((l) => l.startsWith("A:"))?.trim() ?? null;
}

type Style = "trainee" | "junior" | "senior" | "skimmer" | "agent";

// Senior dummies see past wording a seasoned person would read correctly.
const SENIOR_OK = ["standard", "grab", "ping", "like always", "as always"];

function styleOf(c: DummyConfig): Style {
  if (c.strict || c.legacy === "agent") return "agent";
  if (c.legacy === "skimmer") return "skimmer";
  if (c.legacy === "non_native") return "trainee";
  return c.level ?? "junior";
}

function stepFor(dummy: Style, line: Line, docs: Doc[]): Step | null {
  const lower = line.text.toLowerCase();
  if (dummy === "skimmer" && !line.emphasized) return null;
  const vague = VAGUE.find((v) => lower.includes(v));
  const idiom = IDIOMS.find((v) => lower.includes(v));
  const blocking =
    dummy === "trainee" ? (idiom ?? vague) : dummy === "senior" && vague && SENIOR_OK.includes(vague) ? undefined : vague;
  const action = line.text.replace(/\*\*/g, "").slice(0, 90);
  if (blocking) {
    const answer = answerFor(blocking, docs);
    if (answer) return { action, outcome: "found", quote: answer, doc: ANSWERS_DOC, question: null, fix: null };
    return {
      action,
      outcome: "crash",
      quote: null,
      doc: null,
      question: `What exactly does "${blocking}" mean here? Who or where is it?`,
      fix: `Replace "${blocking}" with the exact name, link or command.`,
    };
  }
  return { action, outcome: "found", quote: line.text, doc: line.doc, question: null, fix: null };
}

function findContradictions(docs: Doc[]): DummyReport["contradictions"] {
  const ports: { doc: string; port: string; text: string }[] = [];
  for (const d of docs) {
    for (const line of d.content.split("\n")) {
      const m = line.match(/(?:localhost:|port )(\d{2,5})/i);
      if (m?.[1]) ports.push({ doc: d.name, port: m[1], text: line.trim().replace(/^\d+\.\s*/, "") });
    }
  }
  const first = ports[0];
  const other = ports.find((p) => first && p.port !== first.port && p.doc !== first.doc);
  if (!first || !other || answerFor("port", docs)) return [];
  return [{ a: first.text, b: other.text, note: `One doc says port ${first.port}, another says ${other.port}.` }];
}

export async function mockDummy(config: DummyConfig, task: string, docs: Doc[]): Promise<DummyReport> {
  const dummy = styleOf(config);
  await new Promise((r) => setTimeout(r, 1500 + Math.random() * 3500));
  const steps = linesOf(docs)
    .map((l) => stepFor(dummy, l, docs))
    .filter((s): s is Step => s !== null)
    .slice(0, 8);
  if (dummy === "agent") {
    const answer = answerFor("live", docs);
    steps.push(
      answer
        ? { action: `Confirm the task is done: ${task}`, outcome: "found", quote: answer, doc: ANSWERS_DOC, question: null, fix: null }
        : {
            action: `Confirm the task is done: ${task}`,
            outcome: "crash",
            quote: null,
            doc: null,
            question: "How do I check that the change is live?",
            fix: "Add a 'How to verify' line with the production URL to check.",
          },
    );
  }
  const crashes = steps.filter((s) => s.outcome === "crash").length;
  return {
    steps,
    contradictions: dummy === "skimmer" ? [] : findContradictions(docs),
    verdict: crashes === 0 ? "doable" : crashes <= 3 ? "doable_with_help" : "impossible",
    summary:
      crashes === 0
        ? "Every step was covered by the docs. (Mock mode)"
        : `Got stuck ${crashes} ${crashes === 1 ? "time" : "times"}, mostly on vague references. (Mock mode)`,
  };
}
