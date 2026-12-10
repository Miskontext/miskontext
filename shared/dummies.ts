// Public dummy roster, shared by the UI and the server.
// Persona prompts live server-side in netlify/lib/dummies.ts.

export const DUMMY_IDS = ["newcomer", "non_native", "skimmer", "agent"] as const;
export type DummyId = (typeof DUMMY_IDS)[number];

export const DUMMIES: Record<DummyId, { label: string; emoji: string; blurb: string }> = {
  newcomer: {
    label: "Day-one newcomer",
    emoji: "🧑‍💼",
    blurb: "Smart, but knows nothing about this project or team.",
  },
  non_native: {
    label: "Non-native speaker",
    emoji: "🌍",
    blurb: "Fluent in the work, trips on idioms, jargon and acronyms.",
  },
  skimmer: {
    label: "Impatient lead",
    emoji: "⏱️",
    blurb: "Reads headings, lists and bold text only.",
  },
  agent: {
    label: "AI agent",
    emoji: "🤖",
    blurb: "Follows everything literally and can't ask anyone.",
  },
};
