// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/** Tensors grouped into the modules their names spell out. Pure, so it is tested. */
import type { TensorInfo } from "@epoch/types/backend";

export type TensorGroup = {
  /** "encoder.layers.0-11.attention": the module path, repeats folded. */
  name: string;
  /** How many identical modules this row stands for. */
  repeat: number;
  /** Tensors in one of them, named within it. */
  tensors: { name: string; shape: string[] }[];
  /** Parameters over all of them. */
  parameters: number;
};

/**
 * One row per module, in file order by first appearance. Numbered siblings
 * with the same tensors (a transformer's blocks) become one row.
 */
export function groupTensors(tensors: readonly TensorInfo[]): TensorGroup[] {
  const modules = new Map<string, TensorInfo[]>();
  for (const t of tensors) {
    const cut = t.name.lastIndexOf(".");
    const module = cut < 0 ? "" : t.name.slice(0, cut);
    modules.set(module, [...(modules.get(module) ?? []), t]);
  }
  type Row = TensorGroup & { template: string; signature: string; index: number | null; first: number };
  const rows: Row[] = [];
  const byKey = new Map<string, Row & { indices: number[] }>();
  for (const [module, list] of modules) {
    const inside = list.map((t) => ({ name: module ? t.name.slice(module.length + 1) : t.name, shape: t.shape })).sort((a, b) => a.name.localeCompare(b.name));
    const parameters = list.reduce((s, t) => s + (t.elements ?? 0), 0);
    // The first number in the path is the block's index.
    const m = /(^|\.)(\d+)(?=\.|$)/.exec(module);
    const template = m ? `${module.slice(0, m.index)}${m[1]}#${module.slice(m.index + m[0].length)}` : module;
    const signature = `${template}|${inside.map((t) => `${t.name}:${t.shape.join("x")}`).join(",")}`;
    const seen = byKey.get(signature);
    if (seen && m) {
      seen.repeat++;
      seen.parameters += parameters;
      seen.indices.push(Number(m[2]));
      continue;
    }
    const row = { name: module || "(top level)", repeat: 1, tensors: inside, parameters, template, signature, index: m ? Number(m[2]) : null, first: rows.length, indices: m ? [Number(m[2])] : [] };
    byKey.set(signature, row);
    rows.push(row);
  }
  return rows.map((r) => {
    const indices = [...(r as Row & { indices: number[] }).indices].sort((a, b) => a - b);
    const together = indices.length > 1 && indices[indices.length - 1] - indices[0] === indices.length - 1;
    const label = together ? `${indices[0]}-${indices[indices.length - 1]}` : indices.join(",");
    return { name: r.repeat > 1 ? r.template.replace("#", label) : r.name, repeat: r.repeat, tensors: r.tensors, parameters: r.parameters };
  });
}

export type DenseWeights = { layers: { in: number; out: number; w: number[][]; b: number[] }[] };

/** The engine's `weights` artifact: one matrix per dense layer. */
export function isDenseWeights(v: unknown): v is DenseWeights {
  const layers = (v as DenseWeights | null)?.layers;
  return (
    Array.isArray(layers) &&
    layers.length > 0 &&
    layers.every((l) => Array.isArray(l?.w) && l.w.length > 0 && l.w.every((r) => Array.isArray(r) && r.every((x) => typeof x === "number")))
  );
}
