/**
 * Laying out an ONNX graph for the architecture view: a layered drawing,
 * top to bottom. Pure, so it is unit-tested; the component only paints.
 *
 * - Each node's layer is its longest distance from a graph input (ONNX
 *   stores nodes in topological order, so one pass suffices; an edge from
 *   a node that appears later is ignored for ranking).
 * - Within a layer, nodes are ordered by the mean position of their
 *   parents (one barycentre sweep), which removes most crossings in the
 *   chain-with-branches shapes real models have.
 * - `Constant` nodes are folded away: they feed shapes and scalars, not
 *   data, and would double the drawing for little information.
 */
import type { OnnxNode, TensorInfo } from "@epoch/types/backend";

export const NODE_W = 136;
export const NODE_H = 36;
export const GAP_X = 16;
export const GAP_Y = 44;
/** More nodes than this are not drawn (the operator summary still is). */
export const MAX_DRAWN = 600;

export type GraphBox = {
  id: number;
  kind: "input" | "op" | "output";
  /** Operator type, or the value's name for inputs/outputs. */
  title: string;
  /** A second line: the first weight's shape, or the value's shape. */
  subtitle: string | null;
  /** For the hover title. */
  tooltip: string;
  layer: number;
  x: number;
  y: number;
};

export type GraphEdge = { from: number; to: number };

export type GraphLayout = {
  boxes: GraphBox[];
  edges: GraphEdge[];
  width: number;
  height: number;
  /** `Constant` nodes not drawn. */
  folded: number;
  /** Nodes left out because of [`MAX_DRAWN`]. */
  cut: number;
};

const shapeText = (t: TensorInfo) => (t.shape.length ? `[${t.shape.join("×")}]` : "scalar");

export function layoutGraph(
  nodes: readonly OnnxNode[],
  inputs: readonly TensorInfo[],
  outputs: readonly TensorInfo[],
  weights: readonly TensorInfo[] = [],
): GraphLayout {
  const weightShape = new Map(weights.map((w) => [w.name, w]));
  const boxes: GraphBox[] = [];
  const edges: GraphEdge[] = [];
  const producer = new Map<string, number>();
  const parents: number[][] = [];

  const add = (b: Omit<GraphBox, "id" | "layer" | "x" | "y">, preds: number[]) => {
    const id = boxes.length;
    const layer = preds.length ? Math.max(...preds.map((p) => boxes[p].layer)) + 1 : 0;
    boxes.push({ ...b, id, layer, x: 0, y: 0 });
    parents.push(preds);
    for (const p of preds) edges.push({ from: p, to: id });
    return id;
  };

  for (const t of inputs) {
    producer.set(t.name, add({ kind: "input", title: t.name, subtitle: `${t.dtype} ${shapeText(t)}`, tooltip: `input ${t.name}: ${t.dtype} ${shapeText(t)}` }, []));
  }
  let folded = 0;
  let cut = 0;
  const constants = new Set<string>();
  for (const n of nodes) {
    if (n.op === "Constant" && n.domain === "") {
      folded++;
      for (const o of n.outputs) constants.add(o);
      continue;
    }
    if (boxes.length - inputs.length >= MAX_DRAWN) {
      cut++;
      continue;
    }
    const preds = [...new Set(n.inputs.map((i) => producer.get(i)).filter((p): p is number => p !== undefined))];
    const w = n.params.map((p) => weightShape.get(p)).find((t) => t !== undefined);
    const lines = [
      `${n.domain ? `${n.domain}.` : ""}${n.op}${n.name ? ` (${n.name})` : ""}`,
      n.inputs.length ? `in: ${n.inputs.filter((i) => !constants.has(i)).join(", ")}` : "",
      n.params.length ? `weights: ${n.params.join(", ")}` : "",
      n.outputs.length ? `out: ${n.outputs.join(", ")}` : "",
    ].filter(Boolean);
    const id = add({ kind: "op", title: n.op, subtitle: w ? shapeText(w) : null, tooltip: lines.join("\n") }, preds);
    for (const o of n.outputs) producer.set(o, id);
  }
  for (const t of outputs) {
    const p = producer.get(t.name);
    add({ kind: "output", title: t.name, subtitle: `${t.dtype} ${shapeText(t)}`, tooltip: `output ${t.name}: ${t.dtype} ${shapeText(t)}` }, p === undefined ? [] : [p]);
  }

  // Order within layers: first appearance, then one barycentre sweep.
  const layers: number[][] = [];
  for (const b of boxes) (layers[b.layer] ??= []).push(b.id);
  const position = new Map<number, number>();
  for (const layer of layers) {
    if (!layer) continue;
    const centre = (id: number) => {
      const ps = parents[id].filter((p) => position.has(p));
      return ps.length ? ps.reduce((s, p) => s + position.get(p)!, 0) / ps.length : Number.POSITIVE_INFINITY;
    };
    const keyed = layer.map((id, i) => ({ id, c: centre(id), i }));
    keyed.sort((a, b) => (a.c === b.c ? a.i - b.i : a.c - b.c));
    keyed.forEach((k, i) => position.set(k.id, i));
    layer.splice(0, layer.length, ...keyed.map((k) => k.id));
  }

  const widest = Math.max(1, ...layers.map((l) => l?.length ?? 0));
  const width = widest * NODE_W + (widest - 1) * GAP_X;
  for (const layer of layers) {
    if (!layer) continue;
    const row = layer.length * NODE_W + (layer.length - 1) * GAP_X;
    const left = (width - row) / 2;
    layer.forEach((id, i) => {
      boxes[id].x = left + i * (NODE_W + GAP_X);
      boxes[id].y = boxes[id].layer * (NODE_H + GAP_Y);
    });
  }
  const height = layers.length ? layers.length * NODE_H + (layers.length - 1) * GAP_Y : 0;
  return { boxes, edges, width, height, folded, cut };
}

/** An edge as an SVG path: bottom-centre of the source to top-centre of the target. */
export function edgePath(a: GraphBox, b: GraphBox): string {
  const x1 = a.x + NODE_W / 2;
  const y1 = a.y + NODE_H;
  const x2 = b.x + NODE_W / 2;
  const y2 = b.y;
  const my = (y1 + y2) / 2;
  return `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
}

/** Bar width for a layer of `units`, on a log scale so 4 and 4096 both read. */
export function unitsWidth(units: number | null, max: number): number {
  if (!units || units <= 0 || max <= 0) return 0.25;
  return 0.15 + 0.85 * (Math.log2(units + 1) / Math.log2(max + 1));
}
