import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { Doc } from "../../shared/schema.ts";

// Imports one public web page (a wiki page, a docs page, a raw .md file) as a doc.
// The server fetches it, so the URL is checked hard: https only, normal ports,
// and every address it resolves to (and every redirect) must be public.

const MAX_BYTES = 2_000_000;
const MAX_DOC_CHARS = 60_000;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 10_000;

export type PageResult = { ok: true; doc: Doc; url: string } | { ok: false; status: number; error: string };

/** True for loopback, private, link-local, CGNAT, multicast and other non-public addresses. */
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number) as [number, number];
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (v === 6) {
    const lower = ip.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]!);
    return (
      lower === "::" || lower === "::1" ||
      lower.startsWith("fc") || lower.startsWith("fd") ||
      lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb") ||
      lower.startsWith("ff")
    );
  }
  return true;
}

/** Checks a URL is safe for the server to fetch. Returns an error message, or null if fine. */
export async function checkPublicUrl(url: URL): Promise<string | null> {
  if (url.protocol !== "https:") return "Use an https:// link.";
  if (url.port && url.port !== "443") return "Use a normal https link (no custom port).";
  if (url.username || url.password) return "Links with a username or password aren't supported.";
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return "That link isn't public.";
  }
  let addresses: string[];
  try {
    addresses = isIP(host) ? [host] : (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);
  } catch {
    return "Couldn't find that website. Check the link.";
  }
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) return "That link isn't public.";
  return null;
}

/** github.com/<o>/<r>/blob/<ref>/<path> → the raw file, so imports get Markdown instead of GitHub's page. */
export function rawGithubUrl(url: URL): URL {
  if (url.hostname !== "github.com") return url;
  const [owner, repo, kind, ...rest] = url.pathname.split("/").filter(Boolean);
  if (kind !== "blob" || !owner || !repo || rest.length < 2) return url;
  return new URL(`https://raw.githubusercontent.com/${owner}/${repo}/${rest.join("/")}`);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

/** A readable Markdown-ish text version of an HTML page: headings, lists, paragraphs, code. */
export function htmlToText(html: string): { title: string | null; text: string } {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  let body = html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? html.match(/<article[\s\S]*?<\/article>/i)?.[0] ?? html;
  body = body
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|svg|template|iframe|head|nav|footer|form)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n: string, t: string) => `\n\n${"#".repeat(Number(n))} ${t}\n\n`)
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, t: string) => `\n\n\`\`\`\n${t.replace(/<[^>]+>/g, "")}\n\`\`\`\n\n`)
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, "`$1`")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|ul|ol|table|tr|blockquote|dd|dt)>/gi, "\n\n")
    .replace(/<(td|th)[^>]*>/gi, " | ")
    .replace(/<[^>]+>/g, "");
  const text = decodeEntities(body)
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title: title ? decodeEntities(title.replace(/\s+/g, " ").trim()) : null, text };
}

/** A short, readable file name for the doc, e.g. "docs.example.com-setup.md". */
export function docNameFor(url: URL, title: string | null): string {
  const file = url.pathname.split("/").filter(Boolean).pop();
  if (file && /\.(md|mdx|markdown|txt|rst)$/i.test(file)) return file.slice(-120);
  const base = (title || `${url.hostname}${url.pathname}`)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${base || url.hostname}.md`;
}

async function readCapped(res: Response): Promise<string | null> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export async function importPage(input: string): Promise<PageResult> {
  let url: URL;
  try {
    url = rawGithubUrl(new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`));
  } catch {
    return { ok: false, status: 400, error: "That doesn't look like a link." };
  }

  let res: Response | null = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const problem = await checkPublicUrl(url);
    if (problem) return { ok: false, status: 400, error: problem };
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "User-Agent": "miskontext-docs-import", Accept: "text/html,text/markdown,text/plain;q=0.9" },
      });
    } catch {
      return { ok: false, status: 502, error: "Couldn't reach that page. Is it public?" };
    }
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!next) break;
    url = new URL(next, url);
    res = null;
  }
  if (!res) return { ok: false, status: 400, error: "That link redirects too many times." };
  if (res.status === 401 || res.status === 403) {
    return { ok: false, status: 400, error: "That page needs a login. Only public pages can be imported." };
  }
  if (!res.ok) return { ok: false, status: 400, error: `That page answered with an error (${res.status}).` };

  const type = (res.headers.get("content-type") ?? "").toLowerCase();
  const isHtml = type.includes("html");
  if (!isHtml && !type.startsWith("text/") && !type.includes("markdown")) {
    return { ok: false, status: 400, error: "That link isn't a web page or text file." };
  }
  const raw = await readCapped(res);
  if (raw === null) return { ok: false, status: 400, error: "That page is too big to import." };

  const { title, text } = isHtml ? htmlToText(raw) : { title: null, text: raw.trim() };
  if (text.length < 40) return { ok: false, status: 400, error: "Couldn't find any text on that page." };
  return {
    ok: true,
    url: url.toString(),
    doc: { name: docNameFor(url, title), content: text.slice(0, MAX_DOC_CHARS) },
  };
}
