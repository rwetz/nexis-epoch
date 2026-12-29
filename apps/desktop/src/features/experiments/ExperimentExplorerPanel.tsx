import * as React from "react";
import { Badge, Checkbox, cn, Icon, Input, MOD_KEY, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, StatusDot, toast, Tooltip, TooltipContent, TooltipTrigger } from "@nexis/design";
import { PanelToolbar, ToolbarButton, ToolbarTitle } from "@epoch/components/PanelToolbar";
import { EmptyState, ErrorState, LoadingState } from "@epoch/components/states";
import { openPanel, useApp } from "@epoch/app/store";
import { requestRun } from "@epoch/features/jobs/RunDialog";
import { trainConfigFor } from "@epoch/features/jobs/live";
import { definePanel, noParams } from "@epoch/features/workspace/registry";
import { formatMetric } from "@epoch/lib/format";
import { errorMessage } from "@epoch/lib/ipc";
import type { IndexedRun } from "@epoch/types/backend";
import { togglePin } from "./notes";
import { type GroupBy, groupRuns } from "./compare";
import { MAX_SELECTED, runParts, useExperiments } from "./store";
import { benchmarkInPulse, NEXIS_TOOLS, openInSynapse } from "@epoch/features/links/links";

export function statusTone(status: string): "success" | "danger" | "warning" | "neutral" {
  if (status === "ok" || status === "completed") return "success";
  if (status === "error" || status === "failed") return "danger";
  if (status === "cancelled") return "warning";
  return "neutral";
}

export function statusLabel(status: string): string {
  const known = { ok: "Finished", completed: "Finished", error: "Failed", unknown: "No summary" }[status];
  return known ?? status.charAt(0).toUpperCase() + status.slice(1);
}

/** The metrics worth showing in a row: validation accuracy and loss first. */
function headline(run: IndexedRun): { name: string; value: string }[] {
  const pick = (name: string, key: "last" | "min") => {
    const m = run.metrics[name];
    return m ? { name: name.replace("/val", "").replace("/", " "), value: formatMetric(m[key]) } : null;
  };
  const out = [pick("acc/val", "last"), pick("loss/val", "min") ?? pick("loss/train", "min")].filter(Boolean) as {
    name: string;
    value: string;
  }[];
  if (out.length === 0) {
    const first = Object.keys(run.metrics)[0];
    if (first) out.push({ name: first, value: formatMetric(run.metrics[first].last) });
  }
  return out;
}

/** A small swatch in the run's series colour. */
export function SeriesSwatch({ slot }: { slot: number }) {
  return <span aria-hidden className="inline-block h-[3px] w-3 shrink-0 rounded-full" style={{ background: `var(--series-${(slot % 5) + 1})` }} />;
}

/**
 * One run. Its chart colour is the tick box itself, so selecting a run adds
 * nothing to the row and every name stays on the same line.
 */
