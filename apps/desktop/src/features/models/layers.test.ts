// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

import { expect, it } from "vitest";
import { groupTensors } from "./layers";

const t = (name: string, ...shape: number[]) => ({ name, dtype: "F32", shape: shape.map(String), elements: shape.reduce((a, b) => a * b, 1) });

it("folds identical numbered blocks and keeps an odd one apart", () => {
  const groups = groupTensors([
    t("embed.weight", 10, 4),
    ...[0, 1, 2].flatMap((i) => [t(`blocks.${i}.attn.weight`, 4, 4), t(`blocks.${i}.attn.bias`, 4)]),
    t("blocks.3.attn.weight", 4, 8),
    t("scale", 1),
  ]);
  expect(groups.map((g) => [g.name, g.repeat, g.parameters])).toEqual([
    ["embed", 1, 40],
    ["blocks.0-2.attn", 3, 60],
    ["blocks.3.attn", 1, 32],
    ["(top level)", 1, 1],
  ]);
  expect(groups[1].tensors.map((x) => x.name)).toEqual(["bias", "weight"]);
});
