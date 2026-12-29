// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

import { describe, expect, it } from "vitest";
import type { IndexedRun } from "@epoch/types/backend";
import { flattenConfig, groupRuns, metricRows, parallelAxes, settingRows } from "./compare";

const run = (runId: string, last: Record<string, number>, extra: Partial<IndexedRun> = {}) =>
  ({
    runId,
    runDir: runId,
    projectDir: "C:\\p",
    tags: [],
    status: "ok",
    metrics: Object.fromEntries(Object.entries(last).map(([k, v]) => [k, { last: v, min: v, max: v, count: 1 }])),
    ...extra,
  }) as unknown as IndexedRun;

const a = flattenConfig({ derived: { task: "x" }, engine: "axon", train: { lr: 0.1, epochs: 5 }, model: { hidden: [16, 8] } });
const b = flattenConfig({ engine: "axon", train: { lr: 0.0001, epochs: 5, seed: 1 }, model: { hidden: [16] } });

describe("comparing runs", () => {
  it("lines up settings and marks what differs", () => {
    expect(a).toEqual({ engine: "axon", "train.lr": 0.1, "train.epochs": 5, "model.hidden": "16, 8" });
    const differing = settingRows([a, b]).filter((r) => r.differs);
    expect(differing.map((r) => r.key)).toEqual(["model.hidden", "train.lr", "train.seed"]);
    expect(differing[2].values).toEqual([undefined, 1]);
  });

  it("knows which way each metric improves, and never picks between ties", () => {
    const rows = metricRows([run("1", { "loss/val": 0.2, "acc/val": 1, mem: 3 }), run("2", { "loss/val": 0.1, "acc/val": 1, mem: 1 })]);
    expect(Object.fromEntries(rows.map((r) => [r.name, r.best]))).toEqual({ "loss/val": [1], "acc/val": [], mem: [] });
  });

  it("gives axes only to what varies, on a log scale over decades", () => {
    const axes = parallelAxes([run("1", { "loss/val": 0.2 }), run("2", {})], [a, b]);
    // One run has no loss, so that axis has nothing to compare.
    expect(axes.map((x) => [x.key, x.log])).toEqual([["model.hidden", false], ["train.lr", true]]);
    expect(axes[1].positions).toEqual([1, 0]);
  });

  it("groups runs, listing one with two tags in both", () => {
    const runs = [run("1", {}, { tags: ["x", "y"] }), run("2", {})];
    expect(groupRuns(runs, "tag").map((g) => [g.key, g.runs.length])).toEqual([["x", 1], ["y", 1], ["No tag", 1]]);
  });
});