function RunRow({
  run,
  slot,
  full,
  onSelect,
}: {
  run: IndexedRun;
  /** Position in the selection, -1 when not selected; 0 is the focused run. */
  slot: number;
  full: boolean;
  onSelect(runDir: string, mode: "replace" | "toggle"): void;
}) {
  const isSelected = slot >= 0;
  const blocked = full && !isSelected;
  const { name, when } = runParts(run);
  return (
    <li
      role="option"
      aria-selected={isSelected}
      onClick={(e) => onSelect(run.runDir, e.ctrlKey || e.metaKey ? "toggle" : "replace")}
      style={isSelected ? ({ "--run": `var(--series-${(slot % 5) + 1})` } as React.CSSProperties) : undefined}
      className={cn(
        "group grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 rounded-lg px-2.5 py-2 text-xs ring-1 ring-transparent ring-inset",
        isSelected ? "bg-muted" : "hover:bg-muted/50",
        slot === 0 && "ring-foreground/25",
      )}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <span onClick={(e) => e.stopPropagation()} className="flex h-4 items-center">
            <Checkbox
              checked={isSelected}
              disabled={blocked}
              onCheckedChange={() => onSelect(run.runDir, "toggle")}
              aria-label={`Compare ${run.runId}`}
              className={cn(
                isSelected &&
                  "data-[state=checked]:border-(--run) data-[state=checked]:bg-(--run) data-[state=checked]:text-background dark:data-[state=checked]:bg-(--run)",
              )}
            />
          </span>
        </TooltipTrigger>
        <TooltipContent>{blocked ? `Compare up to ${MAX_SELECTED} runs` : isSelected ? "Stop comparing" : "Compare"}</TooltipContent>
      </Tooltip>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex h-4 min-w-0 items-center gap-2">
          <span className="truncate font-medium text-foreground" title={run.runDir}>
            {name}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void togglePin(run);
            }}
            aria-pressed={run.pinned}
            aria-label={run.pinned ? `Unpin ${run.runId}` : `Pin ${run.runId}`}
            title={run.pinned ? "Unpin (writes the run's notes.json)" : "Pin to the top (writes the run's notes.json)"}
            className={cn(
              "grid size-4 shrink-0 place-items-center rounded text-muted-foreground hover:text-foreground focus-visible:opacity-100",
              run.pinned ? "text-foreground" : "opacity-0 group-hover:opacity-100",
            )}
          >
            <Icon name="pin" size={11} active={run.pinned} />
          </button>
          {when && <span className="ml-auto shrink-0 text-[11px] text-muted-foreground tabular-nums">{when}</span>}
        </div>
        <div className="flex min-w-0 flex-col gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums @[22rem]:flex-row @[22rem]:items-center">
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <StatusDot tone={statusTone(run.status)} className="shrink-0" />
            {statusLabel(run.status)}
            {run.lastEpoch !== null && ` · ${run.lastEpoch}/${run.totalEpochs ?? "?"} epochs`}
            {run.device && ` · ${run.device}`}
          </span>
          <span className="flex shrink-0 gap-3 @[22rem]:ml-auto">
            {headline(run).map((m) => (
              <span key={m.name}>
                {m.name} <span className="text-foreground/85">{m.value}</span>
              </span>
            ))}
          </span>
        </div>
        {(run.tags.length > 0 || run.note) && (
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            {run.tags.map((t) => (
              <Badge key={t} variant="outline" className="h-4 px-1.5 text-[10px]">
                {t}
              </Badge>
            ))}
            {run.note && <span className="truncate text-[11px] text-muted-foreground">{run.note}</span>}
          </div>
        )}
      </div>
    </li>
  );
}

const GROUPS: { id: GroupBy; label: string }[] = [
  { id: "none", label: "No groups" },
  { id: "day", label: "By day" },
  { id: "name", label: "By name" },
  { id: "status", label: "By status" },
  { id: "tag", label: "By tag" },
  { id: "project", label: "By project" },
];

