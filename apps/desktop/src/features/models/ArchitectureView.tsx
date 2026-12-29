/**
 * The architecture view: an ONNX graph drawn from the file's node list
 * (epoch-core `model_file`), or a run's network as its config describes it
 * (epoch-core `nexis_ml::architecture`). Layout is in architecture.ts.
 */
import * as React from "react";
import { cn, SceneEnter, SectionLabel } from "@nexis/design";
import { formatCount } from "@epoch/lib/format";
import type { ConfigArchitecture, LayerKind, ModelFileInfo } from "@epoch/types/backend";
import { edgePath, layoutGraph, NODE_H, NODE_W, unitsWidth } from "./architecture";

export function OnnxGraphView({ info }: { info: ModelFileInfo }) {
  const onnx = info.onnx;
  const layout = React.useMemo(
    () => (onnx ? layoutGraph(onnx.nodes, onnx.inputs, onnx.outputs, info.tensors) : null),
    [onnx, info.tensors],
  );
  if (!onnx || !layout || layout.boxes.length === 0) return null;
  const pad = 8;
  const notes = [
    layout.folded > 0 && `${formatCount(layout.folded)} Constant node${layout.folded === 1 ? "" : "s"} folded`,
    (layout.cut > 0 || onnx.nodesTruncated) && `the first ${formatCount(layout.boxes.length)} of ${formatCount(onnx.nodeCount)} nodes drawn`,
  ].filter(Boolean);
  return (
    <SceneEnter className="flex flex-col gap-1.5">
      <SectionLabel>Architecture · {formatCount(onnx.nodeCount)} nodes</SectionLabel>
      <div className="nexis-scrollbar max-h-[520px] overflow-auto rounded-lg border border-border/60 bg-card/40">
        <svg
          role="img"
          aria-label={`Graph of ${onnx.graphName || info.path}: ${onnx.nodeCount} operators`}
          width={layout.width + pad * 2}
          height={layout.height + pad * 2}
          className="mx-auto block"
        >
          <g transform={`translate(${pad},${pad})`}>
            {layout.edges.map((e, i) => (
              <path key={i} d={edgePath(layout.boxes[e.from], layout.boxes[e.to])} className="fill-none stroke-border" strokeWidth={1.25} />
            ))}
            {layout.boxes.map((b) => (
              <g key={b.id} transform={`translate(${b.x},${b.y})`}>
                <title>{b.tooltip}</title>
                <rect
                  width={NODE_W}
                  height={NODE_H}
                  rx={b.kind === "op" ? 7 : NODE_H / 2}
                  className={cn(b.kind === "op" ? "fill-card stroke-border" : "fill-muted stroke-border")}
                  strokeDasharray={b.kind === "op" ? undefined : "3 3"}
                />
                <text x={NODE_W / 2} y={b.subtitle ? 15 : 22} textAnchor="middle" className="fill-foreground font-mono text-[11px]">
                  {clip(b.title, 18)}
                </text>
                {b.subtitle && (
                  <text x={NODE_W / 2} y={28} textAnchor="middle" className="fill-muted-foreground font-mono text-[9.5px]">
                    {clip(b.subtitle, 22)}
                  </text>
                )}
              </g>
            ))}
          </g>
        </svg>
      </div>
      {notes.length > 0 && <p className="px-1 text-[11px] text-muted-foreground">{notes.join(" · ")}. Hover a node for its inputs and weights.</p>}
    </SceneEnter>
  );
}

function clip(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

const KIND_LABEL: Record<LayerKind, string> = {
  input: "input",
  dense: "dense",
  conv: "conv",
  embedding: "embed",
  attention: "block",
  output: "output",
};

const FAMILY: Record<ConfigArchitecture["family"], string> = {
  mlp: "Multilayer perceptron",
  cnn: "Convolutional network",
  transformer: "Character transformer",
};

/** A run's network as a stack of layers, bar width ∝ log(width). */
export function ConfigArchitectureView({ arch }: { arch: ConfigArchitecture }) {
  const max = Math.max(1, ...arch.layers.map((l) => l.units ?? 0));
  return (
    <SceneEnter className="flex flex-col gap-1.5">
      <SectionLabel>Architecture · {FAMILY[arch.family]}</SectionLabel>
      <ol aria-label="Layers, input to output" className="flex flex-col items-stretch gap-1 rounded-lg border border-border/60 bg-card/40 p-2">
        {arch.layers.map((l, i) => {
          const edge = l.kind === "input" || l.kind === "output";
          return (
            <li key={i} className="grid grid-cols-[3.5rem_1fr] items-center gap-2 text-[11px]">
              <span className="text-right font-mono text-[10px] text-muted-foreground uppercase">{KIND_LABEL[l.kind]}</span>
              <div className="flex min-w-0 flex-col items-center gap-0.5">
                <div
                  className={cn(
                    "flex h-6 min-w-24 items-center justify-center gap-1.5 rounded-md border px-2",
                    edge ? "border-dashed border-border bg-muted/50" : "border-border bg-muted",
                  )}
                  style={{ width: `${Math.round(unitsWidth(l.units, max) * 100)}%` }}
                >
                  <span className="truncate font-medium text-foreground">{l.label}</span>
                  {l.units !== null && <span className="shrink-0 font-mono tabular-nums text-muted-foreground">{formatCount(l.units)}</span>}
                  {l.repeat > 1 && <span className="shrink-0 font-mono tabular-nums text-muted-foreground">×{l.repeat}</span>}
                </div>
                {l.detail && <span className="max-w-full truncate text-[10.5px] text-muted-foreground" title={l.detail}>{l.detail}</span>}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="px-1 text-[11px] text-muted-foreground">From the run's config. Activations and normalization aren't recorded there, so they aren't drawn.</p>
    </SceneEnter>
  );
}
