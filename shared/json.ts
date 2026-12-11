// Pulls the JSON object out of a model reply that may also contain reasoning
// tags, markdown fences or a sentence of preamble.

export function extractJson(text: string): unknown {
  const cleaned = text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```(?:json)?/gi, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) throw new SyntaxError("No JSON object in the reply.");
  return JSON.parse(cleaned.slice(start, end + 1));
}
