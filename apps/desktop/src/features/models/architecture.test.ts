import { describe, expect, it } from "vitest";
import type { OnnxNode, TensorInfo } from "@epoch/types/backend";
import { edgePath, layoutGraph, MAX_DRAWN, NODE_H, unitsWidth } from "./architecture";

const t = (name: string, shape: string[] = ["batch", "3"]): TensorInfo => ({ name, dtype: "float32", shape, elements: null });
const node = (op: string, inputs: string[], outputs: string[], params: string[] = []): OnnxNode => ({
  name: "",
  op,
  domain: "",
  inputs,
  params,
  outputs,
});

describe("layoutGraph", () => {
  it("lays a chain out top to bottom", () => {
    const g = layoutGraph(
      [node("Gemm", ["x"], ["h"], ["w"]), node("Relu", ["h"], ["a"]), node("Gemm", ["a"], ["y"], ["w2"])],
      [t("x")],
      [t("y")],
      [t("w", ["16", "3"])],
    );
    expect(g.boxes.map((b) => [b.kind, b.title, b.layer])).toEqual([
      ["input", "x", 0],
      ["op", "Gemm", 1],
      ["op", "Relu", 2],
      ["op", "Gemm", 3],
      ["output", "y", 4],
    ]);
    expect(g.boxes[1].subtitle).toBe("[16×3]");
    expect(g.edges).toHaveLength(4);
    expect(new Set(g.boxes.map((b) => b.x)).size).toBe(1);
    expect(g.height).toBe(5 * NODE_H + 4 * 44);
  });

  it("ranks a branch by its longest path and folds constants", () => {
    // x → A → B → Add ; x → Add (skip connection); Constant feeds Reshape.
    const g = layoutGraph(
      [
        node("Constant", [], ["shape"]),
        node("A", ["x"], ["a"]),
        node("B", ["a"], ["b"]),
        node("Add", ["b", "x"], ["s"]),
        node("Reshape", ["s", "shape"], ["y"]),
      ],
      [t("x")],
      [t("y")],
    );
    expect(g.folded).toBe(1);
    const add = g.boxes.find((b) => b.title === "Add")!;
    expect(add.layer).toBe(3);
    expect(g.edges.filter((e) => e.to === add.id)).toHaveLength(2);
    const reshape = g.boxes.find((b) => b.title === "Reshape")!;
    expect(g.edges.filter((e) => e.to === reshape.id)).toHaveLength(1);
  });

  it("puts parallel nodes side by side and stops drawing at the cap", () => {
    const g = layoutGraph([node("L", ["x"], ["l"]), node("R", ["x"], ["r"]), node("Cat", ["l", "r"], ["y"])], [t("x")], [t("y")]);
    const [l, r] = ["L", "R"].map((n) => g.boxes.find((b) => b.title === n)!);
    expect(l.layer).toBe(r.layer);
    expect(l.x).toBeLessThan(r.x);
    expect(g.width).toBeGreaterThan(l.x);

    const many = Array.from({ length: MAX_DRAWN + 5 }, (_, i) => node("Relu", [i ? `v${i - 1}` : "x"], [`v${i}`]));
    const big = layoutGraph(many, [t("x")], []);
    expect(big.cut).toBe(5);
    expect(big.boxes).toHaveLength(MAX_DRAWN + 1);
  });

  it("draws edges between box edges", () => {
    const g = layoutGraph([node("Relu", ["x"], ["y"])], [t("x")], [t("y")]);
    expect(edgePath(g.boxes[0], g.boxes[1])).toMatch(/^M\d+(\.\d+)?,36 C/);
  });
});

describe("unitsWidth", () => {
  it("is monotonic and bounded", () => {
    expect(unitsWidth(null, 64)).toBe(0.25);
    expect(unitsWidth(64, 64)).toBeCloseTo(1);
    expect(unitsWidth(4, 64)).toBeLessThan(unitsWidth(16, 64));
    expect(unitsWidth(1, 4096)).toBeGreaterThan(0.15);
  });
});