function ExperimentExplorer() {
  const [groupBy, setGroupBy] = React.useState<GroupBy>("none");
  const project = useApp((s) => s.project);
  const { runs, status, error, selected, select, reload, reindex } = useExperiments();
  const [query, setQuery] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  // The first selected run is the focused one (see store.ts).
  const focused = runs.find((r) => r.runDir === selected[0]) ?? null;
  const trainConfig = project ? trainConfigFor(project.root, project.trainConfigs, focused?.projectDir) : undefined;

  const shown = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return runs;
    return runs.filter((r) =>
      [r.runId, r.name, r.status, r.engine, r.device, r.note, ...r.tags].some((f) => f?.toLowerCase().includes(q)),
    );
  }, [runs, query]);

  if (!project) return <EmptyState icon="chart-line" title="No project open" description="Runs appear here once a project with experiments is open." />;

  const doReindex = async () => {
    setBusy(true);
    try {
      toast.success("Experiments re-indexed", { description: await reindex() });
    } catch (e) {
      toast.error("Re-index failed", { description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PanelToolbar>
        <ToolbarTitle icon="chart-line" meta={runs.length || undefined}>
          Runs
        </ToolbarTitle>
        <span className="flex-1" />
        <ToolbarButton
          icon="play"
          label={trainConfig ? `Train ${trainConfig} with Axon (shows the command first)` : "No train.toml in this project"}
          onClick={() => trainConfig && requestRun({ kind: "axon", config: trainConfig }, "Train button in the Experiments panel")}
          disabled={!trainConfig}
        />
        <ToolbarButton icon="columns" label="Compare the ticked runs" onClick={() => openPanel("run-comparison", {}, { reuse: "type" })} />
        <ToolbarButton
          icon="brain"
          label={`Open the focused run in ${NEXIS_TOOLS.mlLab} (Nexis)`}
          onClick={() => focused && void openInSynapse(focused.projectDir, focused.runId)}
          disabled={!focused}
        />
        <ToolbarButton
          icon="activity"
          label={`Benchmark the focused run's project model in ${NEXIS_TOOLS.benchmark} (Nexis)`}
          onClick={() => focused && void benchmarkInPulse(focused.projectDir)}
          disabled={!focused}
        />
        <ToolbarButton icon="refresh" label="Re-index from run files" onClick={() => void doReindex()} disabled={busy} />
      </PanelToolbar>
      <div className="flex shrink-0 gap-1.5 border-b border-border/60 p-1.5">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by id, status, device, tag…"
          aria-label="Filter runs"
          className="h-7 min-w-0 flex-1 text-xs md:text-xs"
        />
        <Select value={groupBy} onValueChange={(v) => setGroupBy(v as GroupBy)}>
          <SelectTrigger size="sm" className="h-7 w-auto shrink-0 text-xs" aria-label="Group runs by">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {GROUPS.map((g) => (
              <SelectItem key={g.id} value={g.id} className="text-xs">
                {g.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="nexis-scrollbar min-h-0 flex-1 overflow-y-auto">
        {status === "loading" && runs.length === 0 ? (
          <LoadingState />
        ) : status === "error" ? (
          <ErrorState error={error} onRetry={() => void reload()} />
        ) : runs.length === 0 ? (
          <EmptyState
            icon="chart-line"
            title="No runs found"
            description={
              <>
                Epoch reads Nexis ML run stores (<span className="font-mono">.nexis-ml/runs</span>) in this project and its subfolders. Train
                with <span className="font-mono">nexis-ml train</span>, then re-index.
              </>
            }
          />
        ) : shown.length === 0 ? (
          <EmptyState icon="search" title="No runs match" />
        ) : (
          // The space between rows keeps a selected run's rounded corners
          // clear of the next one's.
          <div role="listbox" aria-label="Runs" aria-multiselectable className="@container flex flex-col gap-3 p-1.5">
            {groupRuns(shown, groupBy, statusLabel).map((group) => (
              <ul key={group.key} role="group" aria-label={group.key || "All runs"} className="flex flex-col gap-1">
                {group.key && (
                  <li role="presentation" className="flex px-2.5 pt-1 text-[11px] font-medium text-muted-foreground">
                    <span className="truncate">{group.key}</span>
                    <span className="ml-auto font-normal tabular-nums">{group.runs.length}</span>
                  </li>
                )}
                {group.runs.map((run) => (
                  <RunRow key={run.runDir} run={run} slot={selected.indexOf(run.runDir)} full={selected.length >= MAX_SELECTED} onSelect={select} />
                ))}
              </ul>
            ))}
          </div>
        )}
      </div>
      {runs.length > 0 && (
        <div className="shrink-0 border-t border-border/60 px-2.5 py-1 text-[10.5px] text-muted-foreground">
          Click to focus · {MOD_KEY}-click or tick to compare (up to {MAX_SELECTED})
        </div>
      )}
    </>
  );
}

export const experimentExplorerPanel = definePanel({
  type: "experiment-explorer",
  title: "Experiments",
  icon: "layers",
  description: "Runs imported from Nexis ML run stores, indexed in SQLite. Select runs to compare.",
  component: ExperimentExplorer,
  parseParams: noParams,
  placement: "side",
  singleton: true,
  maturity: "partial",
  limitations: "Reads Nexis ML run stores; writes only a run's notes.json, when you pin or save notes. Other experiment formats are not read.",
});
