// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * Pipelines: prepare a dataset step by step, watching the result, then save
 * it as a new file to train on. The source file is never changed.
 */
import * as React from "react";
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Icon,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  toast,
} from "@nexis/design";
import { confirmAction } from "@epoch/components/confirm";
import { DataGrid } from "@epoch/components/DataGrid";
import { ToolbarButton } from "@epoch/components/PanelToolbar";
import { EmptyState, ErrorState, LoadingState } from "@epoch/components/states";
import { currentPipeline, edited, isUnsaved, resetPipeline, usePipeline } from "@epoch/features/pipelines/store";
import { StepFields } from "@epoch/features/pipelines/StepFields";
import { defaultTarget, errorStep, newStep, parsePipeline, PIPELINE_SUFFIX, serializePipeline, STEPS, type StepKind } from "@epoch/features/pipelines/steps";
import { chooseAndOpenProject } from "@epoch/features/projects/actions";
import { api } from "@epoch/lib/api";
import { formatBytes, formatCount } from "@epoch/lib/format";
import { BackendError, errorMessage, newQueryId } from "@epoch/lib/ipc";
import type { Column, Pipeline, PipelinePreview, ProjectSummary } from "@epoch/types/backend";
import { openPanel, useApp } from "../store";

const PREVIEW_ROWS = 200;
const GROUPS = ["Rows", "Columns", "Values", "For training"] as const;

