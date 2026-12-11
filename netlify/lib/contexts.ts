import { createHash } from "node:crypto";
import type { Doc } from "../../shared/schema.ts";

// Pure helpers for saved contexts (the database side is in db.ts).

/** The same docs give the same fingerprint, whatever order they were added in. */
export function docsFingerprint(docs: Doc[]): string {
  const canonical = docs.map((d) => [d.name.trim(), d.content.trim()]).sort((a, b) => (a[0]! < b[0]! ? -1 : a[0]! > b[0]! ? 1 : 0));
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

/**
 * A readable name for a new context: the hint from the wizard (an imported repo,
 * a site, a zip) if there is one, else the README's or first doc's title, else
 * the first file name.
 */
export function contextName(docs: Doc[], hint?: string | null): string {
  const clean = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 80);
  if (hint?.trim()) return clean(hint);
  // The doc most likely to say what the whole set is about comes first.
  const rank = (name: string) =>
    /^readme\b/i.test(name) ? 3 : /(brief|overview|index|intro|about|handbook|project)/i.test(name) ? 2 : 0;
  const ordered = [...docs].sort((a, b) => rank(b.name) - rank(a.name));
  for (const d of ordered) {
    const title = d.content.match(/^#\s+(.+)$/m)?.[1]?.replace(/[*_`]/g, "");
    if (title && title.trim().length >= 3) return clean(title);
  }
  const first = docs[0]?.name.replace(/\.(md|mdx|markdown|txt|rst)$/i, "") ?? "Untitled";
  return clean(docs.length > 1 ? `${first} + ${docs.length - 1} more` : first);
}
