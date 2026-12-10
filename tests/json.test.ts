import { describe, expect, it } from "vitest";
import { extractJson } from "../netlify/lib/json.ts";

describe("extractJson", () => {
  it("parses a plain JSON reply", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
  });

  it("ignores reasoning tags, fences and preamble", () => {
    const reply = '<think>let me see {"x":2}</think>Here you go:\n```json\n{"a":{"b":[1,2]}}\n```';
    expect(extractJson(reply)).toEqual({ a: { b: [1, 2] } });
  });

  it("throws when there is no JSON object", () => {
    expect(() => extractJson("sorry, I can't")).toThrow();
  });
});
