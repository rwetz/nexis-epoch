// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * The ticked runs side by side: which settings differ and what came of it.
 * The parallel coordinates view does the same for every run at once.
 */
import * as React from "react";
import { cn, GlidingTabs, Icon, Label, Switch } from "@nexis/design";
import { useApp } from "@epoch/app/store";
import { PanelToolbar, ToolbarTitle } from "@epoch/components/PanelToolbar";
import { EmptyState, ErrorState, LoadingState, useAsync } from "@epoch/components/states";
import { definePanel, noParams } from "@epoch/features/workspace/registry";
import { api } from "@epoch/lib/api";
import { formatMetric } from "@epoch/lib/format";
import type { IndexedRun } from "@epoch/types/backend";
import { flattenConfig, metricRows, parallelAxes, type Setting, settingRows } from "./compare";
import { SeriesSwatch } from "./ExperimentExplorerPanel";
import { runLabel, runParts, useExperiments } from "./store";

const settingText = (v: Setting | undefined) => (v === undefined ? "–" : typeof v === "number" ? String(v) : String(v) || "empty");

function ComparisonTable({ runs, configs }: { runs: IndexedRun[]; configs: Record<string, Setting>[] }) {
  const [onlyDiffering, setOnlyDiffering] = React.useState(true);
  const all = settingRows(configs);
  const settings = onlyDiffering ? all.filter((r) => r.differs) : all;
  const metrics = metricRows(runs);
  const id = React.useId();
  const section = (label: string) => (
    <tr>
      <th colSpan={runs.length + 1} scope="colgroup" className="px-3 pt-4 pb-1 text-left text-[11px] font-medium text-muted-foreground">
        {label}
      </th>
    </tr>
  );
  const rowHead = "sticky left-0 max-w-44 truncate bg-card px-3 py-1.5 text-left font-normal text-muted-foreground";
  return (
    <>
      <div className="nexis-scrollbar min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-xs tabular-nums">
          <thead className="sticky top-0 z-10 bg-card">
            <tr className="border-b border-border/60">
              <th className="sticky left-0 bg-card" />
              {runs.map((r, i) => {
                const { name, when } = runParts(r);
                return (
                  <th key={r.runDir} scope="col" className="min-w-28 px-3 py-2 text-left font-medium" title={r.runDir}>
                    <span className="flex items-center gap-1.5">
                      <SeriesSwatch slot={i} />
                      <span className="truncate">{name}</span>
                    </span>
                    {when && <span className="block text-[11px] font-normal text-muted-foreground">{when}</span>}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {section("Final metrics")}
            {metrics.map((m) => (
              <tr key={m.name} className="border-t border-border/40">
                <th scope="row" className={rowHead} title={m.name}>
                  {m.name}
                </th>
                {m.values.map((v, i) => (
                  <td key={i} className="px-3 py-1.5">
                    <span className={cn("inline-flex items-center gap-1", m.best.includes(i) && "font-semibold")}>
                      {formatMetric(v)}
                      {m.best.includes(i) && <Icon name="star" size={11} active role="img" aria-label="Best" className="text-muted-foreground" />}
                    </span>
                  </td>
                ))}
              </tr>
            ))}
            {section("Settings")}
            {settings.map((s) => (
              <tr key={s.key} className="border-t border-border/40">
                <th scope="row" className={rowHead} title={s.key}>
                  {s.key}
                </th>
                {s.values.map((v, i) => (
                  <td key={i} className={cn("max-w-56 truncate px-3 py-1.5", !s.differs && "text-muted-foreground")} title={settingText(v)}>
                    {settingText(v)}
                  </td>
                ))}
              </tr>
            ))}
            {settings.length === 0 && (
              <tr>
                <td colSpan={runs.length + 1} className="px-3 py-2 text-muted-foreground">
                  These runs were trained with the same settings.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-border/60 px-3 py-1.5">
        <Switch id={id} checked={onlyDiffering} onCheckedChange={setOnlyDiffering} />
        <Label htmlFor={id} className="text-[11px] font-normal text-muted-foreground">
          Only settings that differ
        </Label>
      </div>
    </>
  );
}

function ParallelCoordinates({ runs, configs, selected }: { runs: IndexedRun[]; configs: Record<string, Setting>[]; selected: string[] }) {
  const select = useExperiments((s) => s.select);
  const [hovered, setHovered] = React.useState<number | null>(null);
  const axes = React.useMemo(() => parallelAxes(runs, configs, formatMetric), [runs, configs]);
  if (axes.length < 2) {
    return <EmptyState icon="graph" title="Nothing varies yet" description="Every run used the same settings. Train with a different one to see what it changes." />;
  }
  const x = (i: number) => (i / (axes.length - 1)) * 100;
  const path = (run: number) => {
    let d = "";
    let pen = false;
    axes.forEach((axis, i) => {
      const p = axis.positions[run];
      if (p === null) pen = false;
      else {
        d += `${pen ? "L" : "M"}${x(i)} ${(1 - p) * 100}`;
        pen = true;
      }
    });
    return d;
  };
  // Selected runs last, over the rest.
  const order = runs.map((_, i) => i).sort((a, b) => selected.indexOf(runs[a].runDir) - selected.indexOf(runs[b].runDir));
  return (
    <div className="nexis-scrollbar flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="flex min-h-64 flex-1 flex-col px-16 pt-4 pb-3" style={{ minWidth: axes.length * 92 }}>
        <div className="relative mb-3 h-8 shrink-0">
          {axes.map((a, i) => (
            <span
              key={a.key}
              className="absolute bottom-0 max-w-28 -translate-x-1/2 truncate text-center text-[11px] font-medium"
              style={{ left: `${x(i)}%` }}
              title={a.log ? `${a.key} (logarithmic scale)` : a.key}
            >
              {a.key.replace(/^(train|model|data)\./, "")}
            </span>
          ))}
        </div>
        <div className="relative min-h-0 flex-1">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" role="img" aria-label={`${runs.length} runs across ${axes.length} settings and metrics`}>
            {axes.map((a, i) => (
              <line key={a.key} x1={x(i)} x2={x(i)} y1={0} y2={100} className="stroke-border" vectorEffect="non-scaling-stroke" />
            ))}
            {order.map((i) => {
              const slot = selected.indexOf(runs[i].runDir);
              const strong = slot >= 0 || hovered === i;
              const d = path(i);
              return (
                <g
                  key={runs[i].runDir}
                  className="cursor-pointer"
                  onPointerEnter={() => setHovered(i)}
                  onPointerLeave={() => setHovered(null)}
                  onClick={(e) => select(runs[i].runDir, e.ctrlKey || e.metaKey ? "toggle" : "replace")}
                >
                  <path d={d} fill="none" stroke="transparent" strokeWidth={12} vectorEffect="non-scaling-stroke" />
                  <path
                    d={d}
                    fill="none"
                    stroke={slot >= 0 ? `var(--series-${(slot % 5) + 1})` : "var(--muted-foreground)"}
                    strokeOpacity={strong ? 1 : 0.3}
                    strokeWidth={strong ? 2 : 1.25}
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              );
            })}
          </svg>
          {axes.flatMap((a, i) =>
            a.ticks.map((t) => (
              <span
                key={`${a.key}-${t.at}`}
                className="pointer-events-none absolute max-w-20 translate-x-1 -translate-y-1/2 truncate rounded bg-card/80 px-0.5 text-[10.5px] text-muted-foreground tabular-nums"
                style={{ left: `${x(i)}%`, top: `${(1 - t.at) * 100}%` }}
              >
                {t.label}
              </span>
            )),
          )}
        </div>
      </div>
      <p className="shrink-0 border-t border-border/60 px-3 py-1.5 text-[11px] text-muted-foreground">
        {hovered !== null ? runLabel(runs[hovered]) : "One line per run. Click a line to focus its run."}
      </p>
    </div>
  );
}

function RunComparison() {
  const project = useApp((s) => s.project);
  const runs = useExperiments((s) => s.runs);
  const selected = useExperiments((s) => s.selected);
  const [tab, setTab] = React.useState<"table" | "plot">("table");
  // Read again when a run appears or goes.
  const { state, reload } = useAsync(runs.length > 0 ? () => api.experimentsConfigs() : null, [project?.root, runs.length]);
  const configs = state.status === "ready" ? state.data : null;
  const flat = React.useMemo(() => {
    const out = new Map<string, Record<string, Setting>>();
    for (const [dir, config] of Object.entries(configs ?? {})) out.set(dir, flattenConfig(config));
    return out;
  }, [configs]);
  const configured = React.useMemo(() => runs.filter((r) => flat.has(r.runDir)), [runs, flat]);
  const ticked = selected.flatMap((d) => runs.find((r) => r.runDir === d) ?? []);

  if (!project || runs.length === 0) return <EmptyState icon="columns" title="No runs to compare" description="Runs appear here once a project with experiments is open." />;
  return (
    <>
      <PanelToolbar>
        <ToolbarTitle icon="columns" meta={tab === "table" ? ticked.length || undefined : configured.length}>
          Compare
        </ToolbarTitle>
        <span className="flex-1" />
        <GlidingTabs
          label="Comparison view"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "table", label: "Side by side", icon: "table" },
            { id: "plot", label: "All runs", icon: "graph" },
          ]}
        />
      </PanelToolbar>
      {state.status === "error" ? (
        <ErrorState error={state.error} onRetry={reload} />
      ) : state.status !== "ready" ? (
        <LoadingState label="Reading settings…" />
      ) : tab === "plot" ? (
        <ParallelCoordinates runs={configured} configs={configured.map((r) => flat.get(r.runDir)!)} selected={selected} />
      ) : ticked.length < 2 ? (
        <EmptyState icon="columns" title="Tick two or more runs" description="Their settings and results line up here, with the best of each metric marked." />
      ) : (
        <ComparisonTable runs={ticked} configs={ticked.map((r) => flat.get(r.runDir) ?? {})} />
      )}
    </>
  );
}

export const runComparisonPanel = definePanel({
  type: "run-comparison",
  title: "Compare",
  icon: "columns",
  description: "Settings and results of the ticked runs side by side, and every run across the settings that vary.",
  component: RunComparison,
  parseParams: noParams,
  placement: "side",
  singleton: true,
  maturity: "ready",
});