/** Datasets a pipeline can start from: files, and each table of a database. */
function useSources(project: ProjectSummary | null): string[] {
  const [tables, setTables] = React.useState<string[]>([]);
  const databases = project?.datasets.filter((d) => d.kind === "sqlite").slice(0, 20) ?? [];
  const key = databases.map((d) => d.path).join("\n");
  React.useEffect(() => {
    let cancelled = false;
    setTables([]);
    void Promise.all(databases.map((d) => api.datasetTables(d.path).then((t) => t.map((x) => `${d.path}::${x.name}`), () => []))).then(
      (found) => !cancelled && setTables(found.flat()),
    );
    return () => {
      cancelled = true;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const files = project?.datasets.filter((d) => d.kind !== "sqlite" && d.kind !== "directory").map((d) => d.path) ?? [];
  return [...files, ...tables];
}

type PreviewState = {
  /** The last pipeline that worked; shown while a later one is wrong. */
  preview: PipelinePreview | null;
  error: string | null;
  busy: boolean;
};

/** The pipeline's result, recomputed shortly after it changes. */
function usePreview(pipeline: Pipeline | null): PreviewState {
  const [state, setState] = React.useState<PreviewState>({ preview: null, error: null, busy: false });
  const key = pipeline ? JSON.stringify(pipeline) : null;
  const source = pipeline?.source ?? null;
  React.useEffect(() => setState({ preview: null, error: null, busy: source !== null }), [source]);
  React.useEffect(() => {
    if (!key) return;
    let current = true;
    let running: string | null = null;
    const timer = setTimeout(async () => {
      running = newQueryId("pipeline");
      setState((s) => ({ ...s, busy: true }));
      try {
        const preview = await api.pipelinePreview(JSON.parse(key) as Pipeline, PREVIEW_ROWS, running);
        if (current) setState({ preview, error: null, busy: false });
      } catch (e) {
        if (current) setState((s) => ({ ...s, error: errorMessage(e), busy: false }));
      } finally {
        running = null;
      }
    }, 350);
    return () => {
      current = false;
      clearTimeout(timer);
      if (running) void api.queryCancel(running);
    };
  }, [key]);
  return state;
}

function AddStep({ onAdd }: { onAdd(kind: StepKind): void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" className="w-full">
          <Icon name="add" /> Add a step
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-72">
        {GROUPS.map((g) => (
          <DropdownMenuGroup key={g}>
            <DropdownMenuLabel>{g}</DropdownMenuLabel>
            {(Object.keys(STEPS) as StepKind[])
              .filter((k) => STEPS[k].group === g)
              .map((k) => (
                <DropdownMenuItem key={k} onSelect={() => onAdd(k)}>
                  <Icon name={STEPS[k].icon} />
                  <span className="shrink-0">{STEPS[k].label}</span>
                  <span className="ml-auto truncate text-[11px] text-muted-foreground">{STEPS[k].description}</span>
                </DropdownMenuItem>
              ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Rows and columns after a step, and what the step did to them. */
function StageFacts({ stage, before }: { stage?: { rows: number; columns: Column[] }; before?: { rows: number; columns: Column[] } }) {
  if (!stage) return null;
  const rows = before ? stage.rows - before.rows : 0;
  const columns = before ? stage.columns.length - before.columns.length : 0;
  const change = (n: number) => (n > 0 ? ` (+${formatCount(n)})` : n < 0 ? ` (${formatCount(n)})` : "");
  return (
    <span className="text-[11px] text-muted-foreground tabular-nums">
      {formatCount(stage.rows)} rows{change(rows)} · {stage.columns.length} columns{change(columns)}
    </span>
  );
}

function PipelineEditor({ project }: { project: ProjectSummary }) {
  const state = usePipeline();
  const { source, steps, target, file } = state;
  const pipeline = React.useMemo(() => currentPipeline({ source, steps }), [source, steps]);
  const { preview, error, busy } = usePreview(pipeline);
  const sources = useSources(project);
  const [saved, setSaved] = React.useState<string[]>([]);
  const [exporting, setExporting] = React.useState(false);
  const unsaved = isUnsaved(state);
  const problem = error ? errorStep(error) : null;

  const refreshSaved = React.useCallback(() => {
    api.projectFiles().then(
      (index) => setSaved(index.files.map((f) => f.path).filter((p) => p.endsWith(PIPELINE_SUFFIX))),
      () => {},
    );
  }, []);
  React.useEffect(refreshSaved, [refreshSaved, project.root]);

  const discardOk = async () =>
    !unsaved ||
    confirmAction({ title: "Discard this pipeline?", description: "Its steps have not been saved.", confirmLabel: "Discard", destructive: true });

  const start = async (next: string) => {
    // Another source with the same steps is a normal thing to want.
    usePipeline.setState({ source: next, target: defaultTarget(next) });
  };
  const clear = async () => {
    if (await discardOk()) resetPipeline(project.root);
  };
  const open = async (path: string) => {
    if (!(await discardOk())) return;
    try {
      const text = await api.readText(path);
      const p = parsePipeline(text.content);
      usePipeline.setState({
        source: p.source,
        steps: p.steps.map(edited),
        target: defaultTarget(p.source),
        file: { path, hash: text.hash, content: serializePipeline(p) },
      });
    } catch (e) {
      toast.error(`Couldn't open ${path}`, { description: errorMessage(e) });
    }
  };
  const save = async () => {
    if (!pipeline) return;
    const content = serializePipeline(pipeline);
    const path = file?.path ?? target.replace(/\.[^./]+$/, "") + PIPELINE_SUFFIX;
    try {
      if (!file && saved.includes(path)) {
        const replace = await confirmAction({
          title: `Replace ${path}?`,
          description: "A pipeline with this name is already saved in the project.",
          confirmLabel: "Replace",
          destructive: true,
        });
        if (!replace) return;
      }
      const written = await api.writeText(path, content, file?.hash ?? null);
      usePipeline.setState({ file: { path, hash: written.hash, content } });
      refreshSaved();
      toast.success("Pipeline saved", { description: path });
    } catch (e) {
      toast.error("Couldn't save the pipeline", { description: errorMessage(e) });
    }
  };
  const exportResult = async () => {
    if (!pipeline) return;
    setExporting(true);
    try {
      const done = await api.pipelineExport(pipeline, target.trim());
      toast.success(`Saved ${formatCount(done.rows)} rows`, {
        description: `${done.path} · ${formatBytes(done.size)}`,
        action: { label: "Open", onClick: () => openPanel("dataset-explorer", { path: done.path }, { reuse: "params", workspace: "data" }) },
      });
      // So the new file is offered as a dataset everywhere.
      api.projectRescan().then((summary) => useApp.setState({ project: summary }), () => {});
    } catch (e) {
      const title = e instanceof BackendError && e.code === "invalid_input" ? "Couldn't save the result" : "The pipeline failed";
      toast.error(title, { description: errorMessage(e) });
    } finally {
      setExporting(false);
    }
  };
  const change = (id: number, step: (typeof steps)[number]["step"]) => usePipeline.setState({ steps: steps.map((s) => (s.id === id ? { id, step } : s)) });
  const move = (i: number, by: -1 | 1) => {
    const next = [...steps];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    usePipeline.setState({ steps: next });
  };

  // Columns going into step i: known as far as the last good preview goes.
  const columnsBefore = (i: number): Column[] => preview?.stages[Math.min(i, preview.stages.length - 1)]?.columns ?? [];
  const canExport = pipeline !== null && !error && preview !== null && target.trim() !== "";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border/60 px-5 py-3">
        <div className="min-w-0">
          <h1 className="font-heading text-lg leading-tight font-semibold tracking-tight">Pipelines</h1>
          <p className="truncate text-xs text-muted-foreground">
            {file ? `${file.path}${unsaved ? " · unsaved changes" : ""}` : "Prepare a dataset step by step, then save the result as a new file."}
          </p>
        </div>
        <span className="flex-1" />
        {saved.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost">
                <Icon name="folder-open" /> Open
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {saved.map((p) => (
                <DropdownMenuItem key={p} onSelect={() => void open(p)}>
                  <Icon name="nodes" /> {p.slice(0, -PIPELINE_SUFFIX.length)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {source && (
          <>
            <Button size="sm" variant="ghost" onClick={() => void clear()}>
              <Icon name="add" /> New
            </Button>
            <Button size="sm" variant="outline" disabled={!unsaved} onClick={() => void save()}>
              <Icon name="save" /> Save pipeline
            </Button>
          </>
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section aria-label="Steps" className="nexis-scrollbar flex max-h-1/2 w-full shrink-0 flex-col gap-2 overflow-y-auto border-b border-border/60 p-4 lg:max-h-none lg:w-88 lg:border-r lg:border-b-0">
          <div className="flex flex-col gap-2 rounded-lg border border-border/60 bg-card p-3">
            <div className="flex items-center gap-2 text-xs font-medium">
              <Icon name="database" size="xs" className="text-muted-foreground" /> Start from
            </div>
            <Select value={source ?? ""} onValueChange={(v) => void start(v)}>
              <SelectTrigger size="sm" className="h-7 w-full text-xs" aria-label="Source dataset">
                <SelectValue placeholder="Choose a dataset" />
              </SelectTrigger>
              <SelectContent>
                {[...new Set([...sources, ...(source ? [source] : [])])].map((s) => (
                  <SelectItem key={s} value={s} className="text-xs">
                    {s.replace("::", " / ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <StageFacts stage={preview?.stages[0]} />
          </div>

          {steps.map(({ id, step }, i) => {
            const info = STEPS[step.kind];
            const wrong = problem?.step === i ? problem.text : null;
            return (
              <div key={id} className={cn("group flex flex-col gap-2 rounded-lg border bg-card p-3", wrong ? "border-destructive/60" : "border-border/60")}>
                <div className="flex items-center gap-2 text-xs font-medium">
                  <span className="w-4 text-center text-muted-foreground tabular-nums">{i + 1}</span>
                  <Icon name={info.icon} size="xs" className="text-muted-foreground" />
                  <span className="truncate">{info.label}</span>
                  <span className="-my-1 ml-auto flex">
                    <ToolbarButton icon="arrow-up" label="Move up" disabled={i === 0} onClick={() => move(i, -1)} />
                    <ToolbarButton icon="arrow-down" label="Move down" disabled={i === steps.length - 1} onClick={() => move(i, 1)} />
                    <ToolbarButton icon="close" label="Remove step" onClick={() => usePipeline.setState({ steps: steps.filter((s) => s.id !== id) })} />
                  </span>
                </div>
                <StepFields step={step} columns={columnsBefore(i)} onChange={(s) => change(id, s)} />
                {wrong ? <p className="text-[11px] break-words whitespace-pre-wrap text-destructive">{wrong}</p> : <StageFacts stage={preview?.stages[i + 1]} before={preview?.stages[i]} />}
              </div>
            );
          })}

          {source && <AddStep onAdd={(kind) => usePipeline.setState({ steps: [...steps, edited(newStep(kind, columnsBefore(steps.length)))] })} />}
        </section>

        <section aria-label="Result" className="flex min-h-0 min-w-0 flex-1 flex-col">
          {!source ? (
            <EmptyState
              icon="nodes"
              title="Choose a dataset to start from"
              description={
                sources.length
                  ? "Then add steps: clean it, compute columns, split it for training. The result updates as you go, and your file is never changed."
                  : "This project has no CSV, Parquet, JSON or SQLite data near its root."
              }
            />
          ) : !preview ? (
            error ? (
              <ErrorState error={new Error(error)} />
            ) : (
              <LoadingState label="Reading the dataset…" />
            )
          ) : (
            <>
              <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border/60 px-3 text-xs">
                <span className="font-medium">Result</span>
                <StageFacts stage={preview.stages[preview.stages.length - 1]} />
                {busy && <Spinner className="size-3.5" />}
                {error && <span className="truncate text-destructive">{problem?.step === null ? error : "A step needs fixing. This is the last result that worked."}</span>}
                <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
                  {preview.stages[preview.stages.length - 1].rows > preview.rows.length ? `First ${formatCount(preview.rows.length)} rows shown` : ""}
                </span>
              </div>
              {preview.rows.length === 0 ? (
                <EmptyState icon="filter" title="No rows left" description="The steps removed every row." />
              ) : (
                <DataGrid label="Pipeline result" columns={preview.columns} rowCount={preview.rows.length} getRow={(i) => preview.rows[i]} className={cn(error && "opacity-60")} />
              )}
              <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border/60 px-3 py-2.5">
                <label htmlFor="pipeline-target" className="text-xs text-muted-foreground">
                  Save the result as
                </label>
                <Input
                  id="pipeline-target"
                  value={target}
                  onChange={(e) => usePipeline.setState({ target: e.target.value })}
                  spellCheck={false}
                  title="In the project folder: .csv, .parquet or .jsonl"
                  className="h-8 min-w-48 flex-1 text-xs md:text-xs"
                />
                <Button size="sm" variant="brand" disabled={!canExport || exporting || busy} onClick={() => void exportResult()}>
                  {exporting ? <Spinner /> : <Icon name="export" />} Save result
                </Button>
              </footer>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

export function PipelinesPage() {
  const project = useApp((s) => s.project);
  const root = usePipeline((s) => s.root);
  // A pipeline belongs to the project it was started in.
  React.useEffect(() => {
    if (project && project.root !== root) resetPipeline(project.root);
  }, [project, root]);
  if (!project) {
    return (
      <EmptyState
        icon="nodes"
        title="Prepare data for training"
        description="Open a project to clean, reshape and split its datasets, step by step."
        action={
          <Button size="sm" variant="brand" onClick={() => void chooseAndOpenProject()}>
            <Icon name="folder-open" /> Open project folder
          </Button>
        }
      />
    );
  }
  return project.root === root ? <PipelineEditor key={root} project={project} /> : null;
}
