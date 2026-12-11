import type { Doc } from "../../shared/schema.ts";

// Picks the most useful docs from a public GitHub repo. Two GitHub API calls per
// import (repo info + file tree); file contents come from raw.githubusercontent.com.
// GITHUB_TOKEN is optional but avoids the low anonymous API rate limit.

export const MAX_IMPORT_DOCS = 12;
const MAX_DOC_CHARS = 60_000;
const DOC_FILE = /\.(md|mdx|markdown|txt|rst)$/i;
const SKIP_DIR = /(^|\/)(node_modules|vendor|third_party|dist|build|\.git|\.github\/ISSUE_TEMPLATE|test|tests|__tests__|fixtures|examples?\/.+\/node_modules)(\/|$)/i;

export interface RepoRef {
  owner: string;
  repo: string;
  ref: string | null;
  /** Only import from this folder (from a /tree/<ref>/<path> URL). */
  path: string;
}

export function parseRepoUrl(input: string): RepoRef | null {
  const trimmed = input.trim().replace(/\.git$/, "");
  // "owner/repo" (GitHub owners can't contain dots, so "example.com/guide" isn't one).
  const short = trimmed.match(/^([\w-]+)\/([\w.-]+)$/);
  if (short) return { owner: short[1]!, repo: short[2]!, ref: null, path: "" };
  let url: URL;
  try {
    url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  if (url.hostname !== "github.com" && url.hostname !== "www.github.com") return null;
  const [owner, repo, kind, ref, ...rest] = url.pathname.split("/").filter(Boolean);
  if (!owner || !repo) return null;
  if (kind === "tree" && ref) return { owner, repo, ref, path: rest.join("/") };
  // A single file (/blob/...) is imported as one page, not as the whole repo.
  if (kind === "blob") return null;
  return { owner, repo, ref: null, path: "" };
}

/** Higher is more useful for onboarding. */
export function scorePath(path: string): number {
  const lower = path.toLowerCase();
  const file = lower.split("/").pop() ?? lower;
  const depth = lower.split("/").length - 1;
  if (!DOC_FILE.test(file) || SKIP_DIR.test(lower)) return -1;
  let score = 0;
  if (/^readme\./.test(file)) score = depth === 0 ? 100 : 45;
  else if (/^(contributing|onboarding|getting[-_]?started|setup|install|development|deploy|deployment|runbook|handbook)/.test(file)) score = 85;
  else if (/^(changelog|license|licence|code[-_]of[-_]conduct|security|authors|history|notice)/.test(file)) score = 5;
  else if (/(^|\/)(docs?|documentation|wiki|guides?|handbook)\//.test(lower)) score = 60;
  else score = 30;
  if (/(setup|onboard|getting|start|install|deploy|release|contribut|develop|runbook|how[-_]?to|faq|guide)/.test(lower)) score += 15;
  return score - depth * 4;
}

async function github<T>(path: string): Promise<{ ok: true; data: T } | { ok: false; status: number }> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "miskontext" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (!res.ok) return { ok: false, status: res.status };
  return { ok: true, data: (await res.json()) as T };
}

export type ImportResult =
  | { ok: true; repo: string; ref: string; docs: Doc[]; found: number }
  | { ok: false; status: number; error: string };

export async function importRepo(ref: RepoRef): Promise<ImportResult> {
  const name = `${ref.owner}/${ref.repo}`;
  const info = await github<{ default_branch: string; private: boolean }>(`/repos/${ref.owner}/${ref.repo}`);
  if (!info.ok) {
    if (info.status === 404) return { ok: false, status: 404, error: `Couldn't find ${name}. Only public repos work for now.` };
    if (info.status === 403 || info.status === 429) return { ok: false, status: 429, error: "GitHub's rate limit was hit. Try again in a few minutes." };
    return { ok: false, status: 502, error: "GitHub didn't answer. Try again." };
  }
  const branch = ref.ref ?? info.data.default_branch;
  const tree = await github<{ tree: { path: string; type: string; size?: number }[]; truncated: boolean }>(
    `/repos/${ref.owner}/${ref.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
  );
  if (!tree.ok) return { ok: false, status: 502, error: `Couldn't read the files on ${branch}.` };

  const prefix = ref.path ? `${ref.path.replace(/\/$/, "")}/` : "";
  const candidates = tree.data.tree
    .filter((t) => t.type === "blob" && t.path.startsWith(prefix) && (t.size ?? 0) > 0 && (t.size ?? 0) < 400_000)
    .map((t) => ({ path: t.path, score: scorePath(t.path.slice(prefix.length)) }))
    .filter((t) => t.score >= 0)
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  if (candidates.length === 0) return { ok: false, status: 404, error: `No Markdown or text docs found in ${name}.` };

  const picked = candidates.slice(0, MAX_IMPORT_DOCS);
  const docs = (
    await Promise.all(
      picked.map(async ({ path }) => {
        const url = `https://raw.githubusercontent.com/${ref.owner}/${ref.repo}/${encodeURIComponent(branch)}/${path
          .split("/")
          .map(encodeURIComponent)
          .join("/")}`;
        const res = await fetch(url);
        if (!res.ok) return null;
        const content = (await res.text()).slice(0, MAX_DOC_CHARS).trim();
        return content ? { name: path.slice(-120), content } : null;
      }),
    )
  ).filter((d): d is Doc => d !== null);

  return { ok: true, repo: name, ref: branch, docs, found: candidates.length };
}
