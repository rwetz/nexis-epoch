import { describe, expect, it } from "vitest";
import { parseTags, sameNotes } from "./notesModel";

describe("parseTags", () => {
  it("trims, drops empties and case-insensitive repeats", () => {
    expect(parseTags(" baseline, lr ,, LR,  big data ")).toEqual(["baseline", "lr", "big data"]);
    expect(parseTags("")).toEqual([]);
  });
});

describe("sameNotes", () => {
  const a = { note: "x", tags: ["a", "b"], pinned: false };
  it("compares every field, tags in order", () => {
    expect(sameNotes(a, { ...a, tags: ["a", "b"] })).toBe(true);
    expect(sameNotes(a, { ...a, tags: ["b", "a"] })).toBe(false);
    expect(sameNotes(a, { ...a, pinned: true })).toBe(false);
    expect(sameNotes(a, { ...a, note: "y" })).toBe(false);
  });
});
