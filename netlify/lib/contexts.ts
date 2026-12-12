import { createHash } from "node:crypto";
import { normTask } from "../../shared/compare.ts";
import type { Doc } from "../../shared/schema.ts";

// Pure helpers for saved contexts (the database side is in db.ts).

const byName = (a: string[], b: string[]) => (a[0]! < b[0]! ? -1 : a[0]! > b[0]! ? 1 : 0);

/** Whitespace that doesn't change what a doc says: line endings, trailing spaces, extra blank lines. */
const normalize = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/**
 * The same docs give the same fingerprint, whatever order they were added in
 * and whatever their blank lines and trailing spaces.
 */
export function docsFingerprint(docs: Doc[]): string {
  const canonical = docs.map((d) => [d.name.trim(), normalize(d.content)]).sort(byName);
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

/** Runs with the same docs (by fingerprint) and the same task (ignoring case and spacing) share this key. */
export const compareKey = (fingerprint: string, task: string) =>
  createHash("sha256").update(`${fingerprint}\n${normTask(task)}`).digest("hex").slice(0, 16);

/** The fingerprint before whitespace was ignored, so contexts saved earlier still match. */
export function legacyDocsFingerprint(docs: Doc[]): string {
  const canonical = docs.map((d) => [d.name.trim(), d.content.trim()]).sort(byName);
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

/** "Northwind" → "Northwind (v2)", or the next free version number. */
export function versionName(base: string, existing: string[]): string {
  const root = base.replace(/ \(v\d+\)$/, "").slice(0, 70);
  const versions = existing.map((n) => (n === root ? 1 : Number(n.match(new RegExp(`^${escapeRe(root)} \\(v(\\d+)\\)$`))?.[1] ?? 0)));
  return `${root} (v${Math.max(1, ...versions) + 1})`;
}

/** "Northwind" → "Northwind + team answers"; a rerun of that rerun becomes a new version of it. */
export function answersName(parent: string, existing: string[]): string {
  return parent.endsWith(" + team answers") ? versionName(parent, existing) : `${parent.slice(0, 64)} + team answers`;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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
