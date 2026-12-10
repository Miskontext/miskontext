import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { readDocFiles } from "../src/files.ts";

const zipFile = (entries: Record<string, string>, name = "docs.zip") =>
  new File([zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, strToU8(v)])))], name);

describe("readDocFiles", () => {
  it("reads text files out of a zip and drops the shared top folder", async () => {
    const { docs, skipped } = await readDocFiles([
      zipFile({ "handoff/brief.md": "# Brief", "handoff/notes.txt": "notes", "handoff/logo.png": "x" }),
    ]);
    expect(docs.map((d) => d.name)).toEqual(["brief.md", "notes.txt"]);
    expect(docs[0]?.content).toBe("# Brief");
    expect(skipped).toBe(1);
  });

  it("ignores macOS metadata and hidden files", async () => {
    const { docs } = await readDocFiles([zipFile({ "a.md": "A", "__MACOSX/._a.md": "junk", ".hidden.md": "h" })]);
    expect(docs.map((d) => d.name)).toEqual(["a.md"]);
  });

  it("mixes plain files and zips, skipping other types", async () => {
    const { docs, skipped } = await readDocFiles([
      new File(["readme"], "README.md"),
      new File(["x"], "photo.jpg"),
      zipFile({ "guide.md": "guide" }),
    ]);
    expect(docs.map((d) => d.name)).toEqual(["README.md", "guide.md"]);
    expect(skipped).toBe(1);
  });
});
