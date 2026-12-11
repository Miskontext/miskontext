import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { suggestTasks, toTask } from "../src/suggest.ts";
import { LANTERN, NORTHWIND } from "../src/samples/index.ts";

describe("task suggestions", () => {
  it("turns headings into tasks", () => {
    expect(toTask("## Deploying to production")).toBe("Deploy to production");
    expect(toTask("How to request a refund")).toBe("Request a refund");
    expect(toTask("### 2. Setting up the dev environment:")).toBe("Set up the dev environment");
    expect(toTask("Getting started")).toBe("Set up the project on a new laptop");
    expect(toTask("Release process")).toBe("Ship a new release");
    expect(toTask("Rotate the API keys")).toBe("Rotate the API keys");
  });

  it("skips headings that aren't tasks", () => {
    for (const h of ["Introduction", "License", "Table of contents", "FAQ", "Contributors", "Installation requirements", "Overview:", "Colors", "Type"]) {
      expect(toTask(h), h).toBeNull();
    }
  });

  it("finds a few distinct tasks in real doc sets, and nothing in empty ones", () => {
    for (const docs of [LANTERN.docs, NORTHWIND.docs]) {
      const tasks = suggestTasks(docs);
      expect(tasks.length).toBeLessThanOrEqual(4);
      expect(new Set(tasks).size).toBe(tasks.length);
    }
    const dir = "examples/freelance-handoff";
    const freelance = readdirSync(dir)
      .filter((f) => f.endsWith(".md"))
      .map((name) => ({ name, content: readFileSync(`${dir}/${name}`, "utf8") }));
    expect(Array.isArray(suggestTasks(freelance))).toBe(true);
    expect(suggestTasks([{ name: "a.md", content: "just some text\nno headings" }])).toEqual([]);
  });
});
