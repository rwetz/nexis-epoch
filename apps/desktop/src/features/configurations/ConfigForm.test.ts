import { describe, expect, it } from "vitest";
import type { FieldState, FormField } from "@epoch/types/backend";
import { fieldId, schemaDirective, splitFields } from "./ConfigForm";

describe("schemaDirective", () => {
  it("finds #:schema among the leading comments only", () => {
    expect(schemaDirective("# My config\n#:schema ./s.json\n[train]\n")).toBe("./s.json");
    expect(schemaDirective("\n\n#:schema  a/b.json  \n")).toBe("a/b.json");
    expect(schemaDirective("x = 1\n#:schema ./s.json\n")).toBeNull();
    expect(schemaDirective("# just a comment\n")).toBeNull();
  });
});

describe("splitFields", () => {
  const f = (section: string, key: string): FormField => ({ section, key, label: key, help: null, input: { kind: "string" }, default: null });
  it("separates keys in the file from the rest, keeping schema order", () => {
    const fields = [f("train", "a"), f("train", "b"), f("", "c")];
    const states = new Map<string, FieldState>([
      ["train.b", { id: "train.b", present: true, display: "1", issue: null, line: 3 }],
      ["c", { id: "c", present: true, display: "x", issue: null, line: 1 }],
    ]);
    const { present, absent } = splitFields(fields, states);
    expect(present.map(fieldId)).toEqual(["train.b", "c"]);
    expect(absent.map(fieldId)).toEqual(["train.a"]);
  });
});
