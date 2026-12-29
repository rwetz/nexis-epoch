// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

import { describe, expect, it } from "vitest";
import { defaultTarget, newStep, parsePipeline, serializePipeline, STEPS, type StepKind } from "./steps";

const columns = [
  { name: "id", dataType: "BIGINT" },
  { name: "odd name", dataType: "VARCHAR" },
];

describe("pipeline files", () => {
  it("round-trips every kind of step", () => {
    const pipeline = { source: "data/x.csv", steps: (Object.keys(STEPS) as StepKind[]).map((k) => newStep(k, columns)) };
    expect(parsePipeline(serializePipeline(pipeline))).toEqual(pipeline);
  });

  it.each([
    ["{", "valid JSON"],
    ['{"a":1}', "isn't an Epoch pipeline"],
    ['{"epochPipeline":9,"source":"x","steps":[]}', "newer version"],
    ['{"epochPipeline":1,"source":"x","steps":[{"kind":"distinct"},{"kind":"limit","rows":"all"}]}', "Step 2"],
    ['{"epochPipeline":1,"source":"x","steps":[{"kind":"toString"}]}', "Step 1"],
  ])("refuses %s", (text, message) => {
    expect(() => parsePipeline(text)).toThrow(message);
  });

  it("names the result after the table", () => {
    expect(defaultTarget("data/shop.db::my orders")).toBe("data/my_orders-prepared.parquet");
    expect(defaultTarget("train.csv")).toBe("train-prepared.parquet");
  });
});
