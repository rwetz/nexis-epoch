// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * The network a run learned, drawn from the engine's per-epoch `weights`
 * artifact: a heatmap per layer (one row per unit, one column per input),
 * scrubbable by epoch, so you can watch the weights move.
 */
import * as React from "react";
import { resolveCssColor, SectionLabel, Slider, useTheme } from "@nexis/design";
import { ErrorState, LoadingState } from "@epoch/components/states";
import { api } from "@epoch/lib/api";
import { formatMetric } from "@epoch/lib/format";
import type { ArtifactInfo, RunDetail } from "@epoch/types/backend";
import { type DenseWeights, isDenseWeights } from "./layers";

/** "rgb(…)", or whatever the browser resolves to, as three numbers. */
function rgb(color: string): [number, number, number] {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

function LayerHeatmap({ weights, max, label }: { weights: number[][]; max: number; label: string }) {
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const { paletteEpoch, resolvedMode } = useTheme();
  const rows = weights.length;
  const columns = weights[0].length;
  React.useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const [zero, plus, minus] = ["--card", "--series-1", "--series-2"].map((v) => rgb(resolveCssColor(`var(${v})`)));
    const image = ctx.createImageData(columns, rows);
    weights.forEach((row, r) =>
      row.forEach((w, c) => {
        const strength = Math.sqrt(Math.min(1, Math.abs(w) / max));
        const to = w >= 0 ? plus : minus;
        const at = (r * columns + c) * 4;
        for (let i = 0; i < 3; i++) image.data[at + i] = zero[i] + (to[i] - zero[i]) * strength;
        image.data[at + 3] = 255;
      }),
    );
    ctx.putImageData(image, 0, 0);
  }, [weights, max, rows, columns, paletteEpoch, resolvedMode]);
  return (
    <canvas
      ref={canvas}
      width={columns}
      height={rows}
      role="img"
      aria-label={label}
      className="w-full rounded-md border border-border/60 [image-rendering:pixelated]"
      style={{ height: Math.min(180, Math.max(28, rows * 9)) }}
    />
  );
}

export function WeightsView({ detail }: { detail: RunDetail }) {
  const epochs = React.useMemo(
    () => detail.artifacts.filter((a): a is ArtifactInfo & { path: string } => a.kind === "weights" && a.exists && a.path !== null).sort((a, b) => (a.epoch ?? 0) - (b.epoch ?? 0)),
    [detail],
  );
  const [index, setIndex] = React.useState(epochs.length - 1);
  React.useEffect(() => setIndex(epochs.length - 1), [epochs.length]);
  const [state, setState] = React.useState<{ weights?: DenseWeights; error?: unknown } | null>(null);
  const current = epochs[index];
  React.useEffect(() => {
    if (!current) return;
    let cancelled = false;
    api.experimentArtifact(detail.record.dir, current.path).then(
      (v) => !cancelled && setState(isDenseWeights(v) ? { weights: v } : { error: new Error("These weights aren't in a form Epoch can draw.") }),
      (error: unknown) => !cancelled && setState({ error }),
    );
    return () => {
      cancelled = true;
    };
  }, [current, detail.record.dir]);

  if (!current) return null;
  const layers = state?.weights?.layers;
  // One scale for the whole network, so layers can be compared.
  const max = Math.max(1e-9, ...(layers ?? []).map((l) => l.w.reduce((m, r) => r.reduce((n, x) => Math.max(n, Math.abs(x)), m), 0)));
  return (
    <div className="flex flex-col gap-1.5">
      <SectionLabel>Weights</SectionLabel>
      <div className="flex items-center gap-3 px-1 text-[11px] text-muted-foreground tabular-nums">
        <span className="shrink-0">epoch {current.epoch ?? "?"}</span>
        {epochs.length > 1 && <Slider value={[index]} min={0} max={epochs.length - 1} step={1} onValueChange={([v]) => setIndex(v)} aria-label="Epoch of the weights" className="flex-1" />}
        <span className="shrink-0">
          <span className="text-(--series-2)">-{formatMetric(max)}</span> to <span className="text-(--series-1)">{formatMetric(max)}</span>
        </span>
      </div>
      {state?.error ? (
        <ErrorState error={state.error} />
      ) : !layers ? (
        <LoadingState />
      ) : (
        <div className="flex flex-col gap-3 rounded-lg border border-border/60 p-3">
          {layers.map((l, i) => {
            // Stored one row per input; drawn one row per unit when that is
            // the smaller side, so a wide layer stays a wide strip.
            const flip = l.w.length > l.w[0].length;
            const drawn = flip ? l.w[0].map((_, c) => l.w.map((r) => r[c])) : l.w;
            const name = i === layers.length - 1 ? "Output" : `Hidden ${i + 1}`;
            return (
              <figure key={i} className="flex flex-col gap-1">
                <figcaption className="flex text-[11px]">
                  <span className="font-medium">{name}</span>
                  <span className="ml-auto text-muted-foreground tabular-nums">
                    {l.in} in, {l.out} out
                  </span>
                </figcaption>
                <LayerHeatmap weights={drawn} max={max} label={`${name} weights, ${l.in} inputs by ${l.out} units`} />
              </figure>
            );
          })}
        </div>
      )}
    </div>
  );
}
