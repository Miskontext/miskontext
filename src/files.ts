import { unzipSync } from "fflate";
import type { Doc } from "../shared/schema.ts";

export const MAX_DOCS = 12;
export const MAX_DOC_CHARS = 60_000;
const TEXT_FILE = /\.(md|mdx|txt|markdown|rst)$/i;
const MAX_ZIP_BYTES = 5 * 1024 * 1024;

/** Turns dropped or picked files (text files and .zip archives) into docs. */
export async function readDocFiles(files: File[]): Promise<{ docs: Doc[]; skipped: number }> {
  const docs: Doc[] = [];
  let skipped = 0;
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      if (file.size > MAX_ZIP_BYTES) {
        skipped++;
        continue;
      }
      const result = await docsFromZip(file);
      docs.push(...result.docs);
      skipped += result.skipped;
    } else if (TEXT_FILE.test(file.name)) {
      docs.push({ name: file.name, content: (await file.text()).slice(0, MAX_DOC_CHARS) });
    } else {
      skipped++;
    }
  }
  return { docs, skipped };
}

async function docsFromZip(file: File): Promise<{ docs: Doc[]; skipped: number }> {
  let skipped = 0;
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (entry) => {
      const hidden = /(^|\/)(__MACOSX|\.)/.test(entry.name);
      const isDir = entry.name.endsWith("/");
      if (hidden || isDir) return false;
      if (!TEXT_FILE.test(entry.name)) {
        skipped++;
        return false;
      }
      return true;
    },
  });
  const paths = Object.keys(entries).sort();
  // Drop a single top-level folder ("handoff/brief.md" -> "brief.md").
  const top = paths[0]?.split("/")[0];
  const sharedTop = top && paths.every((p) => p.startsWith(`${top}/`)) ? `${top}/` : "";
  const decoder = new TextDecoder();
  const docs = paths.map((p) => ({
    name: p.slice(sharedTop.length).slice(-120),
    content: decoder.decode(entries[p]).slice(0, MAX_DOC_CHARS),
  }));
  return { docs, skipped };
}
