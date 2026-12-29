// ╔══════════════════════════════════════╗
// ║  Ryan Wetzstein                      ║
// ║  Epoch                               ║
// ║  2026                                ║
// ╚══════════════════════════════════════╝

/**
 * A folder of images or text files as a dataset: how many samples each
 * class has, and a grid of the samples themselves.
 */
import * as React from "react";
import { Button, cn, Icon } from "@nexis/design";
import { PanelToolbar, ToolbarTitle } from "@epoch/components/PanelToolbar";
import { ErrorState, LoadingState, useAsync } from "@epoch/components/states";
import { api } from "@epoch/lib/api";
import { basename } from "@epoch/lib/fileIcons";
import { formatBytes, formatCount } from "@epoch/lib/format";
import type { FolderDataset, FolderSample } from "@epoch/types/backend";

const PAGE = 48;

function Sample({ sample }: { sample: FolderSample }) {
  return (
    <figure className="flex min-w-0 flex-col gap-1" title={`${sample.path} · ${formatBytes(sample.size)}`}>
      {sample.text !== null ? (
        <p className="line-clamp-6 h-28 overflow-hidden rounded-lg border border-border/60 bg-card p-2 text-[11px] leading-snug whitespace-pre-wrap">
          {sample.text || <span className="text-muted-foreground">Empty file</span>}
        </p>
      ) : sample.image ? (
        <img src={sample.image} alt={sample.name} loading="lazy" decoding="async" className="aspect-square w-full rounded-lg border border-border/60 bg-muted/40 object-contain" />
      ) : (
        <div className="grid aspect-square w-full place-items-center rounded-lg border border-border/60 bg-muted/40 p-2 text-center text-[11px] text-muted-foreground">
          <span>
            <Icon name="image" /> No preview
          </span>
        </div>
      )}
      <figcaption className="truncate text-[11px] text-muted-foreground">{sample.name}</figcaption>
    </figure>
  );
}

function Samples({ dataset, name }: { dataset: FolderDataset; name: string }) {
  const [samples, setSamples] = React.useState<FolderSample[] | null>(null);
  const [error, setError] = React.useState<unknown>(null);
  const [busy, setBusy] = React.useState(false);
  const count = dataset.classes.find((c) => c.name === name)?.count ?? 0;
  const more = React.useCallback(
    async (offset: number) => {
      setBusy(true);
      try {
        const next = await api.folderSamples(dataset.path, name, dataset.media, offset, PAGE);
        setSamples((s) => [...(offset === 0 ? [] : (s ?? [])), ...next]);
      } catch (e) {
        setError(e);
      } finally {
        setBusy(false);
      }
    },
    [dataset, name],
  );
  React.useEffect(() => void more(0), [more]);
  if (error) return <ErrorState error={error} onRetry={() => (setError(null), void more(0))} />;
  if (!samples) return <LoadingState label="Reading samples…" />;
  return (
    <div className="nexis-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
      <div
        className={cn(
          "grid gap-3",
          dataset.media === "text" ? "grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))]" : "grid-cols-[repeat(auto-fill,minmax(112px,1fr))]",
        )}
      >
        {samples.map((s) => (
          <Sample key={s.path} sample={s} />
        ))}
      </div>
      {samples.length < count && (
        <div className="flex items-center justify-center gap-3 pt-4 text-[11px] text-muted-foreground">
          {formatCount(samples.length)} of {formatCount(count)}
          <Button size="xs" variant="outline" disabled={busy} onClick={() => void more(samples.length)}>
            {busy ? "Loading…" : "Show more"}
          </Button>
        </div>
      )}
    </div>
  );
}

export function FolderDatasetView({ path }: { path: string }) {
  const { state, reload } = useAsync(() => api.folderInspect(path), [path]);
  const [chosen, setChosen] = React.useState<string | null>(null);
  if (state.status === "error") return <ErrorState error={state.error} onRetry={reload} />;
  if (state.status !== "ready") return <LoadingState label={`Counting ${basename(path)}…`} />;
  const dataset = state.data;
  const active = chosen ?? dataset.classes[0].name;
  const max = Math.max(...dataset.classes.map((c) => c.count));
  const noun = dataset.media === "image" ? "images" : "texts";
  return (
    <>
      <PanelToolbar>
        <ToolbarTitle icon={dataset.media === "image" ? "image" : "text"} meta={`${formatCount(dataset.total)}${dataset.truncated ? "+" : ""} ${noun}`}>
          <span title={path}>{basename(path)}</span>
        </ToolbarTitle>
        <span className="text-[11px] text-muted-foreground tabular-nums">{formatBytes(dataset.bytes)}</span>
      </PanelToolbar>
      <div className="flex min-h-0 flex-1">
        {dataset.classes.length > 1 && (
          <ul role="listbox" aria-label="Classes" className="nexis-scrollbar flex w-48 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border/60 p-1.5">
            {dataset.classes.map((c) => (
              <li key={c.name} role="option" aria-selected={c.name === active}>
                <button
                  type="button"
                  onClick={() => setChosen(c.name)}
                  className={cn("flex w-full flex-col gap-1.5 rounded-md px-2 py-1.5 text-left text-xs", c.name === active ? "bg-muted font-medium" : "hover:bg-muted/50")}
                >
                  <span className="flex gap-2">
                    <span className="truncate">{c.name || "Not in a class"}</span>
                    <span className="ml-auto font-normal text-muted-foreground tabular-nums">{formatCount(c.count)}</span>
                  </span>
                  <span aria-hidden className="h-1 overflow-hidden rounded-full bg-border/60">
                    <span className="block h-full rounded-full bg-(--series-1)" style={{ width: `${(c.count / max) * 100}%` }} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <Samples key={active} dataset={dataset} name={active} />
      </div>
    </>
  );
}
